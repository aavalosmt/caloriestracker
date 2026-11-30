-- Tabla para el catálogo de alimentos/ejercicios frecuentes (Actualizada con macros)
CREATE TABLE IF NOT EXISTS food_catalog (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    calories INTEGER NOT NULL,
    type TEXT CHECK(type IN ('ingest', 'exercise')) NOT NULL,
    protein REAL DEFAULT 0,
    carbs REAL DEFAULT 0,
    fat REAL DEFAULT 0,
    serving_amount REAL NOT NULL DEFAULT 1,      -- Porción base: calorías y macros son por esta cantidad
    serving_unit TEXT NOT NULL DEFAULT 'porción' -- g, ml, pieza, porción, min
);

-- Tabla para el registro diario de comidas y ejercicios (Actualizada con macros)
CREATE TABLE IF NOT EXISTS log_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    description TEXT NOT NULL,
    calories INTEGER NOT NULL,
    type TEXT CHECK(type IN ('ingest', 'exercise')) NOT NULL,
    protein REAL DEFAULT 0,
    carbs REAL DEFAULT 0,
    fat REAL DEFAULT 0,
    quantity REAL DEFAULT 1,                     -- Cantidad consumida, en serving_unit (p. ej. 120 g)
    serving_amount REAL NOT NULL DEFAULT 1,      -- Copia de la porción base al momento de registrar
    serving_unit TEXT NOT NULL DEFAULT 'porción',
    catalog_item_id INTEGER REFERENCES food_catalog(id) ON DELETE SET NULL
);

-- Tabla para las métricas físicas diarias (peso, estatura y gasto estimado)
CREATE TABLE IF NOT EXISTS day_metrics (
    date TEXT PRIMARY KEY, -- Formato: YYYY-MM-DD
    weight REAL,
    height REAL,
    estimated_requirement INTEGER
);