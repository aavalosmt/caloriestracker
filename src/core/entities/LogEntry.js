/**
 * Un registro de comida o ejercicio en un día.
 *
 * Calorías y macros se guardan POR PORCIÓN BASE (p. ej. 130 kcal por 100 g de arroz).
 * `quantity` es la cantidad real consumida en la misma unidad (p. ej. 120 g).
 * Total = valor por porción × (quantity / servingAmount).
 *
 * Los registros anteriores a este modelo tienen porción base = 1 "porción",
 * así que su total sigue siendo valor × quantity, igual que antes.
 */
export class LogEntry {
    constructor(data) {
        const {
            id = null,
            date,
            description,
            calories,
            type,
            protein = 0,
            carbs = 0,
            fat = 0,
            quantity = 1
        } = data;

        this.id = id;
        this.date = date;
        this.description = description;
        this.type = type;
        this.quantity = Number(quantity || 1);
        this.servingAmount = Number(pick(data, 'servingAmount', 'serving_amount') || 1);
        this.servingUnit = pick(data, 'servingUnit', 'serving_unit') || DEFAULT_UNIT;
        this.catalogItemId = pick(data, 'catalogItemId', 'catalog_item_id') ?? null;

        // Valores POR PORCIÓN BASE, con prefijo para no chocar con los getters de totales
        this._calories = Number(calories || 0);
        this._protein = Number(protein || 0);
        this._carbs = Number(carbs || 0);
        this._fat = Number(fat || 0);
    }

    // Cuántas porciones base representa este registro (120 g / 100 g = 1.2)
    getFactor() {
        return this.quantity / this.servingAmount;
    }

    // Totales del registro: los leen las vistas, los PDFs y DaySummary
    get calories() { return round1(this._calories * this.getFactor()); }
    get protein() { return round1(this._protein * this.getFactor()); }
    get carbs() { return round1(this._carbs * this.getFactor()); }
    get fat() { return round1(this._fat * this.getFactor()); }

    // Valores por porción base, para guardar en la base de datos y llenar formularios
    getBaseCalories() { return this._calories; }
    getBaseProtein() { return this._protein; }
    getBaseCarbs() { return this._carbs; }
    getBaseFat() { return this._fat; }

    // Texto de la cantidad consumida: "120 g", "2 pieza", "1.5" (para porciones genéricas)
    getQuantityLabel() {
        return this.servingUnit === DEFAULT_UNIT
            ? `${this.quantity}`
            : `${this.quantity} ${this.servingUnit}`;
    }

    // Texto de la porción base: "por 100 g", "por porción"
    getServingLabel() {
        return this.servingUnit === DEFAULT_UNIT && this.servingAmount === 1
            ? 'por porción'
            : `por ${this.servingAmount} ${this.servingUnit}`;
    }

    getNetCalories() {
        return this.type === 'ingest' ? this.calories : -this.calories;
    }
}

export const DEFAULT_UNIT = 'porción';
export const SERVING_UNITS = ['g', 'ml', 'pieza', 'porción', 'min'];

function pick(obj, camel, snake) {
    return obj[camel] !== undefined ? obj[camel] : obj[snake];
}

function round1(n) {
    return Math.round(n * 10) / 10;
}
