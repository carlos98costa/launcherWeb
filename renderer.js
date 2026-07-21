const gridEl = document.getElementById('grid');
const urlInput = document.getElementById('urlInput');
const btnEnterAll = document.getElementById('btnEnterAll');
const btnRefreshAll = document.getElementById('btnRefreshAll');
const btnClearAll = document.getElementById('btnClearAll');
const btnLayout = document.getElementById('btnLayout');
const btnSettings = document.getElementById('btnSettings');
const settingsDialog = document.getElementById('settingsDialog');
const settingsForm = document.getElementById('settingsForm');
const accountCountSelect = document.getElementById('accountCount');
const clearOnStartCheck = document.getElementById('clearOnStart');

/** @type {{
 *  accountCount: number,
 *  lastUrl: string,
 *  clearSessionOnStart: boolean,
 *  accountNames: Record<string, string>,
 *  autoClick: Record<string, { x: number, y: number, intervalMs: number }>,
 *  zoomFactors: Record<string, number>,
 *  accountUrls: Record<string, string>,
 *  openAccounts: number[]
 * }} */
let config = {
  accountCount: 4,
  lastUrl: '',
  clearSessionOnStart: false,
  accountNames: {},
  autoClick: {},
  zoomFactors: {},
  accountUrls: {},
  openAccounts: [],
};

const LAYOUT_CYCLE = [1, 2, 3, 4, 6, 9];
const MIN_INTERVAL_MS = 100;
const DEFAULT_INTERVAL_MS = 1000;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.1;

/** @type {number | null} */
let lastFocusedAccountId = null;

function normalizeUrl(raw) {
  const value = (raw || '').trim();
  if (!value) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return value;
  return `https://${value}`;
}

