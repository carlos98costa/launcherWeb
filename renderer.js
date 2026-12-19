const POPOUT_ACCOUNT_ID = Number(new URLSearchParams(location.search).get('account')) || 0;
const IS_POPOUT = document.body.classList.contains('is-popout') || POPOUT_ACCOUNT_ID > 0;

// UA de Chrome normal: o UA padrão do Electron contém "Electron"/nome do app, e o reCAPTCHA
// Enterprise do Firebase App Check (Valor Idle) o rejeita com 403, travando o login ("Não deu para
// carregar seu progresso"/"escolha seu nick"). Com UA de Chrome o App Check passa e a conta entra.
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const gridEl = document.getElementById('grid');
const urlInput = document.getElementById('urlInput');
const btnEnterAll = document.getElementById('btnEnterAll');
const btnAddTab = document.getElementById('btnAddTab');
const btnSampleTools = document.getElementById('btnSampleTools');
const btnRefreshAll = document.getElementById('btnRefreshAll');
const btnClearAll = document.getElementById('btnClearAll');
const btnLayout = document.getElementById('btnLayout');
const layoutMenu = document.getElementById('layoutMenu');
const btnSettings = document.getElementById('btnSettings');
const settingsDialog = document.getElementById('settingsDialog');
const settingsForm = document.getElementById('settingsForm');
const accountCountSelect = document.getElementById('accountCount');
const clearOnStartCheck = document.getElementById('clearOnStart');
const justPokedexCheck = document.getElementById('justPokedexEnabled');
const piwQolCheck = document.getElementById('piwQolEnabled');
const viAuditCheck = document.getElementById('viAuditEnabled');

/** @type {{
 *  accountCount: number,
 *  lastUrl: string,
 *  clearSessionOnStart: boolean,
 *  justPokedexEnabled: boolean,
 *  piwQolEnabled: boolean,
 *  viAuditEnabled: boolean,
 *  accountNames: Record<string, string>,
 *  autoClick: Record<string, { x: number, y: number, intervalMs: number }>,
 *  zoomFactors: Record<string, number>,
 *  accountUrls: Record<string, string>,
 *  openAccounts: number[],
 *  layoutMode: 'equal' | 'focus-right' | 'focus-bottom',
 *  focusAccountId: number | null,
 *  layoutSplits: { cols: number[], rows: number[], focusMain: number }
 * }} */
let config = {
  accountCount: 4,
  lastUrl: '',
  clearSessionOnStart: false,
  justPokedexEnabled: true,
  piwQolEnabled: true,
  viAuditEnabled: true,
  accountNames: {},
  autoClick: {},
  zoomFactors: {},
  accountUrls: {},
  openAccounts: [],
  layoutMode: 'equal',
  focusAccountId: null,
  layoutSplits: { cols: [], rows: [], focusMain: 0.72 },
};

const LAYOUT_MODES = ['equal', 'focus-right', 'focus-bottom'];
const MIN_INTERVAL_MS = 100;
const DEFAULT_INTERVAL_MS = 1000;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.1;
const MIN_SPLIT_FR = 0.15;
const MIN_FOCUS_MAIN = 0.45;
const MAX_FOCUS_MAIN = 0.88;

/** @type {number | null} */
let lastFocusedAccountId = null;

/** @type {ReturnType<typeof setTimeout> | null} */
let saveSplitsTimer = null;

function normalizeUrl(raw) {
  const value = (raw || '').trim();
  if (!value) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return value;
  return `https://${value}`;
}

/** @type {string | null} */
let guestPreloadUrl = null;
/** @type {{ earlyCode: string | null, lateCode: string | null, reopenCode: string } | null} */
let sampleToolsBundleCache = null;

async function ensureGuestPreloadUrl() {
  if (guestPreloadUrl) return guestPreloadUrl;
  try {
    guestPreloadUrl = await window.launcher.getGuestPreloadUrl();
  } catch (err) {
    console.warn('[SampleTools] Preload URL indisponível:', err);
  }
  return guestPreloadUrl;
}

async function getSampleToolsBundle(force = false) {
  if (!force && sampleToolsBundleCache) return sampleToolsBundleCache;
  try {
    sampleToolsBundleCache = await window.launcher.getSampleToolsBundle();
    return sampleToolsBundleCache;
  } catch (err) {
    console.warn('[SampleTools] Bundle indisponível:', err);
    return null;
  }
}

async function injectSampleTools(webview, { forceDex = false, forcePiw = false } = {}) {
  if (!webview || typeof webview.executeJavaScript !== 'function') return;
  const wantDex = config.justPokedexEnabled !== false;
  const wantPiw = config.piwQolEnabled !== false;
  const url = (() => {
    try {
      return webview.getURL?.() || webview.src || '';
    } catch (_) {
      return '';
    }
  })();
  const wantVi = config.viAuditEnabled !== false && /(^|\.)valoridle\.com\.br/i.test(url);
  if (!wantDex && !wantPiw && !wantVi) return;

  try {
    const bundle = await getSampleToolsBundle(forceDex || forcePiw);
    if (!bundle) return;

    // Fallback caso o guest-preload não tenha corrido (ou reinjeção forçada)
    if (wantPiw && bundle.earlyCode) {
      const code = forcePiw
        ? `window.__launcherPiwQol = false;\n${bundle.earlyCode}`
        : bundle.earlyCode;
      await webview.executeJavaScript(code, true);
    }
    if (wantDex && bundle.lateCode) {
      const code = forceDex
        ? `window.__launcherJustPokedex = false;\n${bundle.lateCode}`
        : bundle.lateCode;
      await webview.executeJavaScript(code, true);
    }
    if (wantVi && bundle.viAuditCode) {
      await webview.executeJavaScript(bundle.viAuditCode, true);
    }
    if (bundle.reopenCode && (wantDex || wantPiw)) {
      await webview.executeJavaScript(bundle.reopenCode, true);
    }
  } catch (err) {
    console.warn('[SampleTools] Falha ao injetar:', err);
  }
}

async function reopenSampleTools() {
  const webviews = getWebviews().filter((wv) => wv?.src);
  if (webviews.length === 0) {
    alert('Abra pelo menos uma conta com o jogo antes de reabrir o SampleTools.');
    return;
  }

  btnSampleTools?.classList.add('is-busy');
  try {
    for (const wv of webviews) {
      let status = null;
      try {
        status = await wv.executeJavaScript(
          `(typeof window.__sampleToolsReopen === 'function'
            ? window.__sampleToolsReopen()
            : { hasPokedex: !!window.__launcherJustPokedex, hasPanel: !!document.getElementById('pokemon-reader-panel'), hasPiw: !!window.__launcherPiwQol, dock: {} })`,
          true
        );
      } catch (_) {}

      const needDex =
        config.justPokedexEnabled !== false &&
        (!status?.hasPokedex || !status?.hasPanel);
      const needPiw = config.piwQolEnabled !== false && !status?.hasPiw;

      if (needDex || needPiw || !status) {
        await injectSampleTools(wv, { forceDex: needDex || !status, forcePiw: needPiw || !status });
        try {
          await wv.executeJavaScript(
            `typeof window.__sampleToolsReopen === 'function' && window.__sampleToolsReopen()`,
            true
          );
        } catch (_) {}
      }
    }
  } finally {
    btnSampleTools?.classList.remove('is-busy');
  }
}

function gridColsFor(count) {
  if (count <= 1) return 1;
  if (count === 2) return 2;
  if (count === 3) return 3;
  if (count <= 4) return 2;
  if (count <= 6) return 3;
  return 3;
}

function gridRowsFor(count, cols) {
  return Math.max(1, Math.ceil(count / cols));
}

function normalizeLayoutMode(mode) {
  return LAYOUT_MODES.includes(mode) ? mode : 'equal';
}

function getLayoutMode() {
  return normalizeLayoutMode(config.layoutMode);
}

