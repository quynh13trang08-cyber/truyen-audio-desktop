'use strict';

const $ = (id) => document.getElementById(id);
const synth = window.speechSynthesis;
const state = {
  library: [], settings: { theme: 'dark', rate: 1, voiceURI: '', engine: 'windows', googleVoice: 'vi-VN-Standard-A', autoNextChapter: true, replacementRules: [], playQueue: [] },
  activeId: null, activeView: 'library', voices: [], chunks: [], chapters: [], selectedChapterIndex: 0,
  position: 0, chunkIndex: 0, utterance: null, isPlaying: false,
  pendingFile: null, pendingUrl: null, saveTimer: null, toastTimer: null,
  isSeeking: false, cloudAudio: new Audio(), cloudSession: 0, cloudActive: false, cloudPending: false, cloudSegment: null,
  chapterTimer: null, awaitingQueue: false, sleepTimerTimeout: null, sleepTimerEndChapter: false, playQueue: [], editorTarget: null, ruleEditIndex: null
};

const offline = createOfflinePlayer(window.audioAPI);
const isOfflineAI = () => state.settings.engine === 'piper';
const chunkSize = () => state.settings.engine === 'windows' ? 230 : 1000;
let preview=null;
function displayMemory(info) {
  const label=$('offlineMemory');
  if (!info || !label) return;
  const low=info.freeMiB<384;
  label.textContent='RAM khả dụng: '+info.freeMiB+' MiB / '+info.totalMiB+' MiB.'
    +(low?' Bộ nhớ thấp, hãy tắt bớt ứng dụng trước khi nghe.':'');
  label.classList.toggle('low',low);
}
async function refreshOffline() {
  try {
    const info=await window.audioAPI.offlineStatus();
    displayMemory(info);
    if (!info.installed) {
      $('offlineReport').textContent='Không tìm thấy gói giọng. Hãy dùng bộ cài kèm AI Việt.';
      $('tryOffline').disabled=$('chooseOffline').disabled=true;
    }
  } catch { $('offlineReport').textContent='Không kiểm tra được bộ đọc.'; }
}
function stopPreview() {
  if (!preview) return;
  const audio=preview;
  preview=null;
  audio.onended=audio.onerror=null;
  audio.pause();audio.removeAttribute('src');audio.load();
  offline.clear();
  $('tryOffline').textContent='Nghe thử 3 câu';
  if ($('offlineReport').textContent.startsWith('Đang tạo')) $('offlineReport').textContent='Đã dừng nghe thử.';
}
async function tryOffline() {
  if (preview) {stopPreview(); return;}
  stopSpeech(true);
  const audio=preview=new Audio();
  $('tryOffline').textContent='Dừng nghe thử';
  const label=$('offlineReport');
  label.textContent='Đang tạo giọng trên máy…';
  try {
    const result=await window.audioAPI.offlineRead('Xin chào, đây là giọng đọc tiếng Việt trên máy của bạn. Ngoài hiên, làn gió khẽ lay cành trúc. Một ngày mới bắt đầu.',state.settings.offlineVoice);
    if (preview!==audio) return;
    displayMemory(result);
    const elapsed=result.elapsedMs/1000;
    const speed=Number(state.settings.rate)||1;
    label.textContent='Tạo '+result.duration.toFixed(1)+' giây lời đọc trong '+elapsed.toFixed(2)
      +' giây, nạp giọng '+(result.loadMs/1000).toFixed(2)+' giây. Bộ đọc dùng khoảng '+result.rssMiB
      +' MiB RAM. '+(elapsed*speed<result.duration*0.85?'Mẫu này theo kịp tốc độ '+speed+'×.':'Nên giảm tốc độ hoặc dùng giọng Windows.');
    audio.onended=()=>{if (preview===audio) stopPreview();};
    audio.onerror=()=>{if (preview===audio){label.textContent='Không phát được giọng mẫu.';stopPreview();}};
    audio.src=offline.source(result);
    audio.playbackRate=speed;
    await audio.play();
  } catch (e) {
    if (preview!==audio) return;
    label.textContent=e.message;stopPreview();
  }
}
function offlineStatus(message) {
  $('offlineNow').hidden=!message;
  $('offlineNow').textContent=message;
}

const viewTitles = {
  library: ['THƯ VIỆN CỦA BẠN', 'Thư viện truyện'],
  chapters: ['DANH SÁCH CHƯƠNG', 'Chọn chương'],
  add: ['THÊM NỘI DUNG MỚI', 'Thêm truyện'],
  listen: ['KHÔNG GIAN NGHE CỦA BẠN', 'Đang nghe'],
  settings: ['TÙY CHỈNH ỨNG DỤNG', 'Cài đặt']
};

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

function wordCount(text) {
  return ImportUtils.countWords(text);
}

function activeStory() {
  return state.library.find(item => item.id === state.activeId) || null;
}

let bookUI=null;
let libraryReady=false,restoring=false,saveInFlight=Promise.resolve(true);
let progressTimer=null,writing=false;
function warnSave(error){
  $('saveWarningText').textContent='Chưa lưu dữ liệu. '+error.message;
  $('saveWarning').hidden=false;
}
function queuedWrite(operation){
  const task=saveInFlight.catch(()=>{}).then(operation);
  saveInFlight=task;
  return task;
}
function clearSaveTimers(){
  clearTimeout(state.saveTimer);state.saveTimer=null;
  clearTimeout(progressTimer);progressTimer=null;
}
async function flushLibrary(){
  if(!libraryReady||restoring||writing)throw Error('Đang cập nhật thư viện. Vui lòng chờ.');
  clearSaveTimers();
  await queuedWrite(()=>window.audioAPI.saveLibrary({library:state.library,settings:state.settings}));
  $('saveWarning').hidden=true;
  return true;
}
async function persistNow(){
  if(!libraryReady||restoring||writing)return false;
  try{return await flushLibrary();}catch(error){warnSave(error);return false;}
}
function scheduleSave(){
  if(!libraryReady||restoring||writing)return;
  clearTimeout(state.saveTimer);
  state.saveTimer=setTimeout(persistNow,900);
}
function scheduleProgressSave(){
  if(!libraryReady||restoring||writing||progressTimer)return;
  progressTimer=setTimeout(async()=>{
    progressTimer=null;
    if(!window.audioAPI.saveProgress)return persistNow();
    try{
      const written=await queuedWrite(()=>window.audioAPI.saveProgress({
        rows:state.library.map(s=>({id:s.id,position:s.progress||0,time:s.lastPlayedAt})),
        lastPlayedId:state.settings.lastPlayedId
      }));
      if(!written)await persistNow();
    }catch(error){warnSave(error);}
  },15000);
}
// Build changes separately. Only replace the visible state after the disk write succeeds.
async function commitChange(library,queue=state.playQueue){
  if(writing || restoring || !libraryReady)return false;
  writing=true;
  clearSaveTimers();
  $('appShell').inert=true;
  $('editorDialog').inert=true;
  const settings={...state.settings,playQueue:queue.map(q=>({...q}))};
  if(!library.some(s=>s.id===settings.lastPlayedId))delete settings.lastPlayedId;
  try{
    const ok=await queuedWrite(()=>window.audioAPI.saveLibrary({library,settings}));
    if(ok!==true)throw Error('Máy chưa xác nhận ghi tệp.');
    state.library=library;state.settings=settings;state.playQueue=queue;
    $('saveWarning').hidden=true;
    return true;
  }catch(error){
    const msg='Chưa lưu thay đổi. '+error.message+' Hãy thử lại.';
    if($('editorDialog').open)$('editorError').textContent=msg;
    else if(state.activeView==='add'){
      state.failedDraft=true;
      $('addStatus').textContent=msg;$('addStatus').classList.add('failed');
    }else toast(msg);
    return false;
  }finally{
    writing=false;
    $('appShell').inert=false;$('editorDialog').inert=false;
  }
}
window.audioAPI.onFlushRequest(async()=>{
  try{
    if(!libraryReady || restoring){window.audioAPI.flushResult(true);return;}
    if(writing)await saveInFlight;
    if(state.failedDraft || ($('editorDialog').open && $('editorError').textContent))throw Error('Chưa lưu chỉnh sửa.');
    stopSpeech(false);
    await flushLibrary();
    window.audioAPI.flushResult(true);
  }catch{window.audioAPI.flushResult(false);}
});
async function recoverLibrary(name){
  if(restoring||writing)return;
  if(state.failedDraft && !confirm('Nội dung nhập chưa lưu sẽ mất khi khôi phục. Tiếp tục?'))return;
  const notice=libraryReady?$('backupStatus'):$('rescueError');
  if(libraryReady)stopSpeech(false);
  $('appShell').inert=$('rescue').inert=true;
  let success=false;
  try{
    if(libraryReady)await flushLibrary();
    restoring=true;
    const result=await window.audioAPI.restoreBackupZip(name);
    if(!result.canceled){success=true;location.reload();}
  }catch(e){notice.textContent=e.message;}
  finally{
    if(!success){restoring=false;$('appShell').inert=$('rescue').inert=false;}
  }
}
async function initRecovery(failed){
  const notice=failed?$('rescueError'):$('backupStatus');
  const folder=()=>window.audioAPI.openDataFolder().catch(e=>{notice.textContent=e.message;});
  if(failed){
    $('appShell').hidden=true;$('rescue').hidden=false;
    notice.textContent=failed.message;
    $('rescueZip').addEventListener('click',()=>recoverLibrary());
    $('rescueFolder').addEventListener('click',folder);
    $('rescueRetry').addEventListener('click',()=>location.reload());
    $('rescueSnapshots').append($('previousSnapshot').parentElement,$('restoreSnapshot'));
  }else{
    $('restoreBackup').addEventListener('click',()=>recoverLibrary());
    $('dataFolder').addEventListener('click',folder);
    $('retrySave').addEventListener('click',()=>persistNow());
  }
  $('restoreSnapshot').disabled=true;
  const select=$('previousSnapshot');
  try{
    const files=await window.audioAPI.listSnapshots();
    select.replaceChildren();
    for(const name of files){
      const o=document.createElement('option');o.value=name;
      const iso=name.slice(7,31).replace(/T(\d\d)-(\d\d)-(\d\d)-/,'T$1:$2:$3.');
      o.textContent=new Date(iso).toLocaleString('vi-VN');
      select.append(o);
    }
    select.disabled=$('restoreSnapshot').disabled=!files.length;
    if(!files.length){
      const none=document.createElement('option');none.textContent='Chưa có bản trước khôi phục';select.append(none);
    }
    $('restoreSnapshot').addEventListener('click',()=>recoverLibrary(select.value));
  }catch(e){notice.textContent='Không liệt kê được bản trước khôi phục. '+e.message;}
}

function showView(view) {
  if (!viewTitles[view]) return;
  if (view!=='settings') stopPreview();
  if(view==='listen' && activeStory() && state.needsReadingRefresh)renderReadingContent(activeStory(),state.selectedChapterIndex);
  if (view==='settings') refreshOffline();
  if (view==='library') renderLibrary();
  state.activeView = view;
  document.querySelectorAll('.view').forEach(node => node.classList.remove('active'));
  $(`view-${view}`).classList.add('active');
  const navView = view === 'chapters' ? 'library' : view;
  document.querySelectorAll('.nav-btn').forEach(node => node.classList.toggle('active', node.dataset.view === navView));
  $('topEyebrow').textContent = viewTitles[view][0];
  $('topTitle').textContent = viewTitles[view][1];
  if (view !== 'listen') exitFocusMode();
}

function applyTheme() {
  document.body.classList.toggle('light', state.settings.theme === 'light');
  $('themeSelect').value = state.settings.theme;
  $('themeToggle').textContent = state.settings.theme === 'dark' ? '☼ Giao diện' : '☾ Giao diện';
}

