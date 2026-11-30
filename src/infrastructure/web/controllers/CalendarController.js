import { respondError } from '../respondError.js';
function buildCalendarWeeks({ year, monthNum, monthData }) {
    const firstDayIndex = new Date(year, monthNum - 1, 1).getDay();
    const totalDays = new Date(year, monthNum, 0).getDate();

    const weeks = [];
    let currentWeek = [];

    for (let i = 0; i < firstDayIndex; i++) {
        currentWeek.push(null);
    }

    for (let day = 1; day <= totalDays; day++) {
        const formattedDay = String(day).padStart(2, '0');
        const formattedMonth = String(monthNum).padStart(2, '0');
        const date = `${year}-${formattedMonth}-${formattedDay}`;
        const dayData = monthData[date];

        currentWeek.push({
            day,
            date,
            data: dayData || null,
            required: dayData ? dayData.getEstimatedRequirement() : 0,
            consumed: dayData ? dayData.getNetCalories() : 0,
            balance: dayData ? dayData.getBalance() : { status: 'unknown', value: 0 }
        });

        if (currentWeek.length === 7) {
            weeks.push(currentWeek);
            currentWeek = [];
        }
    }

    if (currentWeek.length > 0) {
        while (currentWeek.length < 7) {
            currentWeek.push(null);
        }

        weeks.push(currentWeek);
    }

    return weeks.map((days, index) => ({
        label: `Semana ${index + 1}`,
        days,
        chart: {
            labels: days.map(day => day ? String(day.day) : ''),
            consumed: days.map(day => day ? day.consumed : 0),
            required: days.map(day => day ? day.required : 0)
        }
    }));
}

export class CalendarController {
    constructor({ getMonthSummary }) {
        this.getMonthSummary = getMonthSummary;
    }

    renderCalendar = async (req, res, next) => {
        try {
            let { month } = req.query;
            
            if (!month) {
                const now = new Date();
                const currentYear = now.getFullYear();
                const currentMonth = String(now.getMonth() + 1).padStart(2, '0');
                month = `${currentYear}-${currentMonth}`;
            }

            const monthData = await this.getMonthSummary.execute(month);

            const [year, monthNum] = month.split('-').map(Number);

            const currentDate = new Date(year, monthNum - 1, 1);

            const previousDate = new Date(year, monthNum - 2, 1);
            const nextDate = new Date(year, monthNum, 1);

            const previousMonth = `${previousDate.getFullYear()}-${String(previousDate.getMonth() + 1).padStart(2, '0')}`;
            const nextMonth = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}`;

            const monthOptions = [];

            for (let i = -6; i <= 6; i++) {
                const optionDate = new Date(currentDate.getFullYear(), currentDate.getMonth() + i, 1);

                let label = optionDate.toLocaleDateString('es-MX', {
                    month: 'long',
                    year: '2-digit'
                });

                label = label.charAt(0).toUpperCase() + label.slice(1);

                monthOptions.push({
                    value: `${optionDate.getFullYear()}-${String(optionDate.getMonth() + 1).padStart(2, '0')}`,
                    label
                });
            }

            const monthDate = new Date(year, monthNum - 1, 1);

            let monthLabel = monthDate.toLocaleDateString('es-MX', {
                month: 'short',
                year: '2-digit'
            });

            monthLabel =
                monthLabel.charAt(0).toUpperCase() +
                monthLabel.slice(1).replace('.', '');

            const calendarWeeks = buildCalendarWeeks({
                year,
                monthNum,
                monthData
            });

            res.render('calendar', {
                currentMonthStr: month,
                monthLabel,
                year,
                monthNum,
                monthData,
                calendarWeeks,
                previousMonth,
                nextMonth,
                monthOptions
            });
        } catch (error) {
            return respondError(res, next, error, 'Error interno al cargar el calendario');
        }
    };
}