function getLayoutSplits() {
  const raw = config.layoutSplits || {};
  const focusMain = Number(raw.focusMain);
  return {
    cols: Array.isArray(raw.cols) ? raw.cols.map(Number).filter((n) => n > 0) : [],
    rows: Array.isArray(raw.rows) ? raw.rows.map(Number).filter((n) => n > 0) : [],
    focusMain: Number.isFinite(focusMain)
      ? Math.min(MAX_FOCUS_MAIN, Math.max(MIN_FOCUS_MAIN, focusMain))
      : 0.72,
  };
}

function ensureSplitArray(values, length) {
  if (length <= 0) return [];
  if (Array.isArray(values) && values.length === length && values.every((n) => n > 0)) {
    return values.map(Number);
  }
  return Array.from({ length }, () => 1);
}

function normalizeFrPair(a, b, min = MIN_SPLIT_FR) {
  let nextA = Math.max(min, a);
  let nextB = Math.max(min, b);
  const total = nextA + nextB;
  return [nextA / total, nextB / total];
}

function scheduleSaveSplits(partial) {
  const prev = getLayoutSplits();
  config.layoutSplits = {
    cols: partial.cols ?? prev.cols,
    rows: partial.rows ?? prev.rows,
    focusMain: partial.focusMain ?? prev.focusMain,
  };
  if (saveSplitsTimer) clearTimeout(saveSplitsTimer);
  saveSplitsTimer = setTimeout(() => {
    saveSplitsTimer = null;
    window.launcher.setConfig({ layoutSplits: config.layoutSplits }).then((next) => {
      config = next;
    });
  }, 250);
}

function getFocusAccountId(ids = getOpenAccounts()) {
  const list = ids.length > 0 ? ids : [1];
  const wanted = Number(config.focusAccountId);
  if (list.includes(wanted)) return wanted;
  return list[0];
}

async function setFocusAccount(accountId) {
  const id = Number(accountId);
  if (!id) return;
  config.focusAccountId = id;
  lastFocusedAccountId = id;
  applyLayout();
  config = await window.launcher.setConfig({ focusAccountId: id });
}

function clearSplitters() {
  gridEl.querySelectorAll('.grid-splitter').forEach((el) => el.remove());
}

function frListToCss(values) {
  return values.map((v) => `${v}fr`).join(' ');
}

/**
 * Posiciona splitters e aplica template do grid sem mover nós no DOM
 * (webviews do Electron reiniciam se forem reordenadas).
 */
function applyLayout() {
  const ids = getOpenAccounts();
  const count = Math.max(1, ids.length);
  const mode = count <= 1 ? 'equal' : getLayoutMode();
  const splits = getLayoutSplits();
  const cols = gridColsFor(count);
  const rows = gridRowsFor(count, cols);

  gridEl.dataset.layout = mode;
  gridEl.dataset.cols = String(cols);
  gridEl.style.removeProperty('grid-template-columns');
  gridEl.style.removeProperty('grid-template-rows');
  gridEl.style.removeProperty('--thumb-track');

  const panes = [...gridEl.querySelectorAll('.pane')];
  const focusId = getFocusAccountId(ids);

  for (const pane of panes) {
    const id = Number(pane.dataset.account);
    pane.classList.remove('is-focus', 'is-thumb');
    pane.style.removeProperty('grid-column');
    pane.style.removeProperty('grid-row');

    if (mode === 'equal' || count <= 1) {
      if (pane._webview) pane._webview.style.pointerEvents = '';
      continue;
    }

    if (id === focusId) {
      pane.classList.add('is-focus');
      if (pane._webview) pane._webview.style.pointerEvents = '';
    } else {
      pane.classList.add('is-thumb');
      if (pane._webview) pane._webview.style.pointerEvents = 'none';
    }
  }

  if (mode === 'equal' || count <= 1) {
    const colFr = ensureSplitArray(splits.cols, cols);
    const rowFr = ensureSplitArray(splits.rows, rows);
    config.layoutSplits = { ...splits, cols: colFr, rows: rowFr };
    gridEl.style.gridTemplateColumns = frListToCss(colFr);
    gridEl.style.gridTemplateRows = frListToCss(rowFr);

    // Posição implícita por ordem DOM — não reordenar
    panes.forEach((pane) => {
      pane.style.gridColumn = '';
      pane.style.gridRow = '';
    });
  } else if (mode === 'focus-right') {
    const main = splits.focusMain;
    const side = Math.max(0.12, 1 - main);
    gridEl.style.gridTemplateColumns = `${main}fr ${side}fr`;

    const thumbs = panes.filter((p) => Number(p.dataset.account) !== focusId);
    const thumbRows = Math.max(1, thumbs.length);
    gridEl.style.gridTemplateRows = `repeat(${thumbRows}, minmax(0, 1fr))`;

    const focusPane = panes.find((p) => Number(p.dataset.account) === focusId);
    if (focusPane) {
      focusPane.style.gridColumn = '1';
      focusPane.style.gridRow = `1 / ${thumbRows + 1}`;
    }
    thumbs.forEach((pane, i) => {
      pane.style.gridColumn = '2';
      pane.style.gridRow = String(i + 1);
    });
  } else if (mode === 'focus-bottom') {
    const main = splits.focusMain;
    const side = Math.max(0.12, 1 - main);
    gridEl.style.gridTemplateRows = `${main}fr ${side}fr`;

    const thumbs = panes.filter((p) => Number(p.dataset.account) !== focusId);
    const thumbCols = Math.max(1, thumbs.length);
    gridEl.style.gridTemplateColumns = `repeat(${thumbCols}, minmax(0, 1fr))`;

    const focusPane = panes.find((p) => Number(p.dataset.account) === focusId);
    if (focusPane) {
      focusPane.style.gridColumn = `1 / ${thumbCols + 1}`;
      focusPane.style.gridRow = '1';
    }
    thumbs.forEach((pane, i) => {
      pane.style.gridColumn = String(i + 1);
      pane.style.gridRow = '2';
    });
  }

  updateLayoutMenuActive();
  rebuildSplitters();
}

function updateLayoutMenuActive() {
  if (!layoutMenu) return;
  const mode = getLayoutMode();
  layoutMenu.querySelectorAll('[data-layout]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-layout') === mode);
  });
}

function setLayoutMenuOpen(open) {
  if (!layoutMenu || !btnLayout) return;
  layoutMenu.classList.toggle('open', open);
  btnLayout.setAttribute('aria-expanded', open ? 'true' : 'false');
}

async function setLayoutMode(mode) {
  const next = normalizeLayoutMode(mode);
  config.layoutMode = next;
  applyLayout();
  config = await window.launcher.setConfig({ layoutMode: next });
  setLayoutMenuOpen(false);
}

