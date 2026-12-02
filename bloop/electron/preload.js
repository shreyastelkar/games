const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('bloopNative', {
  setIgnore: (v) => ipcRenderer.send('ignore', v),
  capture: (rect) => ipcRenderer.invoke('capture', rect),
  copy: (t) => ipcRenderer.send('copy', t),
  notify: (title, body) => ipcRenderer.send('notify', title, body),
  quit: () => ipcRenderer.send('quit'),
  summon: (v) => ipcRenderer.send('summon', v),
  onSummon: (fn) => ipcRenderer.on('summon', (_, v) => fn(v)),
  onContext: (fn) => ipcRenderer.on('context', (_, v) => fn(v)),
  onCommand: (fn) => ipcRenderer.on('command', (_, v) => fn(v)),
});
