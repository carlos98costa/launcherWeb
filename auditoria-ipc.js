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
const { criarHistorico } = require('./historico-store.js');

/**
 * @param {{
 *   ipcMain: import('electron').IpcMain,
 *   dialog: import('electron').Dialog,
 *   BrowserWindow: typeof import('electron').BrowserWindow,
 *   app: import('electron').App,
 *   dataDir?: string,
 *   janelaPrincipal?: () => import('electron').BrowserWindow | null,
 * }} deps
 */
function registrarIpcAuditoria({ ipcMain, dialog, BrowserWindow, app, dataDir, janelaPrincipal }) {
  const store = criarStore(dataDir || app.getPath('userData'));
  const historico = criarHistorico(dataDir || app.getPath('userData'));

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

  /* ---------- histórico das rodadas ---------- */

  ipcMain.handle('hist:get', () => {
    const { execucoes, atualizadoEm, ilegivel } = historico.ler();
    return { execucoes, atualizadoEm, ilegivel };
  });

  ipcMain.handle('hist:iniciar', (_evento, execucao) => historico.iniciar(execucao));

  ipcMain.handle('hist:atualizar', (_evento, payload) =>
    historico.atualizar((payload && payload.id) || '', (payload && payload.dados) || {}),
  );

  ipcMain.handle('hist:limpar', () => historico.limpar());

  ipcMain.handle('hist:exportFile', async (evento, payload) => {
    const conteudo = payload && typeof payload.conteudo === 'string' ? payload.conteudo : '';
    if (!conteudo) return { salvo: false, motivo: 'vazio' };
    const nome = path.basename(String((payload && payload.nome) || 'historico-auditoria.json'));
    const janela = BrowserWindow.fromWebContents(evento.sender);
    const destino = await dialog.showSaveDialog(janela, {
      title: 'Salvar histórico das rodadas',
      defaultPath: path.join(app.getPath('downloads'), nome),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (destino.canceled || !destino.filePath) return { salvo: false, motivo: 'cancelado' };
    fs.writeFileSync(destino.filePath, conteudo, 'utf8');
    return { salvo: true, caminho: destino.filePath };
  });

  // As abas do jogo empurram o log do auditor assim que ele muda (ver guest-preload.js).
  // Quem grava é sempre este processo: o renderer só é avisado para se atualizar.
  ipcMain.on('vi:registros', (evento, payload) => {
    const registros = payload && Array.isArray(payload.registros) ? payload.registros : null;
    if (!registros || !registros.length) return;
    const resultado = store.mesclar(registros);
    const janela = typeof janelaPrincipal === 'function' ? janelaPrincipal() : null;
    if (janela && !janela.isDestroyed()) {
      janela.webContents.send('vi:auditoria-atualizada', {
        resumo: resultado.resumo,
        total: resultado.registros.length,
        atualizadoEm: resultado.atualizadoEm,
        origem: String((payload && payload.host) || ''),
      });
    }
  });

  return { store, historico };
}

module.exports = { registrarIpcAuditoria };
