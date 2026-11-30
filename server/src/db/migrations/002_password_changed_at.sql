-- Fecha del último cambio de contraseña: los tokens emitidos antes dejan de ser válidos
ALTER TABLE users ADD COLUMN password_changed_at TIMESTAMPTZ NOT NULL DEFAULT now();
