export const config = {
    port: Number(process.env.PORT) || 3000,
    databaseUrl: process.env.DATABASE_URL,
    jwtSecret: process.env.JWT_SECRET,
    jwtTtlDays: Number(process.env.JWT_TTL_DAYS) || 30,
    allowRegistration: process.env.ALLOW_REGISTRATION === 'true'
};

export function assertConfig(cfg = config) {
    if (!cfg.databaseUrl) {
        throw new Error('Falta la variable DATABASE_URL');
    }
    if (!cfg.jwtSecret || cfg.jwtSecret.length < 32) {
        throw new Error('JWT_SECRET debe existir y tener al menos 32 caracteres');
    }
}
