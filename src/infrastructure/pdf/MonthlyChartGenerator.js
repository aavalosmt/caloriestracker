import { ChartJSNodeCanvas } from 'chartjs-node-canvas';

const width = 900;
const height = 350;

const chartCanvas = new ChartJSNodeCanvas({
    width,
    height,
    backgroundColour: 'white'
});


// Si el rango abarca más de un mes usamos etiquetas "M/D" para evitar días repetidos
function buildDateLabels(days) {
    const months = new Set(days.map(day => day.date.slice(0, 7)));
    const spansMultipleMonths = months.size > 1;

    return days.map(day => {
        const [, month, dayOfMonth] = day.date.split('-').map(Number);
        return spansMultipleMonths ? `${month}/${dayOfMonth}` : dayOfMonth;
    });
}

export async function generateMonthlyChart(days) {

    const labels = buildDateLabels(days);

    const consumed = days.map(day =>
        day.getNetCalories()
    );

    const required = days.map(day =>
        day.getEstimatedRequirement()
    );

    return await chartCanvas.renderToBuffer({
        type: 'line',
        data: {
            labels,
            datasets: [
                {
                    label: 'Consumido',
                    data: consumed,
                    borderColor: '#4f46e5',
                    backgroundColor: '#4f46e5',
                    tension: 0.3
                },
                {
                    label: 'Requerido',
                    data: required,
                    borderColor: '#ef4444',
                    backgroundColor: '#ef4444',
                    tension: 0,
                    borderDash: [5, 5]
                }
            ]
        },
        options: {
            responsive: false,
            plugins: {
                title: {
                    display: true,
                    text: 'Consumo diario vs requerido'
                }
            }
        }
    });
}

 export async function generateWeightChart(days) {
        const weightDays = days.filter(day => day.weight);

        if (weightDays.length < 2) {
            return null;
        }

        const labels = buildDateLabels(weightDays);

        const weights = weightDays.map(day =>
            Number(day.weight)
        );

        return await chartCanvas.renderToBuffer({
            type: 'line',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Peso',
                        data: weights,
                        borderColor: '#10b981',
                        backgroundColor: '#10b981',
                        tension: 0.3,
                        pointRadius: 4
                    }
                ]
            },
            options: {
                responsive: false,
                plugins: {
                    title: {
                        display: true,
                        text: 'Evolución del peso'
                    }
                }
            }
        });
    }