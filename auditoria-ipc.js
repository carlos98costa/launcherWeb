'use strict';

/**
 * IPC do painel de auditoria do Valor Idle.
 *
 * Fica num módulo só para o main.js e o teste rodarem exatamente os mesmos
 * handlers — testar uma cópia paralela não provaria nada.
 */

const fs = require('fs');
const path = require('path');
const { criarStore } = require('./auditoria-store.js');

/**
 * @param {{
 *   ipcMain: import('electron').IpcMain,
 *   dialog: import('electron').Dialog,
 *   BrowserWindow: typeof import('electron').BrowserWindow,
 *   app: import('electron').App,
 *   dataDir?: string,
 * }} deps
 */
function registrarIpcAuditoria({ ipcMain, dialog, BrowserWindow, app, dataDir }) {
  const store = criarStore(dataDir || app.getPath('userData'));

  ipcMain.handle('vi:get', () => {
    const { registros, atualizadoEm, ilegivel } = store.ler();
    return { registros, atualizadoEm, ilegivel };
  });

  ipcMain.handle('vi:merge', (_evento, registros) => store.mesclar(registros));

  ipcMain.handle('vi:remove', (_evento, ids) => store.remover(ids));

  ipcMain.handle('vi:clear', () => store.limpar());

  ipcMain.handle('vi:exportFile', async (evento, payload) => {
    const conteudo = payload && typeof payload.conteudo === 'string' ? payload.conteudo : '';
    if (!conteudo) return { salvo: false, motivo: 'vazio' };
    const nome = path.basename(String((payload && payload.nome) || 'auditoria-valor-idle.json'));
    const janela = BrowserWindow.fromWebContents(evento.sender);
    const destino = await dialog.showSaveDialog(janela, {
      title: 'Salvar auditoria',
      defaultPath: path.join(app.getPath('downloads'), nome),
      filters: nome.endsWith('.csv')
        ? [{ name: 'CSV', extensions: ['csv'] }]
        : [{ name: 'JSON', extensions: ['json'] }],
    });
    if (destino.canceled || !destino.filePath) return { salvo: false, motivo: 'cancelado' };
    fs.writeFileSync(destino.filePath, conteudo, 'utf8');
    return { salvo: true, caminho: destino.filePath };
  });

  return store;
}

module.exports = { registrarIpcAuditoria };
