import sqlite3 from 'sqlite3';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isDev = process.env.APP_ENV === 'development';

const userDataPath = isDev
    ? path.resolve(__dirname, '../../..')
    : path.join(process.env.APPDATA, 'CaloriasTracker');

if (!fs.existsSync(userDataPath)) {
    fs.mkdirSync(userDataPath, { recursive: true });
}

// Carpeta donde viven la base local y los ajustes de la app
export const dataDir = userDataPath;

const dbPath = isDev
    ? path.join(userDataPath, 'dev-database.sqlite')
    : path.join(userDataPath, 'database.sqlite');

const schemaPath = path.resolve(__dirname, 'schema.sql');

const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error al conectar con SQLite:', err.message);
    } else {
        console.log('Conectado con éxito a la base de datos SQLite.');
    }
});

export const dbAsync = {
    all: (sql, params = []) => new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows));
    }),

    get: (sql, params = []) => new Promise((resolve, reject) => {
        db.get(sql, params, (err, row) => err ? reject(err) : resolve(row));
    }),

    run: (sql, params = []) => new Promise((resolve, reject) => {
        db.run(sql, params, function (err) {
            err ? reject(err) : resolve({ lastID: this.lastID, changes: this.changes });
        });
    })
};

async function runMigrations() {
    // Migraciones previas de métricas físicas
    await dbAsync.run(`ALTER TABLE day_metrics ADD COLUMN age INTEGER`).catch(() => {});
    await dbAsync.run(`ALTER TABLE day_metrics ADD COLUMN sex TEXT`).catch(() => {});
    await dbAsync.run(`ALTER TABLE day_metrics ADD COLUMN activity_level REAL`).catch(() => {});

    // NUEVO: Migraciones para soportar macronutrientes en los registros diarios
    await dbAsync.run(`ALTER TABLE log_entries ADD COLUMN protein REAL DEFAULT 0`).catch(() => {});
    await dbAsync.run(`ALTER TABLE log_entries ADD COLUMN carbs REAL DEFAULT 0`).catch(() => {});
    await dbAsync.run(`ALTER TABLE log_entries ADD COLUMN fat REAL DEFAULT 0`).catch(() => {});

    // NUEVO: Migraciones para soportar macronutrientes en el catálogo frecuente
    await dbAsync.run(`ALTER TABLE food_catalog ADD COLUMN protein REAL DEFAULT 0`).catch(() => {});
    await dbAsync.run(`ALTER TABLE food_catalog ADD COLUMN carbs REAL DEFAULT 0`).catch(() => {});
    await dbAsync.run(`ALTER TABLE food_catalog ADD COLUMN fat REAL DEFAULT 0`).catch(() => {});

    // Porción base (gramaje). Los registros existentes quedan con 1 "porción",
    // así que su total sigue siendo calorías × cantidad, igual que antes.
    await dbAsync.run(`ALTER TABLE food_catalog ADD COLUMN serving_amount REAL NOT NULL DEFAULT 1`).catch(() => {});
    await dbAsync.run(`ALTER TABLE food_catalog ADD COLUMN serving_unit TEXT NOT NULL DEFAULT 'porción'`).catch(() => {});
    await dbAsync.run(`ALTER TABLE log_entries ADD COLUMN serving_amount REAL NOT NULL DEFAULT 1`).catch(() => {});
    await dbAsync.run(`ALTER TABLE log_entries ADD COLUMN serving_unit TEXT NOT NULL DEFAULT 'porción'`).catch(() => {});
    await dbAsync.run(`ALTER TABLE log_entries ADD COLUMN catalog_item_id INTEGER`).catch(() => {});
}

export const initDatabase = () => {
    return new Promise((resolve, reject) => {
        fs.readFile(schemaPath, 'utf8', async (err, script) => {
            if (err) {
                return reject(new Error(`No se pudo leer el archivo de esquema: ${err.message}`));
            }

            db.exec(script, async (execErr) => {
                if (execErr) {
                    return reject(new Error(`Error al ejecutar el esquema SQL: ${execErr.message}`));
                }

                try {
                    await runMigrations();

                    console.log('Tablas de la base de datos verificadas/creadas correctamente.');
                    console.log(`Base de datos activa: ${dbPath}`);

                    resolve();
                } catch (migrationError) {
                    reject(migrationError);
                }
            });
        });
    });
};

export default db;