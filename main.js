const { app, BrowserWindow, dialog, ipcMain, session, webContents } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { registrarIpcAuditoria } = require('./auditoria-ipc.js');

const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');

const DEFAULT_CONFIG = {
  accountCount: 4,
  lastUrl: 'https://poke.idleworld.online/?ref=BYZK8N6',
  clearSessionOnStart: false,
  // SampleTools — JustPokédex (IVs) + PIW-QOL (mapa/lojas/depot)
  justPokedexEnabled: true,
  piwQolEnabled: true,
  accountNames: {},
  // Por conta: { x, y } em 0–1 (proporção da webview), intervalMs
  autoClick: {},
  // Por conta: fator de zoom da página (1 = 100%)
  zoomFactors: {},
  // Por conta: última URL usada nessa aba
  accountUrls: {},
  // IDs das abas abertas (ex.: [1,2,4]). Vazio = 1..accountCount
  openAccounts: [],
  // equal | focus-right | focus-bottom
  layoutMode: 'equal',
  // Conta em destaque no modo focus (null = primeira aberta)
  focusAccountId: null,
  // Frações das colunas/linhas no modo equal, e proporção do painel principal no focus
  layoutSplits: {
    cols: [],
    rows: [],
    focusMain: 0.72,
  },
};

const JUSTPOKEDEX_PATH = path.join(__dirname, 'extensaoExemplo', 'JustPokedex.js');
const PIW_QOL_PATH = path.join(__dirname, 'extensaoExemplo2', 'piw-qol.user.js');
const GUEST_PRELOAD_PATH = path.join(__dirname, 'guest-preload.js');

/** @type {{ early: string | null, late: string | null, reopen: string }} */
let scriptRawCache = { early: null, late: null, reopen: '' };

function readScriptFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) {
      console.warn('[SampleTools] Arquivo não encontrado:', filePath);
      return null;
    }
    return fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    console.warn('[SampleTools] Falha ao ler script:', filePath, err);
    return null;
  }
}

function wrapPiwQol(raw) {
  if (!raw) return null;
  return [
    '(() => {',
    '  if (window.__launcherPiwQol) return;',
    '  window.__launcherPiwQol = true;',
    raw,
    '})();',
  ].join('\n');
}

function wrapJustPokedex(raw) {
  if (!raw) return null;
  // JustPokédex precisa de document.body — adia se ainda estiver loading
  return [
    '(() => {',
    '  if (window.__launcherJustPokedex) return;',
    '  const __run = () => {',
    '    if (window.__launcherJustPokedex) return;',
    '    if (!document.body) return;',
    '    window.__launcherJustPokedex = true;',
    raw,
    '  };',
    '  if (document.body) __run();',
    '  else document.addEventListener("DOMContentLoaded", __run, { once: true });',
    '})();',
  ].join('\n');
}

function buildReopenHelper() {
  return [
    '(() => {',
    '  window.__sampleToolsReopen = function __sampleToolsReopen() {',
    '    try { if (typeof window.__sampleToolsWakeRender === "function") window.__sampleToolsWakeRender(); } catch (_) {}',
    '    const panel = document.getElementById("pokemon-reader-panel");',
    '    if (panel) {',
    '      panel.style.display = "flex";',
    '      panel.classList.remove("minimized");',
    '      try {',
    '        const raw = localStorage.getItem("pokemon-reader-panel-state");',
    '        const st = raw ? JSON.parse(raw) : {};',
    '        st.minimized = false;',
    '        localStorage.setItem("pokemon-reader-panel-state", JSON.stringify(st));',
    '      } catch (_) {}',
    '    }',
    '    const moves = document.getElementById("moves-panel");',
    '    const items = document.getElementById("items-panel");',
    '    // Garante botões QoL do dock (ids estáveis do PIW-QOL)',
    '    const dock = {',
    '      tp: !!document.getElementById("dock-btn-quick-tp"),',
    '      shops: !!document.getElementById("dock-btn-shops"),',
    '      depot: !!document.getElementById("dock-btn-depot"),',
    '    };',
    '    return {',
    '      hasPokedex: !!window.__launcherJustPokedex,',
    '      hasPanel: !!panel,',
    '      hasPiw: !!window.__launcherPiwQol,',
    '      dock,',
    '    };',
    '  };',
    '  try { if (typeof window.__sampleToolsWakeRender === "function") window.__sampleToolsWakeRender(); } catch (_) {}',
    '})();',
  ].join('\n');
}

