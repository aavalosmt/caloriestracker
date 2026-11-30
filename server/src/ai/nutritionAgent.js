import { GoogleGenAI, Type } from '@google/genai';

const MAX_ENTRIES = 10;
const REQUEST_TIMEOUT_MS = 20000;
const UNITS = ['g', 'ml', 'pieza', 'porción', 'min'];

export class AgentError extends Error {
    constructor(code, message) {
        super(message ?? code);
        this.name = 'AgentError';
        this.code = code;
    }
}

const entrySchema = {
    type: Type.OBJECT,
    properties: {
        description: { type: Type.STRING },
        type: { type: Type.STRING, enum: ['ingest', 'exercise'] },
        servingAmount: { type: Type.NUMBER },
        servingUnit: { type: Type.STRING, enum: UNITS },
        calories: { type: Type.NUMBER },
        protein: { type: Type.NUMBER },
        carbs: { type: Type.NUMBER },
        fat: { type: Type.NUMBER },
        quantity: { type: Type.NUMBER }
    },
    required: ['description', 'type', 'servingAmount', 'servingUnit', 'calories', 'protein', 'carbs', 'fat', 'quantity']
};

const responseSchema = {
    type: Type.OBJECT,
    properties: { entries: { type: Type.ARRAY, items: entrySchema } },
    required: ['entries']
};

const systemInstruction = `Eres un agente nutricional para una app de conteo de calorías (español de México).
Conviertes el texto libre del usuario en registros de alimentos o ejercicio.

Reglas:
- Devuelve un registro por cada alimento o ejercicio mencionado. Nunca inventes alimentos extra.
- Las calorías y macros (protein, carbs, fat en gramos) son POR PORCIÓN BASE (servingAmount + servingUnit). quantity es lo que consumió el usuario, en la misma unidad que servingUnit.
- Para gramos o mililitros usa servingAmount 100 con unidad 'g' o 'ml', con valores típicos por cada 100. Ejemplo: "120g de arroz blanco" -> servingAmount 100, servingUnit 'g', calories 130, quantity 120.
- Para cosas contables ("2 huevos", "3 tortillas") usa unidad 'pieza', servingAmount 1 y quantity = la cantidad.
- Si no se indica cantidad, asume una porción típica: unidad 'porción', servingAmount 1, quantity 1.
- Ejercicio ("corrí 30 minutos"): type 'exercise', servingUnit 'min', calories quemadas por servingAmount minutos, protein/carbs/fat en 0. Para alimentos usa type 'ingest'.
- Las descripciones son cortas, en español, con la primera letra en mayúscula y sin cantidades en el nombre (p. ej. "Arroz blanco cocido").
- Si en los candidatos del catálogo del usuario (JSON) aparece el mismo alimento, reutiliza EXACTAMENTE su name (como description), type, servingAmount, servingUnit y valores por porción, y solo calcula quantity.
- Si el texto no menciona nada nutricional ni ejercicio, devuelve entries: [].`;

const STOPWORDS = new Set([
    'de', 'del', 'con', 'una', 'unos', 'unas', 'para', 'sin', 'por', 'los', 'las', 'que',
    'gramos', 'gramo', 'piezas', 'pieza', 'porcion', 'porción', 'porciones', 'taza', 'tazas',
    'media', 'medio', 'mililitros', 'litros', 'litro', 'minutos', 'minuto', 'cucharada', 'cucharadas',
    'cucharadita', 'cucharaditas', 'rebanada', 'rebanadas', 'vaso', 'vasos', 'comi', 'comí', 'desayune',
    'desayuné', 'cene', 'cené', 'almorce', 'almorcé', 'corri', 'corrí', 'tome', 'tomé', 'hoy'
]);

/** Palabras distintivas del texto para buscar candidatos en el catálogo del usuario. */
export function catalogSearchTerms(text) {
    const words = String(text ?? '').toLowerCase().match(/\p{L}+/gu) ?? [];
    const terms = [];
    for (const word of words) {
        if (word.length < 4 || STOPWORDS.has(word) || terms.includes(word)) continue;
        terms.push(word);
        if (terms.length === 5) break;
    }
    return terms;
}

function withTimeout(promise, ms) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new AgentError('timeout', 'Tiempo de espera agotado')), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function createNutritionAgent({ apiKey, model, client } = {}) {
    const isConfigured = Boolean(client || apiKey);
    let sdk = client ?? null;

    const getClient = () => {
        sdk ??= new GoogleGenAI({ apiKey, httpOptions: { timeout: REQUEST_TIMEOUT_MS } });
        return sdk;
    };

    async function parse(text, { catalog = [] } = {}) {
        let contents = String(text);
        if (catalog.length > 0) {
            const candidates = catalog.map(c => ({
                name: c.name,
                type: c.type,
                servingAmount: c.servingAmount,
                servingUnit: c.servingUnit,
                calories: c.calories,
                protein: c.protein,
                carbs: c.carbs,
                fat: c.fat
            }));
            contents += `\n\nCatálogo del usuario (candidatos):\n${JSON.stringify(candidates)}`;
        }

        const response = await withTimeout(
            getClient().models.generateContent({
                model: model || 'gemini-3.5-flash',
                contents,
                config: {
                    systemInstruction,
                    responseMimeType: 'application/json',
                    responseSchema,
                    temperature: 0
                }
            }),
            REQUEST_TIMEOUT_MS
        );

        const raw = response?.text;
        if (!raw || !String(raw).trim()) throw new AgentError('empty', 'Respuesta vacía del modelo');

        let data;
        try {
            data = JSON.parse(raw);
        } catch {
            throw new AgentError('invalid_json', 'El modelo no devolvió JSON válido');
        }
        if (!data || !Array.isArray(data.entries)) {
            throw new AgentError('invalid_shape', 'El modelo no devolvió la lista de registros');
        }
        return data.entries.slice(0, MAX_ENTRIES);
    }

    return { isConfigured, parse };
}
