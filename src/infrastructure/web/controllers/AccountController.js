import { ApiError, OfflineError, AuthRequiredError } from '../../api/errors.js';

// Pantalla "Cuenta": modo de datos (local / servidor), inicio de sesión y contraseña
export class AccountController {
    constructor(connection) {
        this.connection = connection;
    }

    render = (req, res, { status = 200, error = null, notice = null, form = {} } = {}) => {
        const notices = {
            expirada: 'Tu sesión expiró o se cerró. Vuelve a iniciar sesión.',
            sesion: 'Sesión iniciada. Tus datos ahora vienen del servidor.',
            local: 'Usando los datos locales de esta computadora.',
            password: 'Contraseña actualizada.',
            salir: 'Sesión cerrada.'
        };
        res.status(status).render('account', {
            connection: this.connection.status,
            error,
            notice: notice || notices[req.query.aviso] || null,
            form
        });
    };

    show = (req, res) => this.render(req, res);

    login = async (req, res, next) => {
        const { email = '', password = '', apiBaseUrl = '' } = req.body;
        try {
            await this.connection.login(email, password, apiBaseUrl);
            res.redirect('/cuenta?aviso=sesion');
        } catch (error) {
            this.render(req, res, { status: 400, error: describe(error, 'No se pudo iniciar sesión'), form: { email, apiBaseUrl } });
        }
    };

    logout = (req, res) => {
        this.connection.logout();
        res.redirect('/cuenta?aviso=salir');
    };

    setMode = (req, res) => {
        if (req.body.mode === 'remote') {
            this.connection.useRemote();
            return res.redirect(this.connection.needsLogin ? '/cuenta' : '/');
        }
        this.connection.useLocal();
        res.redirect('/cuenta?aviso=local');
    };

    changePassword = async (req, res) => {
        const { currentPassword = '', newPassword = '', confirmPassword = '' } = req.body;
        if (newPassword !== confirmPassword) {
            return this.render(req, res, { status: 400, error: 'La nueva contraseña y su confirmación no coinciden' });
        }
        try {
            await this.connection.changePassword(currentPassword, newPassword);
            res.redirect('/cuenta?aviso=password');
        } catch (error) {
            this.render(req, res, { status: 400, error: describe(error, 'No se pudo cambiar la contraseña') });
        }
    };
}

function describe(error, fallback) {
    if (error instanceof OfflineError) return 'No hay conexión con el servidor. Revisa la URL y tu internet.';
    if (error instanceof AuthRequiredError) return error.message;
    if (error instanceof ApiError) {
        if (error.code === 'invalid_credentials') return error.message;
        if (error.code === 'too_many_requests') return 'Demasiados intentos. Espera unos minutos.';
        return error.details?.join(', ') || error.message;
    }
    console.error(error);
    return fallback;
}
