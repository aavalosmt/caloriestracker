import { verifyToken } from '../auth/jwt.js';
import { HttpError } from './errors.js';

// Cabeceras básicas de seguridad para una API JSON
export function securityHeaders(req, res, next) {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('Cache-Control', 'no-store');
    next();
}

// Exige "Authorization: Bearer <token>" y deja el usuario en req.user
export function requireAuth({ secret, users }) {
    return async (req, res, next) => {
        const [scheme, token] = String(req.headers.authorization || '').split(' ');
        const payload = scheme === 'Bearer' ? verifyToken(token, secret) : null;
        if (!payload) throw new HttpError(401, 'unauthorized', 'Token inválido o expirado');

        const user = await users.findById(payload.sub);
        // Un token emitido antes del último cambio de contraseña ya no sirve
        if (!user || payload.iat < user.passwordChangedAt) {
            throw new HttpError(401, 'unauthorized', 'Token inválido o expirado');
        }

        req.user = { id: user.id, email: user.email, passwordHash: user.password_hash };
        next();
    };
}

// Límite de intentos en memoria por IP (suficiente para una sola instancia)
export function rateLimit({ windowMs, max }) {
    const hits = new Map();

    return (req, res, next) => {
        const now = Date.now();
        const key = req.ip;
        const record = hits.get(key);

        if (!record || record.resetAt <= now) {
            hits.set(key, { count: 1, resetAt: now + windowMs });
        } else if (++record.count > max) {
            res.set('Retry-After', String(Math.ceil((record.resetAt - now) / 1000)));
            throw new HttpError(429, 'too_many_requests', 'Demasiados intentos, espera un momento');
        }

        if (hits.size > 10000) {
            for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
        }
        next();
    };
}
