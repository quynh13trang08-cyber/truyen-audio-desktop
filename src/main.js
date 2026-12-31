const { app, BrowserWindow, ipcMain, dialog, net, safeStorage, shell } = require('electron');
const path = require('node:path');
const http = require('node:http');
const { utilityProcess } = require('electron');
// A single click must authorize the entire local playlist, including later clips.
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
const { createVoiceService } = require('./voice-service');
const offlineVoice = createVoiceService(
  path.join(path.basename(path.dirname(__dirname)) === 'app.asar' ? path.resolve(__dirname,'..','..') : path.dirname(__dirname), 'voice-vi'),
  (...args) => utilityProcess.fork(...args)
);
ipcMain.handle('offline:status', () => offlineVoice.status());
ipcMain.handle('offline:read', (_event,text,profile) => offlineVoice.speak(text,profile));
ipcMain.handle('offline:release', () => offlineVoice.stop());
app.on('before-quit', () => offlineVoice.stop());
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const zlib = require('node:zlib');
const { extractWebsiteChapter, sourceProfile } = require('./web-import-utils');
const { lookup } = require('node:dns/promises');
const { isIP } = require('node:net');
const { sanitizeFileBaseName, formatStoryTxt, formatAllStoriesTxt } = require('./export-utils');

const { createLibraryStore, MAX_BYTES, atomicWrite } = require('./library-store');
const { createAudioCache } = require('./audio-cache');
const { readBackupZip } = require('./backup-utils');

let mainWindow, libraryStore, audioCache;
function store() { return libraryStore ||= createLibraryStore(dataFile()); }
function cache() { return audioCache ||= createAudioCache(path.join(app.getPath('userData'), 'tts-cache')); }


