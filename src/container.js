// Punto de composición: aquí se eligen las implementaciones concretas
// (repositorios, generadores de gráficas) y se arman los casos de uso.
// Para conectar la app a la API remota solo habrá que cambiar los
// repositorios que se pasan a createContainer().

import { SQLiteLogRepository } from './infrastructure/repositories/SQLiteLogRepository.js';
import { SQLiteCatalogRepository } from './infrastructure/repositories/SQLiteCatalogRepository.js';
import { generateMonthlyChart, generateWeightChart } from './infrastructure/pdf/MonthlyChartGenerator.js';

import { GetMonthSummary } from './use_cases/GetMonthSummary.js';
import { GetDayDetails } from './use_cases/GetDayDetails.js';
import { ManageLogEntry } from './use_cases/ManageLogEntry.js';
import { ManageCatalog } from './use_cases/ManageCatalog.js';
import { GetDailyReportData } from './use_cases/GetDailyReportData.js';
import { GetPeriodReportData } from './use_cases/GetPeriodReportData.js';

export function createContainer({
    logRepository = new SQLiteLogRepository(),
    catalogRepository = new SQLiteCatalogRepository(),
    chartGenerator = { generateMonthlyChart, generateWeightChart }
} = {}) {
    return {
        logRepository,
        catalogRepository,

        getMonthSummary: new GetMonthSummary(logRepository),
        getDayDetails: new GetDayDetails(logRepository),
        manageLogEntry: new ManageLogEntry(logRepository, catalogRepository),
        manageCatalog: new ManageCatalog(catalogRepository, logRepository),
        getDailyReportData: new GetDailyReportData(logRepository),
        getPeriodReportData: new GetPeriodReportData(logRepository, chartGenerator)
    };
}
