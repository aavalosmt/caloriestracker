// Copia catálogo, registros y métricas del SQLite de escritorio a PostgreSQL
// para un usuario existente. Se puede correr más de una vez: actualiza en lugar
// de duplicar (registros por su id original, catálogo por nombre, métricas por fecha).
//
// Uso (desde la carpeta server, en la PC donde está el SQLite):
//   DATABASE_URL=<DATABASE_PUBLIC_URL de Railway> node scripts/import-sqlite.js \
//     --sqlite "%APPDATA%\CaloriasTracker\database.sqlite" --email tu@email.com
import sqlite3 from 'sqlite3';
import { createPool } from '../src/db/pool.js';

const args = Object.fromEntries(
    process.argv.slice(2).reduce((pairs, arg, i, all) => (arg.startsWith('--') ? [...pairs, [arg.slice(2), all[i + 1]]] : pairs), [])
);
if (!process.env.DATABASE_URL || !args.sqlite || !args.email) {
    console.error('Uso: DATABASE_URL=... node scripts/import-sqlite.js --sqlite <ruta.sqlite> --email <email>');
    process.exit(1);
}

const BATCH = 200;

const openSqlite = file => new Promise((resolve, reject) => {
    const db = new sqlite3.Database(file, sqlite3.OPEN_READONLY, err => (err ? reject(err) : resolve(db)));
});
const all = (db, sql) => new Promise((resolve, reject) => db.all(sql, [], (err, rows) => (err ? reject(err) : resolve(rows))));

// INSERT de varias filas a la vez: VALUES ($1,$2,...),($n,...)
async function insertBatches(pool, rows, columns, toValues, suffix) {
    for (let i = 0; i < rows.length; i += BATCH) {
        const chunk = rows.slice(i, i + BATCH);
        const params = [];
        const tuples = chunk.map(row => {
            const values = toValues(row);
            const placeholders = values.map(value => {
                params.push(value);
                return `$${params.length}`;
            });
            return `(${placeholders.join(', ')})`;
        });
        await pool.query(`INSERT INTO ${columns} VALUES ${tuples.join(', ')} ${suffix}`, params);
    }
}

const round1 = n => Math.round(n * 10) / 10;

const sqlite = await openSqlite(args.sqlite);
const pool = createPool(process.env.DATABASE_URL);

