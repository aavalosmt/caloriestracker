import { ApiError, AuthRequiredError, OfflineError } from './errors.js';

/**
 * Cliente mínimo para la API /api/v1. `getToken` se consulta en cada petición,
 * así un login nuevo surte efecto sin reconstruir nada.
 */
export class ApiClient {
    constructor({ baseUrl, getToken = () => null, onUnauthorized = () => {}, timeoutMs = 15000, fetchImpl = fetch }) {
        this.baseUrl = String(baseUrl || '').replace(/\/+$/, '');
        this.getToken = getToken;
        this.onUnauthorized = onUnauthorized;
        this.timeoutMs = timeoutMs;
        this.fetch = fetchImpl;
    }

    async request(method, path, { body, query, auth = true } = {}) {
        if (!this.baseUrl) throw new OfflineError(new Error('No hay URL de servidor configurada'));

        const url = new URL(`${this.baseUrl}/api/v1${path}`);
        for (const [key, value] of Object.entries(query || {})) {
            if (value !== undefined && value !== null) url.searchParams.set(key, value);
        }

        const headers = { Accept: 'application/json' };
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (auth) {
            const token = this.getToken();
            if (!token) throw new AuthRequiredError();
            headers.Authorization = `Bearer ${token}`;
        }

        let response;
        try {
            response = await this.fetch(url, {
                method,
                headers,
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.timeout(this.timeoutMs)
            });
        } catch (error) {
            throw new OfflineError(error);
        }

        const text = await response.text();
        let data = null;
        if (text) {
            try {
                data = JSON.parse(text);
            } catch {
                throw new ApiError(response.status, 'invalid_response', 'Respuesta inesperada del servidor');
            }
        }

        if (response.ok) return data;

        const error = data?.error || {};
        if (response.status === 401 && auth) {
            this.onUnauthorized();
            throw new AuthRequiredError('Tu sesión expiró, vuelve a iniciar sesión');
        }
        if (response.status >= 500 || response.status === 502 || response.status === 503) {
            throw new OfflineError(new Error(error.message || `HTTP ${response.status}`));
        }
        throw new ApiError(response.status, error.code || 'http_error', error.message || `HTTP ${response.status}`, error.details);
    }

    get(path, query) { return this.request('GET', path, { query }); }
    post(path, body) { return this.request('POST', path, { body }); }
    put(path, body) { return this.request('PUT', path, { body }); }
    delete(path) { return this.request('DELETE', path); }

    // Sin token: inicia sesión y regresa { token, expiresAt, user }
    login(email, password) {
        return this.request('POST', '/auth/login', { body: { email, password }, auth: false });
    }

    changePassword(currentPassword, newPassword) {
        return this.put('/auth/password', { currentPassword, newPassword });
    }
}
