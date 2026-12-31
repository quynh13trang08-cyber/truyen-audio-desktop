'use strict';
// Launch the unpacked app code under the same version of Electron with a disposable profile.
const {app}=require('electron');
const path=require('node:path'), fs=require('node:fs');
const data=process.argv[2];
app.setPath('userData',data);
app.commandLine.appendSwitch('mute-audio');
app.disableHardwareAcceleration();
setTimeout(()=>{console.error('Timed out waiting for voice'); app.exit(2);},125000);
app.on('browser-window-created',(_e,win)=>{
  win.webContents.on('console-message',(_e,details)=>{
    if (details?.level==='error') console.error(details.message?.slice(0,280));
  });
  win.webContents.once('did-finish-load',async()=>{
    try {
      const verify=require('./verify-playback.cjs');
      const stats=await win.webContents.executeJavaScript('('+verify.toString()+')()',true);
      stats.repairs=await require('./verify-repairs.cjs')(win,data);
      fs.writeFileSync(path.join(data,'qa-result.json'),JSON.stringify(stats));
      app.exit(0);
    } catch(err){console.error(err);app.exit(1);}
  });
});
require(path.resolve(__dirname,process.argv[3]==='source'?'../src/main.js':'../dist/win-unpacked/resources/app.asar/src/main.js'));
