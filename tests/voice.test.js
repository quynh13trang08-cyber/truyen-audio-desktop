'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const {encodeWav}=require('../src/voice-worker');
const {createVoiceService,normalizedText}=require('../src/voice-service');
const {createOfflinePlayer}=require('../src/offline-player');
const wait=ms=>new Promise(r=>setTimeout(r,ms));

test('Piper PCM is finite, mono, clipped and non-silent',()=>{
  const wav=encodeWav(new Float32Array([-2,0,1.3]),22050);
  assert.equal(wav.toString('ascii',0,4),'RIFF');
  assert.equal(wav.readInt16LE(44),-32768);
  assert.equal(wav.readInt16LE(48),32767);
  assert.equal(wav.readUInt32LE(24),22050);
  assert.equal(wav.readUInt16LE(22),1);
  assert.throws(()=>encodeWav([NaN],22050));
  assert.throws(()=>encodeWav([0,0],22050));
});
test('offline input stays bounded and Vietnamese is NFC',()=>{
  assert.equal(normalizedText('  Ho\u0300a\n  Bi\u0300nh '),'Hòa Bình');
  for(const x of ['   ',1,'x'.repeat(281)]) assert.throws(()=>normalizedText(x));
});
function harness(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'voice-'));
  for (const f of ['voice-worker.js','model.onnx','tokens.txt','vietnamese_tn.fst','lexicon-vi.txt']) fs.writeFileSync(path.join(dir,f),'');
  const calls=[],kids=[];
  const service=createVoiceService(dir,()=>{
    const w=new EventEmitter();kids.push(w);
    w.postMessage=m=>calls.push(m);
    w.kill=()=>{w.killed=true;};
    return w;
  },{idle:25,timeout:200});
  t.after(()=>{service.stop();fs.rmSync(dir,{recursive:true,force:true});});
  function finish(){kids.at(-1).emit('message',{id:calls.at(-1).id,result:{wav:new Uint8Array(90)}});}
  return {service,kids,calls,finish};
}
test('one worker, last pending seek wins and idle frees it',async t=>{
  const {service,kids,calls,finish}=harness(t);
  assert.equal(service.status().loaded,false);
  const a=service.speak('Một');
  const b=assert.rejects(service.speak('Hai'));
  const c=service.speak('Ba');
  assert.equal(calls.length,1);finish();await a;await b;
  assert.equal(calls[1].text,'Ba');finish();await c;
  assert.equal(kids.length,1);await wait(60);assert.ok(kids[0].killed);
});
test('worker failure does not poison next session',async t=>{
  const {service,kids,finish}=harness(t);
  const lost=assert.rejects(service.speak('Thử lại'));kids[0].emit('exit',1);await lost;
  const next=service.speak('Nắng mới');finish();await next;
  service.stop();assert.equal(service.status().loaded,false);
});
test('one buffered segment, never reused across positions or sessions',async()=>{
  let n=0;
  const p=createOfflinePlayer({offlineRead:async()=>++n});
  p.preload(1,3,'Tối qua');assert.equal(await p.load(1,3,'Tối qua'),1);
  p.preload(1,4,'Hôm nay');assert.equal(await p.load(2,4,'Hôm nay'),3);
  p.preload(2,5,'Ngày mai');p.clear();assert.equal(await p.load(2,5,'Ngày mai'),5);
});
