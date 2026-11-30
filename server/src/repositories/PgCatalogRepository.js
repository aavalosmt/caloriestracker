import { CatalogRepository } from '../../../src/core/repositories/CatalogRepository.js';
import { FoodCatalogItem } from '../../../src/core/entities/FoodCatalogItem.js';

const COLUMNS = 'id, name, type, calories, protein, carbs, fat, serving_amount, serving_unit';

// Catálogo de UN usuario. El nombre es único por usuario sin distinguir mayúsculas.
export class PgCatalogRepository extends CatalogRepository {
    constructor(pool, userId) {
        super();
        this.pool = pool;
        this.userId = userId;
    }

    async findByName(name) {
        const { rows } = await this.pool.query(
            `SELECT ${COLUMNS} FROM food_catalog WHERE user_id = $1 AND lower(name) = lower($2)`,
            [this.userId, String(name).trim()]
        );
        return rows[0] ? new FoodCatalogItem(rows[0]) : null;
    }

    async getById(id) {
        const { rows } = await this.pool.query(
            `SELECT ${COLUMNS} FROM food_catalog WHERE user_id = $1 AND id = $2`,
            [this.userId, id]
        );
        return rows[0] ? new FoodCatalogItem(rows[0]) : null;
    }

    // `search` opcional: filtra por nombre que contenga el texto
    async getAll(search = '') {
        const { rows } = await this.pool.query(
            `SELECT ${COLUMNS} FROM food_catalog
             WHERE user_id = $1 AND ($2 = '' OR name ILIKE '%' || $2 || '%')
             ORDER BY lower(name)`,
            [this.userId, String(search).trim()]
        );
        return rows.map(row => new FoodCatalogItem(row));
    }

    async save(item) {
        const { rows } = await this.pool.query(
            `INSERT INTO food_catalog (user_id, name, type, calories, protein, carbs, fat, serving_amount, serving_unit)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (user_id, lower(name)) DO UPDATE SET
                type = EXCLUDED.type,
                calories = EXCLUDED.calories,
                protein = EXCLUDED.protein,
                carbs = EXCLUDED.carbs,
                fat = EXCLUDED.fat,
                serving_amount = EXCLUDED.serving_amount,
                serving_unit = EXCLUDED.serving_unit,
                updated_at = now()
             RETURNING id`,
            [this.userId, item.name, item.type, item.calories, item.protein, item.carbs, item.fat,
                item.servingAmount, item.servingUnit]
        );
        item.id = rows[0].id;
        return item;
    }

    // Regresa true si el elemento existía (y era de este usuario)
    async update(item) {
        const result = await this.pool.query(
            `UPDATE food_catalog SET
                name = $3, type = $4, calories = $5, protein = $6, carbs = $7, fat = $8,
                serving_amount = $9, serving_unit = $10, updated_at = now()
             WHERE user_id = $1 AND id = $2`,
            [this.userId, item.id, item.name, item.type, item.calories, item.protein, item.carbs, item.fat,
                item.servingAmount, item.servingUnit]
        );
        return result.rowCount > 0;
    }

    async delete(id) {
        const result = await this.pool.query(
            'DELETE FROM food_catalog WHERE user_id = $1 AND id = $2',
            [this.userId, id]
        );
        return result.rowCount > 0;
    }
}
