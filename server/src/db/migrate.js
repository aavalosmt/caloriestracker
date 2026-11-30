import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPool } from './pool.js';

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

// Aplica en orden los archivos .sql que aún no estén en schema_migrations.
// Cada archivo se manda como un solo mensaje, que PostgreSQL ejecuta como una
// transacción: o se aplica completo o no se aplica.
export async function migrate(pool, log = console.log) {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
            name TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    `);

    const { rows } = await pool.query('SELECT name FROM schema_migrations');
    const applied = new Set(rows.map(row => row.name));
    const files = (await fs.readdir(migrationsDir)).filter(f => /^\d+_[\w-]+\.sql$/.test(f)).sort();

    for (const file of files) {
        if (applied.has(file)) continue;

        const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
        await pool.query(`${sql}\n;INSERT INTO schema_migrations (name) VALUES ('${file}');`);
        log(`Migración aplicada: ${file}`);
    }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    if (!process.env.DATABASE_URL) {
        console.error('Falta la variable DATABASE_URL');
        process.exit(1);
    }

    const pool = createPool(process.env.DATABASE_URL);
    migrate(pool)
        .then(() => console.log('Migraciones al día'))
        .catch(error => {
            console.error('Error al migrar:', error.message);
            process.exitCode = 1;
        })
        .finally(() => pool.end());
}
