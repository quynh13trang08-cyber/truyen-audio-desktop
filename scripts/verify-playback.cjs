'use strict';
// Run inside the real app window. No fixtures replace the CPU model or the player.
async function verifyPlayback() {
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const until=async(ok,why,limit=45000)=>{
    const deadline=Date.now()+limit;
    while(Date.now()<deadline){if(ok())return;await wait(80);}
    throw Error(why+' index='+state.chunkIndex+' '+document.getElementById('toast').textContent+' '+document.getElementById('offlineNow').textContent);
  };
  await until(()=>typeof libraryReady!=='undefined' && libraryReady && document.getElementById('voiceSelect').options.length>=5,'startup');
  const before=await window.audioAPI.offlineStatus();
  if(!before.installed || before.loaded)throw Error('Voice missing or loaded too early');
  if(state.settings.engine!=='piper' || state.settings.offlineVoice!=='lan-bright')throw Error('Wrong default');
  const sample='Nắng lên trên vòm lá. Ngoài hiên có tiếng chim hót. Chúng mình cùng nghe nhé.';
  const r=await window.audioAPI.offlineRead(sample,state.settings.offlineVoice);
  if(!(r.duration>1 && r.wav.byteLength>44100 && String.fromCharCode(...r.wav.slice(0,4))==='RIFF'))throw Error('bad audio');
  const voices=[];
  for(const profile of VietnameseVoices.choices){
    const v=await window.audioAPI.offlineRead('Xin chào, hôm nay trời thật trong xanh.',profile.key);
    if(v.profile!==profile.key || v.duration<0.45 || v.wav.byteLength<18000)throw Error('bad profile '+profile.key);
    voices.push([v.profile,Math.round(v.duration*100)/100]);
  }
  const sampleBook='Chương 1: Ngày mưa\nChiều nay, trời bỗng đổ mưa.\n“Em về rồi à?” Anh mỉm cười.\n***\nNgoài sân, tiếng mưa rơi tí tách trên những chiếc lá xanh.\n\nChương 2: Bình minh\nMột ngày mới bắt đầu. Nắng xuyên qua kẽ lá.\nCô gái khẽ cười rồi bước ra đường.';
  await addStory('Đọc liên tục',sampleBook,'paste');
  openSelectedChapter(0);
  let seen=new Set(),completed=[],preloads=0,simulateLow=false,missEnded=false;
  const play=offline.playClip, load=offline.load,preload=offline.preload;
  offline.load=async(...args)=>{
    const result=await load(...args);
    return simulateLow?{...result,freeMiB:90}:result;
  };
  offline.preload=(...args)=>{preloads++;return preload(...args);};
  offline.playClip=(audio,clip,rate,handlers)=>{
    const index=state.chunkIndex;
    audio.addEventListener('playing',()=>seen.add(index));
    const ready=play(audio,clip,rate,{...handlers,ended:()=>{completed.push(index);handlers.ended();}});
    if(missEnded && index===0)audio.onended=null;
    return ready;
  };
  const count=offlineChunks(sampleBook,chapterBoundaries()).length;
  if(count!==9 || state.chapters.length!==2)throw Error('invalid fixture '+count);
  document.getElementById('playPause').click();
  await until(()=>completed.length===count && !state.isPlaying,'Stopped mid-story');
  if(seen.size!==count || completed.some((x,i)=>x!==i) || state.position!==sampleBook.length || state.selectedChapterIndex!==1)throw Error('Replay, skipped text or bad progress');
  const continuous={starts:seen.size,completed,chapters:state.chapters.length,position:state.position,preloads};
  simulateLow=true;missEnded=true;seen=new Set();completed=[];preloads=0;
  state.settings.rate=1.7;
  openSelectedChapter(0);
  setSleepTimer('chapter');
  document.getElementById('playPause').click();
  await until(()=>state.cloudAudio.currentTime>0 && state.isPlaying && !state.cloudPending,'Playback failed');
  togglePlayback();
  if(state.isPlaying || !state.cloudAudio.paused)throw Error('Pause failed');
  await wait(450);
  togglePlayback();
  await until(()=>state.isPlaying,'Resume failed');
  await until(()=>!state.isPlaying && completed.length===5,'Low memory or delayed event');
  if(preloads!==0 || state.position!==state.chapters[1].start || seen.size!==5)throw Error('Wrong chapter end or buffering');
  stopSpeech(false);
  setEngine('windows');
  await wait(100);
  if((await window.audioAPI.offlineStatus()).loaded)throw Error('Not released');
  return {seconds:r.duration,generateMs:r.elapsedMs,loadMs:r.loadMs,workerMiB:r.rssMiB,
    voices,continuous,lowMemoryCompleted:completed.length,missedEndedRecovered:true,playPauseResume:true,released:true};
}
module.exports=verifyPlayback;
