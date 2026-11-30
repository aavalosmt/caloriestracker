export class PgUserRepository {
    constructor(pool) {
        this.pool = pool;
    }

    async findByEmail(email) {
        const { rows } = await this.pool.query(
            'SELECT id, email, password_hash FROM users WHERE lower(email) = lower($1)',
            [String(email).trim()]
        );
        return rows[0] || null;
    }

    async findById(id) {
        const { rows } = await this.pool.query(
            `SELECT id, email, password_hash,
                    floor(extract(epoch FROM password_changed_at))::bigint AS "passwordChangedAt"
             FROM users WHERE id = $1`,
            [id]
        );
        if (!rows[0]) return null;
        return { ...rows[0], passwordChangedAt: Number(rows[0].passwordChangedAt) };
    }

    async updatePassword(id, passwordHash) {
        await this.pool.query(
            'UPDATE users SET password_hash = $2, password_changed_at = now() WHERE id = $1',
            [id, passwordHash]
        );
    }

    // Lanza un error con code '23505' si el email ya existe
    async create(email, passwordHash) {
        const { rows } = await this.pool.query(
            'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email',
            [String(email).trim(), passwordHash]
        );
        return rows[0];
    }
}
