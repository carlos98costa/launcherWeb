/**
 * Preload das webviews do jogo — injeta SampleTools o mais cedo possível
 * (equivalente a @run-at document-start), antes dos scripts da página.
 *
 * Também é o canal de dados do painel de auditoria: as abas do Valor Idle
 * empurram para o launcher o que o auditor salvou, sem o usuário precisar
 * clicar em "Puxar das abas".
 */
const { ipcRenderer, webFrame } = require('electron');

const HOST_VALOR_IDLE = /(^|\.)valoridle\.com\.br$/i;
const CHAVE_AUDITORIA = 'vi_auditoria';
const INTERVALO_SYNC_MS = 7000;

/* `?viTeste=1` é a costura usada pelos testes: deixa o canal ligado numa página
   local, para exercitar o caminho aba -> launcher sem depender do jogo. */
const MODO_TESTE = /(^|[?&])viTeste=1(&|$)/.test(location.search || '');
const NO_VALOR_IDLE = HOST_VALOR_IDLE.test(location.hostname) || MODO_TESTE;

function injectMainWorld(code) {
  if (!code || typeof code !== 'string') return;
  try {
    const el = document.createElement('script');
    el.textContent = code;
    const root = document.documentElement || document.head;
    if (!root) return;
    root.appendChild(el);
    el.remove();
  } catch (err) {
    console.warn('[SampleTools] Falha na injeção early:', err);
  }
}

function loadBundle() {
  try {
    return ipcRenderer.sendSync('extensions:getSampleToolsBundleSync') || {};
  } catch (_) {
    return {};
  }
}

function injectEarly() {
  const bundle = loadBundle();
  if (bundle.earlyCode) injectMainWorld(bundle.earlyCode);
  // o hook que expõe window.__VI precisa entrar ANTES do script grande do jogo. Em document-start
  // o documentElement ainda pode não existir (e injectMainWorld desiste em silêncio), então o
  // hook entra pelo webFrame, que roda no mundo da página sem depender do DOM.
  if (bundle.viHookCode && NO_VALOR_IDLE) {
    try {
      webFrame.executeJavaScript(bundle.viHookCode);
    } catch (err) {
      console.warn('[SampleTools] hook via webFrame falhou, tentando pelo DOM:', err && err.message);
      injectMainWorld(bundle.viHookCode);
    }
  }
}

function injectLate() {
  const bundle = loadBundle();
  if (bundle.lateCode) injectMainWorld(bundle.lateCode);
  if (bundle.reopenCode) injectMainWorld(bundle.reopenCode);
  // O auditor só faz sentido no Valor Idle; a checagem também existe dentro dele.
  if (bundle.viAutoCode && NO_VALOR_IDLE) injectMainWorld(bundle.viAutoCode);
  if (bundle.viAuditCode && NO_VALOR_IDLE) {
    injectMainWorld(bundle.viAuditCode);
  }
}

injectEarly();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', injectLate, { once: true });
} else {
  injectLate();
}

/* ---------------- auditoria: manda o log novo para o launcher ---------------- */

function ligarSyncAuditoria() {
  if (!NO_VALOR_IDLE) return;

  let ultimoEnviado = '';

  const empurrar = () => {
    let bruto = null;
    try {
      bruto = localStorage.getItem(CHAVE_AUDITORIA);
    } catch (_) {
      return; // storage bloqueado nesta página
    }
    if (!bruto || bruto === ultimoEnviado) return;

    let registros = null;
    try {
      registros = JSON.parse(bruto);
    } catch (_) {
      return; // o auditor ainda está no meio de uma escrita
    }
    if (!Array.isArray(registros) || registros.length === 0) return;

    ultimoEnviado = bruto;
    try {
      ipcRenderer.send('vi:registros', { host: location.hostname, registros });
    } catch (err) {
      console.warn('[SampleTools] não consegui enviar a auditoria:', err && err.message);
    }
  };

  setTimeout(empurrar, 2500);
  setInterval(empurrar, INTERVALO_SYNC_MS);
  window.addEventListener('beforeunload', empurrar);
}

ligarSyncAuditoria();
