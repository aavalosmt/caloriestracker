import { CatalogRepository } from '../../core/repositories/CatalogRepository.js';
import { FoodCatalogItem } from '../../core/entities/FoodCatalogItem.js';

const CACHE_TTL_MS = 5 * 60 * 1000;

// CatalogRepository que lee y edita el catálogo en la API remota.
// Los elementos nuevos los crea el servidor al registrar una comida o ejercicio.
// La lista completa se guarda en memoria unos minutos (se pide en cada página del día);
// se descarta al editar, borrar o registrar algo (invalidate()).
export class HttpCatalogRepository extends CatalogRepository {
    constructor(api, { ttlMs = CACHE_TTL_MS } = {}) {
        super();
        this.api = api;
        this.ttlMs = ttlMs;
        this.cache = null; // { items, expiresAt } o una promesa en curso
    }

    invalidate() {
        this.cache = null;
    }

    async findByName(name) {
        const wanted = String(name).trim().toLowerCase();
        const items = await this.api.get('/catalog', { q: String(name).trim() });
        const match = items.find(item => item.name.toLowerCase() === wanted);
        return match ? toCatalogItem(match) : null;
    }

    async getAll() {
        const now = Date.now();
        if (this.cache && this.cache.expiresAt > now) return this.cache.items;

        // Peticiones simultáneas comparten la misma llamada
        if (!this.pending) {
            this.pending = this.api.get('/catalog')
                .then(json => {
                    const items = json.map(toCatalogItem);
                    this.cache = { items, expiresAt: Date.now() + this.ttlMs };
                    return items;
                })
                .finally(() => { this.pending = null; });
        }
        return this.pending;
    }

    async save() {
        throw new Error('En modo servidor el catálogo se actualiza al registrar una entrada');
    }

    async update(item) {
        this.invalidate();
        await this.api.put(`/catalog/${item.id}`, {
            name: item.name,
            type: item.type,
            calories: item.calories,
            protein: item.protein,
            carbs: item.carbs,
            fat: item.fat,
            servingAmount: item.servingAmount,
            servingUnit: item.servingUnit
        });
        return true;
    }

    async delete(id) {
        this.invalidate();
        await this.api.delete(`/catalog/${id}`);
        return true;
    }
}

function toCatalogItem(json) {
    return new FoodCatalogItem({
        id: json.id,
        name: json.name,
        type: json.type,
        calories: json.calories,
        protein: json.protein,
        carbs: json.carbs,
        fat: json.fat,
        servingAmount: json.serving.amount,
        servingUnit: json.serving.unit
    });
}
