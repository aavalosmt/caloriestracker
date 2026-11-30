import express from 'express';
import { CalendarController } from '../controllers/CalendarController.js';
import { DayController } from '../controllers/DayController.js';
import { ReportController } from '../controllers/ReportController.js';

export function createWebRoutes(container) {
    const router = express.Router();

    const calendarCtrl = new CalendarController(container);
    const dayCtrl = new DayController(container);
    const reportCtrl = new ReportController(container);

    // Ruta principal: Calendario mensual
    router.get('/', calendarCtrl.renderCalendar);

    // Rutas de detalles diarios y acciones
    router.get('/day/:date', dayCtrl.renderDay);
    router.post('/day/:date/log', dayCtrl.addLog);
    router.post('/day/:date/log/update/:id', dayCtrl.updateLog);
    router.post('/day/:date/log/delete/:id', dayCtrl.deleteLog);
    router.post('/day/:date/metrics', dayCtrl.saveMetrics);

    // Reportes PDF
    router.get('/export/pdf/daily', reportCtrl.exportDaily);
    router.get('/export/pdf/weekly', reportCtrl.exportWeekly);
    router.get('/export/pdf/monthly', reportCtrl.exportMonthly);
    router.get('/export/pdf/history', reportCtrl.exportHistory);

    return router;
}
