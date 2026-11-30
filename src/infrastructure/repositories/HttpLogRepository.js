import { LogRepository } from '../../core/repositories/LogRepository.js';
import { LogEntry } from '../../core/entities/LogEntry.js';
import { DaySummary } from '../../core/entities/DaySummary.js';
import { ApiError } from '../api/errors.js';

const MAX_RANGE_DAYS = 366; // la API acepta hasta 400 por petición
const DAY_MS = 24 * 60 * 60 * 1000;

// LogRepository que guarda y lee en la API remota en vez de SQLite
export class HttpLogRepository extends LogRepository {
    /**
     * @param {{ onEntrySaved?: () => void }} options  aviso tras registrar o editar
     *   (el servidor actualiza el catálogo, así que hay que descartar su caché)
     */
    constructor(api, { onEntrySaved = () => {} } = {}) {
        super();
        this.api = api;
        this.onEntrySaved = onEntrySaved;
    }

    async getRangeSummary(startDate, endDate) {
        const days = [];
        for (const [from, to] of splitRange(startDate, endDate)) {
            const chunk = await this.api.get('/days', { from, to });
            days.push(...chunk.map(toDaySummary));
        }
        return days;
    }

    async getFullHistoryRange() {
        try {
            return await this.api.get('/days/history-range');
        } catch (error) {
            if (error instanceof ApiError && error.status === 404) return null;
            throw error;
        }
    }

    async getDayDetails(date) {
        return toDaySummary(await this.api.get(`/days/${date}`));
    }

    async saveDayMetrics(date, { weight, height, age, sex, activityLevel }) {
        // El servidor calcula el requerimiento estimado con la misma fórmula
        await this.api.put(`/days/${date}/metrics`, { weight, height, age, sex, activityLevel });
    }

    async getLastMetricsBeforeOrOn(date) {
        return await this.api.get('/metrics/latest', { onOrBefore: date });
    }

    // El servidor también crea/actualiza el elemento del catálogo
    async addEntry(entry) {
        const saved = await this.api.post(`/days/${entry.date}/entries`, entryBody(entry));
        entry.id = saved.id;
        entry.catalogItemId = saved.catalogItemId;
        this.onEntrySaved();
        return entry;
    }

    async updateEntry(id, entry) {
        await this.api.put(`/entries/${id}`, entryBody(entry));
        this.onEntrySaved();
        return true;
    }

    async deleteEntry(id) {
        await this.api.delete(`/entries/${id}`);
        return true;
    }
}

function entryBody(entry) {
    return {
        description: entry.description,
        type: entry.type,
        servingAmount: entry.servingAmount,
        servingUnit: entry.servingUnit,
        calories: entry.getBaseCalories(),
        protein: entry.getBaseProtein(),
        carbs: entry.getBaseCarbs(),
        fat: entry.getBaseFat(),
        quantity: entry.quantity
    };
}

export function toLogEntry(json) {
    return new LogEntry({
        id: json.id,
        date: json.date,
        description: json.description,
        type: json.type,
        calories: json.serving.calories,
        protein: json.serving.protein,
        carbs: json.serving.carbs,
        fat: json.serving.fat,
        quantity: json.quantity,
        servingAmount: json.serving.amount,
        servingUnit: json.serving.unit,
        catalogItemId: json.catalogItemId
    });
}

export function toDaySummary(json) {
    const metrics = json.metrics || {};
    return new DaySummary({
        date: json.date,
        logs: json.entries.map(toLogEntry),
        weight: metrics.weight,
        height: metrics.height,
        age: metrics.age,
        sex: metrics.sex,
        activityLevel: metrics.activityLevel,
        estimatedRequirement: metrics.estimatedRequirement
    });
}

// Parte un rango largo (p. ej. el historial completo) en tramos que la API acepta
function splitRange(startDate, endDate) {
    const ranges = [];
    let from = Date.parse(`${startDate}T00:00:00Z`);
    const end = Date.parse(`${endDate}T00:00:00Z`);
    while (from <= end) {
        const to = Math.min(from + (MAX_RANGE_DAYS - 1) * DAY_MS, end);
        ranges.push([iso(from), iso(to)]);
        from = to + DAY_MS;
    }
    return ranges;
}

const iso = ms => new Date(ms).toISOString().slice(0, 10);
