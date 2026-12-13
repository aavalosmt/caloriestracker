export class DaySummary {
    constructor({
        date,
        logs = [],
        weight = null,
        height = null,
        age = null,
        sex = null,
        activityLevel = null,
        estimatedRequirement = null
    }) {
        this.date = date;
        this.logs = logs;
        this.weight = weight ? Number(weight) : null;
        this.height = height ? Number(height) : null;
        this.age = age ? Number(age) : null;
        this.sex = sex;
        this.activityLevel = activityLevel ? Number(activityLevel) : null;
        this._estimatedRequirement = estimatedRequirement ? Number(estimatedRequirement) : null;
    }

    // Calcula el total de calorías consumidas (comida)
    getTotalIngest() {
        return this.logs
            .filter(log => log.type === 'ingest')
            .reduce((sum, log) => sum + log.calories, 0);
    }

    // Calcula el total de calorías gastadas (ejercicio)
    getTotalExercise() {
        return this.logs
            .filter(log => log.type === 'exercise')
            .reduce((sum, log) => sum + log.calories, 0);
    }

    // El gasto neto real del día (Consumo - Ejercicio)
    getNetCalories() {
        return this.getTotalIngest() - this.getTotalExercise();
    }

    /**
     * Calcula automáticamente el gasto calórico estimado requerido (TDEE aproximado)
     * usando una fórmula estándar simplificada basada en el peso y la estatura.
     * Nota: Usamos una constante de actividad moderada para simplificar la app.
     */
    getEstimatedRequirement() {
        if (this._estimatedRequirement) return this._estimatedRequirement;

        if (!this.weight || !this.height || !this.age || !this.sex || !this.activityLevel) {
            return 0;
        }

        const bmr =
            this.sex === 'female'
                ? (10 * this.weight) + (6.25 * this.height) - (5 * this.age) - 161
                : (10 * this.weight) + (6.25 * this.height) - (5 * this.age) + 5;

        return Math.round(bmr * this.activityLevel);
    }

    /**
     * Obtiene el balance final: diferencia entre lo neto consumido y el requerimiento estimado.
     * Retorna un objeto con la cantidad y el estado (deficit, superavit o neutral)
     */
    getBalance() {
        const requirement = this.getEstimatedRequirement();
        if (!requirement) return { value: 0, status: 'unknown' };

        const net = this.getNetCalories();
        const difference = net - requirement;

        return {
            value: Math.abs(difference),
            status: difference < 0 ? 'deficit' : difference > 0 ? 'superavit' : 'neutral'
        };
    }

    // Calcula el total de proteínas del día (solo de alimentos de tipo 'ingest')
    getTotalProtein() {
        return Math.round(this.logs
            .filter(log => log.type === 'ingest')
            .reduce((sum, log) => sum + log.protein, 0) * 10) / 10;
    }

    // Calcula el total de carbohidratos del día
    getTotalCarbs() {
        return Math.round(this.logs
            .filter(log => log.type === 'ingest')
            .reduce((sum, log) => sum + log.carbs, 0) * 10) / 10;
    }

    // Calcula el total de grasas del día
    getTotalFat() {
        return Math.round(this.logs
            .filter(log => log.type === 'ingest')
            .reduce((sum, log) => sum + log.fat, 0) * 10) / 10;
    }

    /**
     * Resumen de macros del día: gramos, kcal que aporta cada uno (4/4/9 kcal por g)
     * y su porcentaje sobre las kcal de macros. Con peso registrado, proteína por kg.
     */
    getMacroSummary() {
        const round1 = n => Math.round(n * 10) / 10;
        const grams = {
            protein: this.getTotalProtein(),
            carbs: this.getTotalCarbs(),
            fat: this.getTotalFat()
        };
        const kcal = {
            protein: grams.protein * 4,
            carbs: grams.carbs * 4,
            fat: grams.fat * 9
        };
        const totalKcal = kcal.protein + kcal.carbs + kcal.fat;
        const pct = value => (totalKcal ? Math.round((value / totalKcal) * 100) : 0);

        return {
            protein: { grams: grams.protein, kcal: Math.round(kcal.protein), pct: pct(kcal.protein) },
            carbs: { grams: grams.carbs, kcal: Math.round(kcal.carbs), pct: pct(kcal.carbs) },
            fat: { grams: grams.fat, kcal: Math.round(kcal.fat), pct: pct(kcal.fat) },
            totalKcal: Math.round(totalKcal),
            proteinPerKg: this.weight ? round1(grams.protein / this.weight) : null
        };
    }
}
