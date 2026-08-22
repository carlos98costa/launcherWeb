/**
 * Preload das webviews do jogo — injeta SampleTools o mais cedo possível
 * (equivalente a @run-at document-start), antes dos scripts da página.
 */
const { ipcRenderer } = require('electron');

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
}

function injectLate() {
  const bundle = loadBundle();
  if (bundle.lateCode) injectMainWorld(bundle.lateCode);
  if (bundle.reopenCode) injectMainWorld(bundle.reopenCode);
}

injectEarly();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', injectLate, { once: true });
} else {
  injectLate();
}
