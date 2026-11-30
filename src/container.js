// Punto de composición: aquí se eligen las implementaciones concretas
// (repositorios, generadores de gráficas) y se arman los casos de uso.
// Hay dos variantes: local (SQLite) y remota (API en el servidor).

import { SQLiteLogRepository } from './infrastructure/repositories/SQLiteLogRepository.js';
import { SQLiteCatalogRepository } from './infrastructure/repositories/SQLiteCatalogRepository.js';
import { HttpLogRepository } from './infrastructure/repositories/HttpLogRepository.js';
import { HttpCatalogRepository } from './infrastructure/repositories/HttpCatalogRepository.js';
import { generateMonthlyChart, generateWeightChart } from './infrastructure/pdf/MonthlyChartGenerator.js';

import { GetMonthSummary } from './use_cases/GetMonthSummary.js';
import { GetDayDetails } from './use_cases/GetDayDetails.js';
import { ManageLogEntry } from './use_cases/ManageLogEntry.js';
import { ManageCatalog } from './use_cases/ManageCatalog.js';
import { GetDailyReportData } from './use_cases/GetDailyReportData.js';
import { GetPeriodReportData } from './use_cases/GetPeriodReportData.js';

export const CONTAINER_KEYS = [
    'logRepository',
    'catalogRepository',
    'getMonthSummary',
    'getDayDetails',
    'manageLogEntry',
    'manageCatalog',
    'getDailyReportData',
    'getPeriodReportData'
];

export function createContainer({
    logRepository = new SQLiteLogRepository(),
    catalogRepository = new SQLiteCatalogRepository(),
    chartGenerator = { generateMonthlyChart, generateWeightChart },
    syncCatalog = true
} = {}) {
    return {
        logRepository,
        catalogRepository,

        getMonthSummary: new GetMonthSummary(logRepository),
        getDayDetails: new GetDayDetails(logRepository),
        manageLogEntry: new ManageLogEntry(logRepository, catalogRepository, { syncCatalog }),
        manageCatalog: new ManageCatalog(catalogRepository, logRepository),
        getDailyReportData: new GetDailyReportData(logRepository),
        getPeriodReportData: new GetPeriodReportData(logRepository, chartGenerator)
    };
}

export function createLocalContainer() {
    return createContainer();
}

// En modo servidor el catálogo lo actualiza la API al registrar, por eso syncCatalog=false
export function createRemoteContainer(api) {
    const catalogRepository = new HttpCatalogRepository(api);
    return createContainer({
        logRepository: new HttpLogRepository(api, { onEntrySaved: () => catalogRepository.invalidate() }),
        catalogRepository,
        syncCatalog: false
    });
}
