import { createHmac, timingSafeEqual } from 'node:crypto';

// JWT HS256 mínimo con node:crypto (sin dependencias externas)
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const sign = (data, secret) => createHmac('sha256', secret).update(data).digest();

export function signToken(payload, secret, ttlSeconds) {
    const now = Math.floor(Date.now() / 1000);
    const exp = now + ttlSeconds;
    const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ ...payload, iat: now, exp })}`;

    return {
        token: `${unsigned}.${sign(unsigned, secret).toString('base64url')}`,
        expiresAt: new Date(exp * 1000).toISOString()
    };
}

// Regresa el payload si la firma y la expiración son válidas; si no, null
export function verifyToken(token, secret) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;

    const [header, body, signature] = parts;
    const expected = sign(`${header}.${body}`, secret);
    const given = Buffer.from(signature, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

    try {
        const { alg } = JSON.parse(Buffer.from(header, 'base64url'));
        const payload = JSON.parse(Buffer.from(body, 'base64url'));
        if (alg !== 'HS256') return null;
        if (typeof payload.exp !== 'number' || payload.exp <= Math.floor(Date.now() / 1000)) return null;
        return payload;
    } catch {
        return null;
    }
}
