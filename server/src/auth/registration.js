import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Reglas del registro de cuentas, compartidas por la API y la web:
 * - cerrado si ALLOW_REGISTRATION no es "true"
 * - si REGISTRATION_CODE existe, hay que dar ese código (invitación)
 * Regresa null si se puede registrar, o { status, code, message } si no.
 */
export function checkRegistration(config, providedCode) {
    if (!config.allowRegistration) {
        return { status: 403, code: 'registration_closed', message: 'El registro de cuentas está cerrado' };
    }
    if (config.registrationCode && !sameCode(providedCode, config.registrationCode)) {
        return { status: 403, code: 'invalid_registration_code', message: 'El código de invitación no es válido' };
    }
    return null;
}

export function registrationNeedsCode(config) {
    return Boolean(config.allowRegistration && config.registrationCode);
}

// Comparación en tiempo constante (sobre hashes, para no filtrar la longitud)
function sameCode(given, expected) {
    const digest = value => createHash('sha256').update(String(value ?? '').trim()).digest();
    return timingSafeEqual(digest(given), digest(expected));
}