function rebuildSplitters() {
  clearSplitters();

  const ids = getOpenAccounts();
  const count = Math.max(1, ids.length);
  if (count <= 1) return;

  const mode = getLayoutMode();
  const rect = gridEl.getBoundingClientRect();
  const pad = 6;
  const gap = 6;

  if (mode === 'equal') {
    const cols = gridColsFor(count);
    const rows = gridRowsFor(count, cols);
    const splits = getLayoutSplits();
    const colFr = ensureSplitArray(splits.cols, cols);
    const rowFr = ensureSplitArray(splits.rows, rows);
    const innerW = Math.max(1, rect.width - pad * 2);
    const innerH = Math.max(1, rect.height - pad * 2);
    const colSum = colFr.reduce((a, b) => a + b, 0);
    const rowSum = rowFr.reduce((a, b) => a + b, 0);
    const colGapTotal = gap * Math.max(0, cols - 1);
    const rowGapTotal = gap * Math.max(0, rows - 1);
    const usableW = Math.max(1, innerW - colGapTotal);
    const usableH = Math.max(1, innerH - rowGapTotal);

    let x = pad;
    for (let i = 0; i < cols - 1; i++) {
      x += (colFr[i] / colSum) * usableW;
      const handle = document.createElement('div');
      handle.className = 'grid-splitter col';
      handle.style.left = `${x + gap / 2}px`;
      handle.title = 'Arraste para redimensionar colunas';
      handle.addEventListener('pointerdown', (e) => startEqualResize(e, 'col', i, colFr, rowFr));
      gridEl.appendChild(handle);
      x += gap;
    }

    let y = pad;
    for (let i = 0; i < rows - 1; i++) {
      y += (rowFr[i] / rowSum) * usableH;
      const handle = document.createElement('div');
      handle.className = 'grid-splitter row';
      handle.style.top = `${y + gap / 2}px`;
      handle.title = 'Arraste para redimensionar linhas';
      handle.addEventListener('pointerdown', (e) => startEqualResize(e, 'row', i, colFr, rowFr));
      gridEl.appendChild(handle);
      y += gap;
    }
    return;
  }

  // Focus: um splitter entre principal e faixa de miniaturas
  const splits = getLayoutSplits();
  const main = splits.focusMain;
  const handle = document.createElement('div');
  handle.className = `grid-splitter focus ${mode === 'focus-right' ? 'col' : 'row'}`;
  handle.title = 'Arraste para redimensionar o painel principal';

  if (mode === 'focus-right') {
    const innerW = Math.max(1, rect.width - pad * 2 - gap);
    const x = pad + main * innerW + gap / 2;
    handle.style.left = `${x}px`;
  } else {
    const innerH = Math.max(1, rect.height - pad * 2 - gap);
    const y = pad + main * innerH + gap / 2;
    handle.style.top = `${y}px`;
  }

  handle.addEventListener('pointerdown', (e) => startFocusResize(e, mode));
  gridEl.appendChild(handle);
}

