const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (partial) => ipcRenderer.invoke('config:set', partial),
  clearAccount: (accountId) => ipcRenderer.invoke('session:clearAccount', accountId),
  clearAll: (count) => ipcRenderer.invoke('session:clearAll', count),
});
