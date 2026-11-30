export class GetPeriodReportData {
    /**
     * @param {LogRepository} logRepository
     * @param {{ generateMonthlyChart: Function, generateWeightChart: Function }} chartGenerator
     */
    constructor(logRepository, chartGenerator) {
        this.logRepository = logRepository;
        this.chartGenerator = chartGenerator;
    }

    async execute({ startDate, endDate, rawTitle, filename }) {
        const summaries = await this.logRepository.getRangeSummary(startDate, endDate);

        let totalConsumed = 0;
        let totalRequired = 0;
        const foodCounter = {};
        const exerciseCounter = {};

        const daysWithData = summaries.filter(day => day.logs.length > 0);

        summaries.forEach(day => {
            totalConsumed += day.getNetCalories();
            totalRequired += day.getEstimatedRequirement();

            // Procesar alimentos (Top Foods)
            day.logs.filter(log => log.type === 'ingest').forEach(log => {
                const key = log.description.trim();
                if (!foodCounter[key]) foodCounter[key] = { name: key, count: 0, calories: 0 };
                foodCounter[key].count += 1;
                foodCounter[key].calories += Number(log.calories || 0);
            });

            // Procesar ejercicios (Top Exercises)
            day.logs.filter(log => log.type === 'exercise').forEach(log => {
                const key = log.description.trim();
                if (!exerciseCounter[key]) exerciseCounter[key] = { name: key, count: 0, calories: 0 };
                exerciseCounter[key].count += 1;
                exerciseCounter[key].calories += Number(log.calories || 0);
            });
        });

        const averageConsumed = daysWithData.length > 0 ? Math.round(totalConsumed / daysWithData.length) : 0;
        
        const daysWithRequirement = summaries.filter(day => day.getEstimatedRequirement() > 0);
        const averageRequired = daysWithRequirement.length ? Math.round(totalRequired / daysWithRequirement.length) : 0;

        const deficitDays = summaries.filter(day => day.getBalance().status === 'deficit');
        const bestDay = deficitDays.length 
            ? deficitDays.reduce((best, current) => current.getBalance().value > best.getBalance().value ? current : best)
            : null;

        const weightDays = summaries.filter(day => day.weight != null).sort((a, b) => a.date.localeCompare(b.date));
        const initialWeight = weightDays[0]?.weight || null;
        const finalWeight = weightDays[weightDays.length - 1]?.weight || null;
        const realWeightChange = (initialWeight !== null && finalWeight !== null) ? finalWeight - initialWeight : null;

        const topFoods = Object.values(foodCounter).sort((a, b) => b.calories - a.calories).slice(0, 5);
        const topExercises = Object.values(exerciseCounter).sort((a, b) => b.calories - a.calories).slice(0, 5);

        const totalBalance = totalConsumed - totalRequired;
        const balanceLabel = totalBalance < 0 ? 'Déficit' : totalBalance > 0 ? 'Superávit' : 'Neutral';
        const estimatedWeightChange = Math.abs(totalBalance) / 7700;

        const weightChangeText = totalBalance < 0
            ? `Pérdida teórica estimada: ${estimatedWeightChange.toFixed(2)} kg`
            : totalBalance > 0 ? `Ganancia teórica estimada: ${estimatedWeightChange.toFixed(2)} kg` : 'Sin cambio teórico estimado';

        const goalStatus = averageConsumed <= averageRequired ? 'Dentro del objetivo calórico' : 'Por encima del objetivo calórico';

        // Generar buffers de las gráficas
        const chartBuffer = await this.chartGenerator.generateMonthlyChart(daysWithData);
        const weightChartBuffer = await this.chartGenerator.generateWeightChart(summaries);

        return {
            summaries,
            totalConsumed,
            totalRequired,
            totalBalance,
            balanceLabel,
            averageConsumed,
            averageRequired,
            daysWithData,
            bestDay,
            realWeightChange,
            initialWeight,
            finalWeight,
            weightChangeText,
            goalStatus,
            topFoods,
            topExercises,
            chartBuffer,
            weightChartBuffer,
            title: rawTitle,
            filename
        };
    }
}