const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('audioAPI', {
  offlineStatus: () => ipcRenderer.invoke('offline:status'),
  offlineRead: (text,profile) => ipcRenderer.invoke('offline:read',text,profile),
  releaseOffline: () => ipcRenderer.invoke('offline:release'),
  loadLibrary: () => ipcRenderer.invoke('library:load'),
  onFlushRequest: callback => { ipcRenderer.on('library:flush-request', () => callback()); },
  flushResult: success => ipcRenderer.send('library:flush-result', success === true),
  restoreBackupZip: () => ipcRenderer.invoke('backup:restore-zip'),
  saveLibrary: data => ipcRenderer.invoke('library:save', data),
  openTextFile: () => ipcRenderer.invoke('file:open-text'),
  importWebsite: (url, options) => ipcRenderer.invoke('web:import', url, options),
  getTtsStatus: () => ipcRenderer.invoke('tts:status'),
  connectGoogle: details => ipcRenderer.invoke('tts:connect', details),
  clearTtsKey: () => ipcRenderer.invoke('tts:clear-key'),
  testTtsKey: () => ipcRenderer.invoke('tts:test-key'),
  synthesizeSpeech: options => ipcRenderer.invoke('tts:synthesize', options),
  exportBackupZip: () => ipcRenderer.invoke('backup:export-zip'),
  exportTextFiles: mode => ipcRenderer.invoke('backup:export-txt', mode)
});