function buildVisibilityFix() {
  // No Electron (várias webviews), document.hidden fica true nas contas sem foco
  // e o jogo entra em “economia de recursos” (tela preta). Mantemos sempre visível.
  // Hunt Analyzer fica 100% nativo — sem reparent/overlay custom.
  return [
    '(() => {',
    '  if (window.__sampleToolsVisibilityFix) return;',
    '  window.__sampleToolsVisibilityFix = true;',
    '  try {',
    '    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });',
    '    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });',
    '  } catch (_) {}',
    '  let wakeTimer = 0;',
    '  window.__sampleToolsWakeRender = () => {',
    '    if (wakeTimer) return;',
    '    wakeTimer = setTimeout(() => {',
    '      wakeTimer = 0;',
    '      try {',
    '        document.dispatchEvent(new Event("visibilitychange"));',
    '        window.dispatchEvent(new Event("focus"));',
    '      } catch (_) {}',
    '    }, 120);',
    '  };',
    '})();',
  ].join('\n');
}

function getSampleToolsBundle() {
  const cfg = loadConfig();
  const wantPiw = cfg.piwQolEnabled !== false;
  const wantDex = cfg.justPokedexEnabled !== false;
  const wantAny = wantPiw || wantDex;

  if (scriptRawCache.early === null && wantPiw) {
    scriptRawCache.early = wrapPiwQol(readScriptFile(PIW_QOL_PATH));
  }
  if (scriptRawCache.late === null && wantDex) {
    scriptRawCache.late = wrapJustPokedex(readScriptFile(JUSTPOKEDEX_PATH));
  }
  if (!scriptRawCache.reopen) {
    scriptRawCache.reopen = buildReopenHelper();
  }

  const visibilityFix = wantAny ? buildVisibilityFix() : null;
  const earlyParts = [];
  if (visibilityFix) earlyParts.push(visibilityFix);
  if (wantPiw && scriptRawCache.early) earlyParts.push(scriptRawCache.early);

  return {
    earlyCode: earlyParts.length ? earlyParts.join('\n') : null,
    lateCode: wantDex ? scriptRawCache.late : null,
    reopenCode: scriptRawCache.reopen,
    piwQolEnabled: wantPiw,
    justPokedexEnabled: wantDex,
  };
}

function getGuestPreloadUrl() {
  return pathToFileURL(GUEST_PRELOAD_PATH).href;
}

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      return {
        ...DEFAULT_CONFIG,
        ...raw,
        layoutSplits: {
          ...DEFAULT_CONFIG.layoutSplits,
          ...(raw.layoutSplits && typeof raw.layoutSplits === 'object' ? raw.layoutSplits : {}),
        },
      };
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
/** @type {Map<number, import('electron').BrowserWindow>} */
const popoutWindows = new Map();
/** Estado ao abrir a janela (url, zoom, auto-click…) */
const popoutLaunchState = new Map();
/** Estado ao fechar, devolvido ao launcher */
const popoutReturnState = new Map();

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.1;

const WINDOW_PREFS = {
  preload: path.join(__dirname, 'preload.js'),
  contextIsolation: true,
  nodeIntegration: false,
  webviewTag: true,
  sandbox: false,
  // Mantém timers/JS ativos com a janela minimizada ou em segundo plano
  backgroundThrottling: false,
};

/** Desliga o “congelamento” do Chromium em janelas oculta/minimizadas. */
function keepContentsAlive(contents) {
  if (!contents || contents.isDestroyed()) return;
  try {
    if (typeof contents.setBackgroundThrottling === 'function') {
      contents.setBackgroundThrottling(false);
    }
  } catch (_) {}
}

function bindZoomShortcuts(win) {
  win.webContents.on('before-input-event', (event, input) => {
    const action = isZoomShortcut(input);
    if (!action) return;
    event.preventDefault();
    win.webContents.send('zoom:shortcut', { action });
  });
}

function getAccountTitle(accountId) {
  try {
    const cfg = loadConfig();
    const name = cfg.accountNames?.[String(accountId)];
    if (typeof name === 'string' && name.trim()) return name.trim();
  } catch (_) {}
  return `Conta ${accountId}`;
}

