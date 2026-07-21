const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (partial) => ipcRenderer.invoke('config:set', partial),
  clearAccount: (accountId) => ipcRenderer.invoke('session:clearAccount', accountId),
  clearAll: (count) => ipcRenderer.invoke('session:clearAll', count),
  sendWebviewClick: (webContentsId, x, y, restore) =>
    ipcRenderer.invoke('webview:sendClick', webContentsId, x, y, restore),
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
