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

/** @type {{ accountCount: number, lastUrl: string, clearSessionOnStart: boolean, accountNames: Record<string, string> }} */
let config = {
  accountCount: 4,
  lastUrl: '',
  clearSessionOnStart: false,
  accountNames: {},
};

const LAYOUT_CYCLE = [1, 2, 3, 4, 6, 9];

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

function icon(paths) {
  return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">${paths}</svg>`;
}

const ICONS = {
  back: icon('<polyline points="15 18 9 12 15 6"/>'),
  refresh: icon('<path d="M21 12a9 9 0 1 1-2.6-6.3"/><polyline points="21 3 21 9 15 9"/>'),
  popout: icon('<path d="M14 3h7v7"/><path d="M10 14L21 3"/><path d="M21 14v7H3V3h7"/>'),
  fullscreen: icon('<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>'),
  close: icon('<path d="M18 6L6 18M6 6l12 12"/>'),
};

function getWebviews() {
  return [...gridEl.querySelectorAll('webview')];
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
    title.addEventListener('dblclick', (e) => {
      e.preventDefault();
      startRename(title, accountId);
    });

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
  const btnPop = mkBtn('Abrir em janela', ICONS.popout);
  const btnFs = mkBtn('Tela cheia da conta', ICONS.fullscreen);
  const btnClose = mkBtn('Limpar página', ICONS.close, 'danger');

  actions.append(btnBack, btnRefresh, btnPop, btnFs, btnClose);
  bar.append(title, actions);

  const empty = document.createElement('div');
  empty.className = 'pane-empty';
  empty.textContent = 'Aguardando URL…';

  const webview = document.createElement('webview');
  webview.setAttribute('partition', `persist:account-${accountId}`);
  webview.setAttribute('allowpopups', '');
  webview.style.display = 'none';
  // Sem plugins/autofill extras — sessão só do jogo
  webview.setAttribute(
    'webpreferences',
    'contextIsolation=yes, javascript=yes, images=yes, webgl=yes, plugins=no'
  );

  const showWebview = () => {
    empty.style.display = 'none';
    webview.style.display = 'flex';
  };

  const hideWebview = () => {
    webview.style.display = 'none';
    empty.style.display = 'flex';
    empty.textContent = 'Aguardando URL…';
  };

  btnBack.addEventListener('click', () => {
    if (typeof webview.goBack === 'function' && webview.canGoBack()) webview.goBack();
  });

  btnRefresh.addEventListener('click', () => {
    if (webview.src) webview.reload();
  });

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

  btnClose.addEventListener('click', () => {
    webview.removeAttribute('src');
    hideWebview();
  });

  webview.addEventListener('did-start-loading', showWebview);
  webview.addEventListener('did-fail-load', (e) => {
    if (e.errorCode === -3) return; // aborted
    empty.style.display = 'flex';
    empty.textContent = `Falha ao carregar (${e.errorDescription || e.errorCode})`;
    webview.style.display = 'none';
  });

  pane.append(bar, empty, webview);
  pane._webview = webview;
  pane._showWebview = showWebview;
  pane._hideWebview = hideWebview;
  return pane;
}

function rebuildGrid(count) {
  gridEl.innerHTML = '';
  gridEl.dataset.cols = String(gridColsFor(count));
  for (let i = 1; i <= count; i++) {
    gridEl.appendChild(createPane(i));
  }
}

function enterAll() {
  const url = normalizeUrl(urlInput.value);
  if (!url) {
    urlInput.focus();
    return;
  }

  urlInput.value = url;
  window.launcher.setConfig({ lastUrl: url });

  getWebviews().forEach((wv) => {
    wv.src = url;
  });

  gridEl.querySelectorAll('.pane').forEach((pane) => {
    pane._showWebview?.();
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

  getWebviews().forEach((wv) => {
    wv.removeAttribute('src');
  });
  gridEl.querySelectorAll('.pane').forEach((pane) => pane._hideWebview?.());

  await window.launcher.clearAll(config.accountCount);
}

function openSettings() {
  accountCountSelect.value = String(config.accountCount);
  clearOnStartCheck.checked = !!config.clearSessionOnStart;
  settingsDialog.showModal();
}

async function applySettings(save) {
  if (!save) return;

  const nextCount = Number(accountCountSelect.value) || 4;
  const clearOnStart = clearOnStartCheck.checked;

  config = await window.launcher.setConfig({
    accountCount: nextCount,
    clearSessionOnStart: clearOnStart,
    lastUrl: normalizeUrl(urlInput.value) || config.lastUrl,
  });

  rebuildGrid(config.accountCount);
}

async function init() {
  config = await window.launcher.getConfig();
  urlInput.value = config.lastUrl || '';

  if (config.clearSessionOnStart) {
    await window.launcher.clearAll(config.accountCount);
  }

  rebuildGrid(config.accountCount);

  btnEnterAll.addEventListener('click', enterAll);
  btnRefreshAll.addEventListener('click', refreshAll);
  btnClearAll.addEventListener('click', clearAllSessions);
  btnSettings.addEventListener('click', openSettings);

  btnLayout.addEventListener('click', async () => {
    const idx = LAYOUT_CYCLE.indexOf(config.accountCount);
    const next = LAYOUT_CYCLE[(idx + 1) % LAYOUT_CYCLE.length];
    config = await window.launcher.setConfig({ accountCount: next });
    rebuildGrid(config.accountCount);
  });

  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') enterAll();
  });

  settingsForm.addEventListener('submit', (e) => {
    const submitter = e.submitter;
    const value = submitter?.value;
    applySettings(value === 'save');
  });
}

init();
