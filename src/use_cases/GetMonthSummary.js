export class GetMonthSummary {
    constructor(logRepository) {
        this.logRepository = logRepository;
    }

    /**
     * @param {string} yearMonth - Formato "YYYY-MM"
     */
    async execute(yearMonth) {
        // Calculamos el primer y último día del mes de forma segura
        const startDate = `${yearMonth}-01`;
        
        const [year, month] = yearMonth.split('-').map(Number);
        const lastDay = new Date(year, month, 0).getDate(); 
        const endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

        // Solicitamos los resúmenes de ese rango al repositorio
        const summaries = await this.logRepository.getRangeSummary(startDate, endDate);

        // Convertimos el array en un mapa indexado por fecha para que el calendario lo lea fácilmente
        return summaries.reduce((map, day) => {
            map[day.date] = day;
            return map;
        }, {});
    }
}