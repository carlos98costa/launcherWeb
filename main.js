const { app, BrowserWindow, ipcMain, session } = require('electron');
const path = require('path');
const fs = require('fs');

const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');

const DEFAULT_CONFIG = {
  accountCount: 4,
  lastUrl: 'https://poke.idleworld.online/',
  clearSessionOnStart: false,
  accountNames: {},
};

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) };
    }
  } catch (_) {}
  return { ...DEFAULT_CONFIG };
}

function saveConfig(partial) {
  const next = { ...loadConfig(), ...partial };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0d1117',
    title: 'Game Web Launcher',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: false,
    },
  });

  mainWindow.loadFile('index.html');
  mainWindow.setMenuBarVisibility(false);
}

app.whenReady().then(() => {
  // Bloqueia algumas coisas pesadas de navegador (não essenciais para jogos web)
  const denyPermissions = ['notifications', 'geolocation', 'media', 'midi'];
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(!denyPermissions.includes(permission));
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('config:get', () => loadConfig());

ipcMain.handle('config:set', (_e, partial) => saveConfig(partial));

ipcMain.handle('session:clearAccount', async (_e, accountId) => {
  const partition = `persist:account-${accountId}`;
  const ses = session.fromPartition(partition);
  await ses.clearStorageData();
  await ses.clearCache();
  return true;
});

ipcMain.handle('session:clearAll', async (_e, count) => {
  const n = Number(count) || loadConfig().accountCount;
  for (let i = 1; i <= n; i++) {
    const ses = session.fromPartition(`persist:account-${i}`);
    await ses.clearStorageData();
    await ses.clearCache();
  }
  return true;
});