const storyCards=new WeakMap();
const storyWordCounts = new WeakMap();
const storyChapterCounts = new WeakMap();
function storyWordCount(story) {
  const known = storyWordCounts.get(story);
  if (known && known.content === story.content) return known.count;
  const count = wordCount(story.content);
  storyWordCounts.set(story, { content: story.content, count });
  return count;
}
function renderLibrary() {
  const query = $('searchInput').value.trim().toLocaleLowerCase('vi');
  const filtered = state.library.filter(item => item.title.toLocaleLowerCase('vi').includes(query));
  $('statStories').textContent = state.library.length;
  $('statWords').textContent = state.library.reduce((sum, item) => sum + storyWordCount(item), 0).toLocaleString('vi-VN');
  if ($('appendTargetStory')) refreshAppendTargetOptions();
  $('statProgress').textContent = state.library.filter(item => (item.progress || 0) > 0).length;
  const grid = $('storyGrid');
  grid.replaceChildren();
  $('emptyLibrary').classList.toggle('visible', state.library.length === 0);
  if (!state.library.length) return;
  if (!filtered.length) {
    const msg = document.createElement('div');
    msg.className = 'empty-state visible';
    msg.innerHTML = '<h3>Không tìm thấy truyện</h3><p>Thử một từ khóa khác.</p>';
    grid.append(msg);
    return;
  }
  filtered.forEach(item => {
    const card = document.createElement('article');
    card.className = 'story-card';
    const icon = document.createElement('div'); icon.className = 'story-icon'; icon.textContent = '♫';
    const title = document.createElement('h3'); title.textContent = item.title;
    const meta = document.createElement('div'); meta.className = 'story-meta';
    meta.textContent = `${storyWordCount(item).toLocaleString('vi-VN')} từ · ${new Date(item.createdAt).toLocaleDateString('vi-VN')}`;
    const progress = document.createElement('div'); progress.className = 'story-progress';
    const fill = document.createElement('span');
    const percent = item.content.length ? Math.min(100, Math.round((item.progress || 0) / item.content.length * 100)) : 0;
    fill.style.width = `${percent}%`; progress.append(fill);
    const actions = document.createElement('div'); actions.className = 'story-actions';
    const listen = document.createElement('button'); listen.className = 'text-btn';
    listen.textContent = percent ? `Mở chương · ${percent}% đã nghe` : 'Mở danh sách chương';
    listen.addEventListener('click', () => openStory(item.id, true));
    const remove = document.createElement('button'); remove.className = 'delete-btn'; remove.textContent = 'Xóa';
    remove.addEventListener('click', () => deleteStory(item.id));
    storyCards.set(item,{fill,listen});
    actions.append(listen, remove);
    card.append(icon, title, meta, progress);
    if(item.webBook?.url && Array.isArray(item.webBook.items) && bookUI){
      const update=document.createElement('button');update.type='button';update.className='text-btn book-update';
      update.textContent='Cập nhật chương mới · '+item.webBook.items.length+' đã tải';
      update.addEventListener('click',event=>{event.stopPropagation();bookUI.update(item);});
      card.append(update);
    }
    card.append(actions);
    card.addEventListener('dblclick', () => openStory(item.id, true));
    grid.append(card);
  });
}

function splitIntoChunks(text, maxLength = 230, chapterBoundaries = []) {
  const chunks = [];
  let start = 0, boundaryIndex = 0;
  while (start < text.length) {
    let end = Math.min(start + maxLength, text.length);
    while (boundaryIndex < chapterBoundaries.length && chapterBoundaries[boundaryIndex] <= start) boundaryIndex++;
    const boundary = chapterBoundaries[boundaryIndex];
    const nextBoundary = boundary < end ? boundary : undefined;
    if (nextBoundary !== undefined) end = nextBoundary;
    if (end < text.length && nextBoundary === undefined) {
      const windowText = text.slice(start, end);
      const sentenceEnd = Math.max(
        windowText.lastIndexOf('. '), windowText.lastIndexOf('! '), windowText.lastIndexOf('? '),
        windowText.lastIndexOf('。'), windowText.lastIndexOf('！'), windowText.lastIndexOf('？'),
        windowText.lastIndexOf('\n')
      );
      const spaceEnd = windowText.lastIndexOf(' ');
      const cut = sentenceEnd > 80 ? sentenceEnd + 1 : (spaceEnd > 80 ? spaceEnd + 1 : -1);
      if (cut > 0) end = start + cut;
    }
    if (end <= start) end = Math.min(start + maxLength, text.length);
    const chunkText = text.slice(start, end);
    if (chunkText.trim()) chunks.push({ start, text: chunkText });
    start = end;
  }
  return chunks;
}

function chapterBoundaries() {
  return state.chapters.slice(1).map(chapter => chapter.start);
}

function clearChapterTimer() {
  if (state.chapterTimer) clearTimeout(state.chapterTimer);
  state.chapterTimer = null;
}

function isChapterBoundary(position = state.position) {
  return state.chapters.some(chapter => chapter.start > 0 && chapter.start === position);
}

function continueAfterChunk(callback) {
  if (!isChapterBoundary()) { callback(); return; }
  updateProgress();
  state.utterance = null;
  clearChapterTimer();

  if (state.sleepTimerEndChapter) {
    clearSleepTimer();
    $('sleepTimerStatus').textContent = 'Hẹn giờ đã kết thúc.';
    stopSpeech(true);
    toast('Đã dừng theo hẹn giờ hết chương.');
    return;
  }

  const hasQueuedChapter = state.playQueue.length > 0;
  if (!hasQueuedChapter && state.settings.autoNextChapter === false) {
    state.cloudActive = false; state.cloudPending = false; state.cloudSegment = null;
    if (state.settings.engine !== 'windows') { state.cloudAudio.pause(); state.cloudAudio.removeAttribute('src'); state.cloudAudio.load(); }
    setPlaying(false);
    updateProgress();
    toast('Đã hết chương. Tự động chuyển chương đang tắt.');
    return;
  }

  state.awaitingQueue = hasQueuedChapter;
  state.chapterTimer = setTimeout(() => {
    state.chapterTimer = null;
    if (!state.isPlaying) return;
    state.awaitingQueue = false;
    if (state.playQueue.length) {
      if (!startNextQueuedChapter()) callback();
    } else callback();
  }, 2000);
}

function findChapters(text){return PlayerUtils.headings(text);}

function renderReadingContent(story, chapterIndex = state.selectedChapterIndex) {
  const container = $('readingContent');
  paragraphList=[]; highlighted=null; state.needsReadingRefresh=false;
  container.replaceChildren();
  if (!story) return;
  const range = PlayerUtils.chapterRange(state.chapters, chapterIndex, story.content.length);
  state.selectedChapterIndex = range.index;
  const chapterText = story.content.slice(range.start, range.end);
  const paragraphPattern = /\S[\s\S]*?(?=\n\s*\n|$)/g;
  const matches = chapterText.matchAll(paragraphPattern);
  for (const match of matches) {
      const part = match[0].trimEnd();
      const wrapper = document.createElement('div');
      wrapper.className = 'reading-paragraph';
      const p = document.createElement('p');
      p.textContent = part;
      paragraphList.push(p);
      p.dataset.start = String(range.start + match.index);
      p.dataset.length = String(part.length);
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'paragraph-edit';
      edit.textContent = 'Sửa đoạn';
      edit.title = 'Chỉnh sửa riêng đoạn văn này';
      edit.addEventListener('click', () => openTextEditor('paragraph', {
        start: Number(p.dataset.start), length: Number(p.dataset.length), text: p.textContent
      }));
      wrapper.append(p, edit);
      container.append(wrapper);
  }
  $('readingTitle').textContent = `${story.title} — ${range.title}`;
  updateActiveParagraph();
}

function renderChapterBrowser() {
  const story = activeStory();
  const list = $('chapterBrowserList');
  list.replaceChildren();
  if (!story) {
    $('chapterStoryTitle').textContent = 'Chưa chọn truyện';
    $('chapterStoryMeta').textContent = 'Chọn một truyện trong thư viện trước.';
    $('chapterCount').textContent = '0 chương';
    return;
  }
  $('chapterStoryTitle').textContent = story.title;
  $('chapterStoryMeta').textContent = `${state.chapters.length.toLocaleString('vi-VN')} chương/phần · ${storyWordCount(story).toLocaleString('vi-VN')} từ`;
  $('chapterCount').textContent = `${state.chapters.length.toLocaleString('vi-VN')} chương`;
  $('continueSavedPosition').disabled = !(Number(story.progress) > 0);
  const query = $('chapterSearchInput').value.trim().toLocaleLowerCase('vi');
  const currentIndex = PlayerUtils.chapterIndexAt(state.chapters, state.position);
  const fragment = document.createDocumentFragment();
  state.chapters.forEach((chapter, index) => {
    const matches = !query || chapter.title.toLocaleLowerCase('vi').includes(query)
      || String(index + 1).includes(query.replace(/^chương\s*/i, ''));
    if (!matches) return;
    const end = state.chapters[index + 1]?.start ?? story.content.length;
    const unfinished=(story.progress||0)>chapter.start && story.progress<end;
    const row = document.createElement('div');
    row.className = `chapter-browser-item${index === currentIndex ? ' active' : ''}`;
    const select = document.createElement('button');
    select.type = 'button';
    select.className = 'chapter-open-btn';
    const number = document.createElement('span'); number.className = 'chapter-number'; number.textContent = String(index + 1).padStart(2, '0');
    const info = document.createElement('span'); info.className = 'chapter-item-info';
    const name = document.createElement('strong'); name.textContent = [chapter.volume,chapter.title].filter(Boolean).join(' · ');
    const meta = document.createElement('small'); meta.textContent = `${wordCount(story.content.slice(chapter.start, end)).toLocaleString('vi-VN')} từ${unfinished ? ' · Đang nghe dở' : ''}`;
    info.append(name, meta); select.append(number, info);
    select.addEventListener('click', () => openSelectedChapter(index));
    const add = document.createElement('button'); add.type = 'button'; add.className = 'queue-add-btn'; add.textContent = '＋'; add.title = 'Thêm chương vào hàng đợi';
    add.addEventListener('click', () => addChapterToQueue(story.id, index));
    row.append(select, add); fragment.append(row);
  });
  if (!fragment.childNodes.length) {
    const empty = document.createElement('div'); empty.className = 'queue-empty'; empty.textContent = 'Không tìm thấy chương phù hợp.'; fragment.append(empty);
  }
  list.append(fragment);
}

function renderPlayQueue() {
  const list = $('playQueueList');
  list.replaceChildren();
  $('queueCount').textContent = `${state.playQueue.length} chương`;
  if (!state.playQueue.length) {
    const empty = document.createElement('div'); empty.className = 'queue-empty'; empty.textContent = 'Chưa có chương trong hàng đợi.'; list.append(empty); return;
  }
  state.playQueue.forEach((item, index) => {
    const story = state.library.find(entry => entry.id === item.storyId);
    if (!story) return;
    const row = document.createElement('div'); row.className = 'queue-item';
    const label = document.createElement('div'); label.className = 'queue-item-label';
    const title = document.createElement('strong'); title.textContent = item.chapterTitle;
    const sub = document.createElement('small'); sub.textContent = [story.title,item.volume].filter(Boolean).join(' · ');
    label.append(title, sub);
    const actions = document.createElement('div'); actions.className = 'queue-item-actions';
    const up = document.createElement('button'); up.type = 'button'; up.textContent = '↑'; up.title = 'Chuyển lên'; up.disabled = index === 0;
    up.addEventListener('click', () => moveQueueItem(index, -1));
    const down = document.createElement('button'); down.type = 'button'; down.textContent = '↓'; down.title = 'Chuyển xuống'; down.disabled = index === state.playQueue.length - 1;
    down.addEventListener('click', () => moveQueueItem(index, 1));
    const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '×'; remove.title = 'Bỏ khỏi hàng đợi';
    remove.addEventListener('click', () => removeQueueItem(index));
    actions.append(up, down, remove); row.append(label, actions); list.append(row);
  });
}

function savePlayQueue() {
  state.settings.playQueue = state.playQueue.map(item => ({ ...item }));
  renderPlayQueue();
  scheduleSave();
}

function addChapterToQueue(storyId, chapterIndex) {
  const story = state.library.find(item => item.id === storyId);
  if (!story) return;
  const chapters = findChapters(story.content);
  const chapter = chapters[chapterIndex];
  if (!chapter) return;
  const item = {storyId,chapterStart:chapter.start,chapterTitle:chapter.title,chapterId:chapter.id,volume:chapter.volume||''};
  if (state.playQueue.some(existing => PlayerUtils.queueKey(existing) === PlayerUtils.queueKey(item))) {
    toast('Chương này đã có trong hàng đợi.'); return;
  }
  state.playQueue.push(item);
  savePlayQueue();
  toast(`Đã thêm “${chapter.title}” vào hàng đợi.`);
}

function removeQueueItem(index) {
  state.playQueue.splice(index, 1); savePlayQueue();
}

function moveQueueItem(index, delta) {
  const target = index + delta;
  if (target < 0 || target >= state.playQueue.length) return;
  [state.playQueue[index], state.playQueue[target]] = [state.playQueue[target], state.playQueue[index]];
  savePlayQueue();
}

function clearPlayQueue() {
  state.playQueue = [];
  savePlayQueue();
  toast('Đã xóa hàng đợi phát.');
}