function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#101722',
    title: 'Truyện Audio',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const win = mainWindow;
  win.on('closed', () => {reading.close();offlineVoice.stop();});
  let closing = false, allowClose = false;
  win.on('close', event => {
    if (allowClose || win.webContents.isDestroyed()) return;
    event.preventDefault();
    if (closing) return;
    closing = true;
    const sender = win.webContents;
    const done = async (success) => {
      clearTimeout(timer);
      ipcMain.removeListener('library:flush-result', listener);
      if (win.isDestroyed()) return;
      if (!success) {
        const result = await dialog.showMessageBox(win, {
          type: 'warning', buttons: ['Quay lại', 'Thoát không lưu'], defaultId: 0, cancelId: 0,
          message: 'Chưa lưu được dữ liệu. Bạn có muốn quay lại để tránh mất thay đổi không?'
        });
        if (result.response !== 1) { closing = false; return; }
      }
      allowClose = true;
      win.close();
    };
    const listener = (ipcEvent, success) => { if (ipcEvent.sender === sender) void done(success === true); };
    ipcMain.on('library:flush-result', listener);
    const timer = setTimeout(() => void done(false), 20000);
    sender.send('library:flush-request');
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}

function dataFile() {
  return path.join(app.getPath('userData'), 'library.json');
}

ipcMain.handle('library:load', () => store().load());
ipcMain.handle('library:save', (_event, data) => store().save(data));

const {decodeTextFile}=require('./text-file');
ipcMain.handle('library:progress',(_event,data)=>store().saveProgress(data));
ipcMain.handle('app:version',()=>require('../package.json').version);
let selectedText=null;
ipcMain.handle('file:open-text',async (_event,encoding='auto',again=false)=>{
  if(!again){
    const result=await dialog.showOpenDialog(mainWindow,{
      title:'Chọn tệp truyện',properties:['openFile'],
      filters:[{name:'Tệp văn bản',extensions:['txt','md','text']}]
    });
    if(result.canceled || !result.filePaths[0])return null;
    selectedText=result.filePaths[0];
  }
  if(!selectedText)throw Error('Hãy chọn lại tệp văn bản.');
  const filePath=selectedText;
  if((await fs.stat(filePath)).size>20*1024*1024)throw Error('Tệp vượt quá giới hạn 20 MB.');
  const bytes=await fs.readFile(filePath);
  const name=path.basename(filePath).replace(/\.(txt|md|text)$/i,'');
  try{return {name,...decodeTextFile(bytes,encoding)};}
  catch(e){return {name,content:'',error:e.message};}
});
function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

function makeZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const stamp = toDosDateTime();
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const source = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
    const compressed = zlib.deflateRawSync(source, { level: 6 });
    const crc = crc32(source);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(stamp.time, 10);
    local.writeUInt16LE(stamp.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(source.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(stamp.time, 12);
    central.writeUInt16LE(stamp.date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(source.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

ipcMain.handle('backup:export-zip', async () => {
  const data = await store().load();
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Xuất bản sao lưu Truyện Audio',
    defaultPath: `TruyenAudio-Backup-${new Date().toISOString().slice(0, 10)}.zip`,
    filters: [{ name: 'Tệp ZIP', extensions: ['zip'] }]
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  const backup = {
    format: 'truyen-audio-backup', version: 1, exportedAt: new Date().toISOString(),
    library: Array.isArray(data.library) ? data.library : [],
    settings: data.settings && typeof data.settings === 'object' ? data.settings : {}
  };
  const zip = makeZip([{ name: 'backup.json', data: JSON.stringify(backup) }]);
  await atomicWrite(result.filePath, zip);
  return { canceled: false, filePath: result.filePath, stories: backup.library.length, bytes: zip.length };
});

ipcMain.handle('backup:list',()=>store().snapshots());
ipcMain.handle('backup:folder',async()=>{
  const error=await shell.openPath(app.getPath('userData'));
  if(error)throw Error(error);
});
ipcMain.handle('backup:restore-zip',async(_event,snapshot)=>{
  let data;
  if(snapshot){
    data=await store().readSnapshot(snapshot);
  }else{
    const selected=await dialog.showOpenDialog(mainWindow,{
      title:'Chọn bản sao lưu Truyện Audio Desktop',properties:['openFile'],
      filters:[{name:'Bản sao lưu ZIP',extensions:['zip']}]
    });
    if(selected.canceled||!selected.filePaths[0])return {canceled:true};
    const file=selected.filePaths[0];
    if((await fs.stat(file)).size>MAX_BYTES+1024*1024)throw Error('ZIP quá lớn.');
    data=readBackupZip(await fs.readFile(file));
  }
  const current=await store().load().catch(()=>null);
  const canMerge=!!current?.library.length;
  const options=canMerge?['Hủy','Gộp truyện','Thay thế']:['Hủy','Khôi phục'];
  const preview=data.library.slice(0,4).map(x=>'• '+x.title.slice(0,90)).join('\n');
  const answer=await dialog.showMessageBox(mainWindow,{
    type:'warning',buttons:options,defaultId:0,cancelId:0,
    message:'Bản sao có '+data.library.length+' truyện. '+(current?'Máy đang có '+current.library.length+' truyện.':'Thư viện hiện tại không đọc được.'),
    detail:preview+'\n\n'+(canMerge?'Gộp giữ cài đặt hiện tại, bỏ qua truyện trùng tên và nội dung. Thay thế dùng cả truyện và cài đặt trong bản sao.\n\n':'')+
      'Dữ liệu hiện có được sao riêng trong thư mục recovery trước khi khôi phục.'
  });
  if(answer.response<1)return {canceled:true};
  return {canceled:false,...await store().restore(data,canMerge&&answer.response===1?'merge':'replace')};
});
async function readLibraryForExport() {
  const data = await store().load();
  return data.library.filter(story => story && typeof story.title === 'string' && typeof story.content === 'string');
}

async function availableOutputPath(directory, baseName, extension) {
  const safeBase = sanitizeFileBaseName(baseName);
  for (let index = 1; index < 10000; index++) {
    const suffix = index === 1 ? '' : ` (${index})`;
    const candidate = path.join(directory, `${safeBase}${suffix}.${extension}`);
    try { await fs.access(candidate); }
    catch (error) { if (error.code === 'ENOENT') return candidate; throw error; }
  }
  throw new Error('Không tìm được tên file trống để xuất dữ liệu.');
}

ipcMain.handle('backup:export-txt', async (_event, mode = 'individual') => {
  const library = await readLibraryForExport();
  if (!library.length) throw new Error('Thư viện chưa có truyện để xuất TXT.');

  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Chọn thư mục lưu file TXT',
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || !result.filePaths[0]) return { canceled: true };

  const directory = result.filePaths[0];
  let files = [];
  let bytes = 0;
  if (mode === 'combined') {
    const outputPath = await availableOutputPath(directory, 'TruyenAudio-Tat-Ca-Truyen', 'txt');
    const text = formatAllStoriesTxt(library);
    const buffer = Buffer.from(text, 'utf8');
    await fs.writeFile(outputPath, buffer, { flag: 'wx' });
    files = [outputPath];
    bytes = buffer.length;
  } else {
    for (const story of library) {
      const outputPath = await availableOutputPath(directory, story.title, 'txt');
      const buffer = Buffer.from(formatStoryTxt(story), 'utf8');
      await fs.writeFile(outputPath, buffer, { flag: 'wx' });
      files.push(outputPath);
      bytes += buffer.length;
    }
  }
  return { canceled: false, files: files.length, stories: library.length, bytes, directory, mode: mode === 'combined' ? 'combined' : 'individual' };
});

function ttsCredentialsFile() {
  return path.join(app.getPath('userData'), 'google-tts-credentials.enc');
}

function ttsCacheFile(text, engine, voice, rate) {
  const cacheKey = crypto.createHash('sha256').update(JSON.stringify([text, engine, voice, engine === 'google-standard' ? rate : 1])).digest('hex');
  return path.join(app.getPath('userData'), 'tts-cache', `${cacheKey}.mp3`);
}

async function readTtsCredentials() {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows chưa bật được bộ mã hóa an toàn để lưu thông tin Google.');
  try {
    const encrypted = await fs.readFile(ttsCredentialsFile());
    return JSON.parse(safeStorage.decryptString(encrypted));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error('Không đọc được thông tin Google đã lưu. Hãy kết nối lại tài khoản.');
  }
}

async function writeTtsCredentials(credentials) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Không thể mã hóa thông tin Google trên máy này.');
  const encrypted = safeStorage.encryptString(JSON.stringify(credentials));
  await fs.writeFile(ttsCredentialsFile(), encrypted, { mode: 0o600 });
}

async function connectGoogleAccount(clientId, projectId) {
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId)) throw new Error('OAuth Client ID không đúng định dạng của Google.');
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)) throw new Error('Project ID không đúng định dạng.');

  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const oauthState = crypto.randomBytes(24).toString('hex');
  const server = http.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  const redirectUri = `http://127.0.0.1:${port}/oauth2callback`;
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/cloud-platform',
    access_type: 'offline',
    prompt: 'consent',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: oauthState
  }).toString();

  try {
    await shell.openExternal(authUrl.toString());
    const code = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Hết thời gian chờ đăng nhập Google.')), 180000);
      server.on('request', (req, res) => {
        const callback = new URL(req.url, redirectUri);
        if (callback.pathname !== '/oauth2callback') { res.writeHead(404).end(); return; }
        const oauthError = callback.searchParams.get('error');
        const authCode = callback.searchParams.get('code');
        const returnedState = callback.searchParams.get('state');
        res.writeHead(oauthError || !authCode ? 400 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<h2>${oauthError || !authCode ? 'Không thể kết nối Google' : 'Đã kết nối Google'}</h2><p>Bạn có thể quay lại ứng dụng Truyện Audio.</p>`);
        clearTimeout(timer);
        if (oauthError || !authCode || returnedState !== oauthState) reject(new Error(`Google không cấp quyền hoặc xác thực không khớp: ${oauthError || 'state/code không hợp lệ'}`));
        else resolve(authCode);
      });
    });
    const tokenResponse = await net.fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirectUri }).toString()
    });
    const tokenData = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenData.access_token) throw new Error(tokenData.error_description || tokenData.error || 'Không đổi được mã đăng nhập thành access token.');
    if (!tokenData.refresh_token) throw new Error('Google không cấp refresh token. Hãy thu hồi quyền ứng dụng trong tài khoản Google rồi kết nối lại.');
    await writeTtsCredentials({
      clientId, projectId, refreshToken: tokenData.refresh_token || '',
      accessToken: tokenData.access_token, expiresAt: Date.now() + (Number(tokenData.expires_in) || 3600) * 1000
    });
    return { connected: true };
  } finally {
    server.close();
  }
}

async function getGoogleAccessToken() {
  const credentials = await readTtsCredentials();
  if (!credentials?.refreshToken || !credentials?.clientId || !credentials?.projectId) {
    throw new Error('Chưa kết nối tài khoản Google. Mở Cài đặt → Giọng Google để kết nối.');
  }
  if (credentials.accessToken && credentials.expiresAt > Date.now() + 60000) return credentials.accessToken;
  const response = await net.fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: credentials.clientId, refresh_token: credentials.refreshToken, grant_type: 'refresh_token' }).toString()
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error(data.error_description || data.error || 'Phiên Google hết hạn. Hãy kết nối lại tài khoản.');
  credentials.accessToken = data.access_token;
  credentials.expiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;
  await writeTtsCredentials(credentials);
  return credentials.accessToken;
}

async function googleSynthesize({ text, engine, voice, rate }, testOnly = false) {
  const cleanText = String(text || '').trim();
  if (!cleanText) throw new Error('Không có nội dung để chuyển thành giọng nói.');
  if (cleanText.length > 4500) throw new Error('Đoạn văn quá dài. Hãy chia nhỏ nội dung trước khi gửi.');
  if (!['google-standard', 'google-ai'].includes(engine)) throw new Error('Chế độ giọng Google không hợp lệ.');
  const defaultVoice = engine === 'google-ai' ? 'vi-VN-Chirp3-HD-Aoede' : 'vi-VN-Standard-A';
  const selectedVoice = String(voice || defaultVoice);
  const validVoice = engine === 'google-ai'
    ? /^vi-VN-Chirp3-HD-[A-Za-z]+$/.test(selectedVoice)
    : /^vi-VN-(Standard|Wavenet|Neural2)-[A-D]$/.test(selectedVoice);
  if (!validVoice) throw new Error('Giọng đọc đã chọn không hợp lệ.');
  const cacheFile = ttsCacheFile(cleanText, engine, selectedVoice, rate);
  const cached = testOnly ? null : await cache().read(cacheFile);
  if (cached) return cached.toString('base64');
  const credentials = await readTtsCredentials();
  const accessToken = await getGoogleAccessToken();
  const body = {
    input: { text: cleanText },
    voice: { languageCode: 'vi-VN', name: selectedVoice },
    audioConfig: { audioEncoding: 'MP3' }
  };
  if (engine === 'google-standard') body.audioConfig.speakingRate = Math.max(0.25, Math.min(4, Number(rate) || 1));
  const response = await net.fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${accessToken}`, 'x-goog-user-project': credentials.projectId },
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.error?.message || `Google Cloud trả về mã ${response.status}.`;
    if (response.status === 401 || response.status === 403) throw new Error(`Google từ chối quyền truy cập hoặc API chưa được bật: ${message}`);
    throw new Error(message);
  }
  if (!payload.audioContent) throw new Error('Google không trả về dữ liệu âm thanh.');
  if (!testOnly) await cache().write(cacheFile, Buffer.from(payload.audioContent, 'base64')).catch(error => console.warn('Audio cache:', error.message));
  return payload.audioContent;
}

ipcMain.handle('tts:status', async () => {
  const credentials = await readTtsCredentials();
  return { configured: Boolean(credentials?.refreshToken), projectId: credentials?.projectId || '' };
});
ipcMain.handle('tts:connect', async (_event, details) => {
  return connectGoogleAccount(String(details?.clientId || '').trim(), String(details?.projectId || '').trim());
});
ipcMain.handle('tts:clear-key', async () => {
  await fs.rm(ttsCredentialsFile(), { force: true });
  return { configured: false };
});
ipcMain.handle('tts:test-key', async (_event,options={}) => {
  const engine=options.engine==='google-ai'?'google-ai':'google-standard';
  const voice=options.voice || (engine==='google-ai'?'vi-VN-Chirp3-HD-Aoede':'vi-VN-Standard-A');
  await googleSynthesize({text:'Xin chào, đây là giọng đọc thử của Truyện Audio.',engine,voice,rate:1},true);
  return {success:true,voice};
});
ipcMain.handle('tts:synthesize', async (_event, options) => {
  if (!options || typeof options !== 'object') throw new Error('Yêu cầu chuyển giọng không hợp lệ.');
  return { audioContent: await googleSynthesize(options) };
});


function isNonPublicAddress(address) {
  const h = address.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (isIP(h) === 4) {
    const [a,b,c] = h.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0 || b === 2)) ||
      (a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)) ||
      (a === 203 && b === 0 && c === 113);
  }
  // Permit globally routed unicast only, excluding documentation/transition
  // prefixes. IPv4-mapped IPv6, local and link-local are not permitted.
  if (isIP(h) === 6) return !/^[23][0-9a-f]{3}:/.test(h) || /^2001:(?:db8|0|[0-9a-f]):/i.test(h) || /^2002:/i.test(h);
  return true;
}
async function validatePublicUrl(value) {
  let parsed;
  try { parsed = new URL(String(value)); } catch { throw new Error('Đường dẫn website không hợp lệ.'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password ||
      parsed.port && !['80','443'].includes(parsed.port)) throw new Error('Chỉ hỗ trợ URL HTTP/HTTPS công khai, không có thông tin đăng nhập hoặc cổng tùy chỉnh.');
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g,'').replace(/\.$/,'');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || !host.includes('.') && !isIP(host)) throw new Error('Không hỗ trợ địa chỉ mạng nội bộ.');
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host,{ all: true });
  if (!addresses.length || addresses.some(item => isNonPublicAddress(item.address))) throw new Error('Không hỗ trợ địa chỉ mạng nội bộ hoặc dành riêng.');
  parsed.hash = '';
  return parsed;
}
async function readLimitedText(response, limit = 8 * 1024 * 1024) {
  const size = Number(response.headers.get('content-length'));
  if (Number.isFinite(size) && size > limit) { await response.body?.cancel(); throw new Error('Trang quá lớn (giới hạn 8 MB).'); }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Website không có nội dung.');
  const chunks = [];
  let count = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > limit) { await reader.cancel(); throw new Error('Trang quá lớn (giới hạn 8 MB).'); }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  const body = Buffer.concat(chunks, count);
  const declared = /charset\s*=\s*["']?([\w-]+)/i.exec(response.headers.get('content-type') || '')?.[1] ||
    /charset\s*=\s*["']?([\w-]+)/i.exec(body.subarray(0,8192).toString('ascii'))?.[1] || 'utf-8';
  try { return new TextDecoder(declared).decode(body); }
  catch { return new TextDecoder('utf-8').decode(body); }
}
ipcMain.handle('web:import', async (_event, rawUrl, options) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    let url = await validatePublicUrl(rawUrl);
    const profile=sourceProfile(url.href);
    if(!profile.isListing&&profile.id!=='generic'){
      clearTimeout(timeout); // The reader window owns its timeout, including manual verification.
      try{
        const view=await reading.read(url.href,'chapter',bookSpec(url.href));
        return {...extractWebsiteChapter(view.html,view.url,options),sourceUrl:view.url};
      }finally{reading.close();}
    }
    let response;
    for (let redirects = 0; redirects <= 5; redirects++) {
      const profile = sourceProfile(url.toString());
      if (profile.isListing) throw new Error('Hãy mở một chương cụ thể trên ' + profile.name + ' rồi sao chép URL chương.');
      response = await net.fetch(url.toString(), {
        method: 'GET', redirect: 'manual', credentials: 'omit', signal: controller.signal,
        headers: { 'User-Agent': 'TruyenAudioDesktop/'+require('../package.json').version, 'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'vi,en;q=0.8' }
      });
      if (![301,302,303,307,308].includes(response.status)) break;
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location || redirects === 5) throw new Error('Website chuyển hướng không hợp lệ hoặc quá nhiều lần.');
      url = await validatePublicUrl(new URL(location,url).toString());
    }
    if (!response || !response.ok) {
      const code = response?.status;
      await response?.body?.cancel();
      if ([401,403,429].includes(code)) throw new Error('Website hạn chế truy cập (HTTP ' + code + '). App không vượt qua đăng nhập hoặc chống bot.');
      throw new Error('Website trả về mã ' + (code || 'không xác định') + '.');
    }
    const type = response.headers.get('content-type') || '';
    if (!type.includes('text/html') && !type.includes('application/xhtml')) { await response.body?.cancel(); throw new Error('Website không trả về HTML.'); }
    const html = await readLimitedText(response);
    const extracted = extractWebsiteChapter(html,url.toString(), options && typeof options === 'object' ? options : {});
    return { ...extracted, sourceUrl: url.toString() };
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Đã hết thời gian chờ tải website.');
    throw new Error(error.message || 'Không thể tải nội dung website.');
  } finally { clearTimeout(timeout); }
});

