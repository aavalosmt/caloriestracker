import { LogRepository } from '../../core/repositories/LogRepository.js';
import { LogEntry } from '../../core/entities/LogEntry.js';
import { DaySummary } from '../../core/entities/DaySummary.js';
import { dbAsync } from '../database/sqlite.js';

export class SQLiteLogRepository extends LogRepository {
    
    // Obtiene un listado de resúmenes diarios agrupados para construir el calendario del mes
    async getRangeSummary(startDate, endDate) {
        // Obtenemos todos los registros del rango
        const logsRows = await dbAsync.all(
            'SELECT * FROM log_entries WHERE date >= ? AND date <= ?',
            [startDate, endDate]
        );

        // Obtenemos las métricas físicas del rango
        const metricsRows = await dbAsync.all(
            'SELECT * FROM day_metrics WHERE date >= ? AND date <= ?',
            [startDate, endDate]
        );

        // Mapeamos métricas en un diccionario indexado por fecha
        const metricsMap = metricsRows.reduce((acc, row) => {
            acc[row.date] = row;
            return acc;
        }, {});

        // Agrupamos los logs por fecha
        const logsMap = logsRows.reduce((acc, row) => {
            if (!acc[row.date]) acc[row.date] = [];
            acc[row.date].push(new LogEntry(row));
            return acc;
        }, {});

        // Creamos un set de todas las fechas que tienen algún tipo de dato
        const allDates = new Set([...Object.keys(logsMap), ...Object.keys(metricsMap)]);
        const summaries = [];

        for (const date of allDates) {
            const metric = metricsMap[date] || {};
            summaries.push(new DaySummary({
                date,
                logs: logsMap[date] || [],
                weight: metric.weight,
                height: metric.height,
                age: metric.age,
                sex: metric.sex,
                activityLevel: metric.activity_level,
                estimatedRequirement: metric.estimated_requirement
            }));
        }

        return summaries;
    }

    // Obtiene la fecha mínima y máxima con datos registrados (logs o métricas)
    async getFullHistoryRange() {
        const row = await dbAsync.get(`
            SELECT MIN(date) AS startDate, MAX(date) AS endDate
            FROM (
                SELECT date FROM log_entries
                UNION ALL
                SELECT date FROM day_metrics
            )
        `);

        if (!row || !row.startDate || !row.endDate) {
            return null;
        }

        return { startDate: row.startDate, endDate: row.endDate };
    }

    // Obtiene los detalles completos de un solo día
    async getDayDetails(date) {
        // 1. Traemos los registros del día exacto
        const logsRows = await dbAsync.all(
            'SELECT * FROM log_entries WHERE date = ?', 
            [date]
        );

        // 2. Traemos las métricas físicas de ese día
        const metricsRow = await dbAsync.get(
            'SELECT * FROM day_metrics WHERE date = ?', 
            [date]
        );

        // 3. Mapeo estricto: Aseguramos que los nombres coincidan al 100% con el constructor de LogEntry
        const logs = logsRows.map(row => {
            return new LogEntry({
                id: row.id,
                date: row.date,
                description: row.description,
                type: row.type,
                quantity: row.quantity,
                servingAmount: row.serving_amount,
                servingUnit: row.serving_unit,
                catalogItemId: row.catalog_item_id,
                calories: row.calories, // <- Pasa el valor plano de la BD. La entidad usará su _calories interno
                protein: row.protein,
                carbs: row.carbs,
                fat: row.fat
            });
        });

        // 4. Construimos y retornamos el DaySummary completo
        return new DaySummary({
            date: date,
            weight: metricsRow ? metricsRow.weight : null,
            height: metricsRow ? metricsRow.height : null,
            age: metricsRow ? metricsRow.age : null,
            sex: metricsRow ? metricsRow.sex : null,
            activityLevel: metricsRow ? metricsRow.activity_level : null,
            estimatedRequirement: metricsRow ? metricsRow.estimated_requirement : null,
            logs: logs 
        });
    }

    // Guarda o actualiza peso, estatura y precalcula el requerimiento estimado en la BD
    async saveDayMetrics(date, {
        weight,
        height,
        age,
        sex,
        activityLevel,
        estimatedRequirement
    }) {
        await dbAsync.run(
            `INSERT INTO day_metrics (
                date,
                weight,
                height,
                age,
                sex,
                activity_level,
                estimated_requirement
            ) 
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(date) DO UPDATE SET 
                weight = excluded.weight,
                height = excluded.height,
                age = excluded.age,
                sex = excluded.sex,
                activity_level = excluded.activity_level,
                estimated_requirement = excluded.estimated_requirement`,
            [
                date,
                weight,
                height,
                age,
                sex,
                activityLevel,
                estimatedRequirement
            ]
        );
    }

    async addEntry(entry) {
        const sql = `
            INSERT INTO log_entries (date, description, calories, type, protein, carbs, fat, quantity,
                                     serving_amount, serving_unit, catalog_item_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `;
        
        const params = [
            entry.date,
            entry.description,
            entry.getBaseCalories(), // <-- Guardamos el valor unitario (ej: 90)
            entry.type,
            entry.getBaseProtein(),  // <-- Guardamos los macros unitarios
            entry.getBaseCarbs(),
            entry.getBaseFat(),
            entry.quantity,
            entry.servingAmount,
            entry.servingUnit,
            entry.catalogItemId
        ];

        const result = await dbAsync.run(sql, params);
        entry.id = result.lastID;
        return entry;
    }

    async deleteEntry(id) {
        await dbAsync.run('DELETE FROM log_entries WHERE id = ?', [id]);
    }

    async updateEntry(id, entry) {
        await dbAsync.run(
            `
            UPDATE log_entries
            SET
                description = ?,
                calories = ?,
                type = ?,
                quantity = ?,
                protein = ?,
                carbs = ?,
                fat = ?,
                serving_amount = ?,
                serving_unit = ?
            WHERE id = ?
            `,
            [
                entry.description,
                entry.getBaseCalories(),
                entry.type,
                entry.quantity,
                entry.getBaseProtein(),
                entry.getBaseCarbs(),
                entry.getBaseFat(),
                entry.servingAmount,
                entry.servingUnit,
                id
            ]
        );
    }

    async getLastMetricsBeforeOrOn(date) {
        const row = await dbAsync.get(
            `SELECT *
            FROM day_metrics
            WHERE date <= ?
            ORDER BY date DESC
            LIMIT 1`,
            [date]
        );

        return row || null;
    }
}