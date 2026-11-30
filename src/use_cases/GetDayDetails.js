export class GetDayDetails {
    constructor(logRepository) {
        this.logRepository = logRepository;
    }

    async execute(date) {
        if (!date) throw new Error('La fecha es requerida');
        return await this.logRepository.getDayDetails(date);
    }
}