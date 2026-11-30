// Crea una cuenta directamente en la base (sirve aunque ALLOW_REGISTRATION=false).
// Uso: DATABASE_URL=... node scripts/create-user.js tu@email.com
// La contraseña se pide por consola para que no quede en el historial.
import readline from 'node:readline/promises';
import { createPool } from '../src/db/pool.js';
import { hashPassword } from '../src/auth/password.js';
import { PgUserRepository } from '../src/repositories/PgUserRepository.js';
import { parseCredentials } from '../src/http/validate.js';

const email = process.argv[2];
if (!process.env.DATABASE_URL || !email) {
    console.error('Uso: DATABASE_URL=... node scripts/create-user.js tu@email.com');
    process.exit(1);
}

let password = process.env.NEW_USER_PASSWORD;
if (!password) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    password = await rl.question('Contraseña (mínimo 8 caracteres): ');
    rl.close();
}

const pool = createPool(process.env.DATABASE_URL);
try {
    const credentials = parseCredentials({ email, password });
    const user = await new PgUserRepository(pool).create(credentials.email, await hashPassword(credentials.password));
    console.log(`Usuario creado: ${user.email} (id ${user.id})`);
} catch (error) {
    console.error(error.code === '23505' ? 'Ese email ya existe' : (error.details?.join(', ') || error.message));
    process.exitCode = 1;
} finally {
    await pool.end();
}
