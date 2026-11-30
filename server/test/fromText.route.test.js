import test from 'node:test';
import assert from 'node:assert/strict';
import { handleEntriesFromText } from '../src/http/fromText.js';

const raw = (description, extra = {}) => ({ description, type: 'ingest', servingAmount: 100, servingUnit: 'g', calories: 130, protein: 2, carbs: 28, fat: 0.3, quantity: 120, ...extra });

function setup({ agent, text = 'arroz y huevos' }) {
    const added = [];
    const ctx = {
        catalogRepository: { getAll: async () => [] },
        manageLogEntry: { add: async data => { added.push(data); return { id: added.length }; } },
        logRepository: {
            getEntry: async id => {
                const d = added[id - 1];
                return {
                    id, date: d.date, description: d.description, type: d.type, catalogItemId: null,
                    servingAmount: d.servingAmount, servingUnit: d.servingUnit, quantity: d.quantity,
                    calories: d.calories, protein: d.protein, carbs: d.carbs, fat: d.fat,
                    getBaseCalories: () => d.calories, getBaseProtein: () => d.protein,
                    getBaseCarbs: () => d.carbs, getBaseFat: () => d.fat
                };
            }
        }
    };
    const handler = handleEntriesFromText({ nutritionAgent: agent });
    const run = body => {
        const res = { statusCode: null, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
        return handler({ params: { date: '2025-01-15' }, body, ctx }, res).then(() => res);
    };
    return { run, added };
}
const agentOf = (entries, configured = true) => ({ isConfigured: configured, parse: async () => { if (entries instanceof Error) throw entries; return entries; } });

test('503 si no está configurado', async () => {
    const { run } = setup({ agent: agentOf([], false) });
    await assert.rejects(run({ text: 'arroz' }), e => e.status === 503 && e.code === 'ai_unavailable');
});

test('400 con texto vacío o muy largo', async () => {
    const { run } = setup({ agent: agentOf([raw('Arroz')]) });
    for (const body of [{ text: '   ' }, { text: 'a'.repeat(501) }, {}, null]) {
        await assert.rejects(run(body), e => e.status === 400 && e.code === 'validation_error');
    }
});

test('400 si el agente no devuelve nada', async () => {
    const { run } = setup({ agent: agentOf([]) });
    await assert.rejects(run({ text: 'hola' }), e => e.status === 400 && e.code === 'validation_error');
});

test('502 si el agente falla', async () => {
    const orig = console.error; console.error = () => {};
    try {
        const { run } = setup({ agent: agentOf(new Error('boom')) });
        await assert.rejects(run({ text: 'arroz' }), e => e.status === 502 && e.code === 'ai_error');
    } finally { console.error = orig; }
});

test('una entrada inválida cancela todo sin insertar', async () => {
    const bad = raw('Huevo'); delete bad.calories;
    const { run, added } = setup({ agent: agentOf([raw('Arroz'), bad]) });
    await assert.rejects(run({ text: 'arroz y huevo' }), e => e.status === 400);
    assert.equal(added.length, 0);
});

test('camino feliz inserta ambas entradas', async () => {
    const { run, added } = setup({ agent: agentOf([raw('Arroz'), raw('Huevo', { servingUnit: 'pieza', servingAmount: 1, quantity: 2 })]) });
    const res = await run({ text: '120 g de arroz y 2 huevos' });
    assert.equal(res.statusCode, 201);
    assert.equal(added.length, 2);
    assert.ok(added.every(a => a.date === '2025-01-15'));
    assert.equal(res.body.entries.length, 2);
    assert.equal(res.body.entries[0].description, 'Arroz');
    assert.equal(res.body.entries[1].serving.unit, 'pieza');
});
