-- Esquema inicial de Calorias Tracker en PostgreSQL.
-- Calorías y macros se guardan por porción base (serving_amount + serving_unit);
-- quantity es lo consumido en esa unidad. Total = valor × quantity / serving_amount.

CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE food_catalog (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('ingest', 'exercise')),
    calories DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (calories >= 0),
    protein DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (protein >= 0),
    carbs DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (carbs >= 0),
    fat DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (fat >= 0),
    serving_amount DOUBLE PRECISION NOT NULL DEFAULT 1 CHECK (serving_amount > 0),
    serving_unit TEXT NOT NULL DEFAULT 'porción',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX food_catalog_user_name_key ON food_catalog (user_id, lower(name));

CREATE TABLE log_entries (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    description TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('ingest', 'exercise')),
    calories DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (calories >= 0),
    protein DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (protein >= 0),
    carbs DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (carbs >= 0),
    fat DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (fat >= 0),
    quantity DOUBLE PRECISION NOT NULL DEFAULT 1 CHECK (quantity > 0),
    serving_amount DOUBLE PRECISION NOT NULL DEFAULT 1 CHECK (serving_amount > 0),
    serving_unit TEXT NOT NULL DEFAULT 'porción',
    catalog_item_id INTEGER REFERENCES food_catalog(id) ON DELETE SET NULL,
    legacy_id INTEGER, -- id original en el SQLite de escritorio (solo para la importación)
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX log_entries_user_date_idx ON log_entries (user_id, date);
CREATE UNIQUE INDEX log_entries_user_legacy_key ON log_entries (user_id, legacy_id) WHERE legacy_id IS NOT NULL;

CREATE TABLE day_metrics (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    weight DOUBLE PRECISION,
    height DOUBLE PRECISION,
    age INTEGER,
    sex TEXT CHECK (sex IN ('male', 'female')),
    activity_level DOUBLE PRECISION,
    estimated_requirement INTEGER,
    PRIMARY KEY (user_id, date)
);