const {createDownloads}=require('./book-download');
const {createReadingWindow}=require('./reading-window');
const {bookSpec}=require('./book-source');
const reading=createReadingWindow({BrowserWindow,session:require('electron').session,validate:validatePublicUrl,owner:()=>mainWindow,
  notify:message=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('books:notice',message);}});
app.on('before-quit',reading.close);
let downloadService;
function downloads(){
  return downloadService ||= createDownloads(path.join(app.getPath('userData'),'book-download'),loadBookPage);
}

async function loadBookPage(link,kind,spec,entry){
  if(spec.dynamic)return reading.read(link,kind,spec,entry);
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),25000);
  try{
    let url=await validatePublicUrl(link);
    for(let i=0;i<=5;i++){
      if(url.origin!==spec.origin)throw Error('Website chuyển sang tên miền khác. Hãy dùng link đích.');
      const response=await net.fetch(url.href,{method:'GET',redirect:'manual',credentials:'omit',signal:controller.signal,
        headers:{'User-Agent':'TruyenAudioDesktop/'+require('../package.json').version,'Accept':'text/html,application/xhtml+xml','Accept-Language':'vi,en;q=0.8'}});
      if(!response.ok){
        const location=response.headers.get('location');
        await response.body?.cancel();
        if(location&&[301,302,303,307,308].includes(response.status)){
          url=await validatePublicUrl(new URL(location,url).href);continue;
        }
        throw Error('Không tải được trang (HTTP '+response.status+').');
      }
      if(!/text\/html|application\/xhtml/i.test(response.headers.get('content-type')||'')){
        await response.body?.cancel();throw Error('Website không trả về HTML.');
      }
      return {html:await readLimitedText(response),url:url.href};
    }
    throw Error('Trang chuyển hướng quá nhiều lần.');
  }catch(e){if(controller.signal.aborted)throw Error('Quá thời gian tải trang.');throw e;}
  finally{clearTimeout(timer);}
}
for(const name of ['scan','begin','step','take','resume','discard','close','show']){
  ipcMain.handle('books:'+name,async(event,...args)=>{
    if(!mainWindow||event.sender!==mainWindow.webContents)throw Error('Cửa sổ không hợp lệ.');
    if(name==='close'){reading.close();return;}
    if(name==='show')return reading.show();
    if(name==='discard')reading.close();
    try{return await downloads()[name](...args);}
    catch(e){if(name==='scan')reading.close();throw e;}
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});
app.whenReady().then(() => {
  if (!gotLock) return;
  createWindow();
  cache().trim().catch(error => console.warn('Audio cache:', error.message));
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
