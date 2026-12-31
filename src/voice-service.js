'use strict';
const profiles=require('./voice-options');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const fail = 'Không khởi động được AI ngoại tuyến. Hãy đóng bớt ứng dụng hoặc chuyển sang giọng Windows.';
function memory() {
  return {freeMiB:Math.floor(os.freemem()/1048576),totalMiB:Math.round(os.totalmem()/1048576)};
}
function normalizedText(text) {
  if (typeof text !== 'string' || text.length > 280) throw Error('Đoạn đọc vượt giới hạn.');
  const result=text.normalize('NFC').replace(/[\u200b-\u200f\ufeff]/gu,' ')
    .replace(/[“”«»„‘’"…–—•*_~|<>{}()[\]「」【】]+/gu,' ')
    .replace(/[\x00-\x1f\s]+/g,' ').trim();
  if (!/[\p{L}\p{N}]/u.test(result)) throw Error('Không có chữ để đọc.');
  return result;
}
function createVoiceService(dir, fork, {idle=25000,timeout=45000}={}) {
  let worker=null, active=null, waiting=null, seq=0, idleTimer;
  const installed=()=>['voice-worker.js','model.onnx','tokens.txt','lexicon-vi.txt','vietnamese_tn.fst']
    .every(file=>fs.existsSync(path.join(dir,file)));
  function stop(error=Error('Đã dừng giọng ngoại tuyến.')) {
    clearTimeout(idleTimer);
    const old=worker;
    worker=null;
    for(const item of [active,waiting]) {
      if (item) { clearTimeout(item.timer); item.reject(error); }
    }
    active=waiting=null;
    if (old) { try { old.kill(); } catch {} }
  }
  function pump() {
    if (active || !waiting) return;
    clearTimeout(idleTimer);
    active=waiting;
    waiting=null;
    try {
      if (!worker) {
        if (!installed()) throw Error('Thiếu bộ giọng Việt. Hãy dùng bộ cài có kèm giọng AI.');
        const child=fork(path.join(dir,'voice-worker.js'),[],{cwd:dir, serviceName:'Truyen Audio - Piper VN'});
        worker=child;
        const lost=()=>{ if (worker===child) stop(Error(fail)); };
        child.on('exit',lost);
        child.on('error',lost);
        child.on('message',msg=>{
          if (worker!==child || !active || msg?.id!==active.id) return;
          clearTimeout(active.timer);
          if (msg.error || !msg.result?.wav?.byteLength) {
            if (process.env.TA_VOICE_QA==='1') console.error('Voice QA:',msg.error);
            return stop(Error(fail));
          }
          const done=active;
          active=null;
          done.resolve({...msg.result,...memory()});
          if (waiting) pump();
          else idleTimer=setTimeout(()=>stop(),idle);
        });
      }
      active.timer=setTimeout(()=>stop(Error('AI đọc quá chậm. Hãy đóng bớt ứng dụng rồi thử lại.')),timeout);
      worker.postMessage({id:active.id,text:active.text,profile:active.profile});
    } catch (e) {stop(e);}
  }
  async function speak(text, profile) {
    const value=normalizedText(text);
    return new Promise((resolve,reject)=>{
      // On rapid seeks, only the newest not-yet-started request matters.
      if(waiting) waiting.reject(Error('Đã thay đổi vị trí đọc.'));
      waiting={text:value,profile:profiles.pick(profile).key,resolve,reject,id:++seq};
      pump();
    });
  }
  return {speak,stop,status:()=>({...memory(),installed:installed(),loaded:!!worker})};
}
module.exports={createVoiceService,normalizedText};
