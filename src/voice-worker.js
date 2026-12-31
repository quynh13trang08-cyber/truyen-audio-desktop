'use strict';
// Standalone Electron utility process. One model, one CPU thread, no text or audio files.
const fs = require('node:fs');
const path = require('node:path');
const profiles=require('./voice-options');
let tts;

function encodeWav(samples, sampleRate) {
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 48000 ||
      !samples?.length || samples.length > 90 * sampleRate) {
    throw Error('Âm thanh trống hoặc quá dài. Hãy thử một đoạn ngắn hơn.');
  }
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length-8, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sampleRate, 24); b.writeUInt32LE(sampleRate*2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(b.length-44, 40);
  let peak=0;
  for (let i=0;i<samples.length;i++) {
    const n=Math.max(-32768,Math.min(32767,Math.round(samples[i]*32767)));
    if (!Number.isFinite(n)) throw Error('Dữ liệu giọng đọc lỗi.');
    peak=Math.max(peak,Math.abs(n));
    b.writeInt16LE(n,44+i*2);
  }
  if (peak < 3) throw Error('Đoạn này không tạo được lời đọc.');
  return b;
}
function generate(text, key) {
  const profile=profiles.pick(key);
  const started = Date.now();
  if (!tts) {
    const runtime = require('./lib/sherpa-onnx.js');
    runtime.setExternalBufferEnabled?.(false);
    for (const name of ['model.onnx','tokens.txt','lexicon-vi.txt','vietnamese_tn.fst']) {
      fs.accessSync(path.join(__dirname,name));
    }
    tts = new runtime.OfflineTts({
      model:{vits:{model:'./model.onnx',tokens:'./tokens.txt',lexicon:'./lexicon-vi.txt'},
             provider:'cpu',numThreads:1,debug:false},
      maxNumSentences:1,ruleFsts:'./vietnamese_tn.fst'
    });
  }
  if (tts.numSpeakers!==5) throw Error('Gói giọng chưa đúng phiên bản.');
  const ready = Date.now();
  // sherpa's native TTS checks this flag on each request, not the global default.
  // Electron requires an ArrayBuffer owned by its V8 isolate.
  const {samples,sampleRate} = tts.generate({text, enableExternalBuffer:false, generationConfig:{sid:profile.sid,speed:1/(profile.tone*profile.length),silenceScale:0.35}});
  // Light preset raises the female recording by one semitone. Compensate duration above.
  const outputRate=Math.round(sampleRate*profile.tone);
  const wav = encodeWav(samples,outputRate);
  return { wav: new Uint8Array(wav.buffer, wav.byteOffset, wav.length),
    profile:profile.key, duration: samples.length/outputRate, loadMs: ready-started, elapsedMs:Date.now()-ready,
    rssMiB:Math.round(process.memoryUsage().rss/1048576) };
}
if (process.parentPort) {
  process.parentPort.on('message', ({data})=>{
    try { process.parentPort.postMessage({id:data.id,result:generate(data.text,data.profile)}); }
    catch (e) {
      const error=process.env.TA_VOICE_QA==='1' ? String(e.stack||e).slice(0,1400) : true;
      process.parentPort.postMessage({id:data.id,error});
    }
  });
}
module.exports={encodeWav};
