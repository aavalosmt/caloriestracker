export class HttpError extends Error {
    constructor(status, code, message, details) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

export const notFound = (what = 'Recurso') => new HttpError(404, 'not_found', `${what} no encontrado`);

// Último middleware: convierte cualquier error en { error: { code, message } }
export function errorHandler(err, req, res, next) {
    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ error: { code: 'invalid_json', message: 'El cuerpo no es JSON válido' } });
    }
    if (err.type === 'entity.too.large') {
        return res.status(413).json({ error: { code: 'payload_too_large', message: 'El cuerpo es demasiado grande' } });
    }
    if (err instanceof HttpError) {
        const body = { code: err.code, message: err.message };
        if (err.details) body.details = err.details;
        return res.status(err.status).json({ error: body });
    }

    console.error(`[${req.method} ${req.originalUrl || req.url}]`, err);
    res.status(500).json({ error: { code: 'internal_error', message: 'Error interno del servidor' } });
}
