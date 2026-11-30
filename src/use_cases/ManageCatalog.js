import { DaySummary } from '../core/entities/DaySummary.js';

export class ManageCatalog {
    constructor(catalogRepository, logRepository) {
        this.catalogRepository = catalogRepository;
        this.logRepository = logRepository;
    }

    // Obtiene toda la lista del catálogo para autocompletar formularios en la vista
    async getCatalogList() {
        return await this.catalogRepository.getAll();
    }

    // Guarda las métricas físicas y calcula el TDEE/Requerimiento estimado antes de almacenar
    async savePhysicalMetrics(date, {
        weight,
        height,
        age,
        sex,
        activityLevel
    }) {
        let estimatedRequirement = null;

        if (weight && height && age && sex && activityLevel) {
            const bmr =
                sex === 'female'
                    ? (10 * weight) + (6.25 * height) - (5 * age) - 161
                    : (10 * weight) + (6.25 * height) - (5 * age) + 5;

            estimatedRequirement = Math.round(bmr * activityLevel);
        }

        await this.logRepository.saveDayMetrics(date, {
            weight,
            height,
            age,
            sex,
            activityLevel,
            estimatedRequirement
        });
    }
}