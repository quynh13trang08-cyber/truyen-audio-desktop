'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_CHARS = 80 * 1024 * 1024;
const MAX_BYTES = 256 * 1024 * 1024;
function validateLibrary(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.library) ||
      data.library.some(s => !s || typeof s.title !== 'string' || typeof s.content !== 'string')) {
    throw new Error('Dữ liệu thư viện không hợp lệ.');
  }
  const ids=new Set();
  const library=data.library.map(original=>{
    let s=original;
    if(typeof s.id!=='string'||!s.id||ids.has(s.id))s={...s,id:crypto.randomUUID()};
    ids.add(s.id);
    if(s.editHistory!==undefined && (!Array.isArray(s.editHistory)||s.editHistory.some(h=>typeof h?.content!=='string')))throw Error('Dữ liệu lịch sử không hợp lệ.');
    return s;
  });
  return { library, settings: data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings) ? data.settings : {} };
}
async function atomicWrite(file, data) {
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  try {
    const handle = await fs.open(temp, 'wx');
    try { await handle.writeFile(data); await handle.sync(); } finally { await handle.close(); }
    await fs.rename(temp, file);
  } finally { await fs.rm(temp, { force: true }).catch(() => {}); }
}

function mergeLibraries(current, incoming) {
  const library=current.library.slice();
  const ids=new Set(library.map(s=>s.id));
  const groups=new Set(library.map(s=>s.splitGroupId).filter(Boolean));
  const mapping=new Map();
  for(const original of incoming.library){
    if(library.some(s=>s.title===original.title && s.content===original.content))continue;
    const item={...original};
    if(!item.id || ids.has(item.id))item.id=crypto.randomUUID();
    ids.add(item.id);
    if(item.splitGroupId && groups.has(item.splitGroupId)){
      if(!mapping.has(item.splitGroupId))mapping.set(item.splitGroupId,crypto.randomUUID());
      item.splitGroupId=mapping.get(item.splitGroupId);
    }
    library.push(item);
  }
  return {library,settings:current.settings};
}

