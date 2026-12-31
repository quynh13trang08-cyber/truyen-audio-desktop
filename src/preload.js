const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('audioAPI', {
  offlineStatus: () => ipcRenderer.invoke('offline:status'),
  offlineRead: (text,profile) => ipcRenderer.invoke('offline:read',text,profile),
  releaseOffline: () => ipcRenderer.invoke('offline:release'),
  loadLibrary: () => ipcRenderer.invoke('library:load'),
  onFlushRequest: callback => { ipcRenderer.on('library:flush-request', () => callback()); },
  flushResult: success => ipcRenderer.send('library:flush-result', success === true),
  restoreBackupZip: name => ipcRenderer.invoke('backup:restore-zip',name),
  listSnapshots:()=>ipcRenderer.invoke('backup:list'),
  openDataFolder:()=>ipcRenderer.invoke('backup:folder'),
  appVersion:()=>ipcRenderer.invoke('app:version'),
  saveProgress:data=>ipcRenderer.invoke('library:progress',data),
  saveLibrary: data => ipcRenderer.invoke('library:save', data),
  openTextFile: (encoding,again) => ipcRenderer.invoke('file:open-text',encoding,again),
  books: Object.fromEntries(['scan','begin','step','take','resume','discard','close','show'].map(name=>[name,(...args)=>ipcRenderer.invoke('books:'+name,...args)])),
  onBookNotice: callback=>ipcRenderer.on('books:notice',(_event,message)=>callback(message)),
  importWebsite: (url, options) => ipcRenderer.invoke('web:import', url, options),
  getTtsStatus: () => ipcRenderer.invoke('tts:status'),
  connectGoogle: details => ipcRenderer.invoke('tts:connect', details),
  clearTtsKey: () => ipcRenderer.invoke('tts:clear-key'),
  testTtsKey: options => ipcRenderer.invoke('tts:test-key',options),
  synthesizeSpeech: options => ipcRenderer.invoke('tts:synthesize', options),
  exportBackupZip: () => ipcRenderer.invoke('backup:export-zip'),
  exportTextFiles: mode => ipcRenderer.invoke('backup:export-txt', mode)
});
