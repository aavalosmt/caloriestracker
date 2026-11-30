// Errores al hablar con la API. La capa web los convierte en pantallas amigables.

export class RemoteError extends Error {}

// No se pudo contactar al servidor (sin internet, servidor caído, timeout)
export class OfflineError extends RemoteError {
    constructor(cause) {
        super('No hay conexión con el servidor');
        this.cause = cause;
    }
}

// Falta iniciar sesión o el token expiró / fue invalidado
export class AuthRequiredError extends RemoteError {
    constructor(message = 'Inicia sesión para continuar') {
        super(message);
    }
}

// La API respondió con un error (validación, no encontrado, etc.)
export class ApiError extends RemoteError {
    constructor(status, code, message, details) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}
