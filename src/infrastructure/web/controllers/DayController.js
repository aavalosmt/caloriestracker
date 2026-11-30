import { respondError } from '../respondError.js';
import { SERVING_UNITS, DEFAULT_UNIT } from '../../../core/entities/LogEntry.js';

export class DayController {
    constructor({ getDayDetails, manageLogEntry, manageCatalog }) {
        this.getDayDetails = getDayDetails;
        this.manageLogEntry = manageLogEntry;
        this.manageCatalog = manageCatalog;
    }

    renderDay = async (req, res, next) => {
        try {
            const { date } = req.params;

            // En paralelo: en modo servidor son dos peticiones a la API.
            // El repositorio siempre regresa un DaySummary (vacío si no hay datos)
            const [dayDetails, catalogList] = await Promise.all([
                this.getDayDetails.execute(date),
                this.manageCatalog.getCatalogList()
            ]);

            res.render('day_details', {
                day: dayDetails,
                catalog: catalogList,
                servingUnits: SERVING_UNITS
            });
        } catch (error) {
            return respondError(res, next, error, 'Error al cargar los detalles del día');
        }
    };

    addLog = async (req, res, next) => {
        try {
            const { date } = req.params;

            await this.manageLogEntry.add({
                date,
                ...parseEntryBody(req.body)
            });

            res.redirect(`/day/${date}`);
        } catch (error) {
            return respondError(res, next, error, 'Error al añadir el registro con macronutrientes');
        }
    };

    updateLog = async (req, res, next) => {
        try {
            const { date, id } = req.params;

            await this.manageLogEntry.update(id, {
                date,
                ...parseEntryBody(req.body)
            });

            res.redirect(`/day/${date}`);
        } catch (error) {
            return respondError(res, next, error, 'Error al actualizar el registro');
        }
    };

    deleteLog = async (req, res, next) => {
        try {
            const { date, id } = req.params;
            await this.manageLogEntry.delete(id);
            res.redirect(`/day/${date}`);
        } catch (error) {
            return respondError(res, next, error, 'Error al eliminar el registro');
        }
    };

    saveMetrics = async (req, res, next) => {
        try {
            const { date } = req.params;
            const { weight, height, age, sex, activityLevel } = req.body;

            await this.manageCatalog.savePhysicalMetrics(date, {
                weight: weight ? parseFloat(weight) : null,
                height: height ? parseFloat(height) : null,
                age: age ? parseInt(age, 10) : null,
                sex: sex || null,
                activityLevel: activityLevel ? parseFloat(activityLevel) : null
            });

            res.redirect(`/day/${date}`);
        } catch (error) {
            return respondError(res, next, error, 'Error al guardar las métricas físicas');
        }
    };
}

// Convierte el formulario de registro (strings) a números.
// Calorías y macros vienen POR PORCIÓN BASE (servingAmount + servingUnit);
// quantity es lo consumido en esa unidad. Si no viene, se asume una porción base.
// Los macros solo aplican a comidas; en ejercicio se guardan en 0.
function parseEntryBody(body) {
    const { description, calories, type, quantity, protein, carbs, fat, servingAmount, servingUnit } = body;
    const isIngest = type === 'ingest';
    const base = servingAmount ? parseFloat(servingAmount) : 1;

    return {
        description,
        type,
        servingAmount: base,
        servingUnit: SERVING_UNITS.includes(servingUnit) ? servingUnit : DEFAULT_UNIT,
        calories: parseFloat(calories || 0),
        quantity: quantity ? parseFloat(quantity) : base,
        protein: isIngest ? parseFloat(protein || 0) : 0,
        carbs: isIngest ? parseFloat(carbs || 0) : 0,
        fat: isIngest ? parseFloat(fat || 0) : 0
    };
}
