/**
 * Contrato para el acceso a registros diarios y métricas físicas.
 * Implementaciones: SQLiteLogRepository (local). Próximas: PgLogRepository
 * (servidor) y HttpLogRepository (escritorio conectado a la API).
 */
export class LogRepository {
    // Resúmenes (DaySummary[]) de todos los días con datos en un rango (YYYY-MM-DD, inclusivo)
    async getRangeSummary(startDate, endDate) {
        throw new Error('Método getRangeSummary() no implementado');
    }

    // Primera y última fecha con datos: { startDate, endDate } o null si no hay historial
    async getFullHistoryRange() {
        throw new Error('Método getFullHistoryRange() no implementado');
    }

    // DaySummary de un día (registros + métricas). Siempre regresa un DaySummary, aunque esté vacío
    async getDayDetails(date) {
        throw new Error('Método getDayDetails() no implementado');
    }

    // Guarda o actualiza peso, estatura, edad, sexo, nivel de actividad y requerimiento estimado
    async saveDayMetrics(date, metrics) {
        throw new Error('Método saveDayMetrics() no implementado');
    }

    // Últimas métricas registradas en o antes de una fecha, o null
    async getLastMetricsBeforeOrOn(date) {
        throw new Error('Método getLastMetricsBeforeOrOn() no implementado');
    }

    // Añade un LogEntry y lo regresa con su id asignado
    async addEntry(entry) {
        throw new Error('Método addEntry() no implementado');
    }

    // Reemplaza los datos de un registro existente
    async updateEntry(id, entry) {
        throw new Error('Método updateEntry() no implementado');
    }

    // Elimina un registro por su ID
    async deleteEntry(id) {
        throw new Error('Método deleteEntry() no implementado');
    }
}
