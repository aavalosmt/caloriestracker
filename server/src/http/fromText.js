import { HttpError } from './errors.js';
import { requireDate, parseEntry } from './validate.js';
import { serializeEntry } from './serializers.js';
import { catalogSearchTerms } from '../ai/nutritionAgent.js';

const MAX_TEXT = 500;
const MAX_CANDIDATES = 15;

function parseText(body) {
    const text = body && typeof body === 'object' && typeof body.text === 'string' ? body.text.trim() : '';
    if (text.length < 1 || text.length > MAX_TEXT) {
        throw new HttpError(400, 'validation_error', 'Datos inválidos', [`text debe tener entre 1 y ${MAX_TEXT} caracteres`]);
    }
    return text;
}

export function handleEntriesFromText({ nutritionAgent }) {
    return async (req, res) => {
        const date = requireDate(req.params.date);
        const text = parseText(req.body);

        if (!nutritionAgent.isConfigured) {
            throw new HttpError(503, 'ai_unavailable', 'El agente nutricional no está configurado');
        }

        const candidates = new Map();
        for (const term of catalogSearchTerms(text)) {
            for (const item of await req.ctx.catalogRepository.getAll(term)) {
                if (!candidates.has(item.id)) candidates.set(item.id, item);
            }
        }
        const catalog = [...candidates.values()].slice(0, MAX_CANDIDATES);

        let rawEntries;
        try {
            rawEntries = await nutritionAgent.parse(text, { catalog });
        } catch (error) {
            console.error('Error del agente nutricional:', error?.name, error?.code ?? error?.status, error?.message);
            throw new HttpError(502, 'ai_error', 'El agente no pudo interpretar el texto');
        }

        if (rawEntries.length === 0) {
            throw new HttpError(400, 'validation_error', 'No se reconoció ningún alimento', ['No se reconoció ningún alimento en el texto']);
        }

        // Se valida todo antes de insertar para no dejar el día a medias
        const parsed = rawEntries.map(raw => parseEntry(raw));

        const entries = [];
        for (const data of parsed) {
            const entry = await req.ctx.manageLogEntry.add({ ...data, date });
            entries.push(serializeEntry(await req.ctx.logRepository.getEntry(entry.id)));
        }
        res.status(201).json({ entries });
    };
}
