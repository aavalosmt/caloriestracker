import { ApiClient } from '../api/ApiClient.js';
import { createLocalContainer, createRemoteContainer, CONTAINER_KEYS } from '../../container.js';

/**
 * Decide de dónde salen los datos (SQLite local o API remota) y guarda la sesión.
 * Expone `container`, un contenedor "vivo": los controladores lo reciben una vez
 * y, al cambiar de modo o de sesión, sus llamadas van solas al contenedor nuevo.
 */
export class ConnectionManager {
    constructor(settings, { createLocal = createLocalContainer, createRemote = createRemoteContainer, fetchImpl } = {}) {
        this.settings = settings;
        this.createLocal = createLocal;
        this.createRemote = createRemote;
        this.fetchImpl = fetchImpl;
        this.current = null;
        this.rebuild();
        this.container = createLiveContainer(() => this.current);
    }

    get mode() {
        return this.settings.get('dataSource') === 'remote' ? 'remote' : 'local';
    }

    get isLoggedIn() {
        return Boolean(this.settings.get('token'));
    }

    // Lo que necesita la vista para mostrar el estado de la conexión
    get status() {
        return {
            mode: this.mode,
            email: this.settings.get('email'),
            apiBaseUrl: this.settings.get('apiBaseUrl'),
            loggedIn: this.isLoggedIn
        };
    }

    // Requiere sesión: modo servidor sin token
    get needsLogin() {
        return this.mode === 'remote' && !this.isLoggedIn;
    }

    rebuild() {
        this.api = new ApiClient({
            baseUrl: this.settings.get('apiBaseUrl'),
            getToken: () => this.settings.get('token'),
            onUnauthorized: () => this.settings.update({ token: null }),
            ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {})
        });
        this.current = this.mode === 'remote' ? this.createRemote(this.api) : this.createLocal();
    }

    async login(email, password, apiBaseUrl) {
        const baseUrl = String(apiBaseUrl || this.settings.get('apiBaseUrl') || '').trim().replace(/\/+$/, '');
        const client = new ApiClient({ baseUrl, ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}) });
        const session = await client.login(String(email).trim(), password);

        this.settings.update({ apiBaseUrl: baseUrl, email: session.user.email, token: session.token, dataSource: 'remote' });
        this.rebuild();
        return session.user;
    }

    logout() {
        this.settings.update({ token: null });
        this.rebuild();
    }

    useLocal() {
        this.settings.update({ dataSource: 'local' });
        this.rebuild();
    }

    useRemote() {
        this.settings.update({ dataSource: 'remote' });
        this.rebuild();
    }

    async changePassword(currentPassword, newPassword) {
        const session = await this.api.changePassword(currentPassword, newPassword);
        this.settings.update({ token: session.token });
    }
}

// Objeto con las mismas llaves que un contenedor, que delega en el actual
function createLiveContainer(getCurrent) {
    const live = {};
    for (const key of CONTAINER_KEYS) {
        live[key] = new Proxy({}, {
            get(_, prop) {
                const target = getCurrent()[key];
                const value = target[prop];
                return typeof value === 'function' ? value.bind(target) : value;
            }
        });
    }
    return live;
}
