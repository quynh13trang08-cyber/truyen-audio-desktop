'use strict';
// Launch the unpacked app code under the same version of Electron with a disposable profile.
const {app}=require('electron');
const path=require('node:path'), fs=require('node:fs');
const data=process.argv[2];
app.setPath('userData',data);
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
app.commandLine.appendSwitch('mute-audio');
app.disableHardwareAcceleration();
setTimeout(()=>{console.error('Timed out waiting for voice'); app.exit(2);},90000);
app.on('browser-window-created',(_e,win)=>{
  win.webContents.on('console-message',(_e,details)=>{
    if (details?.level==='error') console.error(details.message?.slice(0,280));
  });
  win.webContents.once('did-finish-load',async()=>{
    try {
      const stats=await win.webContents.executeJavaScript(`(async()=>{
        const wait=ms=>new Promise(r=>setTimeout(r,ms));
        const until=async(ok,why)=>{for(let i=0;i<400;i++){if(ok())return;await wait(100);}throw Error(why+' '+document.getElementById('toast').textContent+' '+document.getElementById('offlineNow').textContent);};
        await until(()=>typeof libraryReady!=='undefined' && libraryReady && document.getElementById('voiceSelect').options.length>0,'startup');
        await wait(500);
        const before=await window.audioAPI.offlineStatus();
        if(!before.installed || before.loaded)throw Error('Voice missing or loaded too early');
        const r=await window.audioAPI.offlineRead('Thành phố đã lên đèn. Giọng đọc này hoạt động ngay trên máy tính của bạn.');
        if(!(r.duration>1 && r.wav.byteLength>44100 && String.fromCharCode(...r.wav.slice(0,4))==='RIFF'))throw Error('bad audio');
        document.getElementById('chooseOffline').click();
        if(state.settings.engine!=='piper')throw Error('Offline engine was not selected');
        addStory('Mẫu thử','Chương 1: Đêm mưa.\\nNgoài trời, tiếng mưa rơi tí tách trên những chiếc lá xanh.\\n\\nChương 2: Bình minh.\\nMột ngày mới bắt đầu.','paste');
        openSelectedChapter(0);
        document.getElementById('playPause').click();
        await until(()=>state.cloudAudio.currentTime>0 && state.isPlaying && !state.cloudPending,'Playback failed');
        togglePlayback();
        if(state.isPlaying || !state.cloudAudio.paused)throw Error('Pause failed');
        const pos=state.position;
        togglePlayback();
        await until(()=>state.isPlaying,'Resume failed');
        stopSpeech(false);
        setEngine('windows');
        await wait(100);
        if((await window.audioAPI.offlineStatus()).loaded)throw Error('Not released');
        return {seconds:r.duration,generateMs:r.elapsedMs,loadMs:r.loadMs,workerMiB:r.rssMiB,pcmBytes:r.wav.byteLength,position:pos,playPauseResume:true,released:true};
      })()`,true);
      fs.writeFileSync(path.join(data,'qa-result.json'),JSON.stringify(stats));
      app.exit(0);
    } catch(err){console.error(err);app.exit(1);}
  });
});
require(path.resolve(__dirname,process.argv[3]==='source'?'../src/main.js':'../dist/win-unpacked/resources/app.asar/src/main.js'));
