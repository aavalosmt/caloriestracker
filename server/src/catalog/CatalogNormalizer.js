import { buildNormalizationPlan, groupKey } from '../../../src/core/catalog/normalizeCatalog.js';

const TOLERANCE = 0.01; // kcal / g por día

// Registros "viejos" (por porción) que usan un artículo: por id, o por nombre si no tienen id
const OLD_ENTRY_MATCH = `user_id = $1 AND serving_unit = 'porción' AND serving_amount = 1
    AND (catalog_item_id = $2 OR (catalog_item_id IS NULL AND lower(trim(description)) = lower(trim($3))))`;

/**
 * Normaliza el catálogo de UN usuario: arma la propuesta y la aplica en una
 * transacción que comprueba que ningún total diario cambie.
 */
export class CatalogNormalizer {
    constructor(pool) {
        this.pool = pool;
    }

    async plan(userId, base = 100, db = this.pool) {
        const { rows: items } = await db.query(
            `SELECT id, name, type, calories, protein, carbs, fat,
                    serving_amount AS "servingAmount", serving_unit AS "servingUnit"
             FROM food_catalog WHERE user_id = $1`,
            [userId]
        );
        const { rows: counts } = await db.query(
            `SELECT f.id, count(e.id)::int AS n
             FROM food_catalog f
             JOIN log_entries e ON e.user_id = f.user_id
              AND e.serving_unit = 'porción' AND e.serving_amount = 1
              AND (e.catalog_item_id = f.id OR (e.catalog_item_id IS NULL AND lower(trim(e.description)) = lower(trim(f.name))))
             WHERE f.user_id = $1
             GROUP BY f.id`,
            [userId]
        );
        const plan = buildNormalizationPlan(items, new Map(counts.map(r => [r.id, r.n])), base);

        // Si el nombre ya lo usa otro artículo medido distinto (p. ej. "Milanesa" por porción),
        // sugiere un nombre que no choque; el usuario puede cambiarlo.
        const inGroups = new Set(plan.flatMap(g => g.variants.map(v => v.id)));
        const taken = new Map(items.filter(i => !inGroups.has(i.id))
            .map(i => [i.name.trim().toLowerCase(), i]));
        for (const group of plan) {
            const other = taken.get(group.name.toLowerCase());
            if (other && (other.servingUnit !== group.unit || other.type !== group.type)) {
                group.note = `Ya tienes "${other.name}" por ${other.servingUnit}; se sugiere otro nombre para no mezclarlos.`;
                let candidate = `${group.name} (${group.unit})`;
                for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${group.name} (${group.unit}) ${n}`;
                group.name = candidate;
            }
        }
        return plan;
    }

    /**
     * @param decisions [{ key, name, base, calories, protein, carbs, fat }] solo de los grupos a aplicar
     * @returns { groups, itemsRemoved, entriesConverted, skipped: [{ name, reason }] }
     */
    async apply(userId, decisions) {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            await client.query('SELECT id FROM food_catalog WHERE user_id = $1 FOR UPDATE', [userId]);

            const before = await dailyTotals(client, userId);
            const plan = new Map((await this.plan(userId, 100, client)).map(group => [group.key, group]));
            const canonicalByName = new Map(); // nombre final -> { id, unit, type }
            const result = { groups: 0, itemsRemoved: 0, entriesConverted: 0, skipped: [] };

            for (const decision of decisions) {
                const group = plan.get(decision.key);
                if (!group) continue; // ya aplicado o el catálogo cambió

                const name = String(decision.name || '').trim();
                const values = ['base', 'calories', 'protein', 'carbs', 'fat'].map(f => Number(decision[f]));
                const [base, calories, protein, carbs, fat] = values;
                if (!name || name.length > 200) { result.skipped.push({ name: group.name, reason: 'Nombre vacío o demasiado largo' }); continue; }
                if (!(base > 0 && base <= 1000) || values.slice(1).some(v => !Number.isFinite(v) || v < 0)) {
                    result.skipped.push({ name, reason: 'Valores inválidos' });
                    continue;
                }

                const variantIds = new Set(group.variants.map(v => v.id));
                const nameKey = groupKey(name);
                let canonical = canonicalByName.get(nameKey);

                if (canonical && (canonical.unit !== group.unit || canonical.type !== group.type)) {
                    result.skipped.push({ name, reason: 'Otro grupo con ese nombre usa otra unidad o tipo' });
                    continue;
                }

                if (!canonical) {
                    const { rows: [existing] } = await client.query(
                        `SELECT id, type, serving_unit FROM food_catalog WHERE user_id = $1 AND lower(name) = lower($2)`,
                        [userId, name]
                    );
                    if (existing && !variantIds.has(existing.id)
                        && (existing.serving_unit !== group.unit || existing.type !== group.type)) {
                        result.skipped.push({ name, reason: 'Ya existe un artículo con ese nombre que no se mide en ' + group.unit });
                        continue;
                    }
                    if (existing) {
                        await client.query(
                            `UPDATE food_catalog SET name = $3, type = $4, calories = $5, protein = $6, carbs = $7, fat = $8,
                                    serving_amount = $9, serving_unit = $10, updated_at = now()
                             WHERE user_id = $1 AND id = $2`,
                            [userId, existing.id, name, group.type, calories, protein, carbs, fat, base, group.unit]
                        );
                        canonical = { id: existing.id, unit: group.unit, type: group.type };
                    } else {
                        const { rows: [created] } = await client.query(
                            `INSERT INTO food_catalog (user_id, name, type, calories, protein, carbs, fat, serving_amount, serving_unit)
                             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
                            [userId, name, group.type, calories, protein, carbs, fat, base, group.unit]
                        );
                        canonical = { id: created.id, unit: group.unit, type: group.type };
                    }
                    canonicalByName.set(nameKey, canonical);
                }

