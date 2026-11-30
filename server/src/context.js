import { PgLogRepository } from './repositories/PgLogRepository.js';
import { PgCatalogRepository } from './repositories/PgCatalogRepository.js';
import { ManageLogEntry } from '../../src/use_cases/ManageLogEntry.js';
import { ManageCatalog } from '../../src/use_cases/ManageCatalog.js';
import { GetDayDetails } from '../../src/use_cases/GetDayDetails.js';

// Arma repositorios y casos de uso para el usuario autenticado de la petición.
// Son los mismos casos de uso que usa la app de escritorio.
export function createUserContext(pool, userId) {
    const logRepository = new PgLogRepository(pool, userId);
    const catalogRepository = new PgCatalogRepository(pool, userId);

    return {
        logRepository,
        catalogRepository,
        getDayDetails: new GetDayDetails(logRepository),
        manageLogEntry: new ManageLogEntry(logRepository, catalogRepository),
        manageCatalog: new ManageCatalog(catalogRepository, logRepository)
    };
}
