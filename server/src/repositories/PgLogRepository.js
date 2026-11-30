import { LogRepository } from '../../../src/core/repositories/LogRepository.js';
import { LogEntry } from '../../../src/core/entities/LogEntry.js';
import { DaySummary } from '../../../src/core/entities/DaySummary.js';

const ENTRY_COLUMNS = `id, to_char(date, 'YYYY-MM-DD') AS date, description, type, calories, protein, carbs, fat,
    quantity, serving_amount, serving_unit, catalog_item_id`;
const METRIC_COLUMNS = `to_char(date, 'YYYY-MM-DD') AS date, weight, height, age, sex, activity_level, estimated_requirement`;

/**
 * Registros y métricas de UN usuario. Todas las consultas filtran por userId,
 * así que un id de otro usuario se comporta como si no existiera.
 */
export class PgLogRepository extends LogRepository {
    constructor(pool, userId) {
        super();
        this.pool = pool;
        this.userId = userId;
    }

    async getRangeSummary(startDate, endDate) {
        const [entries, metrics] = await Promise.all([
            this.pool.query(
                `SELECT ${ENTRY_COLUMNS} FROM log_entries
                 WHERE user_id = $1 AND date BETWEEN $2 AND $3 ORDER BY date, id`,
                [this.userId, startDate, endDate]
            ),
            this.pool.query(
                `SELECT ${METRIC_COLUMNS} FROM day_metrics
                 WHERE user_id = $1 AND date BETWEEN $2 AND $3`,
                [this.userId, startDate, endDate]
            )
        ]);

        const logsByDate = new Map();
        for (const row of entries.rows) {
            if (!logsByDate.has(row.date)) logsByDate.set(row.date, []);
            logsByDate.get(row.date).push(rowToEntry(row));
        }
        const metricsByDate = new Map(metrics.rows.map(row => [row.date, row]));

        const dates = [...new Set([...logsByDate.keys(), ...metricsByDate.keys()])].sort();
        return dates.map(date => buildDay(date, logsByDate.get(date) || [], metricsByDate.get(date)));
    }

    async getFullHistoryRange() {
        const { rows } = await this.pool.query(
            `SELECT to_char(MIN(date), 'YYYY-MM-DD') AS "startDate", to_char(MAX(date), 'YYYY-MM-DD') AS "endDate"
             FROM (SELECT date FROM log_entries WHERE user_id = $1
                   UNION ALL SELECT date FROM day_metrics WHERE user_id = $1) AS all_dates`,
            [this.userId]
        );
        const row = rows[0];
        return row && row.startDate ? { startDate: row.startDate, endDate: row.endDate } : null;
    }

    async getDayDetails(date) {
        const [entries, metrics] = await Promise.all([
            this.pool.query(
                `SELECT ${ENTRY_COLUMNS} FROM log_entries WHERE user_id = $1 AND date = $2 ORDER BY id`,
                [this.userId, date]
            ),
            this.pool.query(
                `SELECT ${METRIC_COLUMNS} FROM day_metrics WHERE user_id = $1 AND date = $2`,
                [this.userId, date]
            )
        ]);

        return buildDay(date, entries.rows.map(rowToEntry), metrics.rows[0]);
    }

    async saveDayMetrics(date, { weight, height, age, sex, activityLevel, estimatedRequirement }) {
        await this.pool.query(
            `INSERT INTO day_metrics (user_id, date, weight, height, age, sex, activity_level, estimated_requirement)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (user_id, date) DO UPDATE SET
                weight = EXCLUDED.weight,
                height = EXCLUDED.height,
                age = EXCLUDED.age,
                sex = EXCLUDED.sex,
                activity_level = EXCLUDED.activity_level,
                estimated_requirement = EXCLUDED.estimated_requirement`,
            [this.userId, date, weight, height, age, sex, activityLevel, estimatedRequirement]
        );
    }

    async getLastMetricsBeforeOrOn(date) {
        const { rows } = await this.pool.query(
            `SELECT ${METRIC_COLUMNS} FROM day_metrics
             WHERE user_id = $1 AND date <= $2 ORDER BY date DESC LIMIT 1`,
            [this.userId, date]
        );
        return rows[0] ? rowToMetrics(rows[0]) : null;
    }

    async getEntry(id) {
        const { rows } = await this.pool.query(
            `SELECT ${ENTRY_COLUMNS} FROM log_entries WHERE user_id = $1 AND id = $2`,
            [this.userId, id]
        );
        return rows[0] ? rowToEntry(rows[0]) : null;
    }

    async addEntry(entry) {
        const { rows } = await this.pool.query(
            `INSERT INTO log_entries (user_id, date, description, type, calories, protein, carbs, fat,
                                      quantity, serving_amount, serving_unit, catalog_item_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
             RETURNING id`,
            [
                this.userId, entry.date, entry.description, entry.type,
                entry.getBaseCalories(), entry.getBaseProtein(), entry.getBaseCarbs(), entry.getBaseFat(),
                entry.quantity, entry.servingAmount, entry.servingUnit, entry.catalogItemId
            ]
        );
        entry.id = rows[0].id;
        return entry;
    }

    // Regresa true si el registro existía (y era de este usuario)
    async updateEntry(id, entry) {
        const result = await this.pool.query(
            `UPDATE log_entries SET
                description = $3, type = $4, calories = $5, protein = $6, carbs = $7, fat = $8,
                quantity = $9, serving_amount = $10, serving_unit = $11, updated_at = now()
             WHERE user_id = $1 AND id = $2`,
            [
                this.userId, id, entry.description, entry.type,
                entry.getBaseCalories(), entry.getBaseProtein(), entry.getBaseCarbs(), entry.getBaseFat(),
                entry.quantity, entry.servingAmount, entry.servingUnit
            ]
        );
        return result.rowCount > 0;
    }

    async deleteEntry(id) {
        const result = await this.pool.query(
            'DELETE FROM log_entries WHERE user_id = $1 AND id = $2',
            [this.userId, id]
        );
        return result.rowCount > 0;
    }
}

function rowToEntry(row) {
    return new LogEntry({
        id: row.id,
        date: row.date,
        description: row.description,
        type: row.type,
        calories: row.calories,
        protein: row.protein,
        carbs: row.carbs,
        fat: row.fat,
        quantity: row.quantity,
        servingAmount: row.serving_amount,
        servingUnit: row.serving_unit,
        catalogItemId: row.catalog_item_id
    });
}

function rowToMetrics(row) {
    return {
        date: row.date,
        weight: row.weight,
        height: row.height,
        age: row.age,
        sex: row.sex,
        activityLevel: row.activity_level,
        estimatedRequirement: row.estimated_requirement
    };
}

function buildDay(date, logs, metricsRow) {
    const metrics = metricsRow ? rowToMetrics(metricsRow) : {};
    return new DaySummary({ ...metrics, date, logs });
}
