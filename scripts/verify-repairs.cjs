'use strict';
// Full backup/recovery cycle on the throwaway Electron profile only.
const {app,dialog}=require('electron');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const {once}=require('node:events');
async function exerciseEditor(){
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  if(!document.querySelector('[data-version]').textContent)throw Error('Missing version');
  const story=activeStory();
  const mark=story.content.indexOf('Bình minh');
  state.browsing=false;state.position=mark;updateProgress();
  openSelectedChapter(0);
  await flushLibrary();
  if((await window.audioAPI.loadLibrary()).library[0].progress!==mark)throw Error('Browse changed bookmark');
  continueFromSavedPosition();
  if(state.position!==mark)throw Error('Wrong bookmark');
  openTextEditor('replace');
  $('replaceFind').value='Ngày mưa';
  $('replaceWith').value='Ngày mưa trên phố';
  if(!await applyFindReplace() || state.position!==activeStory().content.indexOf('Bình minh'))throw Error('Edit drift');
  if(!await undoStoryEdit() || activeStory().content!==story.content || state.position!==mark)throw Error('Undo drift');
  $('chooseFile').click();
  for(let i=0;i<100 && !state.pendingFile;i++)await wait(40);
  if(state.pendingFile?.content!=='Trời mưa ở Huế.' || !$('textSample').textContent.includes('Huế'))throw Error('UTF-16 preview failed');
  await flushLibrary();
  const result=await window.audioAPI.exportBackupZip();
  if(result.canceled || result.stories!==1)throw Error('Export failed');
  return mark;
}
async function run(win,dir){
  const clean=path.resolve(dir);
  const sameFolder=(a,b)=>fs.realpathSync.native(a).toLowerCase()===fs.realpathSync.native(b).toLowerCase();
  if(!path.basename(clean).startsWith('ta-smoke-') || !sameFolder(path.dirname(clean),os.tmpdir()) ||
     !sameFolder(app.getPath('userData'),clean))throw Error('Not an isolated profile');
  const original=[dialog.showSaveDialog,dialog.showOpenDialog,dialog.showMessageBox];
  const tab=win.webContents;
  const runJS=source=>tab.executeJavaScript(source,true);
  const txt=path.join(clean,'sample.txt'),zip=path.join(clean,'qa.zip');
  const file=path.join(clean,'library.json');
  try{
    fs.writeFileSync(txt,'\ufeffTrời mưa ở Huế.','utf16le');
    dialog.showSaveDialog=async()=>({canceled:false,filePath:zip});
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[txt]});
    const mark=await runJS('('+exerciseEditor.toString()+')()');
    if(!fs.existsSync(zip)||!fs.existsSync(file))throw Error('Missing temp output');
    fs.writeFileSync(file,'broken fixture');
    fs.writeFileSync(file+'.bak','broken backup fixture');
    const loaded=once(tab,'did-finish-load');tab.reload();await loaded;
    await runJS("(async()=>{for(let i=0;i<120;i++){if(!document.getElementById('rescue').hidden&&!libraryReady)return true;await new Promise(r=>setTimeout(r,50));}throw Error('Recovery screen missing')})()");
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[zip]});
    dialog.showMessageBox=async()=>({response:1});
    const restored=once(tab,'did-finish-load');
    await runJS("document.getElementById('rescueZip').click();true");
    await restored;
    const ok=await runJS("(async()=>{for(let i=0;i<120;i++){if(libraryReady && activeStory())return activeStory().progress;await new Promise(r=>setTimeout(r,50));}return -1})()");
    if(ok!==mark || fs.readdirSync(path.join(clean,'recovery')).length<2)throw Error('ZIP restore did not preserve position and both broken originals');
    return {browse:true,edit:true,undo:true,utf16:true,damagedLibraryZip:true};
  }finally{[dialog.showSaveDialog,dialog.showOpenDialog,dialog.showMessageBox]=original;}
}
module.exports=run;