function createLibraryStore(file,{maxChars=MAX_CHARS,maxBytes=MAX_BYTES}={}){
  const backup=file+'.bak',progressFile=file+'.progress',directory=path.join(path.dirname(file),'recovery');
  let queue=Promise.resolve(), initialized=false, primaryValid=false, primaryMissing=false,revision=null;
  const run=fn=>{const task=queue.then(fn);queue=task.catch(()=>{});return task;};
  function encode(data){
    const raw=JSON.stringify(validateLibrary(data));
    if(raw.length>maxChars||Buffer.byteLength(raw)>maxBytes)throw Error('Thư viện quá lớn. Hãy dọn lịch sử hoặc xuất bớt truyện.');
    return raw;
  }
  async function read(candidate){
    if((await fs.stat(candidate)).size>maxBytes)throw Error('Thư viện vượt giới hạn an toàn.');
    return validateLibrary(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await fs.readFile(candidate))));
  }
  async function version(){
    const stat=await fs.stat(file,{bigint:true});
    return [stat.ino,stat.size,stat.mtimeNs].join('-');
  }
  async function applyProgress(data){
    try{
      if((await fs.stat(progressFile)).size>8*1024*1024)return;
      const p=JSON.parse(await fs.readFile(progressFile,'utf8'));
      if(!revision || p.revision!==revision || !Array.isArray(p.rows))return;
      const marks=new Map(p.rows.map(x=>[x.id,x]));
      for(const s of data.library){
        const mark=marks.get(s.id);
        if(!mark || !Number.isSafeInteger(mark.position)||mark.position<0||mark.position>s.content.length)continue;
        s.progress=mark.position;
        if(Number.isFinite(mark.time))s.lastPlayedAt=mark.time;
      }
      if(data.library.some(x=>x.id===p.lastPlayedId))data.settings.lastPlayedId=p.lastPlayedId;
    }catch(e){if(e.code!=='ENOENT')data.progressWarning=true;}
  }
  async function loadInternal(){
    revision=null;
    try{
      const data=await read(file);
      revision=await version();
      initialized=primaryValid=true;primaryMissing=false;
      await applyProgress(data);
      return data;
    }catch(primaryError){
      try{
        const data=await read(backup);
        initialized=true;primaryValid=false;primaryMissing=primaryError.code==='ENOENT';
        return {...data,recovered:true};
      }catch(backupError){
        if(primaryError.code==='ENOENT' && backupError.code==='ENOENT'){
          initialized=primaryMissing=true; primaryValid=false;
          return {library:[],settings:{}};
        }
        initialized=primaryValid=false;
        throw Error('Không thể đọc thư viện hoặc bản dự phòng. Các tệp gốc vẫn được giữ nguyên.');
      }
    }
  }
  async function saveInternal(data){
    if(!initialized)await loadInternal();
    const serialized=encode(data);
    await fs.mkdir(path.dirname(file),{recursive:true});
    if(primaryValid){
      const temp=backup+'.'+crypto.randomUUID()+'.tmp';
      try{
        await fs.copyFile(file,temp);
        await fs.rename(temp,backup);
      }finally{await fs.rm(temp,{force:true}).catch(()=>{});}
    }else if(!primaryMissing){
      await fs.copyFile(file,file+'.corrupt-'+crypto.randomUUID());
      primaryMissing=true;
    }
    await atomicWrite(file,serialized);
    initialized=primaryValid=true;primaryMissing=false;
    revision=await version().catch(()=>null);
    return true;
  }
  async function saveProgress({rows,lastPlayedId}){
    if(!primaryValid || !revision || !Array.isArray(rows))return false;
    const encoded=JSON.stringify({revision,rows,lastPlayedId});
    if(Buffer.byteLength(encoded)>8*1024*1024)return false;
    await atomicWrite(progressFile,encoded);
    return true;
  }
  async function snapshots(){
    try{
      return (await fs.readdir(directory)).filter(n=>/^before-[\dTZ-]+-[\da-f-]+\.json$/.test(n)).sort().reverse();
    }catch(e){if(e.code==='ENOENT')return [];throw e;}
  }
  async function readSnapshot(name){
    if(!(await snapshots()).includes(name))throw Error('Không tìm thấy bản trước khôi phục.');
    return read(path.join(directory,name));
  }
  async function restore(data,mode='replace'){
    if(!['merge','replace'].includes(mode))throw Error('Chọn cách khôi phục.');
    const checked=validateLibrary(data);
    let old;
    try{old=await loadInternal();}catch(e){if(mode==='merge')throw e;}
    const next=mode==='merge'?mergeLibraries(old,checked):checked;
    const serialized=encode(next);
    const tag=new Date().toISOString().replace(/[.:]/g,'-')+'-'+crypto.randomUUID();
    await fs.mkdir(directory,{recursive:true});
    if(old && (primaryValid||old.recovered)){
      await atomicWrite(path.join(directory,'before-'+tag+'.json'),JSON.stringify(validateLibrary(old)));
    }
    // Save all bytes before touching unreadable originals. A failed copy aborts the restore.
    if(!primaryValid){
      for(const src of [file,backup,progressFile]){
        try{await fs.copyFile(src,path.join(directory,'original-'+tag+'-'+path.basename(src)));}
        catch(e){if(e.code!=='ENOENT')throw e;}
      }
    }
    if(old && primaryValid)await atomicWrite(backup,JSON.stringify(validateLibrary(old)));
    await atomicWrite(file,serialized);
    primaryValid=initialized=true;primaryMissing=false;
    revision=await version().catch(()=>null);
    return {stories:next.library.length,mode};
  }
  return {load:()=>run(loadInternal),save:data=>run(()=>saveInternal(data)),
    saveProgress:data=>run(()=>saveProgress(data)),restore:(data,mode)=>run(()=>restore(data,mode)),
    snapshots:()=>run(snapshots),readSnapshot:name=>run(()=>readSnapshot(name))};
}
module.exports={createLibraryStore,validateLibrary,MAX_BYTES,atomicWrite,mergeLibraries};