function gridColsFor(count) {
  if (count <= 1) return 1;
  if (count === 2) return 2;
  if (count === 3) return 3;
  if (count <= 4) return 2;
  if (count <= 6) return 3;
  return 3;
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

function sendClick(webview, xRatio, yRatio) {
  if (!webview || typeof webview.sendInputEvent !== 'function') return false;
  if (!webview.src) return false;

  const width = webview.clientWidth || 0;
  const height = webview.clientHeight || 0;
  if (width < 2 || height < 2) return false;

  const x = Math.max(0, Math.min(width - 1, Math.round(xRatio * width)));
  const y = Math.max(0, Math.min(height - 1, Math.round(yRatio * height)));

  try {
    webview.focus();
    webview.sendInputEvent({ type: 'mouseMove', x, y, modifiers: [] });
    webview.sendInputEvent({
      type: 'mouseDown',
      x,
      y,
      button: 'left',
      clickCount: 1,
      modifiers: [],
    });
    webview.sendInputEvent({
      type: 'mouseUp',
      x,
      y,
      button: 'left',
      clickCount: 1,
      modifiers: [],
    });
    return true;
  } catch (_) {
    return false;
  }
}

function createPane(accountId) {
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
  const btnClose = mkBtn('Fechar página', ICONS.close, 'danger');

  actions.append(btnBack, btnRefresh, btnZoomOut, btnZoomLabel, btnZoomIn, btnPop, btnFs, btnClose);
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
  webview.setAttribute('partition', `persist:account-${accountId}`);
  webview.setAttribute('allowpopups', '');
  webview.style.display = 'none';
  webview.setAttribute(
    'webpreferences',
    'contextIsolation=yes, javascript=yes, images=yes, webgl=yes, plugins=no'
  );

  const marker = document.createElement('div');
  marker.className = 'click-marker';
  marker.title = 'Ponto do auto-click';

  const overlay = document.createElement('div');
  overlay.className = 'click-overlay';
  overlay.hidden = true;

  body.append(empty, webview, marker, overlay);

  let autoTimer = null;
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

  webview.addEventListener('focus', () => {
    lastFocusedAccountId = accountId;
  });

  webview.addEventListener('dom-ready', () => {
    applyZoomToWebview(getZoomFactor(accountId));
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

  const doClick = () => {
    clickCfg = getAutoClickConfig(accountId);
    if (!clickCfg.hasPoint) return false;
    const ok = sendClick(webview, clickCfg.x, clickCfg.y);
    if (ok) flashAt(clickCfg.x, clickCfg.y);
    return ok;
  };

  const stopAutoClick = () => {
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
    doClick();
    autoTimer = setInterval(() => {
      if (!doClick()) stopAutoClick();
    }, clickCfg.intervalMs);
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
    doClick();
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

    paneUrlInput.value = url;
    await saveAccountUrl(accountId, url);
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
    const src = webview.getURL?.() || webview.src;
    if (src) window.open(src, `_blank_account_${accountId}`);
  });

  btnFs.addEventListener('click', () => {
    if (document.fullscreenElement === pane) {
      document.exitFullscreen();
    } else {
      pane.requestFullscreen?.();
    }
  });

  btnClose.addEventListener('click', async () => {
    const remaining = getOpenAccounts().filter((id) => id !== accountId);
    const nextIds = remaining.length > 0 ? remaining : [1];

    pane._destroy?.();
    try {
      webview.removeAttribute('src');
    } catch (_) {}
    pane.remove();

    config = await window.launcher.setConfig({
      openAccounts: nextIds,
      accountCount: nextIds.length,
    });

    // Se fechou a última aba, reabre uma vazia; senão só ajusta o layout
    if (remaining.length === 0) {
      syncGrid(nextIds);
    } else {
      gridEl.dataset.cols = String(gridColsFor(nextIds.length));
    }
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
  gridEl.dataset.cols = String(gridColsFor(ids.length));

  const desiredSet = new Set(ids);
  const existing = [...gridEl.querySelectorAll('.pane')];

  for (const pane of existing) {
    const id = Number(pane.dataset.account);
    if (!desiredSet.has(id)) {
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
}

function rebuildGrid(accountIdsOrCount) {
  stopAllAutoClicks();
  gridEl.innerHTML = '';
  syncGrid(accountIdsOrCount);
}

function enterAll() {
  const url = normalizeUrl(urlInput.value);
  if (!url) {
    urlInput.focus();
    return;
  }

  urlInput.value = url;

  const accountUrls = { ...(config.accountUrls || {}) };
  gridEl.querySelectorAll('.pane').forEach((pane) => {
    const id = Number(pane.dataset.account);
    if (id > 0) accountUrls[String(id)] = url;
    if (pane._urlInput) pane._urlInput.value = url;
    if (pane._webview) pane._webview.src = url;
    pane._showWebview?.();
  });

  window.launcher.setConfig({ lastUrl: url, accountUrls }).then((next) => {
    config = next;
  });
}

function refreshAll() {
  getWebviews().forEach((wv) => {
    if (wv.src) wv.reload();
  });
}

async function clearAllSessions() {
  const ok = confirm(
    'Limpar cookies e cache de todas as contas?\nVocê precisará fazer login de novo em cada uma.'
  );
  if (!ok) return;

  stopAllAutoClicks();

  getWebviews().forEach((wv) => {
    wv.removeAttribute('src');
  });
  gridEl.querySelectorAll('.pane').forEach((pane) => pane._hideWebview?.());

  await window.launcher.clearAll(config.accountCount);
}

function openSettings() {
  accountCountSelect.value = String(getOpenAccounts().length || config.accountCount);
  clearOnStartCheck.checked = !!config.clearSessionOnStart;
  settingsDialog.showModal();
}

async function applySettings(save) {
  if (!save) return;

  const nextCount = Number(accountCountSelect.value) || 4;
  const clearOnStart = clearOnStartCheck.checked;
  const openAccounts = accountsFromCount(nextCount);

  config = await window.launcher.setConfig({
    accountCount: nextCount,
    openAccounts,
    clearSessionOnStart: clearOnStart,
    lastUrl: normalizeUrl(urlInput.value) || config.lastUrl,
  });

  syncGrid(openAccounts);
}

async function init() {
  config = await window.launcher.getConfig();
  if (!config.autoClick) config.autoClick = {};
  if (!config.zoomFactors) config.zoomFactors = {};
  if (!config.accountUrls) config.accountUrls = {};
  if (!Array.isArray(config.openAccounts)) config.openAccounts = [];
  urlInput.value = config.lastUrl || '';

  if (config.clearSessionOnStart) {
    await window.launcher.clearAll(config.accountCount);
  }

  rebuildGrid(getOpenAccounts());

  btnEnterAll.addEventListener('click', enterAll);
  btnRefreshAll.addEventListener('click', refreshAll);
  btnClearAll.addEventListener('click', clearAllSessions);
  btnSettings.addEventListener('click', openSettings);

  btnLayout.addEventListener('click', async () => {
    const currentCount = getOpenAccounts().length || config.accountCount;
    const idx = LAYOUT_CYCLE.indexOf(currentCount);
    const next = LAYOUT_CYCLE[(idx >= 0 ? idx + 1 : 0) % LAYOUT_CYCLE.length];
    const openAccounts = accountsFromCount(next);
    config = await window.launcher.setConfig({ accountCount: next, openAccounts });
    syncGrid(openAccounts);
  });

  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') enterAll();
  });

  settingsForm.addEventListener('submit', (e) => {
    const submitter = e.submitter;
    const value = submitter?.value;
    applySettings(value === 'save');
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

  window.launcher.onZoomChanged(async ({ webContentsId, factor }) => {
    const pane = findPaneByWebContentsId(webContentsId);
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

init();
