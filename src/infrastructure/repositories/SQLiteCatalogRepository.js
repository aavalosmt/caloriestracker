import { CatalogRepository } from '../../core/repositories/CatalogRepository.js';
import { FoodCatalogItem } from '../../core/entities/FoodCatalogItem.js';
import { dbAsync } from '../database/sqlite.js';

export class SQLiteCatalogRepository extends CatalogRepository {
    async findByName(name) {
        const row = await dbAsync.get(
            'SELECT * FROM food_catalog WHERE LOWER(name) = LOWER(?)',
            [name.trim()]
        );

        return row ? new FoodCatalogItem(row) : null;
    }

    async save(catalogItem) {
        const sql = `
            INSERT INTO food_catalog (name, calories, type, protein, carbs, fat, serving_amount, serving_unit)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(name) DO UPDATE SET
                calories = excluded.calories,
                type = excluded.type,
                protein = excluded.protein,
                carbs = excluded.carbs,
                fat = excluded.fat,
                serving_amount = excluded.serving_amount,
                serving_unit = excluded.serving_unit
        `;

        return await dbAsync.run(sql, [
            catalogItem.name,
            catalogItem.calories,
            catalogItem.type,
            catalogItem.protein,
            catalogItem.carbs,
            catalogItem.fat,
            catalogItem.servingAmount,
            catalogItem.servingUnit
        ]);
    }

    async update(catalogItem) {
        const sql = `
            UPDATE food_catalog
            SET
                name = ?,
                calories = ?,
                type = ?,
                protein = ?,
                carbs = ?,
                fat = ?,
                serving_amount = ?,
                serving_unit = ?
            WHERE id = ?
        `;

        return await dbAsync.run(sql, [
            catalogItem.name,
            catalogItem.calories,
            catalogItem.type,
            catalogItem.protein,
            catalogItem.carbs,
            catalogItem.fat,
            catalogItem.servingAmount,
            catalogItem.servingUnit,
            catalogItem.id
        ]);
    }

    async delete(id) {
        return await dbAsync.run(
            'DELETE FROM food_catalog WHERE id = ?',
            [id]
        );
    }

    async getAll() {
        const rows = await dbAsync.all(
            'SELECT * FROM food_catalog ORDER BY name ASC'
        );

        return rows.map(row => new FoodCatalogItem(row));
    }
}