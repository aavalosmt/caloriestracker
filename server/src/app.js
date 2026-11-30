import express from 'express';
import { createApiRouter } from './http/apiRouter.js';
import { errorHandler } from './http/errors.js';
import { securityHeaders } from './http/middleware.js';

export function createApp({ pool, config, nutritionAgent }) {
    const app = express();

    app.disable('x-powered-by');
    app.set('trust proxy', 1); // Railway pone un proxy delante: así req.ip es la IP real

    app.use(securityHeaders);
    app.use(express.json({ limit: '100kb' }));

    app.use('/api/v1', createApiRouter({ pool, config, nutritionAgent }));

    app.use((req, res) => {
        res.status(404).json({ error: { code: 'not_found', message: 'Ruta no encontrada' } });
    });
    app.use(errorHandler);

    return app;
}
