import express from 'express';
import { checkRegistration } from '../auth/registration.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { signToken } from '../auth/jwt.js';
import { PgUserRepository } from '../repositories/PgUserRepository.js';
import { FoodCatalogItem } from '../../../src/core/entities/FoodCatalogItem.js';
import { createUserContext } from '../context.js';
import { HttpError, notFound } from './errors.js';
import { requireAuth, rateLimit } from './middleware.js';
import { requireDate, requireId, isIsoDate, parseEntry, parseCatalogItem, parseMetrics, parseCredentials, parsePasswordChange } from './validate.js';
import { CatalogNormalizer } from '../catalog/CatalogNormalizer.js';
import { createNutritionAgent } from '../ai/nutritionAgent.js';
import { handleEntriesFromText } from './fromText.js';
import { serializeDay, serializeEntry, serializeCatalogItem, serializeMetrics } from './serializers.js';

const MAX_RANGE_DAYS = 400;
const DAY_MS = 24 * 60 * 60 * 1000;

export function createApiRouter({
    pool,
    config,
    nutritionAgent = createNutritionAgent({ apiKey: config.geminiApiKey, model: config.geminiModel })
}) {
    const router = express.Router();
    const users = new PgUserRepository(pool);
    const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 });

    const issueToken = user => ({
        ...signToken({ sub: user.id, email: user.email }, config.jwtSecret, config.jwtTtlDays * 24 * 60 * 60),
        user: { id: user.id, email: user.email }
    });

    // ---------- Público ----------

    router.get('/health', async (req, res) => {
        try {
            await pool.query('SELECT 1');
            res.json({ status: 'ok' });
        } catch {
            res.status(503).json({ status: 'error', message: 'Sin conexión con la base de datos' });
        }
    });

    router.post('/auth/register', authLimiter, async (req, res) => {
        const blocked = checkRegistration(config, req.body?.code);
        if (blocked) throw new HttpError(blocked.status, blocked.code, blocked.message);
        const { email, password } = parseCredentials(req.body);

        try {
            const user = await users.create(email, await hashPassword(password));
            res.status(201).json(issueToken(user));
        } catch (error) {
            if (error.code === '23505') throw new HttpError(409, 'email_taken', 'Ese email ya está registrado');
            throw error;
        }
    });

    router.post('/auth/login', authLimiter, async (req, res) => {
        const email = typeof req.body?.email === 'string' ? req.body.email : '';
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        const user = email && password ? await users.findByEmail(email) : null;

        if (!user || !(await verifyPassword(password, user.password_hash))) {
            throw new HttpError(401, 'invalid_credentials', 'Email o contraseña incorrectos');
        }
        res.json(issueToken(user));
    });

    // ---------- Requiere token ----------

    router.use(requireAuth({ secret: config.jwtSecret, users }));
    router.use((req, res, next) => {
        req.ctx = createUserContext(pool, req.user.id);
        next();
    });

    router.get('/auth/me', (req, res) => {
        res.json({ id: req.user.id, email: req.user.email });
    });

    // Cambia la contraseña e invalida los demás tokens; regresa uno nuevo
    router.put('/auth/password', authLimiter, async (req, res) => {
        const { currentPassword, newPassword } = parsePasswordChange(req.body);
        if (!(await verifyPassword(currentPassword, req.user.passwordHash))) {
            throw new HttpError(401, 'invalid_credentials', 'La contraseña actual no es correcta');
        }

        await users.updatePassword(req.user.id, await hashPassword(newPassword));
        res.json(issueToken(req.user));
    });

    // Días
    router.get('/days', async (req, res) => {
        const from = requireDate(req.query.from, 'from');
        const to = requireDate(req.query.to, 'to');
        const span = (Date.parse(to) - Date.parse(from)) / DAY_MS;
        if (span < 0) throw new HttpError(400, 'validation_error', 'from debe ser anterior o igual a to');
        if (span >= MAX_RANGE_DAYS) throw new HttpError(400, 'validation_error', `El rango máximo es de ${MAX_RANGE_DAYS} días`);

        const days = await req.ctx.logRepository.getRangeSummary(from, to);
        res.json(days.map(serializeDay));
    });

    router.get('/days/history-range', async (req, res) => {
        const range = await req.ctx.logRepository.getFullHistoryRange();
        if (!range) throw new HttpError(404, 'no_history', 'Todavía no hay registros');
        res.json(range);
    });

    router.get('/days/:date', async (req, res) => {
        const date = requireDate(req.params.date);
        res.json(serializeDay(await req.ctx.getDayDetails.execute(date)));
    });

    router.put('/days/:date/metrics', async (req, res) => {
        const date = requireDate(req.params.date);
        await req.ctx.manageCatalog.savePhysicalMetrics(date, parseMetrics(req.body));
        res.json(serializeMetrics(await req.ctx.logRepository.getDayDetails(date)));
    });

    router.get('/metrics/latest', async (req, res) => {
        const onOrBefore = req.query.onOrBefore ?? new Date().toISOString().slice(0, 10);
        if (!isIsoDate(onOrBefore)) throw new HttpError(400, 'validation_error', 'onOrBefore debe ser YYYY-MM-DD');
        res.json(await req.ctx.logRepository.getLastMetricsBeforeOrOn(onOrBefore));
    });

    // Registros
    router.post('/days/:date/entries', async (req, res) => {
        const date = requireDate(req.params.date);
        const entry = await req.ctx.manageLogEntry.add({ ...parseEntry(req.body), date });
        res.status(201).json(serializeEntry(await req.ctx.logRepository.getEntry(entry.id)));
    });

    router.post(
        '/days/:date/entries/from-text',
        rateLimit({ windowMs: 60 * 1000, max: 20 }),
        handleEntriesFromText({ nutritionAgent })
    );

    router.put('/entries/:id', async (req, res) => {
        const id = requireId(req.params.id);
        const existing = await req.ctx.logRepository.getEntry(id);
        if (!existing) throw notFound('Registro');

        await req.ctx.manageLogEntry.update(id, { ...parseEntry(req.body), date: existing.date });
        res.json(serializeEntry(await req.ctx.logRepository.getEntry(id)));
    });

    router.delete('/entries/:id', async (req, res) => {
        const id = requireId(req.params.id);
        if (!(await req.ctx.logRepository.deleteEntry(id))) throw notFound('Registro');
        res.status(204).end();
    });

    // Catálogo
    router.get('/catalog', async (req, res) => {
        const search = typeof req.query.q === 'string' ? req.query.q : '';
        const items = await req.ctx.catalogRepository.getAll(search);
        res.json(items.map(serializeCatalogItem));
    });

    // Normalización: unir "Milanesa 120g", "Milanesa 100g"... en un artículo por 100 g / 100 ml
    const normalizer = new CatalogNormalizer(pool);

    router.get('/catalog/normalization', async (req, res) => {
        res.json({ groups: await normalizer.plan(req.user.id) });
    });

    router.post('/catalog/normalization', async (req, res) => {
        const groups = req.body?.groups;
        if (!Array.isArray(groups) || groups.length === 0 || groups.length > 2000) {
            throw new HttpError(400, 'validation_error', 'groups debe ser una lista con al menos un grupo');
        }
        const decisions = groups.map(g => ({
            key: String(g?.key ?? ''), name: g?.name, base: g?.base,
            calories: g?.calories, protein: g?.protein ?? 0, carbs: g?.carbs ?? 0, fat: g?.fat ?? 0
        }));
        res.json(await normalizer.apply(req.user.id, decisions));
    });

    router.put('/catalog/:id', async (req, res) => {
        const id = requireId(req.params.id);
        if (!(await req.ctx.catalogRepository.getById(id))) throw notFound('Elemento del catálogo');

        try {
            await req.ctx.catalogRepository.update(new FoodCatalogItem({ ...parseCatalogItem(req.body), id }));
        } catch (error) {
            if (error.code === '23505') throw new HttpError(409, 'name_taken', 'Ya existe otro elemento con ese nombre');
            throw error;
        }
        res.json(serializeCatalogItem(await req.ctx.catalogRepository.getById(id)));
    });

    router.delete('/catalog/:id', async (req, res) => {
        const id = requireId(req.params.id);
        if (!(await req.ctx.catalogRepository.delete(id))) throw notFound('Elemento del catálogo');
        res.status(204).end();
    });

    return router;
}