                for (const variant of group.variants) {
                    // Registros viejos -> gramos, conservando su total (cada uno con sus propios valores)
                    const converted = await client.query(
                        `UPDATE log_entries SET
                            description = $4,
                            calories = calories * $5 / $6, protein = protein * $5 / $6,
                            carbs = carbs * $5 / $6, fat = fat * $5 / $6,
                            quantity = quantity * $6,
                            serving_amount = $5, serving_unit = $7,
                            catalog_item_id = $8, updated_at = now()
                         WHERE ${OLD_ENTRY_MATCH}`,
                        [userId, variant.id, variant.name, name, base, variant.amount, group.unit, canonical.id]
                    );
                    result.entriesConverted += converted.rowCount;

                    if (variant.id === canonical.id) continue;
                    // Registros nuevos que apuntaban a la variante: al artículo unificado
                    await client.query(
                        'UPDATE log_entries SET catalog_item_id = $3 WHERE user_id = $1 AND catalog_item_id = $2',
                        [userId, variant.id, canonical.id]
                    );
                    const removed = await client.query('DELETE FROM food_catalog WHERE user_id = $1 AND id = $2', [userId, variant.id]);
                    result.itemsRemoved += removed.rowCount;
                }
                result.groups++;
            }

            const after = await dailyTotals(client, userId);
            const changed = compareTotals(before, after);
            if (changed.length) {
                throw new Error(`Los totales de ${changed.length} día(s) cambiarían (${changed.slice(0, 3).join(', ')}); no se aplicó nada`);
            }

            await client.query('COMMIT');
            return result;
        } catch (error) {
            await client.query('ROLLBACK').catch(() => {});
            throw error;
        } finally {
            client.release();
        }
    }
}

async function dailyTotals(db, userId) {
    const { rows } = await db.query(
        `SELECT to_char(date, 'YYYY-MM-DD') AS date,
                SUM(CASE WHEN type = 'ingest' THEN 1 ELSE -1 END * calories * quantity / serving_amount) AS net,
                SUM(CASE WHEN type = 'ingest' THEN protein * quantity / serving_amount ELSE 0 END) AS protein,
                SUM(CASE WHEN type = 'ingest' THEN carbs * quantity / serving_amount ELSE 0 END) AS carbs,
                SUM(CASE WHEN type = 'ingest' THEN fat * quantity / serving_amount ELSE 0 END) AS fat
         FROM log_entries WHERE user_id = $1 GROUP BY date`,
        [userId]
    );
    return new Map(rows.map(r => [r.date, [r.net, r.protein, r.carbs, r.fat].map(Number)]));
}

function compareTotals(before, after) {
    const dates = new Set([...before.keys(), ...after.keys()]);
    return [...dates].filter(date => {
        const a = before.get(date) || [0, 0, 0, 0];
        const b = after.get(date) || [0, 0, 0, 0];
        return a.some((value, i) => Math.abs(value - b[i]) > TOLERANCE);
    }).sort();
}