function startEqualResize(e, axis, index, colFr, rowFr) {
  e.preventDefault();
  e.stopPropagation();

  const handle = e.currentTarget;
  handle.classList.add('is-dragging');
  gridEl.classList.add('is-resizing', axis === 'col' ? 'is-resizing-col' : 'is-resizing-row');

  const startPos = axis === 'col' ? e.clientX : e.clientY;
  const pad = 6;
  const gap = 6;
  const fr = axis === 'col' ? [...colFr] : [...rowFr];
  const a0 = fr[index];
  const b0 = fr[index + 1];
  const pair = a0 + b0;
  const rect = gridEl.getBoundingClientRect();
  const count = fr.length;
  const inner = axis === 'col'
    ? Math.max(1, rect.width - pad * 2 - gap * Math.max(0, count - 1))
    : Math.max(1, rect.height - pad * 2 - gap * Math.max(0, count - 1));
  const sumAll = fr.reduce((a, b) => a + b, 0);
  const pairPx = (pair / sumAll) * inner;

  const onMove = (ev) => {
    const delta = (axis === 'col' ? ev.clientX : ev.clientY) - startPos;
    let nextA = (a0 / pair) * pairPx + delta;
    let nextB = pairPx - nextA;
    const minPx = MIN_SPLIT_FR * pairPx;
    nextA = Math.min(pairPx - minPx, Math.max(minPx, nextA));
    nextB = pairPx - nextA;
    const [na, nb] = normalizeFrPair(nextA, nextB, MIN_SPLIT_FR);
    fr[index] = na * pair;
    fr[index + 1] = nb * pair;

    if (axis === 'col') {
      gridEl.style.gridTemplateColumns = frListToCss(fr);
      scheduleSaveSplits({ cols: fr, rows: rowFr });
    } else {
      gridEl.style.gridTemplateRows = frListToCss(fr);
      scheduleSaveSplits({ cols: colFr, rows: fr });
    }
    // Reposiciona handles sem recriar (evita perder o pointer capture)
    repositionEqualSplitters(axis === 'col' ? fr : colFr, axis === 'col' ? rowFr : fr, handle);
  };

  const onUp = () => {
    handle.classList.remove('is-dragging');
    gridEl.classList.remove('is-resizing', 'is-resizing-col', 'is-resizing-row');
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    rebuildSplitters();
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function repositionEqualSplitters(colFr, rowFr, activeHandle) {
  const rect = gridEl.getBoundingClientRect();
  const pad = 6;
  const gap = 6;
  const cols = colFr.length;
  const rows = rowFr.length;
  const innerW = Math.max(1, rect.width - pad * 2);
  const innerH = Math.max(1, rect.height - pad * 2);
  const colSum = colFr.reduce((a, b) => a + b, 0);
  const rowSum = rowFr.reduce((a, b) => a + b, 0);
  const usableW = Math.max(1, innerW - gap * Math.max(0, cols - 1));
  const usableH = Math.max(1, innerH - gap * Math.max(0, rows - 1));

  const colHandles = [...gridEl.querySelectorAll('.grid-splitter.col:not(.focus)')];
  let x = pad;
  for (let i = 0; i < cols - 1; i++) {
    x += (colFr[i] / colSum) * usableW;
    if (colHandles[i] && colHandles[i] !== activeHandle) {
      colHandles[i].style.left = `${x + gap / 2}px`;
    } else if (colHandles[i]) {
      colHandles[i].style.left = `${x + gap / 2}px`;
    }
    x += gap;
  }

  const rowHandles = [...gridEl.querySelectorAll('.grid-splitter.row:not(.focus)')];
  let y = pad;
  for (let i = 0; i < rows - 1; i++) {
    y += (rowFr[i] / rowSum) * usableH;
    if (rowHandles[i]) rowHandles[i].style.top = `${y + gap / 2}px`;
    y += gap;
  }
}

function startFocusResize(e, mode) {
  e.preventDefault();
  e.stopPropagation();

  const handle = e.currentTarget;
  handle.classList.add('is-dragging');
  const axis = mode === 'focus-right' ? 'col' : 'row';
  gridEl.classList.add('is-resizing', axis === 'col' ? 'is-resizing-col' : 'is-resizing-row');

  const rect = gridEl.getBoundingClientRect();
  const pad = 6;
  const gap = 6;

  const onMove = (ev) => {
    let ratio;
    if (mode === 'focus-right') {
      const usable = Math.max(1, rect.width - pad * 2 - gap);
      ratio = (ev.clientX - rect.left - pad) / usable;
    } else {
      const usable = Math.max(1, rect.height - pad * 2 - gap);
      ratio = (ev.clientY - rect.top - pad) / usable;
    }
    const focusMain = Math.min(MAX_FOCUS_MAIN, Math.max(MIN_FOCUS_MAIN, ratio));
    const side = Math.max(0.12, 1 - focusMain);

    if (mode === 'focus-right') {
      gridEl.style.gridTemplateColumns = `${focusMain}fr ${side}fr`;
      handle.style.left = `${pad + focusMain * (rect.width - pad * 2 - gap) + gap / 2}px`;
    } else {
      gridEl.style.gridTemplateRows = `${focusMain}fr ${side}fr`;
      handle.style.top = `${pad + focusMain * (rect.height - pad * 2 - gap) + gap / 2}px`;
    }
    scheduleSaveSplits({ focusMain });
  };

  const onUp = () => {
    handle.classList.remove('is-dragging');
    gridEl.classList.remove('is-resizing', 'is-resizing-col', 'is-resizing-row');
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    rebuildSplitters();
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function accountsFromCount(count) {
  const n = Math.max(1, Number(count) || 1);
  return Array.from({ length: n }, (_, i) => i + 1);
}

function getOpenAccounts() {
  if (Array.isArray(config.openAccounts) && config.openAccounts.length > 0) {
    return config.openAccounts.map(Number).filter((id) => id > 0);
  }
  return accountsFromCount(config.accountCount);
}

function icon(paths) {
  return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">${paths}</svg>`;
}

const ICONS = {
  back: icon('<polyline points="15 18 9 12 15 6"/>'),
  refresh: icon('<path d="M21 12a9 9 0 1 1-2.6-6.3"/><polyline points="21 3 21 9 15 9"/>'),
  popout: icon('<path d="M14 3h7v7"/><path d="M10 14L21 3"/><path d="M21 14v7H3V3h7"/>'),
  fullscreen: icon('<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>'),
  promote: icon('<path d="M4 14h7v7M20 10h-7V3M14 10l7-7M10 14L3 21"/>'),
  close: icon('<path d="M18 6L6 18M6 6l12 12"/>'),
  target: icon('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
  click: icon('<path d="M9 9v7a2 2 0 0 0 2 2h1"/><path d="M9 13h4"/><path d="M13 9l5 2-2.5 1.2L17 17l-2 .5-1.3-3.8L11 15V5a2 2 0 0 1 2-2h0a2 2 0 0 1 2 2v4"/>'),
  play: icon('<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>'),
  stop: icon('<rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor" stroke="none"/>'),
};

function getWebviews() {
  return [...gridEl.querySelectorAll('webview')];
}

function clampZoom(factor) {
  const rounded = Math.round(Number(factor) * 100) / 100;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number.isFinite(rounded) ? rounded : 1));
}

function getZoomFactor(accountId) {
  const raw = config.zoomFactors?.[String(accountId)];
  return clampZoom(typeof raw === 'number' ? raw : 1);
}

async function saveZoomFactor(accountId, factor) {
  const key = String(accountId);
  const next = clampZoom(factor);
  const zoomFactors = { ...(config.zoomFactors || {}), [key]: next };
  if (next === 1) delete zoomFactors[key];
  config = await window.launcher.setConfig({ zoomFactors });
  return getZoomFactor(accountId);
}

function formatZoom(factor) {
  return `${Math.round(clampZoom(factor) * 100)}%`;
}

function defaultAccountName(accountId) {
  return `Conta ${accountId}`;
}

function getAccountName(accountId) {
  const custom = config.accountNames?.[String(accountId)];
  const name = typeof custom === 'string' ? custom.trim() : '';
  return name || defaultAccountName(accountId);
}

async function saveAccountName(accountId, rawName) {
  const key = String(accountId);
  const trimmed = (rawName || '').trim();
  const names = { ...(config.accountNames || {}) };

  if (!trimmed || trimmed === defaultAccountName(accountId)) {
    delete names[key];
  } else {
    names[key] = trimmed.slice(0, 40);
  }

  config = await window.launcher.setConfig({ accountNames: names });
  return getAccountName(accountId);
}

function getAccountUrl(accountId) {
  const custom = config.accountUrls?.[String(accountId)];
  if (typeof custom === 'string' && custom.trim()) return custom.trim();
  return config.lastUrl || '';
}

async function saveAccountUrl(accountId, url) {
  const key = String(accountId);
  const accountUrls = { ...(config.accountUrls || {}), [key]: url };
  config = await window.launcher.setConfig({ accountUrls });
  return url;
}

function getAutoClickConfig(accountId) {
  const raw = config.autoClick?.[String(accountId)] || {};
  const intervalMs = Math.max(MIN_INTERVAL_MS, Number(raw.intervalMs) || DEFAULT_INTERVAL_MS);
  const hasPoint =
    typeof raw.x === 'number' &&
    typeof raw.y === 'number' &&
    raw.x >= 0 &&
    raw.x <= 1 &&
    raw.y >= 0 &&
    raw.y <= 1;

  return {
    x: hasPoint ? raw.x : null,
    y: hasPoint ? raw.y : null,
    intervalMs,
    hasPoint,
  };
}

async function saveAutoClickConfig(accountId, partial) {
  const key = String(accountId);
  const prev = getAutoClickConfig(accountId);
  const next = {
    intervalMs: Math.max(MIN_INTERVAL_MS, Number(partial.intervalMs ?? prev.intervalMs) || DEFAULT_INTERVAL_MS),
  };

  const x = partial.x !== undefined ? partial.x : prev.x;
  const y = partial.y !== undefined ? partial.y : prev.y;

  if (typeof x === 'number' && typeof y === 'number') {
    next.x = Math.min(1, Math.max(0, x));
    next.y = Math.min(1, Math.max(0, y));
  }

  const all = { ...(config.autoClick || {}), [key]: next };
  config = await window.launcher.setConfig({ autoClick: all });
  return getAutoClickConfig(accountId);
}

function startRename(titleEl, accountId) {
  if (titleEl.dataset.editing === '1') return;
  titleEl.dataset.editing = '1';

  const current = getAccountName(accountId);
  const input = document.createElement('input');
  input.className = 'pane-title-input';
  input.type = 'text';
  input.maxLength = 40;
  input.value = current;
  input.setAttribute('aria-label', `Nome da conta ${accountId}`);

  titleEl.replaceWith(input);
  input.focus();
  input.select();

  let finished = false;
  const finish = async (commit) => {
    if (finished) return;
    finished = true;

    const nextName = commit
      ? await saveAccountName(accountId, input.value)
      : getAccountName(accountId);

    const title = document.createElement('div');
    title.className = 'pane-title';
    title.textContent = nextName;
    title.title = 'Clique para renomear';
    title.addEventListener('click', () => startRename(title, accountId));

    input.replaceWith(title);
    if (IS_POPOUT) document.title = nextName;
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      finish(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish(false);
    }
  });

  input.addEventListener('blur', () => finish(true));
}

/**
 * Clique sem roubar foco das outras abas.
 * Não usamos sendInputEvent: no Chromium, mouseDown ativa a webview
 * e tira o foco de quem o usuário está usando.
 */
async function sendClick(webview, xRatio, yRatio) {
  if (!webview || !webview.src) return false;
  if (typeof webview.executeJavaScript !== 'function') return false;

  const xr = Number(xRatio);
  const yr = Number(yRatio);
  if (!Number.isFinite(xr) || !Number.isFinite(yr)) return false;

  try {
    const ok = await webview.executeJavaScript(
      `(() => {
        const x = Math.max(0, Math.min(window.innerWidth - 1, Math.round(${xr} * window.innerWidth)));
        const y = Math.max(0, Math.min(window.innerHeight - 1, Math.round(${yr} * window.innerHeight)));
        const el = document.elementFromPoint(x, y) || document.body;
        if (!el) return false;

        const base = {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: window,
          clientX: x,
          clientY: y,
          screenX: (window.screenX || 0) + x,
          screenY: (window.screenY || 0) + y,
          button: 0,
          detail: 1,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
        };
        const down = Object.assign({}, base, { buttons: 1 });
        const up = Object.assign({}, base, { buttons: 0 });

        const fire = (target) => {
          for (const [Ctor, type, init] of [
            [PointerEvent, 'pointerdown', down],
            [MouseEvent, 'mousedown', down],
            [PointerEvent, 'pointerup', up],
            [MouseEvent, 'mouseup', up],
            [MouseEvent, 'click', up],
          ]) {
            try { target.dispatchEvent(new Ctor(type, init)); } catch (_) {}
          }
        };

        fire(el);
        return true;
      })();`,
      true
    );
    return !!ok;
  } catch (_) {
    return false;
  }
}

function getPaneLiveUrl(pane) {
  if (!pane) return '';
  const wv = pane._webview;
  try {
    const live = wv?.getURL?.() || wv?.src || '';
    if (live && live !== 'about:blank') return live;
  } catch (_) {}
  if (pane._urlInput?.value) {
    const typed = normalizeUrl(pane._urlInput.value);
    if (typed) return typed;
  }
  return getAccountUrl(pane._accountId || Number(pane.dataset.account));
}

function getPaneLiveState(pane) {
  if (!pane) return {};
  return {
    url: getPaneLiveUrl(pane),
    zoomFactor: typeof pane._getZoom === 'function' ? pane._getZoom() : getZoomFactor(pane._accountId),
    autoClickRunning: !!pane._isAutoRunning?.(),
  };
}

function parkPaneForPopout(accountId) {
  const pane = gridEl.querySelector(`.pane[data-account="${accountId}"]`);
  if (!pane || IS_POPOUT) return;

  pane._stopAutoClick?.();
  const url = getPaneLiveUrl(pane);
  pane._parkedUrl = url || pane._parkedUrl || '';

  try {
    pane._webview?.removeAttribute('src');
  } catch (_) {}

  pane.classList.add('is-popped-out');
  pane._hideWebview?.();
  const empty = pane.querySelector('.pane-empty');
  if (empty) {
    empty.textContent = 'Esta conta está em janela separada. Feche a janela para devolver a aba ao launcher.';
    empty.style.display = 'flex';
  }
}

async function unparkPaneFromPopout(accountId, returnState = {}) {
  if (IS_POPOUT) return;
  const pane = gridEl.querySelector(`.pane[data-account="${accountId}"]`);
  if (!pane?.classList.contains('is-popped-out')) return;

  pane.classList.remove('is-popped-out');
  const url =
    (typeof returnState.url === 'string' && returnState.url.trim()) ||
    pane._parkedUrl ||
    getAccountUrl(accountId);
  pane._parkedUrl = null;

  if (url) {
    if (pane._urlInput) pane._urlInput.value = url;
    await pane._enter?.(url);
    if (Number.isFinite(Number(returnState.zoomFactor))) {
      await pane._setZoomFromHost?.(Number(returnState.zoomFactor));
    }
    if (returnState.autoClickRunning) {
      // Espera a página carregar um pouco antes de retomar
      setTimeout(() => pane._startAutoClick?.(), 500);
    }
  } else {
    const empty = pane.querySelector('.pane-empty');
    if (empty) empty.textContent = 'Cole a URL acima e clique em Iniciar';
  }
}

async function openAccountPopout(accountId) {
  const pane = gridEl.querySelector(`.pane[data-account="${accountId}"]`);
  if (!pane) return false;

  // Já aberta: só foca (mantém a aba estacionada)
  if (await window.launcher.isPopoutOpen(accountId)) {
    await window.launcher.openPopout(accountId, getPaneLiveState(pane));
    if (!pane.classList.contains('is-popped-out')) parkPaneForPopout(accountId);
    return true;
  }

  const state = getPaneLiveState(pane);
  if (state.url) await saveAccountUrl(accountId, normalizeUrl(state.url) || state.url);
  if (Number.isFinite(Number(state.zoomFactor))) {
    await saveZoomFactor(accountId, Number(state.zoomFactor));
  }

  pane._stopAutoClick?.();

  const ok = await window.launcher.openPopout(accountId, state);
  if (ok) parkPaneForPopout(accountId);
  return ok;
}

// Partição da conta conforme a geração de sessão (persist:s<gen>-account-<id>). Trocar a geração
// (em "Limpar sessões") dá a cada conta uma partição nova e limpa, sem o throttle do App Check.
function partitionFor(accountId) {
  const gen = Number(config.sessionGen) || 0;
  return gen > 0 ? `persist:s${gen}-account-${accountId}` : `persist:account-${accountId}`;
}

function createPane(accountId, options = {}) {
  const isPopout = !!(options.isPopout || IS_POPOUT);
  const pane = document.createElement('section');
  pane.className = 'pane';
  pane.dataset.account = String(accountId);

  const bar = document.createElement('div');
  bar.className = 'pane-bar';

  const title = document.createElement('div');
  title.className = 'pane-title';
  title.textContent = getAccountName(accountId);
  title.title = 'Clique para renomear';
  title.addEventListener('click', () => startRename(title, accountId));

  const actions = document.createElement('div');
  actions.className = 'pane-actions';

  const mkBtn = (titleText, html, className = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = titleText;
    b.innerHTML = html;
    if (className) b.className = className;
    return b;
  };

  const btnBack = mkBtn('Voltar', ICONS.back);
  const btnRefresh = mkBtn('Atualizar', ICONS.refresh);
  const btnZoomOut = mkBtn('Diminuir zoom (Ctrl+-)', '<span class="zoom-glyph">−</span>');
  const btnZoomLabel = document.createElement('button');
  btnZoomLabel.type = 'button';
  btnZoomLabel.className = 'zoom-label';
  btnZoomLabel.title = 'Clique para resetar zoom (Ctrl+0)';
  const btnZoomIn = mkBtn('Aumentar zoom (Ctrl++)', '<span class="zoom-glyph">+</span>');
  const btnPop = mkBtn('Abrir em janela', ICONS.popout);
  const btnFs = mkBtn('Tela cheia da conta', ICONS.fullscreen);
  const btnPromote = mkBtn('Tornar principal', ICONS.promote, 'btn-promote');
  btnPromote.setAttribute('data-keep-thumb', '1');
  const btnClose = mkBtn('Fechar página', ICONS.close, 'danger');

  actions.append(btnBack, btnRefresh, btnZoomOut, btnZoomLabel, btnZoomIn, btnPop, btnFs, btnPromote, btnClose);
  if (isPopout) {
    btnPromote.remove();
    btnPop.title = 'Fechar janela';
    btnClose.title = 'Fechar janela';
  }
  bar.append(title, actions);

  // --- URL própria da conta ---
  const urlBar = document.createElement('div');
  urlBar.className = 'pane-url-bar';

  const paneUrlInput = document.createElement('input');
  paneUrlInput.type = 'url';
  paneUrlInput.className = 'pane-url-input';
  paneUrlInput.spellcheck = false;
  paneUrlInput.autocomplete = 'off';
  paneUrlInput.placeholder = 'URL desta conta…';
  paneUrlInput.value = getAccountUrl(accountId);
  paneUrlInput.setAttribute('aria-label', `URL da conta ${accountId}`);

  const btnEnter = document.createElement('button');
  btnEnter.type = 'button';
  btnEnter.className = 'btn-mini btn-enter';
  btnEnter.innerHTML = `${ICONS.play}<span>Iniciar</span>`;
  btnEnter.title = 'Abrir só nesta conta (não altera as outras)';

  urlBar.append(paneUrlInput, btnEnter);

  // --- Auto-click toolbar ---
  const clickBar = document.createElement('div');
  clickBar.className = 'pane-click-bar';

  const btnPick = document.createElement('button');
  btnPick.type = 'button';
  btnPick.className = 'btn-mini';
  btnPick.innerHTML = `${ICONS.target}<span>Definir ponto</span>`;
  btnPick.title = 'Clique na página para marcar o local do auto-click';

  const btnOnce = document.createElement('button');
  btnOnce.type = 'button';
  btnOnce.className = 'btn-mini';
  btnOnce.innerHTML = `${ICONS.click}<span>Clicar 1x</span>`;
  btnOnce.title = 'Dispara um clique no ponto marcado';

  const btnAuto = document.createElement('button');
  btnAuto.type = 'button';
  btnAuto.className = 'btn-mini';
  btnAuto.innerHTML = `${ICONS.play}<span>Auto-click</span>`;
  btnAuto.title = 'Liga/desliga o auto-click desta conta';

  const intervalLabel = document.createElement('label');
  intervalLabel.className = 'interval';
  intervalLabel.title = 'Intervalo entre cliques (ms)';
  intervalLabel.innerHTML = `ms <input type="number" min="${MIN_INTERVAL_MS}" step="50" />`;
  const intervalInput = intervalLabel.querySelector('input');

  clickBar.append(btnPick, btnOnce, btnAuto, intervalLabel);

  const body = document.createElement('div');
  body.className = 'pane-body';

  const empty = document.createElement('div');
  empty.className = 'pane-empty';
  empty.textContent = 'Cole a URL acima e clique em Iniciar';

  const webview = document.createElement('webview');
  webview.setAttribute('partition', partitionFor(accountId));
  webview.setAttribute('allowpopups', '');
  webview.setAttribute('useragent', CHROME_UA);   // sem "Electron" no UA: o App Check (reCAPTCHA) do jogo não bloqueia
  webview.style.display = 'none';
  webview.setAttribute(
    'webpreferences',
    'contextIsolation=yes, javascript=yes, images=yes, webgl=yes, plugins=no, backgroundThrottling=no'
  );
  if (guestPreloadUrl) {
    webview.setAttribute('preload', guestPreloadUrl);
  }

  const marker = document.createElement('div');
  marker.className = 'click-marker';
  marker.title = 'Ponto do auto-click';

  const overlay = document.createElement('div');
  overlay.className = 'click-overlay';
  overlay.hidden = true;

  body.append(empty, webview, marker, overlay);

  let autoTimer = null;
  let autoGen = 0;
  let picking = false;
  let clickCfg = getAutoClickConfig(accountId);
  let zoomFactor = getZoomFactor(accountId);
  intervalInput.value = String(clickCfg.intervalMs);

  const updateZoomLabel = () => {
    btnZoomLabel.textContent = formatZoom(zoomFactor);
  };

  const applyZoomToWebview = (factor) => {
    zoomFactor = clampZoom(factor);
    try {
      if (typeof webview.setZoomFactor === 'function') {
        webview.setZoomFactor(zoomFactor);
      }
    } catch (_) {}
    updateZoomLabel();
  };

  const changeZoom = async (direction) => {
    lastFocusedAccountId = accountId;
    let next = zoomFactor;
    if (direction === 'in') next = zoomFactor + ZOOM_STEP;
    else if (direction === 'out') next = zoomFactor - ZOOM_STEP;
    else next = 1;
    applyZoomToWebview(next);
    zoomFactor = await saveZoomFactor(accountId, zoomFactor);
    updateZoomLabel();
  };

  updateZoomLabel();

  pane.addEventListener('pointerdown', () => {
    lastFocusedAccountId = accountId;
  });

  pane.addEventListener('click', (e) => {
    if (!pane.classList.contains('is-thumb')) return;
    if (e.target.closest('button, input, a, .pane-title-input')) return;
    setFocusAccount(accountId);
  });

  btnPromote.addEventListener('click', (e) => {
    e.stopPropagation();
    setFocusAccount(accountId);
  });

  webview.addEventListener('focus', () => {
    lastFocusedAccountId = accountId;
  });

  webview.addEventListener('dom-ready', () => {
    applyZoomToWebview(getZoomFactor(accountId));
    void injectSampleTools(webview);
  });

  webview.addEventListener('did-finish-load', () => {
    // Igual ao Ctrl+Shift+R: o 1º load do jogo em cada abertura recarrega ignorando cache (a versão velha em cache quebra o login)
    if (!pane._hardFeito && /valoridle\.com\.br/i.test(webview.getURL() || '')) {
      pane._hardFeito = true;
      webview.reloadIgnoringCache();
      return; // login/scripts entram no did-finish-load do reload
    }
    void injectSampleTools(webview);
    window.__viAudit?.webviewPronta?.(webview);   // preenche depois do reload inicial do jogo
  });

  const updateMarker = () => {
    clickCfg = getAutoClickConfig(accountId);
    if (clickCfg.hasPoint) {
      marker.style.left = `${clickCfg.x * 100}%`;
      marker.style.top = `${clickCfg.y * 100}%`;
      marker.classList.add('visible');
    } else {
      marker.classList.remove('visible');
    }
  };

  const updateAutoButton = () => {
    const running = !!autoTimer;
    btnAuto.classList.toggle('running', running);
    btnAuto.innerHTML = running
      ? `${ICONS.stop}<span>Parar</span>`
      : `${ICONS.play}<span>Auto-click</span>`;
  };

  const flashAt = (xRatio, yRatio) => {
    const flash = document.createElement('div');
    flash.className = 'click-flash';
    flash.style.left = `${xRatio * 100}%`;
    flash.style.top = `${yRatio * 100}%`;
    body.appendChild(flash);
    flash.addEventListener('animationend', () => flash.remove());
  };

  const doClick = async () => {
    clickCfg = getAutoClickConfig(accountId);
    if (!clickCfg.hasPoint) return false;
    // Garante que o clique vai só para ESTA webview desta conta
    if (!webview.isConnected || pane._webview !== webview) return false;
    const ok = await sendClick(webview, clickCfg.x, clickCfg.y);
    if (ok) flashAt(clickCfg.x, clickCfg.y);
    return ok;
  };

  const stopAutoClick = () => {
    autoGen += 1;
    if (autoTimer) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
    updateAutoButton();
  };

  const startAutoClick = () => {
    clickCfg = getAutoClickConfig(accountId);
    if (!clickCfg.hasPoint) {
      alert('Defina o ponto de clique nesta conta antes de ligar o auto-click.');
      return;
    }
    if (!webview.src) {
      alert('Abra a página nesta conta antes de ligar o auto-click.');
      return;
    }

    stopAutoClick();
    const gen = autoGen;
    const intervalMs = clickCfg.intervalMs;

    const tick = () => {
      if (gen !== autoGen) return;
      void doClick().then((ok) => {
        if (gen !== autoGen) return;
        if (!ok) stopAutoClick();
      });
    };

    tick();
    autoTimer = setInterval(tick, intervalMs);
    updateAutoButton();
  };

  const exitPickMode = () => {
    picking = false;
    overlay.hidden = true;
    btnPick.classList.remove('picking');
    btnPick.querySelector('span').textContent = 'Definir ponto';
  };

  const enterPickMode = () => {
    if (!webview.src) {
      alert('Abra a página nesta conta antes de definir o ponto.');
      return;
    }
    picking = true;
    overlay.hidden = false;
    btnPick.classList.add('picking');
    btnPick.querySelector('span').textContent = 'Clique na página…';
    stopAutoClick();
  };

  overlay.addEventListener('click', async (e) => {
    if (!picking) return;
    const rect = overlay.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;

    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;

    clickCfg = await saveAutoClickConfig(accountId, {
      x,
      y,
      intervalMs: Number(intervalInput.value) || DEFAULT_INTERVAL_MS,
    });
    updateMarker();
    exitPickMode();
  });

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && picking) {
      e.preventDefault();
      exitPickMode();
    }
  };
  document.addEventListener('keydown', onKeyDown);

  btnPick.addEventListener('click', () => {
    if (picking) exitPickMode();
    else enterPickMode();
  });

  btnOnce.addEventListener('click', () => {
    clickCfg = getAutoClickConfig(accountId);
    if (!clickCfg.hasPoint) {
      alert('Defina o ponto de clique nesta conta primeiro.');
      return;
    }
    void doClick();
  });

  btnAuto.addEventListener('click', () => {
    if (autoTimer) stopAutoClick();
    else startAutoClick();
  });

  intervalInput.addEventListener('change', async () => {
    const intervalMs = Math.max(MIN_INTERVAL_MS, Number(intervalInput.value) || DEFAULT_INTERVAL_MS);
    intervalInput.value = String(intervalMs);
    clickCfg = await saveAutoClickConfig(accountId, { intervalMs });

    if (autoTimer) {
      stopAutoClick();
      startAutoClick();
    }
  });

  const showWebview = () => {
    empty.style.display = 'none';
    webview.style.display = 'flex';
  };

  const hideWebview = () => {
    stopAutoClick();
    exitPickMode();
    webview.style.display = 'none';
    empty.style.display = 'flex';
    empty.textContent = 'Cole a URL acima e clique em Iniciar';
  };

  const enterThis = async (rawUrl) => {
    const url = normalizeUrl(rawUrl ?? paneUrlInput.value);
    if (!url) {
      paneUrlInput.focus();
      return false;
    }

    if (!isPopout && pane.classList.contains('is-popped-out')) {
      pane._parkedUrl = url;
      paneUrlInput.value = url;
      await saveAccountUrl(accountId, url);
      await window.launcher.closePopout(accountId);
      return true;
    }

    paneUrlInput.value = url;
    await saveAccountUrl(accountId, url);
    pane._hardFeito = false;
    webview.src = url;
    showWebview();
    return true;
  };

  btnEnter.addEventListener('click', () => enterThis());
  paneUrlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      enterThis();
    }
  });

  btnBack.addEventListener('click', () => {
    if (typeof webview.goBack === 'function' && webview.canGoBack()) webview.goBack();
  });

  btnRefresh.addEventListener('click', () => {
    if (webview.src) webview.reload();
  });

  btnZoomIn.addEventListener('click', () => changeZoom('in'));
  btnZoomOut.addEventListener('click', () => changeZoom('out'));
  btnZoomLabel.addEventListener('click', () => changeZoom('reset'));

  btnPop.addEventListener('click', () => {
    if (isPopout) {
      void window.launcher.closePopout(accountId);
      return;
    }
    void openAccountPopout(accountId);
  });

  btnFs.addEventListener('click', () => {
    if (document.fullscreenElement === pane) {
      document.exitFullscreen();
    } else {
      pane.requestFullscreen?.();
    }
  });

  btnClose.addEventListener('click', async () => {
    if (isPopout) {
      await window.launcher.closePopout(accountId);
      return;
    }
    await fecharAba(accountId);
  });

  webview.addEventListener('did-start-loading', showWebview);
  webview.addEventListener('did-fail-load', (e) => {
    if (e.errorCode === -3) return;
    empty.style.display = 'flex';
    empty.textContent = `Falha ao carregar (${e.errorDescription || e.errorCode})`;
    webview.style.display = 'none';
  });

  updateMarker();
  updateAutoButton();

  pane.append(bar, urlBar, clickBar, body);
  pane._webview = webview;
  pane._accountId = accountId;
  pane._urlInput = paneUrlInput;
  pane._enter = enterThis;
  pane._showWebview = showWebview;
  pane._hideWebview = hideWebview;
  pane._stopAutoClick = stopAutoClick;
  pane._startAutoClick = startAutoClick;
  pane._isAutoRunning = () => !!autoTimer;
  pane._getLiveState = () => getPaneLiveState(pane);
  pane._applyZoom = applyZoomToWebview;
  pane._getZoom = () => zoomFactor;
  pane._setZoomFromHost = async (factor) => {
    applyZoomToWebview(factor);
    zoomFactor = await saveZoomFactor(accountId, factor);
    updateZoomLabel();
  };
  pane._destroy = () => {
    stopAutoClick();
    document.removeEventListener('keydown', onKeyDown);
  };
  return pane;
}