function continueFromSavedPosition() {
  const story = activeStory();
  if (!story || !(Number(story.progress) > 0)) { toast('Truyện chưa có tiến độ nghe để tiếp tục.'); return; }
  stopSpeech(false);state.browsing=false;
  state.position = Math.max(0, Math.min(Number(story.progress) || 0, story.content.length));
  state.chapters = findChapters(story.content);
  state.selectedChapterIndex = PlayerUtils.chapterIndexAt(state.chapters, state.position);
  if (!state.isPlaying && !state.utterance && !state.cloudActive) state.chunks = [];
  renderChapters();
  renderReadingContent(story, state.selectedChapterIndex);
  updateProgress();
  showView('listen');
}

function openSelectedChapter(index) {
  const story = activeStory();
  if (!story || !state.chapters[index]) return;
  stopSpeech(false);
  const range = PlayerUtils.chapterRange(state.chapters, index, story.content.length);
  state.selectedChapterIndex = index;
  state.position = range.start;
  state.chunks = [];
  state.browsing=true;
  $('nowTitle').textContent = story.title;
  $('nowMeta').textContent = `${range.title} · ${wordCount(story.content.slice(range.start, range.end)).toLocaleString('vi-VN')} từ`;
  $('miniTitle').textContent = story.title;
  renderChapters();
  renderReadingContent(story, index);
  updateProgress();
  showView('listen');
}

function setSleepTimer(mode) {
  clearSleepTimer();
  $('sleepTimerSelect').value = mode;
  if (mode === 'off') { $('sleepTimerStatus').textContent = 'Chưa đặt hẹn giờ.'; return; }
  if (mode === 'chapter') {
    state.sleepTimerEndChapter = true;
    $('sleepTimerStatus').textContent = 'Sẽ dừng khi chương hiện tại kết thúc.';
    toast('Hẹn giờ dừng khi hết chương đã bật.');
    return;
  }
  const minutes = Number(mode);
  if (![15, 30, 60].includes(minutes)) { $('sleepTimerSelect').value = 'off'; return; }
  $('sleepTimerStatus').textContent = `Sẽ dừng sau ${minutes} phút.`;
  state.sleepTimerTimeout = setTimeout(() => {
    state.sleepTimerTimeout = null;
    state.sleepTimerEndChapter = false;
    $('sleepTimerSelect').value = 'off';
    $('sleepTimerStatus').textContent = 'Hẹn giờ đã kết thúc.';
    stopSpeech(true);
    toast('Đã dừng phát theo hẹn giờ.');
  }, minutes * 60 * 1000);
  toast(`Đã đặt hẹn giờ ${minutes} phút.`);
}

function clearSleepTimer() {
  if (state.sleepTimerTimeout) clearTimeout(state.sleepTimerTimeout);
  state.sleepTimerTimeout = null;
  state.sleepTimerEndChapter = false;
  if ($('sleepTimerSelect')) $('sleepTimerSelect').value = 'off';
  if ($('sleepTimerStatus')) $('sleepTimerStatus').textContent = 'Chưa đặt hẹn giờ.';
}

function endOfStory(){
  const story=activeStory();
  state.utterance=null;state.cloudActive=state.cloudPending=false;state.cloudSegment=null;
  offlineStatus('');
  if(story){state.position=story.content.length;updateProgress();}
  if(state.sleepTimerEndChapter){
    clearSleepTimer();$('sleepTimerStatus').textContent='Hẹn giờ đã kết thúc.';
    setPlaying(false);toast('Đã dừng theo hẹn giờ hết chương.');return;
  }
  function next(){return state.settings.autoNextChapter!==false && PlayerUtils.nextPart(story,state.library);}
  if(!state.playQueue.length && !next()){setPlaying(false);toast('Đã đọc hết truyện.');return;}
  clearChapterTimer();
  state.awaitingQueue=true;
  state.chapterTimer=setTimeout(()=>{
    state.chapterTimer=null;state.awaitingQueue=false;
    if(!state.isPlaying || activeStory()!==story)return;
    if(state.playQueue.length && startNextQueuedChapter())return;
    const part=next();
    if(part){openStory(part.id);openSelectedChapter(0);speakFrom(0);}
    else setPlaying(false);
  },1500);
}

function startNextQueuedChapter() {
  clearChapterTimer();
  state.awaitingQueue = false;
  while (state.playQueue.length) {
    const item = state.playQueue.shift();
    const story = state.library.find(entry => entry.id === item.storyId);
    if (!story) continue;
    const candidates=findChapters(story.content);
    let index=candidates.findIndex(c=>c.id===item.chapterId);
    if(index<0)index=candidates.findIndex(c=>c.start===item.chapterStart && c.title===item.chapterTitle);
    if(index<0 && candidates.filter(c=>c.title===item.chapterTitle).length===1)
      index=candidates.findIndex(c=>c.title===item.chapterTitle);
    if(index<0)continue;
    state.activeId=story.id;state.chapters=candidates;state.browsing=false;
    $('chapterSearchInput').value='';
    state.selectedChapterIndex = index;
    state.position = state.chapters[index]?.start || 0;
    state.chunks = [];
    state.settings.playQueue = state.playQueue.map(entry => ({ ...entry }));
    $('nowTitle').textContent = story.title;
    $('nowMeta').textContent = `${state.chapters[index]?.title || 'Chương'} · Hàng đợi phát`;
    $('miniTitle').textContent = story.title;
    $('undoEdit').disabled = !Array.isArray(story.editHistory) || !story.editHistory.length;
    renderChapters(); renderReadingContent(story, index); renderChapterBrowser(); renderPlayQueue();
    updateProgress(); renderLibrary(); showView('listen');
    speakFrom(state.position);
    scheduleSave();
    return true;
  }
  savePlayQueue();
  return false;
}


function currentChapterBounds() {
  const story = activeStory();
  if (!story) return { start: 0, end: 0, title: '' };
  let index = 0;
  state.chapters.forEach((chapter, i) => { if (chapter.start <= state.position) index = i; });
  return {
    start: state.chapters[index]?.start || 0,
    end: state.chapters[index + 1]?.start ?? story.content.length,
    title: state.chapters[index]?.title || 'Chương hiện tại'
  };
}

function openTextEditor(mode, target = null) {
  const story = activeStory();
  if (!story) { toast('Hãy mở một truyện trước.'); return; }
  stopSpeech(true);
  state.editingId=story.id;state.editingContent=story.content;$('editorError').textContent='';
  state.editorTarget = mode === 'paragraph' ? target : null;
  $('textEditorPane').hidden = mode === 'replace';
  $('replaceEditorPane').hidden = mode !== 'replace';
  $('saveEditorText').hidden = mode === 'replace';
  $('applyReplacement').hidden = mode !== 'replace';
  $('editorTitle').textContent = mode === 'paragraph' ? 'Sửa đoạn văn' : mode === 'replace' ? 'Tìm và thay thế' : 'Sửa toàn bộ truyện';
  if (mode === 'paragraph') {
    $('editorDescription').textContent = 'Chỉ thay đổi đoạn văn đang chọn; các phần khác được giữ nguyên.';
    $('editorText').value = target?.text || '';
  } else if (mode === 'full') {
    $('editorDescription').textContent = 'Bạn có thể chỉnh sửa trực tiếp toàn bộ nội dung. Bản trước khi sửa sẽ được lưu vào lịch sử.';
    $('editorText').value = story.content;
  } else {
    $('editorDescription').textContent = 'Tìm không phân biệt chữ hoa/chữ thường. Có thể áp dụng cho cả truyện hoặc chương đang chọn.';
    $('replaceFind').value = '';
    $('replaceWith').value = '';
    $('editorScope').value = 'story';
    updateReplacePreview();
  }
  const dialog = $('editorDialog');
  if (!dialog.open) dialog.showModal();
}

function closeTextEditor(){
  const dialog=$('editorDialog');
  if(dialog.open)dialog.close();
  state.editorTarget=null;state.editingId=null;state.editingContent=null;
  $('editorText').value='';$('editorError').textContent='';
}
function editorCurrent(){
  const story=activeStory();
  if(story && story.id===state.editingId && story.content===state.editingContent)return story;
  $('editorError').textContent='Truyện đã thay đổi. Hãy mở lại phần chỉnh sửa.';
  return null;
}
async function applyContentChange(story,content,action,{positions,undo=false,webBook=story?.webBook}={}){
  if(!story || !content.trim() || content.length>(webBook?36:15)*1024*1024){
    const msg='Nội dung trống hoặc vượt giới hạn '+(webBook?36:15)+' triệu ký tự.';
    if($('editorDialog').open)$('editorError').textContent=msg;else toast(msg);
    return false;
  }
  const active=state.activeId===story.id,wasPlaying=state.isPlaying;
  const oldPos=state.position;
  const map=PlayerUtils.mapStory(story.content,content);
  const history=(story.editHistory||[]).slice();
  let progress=positions?.[0]??(story.progress?map.remap(story.progress):0);
  let view=positions?.[1]??(active?map.remap(oldPos):progress);
  if(undo){
    const previous=history.pop();
    if(previous.webBook)webBook=previous.webBook;
    progress=Math.min(content.length,Number(previous.progress)||0);view=progress;
  }else{
    history.push({content:story.content,...(story.webBook?{webBook:story.webBook}:{}),progress:story.progress||0,action,at:new Date().toISOString()});
    // Keep space for other stories. Only trim this story's oldest undo entries.
    const otherChars=state.library.reduce((n,s)=>n+(s===story?0:s.content.length+(s.editHistory||[]).reduce((a,h)=>a+h.content.length,0)),0);
    let budget=Math.min(16*1024*1024,76*1024*1024-otherChars-content.length);
    for(let i=history.length-1;i>=0;i--){
      budget-=history[i].content.length;
      if(budget<0 || history.length-i>30){history.splice(0,i+1);break;}
    }
  }
  const candidate={...story,...(webBook?{webBook}:{}),content,progress,editHistory:history,updatedAt:new Date().toISOString()};
  const library=state.library.map(item=>item===story?candidate:item);
  const queue=state.playQueue.map(item=>item.storyId===story.id?map.queueEntry(item):item).filter(Boolean);
  const dropped=state.playQueue.length-queue.length;
  if(dropped && !confirm('Có '+dropped+' chương trong hàng đợi không còn khớp. Bỏ các mục này và lưu?'))return false;
  stopSpeech(false);
  if(!await commitChange(library,queue))return false;
  if($('editorDialog').open)closeTextEditor();
  if(active){
    state.position=Math.min(view,content.length);
    state.browsing=state.position!==progress;
    state.chapters=findChapters(content);
    state.selectedChapterIndex=PlayerUtils.chapterIndexAt(state.chapters,state.position);
    $('nowMeta').textContent=storyWordCount(candidate).toLocaleString('vi-VN')+' từ · Đã lưu trên thiết bị';
    $('undoEdit').disabled=!history.length;
    renderChapters();renderReadingContent(candidate);updateProgress(false);
    renderChapterBrowser();updateReplacementPreview();
  }
  renderPlayQueue();renderLibrary();
  if(wasPlaying)speakFrom(state.position);
  toast((undo?'Đã hoàn tác · ':'Đã lưu · ')+action);
  return true;
}
async function saveTextEditor(){
  const story=editorCurrent();
  if(!story)return;
  const value=$('editorText').value;
  if(!value.trim()){$('editorError').textContent='Không thể lưu nội dung trống.';return;}
  const part=state.editorTarget;
  const next=part?story.content.slice(0,part.start)+value+story.content.slice(part.start+part.length):value;
  if(next===story.content){closeTextEditor();return;}
  return applyContentChange(story,next,part?'Sửa một đoạn văn':'Sửa toàn bộ truyện');
}
async function clearHistory(){
  const story=activeStory();
  if(!story?.editHistory?.length){toast('Truyện đang mở chưa có lịch sử sửa.');return;}
  if(!confirm('Xóa '+story.editHistory.length+' bản sửa cũ của “'+story.title+'”? Nội dung hiện tại và mốc nghe được giữ nguyên.'))return;
  const playing=state.isPlaying;
  stopSpeech(false);
  if(await commitChange(state.library.map(s=>s===story?{...s,editHistory:[]}:s))){
    $('undoEdit').disabled=true;toast('Đã dọn lịch sử chỉnh sửa.');
  }
  if(playing)speakFrom(state.position);
}


function countOccurrences(text, search) {
  if (!search) return 0;
  const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (String(text).match(new RegExp(escaped, 'gi')) || []).length;
}

