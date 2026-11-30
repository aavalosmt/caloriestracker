import { app, BrowserWindow, dialog, safeStorage } from 'electron';
import { startServer } from './src/app.js';

// Cifra el token de sesión con el almacén seguro del sistema (DPAPI en Windows)
const secretBox = {
  get available() {
    return safeStorage.isEncryptionAvailable();
  },
  encrypt: (value) => safeStorage.encryptString(value).toString('base64'),
  decrypt: (value) => safeStorage.decryptString(Buffer.from(value, 'base64'))
};

async function createWindow() {
  try {
    const { port } = await startServer(0, { secretBox });

    const win = new BrowserWindow({
      width: 1600,
      height: 900,
      autoHideMenuBar: true
    });

    win.maximize();

    await win.loadURL(`http://127.0.0.1:${port}`);
  } catch (error) {
    dialog.showErrorBox(
      'Error al iniciar Calorias Tracker',
      error.stack || error.message || String(error)
    );
  }
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  app.quit();
});
