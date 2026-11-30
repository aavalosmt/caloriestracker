import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

import { createWebRoutes } from './infrastructure/web/routes/webRoutes.js';
import { createAccountRoutes } from './infrastructure/web/routes/accountRoutes.js';
import { initDatabase, dataDir } from './infrastructure/database/sqlite.js';
import { SettingsStore } from './infrastructure/config/SettingsStore.js';
import { ConnectionManager } from './infrastructure/config/ConnectionManager.js';
import { AuthRequiredError, OfflineError, ApiError } from './infrastructure/api/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * @param {{ connection: ConnectionManager }} deps  decide si los datos vienen de SQLite o de la API
 */
export function createApp({ connection }) {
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

    // Estado de la conexión para el encabezado; en modo servidor sin sesión, ir a /cuenta
    app.use((req, res, next) => {
        res.locals.connection = connection.status;
        if (connection.needsLogin && !req.path.startsWith('/cuenta')) {
            return res.redirect('/cuenta');
        }
        next();
    });

    app.use('/', createAccountRoutes(connection));
    app.use('/', createWebRoutes(connection.container));

    // Errores al hablar con el servidor
    app.use((err, req, res, next) => {
        if (err instanceof AuthRequiredError) {
            return res.redirect('/cuenta?aviso=expirada');
        }
        if (err instanceof OfflineError) {
            return res.status(503).render('offline', {
                message: 'No se pudo comunicar con el servidor. Revisa tu conexión a internet e inténtalo de nuevo.',
                retryUrl: req.method === 'GET' ? req.originalUrl : (req.get('Referer') || '/')
            });
        }
        if (err instanceof ApiError) {
            const detail = err.details?.length ? `: ${err.details.join(', ')}` : '';
            return res.status(err.status >= 400 && err.status < 500 ? err.status : 500)
                .send(`El servidor rechazó la operación (${err.message}${detail})`);
        }
        next(err);
    });

    return app;
}

/**
 * @param {number} port  0 = puerto libre aleatorio (Electron)
 * @param {{ secretBox?: { available: boolean, encrypt(s): string, decrypt(s): string } }} options
 *   secretBox cifra el token guardado (en Electron, con safeStorage)
 */
export async function startServer(port = 0, { secretBox } = {}) {
    await initDatabase();

    const connection = new ConnectionManager(new SettingsStore(dataDir, secretBox));
    const app = createApp({ connection });

    return new Promise((resolve) => {
        const server = app.listen(port, '127.0.0.1', () => {
            const actualPort = server.address().port;

            console.log(`Servidor iniciado en http://localhost:${actualPort} (datos: ${connection.mode})`);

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