function updateReplacePreview() {
  const story = activeStory();
  const search = $('replaceFind').value;
  if (!story || !search) { $('replacePreview').textContent = 'Nhập nội dung cần tìm để xem trước số vị trí.'; return; }
  const bounds = $('editorScope').value === 'chapter' ? currentChapterBounds() : { start: 0, end: story.content.length, title: 'Toàn bộ truyện' };
  const count = countOccurrences(story.content.slice(bounds.start, bounds.end), search);
  $('replacePreview').textContent = `Tìm thấy ${count.toLocaleString('vi-VN')} vị trí trong ${bounds.title}.`;
}

function applyFindReplace(){
  const story=editorCurrent();
  if(!story)return;
  const bounds=$('editorScope').value==='chapter'?currentChapterBounds():{start:0,end:story.content.length};
  try{
    const r=PlayerUtils.replaceText(story.content,$('replaceFind').value,$('replaceWith').value,bounds.start,bounds.end,[story.progress||0,state.position]);
    if(!r.count||r.content===story.content){$('editorError').textContent='Không có vị trí nào cần thay.';return;}
    return applyContentChange(story,r.content,'Thay '+r.count+' vị trí',{positions:r.positions});
  }catch(e){$('editorError').textContent=e.message;}
}
function undoStoryEdit(){
  const story=activeStory(),previous=story?.editHistory?.at(-1);
  if(!previous){toast('Không có chỉnh sửa để hoàn tác.');return;}
  return applyContentChange(story,previous.content,previous.action,{undo:true});
}

function applyReplacementRules(content) {
  const rules = Array.isArray(state.settings.replacementRules) ? state.settings.replacementRules : [];
  let result = String(content || '');
  for (const rule of rules) {
    if (!rule || rule.enabled === false || !String(rule.from || '')) continue;
    const escaped = String(rule.from).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(escaped, 'gi'), () => String(rule.to ?? ''));
  }
  return result;
}

function countRuleMatches(content) {
  let working = String(content || '');
  let total = 0;
  const rules = Array.isArray(state.settings.replacementRules) ? state.settings.replacementRules : [];
  for (const rule of rules) {
    if (!rule || rule.enabled === false || !String(rule.from || '')) continue;
    const escaped = String(rule.from).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(escaped, 'gi');
    const found = working.match(pattern) || [];
    total += found.length;
    working = working.replace(pattern, () => String(rule.to ?? ''));
  }
  return total;
}

function updateReplacementPreview() {
  const story = activeStory();
  if (!story) { $('replacementPreview').textContent = 'Mở một truyện để xem trước.'; return; }
  const count = countRuleMatches(story.content);
  $('replacementPreview').textContent = count
    ? `Sẽ thay khoảng ${count.toLocaleString('vi-VN')} vị trí trong truyện hiện tại.`
    : 'Không có vị trí nào cần thay trong truyện hiện tại.';
}

function applyRulesToCurrentStory() {
  const story = activeStory();
  if (!story) { toast('Hãy mở một truyện trước.'); return; }
  const count = countRuleMatches(story.content);
  if (!count) { toast('Không có quy tắc nào khớp với truyện hiện tại.'); return; }
  if (!confirm(`Áp dụng tất cả quy tắc đã lưu cho toàn bộ truyện?\nSố vị trí dự kiến: ${count.toLocaleString('vi-VN')}.`)) return;
  try{
    let content=story.content,positions=[story.progress||0,state.position];
    for(const rule of state.settings.replacementRules){
      if(rule.enabled===false||!rule.from)continue;
      const r=PlayerUtils.replaceText(content,rule.from,String(rule.to??''),0,content.length,positions);
      content=r.content;positions=r.positions;
    }
    if(content!==story.content)return applyContentChange(story,content,'Áp dụng từ điển thay thế',{positions});
  }catch(e){toast(e.message);}
}

function renderReplacementRules() {
  const list = $('replacementRuleList');
  if (!list) return;
  list.replaceChildren();
  const rules = Array.isArray(state.settings.replacementRules) ? state.settings.replacementRules : [];
  if (!rules.length) {
    const empty = document.createElement('p'); empty.className = 'hint'; empty.textContent = 'Chưa có quy tắc thay thế.'; list.append(empty);
  } else {
    rules.forEach((rule, index) => {
      const row = document.createElement('div'); row.className = 'replacement-rule';
      const label = document.createElement('span'); label.textContent = `“${rule.from}” → “${rule.to}”`;
      const actions = document.createElement('div'); actions.className = 'replacement-rule-actions';
      const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'text-btn'; edit.textContent = 'Sửa';
      edit.addEventListener('click', () => {
        state.ruleEditIndex = index;
        $('replacementFrom').value = rule.from;
        $('replacementTo').value = rule.to;
        $('addReplacementRule').textContent = 'Lưu quy tắc';
        $('replacementFrom').focus();
      });
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'delete-btn'; remove.textContent = 'Xóa';
      remove.addEventListener('click', () => {
        state.settings.replacementRules.splice(index, 1);
        if (state.ruleEditIndex === index) {
          state.ruleEditIndex = null; $('replacementFrom').value = ''; $('replacementTo').value = ''; $('addReplacementRule').textContent = '＋ Thêm quy tắc';
        } else if (state.ruleEditIndex !== null && state.ruleEditIndex > index) state.ruleEditIndex--;
        renderReplacementRules(); scheduleSave();
      });
      actions.append(edit, remove); row.append(label, actions); list.append(row);
    });
  }
  updateReplacementPreview();
}

let paragraphList=[], highlighted=null;
function updateActiveParagraph() {
  let lo=0,hi=paragraphList.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(Number(paragraphList[mid].dataset.start)<=state.position) lo=mid+1;
    else hi=mid;
  }
  const active=state.isPlaying ? paragraphList[Math.max(0,lo-1)] : null;
  if(active===highlighted) return;
  highlighted?.classList.remove('current-reading');
  highlighted=active;
  if(!active) return;
  active.classList.add('current-reading');
  if(state.activeView!=='listen') return;
  const box=$('readingContent').getBoundingClientRect();
  const rect=active.getBoundingClientRect();
  if(rect.top<box.top+20 || rect.bottom>box.bottom-20) {
    active.scrollIntoView({block:'center',behavior:'smooth'});
  }
}

function updateProgress(commit=true) {
  const story = activeStory();
  if (!story) return;
  const total = story.content.length || 1;
  state.position = Math.max(0, Math.min(state.position, total));
  if(commit && !state.browsing && story.progress!==state.position){
    story.progress=state.position;
    if(state.activeView==='library'){
      const card=storyCards.get(story);
      const percent=Math.round(state.position/total*100);
      if(card){
        card.fill.style.width=percent+'%';
        card.listen.textContent=percent?'Mở chương · '+percent+'% đã nghe':'Mở danh sách chương';
      }
      $('statProgress').textContent=state.library.filter(s=>s.progress>0).length;
    }
    scheduleProgressSave();
  }
  $('progressSlider').value = String(Math.round(state.position / total * 1000));
  $('progressPercent').textContent = `${Math.round(state.position / total * 100)}%`;
  $('progressChars').textContent = `${state.position.toLocaleString('vi-VN')} / ${story.content.length.toLocaleString('vi-VN')} ký tự`;
  const chapterIndex = PlayerUtils.chapterIndexAt(state.chapters, state.position);
  if (chapterIndex !== state.selectedChapterIndex && state.activeId) {
    state.selectedChapterIndex = chapterIndex;
    $('nowMeta').textContent=state.chapters[chapterIndex]?.title||'';
    if (state.activeView === 'listen') renderReadingContent(story, chapterIndex);
    else state.needsReadingRefresh=true;
    renderChapters();
    if (state.activeView === 'chapters') renderChapterBrowser();
  }
  const chapterTitle = state.chapters[chapterIndex]?.title || '';
  $('miniSub').textContent = `${Math.round(state.position / total * 100)}% · ${chapterTitle} · ${state.isPlaying ? 'Đang phát' : 'Tạm dừng'}`;
  updateActiveParagraph();
}

function renderChapters() {
  const select = $('chapterSelect');
  select.replaceChildren();
  state.chapters.forEach((chapter, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = [chapter.volume,chapter.title].filter(Boolean).join(' · ');
    select.append(option);
  });
  const selected = PlayerUtils.chapterIndexAt(state.chapters, state.position);
  state.selectedChapterIndex = selected;
  select.value = String(selected);
}

function openStory(id, autoNavigate = false) {
  const story = state.library.find(item => item.id === id);
  if (!story) return;
  stopSpeech(false);
  state.activeId = id;state.browsing=false;
  $('chapterSearchInput').value='';
  state.position = Math.max(0, Math.min(story.progress || 0, story.content.length));
  state.chapters = findChapters(story.content);
  state.selectedChapterIndex = PlayerUtils.chapterIndexAt(state.chapters, state.position);
  state.chunks = [];
  $('nowTitle').textContent = story.title;
  $('nowMeta').textContent = `${storyWordCount(story).toLocaleString('vi-VN')} từ · Đã lưu trên thiết bị`;
  $('miniTitle').textContent = story.title;
  $('playPause').textContent = '▶';
  $('miniPlay').textContent = '▶';
  renderReadingContent(story, state.selectedChapterIndex);
  $('undoEdit').disabled = !Array.isArray(story.editHistory) || !story.editHistory.length;
  renderChapters();
  renderChapterBrowser();
  renderPlayQueue();
  updateProgress();
  renderLibrary();
  updateReplacementPreview();
  if (autoNavigate) showView('chapters');
}

function resetDisplay(){
  $('nowMeta').textContent=$('miniSub').textContent='';
  $('chapterSelect').replaceChildren();$('progressSlider').value='0';
  $('progressPercent').textContent='0%';$('progressChars').textContent='0 / 0 ký tự';
  $('continueSavedPosition').disabled=$('undoEdit').disabled=true;
  state.browsing=false;state.needsReadingRefresh=false;
  updateReplacementPreview();
}
async function deleteStory(id) {
  const story = state.library.find(item => item.id === id);
  if (!story || !confirm(`Xóa truyện “${story.title}” khỏi thư viện?`)) return;
  const resume=state.isPlaying && state.activeId!==id;
  stopSpeech(false);
  if(!await commitChange(state.library.filter(s=>s.id!==id),state.playQueue.filter(q=>q.storyId!==id)))return;
  if (state.activeId === id) {
    clearSleepTimer();state.activeId = null;
    state.position = 0;
    state.chapters = [];
    state.selectedChapterIndex = 0;
    resetDisplay();
    $('nowTitle').textContent = 'Chưa chọn truyện';
    $('readingTitle').textContent = 'Chưa chọn truyện';
    $('miniTitle').textContent = 'Chưa phát truyện';
    paragraphList=[]; highlighted=null;
    $('readingContent').innerHTML = '<div class="reading-placeholder"><span>♫</span><p>Nội dung truyện sẽ hiển thị tại đây.</p></div>';
  }
  renderLibrary();renderChapterBrowser();renderPlayQueue();toast('Đã xóa truyện.');
  if(resume)speakFrom(state.position);
}

function selectedVoice() {
  const uri = state.settings.voiceURI || $('voiceSelect').value || $('settingsVoice').value;
  return state.voices.find(voice => voice.voiceURI === uri) || state.voices.find(voice => /^vi([_-]|$)/i.test(voice.lang)) || null;
}

const googleStandardVoices = [
  ['vi-VN-Standard-A', 'Nữ A · Google truyền thống'],
  ['vi-VN-Standard-B', 'Nam B · Google truyền thống'],
  ['vi-VN-Standard-C', 'Nữ C · Google truyền thống'],
  ['vi-VN-Standard-D', 'Nam D · Google truyền thống']
];
const googleAiVoices = [
  ['vi-VN-Chirp3-HD-Aoede', 'Aoede · Nữ'],
  ['vi-VN-Chirp3-HD-Achernar', 'Achernar · Nữ'],
  ['vi-VN-Chirp3-HD-Autonoe', 'Autonoe · Nữ'],
  ['vi-VN-Chirp3-HD-Callirrhoe', 'Callirrhoe · Nữ'],
  ['vi-VN-Chirp3-HD-Despina', 'Despina · Nữ'],
  ['vi-VN-Chirp3-HD-Erinome', 'Erinome · Nữ'],
  ['vi-VN-Chirp3-HD-Kore', 'Kore · Nữ'],
  ['vi-VN-Chirp3-HD-Leda', 'Leda · Nữ'],
  ['vi-VN-Chirp3-HD-Zephyr', 'Zephyr · Nữ'],
  ['vi-VN-Chirp3-HD-Achird', 'Achird · Nam'],
  ['vi-VN-Chirp3-HD-Charon', 'Charon · Nam'],
  ['vi-VN-Chirp3-HD-Fenrir', 'Fenrir · Nam'],
  ['vi-VN-Chirp3-HD-Orus', 'Orus · Nam'],
  ['vi-VN-Chirp3-HD-Puck', 'Puck · Nam']
];

