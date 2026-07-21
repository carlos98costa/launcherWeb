const { app, BrowserWindow, ipcMain, session } = require('electron');
const path = require('path');
const fs = require('fs');

const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');

const DEFAULT_CONFIG = {
  accountCount: 4,
  lastUrl: 'https://poke.idleworld.online/?ref=BYZK8N6',
  clearSessionOnStart: false,
  accountNames: {},
  // Por conta: { x, y } em 0–1 (proporção da webview), intervalMs
  autoClick: {},
  // Por conta: fator de zoom da página (1 = 100%)
  zoomFactors: {},
  // Por conta: última URL usada nessa aba
  accountUrls: {},
  // IDs das abas abertas (ex.: [1,2,4]). Vazio = 1..accountCount
  openAccounts: [],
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

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.1;

function clampZoom(factor) {
  const rounded = Math.round(Number(factor) * 100) / 100;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, rounded));
}

function notifyZoom(contents, factor) {
  const host = contents.hostWebContents;
  if (!host || host.isDestroyed()) return;
  host.send('zoom:changed', { webContentsId: contents.id, factor });
}

function applyZoomDelta(contents, direction) {
  if (!contents || contents.isDestroyed()) return;
  const current = contents.getZoomFactor();
  let next = current;
  if (direction === 'in') next = current + ZOOM_STEP;
  else if (direction === 'out') next = current - ZOOM_STEP;
  else next = 1;
  next = clampZoom(next);
  contents.setZoomFactor(next);
  notifyZoom(contents, next);
}

function isZoomShortcut(input) {
  if (input.type !== 'keyDown') return null;
  const mod = process.platform === 'darwin' ? input.meta : input.control;
  if (!mod || input.alt) return null;

  const key = input.key;
  if (key === '+' || key === '=' || key === 'Add') return 'in';
  if (key === '-' || key === '_' || key === 'Subtract') return 'out';
  if (!input.shift && (key === '0' || key === 'Digit0' || key === 'Numpad0')) return 'reset';
  return null;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0d1117',
    title: 'Sample Launcher',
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

  // Atalhos de zoom quando o foco está na UI do launcher (não na webview)
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const action = isZoomShortcut(input);
    if (!action) return;
    event.preventDefault();
    mainWindow.webContents.send('zoom:shortcut', { action });
  });
}

app.whenReady().then(() => {
  // Bloqueia algumas coisas pesadas de navegador (não essenciais para jogos web)
  const denyPermissions = ['notifications', 'geolocation', 'media', 'midi'];
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(!denyPermissions.includes(permission));
  });

  // Zoom nas páginas das contas (foco dentro da webview), como no Chrome
  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() !== 'webview') return;

    contents.on('before-input-event', (event, input) => {
      const action = isZoomShortcut(input);
      if (!action) return;
      event.preventDefault();
      applyZoomDelta(contents, action);
    });

    contents.on('zoom-changed', (_event, zoomDirection) => {
      applyZoomDelta(contents, zoomDirection === 'in' ? 'in' : 'out');
    });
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
