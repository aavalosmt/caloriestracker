export class GetDailyReportData {
    constructor(logRepository) {
        this.logRepository = logRepository;
    }

    async execute(date) {
        if (!date) throw new Error('La fecha es requerida para el reporte diario');

        const day = await this.logRepository.getDayDetails(date);

        const dateLabel = new Date(`${date}T12:00:00`)
            .toLocaleDateString('es-MX', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: '2-digit'
            });

        const title = dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1);

        return {
            day,
            title: `Reporte diario — ${title}`,
            filename: `reporte-diario-${date}.pdf`
        };
    }
}