import PDFDocument from 'pdfkit';

export class PDFService {
    /**
     * Genera un búfer de PDF basado en el resumen de un día
     * @param {DaySummary} day
     * @returns {Promise<Buffer>}
     */
    async generateDayReport(day) {
        return new Promise((resolve, reject) => {
            const doc = new PDFDocument({ margin: 50 });
            const chunks = [];

            doc.on('data', chunk => chunks.push(chunk));
            doc.on('end', () => resolve(Buffer.concat(chunks)));
            doc.on('error', err => reject(err));

            // --- ENCABEZADO ---
            doc.fontSize(24).text('REPORTE NUTRICIONAL DIARIO', { align: 'center' });
            doc.fontSize(12).text(`Fecha: ${day.date}`, { align: 'center' });
            doc.moveDown(2);

            // --- SECCIÓN 1: MÉTRICAS FÍSICAS ---
            doc.fontSize(16).text('Métricas Físicas', { underline: true });
            doc.fontSize(11).moveDown(0.5);
            if (day.weight && day.height) {
                doc.text(`Peso Corporal: ${day.weight} kg`);
                doc.text(`Estatura: ${day.height} cm`);
                doc.text(`Gasto Calórico Estimado Requerido (TDEE): ${day.getEstimatedRequirement()} kcal`);
            } else {
                doc.text('No se registraron métricas físicas (peso/estatura) para este día.');
            }
            doc.moveDown(1.5);

            // --- SECCIÓN 2: RESUMEN DE MACRONUTRIENTES Y CALORÍAS ---
            doc.fontSize(16).text('Balance Energético y Macronutrientes', { underline: true });
            doc.fontSize(11).moveDown(0.5);
            doc.text(`Total Calorías Consumidas (Comida): ${day.getTotalIngest()} kcal`);
            doc.text(`Total Calorías Quemadas (Ejercicio): ${day.getTotalExercise()} kcal`);
            doc.text(`Gasto Neto Real: ${day.getNetCalories()} kcal`);

            const balance = day.getBalance();
            if (balance.status !== 'unknown') {
                doc.text(`Estado Final: ${balance.status.toUpperCase()} de ${balance.value} kcal`, {
                    color: balance.status === 'deficit' ? 'green' : 'red'
                });
            }
            
            doc.moveDown(0.5);
            doc.text(`[ Proteínas Totales: ${day.getTotalProtein()}g ]  [ Carbohidratos Totales: ${day.getTotalCarbs()}g ]  [ Grasas Totales: ${day.getTotalFat()}g ]`);
            doc.moveDown(2);

            // --- SECCIÓN 3: DESGLOSE DE REGISTROS ---
            doc.fontSize(16).text('Desglose de Alimentos y Ejercicios', { underline: true });
            doc.moveDown(0.5);

            if (day.logs.length === 0) {
                doc.fontSize(11).text('No hay actividades registradas en este día.');
            } else {
                // Dibujar una "tabla" simple en formato texto con pdfkit
                doc.fontSize(10).font('Helvetica-Bold');
                doc.text('Descripción', 50, doc.y, { width: 200, continued: true });
                doc.text('Tipo', 250, doc.y, { width: 80, continued: true });
                doc.text('Calorías', 330, doc.y, { width: 60, continued: true });
                doc.text('Prot(g)', 390, doc.y, { width: 45, continued: true });
                doc.text('Carb(g)', 435, doc.y, { width: 45, continued: true });
                doc.text('Grasa(g)', 480, doc.y);
                
                doc.moveDown(0.3);
                doc.font('Helvetica').text('------------------------------------------------------------------------------------------------------------------------');
                doc.moveDown(0.5);

                day.logs.forEach(log => {
                    const typeLabel = log.type === 'ingest' ? 'Comida' : 'Ejercicio';
                    const currentY = doc.y;

                    doc.text(log.description, 50, currentY, { width: 190 });
                    doc.text(typeLabel, 250, currentY);
                    doc.text(`${log.calories} kcal`, 330, currentY);
                    doc.text(`${log.protein}g`, 390, currentY);
                    doc.text(`${log.carbs}g`, 435, currentY);
                    doc.text(`${log.fat}g`, 480, currentY);
                    doc.moveDown(0.5);
                });
            }

            // Finalizar el documento de PDFKit
            doc.end();
        });
    }
}