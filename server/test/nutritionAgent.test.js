import test from 'node:test';
import assert from 'node:assert/strict';
import { createNutritionAgent, catalogSearchTerms, AgentError } from '../src/ai/nutritionAgent.js';

const fakeClient = text => {
    const calls = [];
    return { calls, models: { generateContent: async args => { calls.push(args); return { text }; } } };
};
const item = n => ({ description: `Item ${n}`, type: 'ingest', servingAmount: 100, servingUnit: 'g', calories: 100, protein: 1, carbs: 1, fat: 1, quantity: 100 });

test('parse devuelve entradas y llama a Gemini con la configuración esperada', async () => {
    const client = fakeClient(JSON.stringify({ entries: [item(1)] }));
    const agent = createNutritionAgent({ apiKey: 'k', model: 'm-test', client });
    const catalog = [{ name: 'Arroz blanco cocido', type: 'ingest', servingAmount: 100, servingUnit: 'g', calories: 130, protein: 2.7, carbs: 28, fat: 0.3 }];
    const entries = await agent.parse('120g de arroz', { catalog });
    assert.equal(entries.length, 1);
    const args = client.calls[0];
    assert.equal(args.model, 'm-test');
    assert.equal(args.config.responseMimeType, 'application/json');
    assert.equal(args.config.temperature, 0);
    assert.match(args.contents, /120g de arroz/);
    assert.match(args.contents, /Catálogo del usuario/);
    assert.match(args.contents, /Arroz blanco cocido/);
});

test('texto vacío o JSON inválido lanzan AgentError', async () => {
    for (const text of ['', 'no es json', '{"foo":1}']) {
        const agent = createNutritionAgent({ apiKey: 'k', client: fakeClient(text) });
        await assert.rejects(agent.parse('x', { catalog: [] }), AgentError);
    }
});

test('limita a 10 entradas', async () => {
    const many = Array.from({ length: 15 }, (_, i) => item(i));
    const agent = createNutritionAgent({ apiKey: 'k', client: fakeClient(JSON.stringify({ entries: many })) });
    assert.equal((await agent.parse('x', { catalog: [] })).length, 10);
});

test('isConfigured depende de la API key', () => {
    assert.equal(createNutritionAgent({ apiKey: '' }).isConfigured, false);
    assert.equal(createNutritionAgent({ apiKey: 'k' }).isConfigured, true);
});

test('catalogSearchTerms', () => {
    const terms = catalogSearchTerms('120g de arroz blanco y 2 huevos');
    for (const t of ['arroz', 'blanco', 'huevos']) assert.ok(terms.includes(t), t);
    assert.ok(!terms.includes('120g'));
    assert.ok(!terms.includes('de'));
    assert.ok(catalogSearchTerms('arroz arroz pollo frijoles lentejas avena queso').length <= 5);
});
