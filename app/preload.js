// Exposes a small, safe API to the display. No Node access in the page itself.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('companion', {
  onState: (cb) => ipcRenderer.on('state', (_e, state) => cb(state)),
  onListenerError: (cb) => ipcRenderer.on('listener-error', (_e, text) => cb(text)),
  onSettings: (cb) => ipcRenderer.on('settings', (_e, s) => cb(s)),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setTheme: (id) => ipcRenderer.invoke('settings:theme', id),
  setOnTop: (on) => ipcRenderer.invoke('window:on-top', on),
  installScript: () => ipcRenderer.invoke('script:install'),
  setOpacity: (value) => ipcRenderer.invoke('settings:opacity', value),
  previewOpacity: (value) => ipcRenderer.send('window:preview-opacity', value),
  pointer: (inside) => ipcRenderer.send('window:pointer', inside),
});
