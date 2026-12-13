import express from 'express';
import { CalendarController } from '../../../src/infrastructure/web/controllers/CalendarController.js';
import { DayController } from '../../../src/infrastructure/web/controllers/DayController.js';
import { PgUserRepository } from '../repositories/PgUserRepository.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { rateLimit } from '../http/middleware.js';
import { createWebContainer, liveContainer, requestContext } from './container.js';
import { setSessionCookie, clearSessionCookie, userFromSession } from './session.js';

// CSP de las páginas: scripts propios en línea + Tailwind y Chart.js desde jsDelivr
const CSP = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'"
].join('; ');

/**
 * Interfaz web: las mismas vistas y controladores de la app de escritorio,
 * con sesión por navegador (cookie) y datos directo de PostgreSQL.
 */
export function createWebRouter({ pool, config }) {
    const router = express.Router();
    const users = new PgUserRepository(pool);
    const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 });
    const calendar = new CalendarController(liveContainer);
    const day = new DayController(liveContainer);

    router.use(express.urlencoded({ extended: false, limit: '100kb' }));

    router.use((req, res, next) => {
        res.set('Content-Security-Policy', CSP);
        // La API usa no-referrer; con esa política los formularios mandan "Origin: null"
        // y el chequeo de origen fallaría. En las páginas basta con same-origin.
        res.set('Referrer-Policy', 'same-origin');
        res.locals.features = { pdf: false, web: true };

        // Mismo envoltorio de layout que la app de escritorio (src/app.js)
        const render = res.render.bind(res);
        res.render = (view, options = {}) => {
            render(view, options, (err, html) => {
                if (err) return next(err);
                render('layouts/main', { ...options, body: html });
            });
        };
        next();
    });

    // Un POST desde otro sitio se rechaza (además de SameSite=Lax en la cookie)
    router.use((req, res, next) => {
        if (req.method !== 'POST' || !req.headers.origin) return next();
        let originHost;
        try {
            originHost = new URL(req.headers.origin).host;
        } catch {
            originHost = null;
        }
        const allowed = [req.headers.host, req.headers['x-forwarded-host']].filter(Boolean);
        if (!originHost || !allowed.includes(originHost)) {
            return res.status(403).send('Origen no permitido');
        }
        next();
    });

    // Sesión: deja al usuario (o null) disponible para las vistas
    router.use(async (req, res, next) => {
        const user = await userFromSession(req, users, config.jwtSecret);
        req.webUser = user;
        res.locals.connection = { mode: 'web', loggedIn: Boolean(user), email: user?.email || null };
        next();
    });

    // ---------- Inicio de sesión ----------
    const renderLogin = (res, { status = 200, error = null, email = '' } = {}) =>
        res.status(status).render('web_login', { error, email });

    router.get('/login', (req, res) => {
        if (req.webUser) return res.redirect('/');
        renderLogin(res);
    });

    router.post('/login', async (req, res) => {
        const body = req.body || {};
        const email = typeof body.email === 'string' ? body.email.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        try {
            loginLimiter(req, res, () => {});
        } catch {
            return renderLogin(res, { status: 429, error: 'Demasiados intentos. Espera unos minutos.', email });
        }

        const user = email && password ? await users.findByEmail(email) : null;
        if (!user || !(await verifyPassword(password, user.password_hash))) {
            return renderLogin(res, { status: 401, error: 'Email o contraseña incorrectos', email });
        }
        setSessionCookie(req, res, user, config);
        res.redirect('/');
    });

    router.post('/logout', (req, res) => {
        clearSessionCookie(req, res);
        res.redirect('/login');
    });

    // ---------- Todo lo demás requiere sesión ----------
    router.use((req, res, next) => {
        if (!req.webUser) {
            return req.method === 'GET' ? res.redirect('/login') : res.status(401).send('Inicia sesión de nuevo');
        }
        requestContext.run({ user: req.webUser, container: createWebContainer(pool, req.webUser.id) }, next);
    });

    const renderAccount = (req, res, { status = 200, error = null, notice = null } = {}) =>
        res.status(status).render('web_account', { email: req.webUser.email, error, notice });

    router.get('/cuenta', (req, res) => {
        renderAccount(req, res, { notice: req.query.aviso === 'password' ? 'Contraseña actualizada.' : null });
    });

    router.post('/cuenta/password', async (req, res) => {
        const { currentPassword = '', newPassword = '', confirmPassword = '' } = req.body || {};
        try {
            loginLimiter(req, res, () => {});
        } catch {
            return renderAccount(req, res, { status: 429, error: 'Demasiados intentos. Espera unos minutos.' });
        }
        if (newPassword.length < 8 || newPassword.length > 200) {
            return renderAccount(req, res, { status: 400, error: 'La nueva contraseña debe tener entre 8 y 200 caracteres' });
        }
        if (newPassword !== confirmPassword) {
            return renderAccount(req, res, { status: 400, error: 'La nueva contraseña y su confirmación no coinciden' });
        }
        if (!(await verifyPassword(currentPassword, req.webUser.password_hash))) {
            return renderAccount(req, res, { status: 400, error: 'La contraseña actual no es correcta' });
        }

        await users.updatePassword(req.webUser.id, await hashPassword(newPassword));
        setSessionCookie(req, res, req.webUser, config); // las demás sesiones quedan cerradas
        res.redirect('/cuenta?aviso=password');
    });

    // ---------- Calendario y día (controladores de la app de escritorio) ----------
    router.get('/', calendar.renderCalendar);
    router.get('/day/:date', day.renderDay);
    router.post('/day/:date/log', day.addLog);
    router.post('/day/:date/log/update/:id', day.updateLog);
    router.post('/day/:date/log/delete/:id', day.deleteLog);
    router.post('/day/:date/metrics', day.saveMetrics);

    return router;
}
