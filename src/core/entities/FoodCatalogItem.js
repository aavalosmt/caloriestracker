import { DEFAULT_UNIT } from './LogEntry.js';

/**
 * Alimento o ejercicio frecuente. Sus calorías y macros corresponden a una
 * porción base (servingAmount + servingUnit), p. ej. 130 kcal por 100 g.
 */
export class FoodCatalogItem {
    constructor(data) {
        const { id = null, name, calories, type, protein = 0, carbs = 0, fat = 0 } = data;

        this.id = id;
        this.name = name;
        this.calories = Number(calories);
        this.type = type; // 'ingest' o 'exercise'
        this.protein = Number(protein);
        this.carbs = Number(carbs);
        this.fat = Number(fat);
        this.servingAmount = Number(data.servingAmount ?? data.serving_amount ?? 1) || 1;
        this.servingUnit = data.servingUnit ?? data.serving_unit ?? DEFAULT_UNIT;
    }
}
