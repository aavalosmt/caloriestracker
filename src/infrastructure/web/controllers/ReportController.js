import { respondError } from '../respondError.js';
import PDFDocument from 'pdfkit';

export class ReportController {
    constructor({ logRepository, getDailyReportData, getPeriodReportData }) {
        this.logRepository = logRepository;
        this.getDailyReportData = getDailyReportData;
        this.getPeriodReportData = getPeriodReportData;
    }

    exportMonthly = async (req, res, next) => {
        try {
            const { month } = req.query;
            const [year, monthNum] = month.split('-').map(Number);
            const lastDay = new Date(year, monthNum, 0).getDate();

            const startDate = `${month}-01`;
            const endDate = `${year}-${String(monthNum).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

            const monthLabel = new Date(year, monthNum - 1, 1)
                .toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
            const title = monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1);

            const reportData = await this.getPeriodReportData.execute({
                startDate,
                endDate,
                rawTitle: `Reporte mensual — ${title}`,
                filename: `reporte-${month}.pdf`
            });

            this.generatePDFResponse(res, reportData);
        } catch (error) {
            return respondError(res, next, error, 'Error al exportar el reporte mensual');
        }
    };

    exportHistory = async (req, res, next) => {
        try {
            const range = await this.logRepository.getFullHistoryRange();

            if (!range) {
                return res.status(404).send('No hay historial registrado para exportar');
            }

            const { startDate, endDate } = range;

            const startLabel = new Date(`${startDate}T12:00:00`)
                .toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
            const endLabel = new Date(`${endDate}T12:00:00`)
                .toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });

            const reportData = await this.getPeriodReportData.execute({
                startDate,
                endDate,
                rawTitle: `Historial completo — ${startLabel} al ${endLabel}`,
                filename: `reporte-historial-${startDate}_${endDate}.pdf`
            });

            this.generatePDFResponse(res, reportData);
        } catch (error) {
            return respondError(res, next, error, 'Error al exportar el historial completo');
        }
    };

    exportWeekly = async (req, res, next) => {
        try {
            const { weekStart } = req.query;
            const start = new Date(`${weekStart}T12:00:00`);
            const end = new Date(start);
            end.setDate(start.getDate() + 6);

            const startDate = weekStart;
            const endDate = end.toISOString().slice(0, 10);

            const startLabel = start.toLocaleDateString('es-MX', { day: 'numeric', month: 'long' });
            const endLabel = end.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });

            const reportData = await this.getPeriodReportData.execute({
                startDate,
                endDate,
                rawTitle: `Reporte semanal — ${startLabel} al ${endLabel}`,
                filename: `reporte-semanal-${startDate}.pdf`
            });

            this.generatePDFResponse(res, reportData);
        } catch (error) {
            return respondError(res, next, error, 'Error al exportar el reporte semanal');
        }
    };

    exportDaily = async (req, res, next) => {
        try {
            const { date } = req.query;
            const { day, title, filename } = await this.getDailyReportData.execute(date);

            const doc = new PDFDocument({ margin: 45, size: 'A4' });

            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
            doc.pipe(res);

            const consumed = day.getNetCalories();
            const required = day.getEstimatedRequirement();
            const balance = day.getBalance();

            // --- TU LÓGICA DE DIBUJO DE PDF DIARIO (MANTENIDA EXACTAMENTE IGUAL) ---
            doc.rect(0, 0, doc.page.width, 95).fill('#4f46e5');
            doc.fillColor('white').fontSize(24).text('CalorieTracker', 45, 30);
            doc.fontSize(12).text(title, 45, 62);

            const cardY = 125; const cardW = 155; const cardH = 70; const gap = 18;
            function card(x, title, value, color) {
                doc.roundedRect(x, cardY, cardW, cardH, 10).fill('#f9fafb').stroke('#e5e7eb');
                doc.fillColor('#6b7280').fontSize(10).text(title, x + 14, cardY + 14);
                doc.fillColor(color).fontSize(18).text(value, x + 14, cardY + 34);
            }

            const balanceLabel = balance.status === 'deficit' ? 'Déficit' : balance.status === 'superavit' ? 'Superávit' : 'Balance';
            const balanceColor = balance.status === 'deficit' ? '#047857' : balance.status === 'superavit' ? '#b45309' : '#6b7280';

            card(45, 'Consumido', `${consumed.toLocaleString()} kcal`, '#111827');
            card(45 + cardW + gap, 'Requerido', `${required.toLocaleString()} kcal`, '#111827');
            card(45 + (cardW + gap) * 2, balanceLabel, `${balance.value.toLocaleString()} kcal`, balanceColor);

            let macroY = 210;

            doc.fontSize(13).fillColor('#111827').text('Macronutrientes', 45, macroY);
            macroY += 22;

            doc.roundedRect(45, macroY, 155, 42, 8).fill('#eff6ff').stroke('#bfdbfe');
            doc.fillColor('#1d4ed8').fontSize(10).text('Proteínas', 60, macroY + 9);
            doc.fillColor('#111827').fontSize(15).text(`${day.getTotalProtein()}g`, 60, macroY + 23);

            doc.roundedRect(218, macroY, 155, 42, 8).fill('#fff7ed').stroke('#fed7aa');
            doc.fillColor('#c2410c').fontSize(10).text('Carbohidratos', 233, macroY + 9);
            doc.fillColor('#111827').fontSize(15).text(`${day.getTotalCarbs()}g`, 233, macroY + 23);

            doc.roundedRect(391, macroY, 155, 42, 8).fill('#fefce8').stroke('#fde68a');
            doc.fillColor('#a16207').fontSize(10).text('Grasas', 406, macroY + 9);
            doc.fillColor('#111827').fontSize(15).text(`${day.getTotalFat()}g`, 406, macroY + 23);

            let y = 285;
            doc.fontSize(16).fillColor('#111827').text('Métricas físicas', 45, y);
            y += 25;
            doc.fontSize(10).fillColor('#374151')
                .text(`Peso: ${day.weight || '-'} kg`, 45, y)
                .text(`Estatura: ${day.height || '-'} cm`, 170, y)
                .text(`Edad: ${day.age || '-'} años`, 320, y)
                .text(`Sexo: ${day.sex === 'male' ? 'Hombre' : day.sex === 'female' ? 'Mujer' : '-'}`, 430, y);

            y += 35;
            doc.fontSize(16).fillColor('#111827').text('Registros del día', 45, y);
            y += 30;
            doc.rect(45, y, 500, 26).fill('#f3f4f6');

            doc.fillColor('#374151')
                .fontSize(9)
                .text('Tipo', 55, y + 8)
                .text('Descripción', 110, y + 8)
                .text('Cant.', 285, y + 8)
                .text('Kcal', 330, y + 8)
                .text('P', 385, y + 8)
                .text('C', 430, y + 8)
                .text('G', 475, y + 8);

            y += 28;

            if (day.logs.length === 0) {
                doc.fillColor('#6b7280').fontSize(11).text('No hay registros para este día.', 45, y);
            } else {
                day.logs.forEach(log => {
                    if (y > 750) { doc.addPage(); y = 50; }
                    const typeLabel = log.type === 'ingest' ? 'Comida' : 'Ejercicio';
                    const typeColor = log.type === 'ingest' ? '#047857' : '#b45309';
                    doc.rect(45, y, 500, 24).fill('#ffffff').stroke('#f3f4f6');
                    doc.fillColor(typeColor).fontSize(10).text(typeLabel, 55, y + 7);
                    doc.fillColor('#111827')
                        .fontSize(9)
                        .text(log.description, 110, y + 7, { width: 165 })
                        .text(log.getQuantityLabel(), 285, y + 7, { width: 45 })
                        .text(`${log.calories}`, 330, y + 7)
                        .text(`${log.protein}g`, 385, y + 7)
                        .text(`${log.carbs}g`, 430, y + 7)
                        .text(`${log.fat}g`, 475, y + 7);
                    y += 26;
                });
            }
            // ---------------------------------------------------------------------

            doc.end();
        } catch (error) {
            return respondError(res, next, error, 'Error al generar PDF diario');
        }
    };

    // Procesa los datos del caso de uso de periodo y dibuja el PDF correspondiente
    generatePDFResponse(res, data) {
        const doc = new PDFDocument({ margin: 45, size: 'A4' });

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${data.filename}"`);
        doc.pipe(res);

        // --- TU LÓGICA DE DIBUJO DE PDF PERIÓDICO (MANTENIDA EXACTAMENTE IGUAL) ---
        doc.rect(0, 0, doc.page.width, 95).fill('#4f46e5');
        doc.fillColor('white').fontSize(24).text('CalorieTracker', 45, 30);
        doc.fontSize(12).text(data.title, 45, 62);
        doc.fillColor('#111827');

        const cardY = 125; const cardW = 155; const cardH = 70; const gap = 18;
        function card(x, title, value, color) {
            doc.roundedRect(x, cardY, cardW, cardH, 10).fill('#f9fafb').stroke('#e5e7eb');
            doc.fillColor('#6b7280').fontSize(10).text(title, x + 14, cardY + 14);
            doc.fillColor(color).fontSize(18).text(value, x + 14, cardY + 34);
        }

        card(45, 'Consumido', `${data.totalConsumed.toLocaleString()} kcal`, '#111827');
        card(45 + cardW + gap, 'Requerido', `${data.totalRequired.toLocaleString()} kcal`, '#111827');
        card(45 + (cardW + gap) * 2, data.balanceLabel, `${Math.abs(data.totalBalance).toLocaleString()} kcal`, data.totalBalance <= 0 ? '#047857' : '#b45309');

        let summaryY = 215;
        doc.roundedRect(45, summaryY, 500, 70, 10).fill('#eef2ff').stroke('#c7d2fe');
        doc.fillColor('#3730a3').fontSize(13).text('Resumen ejecutivo', 60, summaryY + 14);
        doc.fillColor('#111827').fontSize(11).text(`Durante este periodo registraste ${data.totalConsumed.toLocaleString()} kcal consumidas frente a ${data.totalRequired.toLocaleString()} kcal requeridas.`, 60, summaryY + 34, { width: 460 });
        doc.fillColor(data.totalBalance <= 0 ? '#047857' : '#b45309').fontSize(11).text(data.weightChangeText, 60, summaryY + 52);

        summaryY += 95;
        doc.fontSize(13).fillColor('#111827').text('Indicadores del periodo', 45, summaryY);
        summaryY += 25;
        doc.fontSize(11).fillColor('#374151').text(`Promedio consumido: ${data.averageConsumed.toLocaleString()} kcal/día`, 60, summaryY);
        summaryY += 18;
        doc.text(`Promedio requerido: ${data.averageRequired.toLocaleString()} kcal/día`, 60, summaryY);
        summaryY += 18;
        doc.text(`Días registrados: ${data.daysWithData.length}`, 60, summaryY);
        summaryY += 18;

        if (data.bestDay) {
            doc.text(`Mayor déficit: ${data.bestDay.date} (${data.bestDay.getBalance().value} kcal)`, 60, summaryY);
        }
        summaryY += 22;
        doc.text(`Estado del objetivo: ${data.goalStatus}`, 60, summaryY);
        summaryY += 18;

        if (data.realWeightChange !== null) {
            const weightText = data.realWeightChange < 0 ? `Cambio real de peso: ${data.realWeightChange.toFixed(1)} kg` : `Cambio real de peso: +${data.realWeightChange.toFixed(1)} kg`;
            doc.text(weightText, 60, summaryY);
            summaryY += 18;
            doc.text(`Peso inicial: ${data.initialWeight} kg | Peso final: ${data.finalWeight} kg`, 60, summaryY);
        }

        summaryY += 35;
        doc.fontSize(13).fillColor('#111827').text('Top alimentos del periodo', 45, summaryY);
        summaryY += 25;

        if (data.topFoods.length === 0) {
            doc.fontSize(11).fillColor('#6b7280').text('No hay alimentos registrados.', 60, summaryY);
        } else {
            data.topFoods.forEach((food, index) => {
                doc.fontSize(11).fillColor('#374151').text(`${index + 1}. ${food.name} — ${food.count} registro(s), ${food.calories.toLocaleString()} kcal`, 60, summaryY);
                summaryY += 18;
            });
        }

        summaryY += 35;
        doc.fontSize(13).fillColor('#111827').text('Top ejercicios del periodo', 45, summaryY);
        summaryY += 25;

        if (data.topExercises.length === 0) {
            doc.fontSize(11).fillColor('#6b7280').text('No hay ejercicios registrados.', 60, summaryY);
        } else {
            data.topExercises.forEach((exercise, index) => {
                doc.fontSize(11).fillColor('#374151').text(`${index + 1}. ${exercise.name} — ${exercise.count} vez/veces, ${exercise.calories.toLocaleString()} kcal`, 60, summaryY);
                summaryY += 18;
            });
        }

        doc.addPage();
        let chartY = 50;
        doc.fontSize(16).fillColor('#111827').text('Gráficas del periodo', 45, chartY);
        chartY += 35;
        doc.fontSize(13).fillColor('#111827').text('Evolución diaria', 45, chartY);
        chartY += 20;
        doc.image(data.chartBuffer, 45, chartY, { width: 500 });
        chartY += 250;

        if (data.weightChartBuffer) {
            doc.fontSize(13).fillColor('#111827').text('Evolución del peso', 45, chartY);
            chartY += 20;
            doc.image(data.weightChartBuffer, 45, chartY, { width: 500 });
        }

        doc.addPage();
        let y = 50;
        doc.fontSize(16).fillColor('#111827').text('Detalle diario', 45, y);
        y += 30;
        doc.rect(45, y, 500, 26).fill('#f3f4f6');
        doc.fillColor('#374151').fontSize(10).text('Fecha', 55, y + 8).text('Consumido', 190, y + 8).text('Requerido', 290, y + 8).text('Balance', 390, y + 8);
        y += 28;

        data.summaries.sort((a, b) => a.date.localeCompare(b.date)).forEach(day => {
            if (day.logs.length === 0 && !day.weight) return;
            const consumed = day.getNetCalories();
            const required = day.getEstimatedRequirement();
            const balance = day.getBalance();

            if (y > 750) { doc.addPage(); y = 50; }
            const dateLabel = new Date(`${day.date}T12:00:00`).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });
            const statusText = balance.status === 'deficit' ? `Déficit ${balance.value}` : balance.status === 'superavit' ? `Superávit ${balance.value}` : 'Sin balance';
            const statusColor = balance.status === 'deficit' ? '#047857' : balance.status === 'superavit' ? '#b45309' : '#6b7280';

            doc.rect(45, y, 500, 24).fill('#ffffff').stroke('#f3f4f6');
            doc.fillColor('#111827').fontSize(10).text(dateLabel, 55, y + 7).text(`${consumed} kcal`, 190, y + 7).text(`${required} kcal`, 290, y + 7);
            doc.fillColor(statusColor).text(statusText, 390, y + 7);
            y += 26;
        });
        // -------------------------------------------------------------------------

        doc.end();
    }
}