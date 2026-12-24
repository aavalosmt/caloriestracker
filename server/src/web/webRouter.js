import express from 'express';
import { CalendarController } from '../../../src/infrastructure/web/controllers/CalendarController.js';
import { DayController } from '../../../src/infrastructure/web/controllers/DayController.js';
import { PgUserRepository } from '../repositories/PgUserRepository.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { checkRegistration, registrationNeedsCode } from '../auth/registration.js';
import { parseCredentials } from '../http/validate.js';
import { rateLimit } from '../http/middleware.js';
import { createWebContainer, liveContainer, requestContext } from './container.js';
import { CatalogNormalizer } from '../catalog/CatalogNormalizer.js';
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
        res.status(status).render('web_login', { error, email, registrationOpen: config.allowRegistration });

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

    // ---------- Registro (solo con ALLOW_REGISTRATION=true) ----------
    const renderRegister = (res, { status = 200, error = null, email = '' } = {}) =>
        res.status(status).render('web_register', { error, email, needsCode: registrationNeedsCode(config) });

    router.get('/registro', (req, res) => {
        if (req.webUser) return res.redirect('/');
        if (!config.allowRegistration) return res.redirect('/login');
        renderRegister(res);
    });

    router.post('/registro', async (req, res) => {
        if (!config.allowRegistration) return res.redirect('/login');
        const body = req.body || {};
        const email = typeof body.email === 'string' ? body.email.trim() : '';
        try {
            loginLimiter(req, res, () => {});
        } catch {
            return renderRegister(res, { status: 429, error: 'Demasiados intentos. Espera unos minutos.', email });
        }

        const blocked = checkRegistration(config, body.code);
        if (blocked) return renderRegister(res, { status: blocked.status, error: blocked.message, email });

        let credentials;
        try {
            credentials = parseCredentials({ email, password: body.password });
        } catch (error) {
            const message = (error.details || [error.message]).join('. ')
                .replace('password debe', 'La contraseña debe').replace('email no es', 'El email no es');
            return renderRegister(res, { status: 400, error: message, email });
        }
        if (body.password !== body.confirmPassword) {
            return renderRegister(res, { status: 400, error: 'La contraseña y su confirmación no coinciden', email });
        }

        try {
            const user = await users.create(credentials.email, await hashPassword(credentials.password));
            setSessionCookie(req, res, user, config);
            res.redirect('/');
        } catch (error) {
            if (error.code !== '23505') throw error;
            renderRegister(res, { status: 409, error: 'Ya existe una cuenta con ese email. Inicia sesión.', email });
        }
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

    // ---------- Normalizar catálogo (unificar "Milanesa 120g", "Milanesa 100g"...) ----------
    const normalizer = new CatalogNormalizer(pool);

    router.get('/catalogo/normalizar', async (req, res) => {
        const groups = await normalizer.plan(req.webUser.id);
        const result = req.query.hecho ? {
            groups: Number(req.query.g) || 0,
            itemsRemoved: Number(req.query.a) || 0,
            entriesConverted: Number(req.query.r) || 0,
            skipped: Number(req.query.s) || 0
        } : null;
        res.render('catalog_normalize', { groups, result, error: null });
    });

    router.post('/catalogo/normalizar', async (req, res) => {
        const body = req.body || {};
        const count = Math.min(Number(body.n) || 0, 2000);
        const decisions = [];
        for (let i = 0; i < count; i++) {
            if (body[`apply_${i}`] !== 'on') continue;
            decisions.push({
                key: String(body[`key_${i}`] || ''),
                name: body[`name_${i}`],
                base: body[`base_${i}`],
                calories: body[`calories_${i}`],
                protein: body[`protein_${i}`],
                carbs: body[`carbs_${i}`],
                fat: body[`fat_${i}`]
            });
        }
        try {
            const r = await normalizer.apply(req.webUser.id, decisions);
            res.redirect(`/catalogo/normalizar?hecho=1&g=${r.groups}&a=${r.itemsRemoved}&r=${r.entriesConverted}&s=${r.skipped.length}`);
        } catch (error) {
            console.error('Normalizar catálogo:', error);
            const groups = await normalizer.plan(req.webUser.id);
            res.status(500).render('catalog_normalize', { groups, result: null, error: error.message });
        }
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
