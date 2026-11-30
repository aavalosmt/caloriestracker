// Convierte las entidades del dominio a la forma JSON pública de la API

const round1 = n => Math.round(n * 10) / 10;

export function serializeEntry(entry) {
    return {
        id: entry.id,
        date: entry.date,
        description: entry.description,
        type: entry.type,
        catalogItemId: entry.catalogItemId ?? null,
        serving: {
            amount: entry.servingAmount,
            unit: entry.servingUnit,
            calories: entry.getBaseCalories(),
            protein: entry.getBaseProtein(),
            carbs: entry.getBaseCarbs(),
            fat: entry.getBaseFat()
        },
        quantity: entry.quantity,
        total: {
            calories: entry.calories,
            protein: entry.protein,
            carbs: entry.carbs,
            fat: entry.fat
        }
    };
}

export function serializeMetrics(day) {
    const hasMetrics = [day.weight, day.height, day.age, day.sex, day.activityLevel].some(v => v !== null && v !== undefined);
    if (!hasMetrics && !day._estimatedRequirement) return null;

    return {
        weight: day.weight,
        height: day.height,
        age: day.age,
        sex: day.sex,
        activityLevel: day.activityLevel,
        estimatedRequirement: day.getEstimatedRequirement() || null
    };
}

export function serializeDay(day) {
    return {
        date: day.date,
        metrics: serializeMetrics(day),
        entries: day.logs.map(serializeEntry),
        totals: {
            ingest: round1(day.getTotalIngest()),
            exercise: round1(day.getTotalExercise()),
            net: round1(day.getNetCalories()),
            protein: day.getTotalProtein(),
            carbs: day.getTotalCarbs(),
            fat: day.getTotalFat()
        },
        requirement: day.getEstimatedRequirement(),
        balance: (({ value, status }) => ({ value: round1(value), status }))(day.getBalance())
    };
}

export function serializeCatalogItem(item) {
    return {
        id: item.id,
        name: item.name,
        type: item.type,
        serving: { amount: item.servingAmount, unit: item.servingUnit },
        calories: item.calories,
        protein: item.protein,
        carbs: item.carbs,
        fat: item.fat
    };
}