function populateVoiceSelects() {
  const engine = state.settings.engine || 'windows';
  const selects = [$('voiceSelect'), $('settingsVoice')];
  let options = [];
  let selected = '';
  if (engine === 'piper') {
    options=VietnameseVoices.choices.map(v=>[v.key,v.name]);
    selected=VietnameseVoices.pick(state.settings.offlineVoice).key;
  } else if (engine === 'google-standard') {
    options = googleStandardVoices;
    selected = state.settings.googleVoice || 'vi-VN-Standard-A';
  } else if (engine === 'google-ai') {
    options = googleAiVoices;
    selected = state.settings.googleVoice || 'vi-VN-Chirp3-HD-Aoede';
  } else {
    options = state.voices
      .slice()
      .sort((a, b) => (/^vi([_-]|$)/i.test(a.lang) ? 0 : 1) - (/^vi([_-]|$)/i.test(b.lang) ? 0 : 1) || a.name.localeCompare(b.name))
      .map(voice => [voice.voiceURI, `${voice.name} (${voice.lang})${voice.default ? ' · Mặc định' : ''}`]);
    selected = state.settings.voiceURI || '';
  }
  selects.forEach(select => {
    select.replaceChildren();
    const auto = document.createElement('option');
    auto.value = '';
    auto.textContent = engine === 'windows' ? 'Tự động chọn giọng phù hợp' : 'Tự động chọn giọng mặc định';
    if (engine !== 'piper') select.append(auto);
    select.disabled=false;
    options.forEach(([value, label]) => {
      const option = document.createElement('option'); option.value = value; option.textContent = label; select.append(option);
    });
    select.value = selected;
  });
  $('engineSelect').value = engine;
  $('settingsEngine').value = engine;
  $('chooseOffline').textContent=engine==='piper'?'Đang dùng giọng này':'Dùng giọng này';
  if (engine==='piper') {
    $('voiceHelp').textContent='AI Việt đọc từng đoạn ngắn bằng CPU. Bộ đọc tự giải phóng sau 25 giây nghỉ.';
  } else if (engine === 'windows') {
    const hasVi = state.voices.some(voice => /^vi([_-]|$)/i.test(voice.lang));
    $('voiceHelp').textContent = hasVi
      ? 'Đã tìm thấy giọng tiếng Việt trên Windows. Chế độ này hoạt động ngoại tuyến.'
      : 'Chưa có giọng tiếng Việt trên Windows. Chọn AI Việt offline để nghe không cần mạng, hoặc chọn giọng Google.';
  } else if (engine === 'google-standard') {
    $('voiceHelp').textContent = 'Google truyền thống (Standard) cần Internet và tài khoản Google Cloud đã kết nối. Có thể chọn giọng nữ hoặc nam.';
  } else {
    $('voiceHelp').textContent = 'Google AI (Chirp 3 HD) có giọng tiếng Việt tự nhiên hơn, cần Internet và tài khoản Google Cloud đã kết nối.';
  }
}

function loadVoices() {
  state.voices = synth ? synth.getVoices() : [];
  populateVoiceSelects();
}

function setEngine(engine) {
  stopPreview();
  const next = ['windows','piper','google-standard','google-ai'].includes(engine) ? engine : 'windows';
  if (next===state.settings.engine) return;
  if (isOfflineAI()) offline.clear(true);
  $('googleOptions').open=next.startsWith('google-');
  const wasPlaying = state.isPlaying;
  const position = state.position;
  if (wasPlaying || state.utterance || state.cloudActive) stopSpeech(false);
  state.settings.engine = next;
  offlineStatus('');
  if (next === 'google-standard' && !String(state.settings.googleVoice || '').includes('Standard')) state.settings.googleVoice = 'vi-VN-Standard-A';
  if (next === 'google-ai' && !String(state.settings.googleVoice || '').includes('Chirp3-HD')) state.settings.googleVoice = 'vi-VN-Chirp3-HD-Aoede';
  populateVoiceSelects();
  scheduleSave();
  if (wasPlaying) speakFrom(position);
}

function setPlaying(playing) {
  state.isPlaying = playing;
  if(playing && activeStory()){
    state.browsing=false;
    state.settings.lastPlayedId=state.activeId;
    activeStory().lastPlayedAt=Date.now();
    activeStory().progress=state.position;
    scheduleProgressSave();
  }
  $('playPause').textContent = playing ? 'Ⅱ' : '▶';
  $('miniPlay').textContent = playing ? 'Ⅱ' : '▶';
  $('playPause').title = playing ? 'Tạm dừng' : 'Phát';
  const story = activeStory();
  if (story) $('miniSub').textContent = `${Math.round(state.position / Math.max(story.content.length, 1) * 100)}% · ${playing ? 'Đang phát' : 'Tạm dừng'}`;
  updateActiveParagraph();
}

function speakFrom(globalPosition) {
  stopPreview();
  clearChapterTimer();
  state.awaitingQueue=false;
  const story = activeStory();
  if (!story || !story.content.trim()) { toast('Truyện chưa có nội dung để đọc.'); return; }
  const engine = state.settings.engine || 'windows';
  if (engine !== 'windows') {
    speakCloudFrom(globalPosition);
    return;
  }
  state.chunks = splitIntoChunks(story.content, chunkSize(), chapterBoundaries());
  if (!state.voices.length) loadVoices();
  if (!state.voices.length) {
    toast('Windows chưa có giọng đọc. Hãy chọn AI Việt offline hoặc kiểm tra cài đặt giọng nói.');
    return;
  }
  state.utterance = null;
  synth.cancel();
  state.cloudSession++;
  state.cloudActive = false;
  state.cloudAudio.pause(); state.cloudAudio.removeAttribute('src'); state.cloudAudio.load();
  state.position = Math.max(0, Math.min(globalPosition, story.content.length));
  if (state.position >= story.content.length) state.position = 0;
  state.chunkIndex = state.chunks.findIndex(chunk => chunk.start + chunk.text.length > state.position);
  if (state.chunkIndex < 0) state.chunkIndex = 0;
  speakCurrentChunk();
}

async function speakCloudFrom(globalPosition) {
  const story = activeStory();
  if (!story) return;
  state.utterance = null;
  synth.cancel();
  state.cloudAudio.pause(); state.cloudAudio.removeAttribute('src'); state.cloudAudio.load();
  offline.clear();
  state.chunks = isOfflineAI() ? offlineChunks(story.content,chapterBoundaries())
    : splitIntoChunks(story.content,chunkSize(),chapterBoundaries());
  state.position = Math.max(0, Math.min(globalPosition, story.content.length));
  if (state.position >= story.content.length) state.position = 0;
  state.chunkIndex = state.chunks.findIndex(chunk => chunk.start + chunk.text.length > state.position);
  if (state.chunkIndex < 0) state.chunkIndex = 0;
  state.cloudActive = true; state.cloudPending = true;
  const session = ++state.cloudSession;
  if(isOfflineAI())return speakOfflineChunk(session);
  await speakCloudCurrentChunk(session);
}

async function speakOfflineChunk(session,attempt=0) {
  const index=state.chunkIndex, story=activeStory();
  const valid=()=>session===state.cloudSession && index===state.chunkIndex && story===activeStory();
  if(!valid() || !story)return;
  const chunk=state.chunks[index];
  if(!chunk){
    state.cloudActive=state.cloudPending=false;
    setPlaying(false);
    offlineStatus('Đoạn này không có chữ để đọc.');
    return;
  }
  const from=Math.max(chunk.start,state.position);
  const end=chunk.start+chunk.text.length;
  const text=voiceText(chunk.text.slice(from-chunk.start));
  const profile=state.settings.offlineVoice;
  state.cloudActive=state.cloudPending=true;
  state.cloudSegment=null;
  setPlaying(true);
  function done(){
    if(!valid())return;
    state.cloudPending=false;
    state.cloudSegment=null;
    state.position=end;
    state.chunkIndex++;
    updateProgress();
    if(state.chunkIndex<state.chunks.length) {
      if(isChapterBoundary())offlineStatus('');
      continueAfterChunk(()=>speakOfflineChunk(session));
      return;
    }
    endOfStory();
  }
  function failed(error){
    if(!valid())return;
    offline.clear();
    if(!attempt && state.isPlaying){
      offlineStatus('Đang thử lại câu hiện tại…');
      return speakOfflineChunk(session,1);
    }
    state.cloudPending=state.cloudActive=false;
    setPlaying(false);
    offlineStatus('Dừng tại đoạn '+(index+1)+'. '+error.message+' Bấm Phát để thử lại.');
  }
  if(!text) {queueMicrotask(done);return;}
  if(!attempt)offlineStatus('Đang chuẩn bị đoạn '+(index+1)+'…');
  try{
    const result=await offline.load(session,index,text,profile);
    if(!valid())return;
    const audio=state.cloudAudio=new Audio();
    state.cloudSegment={start:from,length:end-from};
    state.cloudPending=false;
    const playing=()=>valid() && state.isPlaying;
    const ready=offline.playClip(audio,result,Number(state.settings.rate)||1,{
      playing,ended:done,failed,
      progress:ratio=>{
        if(!valid() || state.isSeeking)return;
        // Reserve the exact boundary for the completion event.
        state.position=Math.min(end-1,from+Math.floor((end-from)*ratio));
        updateProgress();
      }
    });
    const low=result.freeMiB<384;
    const ahead=state.chunks[index+1];
    if(!low && ahead && !isChapterBoundary(ahead.start)){
      const value=voiceText(ahead.text);
      if(value)offline.preload(session,index+1,value,profile);
    }
    await ready;
    if(!playing() || state.cloudAudio!==audio || audio.paused)return;
    offlineStatus((low?'RAM thấp · ':'')+VietnameseVoices.pick(profile).name+' · Đoạn '+(index+1)+'/'+state.chunks.length);
  } catch(e){failed(e);}
}

