/**
 * Contrato para el catálogo de alimentos y ejercicios frecuentes.
 * Implementaciones: SQLiteCatalogRepository (local). Próximas: PgCatalogRepository
 * (servidor) y HttpCatalogRepository (escritorio conectado a la API).
 */
export class CatalogRepository {
    // Busca un elemento por nombre (sin distinguir mayúsculas). Regresa FoodCatalogItem o null
    async findByName(name) {
        throw new Error('Método findByName() no implementado');
    }

    // Todos los elementos ordenados por nombre (para autocompletar en el formulario)
    async getAll() {
        throw new Error('Método getAll() no implementado');
    }

    // Guarda un elemento nuevo (si el nombre ya existe, lo actualiza)
    async save(catalogItem) {
        throw new Error('Método save() no implementado');
    }

    // Actualiza un elemento existente por su id
    async update(catalogItem) {
        throw new Error('Método update() no implementado');
    }

    // Elimina un elemento por su id
    async delete(id) {
        throw new Error('Método delete() no implementado');
    }
}