function stopAllAutoClicks() {
  gridEl.querySelectorAll('.pane').forEach((pane) => {
    pane._destroy?.();
    pane._stopAutoClick?.();
  });
}

/**
 * Atualiza as abas abertas sem destruir as que já existem e devem permanecer.
 * Assim, páginas/sessões em memória das contas que ficam continuam abertas.
 * @param {number[] | number} [accountIdsOrCount]
 */
function syncGrid(accountIdsOrCount) {
  const desired = Array.isArray(accountIdsOrCount)
    ? accountIdsOrCount.map(Number).filter((id) => id > 0)
    : typeof accountIdsOrCount === 'number'
      ? accountsFromCount(accountIdsOrCount)
      : getOpenAccounts();

  const ids = desired.length > 0 ? desired : [1];

  const desiredSet = new Set(ids);
  const existing = [...gridEl.querySelectorAll('.pane')];

  for (const pane of existing) {
    const id = Number(pane.dataset.account);
    if (!desiredSet.has(id)) {
      void window.launcher.closePopout(id);
      pane._destroy?.();
      pane.remove();
    }
  }

  // Adiciona painéis faltantes; os existentes ficam intactos (webview + URL)
  // Não remonta/reordena webviews no DOM — isso as reiniciaria no Electron.
  for (const id of ids) {
    if (!gridEl.querySelector(`.pane[data-account="${id}"]`)) {
      gridEl.appendChild(createPane(id));
    }
  }

  applyLayout();
}

