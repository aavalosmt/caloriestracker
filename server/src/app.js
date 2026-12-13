import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiRouter } from './http/apiRouter.js';
import { errorHandler } from './http/errors.js';
import { securityHeaders } from './http/middleware.js';
import { createWebRouter } from './web/webRouter.js';

// Vistas compartidas con la app de escritorio (en Docker: /app/src/views)
const VIEWS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/views');

export function createApp({ pool, config, nutritionAgent }) {
    const app = express();

    app.disable('x-powered-by');
    app.set('trust proxy', 1); // Railway pone un proxy delante: así req.ip es la IP real

    app.use(securityHeaders);
    app.use(express.json({ limit: '100kb' }));

    app.use('/api/v1', createApiRouter({ pool, config, nutritionAgent }));

    // Interfaz web en la raíz (la API sigue en /api/v1)
    if (config.webUi !== false) {
        app.set('view engine', 'ejs');
        app.set('views', VIEWS_DIR);
        app.use('/', createWebRouter({ pool, config }));
    }

    app.use((req, res) => {
        res.status(404).json({ error: { code: 'not_found', message: 'Ruta no encontrada' } });
    });
    app.use(errorHandler);

    return app;
}
