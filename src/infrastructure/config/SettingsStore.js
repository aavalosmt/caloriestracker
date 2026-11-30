import fs from 'fs';
import path from 'path';

const DEFAULTS = {
    dataSource: 'local',          // 'local' (SQLite) o 'remote' (API)
    apiBaseUrl: process.env.CALORIAS_API_URL || 'https://caloriestracker-production-cabf87b2.up.railway.app',
    email: null,
    token: null                   // cifrado con secretBox cuando está disponible
};

// Sin Electron (npm start) no hay safeStorage: el token se guarda tal cual
const plainBox = {
    available: false,
    encrypt: value => value,
    decrypt: value => value
};

/**
 * Guarda los ajustes de conexión en un JSON junto a la base local.
 * El token se cifra con `secretBox` (safeStorage de Electron).
 */
export class SettingsStore {
    constructor(dir, secretBox = plainBox) {
        this.file = path.join(dir, 'calorias-settings.json');
        this.secretBox = secretBox?.available ? secretBox : plainBox;
        this.data = { ...DEFAULTS, ...this.read() };
    }

    read() {
        let stored;
        try {
            stored = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        } catch {
            return {};
        }

        // Un token que no se puede descifrar (p. ej. otro usuario de Windows) se descarta:
        // solo hará falta volver a iniciar sesión
        if (stored.token && stored.tokenEncrypted) {
            try {
                stored.token = this.secretBox.available ? this.secretBox.decrypt(stored.token) : null;
            } catch {
                stored.token = null;
            }
        }
        delete stored.tokenEncrypted;
        return stored;
    }

    get(key) {
        return this.data[key];
    }

    update(changes) {
        this.data = { ...this.data, ...changes };
        const toDisk = { ...this.data, tokenEncrypted: false };
        if (toDisk.token && this.secretBox.available) {
            toDisk.token = this.secretBox.encrypt(toDisk.token);
            toDisk.tokenEncrypted = true;
        }
        fs.writeFileSync(this.file, JSON.stringify(toDisk, null, 2));
    }
}
