import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

import { createWebRoutes } from './infrastructure/web/routes/webRoutes.js';
import { initDatabase } from './infrastructure/database/sqlite.js';
import { createContainer } from './container.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(container = createContainer()) {
    const app = express();

    app.use(express.urlencoded({ extended: true }));

    app.set('view engine', 'ejs');
    app.set('views', path.join(__dirname, 'views'));

    app.use((req, res, next) => {
        const originalRender = res.render.bind(res);

        res.render = (view, options = {}) => {
            originalRender(view, options, (err, html) => {
                if (err) return next(err);

                originalRender('layouts/main', {
                    ...options,
                    body: html
                });
            });
        };

        next();
    });

    app.use('/', createWebRoutes(container));

    return app;
}

export async function startServer(port = 0) {
    await initDatabase();

    const app = createApp();

    return new Promise((resolve) => {
        const server = app.listen(port, () => {
            const actualPort = server.address().port;

            console.log(`Servidor iniciado en http://localhost:${actualPort}`);

            resolve({
                server,
                port: actualPort
            });
        });
    });
}

// Solo arranca directo si ejecutas: node src/app.js
if (process.argv[1] && process.argv[1].endsWith('app.js')) {
    startServer(process.env.PORT || 38471).catch((error) => {
        console.error('Error al iniciar la aplicación:', error);
    });
}