function normalizePopoutState(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  const zoomFactor = Number(raw.zoomFactor);
  return {
    url: url || '',
    zoomFactor: Number.isFinite(zoomFactor) ? zoomFactor : undefined,
    autoClickRunning: !!raw.autoClickRunning,
  };
}

function notifyMainPopoutClosed(accountId) {
  const id = Number(accountId);
  const state = popoutReturnState.get(id) || {};
  popoutReturnState.delete(id);
  popoutLaunchState.delete(id);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('popout:closed', { accountId: id, ...state });
  }
}

function createPopoutWindow(accountId) {
  const id = Number(accountId);
  if (!Number.isFinite(id) || id < 1) return null;

  const existing = popoutWindows.get(id);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore();
    existing.focus();
    return existing;
  }

  const win = new BrowserWindow({
    width: 1100,
    height: 800,
    minWidth: 640,
    minHeight: 480,
    backgroundColor: '#0d1117',
    title: getAccountTitle(id),
    webPreferences: { ...WINDOW_PREFS },
  });

  win.loadFile('popout.html', { query: { account: String(id) } });
  win.setMenuBarVisibility(false);
  keepContentsAlive(win.webContents);
  bindZoomShortcuts(win);

  win.on('close', (e) => {
    if (win.__forceClose || win.isDestroyed()) return;
    // Pede à janela o estado atual (URL/zoom/auto-click) antes de destruir
    e.preventDefault();
    if (win.__flushRequested) return;
    win.__flushRequested = true;
    if (!win.webContents.isDestroyed()) {
      win.webContents.send('popout:prepare-close');
    }
    // Fallback se o renderer não responder
    setTimeout(() => {
      if (win.isDestroyed()) return;
      win.__forceClose = true;
      win.close();
    }, 400);
  });

  win.on('closed', () => {
    popoutWindows.delete(id);
    notifyMainPopoutClosed(id);
  });

  popoutWindows.set(id, win);
  return win;
}

function closePopoutWindow(accountId) {
  const id = Number(accountId);
  const win = popoutWindows.get(id);
  if (win && !win.isDestroyed()) {
    win.close();
    return true;
  }
  return false;
}

function closeAllPopouts() {
  for (const win of [...popoutWindows.values()]) {
    if (!win.isDestroyed()) win.close();
  }
}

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
    title: 'SampleTools',
    webPreferences: { ...WINDOW_PREFS },
  });

  mainWindow.loadFile('index.html');
  mainWindow.setMenuBarVisibility(false);
  keepContentsAlive(mainWindow.webContents);
  bindZoomShortcuts(mainWindow);

  mainWindow.on('closed', () => {
    closeAllPopouts();
    mainWindow = null;
  });
}

// Antes do ready: evita que o Chromium pause timers/jogos com janela minimizada
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

