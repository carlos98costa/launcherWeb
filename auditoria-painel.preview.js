'use strict';

/**
 * Prévia visual do painel: abre o launcher oculto com contas de exemplo, mostra o
 * painel e salva um PNG. Útil para conferir o layout sem abrir a janela de verdade.
 *
 *   npx electron auditoria-painel.preview.js /tmp/painel.png
 */

const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarStore } = require('./auditoria-store.js');
const { registrarIpcAuditoria } = require('./auditoria-ipc.js');
const { FIXTURES } = require('./auditoria-fixtures.js');

const destino = process.argv[2] || path.join(os.tmpdir(), 'painel-auditoria.png');
const usuarioData = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-previa-'));
app.setPath('userData', usuarioData);

app.whenReady().then(async () => {
  criarStore(usuarioData).mesclar(FIXTURES);
  fs.writeFileSync(
    path.join(usuarioData, 'config.json'),
    JSON.stringify({ lastUrl: '', accountCount: 1, accountUrls: {}, openAccounts: [1] }),
    'utf8',
  );

  registrarIpcAuditoria({ ipcMain, dialog, BrowserWindow, app, dataDir: usuarioData });
  ipcMain.handle('config:get', () => JSON.parse(fs.readFileSync(path.join(usuarioData, 'config.json'), 'utf8')));
  ipcMain.handle('config:set', () => JSON.parse(fs.readFileSync(path.join(usuarioData, 'config.json'), 'utf8')));
  ipcMain.handle('extensions:getGuestPreloadUrl', () => '');
  ipcMain.handle('extensions:getSampleToolsBundle', () => null);
  ipcMain.handle('popout:closeAll', () => true);

  const janela = new BrowserWindow({
    show: false,
    width: 1440,
    height: 900,
    backgroundColor: '#050505',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, webviewTag: true, sandbox: false },
  });

  await janela.loadFile(path.join(__dirname, 'index.html'));
  await janela.webContents.executeJavaScript("document.getElementById('btnAudit').click()", true);
  await janela.webContents.executeJavaScript("document.querySelectorAll('#auditRows .audit-btn-expand')[0].click()", true);
  await janela.webContents.executeJavaScript('new Promise(r => setTimeout(r, 600))', true);

  const imagem = await janela.webContents.capturePage();
  fs.writeFileSync(destino, imagem.toPNG());
  console.log('PNG salvo em', destino);

  fs.rmSync(usuarioData, { recursive: true, force: true });
  app.exit(0);
});
