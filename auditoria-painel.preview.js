'use strict';

/**
 * Prévia visual do painel: abre o launcher oculto com contas de exemplo, mostra o
 * painel e salva um PNG. Útil para conferir o layout sem abrir a janela de verdade.
 *
 *   npx electron auditoria-painel.preview.js /tmp/painel.png
 */

const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { criarStore } = require('./auditoria-store.js');
const { registrarIpcAuditoria } = require('./auditoria-ipc.js');
const { FIXTURES } = require('./auditoria-fixtures.js');
const { criarExtensoes } = require('./extensoes.js');

const destino = process.argv[2] || path.join(os.tmpdir(), 'painel-auditoria.png');
const usuarioData = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-previa-'));
const arquivoConfig = path.join(usuarioData, 'config.json');
app.setPath('userData', usuarioData);

const lerConfig = () => JSON.parse(fs.readFileSync(arquivoConfig, 'utf8'));

app.whenReady().then(async () => {
  // uma "aba" local com o auditor injetado, só para o status da maratona sair realista
  const servidor = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    // a página finge ser o jogo (__VI) e autoriza o auditor a rodar fora do host real
    res.end(
      '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>aba de exemplo</title>' +
        '<script>window.__viForcarHost = true; window.__VI = { ACCT: () => ({ user: null }) };<\/script>' +
        '</head><body></body></html>',
    );
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const urlDaAba = `http://127.0.0.1:${servidor.address().port}/?viTeste=1`;

  criarStore(usuarioData).mesclar(FIXTURES);
  fs.writeFileSync(
    arquivoConfig,
    JSON.stringify({ lastUrl: urlDaAba, accountCount: 1, accountUrls: { 1: urlDaAba }, openAccounts: [1], viAuditEnabled: true }),
    'utf8',
  );

  const extensoes = criarExtensoes({ lerConfig });
  registrarIpcAuditoria({ ipcMain, dialog, BrowserWindow, app, dataDir: usuarioData });
  ipcMain.handle('config:get', lerConfig);
  ipcMain.handle('config:set', (_evento, parcial) => {
    const proximo = { ...lerConfig(), ...(parcial || {}) };
    fs.writeFileSync(arquivoConfig, JSON.stringify(proximo), 'utf8');
    return proximo;
  });
  ipcMain.handle('extensions:getGuestPreloadUrl', () => extensoes.guestPreloadUrl());
  ipcMain.handle('extensions:getSampleToolsBundle', () => extensoes.bundle());
  ipcMain.on('extensions:getSampleToolsBundleSync', (evento) => {
    evento.returnValue = extensoes.bundle();
  });
  ipcMain.handle('extensions:invalidateScriptCache', () => extensoes.invalidar());
  ipcMain.handle('popout:closeAll', () => true);
  ipcMain.handle('session:clearAccount', () => true);
  ipcMain.handle('session:clearAll', () => true);

  const janela = new BrowserWindow({
    // janela oculta não compõe quadros novos (a foto saía sem os cartões/tabela);
    // com opacidade 0 ela é pintada de verdade e continua invisível para o usuário
    show: true,
    opacity: 0,
    width: 1440,
    height: 1500, // alto o bastante para a ficha expandida caber na foto
    backgroundColor: '#050505',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, webviewTag: true, sandbox: false },
  });

  const errosDoRenderer = [];
  janela.webContents.on('console-message', (_evento, nivel, mensagem) => {
    if (nivel === 3 || /erro|error|Uncaught/i.test(String(mensagem))) errosDoRenderer.push(String(mensagem));
  });

  await janela.loadFile(path.join(__dirname, 'index.html'));
  // as abas só navegam quando o usuário manda: aqui é o "Entrar em todas" da prévia
  await janela.webContents.executeJavaScript(
    `(() => { document.getElementById('urlInput').value = ${JSON.stringify(urlDaAba)}; document.getElementById('btnEnterAll').click(); return true; })()`,
    true,
  );
  await janela.webContents.executeJavaScript('new Promise(r => setTimeout(r, 2500))', true); // aba carrega e o auditor entra
  await janela.webContents.executeJavaScript("document.getElementById('btnAudit').click()", true);
  await janela.webContents.executeJavaScript(
    "(() => { const b = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /ThiagoSantos503/.test(r.textContent)); if (b) b.querySelector('.audit-btn-expand').click(); return true; })()",
    true,
  );
  await janela.webContents.executeJavaScript('new Promise(r => setTimeout(r, 900))', true); // deixa o status da maratona responder

  // espera a tabela realmente aparecer antes de fotografar (o carregamento é assíncrono)
  for (let tentativa = 0; tentativa < 20; tentativa++) {
    const prontas = await janela.webContents.executeJavaScript(
      "document.querySelectorAll('#auditRows tr.audit-row').length",
      true,
    );
    if (prontas > 0) break;
    await new Promise((r) => setTimeout(r, 250));
  }

  const diagnostico = await janela.webContents.executeJavaScript(
    `JSON.stringify((() => {
      const caixa = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); const c = getComputedStyle(el); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), c.display, c.visibility, el.hidden]; };
      return {
        linhas: document.querySelectorAll('#auditRows tr.audit-row').length,
        view: document.body.dataset.view,
        auditView: caixa('#auditView'),
        stats: caixa('#auditStats'),
        tabela: caixa('#auditTable'),
        primeiraLinha: caixa('#auditRows tr.audit-row'),
        chipAtributo: caixa('.audit-stat'),
        statsHeroi: caixa('.audit-stats'),
      };
    })())`,
    true,
  );
  console.log('diagnóstico da prévia:', diagnostico);
  if (errosDoRenderer.length) console.log('console do renderer:', errosDoRenderer.slice(0, 5).join(' || '));

  // a janela é oculta: sem alguns quadros pintados o capturePage sai em branco
  await janela.webContents.executeJavaScript(
    'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 600))))',
    true,
  );

  // capturePage() numa janela oculta às vezes devolve um quadro em branco;
  // o Page.captureScreenshot do CDP força um quadro novo e sai sempre certo
  let png = null;
  try {
    janela.webContents.debugger.attach('1.3');
    await janela.webContents.debugger.sendCommand('Page.enable');
    const { data } = await janela.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'png' });
    png = Buffer.from(data, 'base64');
    janela.webContents.debugger.detach();
  } catch (err) {
    console.warn('CDP falhou, usando capturePage:', err && err.message);
    png = (await janela.webContents.capturePage()).toPNG();
  }
  fs.writeFileSync(destino, png);
  console.log('PNG salvo em', destino, '(' + Math.round(png.length / 1024) + ' KB)');

  servidor.close();
  fs.rmSync(usuarioData, { recursive: true, force: true });
  app.exit(0);
});
