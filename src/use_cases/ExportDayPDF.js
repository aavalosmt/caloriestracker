export class ExportDayPDF {
    constructor(logRepository, pdfService) {
        this.logRepository = logRepository;
        this.pdfService = pdfService;
    }

    async execute(date) {
        if (!date) throw new Error('La fecha es requerida para exportar el PDF');
        
        // Buscamos todos los datos estructurados del día (ya incluye las operaciones de macros)
        const dayDetails = await this.logRepository.getDayDetails(date);
        
        // Generamos el documento binario
        return await this.pdfService.generateDayReport(dayDetails);
    }
}