function rebuildGrid(accountIdsOrCount) {
  stopAllAutoClicks();
  void window.launcher.closeAllPopouts();
  gridEl.innerHTML = '';
  syncGrid(accountIdsOrCount);
}

async function enterAll() {
  const url = normalizeUrl(urlInput.value);
  if (!url) {
    urlInput.focus();
    return;
  }

  urlInput.value = url;

  const ehJogo = /(^|\.)valoridle\.com\.br/i.test(url);
  const accountUrls = { ...(config.accountUrls || {}) };
  const panes = [...gridEl.querySelectorAll('.pane')];
  await Promise.all(panes.map(async (pane) => {
    const id = Number(pane.dataset.account);
    if (id > 0) accountUrls[String(id)] = url;
    if (pane._urlInput) pane._urlInput.value = url;

    // Conta já está na janela separada: só atualiza a URL para quando voltar
    if (pane.classList.contains('is-popped-out')) {
      pane._parkedUrl = url;
      return;
    }

    if (!pane._webview) return;

    // Jogo + login salvo: limpa a sessão (a do beta morreu) e loga de novo com os dados da conta.
    const creds = ehJogo && id > 0 ? window.__viAudit?.loginDaAba?.(id) : null;
    if (creds) {
      try { await window.launcher.clearAccount(id); } catch (_) {}
      pane._pendingLogin = creds;
    }

    pane._hardFeito = false;
    pane._webview.src = url;
    pane._showWebview?.();
  }));

  window.launcher.setConfig({ lastUrl: url, accountUrls }).then((next) => {
    config = next;
  });
}