async function speakCloudCurrentChunk(session) {
  const story = activeStory();
  if (session !== state.cloudSession) return;
  if (!story || state.chunkIndex >= state.chunks.length) {
    state.cloudActive = false; setPlaying(false); state.position = story ? story.content.length : 0; updateProgress(); return;
  }
  const chunk = state.chunks[state.chunkIndex];
  const localOffset = Math.max(0, state.position - chunk.start);
  const text = chunk.text.slice(localOffset).trimStart();
  if (!text) {
    state.position=chunk.start+chunk.text.length; state.chunkIndex++;
    if (state.chunkIndex<state.chunks.length) return continueAfterChunk(()=>speakCloudCurrentChunk(session));
    state.cloudActive=state.cloudPending=false;setPlaying(false);updateProgress();offlineStatus('');return;
  }
  setPlaying(true);
  state.cloudPending = true;
  try {
    const engine = state.settings.engine;
    const voice = state.settings.googleVoice || (engine === 'google-ai' ? 'vi-VN-Chirp3-HD-Aoede' : 'vi-VN-Standard-A');
    const result = await window.audioAPI.synthesizeSpeech({ text, engine, voice, rate: Number(state.settings.rate) || 1 });
    if (session !== state.cloudSession) return;
    state.cloudPending = false;
    const audio = state.cloudAudio;
    audio.pause();
    audio.src = `data:audio/mpeg;base64,${result.audioContent}`;
    audio.playbackRate = engine === 'google-ai' ? (Number(state.settings.rate) || 1) : 1;
    state.cloudSegment = { start: chunk.start + localOffset, length: text.length };
    audio.ontimeupdate = () => {
      if (session !== state.cloudSession || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
      state.position = Math.min(story.content.length, chunk.start + localOffset + Math.round((audio.currentTime / audio.duration) * (text.length)));
      if (!state.isSeeking) updateProgress();
    };
    audio.onended = () => {
      if (session !== state.cloudSession) return;
      state.position = Math.min(story.content.length, chunk.start + chunk.text.length);
      state.chunkIndex++;
      updateProgress();
      if (state.chunkIndex < state.chunks.length) continueAfterChunk(() => speakCloudCurrentChunk(session));
      else endOfStory();
    };
    audio.onerror = () => {
      if (session !== state.cloudSession) return;
      state.cloudActive = false; setPlaying(false);
      toast('Không phát được âm thanh Google trả về.');
    };
    await audio.play();
    if (session !== state.cloudSession || audio.paused) return;
    setPlaying(true);
  } catch (error) {
    if (session !== state.cloudSession) return;
    state.cloudPending = false; state.cloudActive = false; setPlaying(false);
    toast(error.message || 'Không thể kết nối Google Text-to-Speech.');
  }
}

function speakCurrentChunk() {
  const story = activeStory();
  if (!story || state.chunkIndex >= state.chunks.length) {
    setPlaying(false); state.position = story ? story.content.length : 0; updateProgress(); return;
  }
  const chunk = state.chunks[state.chunkIndex];
  const localOffset = Math.max(0, state.position - chunk.start);
  const text = chunk.text.slice(localOffset).trimStart();
  if (!text) { state.chunkIndex++; speakCurrentChunk(); return; }
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'vi-VN';
  utterance.rate = Number(state.settings.rate) || 1;
  const voice = selectedVoice();
  if (voice) { utterance.voice = voice; utterance.lang = voice.lang || 'vi-VN'; }
  state.utterance = utterance;
  utterance.onstart = () => { if (state.utterance === utterance) setPlaying(true); };
  utterance.onboundary = event => {
    if (state.utterance !== utterance) return;
    if (typeof event.charIndex === 'number') {
      state.position = Math.min(story.content.length, chunk.start + localOffset + event.charIndex);
      if (!state.isSeeking) updateProgress();
    }
  };
  utterance.onend = () => {
    if (state.utterance !== utterance) return;
    state.position = Math.min(story.content.length, chunk.start + chunk.text.length);
    state.chunkIndex++;
    updateProgress();
    if (state.chunkIndex < state.chunks.length) continueAfterChunk(() => speakCurrentChunk());
    else endOfStory();
  };
  utterance.onerror = event => {
    if (state.utterance !== utterance) return;
    if (event.error !== 'canceled' && event.error !== 'interrupted') {
      setPlaying(false); toast(`Bộ đọc gặp lỗi: ${event.error || 'không xác định'}`);
    }
  };
  synth.speak(utterance);
  setPlaying(true);
}

function stopSpeech(save = true) {
  stopPreview();
  offline.clear(); offlineStatus('');
  clearChapterTimer();
  state.awaitingQueue = false;
  state.utterance = null;
  if (synth) synth.cancel();
  state.cloudSession++; state.cloudActive = false; state.cloudPending = false; state.cloudSegment = null;
  if (state.cloudAudio) { state.cloudAudio.pause(); state.cloudAudio.removeAttribute('src'); state.cloudAudio.load(); }
  state.utterance = null;
  state.chunks=[];
  setPlaying(false);
  if (save && activeStory()) { updateProgress(); scheduleSave(); }
}

function togglePlayback() {
  stopPreview();
  if (!activeStory()) { toast('Hãy chọn một truyện trước.'); showView('library'); return; }
  if (state.isPlaying) {
    if (state.chapterTimer) {
      clearChapterTimer();
      state.utterance = null;
      if (state.settings.engine !== 'windows') {
        state.cloudSession++; state.cloudPending = false; state.cloudActive = false;
        state.cloudAudio.pause();
      } else synth.cancel();
    } else if (state.settings.engine !== 'windows') {
      state.cloudAudio.pause();
      if (state.cloudPending) { state.cloudSession++; state.cloudPending = false; state.cloudActive = false; }
    } else synth.pause();
    if (isOfflineAI()) offlineStatus('AI Việt · Tạm dừng');
    setPlaying(false); updateProgress();
  } else if(state.awaitingQueue){
    state.awaitingQueue=false;clearChapterTimer();
    if(state.playQueue.length && startNextQueuedChapter())return;
    const part=state.position>=activeStory().content.length && state.settings.autoNextChapter!==false && PlayerUtils.nextPart(activeStory(),state.library);
    if(part){openStory(part.id);openSelectedChapter(0);speakFrom(0);}
    else if(state.position<activeStory().content.length)speakFrom(state.position);
    else setPlaying(false);
  } else if (state.settings.engine !== 'windows' && state.cloudActive && state.cloudAudio.src) {
    const session=state.cloudSession;
    state.cloudAudio.play().then(() => {
      if (session!==state.cloudSession) return;
      setPlaying(true); if(isOfflineAI()) offlineStatus('AI Việt · Đọc trên máy');
    }).catch(error => { if (session===state.cloudSession) toast(error.message); });
  } else if (state.settings.engine === 'windows' && synth.paused && state.utterance) {
    synth.resume(); setPlaying(true);
  } else {
    speakFrom(state.position);
  }
}

function seekTo(position) {
  if (!activeStory()) return;
  state.position = Math.max(0, Math.min(position, activeStory().content.length));
  const wasPlaying=state.isPlaying;
  stopSpeech(false);
  updateProgress();
  if (wasPlaying && state.position<activeStory().content.length) speakFrom(state.position);
}

function skipApprox(seconds) {
  const story = activeStory();
  if (!story) return;
  const amount = Number(seconds) || 0;
  const audio = state.cloudAudio;
  if (state.cloudActive && !state.cloudPending && Number.isFinite(audio.duration) && audio.duration > 0 && state.cloudSegment) {
    // Quy đổi theo thời gian thực: Google AI có thể phát nhanh hơn 1× bằng playbackRate.
    const playbackRate = Math.max(0.1, Number(audio.playbackRate) || 1);
    const targetTime = audio.currentTime + amount * playbackRate;
    if (targetTime >= 0 && targetTime <= audio.duration) {
      audio.currentTime = targetTime;
      return;
    }
    // Cho phép tua vượt đầu/cuối đoạn TTS hiện tại; seekTo sẽ chuyển sang đoạn kế/câu trước.
    const targetPosition = PlayerUtils.estimateCloudPosition(
      { ...state.cloudSegment, duration: audio.duration }, audio.currentTime, amount, playbackRate
    );
    seekTo(targetPosition);
    return;
  }
  // SpeechSynthesis của Windows không cung cấp timeline chính xác; dùng ước lượng ký tự/giây.
  const offset = PlayerUtils.estimateCharacterOffset(amount, state.settings.rate || 1);
  seekTo(state.position + offset);
}

function jumpChapter(delta) {
  if (!activeStory() || !state.chapters.length) return;
  let index = 0;
  state.chapters.forEach((chapter, i) => { if (chapter.start <= state.position) index = i; });
  const next = Math.max(0, Math.min(state.chapters.length - 1, index + delta));
  $('chapterSelect').value = String(next);
  seekTo(state.chapters[next].start);
}


function refreshAppendTargetOptions() {
  const select = $('appendTargetStory');
  const previous = select.value;
  select.replaceChildren();
  state.library.forEach(story => {
    const option = document.createElement('option');
    option.value = story.id;
    let entry=storyChapterCounts.get(story);
    if (!entry || entry.content!==story.content) {
      entry={content:story.content,count:ImportUtils.countChapters(story.content)};
      storyChapterCounts.set(story,entry);
    }
    option.textContent = `${story.title} · ${entry.count} chương/phần`;
    select.append(option);
  });
  if (state.library.some(story => story.id === previous)) select.value = previous;
  else if (state.activeId && state.library.some(story => story.id === state.activeId)) select.value = state.activeId;
  else if (state.library.length) select.value = state.library[0].id;
}

function refreshFileImportOptions() {
  const options = $('fileImportOptions');
  const isFilePane = currentSource() === 'file';
  options.hidden = !state.pendingFile || !isFilePane;
  $('saveStory').disabled = false;
  if(isFilePane && state.pendingFile?.error){
    $('saveStory').disabled=true;$('appendImportPreview').textContent=state.pendingFile.error;return;
  }
  const appendMode = $('fileImportMode').value === 'append';
  $('storyTitleGroup').hidden = currentSource()==='book' || (appendMode && isFilePane);
  $('appendTargetWrap').hidden = !appendMode;
  $('duplicateModeWrap').hidden = !appendMode;
  $('saveStory').textContent = appendMode && isFilePane ? 'Bổ sung chương vào truyện' : 'Lưu vào thư viện';
  if (!appendMode || !state.pendingFile) {
    if (state.pendingFile) {
      const words = ImportUtils.countWords(state.pendingFile.content);
      const partCount = ImportUtils.estimatePartCount(words);
      $('appendImportPreview').textContent = partCount > 1
        ? `File “${state.pendingFile.name}” có khoảng ${words.toLocaleString('vi-VN')} từ.\nKhi lưu, ứng dụng sẽ tự chia thành ${partCount} truyện riêng, mục tiêu 55.000 từ và giới hạn thông thường 50.000–60.000 từ mỗi truyện; ưu tiên ranh giới chương, sau đó đến đoạn văn.\nFile TXT gốc không bị thay đổi.`
        : words <= ImportUtils.DEFAULT_PART_MAX_WORDS
          ? `File “${state.pendingFile.name}” có ${words.toLocaleString('vi-VN')} từ.\nNội dung sẽ được lưu thành một truyện vì chưa vượt ngưỡng 60.000 từ.\nFile TXT gốc không bị thay đổi.`
          : `File “${state.pendingFile.name}” có ${words.toLocaleString('vi-VN')} từ.\nỨng dụng sẽ giữ thành một truyện vì tách thêm sẽ khiến các phần nhỏ hơn ngưỡng mục tiêu 50.000 từ.\nFile TXT gốc không bị thay đổi.`;
    } else {
      $('appendImportPreview').textContent = 'Chọn file TXT để xem trước nội dung.';
    }
    return;
  }

  refreshAppendTargetOptions();
  const target = state.library.find(story => story.id === $('appendTargetStory').value);
  if (!target) {
    $('appendImportPreview').textContent = 'Thư viện chưa có truyện. Hãy tạo truyện trước khi bổ sung chương.';
    $('saveStory').disabled = true;
    return;
  }
  $('saveStory').disabled = false;
  try {
    const incoming = applyReplacementRules(state.pendingFile.content.trim());
    const plan = ImportUtils.appendChapters(target.content, incoming, {
      duplicateMode: $('duplicateChapterMode').value,
      fallbackTitle: state.pendingFile.name
    });
    const lines = [
      `Truyện đích: ${target.title}`,
      `Số chương/phần trong file: ${plan.incomingCount}`,
      `Sẽ thêm mới: ${plan.addedCount}`,
      `Sẽ thay thế: ${plan.replacedCount}`,
      `Bỏ qua do trùng: ${plan.duplicateCount}`
    ];
    if(plan.sortedByChapterNumber)lines.push('Sắp theo số chương trong từng quyển.');
    lines.push(...plan.changes);
    if(plan.addedCount+plan.replacedCount>plan.changes.length)lines.push('… và các chương khác.');
    plan.warnings.forEach(warning => lines.push(`Lưu ý: ${warning}`));
    $('appendImportPreview').textContent = lines.join('\n');
    $('saveStory').disabled = plan.addedCount + plan.replacedCount === 0;
  } catch (error) {
    $('appendImportPreview').textContent = error.message;
    $('saveStory').disabled = true;
  }
}

async function appendFileToExistingStory() {
  if (!state.pendingFile) { toast('Hãy chọn file TXT trước.'); return false; }
  const target = state.library.find(story => story.id === $('appendTargetStory').value);
  if (!target) { toast('Hãy chọn truyện cần bổ sung.'); return false; }
  const incoming = applyReplacementRules(state.pendingFile.content.trim());
  let plan;
  try {
    plan = ImportUtils.appendChapters(target.content, incoming, {
      duplicateMode: $('duplicateChapterMode').value,
      fallbackTitle: state.pendingFile.name
    });
  } catch (error) { toast(error.message); return false; }
  if (plan.addedCount + plan.replacedCount === 0) {
    toast('Không có chương mới để bổ sung. Các chương trong file đều đã tồn tại hoặc bị bỏ qua.');
    return false;
  }
  if (plan.content.length > 15 * 1024 * 1024) {
    toast('Sau khi bổ sung, truyện vượt giới hạn 15 MB. Hãy chia file thành các phần nhỏ hơn.');
    return false;
  }

  const summary = `Bổ sung vào “${target.title}”\n\nThêm mới: ${plan.addedCount}\nThay thế: ${plan.replacedCount}\nBỏ qua do trùng: ${plan.duplicateCount}${plan.warnings.length ? `\n\n${plan.warnings.join('\n')}` : ''}\n\nTiếp tục?`;
  if (!confirm(summary)) return false;

  if(!await applyContentChange(target,plan.content,'Bổ sung chương'))return false;
  state.failedDraft=false;$('addStatus').classList.remove('failed');
  state.pendingFile = null;
  $('fileName').textContent = 'Chưa chọn tệp truyện';
  $('fileImportOptions').hidden = true;
  $('fileImportMode').value = 'new';
  $('storyTitleGroup').hidden = false;
  $('storyTitle').value = '';
  $('saveStory').textContent = 'Lưu vào thư viện';
  $('saveStory').disabled = false;
  $('addStatus').textContent = `Đã bổ sung ${plan.addedCount} chương, thay ${plan.replacedCount} chương vào “${target.title}”.`;
  refreshAppendTargetOptions();
  toast(`Đã cập nhật “${target.title}”: thêm ${plan.addedCount}, thay ${plan.replacedCount}, bỏ qua ${plan.duplicateCount} chương.`);
  return true;
}

async function addStory(title, content, source, sourceUrl) {
  const clean = applyReplacementRules(String(content || '').trim());
  if (clean.length < 2) { toast('Nội dung truyện đang trống.'); return false; }
  if (clean.length > 15 * 1024 * 1024) { toast('Nội dung quá lớn (giới hạn 15 MB).'); return false; }
  const item = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    title: String(title || 'Truyện chưa đặt tên').trim().slice(0, 160),
    content: clean,
    source: source || 'paste',
    ...(sourceUrl ? { sourceUrl } : {}),
    createdAt: new Date().toISOString(),
    progress: 0
  };
  return storeNewStories([item]);
}

