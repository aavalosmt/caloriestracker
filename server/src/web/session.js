import { signToken, verifyToken } from '../auth/jwt.js';

export const SESSION_COOKIE = 'ct_session';

export function readCookies(req) {
    const cookies = {};
    for (const part of String(req.headers.cookie || '').split(';')) {
        const index = part.indexOf('=');
        if (index < 0) continue;
        const name = part.slice(0, index).trim();
        try {
            cookies[name] = decodeURIComponent(part.slice(index + 1).trim());
        } catch {
            cookies[name] = part.slice(index + 1).trim();
        }
    }
    return cookies;
}

// Cookie httpOnly (JS no la lee), SameSite=Lax (no viaja en POST de otros sitios)
// y Secure cuando la conexión es HTTPS (en Railway, detrás de su proxy)
export function setSessionCookie(req, res, user, config) {
    const ttlSeconds = config.jwtTtlDays * 24 * 60 * 60;
    const { token } = signToken({ sub: user.id, email: user.email }, config.jwtSecret, ttlSeconds);
    const parts = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${ttlSeconds}`];
    if (req.secure) parts.push('Secure');
    res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req, res) {
    const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
    if (req.secure) parts.push('Secure');
    res.append('Set-Cookie', parts.join('; '));
}

// Usuario de la cookie, o null. Un token anterior al último cambio de contraseña no vale.
export async function userFromSession(req, users, secret) {
    const token = readCookies(req)[SESSION_COOKIE];
    const payload = token ? verifyToken(token, secret) : null;
    if (!payload) return null;

    const user = await users.findById(payload.sub);
    if (!user || payload.iat < user.passwordChangedAt) return null;
    return user;
}