let filaDeAbas = Promise.resolve();

/** Abre uma aba nova (a menor numeração livre) e devolve o id dela. */
async function criarAba() {
  // uma de cada vez: o painel pode pedir várias abas em paralelo e, sem isso,
  // duas chamadas leem a mesma lista e escolhem o mesmo id
  const vez = filaDeAbas.then(() => abrirAbaNova());
  filaDeAbas = vez.catch(() => {});
  return vez;
}

async function abrirAbaNova() {
  const open = getOpenAccounts();
  const used = new Set(open);
  let nextId = 1;
  while (used.has(nextId)) nextId += 1;

  const openAccounts = [...open, nextId];
  config = await window.launcher.setConfig({
    openAccounts,
    accountCount: openAccounts.length,
    focusAccountId: nextId,
  });

  syncGrid(openAccounts);
  return nextId;
}

async function addTab() {
  const nextId = await criarAba();
  const pane = gridEl.querySelector(`.pane[data-account="${nextId}"]`);
  if (pane?._urlInput) {
    pane._urlInput.focus();
  }
}

/**
 * Fecha a aba de uma conta: derruba a webview, tira o painel da grade e salva a
 * lista nova. Se era a última, a grade fica com uma aba vazia (senão não haveria
 * onde colar URL nenhuma).
 */
async function fecharAba(accountId) {
  const pane = gridEl.querySelector(`.pane[data-account="${Number(accountId)}"]`);
  if (!pane) return false;

  const remaining = getOpenAccounts().filter((id) => id !== Number(accountId));
  const nextIds = remaining.length > 0 ? remaining : [1];

  void window.launcher.closePopout(Number(accountId));

  pane._destroy?.();
  const webview = pane._webview;
  try {
    webview?.removeAttribute('src');
  } catch (_) {}
  pane.remove();

  config = await window.launcher.setConfig({
    openAccounts: nextIds,
    accountCount: nextIds.length,
  });

  if (remaining.length === 0) syncGrid(nextIds);
  else applyLayout();

  return true;
}

/** Ponte para o painel de auditoria: abrir/fechar aba sem duplicar a lógica daqui. */
window.__viGrade = {
  criarAba,
  fecharAba,
  contasAbertas: () => getOpenAccounts(),
  panePorId: (accountId) => gridEl.querySelector(`.pane[data-account="${Number(accountId)}"]`),
  webviewDaConta: (accountId) => {
    const pane = gridEl.querySelector(`.pane[data-account="${Number(accountId)}"]`);
    return pane && pane._webview ? pane._webview : null;
  },
};

function refreshAll() {
  getWebviews().forEach((wv) => {
    if (wv.src) wv.reload();
  });
}

