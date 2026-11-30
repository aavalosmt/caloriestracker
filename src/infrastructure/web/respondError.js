import { RemoteError } from '../api/errors.js';

// En los controladores: los errores de la API se mandan al manejador central
// (pantalla de sin conexión, login, etc.); los demás responden 500 como antes.
export function respondError(res, next, error, message) {
    if (error instanceof RemoteError) return next(error);

    console.error(error);
    if (res.headersSent) return res.end();
    res.status(500).send(message);
}
