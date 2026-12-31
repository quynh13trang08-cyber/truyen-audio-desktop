'use strict';

// One utterance at a time. Preserve the original character positions, including
// whitespace between sentences, so that chapter / queue / sleep boundaries agree.
function offlineChunks(text, boundaries=[], limit=136) {
  const result=[];
  let start=0;
  for(let k=0;k<=boundaries.length;k++){
    const end=k<boundaries.length?boundaries[k]:text.length;
    const first=result.length;
    let pending=start;
    while(start<end) {
      const max=Math.min(start+limit,end);
      const span=text.slice(start,max);
      const stop=/(?:[.?!…。！？]+[”’"»)]*(?=\s|$)|\n+)/u.exec(span);
      let cut=max;
      if(stop) cut=start+stop.index+stop[0].length;
      else if(max<end) {
        const comma=Math.max(span.lastIndexOf(', '),span.lastIndexOf('; '));
        const i=comma>=limit/2 ? comma : span.lastIndexOf(' ');
        if(i>0) cut=start+i+1;
        else if(/[\uD800-\uDBFF]/.test(span.at(-1))) cut--;
      }
      while(cut<end && /\s/u.test(text[cut])) cut++;
      const body=text.slice(start,cut);
      if(/[\p{L}\p{N}]/u.test(body)){
        result.push({start:pending,text:text.slice(pending,cut)});
        pending=cut;
      }
      start=cut;
    }
    if(result.length>first && pending<end){
      const tail=result.at(-1);
      tail.text=text.slice(tail.start,end);
    }
  }
  return result;
}

function voiceText(value) {
  return value.trim().replace(/^[^\p{L}\p{N}]+/u,'')
    .replace(/([.!?…])[\s.!?…*_~=–—-]+$/u,'$1')
    .replace(/\s+/gu,' ').trim();
}

// Keep one look-ahead and one object URL. Only the current clip may advance.
function createOfflinePlayer(api) {
  let next=null,url=null,current=null;
  function detach() {
    if(current){
      clearTimeout(current.timer);
      const a=current.audio;
      a.onended=a.onerror=a.ontimeupdate=null;
      current=null;
      a.pause();
      a.removeAttribute('src');
      a.load();
    }
    if(url) URL.revokeObjectURL(url);
    url=null;
  }
  function clear(release=false) {
    next=null;
    detach();
    if(release) api.releaseOffline().catch(()=>{});
  }
  function matches(item,session,index,text,profile){
    return item && item.session===session && item.index===index && item.text===text && item.profile===profile;
  }
  function preload(session,index,text,profile) {
    if(matches(next,session,index,text,profile)) return;
    next={session,index,text,profile,promise:api.offlineRead(text,profile).catch(()=>null)};
  }
  async function load(session,index,text,profile) {
    const item=next;
    next=null;
    if(matches(item,session,index,text,profile)){
      const audio=await item.promise;
      if(audio) return audio;
    }
    return api.offlineRead(text,profile);
  }
  function source(result) {
    detach();
    url=URL.createObjectURL(new Blob([result.wav],{type:'audio/wav'}));
    return url;
  }
  function playClip(audio,result,rate,{progress,ended,failed,playing}) {
    // Fresh audio element for each clip. Events from a discarded element cannot
    // report progress or completion for a later clip.
    const src=source(result);
    const clip=current={audio,timer:null,last:0,changed:Date.now()};
    function finish(error){
      if(current!==clip)return;
      detach();
      if(error) failed(error);
      else ended();
    }
    function check(){
      if(current!==clip)return;
      const t=audio.currentTime;
      const atEnd=Number.isFinite(audio.duration) && audio.duration>0 && t>=audio.duration-0.005;
      if(playing() && (audio.ended || atEnd)) return finish();
      if(!playing() || t!==clip.last){
        clip.changed=Date.now();
        clip.last=t;
      } else if(Date.now()-clip.changed>6000){
        return finish(Error('Âm thanh bị kẹt.'));
      }
      clip.timer=setTimeout(check,400);
    }
    audio.onended=()=>finish();
    audio.onerror=()=>finish(Error('Không phát được đoạn âm thanh.'));
    audio.ontimeupdate=()=>{
      if(current===clip && audio.duration>0 && Number.isFinite(audio.duration))
        progress(audio.currentTime/audio.duration);
    };
    audio.src=src;
    audio.playbackRate=rate;
    clip.timer=setTimeout(check,400);
    return audio.play().catch(e=>{if(current===clip && playing())finish(e);});
  }
  return {load,preload,source,detach,clear,playClip};
}
if(typeof module!=='undefined')module.exports={createOfflinePlayer,offlineChunks,voiceText};
