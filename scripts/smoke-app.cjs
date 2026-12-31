'use strict';
// Launch the unpacked app code under the same version of Electron with a disposable profile.
const {app}=require('electron');
const path=require('node:path'), fs=require('node:fs');
const data=process.argv[2];
app.setPath('userData',data);
app.commandLine.appendSwitch('mute-audio');
app.disableHardwareAcceleration();
setTimeout(()=>{console.error('Timed out waiting for voice'); app.exit(2);},process.env.TA_LIVE_BOOKS==='1'?330000:125000);
app.once('browser-window-created',(_e,win)=>{
  win.webContents.on('console-message',(_e,details)=>{
    if (details?.level==='error') console.error(details.message?.slice(0,280));
  });
  win.webContents.once('did-finish-load',async()=>{
    try {
      const verify=require('./verify-playback.cjs');
      const stats=await win.webContents.executeJavaScript('('+verify.toString()+')()',true);
      stats.repairs=await require('./verify-repairs.cjs')(win,data);
      stats.bookUI=await win.webContents.executeJavaScript(`(async()=>{
        for(let i=0;i<80&&!bookUI;i++)await new Promise(r=>setTimeout(r,50));
        if(!bookUI)throw Error('Book UI did not initialize');
        showView('add');document.getElementById('bookTab').click();
        if(currentSource()!=='book'||!document.getElementById('singleFooter').hidden)throw Error('Book tab failed');
        return true;
      })()`,true);
      if(process.env.TA_LIVE_BOOKS==='1'){
        const check=require('./verify-sites.cjs');
        stats.live=await win.webContents.executeJavaScript('('+check.toString()+')()',true);
      }
      fs.writeFileSync(path.join(data,'qa-result.json'),JSON.stringify(stats));
      app.exit(0);
    } catch(err){console.error(err);app.exit(1);}
  });
});
require(path.resolve(__dirname,process.argv[3]==='source'?'../src/main.js':'../dist/win-unpacked/resources/app.asar/src/main.js'));
