const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (partial) => ipcRenderer.invoke('config:set', partial),
  getJustPokedexScript: () => ipcRenderer.invoke('extensions:getJustPokedex'),
  getSampleToolsBundle: () => ipcRenderer.invoke('extensions:getSampleToolsBundle'),
  getGuestPreloadUrl: () => ipcRenderer.invoke('extensions:getGuestPreloadUrl'),
  invalidateScriptCache: () => ipcRenderer.invoke('extensions:invalidateScriptCache'),
  // auditoria do Valor Idle (painel)
  viGet: () => ipcRenderer.invoke('vi:get'),
  viMerge: (registros) => ipcRenderer.invoke('vi:merge', registros),
  viRemove: (ids) => ipcRenderer.invoke('vi:remove', ids),
  viClear: () => ipcRenderer.invoke('vi:clear'),
  viExportFile: (payload) => ipcRenderer.invoke('vi:exportFile', payload),
  histGet: () => ipcRenderer.invoke('hist:get'),
  histIniciar: (execucao) => ipcRenderer.invoke('hist:iniciar', execucao),
  histAtualizar: (id, dados) => ipcRenderer.invoke('hist:atualizar', { id, dados }),
  histLimpar: () => ipcRenderer.invoke('hist:limpar'),
  histExportFile: (payload) => ipcRenderer.invoke('hist:exportFile', payload),
  onViAuditoriaAtualizada: (callback) => {
    const listener = (_event, dados) => callback(dados);
    ipcRenderer.on('vi:auditoria-atualizada', listener);
    return () => ipcRenderer.removeListener('vi:auditoria-atualizada', listener);
  },
  clearAccount: (accountId) => ipcRenderer.invoke('session:clearAccount', accountId),
  clearAll: (count) => ipcRenderer.invoke('session:clearAll', count),
  sendWebviewClick: (webContentsId, x, y, restore) =>
    ipcRenderer.invoke('webview:sendClick', webContentsId, x, y, restore),
  openPopout: (accountId, state) => ipcRenderer.invoke('popout:open', accountId, state),
  takePopoutLaunchState: (accountId) => ipcRenderer.invoke('popout:takeLaunchState', accountId),
  reportPopoutState: (accountId, state) => ipcRenderer.invoke('popout:reportState', accountId, state),
  confirmPopoutClose: (accountId) => ipcRenderer.invoke('popout:confirmClose', accountId),
  closePopout: (accountId) => ipcRenderer.invoke('popout:close', accountId),
  closeAllPopouts: () => ipcRenderer.invoke('popout:closeAll'),
  isPopoutOpen: (accountId) => ipcRenderer.invoke('popout:isOpen', accountId),
  onPopoutClosed: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('popout:closed', listener);
    return () => ipcRenderer.removeListener('popout:closed', listener);
  },
  onPopoutPrepareClose: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('popout:prepare-close', listener);
    return () => ipcRenderer.removeListener('popout:prepare-close', listener);
  },
  onZoomChanged: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('zoom:changed', listener);
    return () => ipcRenderer.removeListener('zoom:changed', listener);
  },
  onZoomShortcut: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('zoom:shortcut', listener);
    return () => ipcRenderer.removeListener('zoom:shortcut', listener);
  },
});
