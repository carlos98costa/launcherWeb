'use strict';

/**
 * As extensões (userscripts) que o launcher injeta nas páginas dos jogos.
 *
 * Fica fora do main.js para o bundle ser montado — e testado — sem subir o app.
 * Quem lê a config é injetado via criarExtensoes(), para não existirem duas
 * leituras do mesmo config.json.
 */

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

/** @type {() => Record<string, any>} */
let lerConfig = () => ({});

const JUSTPOKEDEX_PATH = path.join(__dirname, 'extensaoExemplo', 'JustPokedex.js');
const PIW_QOL_PATH = path.join(__dirname, 'extensaoExemplo2', 'piw-qol.user.js');
const VI_AUDITOR_PATH = path.join(__dirname, 'extensaoExemplo3', 'valor-auditor.user.js');
const VI_HOOK_PATH = path.join(__dirname, 'extensaoExemplo3', 'valor-hook.js');
const VI_AUTO_PATH = path.join(__dirname, 'extensaoExemplo3', 'valor-auto.js');
const GUEST_PRELOAD_PATH = path.join(__dirname, 'guest-preload.js');

/** @type {{ early: string | null, late: string | null, reopen: string }} */
let scriptRawCache = { early: null, late: null, reopen: '', viAudit: null };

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
  const cfg = lerConfig();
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
  if (scriptRawCache.viAudit === null && cfg.viAuditEnabled !== false) {
    scriptRawCache.viAudit = wrapViAuditor(readScriptFile(VI_AUDITOR_PATH));
  }

  if (scriptRawCache.viHook === undefined || scriptRawCache.viHook === null) {
    scriptRawCache.viHook = readScriptFile(VI_HOOK_PATH);
  }

  if (scriptRawCache.viAuto === undefined || scriptRawCache.viAuto === null) {
    scriptRawCache.viAuto = readScriptFile(VI_AUTO_PATH);
  }

  const visibilityFix = wantAny ? buildVisibilityFix() : null;
  const earlyParts = [];
  if (visibilityFix) earlyParts.push(visibilityFix);
  if (wantPiw && scriptRawCache.early) earlyParts.push(scriptRawCache.early);
  const cupons = Array.isArray(cfg.cupons) ? cfg.cupons : [
    'BETA2ON', 'VALOR2MIL', 'ISATEAMO', 'BETALINDO', 'VALOR',
    'BETACHINA', 'BETASABADO', 'BETALEGAL', 'BETA3K', 'BEMVINDOVLAD',
  ];
  const configCupons = `window.__viCupons=${JSON.stringify(cupons)};\n`;

  return {
    earlyCode: earlyParts.length ? earlyParts.join('\n') : null,
    lateCode: wantDex ? scriptRawCache.late : null,
    reopenCode: scriptRawCache.reopen,
    viAuditCode: cfg.viAuditEnabled !== false && scriptRawCache.viAudit ? configCupons + scriptRawCache.viAudit : null,
    viHookCode: cfg.viAuditEnabled !== false ? scriptRawCache.viHook : null,
    viAutoCode:
      cfg.viAuditEnabled !== false && scriptRawCache.viAuto
        ? configCupons + scriptRawCache.viAuto
        : null,
    piwQolEnabled: wantPiw,
    justPokedexEnabled: wantDex,
    viAuditEnabled: cfg.viAuditEnabled !== false,
  };
}

function getGuestPreloadUrl() {
  return pathToFileURL(GUEST_PRELOAD_PATH).href;
}

function wrapViAuditor(raw) {
  if (!raw) return null;
  // O script só age no Valor Idle (checa o próprio host) e, injetado pelo launcher,
  // nasce com o painel recolhido num botãozinho.
  return [
    '(() => {',
    '  if (window.__launcherViAudit) return;',
    '  window.__launcherViAudit = true;',
    raw,
    '})();',
  ].join('\n');
}


function criarExtensoes({ lerConfig: leitor } = {}) {
  if (typeof leitor === 'function') lerConfig = leitor;
  return {
    bundle: getSampleToolsBundle,
    guestPreloadUrl: getGuestPreloadUrl,
    invalidar() {
      scriptRawCache = { early: null, late: null, reopen: '', viAudit: null, viHook: null, viAuto: null };
      return true;
    },
    caminhos: {
      justPokedex: JUSTPOKEDEX_PATH,
      piwQol: PIW_QOL_PATH,
      viAuditor: VI_AUDITOR_PATH,
      guestPreload: GUEST_PRELOAD_PATH,
    },
  };
}

module.exports = { criarExtensoes, getSampleToolsBundle, getGuestPreloadUrl };
