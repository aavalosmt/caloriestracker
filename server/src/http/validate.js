import { HttpError } from './errors.js';
import { SERVING_UNITS } from '../../../src/core/entities/LogEntry.js';

// Validadores pequeños: cada uno agrega a `errors` y regresa el valor normalizado

export function isIsoDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function requireDate(value, field = 'date') {
    if (!isIsoDate(value)) {
        throw new HttpError(400, 'validation_error', `${field} debe ser una fecha YYYY-MM-DD válida`);
    }
    return value;
}

export function requireId(value) {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0 || id > 2147483647) throw new HttpError(404, 'not_found', 'Recurso no encontrado');
    return id;
}

function number(body, field, errors, { required = false, min = 0, exclusiveMin = false, max = 1e6, integer = false, fallback } = {}) {
    const raw = body[field];
    if (raw === undefined || raw === null || raw === '') {
        if (required) errors.push(`${field} es requerido`);
        return fallback;
    }
    const value = typeof raw === 'string' ? Number(raw) : raw;
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        errors.push(`${field} debe ser un número`);
        return fallback;
    }
    if (exclusiveMin ? value <= min : value < min) errors.push(`${field} debe ser ${exclusiveMin ? 'mayor que' : 'al menos'} ${min}`);
    if (value > max) errors.push(`${field} debe ser como máximo ${max}`);
    if (integer && !Number.isInteger(value)) errors.push(`${field} debe ser entero`);
    return value;
}

function text(body, field, errors, { required = false, max = 200 } = {}) {
    const raw = body[field];
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        if (required) errors.push(`${field} es requerido`);
        return undefined;
    }
    if (typeof raw !== 'string') {
        errors.push(`${field} debe ser texto`);
        return undefined;
    }
    const value = raw.trim();
    if (value.length > max) errors.push(`${field} debe tener como máximo ${max} caracteres`);
    return value;
}

function oneOf(body, field, options, errors, { required = false, fallback } = {}) {
    const value = body[field];
    if (value === undefined || value === null || value === '') {
        if (required) errors.push(`${field} es requerido`);
        return fallback;
    }
    if (!options.includes(value)) errors.push(`${field} debe ser uno de: ${options.join(', ')}`);
    return value;
}

function fail(errors) {
    if (errors.length) throw new HttpError(400, 'validation_error', 'Datos inválidos', errors);
}

function ensureObject(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new HttpError(400, 'validation_error', 'Se esperaba un objeto JSON');
    }
    return body;
}

// Cuerpo de un registro: valores por porción base + cantidad consumida
export function parseEntry(input) {
    const body = ensureObject(input);
    const errors = [];
    const type = oneOf(body, 'type', ['ingest', 'exercise'], errors, { required: true });
    const servingAmount = number(body, 'servingAmount', errors, { exclusiveMin: true, fallback: 1 });
    const entry = {
        description: text(body, 'description', errors, { required: true }),
        type,
        servingAmount,
        servingUnit: oneOf(body, 'servingUnit', SERVING_UNITS, errors, { fallback: 'porción' }),
        calories: number(body, 'calories', errors, { required: true }),
        quantity: number(body, 'quantity', errors, { exclusiveMin: true, fallback: servingAmount }),
        protein: number(body, 'protein', errors, { fallback: 0 }),
        carbs: number(body, 'carbs', errors, { fallback: 0 }),
        fat: number(body, 'fat', errors, { fallback: 0 })
    };
    fail(errors);

    // Igual que en el escritorio: el ejercicio no lleva macros
    if (type === 'exercise') {
        entry.protein = 0;
        entry.carbs = 0;
        entry.fat = 0;
    }
    return entry;
}

export function parseCatalogItem(input) {
    const body = ensureObject(input);
    const errors = [];
    const item = {
        name: text(body, 'name', errors, { required: true }),
        type: oneOf(body, 'type', ['ingest', 'exercise'], errors, { required: true }),
        calories: number(body, 'calories', errors, { required: true }),
        protein: number(body, 'protein', errors, { fallback: 0 }),
        carbs: number(body, 'carbs', errors, { fallback: 0 }),
        fat: number(body, 'fat', errors, { fallback: 0 }),
        servingAmount: number(body, 'servingAmount', errors, { exclusiveMin: true, fallback: 1 }),
        servingUnit: oneOf(body, 'servingUnit', SERVING_UNITS, errors, { fallback: 'porción' })
    };
    fail(errors);
    return item;
}

export function parseMetrics(input) {
    const body = ensureObject(input);
    const errors = [];
    const metrics = {
        weight: number(body, 'weight', errors, { exclusiveMin: true, max: 500, fallback: null }),
        height: number(body, 'height', errors, { exclusiveMin: true, max: 300, fallback: null }),
        age: number(body, 'age', errors, { exclusiveMin: true, max: 130, integer: true, fallback: null }),
        sex: oneOf(body, 'sex', ['male', 'female'], errors, { fallback: null }),
        activityLevel: number(body, 'activityLevel', errors, { min: 1, max: 2.5, fallback: null })
    };
    fail(errors);
    return metrics;
}

export function parsePasswordChange(input) {
    const body = ensureObject(input);
    const errors = [];
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!currentPassword) errors.push('currentPassword es requerido');
    if (newPassword.length < 8) errors.push('newPassword debe tener al menos 8 caracteres');
    if (newPassword.length > 200) errors.push('newPassword es demasiado largo');
    if (newPassword && newPassword === currentPassword) errors.push('newPassword debe ser distinto al actual');
    fail(errors);
    return { currentPassword, newPassword };
}

export function parseCredentials(input) {
    const body = ensureObject(input);
    const errors = [];
    const email = text(body, 'email', errors, { required: true, max: 254 });
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('email no es válido');
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8) errors.push('password debe tener al menos 8 caracteres');
    if (password.length > 200) errors.push('password es demasiado largo');
    fail(errors);
    return { email: email.toLowerCase(), password };
}
