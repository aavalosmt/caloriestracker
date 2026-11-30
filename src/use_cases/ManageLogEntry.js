import { LogEntry } from '../core/entities/LogEntry.js';
import { FoodCatalogItem } from '../core/entities/FoodCatalogItem.js';

export class ManageLogEntry {
    /**
     * @param {{ syncCatalog?: boolean }} options  syncCatalog=false cuando el repositorio
     *   de registros ya actualiza el catálogo por su cuenta (p. ej. la API remota)
     */
    constructor(logRepository, catalogRepository, { syncCatalog = true } = {}) {
        this.logRepository = logRepository;
        this.catalogRepository = catalogRepository;
        this.syncCatalog = syncCatalog;
    }

    // Añade un registro al día y guarda (o actualiza) su porción base en el catálogo
    async add(entryData) {
        const entry = new LogEntry(validate(entryData));

        if (!this.syncCatalog) {
            return await this.logRepository.addEntry(entry);
        }

        // 1. El catálogo guarda los valores POR PORCIÓN BASE de este alimento/ejercicio
        const catalogValues = {
            name: entry.description,
            calories: entry.getBaseCalories(),
            type: entry.type,
            protein: entry.getBaseProtein(),
            carbs: entry.getBaseCarbs(),
            fat: entry.getBaseFat(),
            servingAmount: entry.servingAmount,
            servingUnit: entry.servingUnit
        };

        const existing = await this.catalogRepository.findByName(entry.description);

        if (existing) {
            await this.catalogRepository.update(new FoodCatalogItem({ ...catalogValues, id: existing.id }));
            entry.catalogItemId = existing.id;
        } else {
            await this.catalogRepository.save(new FoodCatalogItem(catalogValues));
            const created = await this.catalogRepository.findByName(entry.description);
            entry.catalogItemId = created ? created.id : null;
        }

        // 2. El registro guarda una copia de la porción base + la cantidad consumida,
        //    así corregir el catálogo después no cambia días anteriores
        return await this.logRepository.addEntry(entry);
    }

    // Elimina un registro por ID
    async delete(id) {
        if (!id) throw new Error('El ID de registro es requerido');
        await this.logRepository.deleteEntry(id);
    }

    // Reescribe un registro. Para cambiar solo el gramaje basta con mandar otra `quantity`
    async update(id, entryData) {
        if (!id) throw new Error('El ID de registro es requerido');

        const entry = new LogEntry(validate(entryData));
        await this.logRepository.updateEntry(id, entry);

        return entry;
    }
}

function validate(data) {
    const description = String(data.description ?? '').trim();

    if (!description) throw new Error('La descripción es requerida');
    if (!['ingest', 'exercise'].includes(data.type)) throw new Error('Tipo inválido');

    for (const field of ['calories', 'protein', 'carbs', 'fat']) {
        const value = Number(data[field] ?? 0);
        if (!Number.isFinite(value) || value < 0) throw new Error(`Valor inválido en ${field}`);
    }

    for (const field of ['quantity', 'servingAmount']) {
        if (data[field] === undefined) continue;
        const value = Number(data[field]);
        if (!Number.isFinite(value) || value <= 0) throw new Error(`${field} debe ser mayor que 0`);
    }

    return { ...data, description };
}
