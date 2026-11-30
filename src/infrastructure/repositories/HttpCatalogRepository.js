import { CatalogRepository } from '../../core/repositories/CatalogRepository.js';
import { FoodCatalogItem } from '../../core/entities/FoodCatalogItem.js';

// CatalogRepository que lee y edita el catálogo en la API remota.
// Los elementos nuevos los crea el servidor al registrar una comida o ejercicio.
export class HttpCatalogRepository extends CatalogRepository {
    constructor(api) {
        super();
        this.api = api;
    }

    async findByName(name) {
        const wanted = String(name).trim().toLowerCase();
        const items = await this.api.get('/catalog', { q: String(name).trim() });
        const match = items.find(item => item.name.toLowerCase() === wanted);
        return match ? toCatalogItem(match) : null;
    }

    async getAll() {
        return (await this.api.get('/catalog')).map(toCatalogItem);
    }

    async save() {
        throw new Error('En modo servidor el catálogo se actualiza al registrar una entrada');
    }

    async update(item) {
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
