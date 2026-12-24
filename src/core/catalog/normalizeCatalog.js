/**
 * Normalización del catálogo: convierte artículos que traen el gramaje en el nombre
 * ("Milanesa de pulpa negra 120g", "Aguacate (20g)") en un solo artículo por nombre
 * base, con valores por porción base (p. ej. por 100 g).
 *
 * Funciones puras: no tocan la base de datos. El servidor arma el plan con
 * buildNormalizationPlan() y lo aplica en una transacción.
 */

// Cantidad en el nombre: "120g", "120 g", "1.5 kg", "300ml", "~41.6g"
const AMOUNT = /~?\s*(\d+(?:[.,]\d+)?)\s*(kg|kilos?|gramos?|grs?|g|mililitros?|ml|l|litros?)(?![a-záéíóúñ])/gi;
const UNIT_FACTORS = {
    kg: ['g', 1000], kilo: ['g', 1000], kilos: ['g', 1000],
    g: ['g', 1], gr: ['g', 1], grs: ['g', 1], gramo: ['g', 1], gramos: ['g', 1],
    ml: ['ml', 1], mililitro: ['ml', 1], mililitros: ['ml', 1],
    l: ['ml', 1000], litro: ['ml', 1000], litros: ['ml', 1000]
};

/**
 * Busca UNA cantidad de masa o volumen en el nombre.
 * Regresa { amount, unit, baseName } o null si no hay ninguna o hay varias
 * (los platillos compuestos, como "Enchiladas (125g pollo, 20g queso)", no se tocan).
 */
export function parseAmount(name) {
    const text = String(name || '');
    const matches = [...text.matchAll(AMOUNT)];
    if (matches.length !== 1) return null;

    const [token, rawNumber, rawUnit] = matches[0];
    const [unit, factor] = UNIT_FACTORS[rawUnit.toLowerCase()] || [];
    const amount = Number(rawNumber.replace(',', '.')) * (factor || 0);
    if (!unit || !(amount > 0)) return null;

    const baseName = cleanName(text.slice(0, matches[0].index) + ' ' + text.slice(matches[0].index + token.length));
    if (!baseName) return null;
    return { amount, unit, baseName };
}

// Quita restos de haber sacado la cantidad: "()", "( / )", "(de )", espacios dobles
function cleanName(text) {
    let s = text
        .replace(/\(\s*(?:de\s*)?[/,;-]?\s*(?:de\s*)?\)/gi, '')   // paréntesis vacíos
        .replace(/\(\s*[/,;-]\s*/g, '(')                           // "( / 1 stick" -> "(1 stick"
        .replace(/\s*[/,;-]\s*\)/g, ')')                           // "1 stick / )" -> "1 stick)"
        .replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')
        .replace(/\s{2,}/g, ' ')
        .trim()
        .replace(/[,;/-]+$/, '')
        .trim();
    s = s
        .replace(/\(\s*de\s+/gi, '(')        // "(de carne y piel" -> "(carne y piel"
        .replace(/\s+de\s*\)/gi, ')')        // "(1 vaso de)" -> "(1 vaso)"
        .replace(/\(\s*\)/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    return s;
}

// Llave para agrupar: sin acentos, minúsculas, sin signos
export function groupKey(name) {
    return String(name || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9ñ]+/g, ' ')
        .trim();
}

const round = (n, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Arma la propuesta.
 * @param items  artículos del catálogo: { id, name, type, calories, protein, carbs, fat, servingAmount, servingUnit }
 * @param usage  Map id -> número de registros que usan el artículo
 * @param base   porción base propuesta (100 = por 100 g / 100 ml)
 * @returns grupos: { key, name, type, unit, base, values: {calories, protein, carbs, fat}, range, variants[], entries }
 */
export function buildNormalizationPlan(items, usage = new Map(), base = 100) {
    const groups = new Map();

    for (const item of items) {
        // Solo artículos "por porción" (el modelo viejo); los que ya tienen gramos se dejan
        const isPortion = (item.servingUnit || 'porción') === 'porción' && Number(item.servingAmount || 1) === 1;
        if (!isPortion) continue;

        const parsed = parseAmount(item.name);
        if (!parsed) continue;

        const key = `${item.type}|${parsed.unit}|${groupKey(parsed.baseName)}`;
        if (!groups.has(key)) groups.set(key, { key, type: item.type, unit: parsed.unit, names: new Map(), variants: [] });

        const group = groups.get(key);
        const perUnit = value => (Number(value) || 0) / parsed.amount;
        const variant = {
            id: item.id,
            name: item.name,
            amount: parsed.amount,
            entries: usage.get(item.id) || 0,
            perUnit: {
                calories: perUnit(item.calories),
                protein: perUnit(item.protein),
                carbs: perUnit(item.carbs),
                fat: perUnit(item.fat)
            }
        };
        group.variants.push(variant);
        // El nombre base más usado (o el primero) da el nombre propuesto
        group.names.set(parsed.baseName, (group.names.get(parsed.baseName) || 0) + variant.entries + 1);
    }

    return [...groups.values()].map(group => {
        const name = [...group.names.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const pick = field => group.variants.map(v => v.perUnit[field]);
        const values = {};
        const range = {};
        for (const field of ['calories', 'protein', 'carbs', 'fat']) {
            values[field] = round(median(pick(field)) * base);
            range[field] = [round(Math.min(...pick(field)) * base), round(Math.max(...pick(field)) * base)];
        }
        const variants = group.variants
            .sort((a, b) => a.amount - b.amount)
            .map(v => ({
                id: v.id,
                name: v.name,
                amount: v.amount,
                entries: v.entries,
                perBase: { calories: round(v.perUnit.calories * base), protein: round(v.perUnit.protein * base), carbs: round(v.perUnit.carbs * base), fat: round(v.perUnit.fat * base) }
            }));
        // Variantes que no coinciden entre sí (p. ej. unas con leche y otras sin): avisar
        const [low, high] = range.calories;
        const warning = group.variants.length > 1 && low > 0 && high / low > 1.25
            ? `Las variantes no coinciden: de ${low} a ${high} kcal por ${base} ${group.unit}. Revisa los valores.`
            : null;
        return {
            key: group.key,
            name,
            warning,
            type: group.type,
            unit: group.unit,
            base,
            values,
            range,
            variants,
            entries: variants.reduce((sum, v) => sum + v.entries, 0)
        };
    }).sort((a, b) => b.variants.length - a.variants.length || b.entries - a.entries || a.name.localeCompare(b.name));
}

/**
 * Convierte un registro viejo ("1 porción de Milanesa 120g") a gramos sin cambiar su total:
 * valor por base = valor × base / gramos; cantidad = porciones × gramos.
 */
export function convertEntryToGrams(entry, amount, base, unit) {
    const factor = base / amount;
    return {
        calories: (Number(entry.calories) || 0) * factor,
        protein: (Number(entry.protein) || 0) * factor,
        carbs: (Number(entry.carbs) || 0) * factor,
        fat: (Number(entry.fat) || 0) * factor,
        quantity: (Number(entry.quantity) || 1) * amount,
        servingAmount: base,
        servingUnit: unit
    };
}