app.whenReady().then(() => {
  // Bloqueia algumas coisas pesadas de navegador (não essenciais para jogos web)
  const denyPermissions = ['notifications', 'geolocation', 'media', 'midi'];
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(!denyPermissions.includes(permission));
  });

  // Zoom nas páginas das contas (foco dentro da webview), como no Chrome
  app.on('web-contents-created', (_event, contents) => {
    keepContentsAlive(contents);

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

/* ---------------- auditoria do Valor Idle (painel) ---------------- */

registrarIpcAuditoria({ ipcMain, dialog, BrowserWindow, app });

ipcMain.handle('config:get', () => loadConfig());

ipcMain.handle('config:set', (_e, partial) => {
  const next = saveConfig(partial);
  // Atualiza título das janelas popout se o nome da conta mudou
  if (partial && partial.accountNames && typeof partial.accountNames === 'object') {
    for (const [id, win] of popoutWindows) {
      if (win.isDestroyed()) continue;
      win.setTitle(getAccountTitle(id));
    }
  }
  return next;
});

ipcMain.handle('extensions:getJustPokedex', () => {
  const bundle = getSampleToolsBundle();
  return {
    enabled: !!bundle.lateCode,
    code: bundle.lateCode,
  };
});

ipcMain.handle('extensions:getSampleToolsBundle', () => getSampleToolsBundle());

ipcMain.on('extensions:getSampleToolsBundleSync', (event) => {
  event.returnValue = getSampleToolsBundle();
});

ipcMain.handle('extensions:getGuestPreloadUrl', () => getGuestPreloadUrl());

/** Invalida cache dos scripts (útil após trocar toggles) */
ipcMain.handle('extensions:invalidateScriptCache', () => {
  scriptRawCache = { early: null, late: null, reopen: '' };
  return true;
});

ipcMain.handle('popout:open', (_e, accountId, state) => {
  const id = Number(accountId);
  if (!Number.isFinite(id) || id < 1) return false;

  const existing = popoutWindows.get(id);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore();
    existing.focus();
    return true;
  }

  popoutLaunchState.set(id, normalizePopoutState(state));
  const win = createPopoutWindow(id);
  return !!win;
});

ipcMain.handle('popout:takeLaunchState', (_e, accountId) => {
  const id = Number(accountId);
  const state = popoutLaunchState.get(id) || {};
  popoutLaunchState.delete(id);
  return state;
});

ipcMain.handle('popout:reportState', (_e, accountId, state) => {
  const id = Number(accountId);
  popoutReturnState.set(id, normalizePopoutState(state));
  return true;
});

ipcMain.handle('popout:confirmClose', (_e, accountId) => {
  const id = Number(accountId);
  const win = popoutWindows.get(id);
  if (win && !win.isDestroyed()) {
    win.__forceClose = true;
    win.close();
  }
  return true;
});

ipcMain.handle('popout:close', (_e, accountId) => closePopoutWindow(accountId));

ipcMain.handle('popout:closeAll', () => {
  closeAllPopouts();
  return true;
});

ipcMain.handle('popout:isOpen', (_e, accountId) => {
  const win = popoutWindows.get(Number(accountId));
  return !!(win && !win.isDestroyed());
});

/**
 * Fallback de clique “real”. mouseDown do Chromium foca a webview —
 * por isso restauramos o foco anterior logo em seguida.
 */
ipcMain.handle('webview:sendClick', (_e, webContentsId, x, y, restore = {}) => {
  const wc = webContents.fromId(Number(webContentsId));
  if (!wc || wc.isDestroyed()) return false;
  if (wc.getType() !== 'webview') return false;

  const px = Math.round(Number(x));
  const py = Math.round(Number(y));
  if (!Number.isFinite(px) || !Number.isFinite(py) || px < 0 || py < 0) return false;

  let previous = null;
  if (restore?.restoreId != null) {
    previous = webContents.fromId(Number(restore.restoreId));
    if (previous?.isDestroyed()) previous = null;
  }
  if (!previous && !restore?.restoreHost) {
    for (const candidate of webContents.getAllWebContents()) {
      if (candidate.isDestroyed() || candidate === wc) continue;
      try {
        if (candidate.isFocused()) {
          previous = candidate;
          break;
        }
      } catch (_) {}
    }
  }
  let hostWin = null;
  try {
    const host = wc.hostWebContents;
    if (host && !host.isDestroyed()) {
      hostWin = BrowserWindow.fromWebContents(host);
    }
  } catch (_) {}

  const restoreHost =
    !!restore?.restoreHost ||
    (!previous && !!hostWin && !hostWin.isDestroyed() && hostWin.webContents.isFocused());

  try {
    wc.sendInputEvent({ type: 'mouseMove', x: px, y: py, modifiers: [] });
    wc.sendInputEvent({
      type: 'mouseDown',
      x: px,
      y: py,
      button: 'left',
      clickCount: 1,
      modifiers: [],
    });
    wc.sendInputEvent({
      type: 'mouseUp',
      x: px,
      y: py,
      button: 'left',
      clickCount: 1,
      modifiers: [],
    });
  } catch (_) {
    return false;
  }

  const doRestore = () => {
    try {
      if (previous && !previous.isDestroyed() && previous !== wc) {
        previous.focus();
        return;
      }
      if (restoreHost && hostWin && !hostWin.isDestroyed()) {
        hostWin.webContents.focus();
      }
    } catch (_) {}
  };

  setImmediate(doRestore);
  setTimeout(doRestore, 0);
  setTimeout(doRestore, 16);
  setTimeout(doRestore, 50);

  return true;
});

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