try {
    const { rows: [user] } = await pool.query('SELECT id, email FROM users WHERE lower(email) = lower($1)', [args.email]);
    if (!user) throw new Error(`No existe el usuario ${args.email}. Créalo primero con scripts/create-user.js`);

    const catalog = await all(sqlite, 'SELECT * FROM food_catalog ORDER BY id');
    const entries = await all(sqlite, 'SELECT * FROM log_entries ORDER BY id');
    const metrics = await all(sqlite, 'SELECT * FROM day_metrics ORDER BY date');
    console.log(`SQLite: ${catalog.length} en catálogo, ${entries.length} registros, ${metrics.length} días con métricas`);

    // 1. Catálogo. Si dos nombres solo difieren en mayúsculas ("Taco" / "taco"),
    //    en PostgreSQL son el mismo elemento: se queda el más reciente (id mayor)
    const uniqueCatalog = [...new Map(catalog.map(r => [r.name.trim().toLowerCase(), r])).values()];
    await insertBatches(
        pool, uniqueCatalog,
        'food_catalog (user_id, name, type, calories, protein, carbs, fat, serving_amount, serving_unit)',
        r => [user.id, r.name.trim(), r.type, r.calories ?? 0, r.protein ?? 0, r.carbs ?? 0, r.fat ?? 0, r.serving_amount ?? 1, r.serving_unit ?? 'porción'],
        `ON CONFLICT (user_id, lower(name)) DO UPDATE SET type = EXCLUDED.type, calories = EXCLUDED.calories,
            protein = EXCLUDED.protein, carbs = EXCLUDED.carbs, fat = EXCLUDED.fat,
            serving_amount = EXCLUDED.serving_amount, serving_unit = EXCLUDED.serving_unit, updated_at = now()`
    );

    // Mapa id de catálogo en SQLite -> id en PostgreSQL (por nombre)
    const { rows: pgCatalog } = await pool.query('SELECT id, lower(name) AS key FROM food_catalog WHERE user_id = $1', [user.id]);
    const pgIdByName = new Map(pgCatalog.map(row => [row.key, row.id]));
    const pgIdBySqliteId = new Map(catalog.map(row => [row.id, pgIdByName.get(row.name.trim().toLowerCase())]));

    // 2. Registros
    await insertBatches(
        pool, entries,
        `log_entries (user_id, legacy_id, date, description, type, calories, protein, carbs, fat,
                      quantity, serving_amount, serving_unit, catalog_item_id)`,
        r => [
            user.id, r.id, r.date, r.description.trim(), r.type, r.calories ?? 0, r.protein ?? 0, r.carbs ?? 0, r.fat ?? 0,
            r.quantity || 1, r.serving_amount ?? 1, r.serving_unit ?? 'porción',
            (r.catalog_item_id && pgIdBySqliteId.get(r.catalog_item_id)) || pgIdByName.get(r.description.trim().toLowerCase()) || null
        ],
        `ON CONFLICT (user_id, legacy_id) WHERE legacy_id IS NOT NULL DO UPDATE SET
            date = EXCLUDED.date, description = EXCLUDED.description, type = EXCLUDED.type,
            calories = EXCLUDED.calories, protein = EXCLUDED.protein, carbs = EXCLUDED.carbs, fat = EXCLUDED.fat,
            quantity = EXCLUDED.quantity, serving_amount = EXCLUDED.serving_amount, serving_unit = EXCLUDED.serving_unit,
            catalog_item_id = EXCLUDED.catalog_item_id, updated_at = now()`
    );

    // 3. Métricas
    await insertBatches(
        pool, metrics,
        'day_metrics (user_id, date, weight, height, age, sex, activity_level, estimated_requirement)',
        r => [user.id, r.date, r.weight ?? null, r.height ?? null, r.age ?? null, r.sex || null, r.activity_level ?? null, r.estimated_requirement ?? null],
        `ON CONFLICT (user_id, date) DO UPDATE SET weight = EXCLUDED.weight, height = EXCLUDED.height, age = EXCLUDED.age,
            sex = EXCLUDED.sex, activity_level = EXCLUDED.activity_level, estimated_requirement = EXCLUDED.estimated_requirement`
    );

    // 4. Verificación: conteos y calorías netas por día deben coincidir
    const factor = r => (r.quantity || 1) / (r.serving_amount ?? 1);
    const sqliteNet = new Map();
    for (const r of entries) {
        const sign = r.type === 'ingest' ? 1 : -1;
        sqliteNet.set(r.date, (sqliteNet.get(r.date) || 0) + sign * r.calories * factor(r));
    }
    const { rows: pgNet } = await pool.query(
        `SELECT to_char(date, 'YYYY-MM-DD') AS date,
                SUM(CASE WHEN type = 'ingest' THEN 1 ELSE -1 END * calories * quantity / serving_amount) AS net
         FROM log_entries WHERE user_id = $1 AND legacy_id IS NOT NULL GROUP BY date`,
        [user.id]
    );
    const pgNetByDate = new Map(pgNet.map(row => [row.date, Number(row.net)]));
    const mismatched = [...sqliteNet].filter(([date, net]) => round1(pgNetByDate.get(date) ?? NaN) !== round1(net));

    const count = async table => Number((await pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [user.id])).rows[0].n);
    const [pgEntries, pgCatalogCount, pgMetrics] = await Promise.all(['log_entries', 'food_catalog', 'day_metrics'].map(count));

    console.log(`PostgreSQL: ${pgCatalogCount} en catálogo, ${pgEntries} registros, ${pgMetrics} días con métricas`);
    if (uniqueCatalog.length < catalog.length) {
        console.log(`  (${catalog.length - uniqueCatalog.length} nombres del catálogo se unieron por diferir solo en mayúsculas)`);
    }
    console.log(mismatched.length === 0
        ? `OK: los ${sqliteNet.size} días tienen las mismas calorías netas que en SQLite`
        : `ATENCIÓN: ${mismatched.length} días no coinciden: ${mismatched.slice(0, 10).map(([d]) => d).join(', ')}`);
    if (mismatched.length) process.exitCode = 2;
} catch (error) {
    console.error('Error en la importación:', error.message);
    process.exitCode = 1;
} finally {
    sqlite.close();
    await pool.end();
}