async function storeNewStories(items){
  stopSpeech(false);
  if(!await commitChange([...items,...state.library])){
    if(state.activeView!=='add')$('addStatus').textContent='Chưa lưu được. Nhấn Lưu để thử lại.';
    $('addStatus').classList.add('failed');
    return false;
  }
  state.failedDraft=false;state.pendingFile=null;clearWebPreview();
  $('storyTitle').value='';$('pastedText').value='';$('storyUrl').value='';
  $('fileName').textContent='Chưa chọn tệp truyện';$('textSample').textContent='';
  $('fileImportOptions').hidden=true;$('fileImportMode').value='new';$('storyTitleGroup').hidden=false;
  $('saveStory').textContent='Lưu vào thư viện';$('saveStory').disabled=false;
  const message=items.length>1?'Đã lưu '+items.length+' phần truyện.':'Đã lưu truyện vào máy tính.';
  $('addStatus').textContent=message;$('addStatus').classList.remove('failed');
  openStory(items[0].id,true);toast(message);return true;
}

function addStoriesFromTxt(title, content) {
  const clean = applyReplacementRules(String(content || ''));
  if (clean.trim().length < 2) { toast('Nội dung truyện đang trống.'); return false; }
  const parts = ImportUtils.splitIntoStoryParts(clean);
  if (parts.length <= 1) return addStory(title, content, 'file');
  if (parts.some(part => part.content.length > 15 * 1024 * 1024)) {
    toast('Một phần truyện vượt giới hạn 15 MB. Hãy kiểm tra lại file TXT.');
    return false;
  }

  const baseTitle = String(title || 'Truyện chưa đặt tên').trim().slice(0, 135);
  const partLabel = index => `Phần ${String(index + 1).padStart(2, '0')}`;
  const summary = `File TXT có ${ImportUtils.countWords(clean).toLocaleString('vi-VN')} từ.\n\nỨng dụng sẽ tạo ${parts.length} truyện riêng:\n${parts.map((part, index) => `${partLabel(index)}: ${part.words.toLocaleString('vi-VN')} từ`).join('\n')}\n\nNội dung vẫn theo đúng thứ tự; ưu tiên không cắt giữa chương. File TXT gốc không bị thay đổi.\n\nTiếp tục?`;
  if (!confirm(summary)) return false;

  const groupId = `split-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const createdAt = new Date().toISOString();
  const items = parts.map((part, index) => ({
    id: `${Date.now()}-${index}-${Math.random().toString(16).slice(2, 8)}`,
    title: `${baseTitle} - ${partLabel(index)}`,
    content: part.content,
    source: 'file-split',
    sourceTitle: String(title || 'Truyện chưa đặt tên').trim(),
    splitGroupId: groupId,
    splitPartIndex: index,
    splitPartCount: parts.length,
    createdAt,
    progress: 0
  }));

  return storeNewStories(items);
}

let webRequestGeneration = 0;
function updateWebSourceHint() {
  let host = '', path = '';
  try { const u = new URL($('storyUrl').value.trim()); host = u.hostname.toLowerCase().replace(/^www\./,''); path = u.pathname.replace(/\/+$/,''); } catch {}
  $('webSourceHint').textContent = host === 'dichtienghoa.net'
    ? (!path || /^\/truyen\/\d+$/.test(path) ? 'Dịch Tiếng Hoa: mở chương cụ thể, không dùng link trang chủ hoặc mục lục.' : 'Dịch Tiếng Hoa: ưu tiên hai cụm điều hướng, sau đó nhận diện vùng chương.')
    : host === 'sangtacviet.com'
      ? 'Sáng Tác Việt: dùng URL chương cụ thể. Nếu không lấy được, dán phần văn bản đã sao chép bên dưới.'
      : 'Dán đường dẫn một chương truyện.';
}

function clearWebPreview() {
  webRequestGeneration++;
  const previousTitle = state.pendingUrl?.title;
  state.pendingUrl = null;
  if (previousTitle && $('storyTitle').value === previousTitle) $('storyTitle').value = '';
  $('webPreview').value = '';
  $('webPreviewInfo').textContent = '';
  $('webPreviewGroup').hidden = true;
  updateWebSourceHint();
  if (currentSource() === 'url') {
    $('addStatus').textContent = 'Nhập đường dẫn rồi lấy nội dung để xem trước.';
  }
}

function currentSource() {
  return document.querySelector('.source-tab.active')?.dataset.source || 'file';
}

function setSource(source) {
  if (currentSource() === 'url' && source !== 'url') clearWebPreview();
  document.querySelectorAll('.source-tab').forEach(button => button.classList.toggle('active', button.dataset.source === source));
  document.querySelectorAll('.source-pane').forEach(pane => pane.classList.toggle('active', pane.id === `source-${source}`));
  if ($('fileImportOptions')) refreshFileImportOptions();
  if($('singleFooter'))$('singleFooter').hidden=source==='book';
  if(source==='book')$('storyTitleGroup').hidden=true;
}

function exitFocusMode() {
  $('appShell').classList.remove('focus');
}

function enterFocusMode() {
  $('appShell').classList.add('focus');
}

async function init() {
  window.audioAPI.appVersion?.().then(v=>document.querySelectorAll('[data-version]').forEach(el=>el.textContent=v)).catch(()=>{});
  try {
    const saved = await window.audioAPI.loadLibrary();
    if (Array.isArray(saved.library)) state.library = saved.library.filter(item => item && typeof item.content === 'string' && typeof item.title === 'string');
    if (saved.settings && typeof saved.settings === 'object') state.settings = { ...state.settings, ...saved.settings };
    libraryReady = true;
    if(saved.progressWarning)toast('Không đọc được mốc nghe mới nhất. Đang dùng mốc trong thư viện.');
    if (saved.recovered) alert('Đã phục hồi thư viện từ bản dự phòng. Bản dữ liệu bị lỗi sẽ được giữ riêng khi lưu.');
  } catch (error) {
    libraryReady=false;
    await initRecovery(error);
    return;
  }
  // Adopt the new voice once on upgrade, then respect later engine choices.
  if(!state.settings.offlineVoice){
    const status=await window.audioAPI.offlineStatus().catch(()=>null);
    if(status?.installed)state.settings.engine='piper';
  }
  state.settings.offlineVoice=VietnameseVoices.pick(state.settings.offlineVoice).key;
  state.settings.rate = Math.min(2.5, Math.max(0.6, Number(state.settings.rate) || 1));
  if (!Array.isArray(state.settings.replacementRules)) state.settings.replacementRules = [];
  state.settings.replacementRules=state.settings.replacementRules.filter(r=>typeof r?.from==='string' && r.from);
  state.playQueue = PlayerUtils.normalizeQueue(state.settings.playQueue, state.library);
  state.settings.playQueue = state.playQueue.map(item => ({ ...item }));
  applyTheme();
  renderReplacementRules();
  $('autoNextChapter').checked = state.settings.autoNextChapter !== false;
  renderLibrary();
  renderPlayQueue();
  loadVoices();
  if (synth) synth.addEventListener('voiceschanged', loadVoices);
  try { const status = await window.audioAPI.getTtsStatus(); $('googleKeyStatus').textContent = status.configured ? `Đã kết nối Google Cloud · Project: ${status.projectId}.` : 'Chưa kết nối Google Cloud.'; if (status.projectId) $('googleProjectId').value = status.projectId; } catch (error) { $('googleKeyStatus').textContent = error.message; }

  document.querySelectorAll('.nav-btn').forEach(button => button.addEventListener('click', () => showView(button.dataset.view)));
  document.querySelectorAll('[data-go]').forEach(button => button.addEventListener('click', () => showView(button.dataset.go)));
  document.querySelectorAll('.source-tab').forEach(button => button.addEventListener('click', () => setSource(button.dataset.source)));
  $('tryOffline').addEventListener('click',tryOffline);
  $('chooseOffline').addEventListener('click',()=>{
    setEngine('piper');
    $('offlineReport').textContent='Đã chọn AI Việt. Mở truyện và bấm Phát để nghe.';
  });
  $('googleOptions').open=String(state.settings.engine).startsWith('google-');
  $('themeToggle').addEventListener('click', () => {
    state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark'; applyTheme(); scheduleSave();
  });
  $('themeSelect').addEventListener('change', event => { state.settings.theme = event.target.value; applyTheme(); scheduleSave(); });
  $('autoNextChapter').addEventListener('change', event => { state.settings.autoNextChapter = event.target.checked; scheduleSave(); });

  $('editorDialog').addEventListener('cancel',e=>{if(writing)e.preventDefault();else closeTextEditor();});
  $('editAllStory').addEventListener('click', () => openTextEditor('full'));
  $('openReplace').addEventListener('click', () => openTextEditor('replace'));
  $('undoEdit').addEventListener('click', undoStoryEdit);
  $('closeEditor').addEventListener('click', closeTextEditor);
  $('cancelEditor').addEventListener('click', closeTextEditor);
  $('saveEditorText').addEventListener('click', saveTextEditor);
  $('applyReplacement').addEventListener('click', applyFindReplace);
  $('replaceFind').addEventListener('input', updateReplacePreview);
  $('editorScope').addEventListener('change', updateReplacePreview);
  $('addReplacementRule').addEventListener('click', () => {
    const from = $('replacementFrom').value;
    const to = $('replacementTo').value;
    if (!from.trim()) { toast('Nhập từ/cụm từ cần thay.'); return; }
    if (state.ruleEditIndex !== null && state.settings.replacementRules[state.ruleEditIndex]) {
      state.settings.replacementRules[state.ruleEditIndex] = { ...state.settings.replacementRules[state.ruleEditIndex], from, to };
      state.ruleEditIndex = null;
      toast('Đã cập nhật quy tắc thay thế.');
    } else {
      state.settings.replacementRules.push({ id: `${Date.now()}-${Math.random().toString(16).slice(2, 7)}`, from, to, enabled: true });
      toast('Đã thêm quy tắc cho truyện mới.');
    }
    $('replacementFrom').value = ''; $('replacementTo').value = ''; $('addReplacementRule').textContent = '＋ Thêm quy tắc';
    renderReplacementRules(); scheduleSave();
  });
  $('applyRulesCurrentStory').addEventListener('click', applyRulesToCurrentStory);
  await initRecovery(null);
  if(window.audioAPI.books && typeof initBookUI==='function')bookUI=initBookUI();
  $('clearHistory').addEventListener('click',clearHistory);
  $('exportSelected').addEventListener('click', async () => {
    const wantZip = $('exportZipOption').checked;
    const wantTxt = $('exportTxtOption').checked;
    if (!wantZip && !wantTxt) { toast('Hãy chọn ít nhất một định dạng xuất.'); return; }
    $('exportSelected').disabled = true;
    $('backupStatus').textContent = 'Đang chuẩn bị dữ liệu xuất...';
    const completed = [];
    const canceled = [];
    try {
      await flushLibrary();
      if (wantZip) {
        $('backupStatus').textContent = 'Chọn nơi lưu file ZIP...';
        const zipResult = await window.audioAPI.exportBackupZip();
        if (zipResult.canceled) canceled.push('ZIP');
        else completed.push(`ZIP: ${zipResult.stories} truyện, ${(zipResult.bytes / 1024 / 1024).toFixed(2)} MB`);
      }
      if (wantTxt) {
        $('backupStatus').textContent = 'Chọn thư mục lưu file TXT...';
        const txtResult = await window.audioAPI.exportTextFiles($('txtExportMode').value);
        if (txtResult.canceled) canceled.push('TXT');
        else completed.push(`TXT: ${txtResult.mode === 'combined' ? '1 file gộp' : `${txtResult.files} file riêng`} · ${txtResult.stories} truyện`);
      }
      const summary = [...completed, ...canceled.map(item => `${item}: đã hủy`)].join(' | ');
      $('backupStatus').textContent = summary || 'Chưa có định dạng nào được xuất.';
      if (completed.length) toast(`Đã xuất dữ liệu: ${completed.join(' · ')}`);
    } catch (error) {
      $('backupStatus').textContent = error.message;
      toast(error.message);
    } finally { $('exportSelected').disabled = false; }
  });

  $('searchInput').addEventListener('input', renderLibrary);
  $('chapterSearchInput').addEventListener('input', renderChapterBrowser);
  $('clearPlayQueue').addEventListener('click', clearPlayQueue);
  $('continueSavedPosition').addEventListener('click', continueFromSavedPosition);
  $('sleepTimerSelect').addEventListener('change', event => setSleepTimer(event.target.value));
  let fileRequest=0;
  async function selectFile(again=false){
    const request=++fileRequest;
    $('saveStory').disabled=true;
    try{
      const result=await window.audioAPI.openTextFile(again?$('fileEncoding').value:'auto',again);
      if(request!==fileRequest || !result)return;
      if(!again)$('fileEncoding').value='auto';
      state.pendingFile=result;
      $('fileName').textContent=result.name;
      $('storyTitle').value=again?$('storyTitle').value:result.name;
      $('textSample').textContent=result.error||result.content.slice(0,900);
      $('textPreviewLabel').textContent=result.error?'Chọn lại bảng mã để tiếp tục':'Kiểm tra chữ · '+result.encoding.toUpperCase();
      $('textPreview').open=true;
      $('addStatus').classList.toggle('failed',!!result.error);
      $('addStatus').textContent=result.error||'Đã đọc '+result.content.length.toLocaleString('vi-VN')+' ký tự. Kiểm tra dấu tiếng Việt trước khi lưu.';
    }catch(error){
      state.pendingFile=null;$('fileName').textContent='Chưa chọn tệp truyện';
      $('addStatus').textContent=error.message;toast(error.message);
    }finally{if(request===fileRequest)refreshFileImportOptions();}
  }
  $('chooseFile').addEventListener('click',()=>selectFile());
  $('fileEncoding').addEventListener('change',()=>selectFile(true));

  $('fileImportMode').addEventListener('change', refreshFileImportOptions);
  $('appendTargetStory').addEventListener('change', refreshFileImportOptions);
  $('duplicateChapterMode').addEventListener('change', refreshFileImportOptions);

  $('storyUrl').addEventListener('input', clearWebPreview);
  updateWebSourceHint();
  $('webSelector').addEventListener('input', clearWebPreview);
  $('webImportMode').addEventListener('change', () => {
    $('webSelectorGroup').hidden = $('webImportMode').value !== 'selector';
    clearWebPreview();
  });
  $('webManualPaste').addEventListener('click', () => {
    let url;
    try {
      url = new URL($('storyUrl').value.trim());
      if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw new Error();
      url.hash = '';
    } catch { toast('Nhập địa chỉ HTTP/HTTPS chương hợp lệ trước.'); return; }
    clearWebPreview();
    const title = $('storyTitle').value.trim() || 'Chương truyện – ' + url.hostname;
    if (!$('storyTitle').value.trim()) $('storyTitle').value = title;
    state.pendingUrl = { title, sourceUrl: url.toString(), method: 'manual' };
    $('webPreviewInfo').textContent = 'Nhập thủ công · ' + url.toString();
    $('webPreviewGroup').hidden = false;
    $('addStatus').textContent = 'Dán nội dung chương đã sao chép, kiểm tra và đặt tên trước khi lưu.';
    $('webPreview').focus();
  });
  $('fetchUrl').addEventListener('click', async () => {
    const url = $('storyUrl').value.trim();
    if (!url) { toast('Nhập địa chỉ website trước.'); return; }
    const mode = $('webImportMode').value, selector = $('webSelector').value.trim();
    if (mode === 'selector' && !selector) { toast('Nhập CSS selector vùng chương.'); return; }
    clearWebPreview();
    const request = webRequestGeneration;
    $('fetchUrl').disabled = true; $('fetchUrl').textContent = 'Đang tải...';
    $('addStatus').textContent = 'Đang lấy nội dung từ website...';
    try {
      const result = await window.audioAPI.importWebsite(url, { mode, selector });
      if (request !== webRequestGeneration) return;
      if (!result.content || result.content.length < 80) throw new Error('Không tìm thấy đủ văn bản có thể đọc trên trang này.');
      state.pendingUrl = result;
      if (!$('storyTitle').value.trim()) $('storyTitle').value = result.title;
      $('webPreview').value = result.content;
      $('webPreviewInfo').textContent = result.methodLabel + ' · ' + result.sourceUrl;
      $('webPreviewGroup').hidden = false;
      $('addStatus').textContent = 'Đã lấy ' + result.content.length.toLocaleString('vi-VN') + ' ký tự. Kiểm tra nội dung xem trước rồi lưu.';
      toast('Đã lấy nội dung website.');
    } catch (error) { if (request === webRequestGeneration) { $('addStatus').textContent = error.message; toast(error.message); } }
    finally { $('fetchUrl').disabled = false; $('fetchUrl').textContent = 'Lấy nội dung'; }
  });
  $('saveStory').addEventListener('click', () => {
    const source = currentSource();
    if (source === 'file' && $('fileImportMode').value === 'append') {
      return appendFileToExistingStory();
    }
    let content = '', title = $('storyTitle').value.trim(), origin = source;
    if (source === 'file') {
      if (!state.pendingFile) { toast('Hãy chọn tệp TXT trước.'); return; }
      content = state.pendingFile.content; title ||= state.pendingFile.name; origin = 'file';
      return addStoriesFromTxt(title,content);
    } else if (source === 'paste') {
      content = $('pastedText').value; origin = 'paste';
    } else {
      if (!state.pendingUrl) { toast('Hãy nhấn “Lấy nội dung” trước.'); return; }
      content = $('webPreview').value; title ||= state.pendingUrl.title; origin = 'url';
      if (!content.trim()) { toast('Chưa có nội dung chương để lưu.'); return; }
    }
    return addStory(title, content, origin, origin === 'url' ? state.pendingUrl?.sourceUrl : undefined);
  });

  $('playPause').addEventListener('click', togglePlayback);
  $('miniPlay').addEventListener('click', togglePlayback);
  $('back10').addEventListener('click', () => skipApprox(-10));
  $('forward30').addEventListener('click', () => skipApprox(30));
  $('previousChapter').addEventListener('click', () => jumpChapter(-1));
  $('nextChapter').addEventListener('click', () => jumpChapter(1));
  $('chapterSelect').addEventListener('change', event => {
    const index = Number(event.target.value);
    if (state.chapters[index]) openSelectedChapter(index);
  });
  $('progressSlider').addEventListener('input', event => {
    state.isSeeking = true;
    const story = activeStory(); if (!story) return;
    const pos = Math.round(Number(event.target.value) / 1000 * story.content.length);
    $('progressPercent').textContent = `${Math.round(pos / Math.max(story.content.length, 1) * 100)}%`;
  });
  $('progressSlider').addEventListener('change', event => {
    const story = activeStory(); state.isSeeking = false;
    if (story) seekTo(Math.round(Number(event.target.value) / 1000 * story.content.length));
  });
  $('rateSlider').addEventListener('input', event => {
    state.settings.rate = Number(event.target.value); $('rateValue').textContent = `${state.settings.rate.toFixed(1)}×`; scheduleSave();
    if (isOfflineAI() && state.cloudActive) state.cloudAudio.playbackRate=state.settings.rate;
    else if (state.isPlaying) speakFrom(state.position);
    else if (state.utterance || state.cloudActive) stopSpeech(false);
  });
  $('rateSlider').value = String(state.settings.rate);
  $('rateValue').textContent = `${Number(state.settings.rate).toFixed(1)}×`;
  const changeVoice = value => {
    stopPreview();
    if (isOfflineAI()) state.settings.offlineVoice=VietnameseVoices.pick(value).key;
    else if (state.settings.engine === 'windows') state.settings.voiceURI = value;
    else state.settings.googleVoice = value || (state.settings.engine === 'google-ai' ? 'vi-VN-Chirp3-HD-Aoede' : 'vi-VN-Standard-A');
    $('voiceSelect').value = value; $('settingsVoice').value = value; scheduleSave();
    if (state.isPlaying) speakFrom(state.position);
    else if (state.utterance || state.cloudActive) stopSpeech(false);
  };
  $('voiceSelect').addEventListener('change', event => changeVoice(event.target.value));
  $('settingsVoice').addEventListener('change', event => changeVoice(event.target.value));
  $('engineSelect').addEventListener('change', event => setEngine(event.target.value));
  $('settingsEngine').addEventListener('change', event => setEngine(event.target.value));

  $('connectGoogle').addEventListener('click', async () => {
    const clientId = $('googleClientId').value.trim();
    const projectId = $('googleProjectId').value.trim();
    if (!clientId || !projectId) { toast('Nhập OAuth Client ID và Project ID trước.'); return; }
    $('connectGoogle').disabled = true; $('googleKeyStatus').textContent = 'Đang mở trình duyệt để đăng nhập Google...';
    try {
      await window.audioAPI.connectGoogle({ clientId, projectId });
      $('googleKeyStatus').textContent = `Đã kết nối Google Cloud · Project: ${projectId}.`;
      toast('Đã kết nối tài khoản Google.');
    } catch (error) { $('googleKeyStatus').textContent = error.message; toast(error.message); }
    finally { $('connectGoogle').disabled = false; }
  });
  $('testGoogleKey').addEventListener('click', async () => {
    $('testGoogleKey').disabled = true; $('googleKeyStatus').textContent = 'Đang kiểm tra kết nối Google Cloud...';
    try {
      const engine=state.settings.engine==='google-ai'?'google-ai':'google-standard';
      const voice=state.settings.googleVoice||'';
      const result=await window.audioAPI.testTtsKey({engine,voice:engine==='google-ai'||voice.includes('Standard')?voice:undefined});
      $('googleKeyStatus').textContent='Đã kết nối Google Cloud và thử '+result.voice+'.';
      toast('Kết nối Google Cloud thành công.');
    } catch (error) { $('googleKeyStatus').textContent = error.message; toast(error.message); }
    finally { $('testGoogleKey').disabled = false; }
  });
  $('clearGoogleKey').addEventListener('click', async () => {
    try { await window.audioAPI.clearTtsKey(); $('googleKeyStatus').textContent = 'Đã ngắt kết nối Google và xóa thông tin xác thực khỏi máy này.'; toast('Đã ngắt kết nối Google.'); }
    catch (error) { toast(error.message); }
  });
  $('focusMode').addEventListener('click', enterFocusMode);
  $('exitFocus').addEventListener('click', exitFocusMode);
  $('backLibrary').addEventListener('click', () => { renderChapterBrowser(); showView('chapters'); });
  $('chaptersBackLibrary').addEventListener('click', () => showView('library'));
  $('clearLibrary').addEventListener('click', async () => {
    if (!state.library.length) { toast('Thư viện hiện đang trống.'); return; }
    if (!confirm('Xóa toàn bộ truyện và tiến độ đã lưu trên máy này? Thao tác này không thể hoàn tác.')) return;
    stopSpeech(false); clearChapterTimer(); clearSleepTimer(); state.awaitingQueue = false;
    if(!await commitChange([],[]))return;
    state.activeId = null; state.position = 0; state.chapters = []; state.selectedChapterIndex = 0; state.playQueue = []; state.settings.playQueue = [];
    renderLibrary(); renderChapterBrowser(); renderPlayQueue();
    resetDisplay();
    $('nowTitle').textContent = 'Chưa chọn truyện'; $('readingTitle').textContent = 'Chưa chọn truyện'; $('miniTitle').textContent = 'Chưa phát truyện';
    paragraphList=[]; highlighted=null;
    $('readingContent').innerHTML = '<div class="reading-placeholder"><span>♫</span><p>Nội dung truyện sẽ hiển thị tại đây.</p></div>';
    toast('Đã xóa thư viện.');
  });

  window.addEventListener('beforeunload', () => { if (synth) synth.cancel(); });
  document.addEventListener('keydown', event => {
    if(writing || restoring || $('editorDialog').open)return;
    if (event.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(document.activeElement.tagName)) {
      event.preventDefault(); togglePlayback();
    }
    if (event.key === 'Escape') exitFocusMode();
  });
  if (state.library.length) {
    const recent = state.library.find(item => item.id===state.settings.lastPlayedId)
      || state.library.filter(item=>item.progress>0).sort((a,b)=>(b.lastPlayedAt||0)-(a.lastPlayedAt||0))[0] || state.library[0];
    openStory(recent.id, false);
  }
}

init();
