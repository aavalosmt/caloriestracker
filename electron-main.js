import { app, BrowserWindow, dialog } from 'electron';
import { startServer } from './src/app.js';

async function createWindow() {
  try {
    const { port } = await startServer(0);

    const win = new BrowserWindow({
      width: 1600,
      height: 900,
      autoHideMenuBar: true
    });

    win.maximize();

    await win.loadURL(`http://localhost:${port}`);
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