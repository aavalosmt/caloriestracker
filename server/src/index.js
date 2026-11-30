import { config, assertConfig } from './config.js';
import { createPool } from './db/pool.js';
import { createApp } from './app.js';

assertConfig();

const pool = createPool(config.databaseUrl);
const app = createApp({ pool, config });

const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`API de Calorias Tracker escuchando en el puerto ${config.port}`);
});

// Railway manda SIGTERM al redesplegar: cerramos conexiones con calma
const shutdown = () => {
    server.close(() => pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
