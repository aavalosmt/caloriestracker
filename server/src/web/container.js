import { AsyncLocalStorage } from 'node:async_hooks';
import { PgLogRepository } from '../repositories/PgLogRepository.js';
import { PgCatalogRepository } from '../repositories/PgCatalogRepository.js';
import { GetMonthSummary } from '../../../src/use_cases/GetMonthSummary.js';
import { GetDayDetails } from '../../../src/use_cases/GetDayDetails.js';
import { ManageLogEntry } from '../../../src/use_cases/ManageLogEntry.js';
import { ManageCatalog } from '../../../src/use_cases/ManageCatalog.js';

const KEYS = ['logRepository', 'catalogRepository', 'getMonthSummary', 'getDayDetails', 'manageLogEntry', 'manageCatalog'];

// Casos de uso de la interfaz web para UN usuario, leyendo directo de PostgreSQL
export function createWebContainer(pool, userId) {
    const logRepository = new PgLogRepository(pool, userId);
    const catalogRepository = new PgCatalogRepository(pool, userId);
    return {
        logRepository,
        catalogRepository,
        getMonthSummary: new GetMonthSummary(logRepository),
        getDayDetails: new GetDayDetails(logRepository),
        manageLogEntry: new ManageLogEntry(logRepository, catalogRepository),
        manageCatalog: new ManageCatalog(catalogRepository, logRepository)
    };
}

/**
 * Los controladores de escritorio reciben su contenedor una sola vez. En la web cada
 * petición es de un usuario distinto, así que se les da un contenedor "vivo" que
 * delega en el de la petición en curso (guardado en AsyncLocalStorage).
 */
export const requestContext = new AsyncLocalStorage();

export const liveContainer = Object.fromEntries(KEYS.map(key => [key, new Proxy({}, {
    get(_, prop) {
        const store = requestContext.getStore();
        if (!store) throw new Error('Contenedor web usado fuera de una petición autenticada');
        const target = store.container[key];
        const value = target[prop];
        return typeof value === 'function' ? value.bind(target) : value;
    }
})]));