async function clearAllSessions() {
  const ok = confirm(
    'Limpar TODAS as contas e começar com sessões novas?\nCada conta abrirá numa sessão limpa e você fará login de novo.'
  );
  if (!ok) return;

  stopAllAutoClicks();
  await window.launcher.closeAllPopouts();

  getWebviews().forEach((wv) => {
    wv.removeAttribute('src');
  });
  gridEl.querySelectorAll('.pane').forEach((pane) => {
    pane.classList.remove('is-popped-out');
    pane._parkedUrl = null;
    pane._hideWebview?.();
  });

  await window.launcher.clearAll(config.accountCount);
  // nova geração de sessão: as próximas abas usam partições novas e limpas (sem o throttle do App Check)
  config = await window.launcher.setConfig({ sessionGen: (Number(config.sessionGen) || 1) + 1 });
  rebuildGrid(getOpenAccounts());
}

function openSettings() {
  accountCountSelect.value = String(getOpenAccounts().length || config.accountCount);
  clearOnStartCheck.checked = !!config.clearSessionOnStart;
  if (justPokedexCheck) justPokedexCheck.checked = config.justPokedexEnabled !== false;
  if (piwQolCheck) piwQolCheck.checked = config.piwQolEnabled !== false;
  if (viAuditCheck) viAuditCheck.checked = config.viAuditEnabled !== false;
  settingsDialog.showModal();
}

async function applySettings(save) {
  if (!save) return;

  const nextCount = Number(accountCountSelect.value) || 4;
  const clearOnStart = clearOnStartCheck.checked;
  const justPokedexEnabled = justPokedexCheck ? !!justPokedexCheck.checked : true;
  const piwQolEnabled = piwQolCheck ? !!piwQolCheck.checked : true;
  const viAuditEnabled = viAuditCheck ? !!viAuditCheck.checked : true;
  const openAccounts = accountsFromCount(nextCount);
  const toolsChanged =
    justPokedexEnabled !== (config.justPokedexEnabled !== false) ||
    piwQolEnabled !== (config.piwQolEnabled !== false) ||
    viAuditEnabled !== (config.viAuditEnabled !== false);

  config = await window.launcher.setConfig({
    accountCount: nextCount,
    openAccounts,
    clearSessionOnStart: clearOnStart,
    justPokedexEnabled,
    piwQolEnabled,
    viAuditEnabled,
    lastUrl: normalizeUrl(urlInput.value) || config.lastUrl,
  });

  sampleToolsBundleCache = null;
  try {
    await window.launcher.invalidateScriptCache();
  } catch (_) {}

  syncGrid(openAccounts);

  // Recarrega para aplicar/remover SampleTools de forma limpa (WebSocket early + DOM)
  if (toolsChanged) {
    getWebviews().forEach((wv) => {
      if (wv?.src && typeof wv.reload === 'function') wv.reload();
    });
  }
}

function bindZoomHandlers(getPaneByWebContentsId, getTargetPane) {
  window.launcher.onZoomChanged(async ({ webContentsId, factor }) => {
    const pane = getPaneByWebContentsId(webContentsId);
    if (!pane?._setZoomFromHost) return;
    lastFocusedAccountId = Number(pane.dataset.account) || lastFocusedAccountId;
    await pane._setZoomFromHost(factor);
  });

  window.launcher.onZoomShortcut(async ({ action }) => {
    const pane = getTargetPane();
    if (!pane?._getZoom || !pane?._setZoomFromHost) return;
    const current = pane._getZoom();
    let next = current;
    if (action === 'in') next = current + ZOOM_STEP;
    else if (action === 'out') next = current - ZOOM_STEP;
    else next = 1;
    await pane._setZoomFromHost(next);
  });
}

async function initPopout() {
  const accountId = POPOUT_ACCOUNT_ID;
  if (!accountId || !gridEl) return;

  document.title = getAccountName(accountId);
  gridEl.dataset.layout = 'equal';
  gridEl.dataset.cols = '1';

  await ensureGuestPreloadUrl();

  const launch = (await window.launcher.takePopoutLaunchState(accountId)) || {};

  const pane = createPane(accountId, { isPopout: true });
  pane.classList.add('is-focus');
  gridEl.appendChild(pane);

  const url = launch.url || getAccountUrl(accountId) || config.lastUrl || '';
  if (url) {
    pane._urlInput.value = url;
    await pane._enter(url);
  }

  if (Number.isFinite(Number(launch.zoomFactor))) {
    await pane._setZoomFromHost(Number(launch.zoomFactor));
  }

  if (launch.autoClickRunning) {
    const resume = () => {
      if (pane._webview?.src) pane._startAutoClick?.();
      else setTimeout(resume, 300);
    };
    setTimeout(resume, 600);
  }

  const flushAndClose = async () => {
    const state = getPaneLiveState(pane);
    if (state.url) await saveAccountUrl(accountId, normalizeUrl(state.url) || state.url);
    if (Number.isFinite(Number(state.zoomFactor))) {
      await saveZoomFactor(accountId, Number(state.zoomFactor));
    }
    await window.launcher.reportPopoutState(accountId, state);
    await window.launcher.confirmPopoutClose(accountId);
  };

  window.launcher.onPopoutPrepareClose(() => {
    void flushAndClose();
  });

  bindZoomHandlers(
    (webContentsId) => {
      try {
        return pane._webview?.getWebContentsId?.() === webContentsId ? pane : null;
      } catch (_) {
        return null;
      }
    },
    () => pane
  );
}

async function init() {
  config = await window.launcher.getConfig();
  if (!config.autoClick) config.autoClick = {};
  if (!config.zoomFactors) config.zoomFactors = {};
  if (!config.accountNames) config.accountNames = {};
  if (!config.accountUrls) config.accountUrls = {};
  if (!Array.isArray(config.openAccounts)) config.openAccounts = [];
  config.layoutMode = normalizeLayoutMode(config.layoutMode);
  if (!config.layoutSplits || typeof config.layoutSplits !== 'object') {
    config.layoutSplits = { cols: [], rows: [], focusMain: 0.72 };
  }

  if (IS_POPOUT) {
    await initPopout();
    return;
  }

  urlInput.value = config.lastUrl || '';

  await ensureGuestPreloadUrl();
  void getSampleToolsBundle();

  if (config.clearSessionOnStart) {
    await window.launcher.clearAll(config.accountCount);
  }

  rebuildGrid(getOpenAccounts());

  btnEnterAll.addEventListener('click', enterAll);
  btnAddTab.addEventListener('click', addTab);
  btnSampleTools?.addEventListener('click', () => {
    void reopenSampleTools();
  });
  btnRefreshAll.addEventListener('click', refreshAll);
  btnClearAll.addEventListener('click', clearAllSessions);
  btnSettings.addEventListener('click', openSettings);

  btnLayout.addEventListener('click', (e) => {
    e.stopPropagation();
    setLayoutMenuOpen(!layoutMenu.classList.contains('open'));
  });

  layoutMenu.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-layout]');
    if (!btn) return;
    setLayoutMode(btn.getAttribute('data-layout'));
  });

  document.addEventListener('click', (e) => {
    if (!layoutMenu.classList.contains('open')) return;
    if (e.target.closest('#layoutMenu, #btnLayout')) return;
    setLayoutMenuOpen(false);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && layoutMenu.classList.contains('open')) {
      setLayoutMenuOpen(false);
    }
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => rebuildSplitters(), 80);
  });

  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') enterAll();
  });

  settingsForm.addEventListener('submit', (e) => {
    const submitter = e.submitter;
    const value = submitter?.value;
    applySettings(value === 'save');
  });

  window.launcher.onPopoutClosed((payload) => {
    const accountId = payload?.accountId;
    if (!accountId) return;
    void unparkPaneFromPopout(accountId, payload);
  });

  const findPaneByWebContentsId = (webContentsId) => {
    return [...gridEl.querySelectorAll('.pane')].find((pane) => {
      try {
        return pane._webview?.getWebContentsId?.() === webContentsId;
      } catch (_) {
        return false;
      }
    });
  };

  const getTargetPane = () => {
    if (lastFocusedAccountId != null) {
      const pane = gridEl.querySelector(`.pane[data-account="${lastFocusedAccountId}"]`);
      if (pane) return pane;
    }
    return gridEl.querySelector('.pane');
  };

  bindZoomHandlers(findPaneByWebContentsId, getTargetPane);
}

init();
