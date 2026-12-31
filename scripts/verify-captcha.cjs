'use strict';
// Local UI fixture only. No live website, login or challenge provider.
const {BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
module.exports=async function checkReader(pathToApp){
  const {guarded,snapshot,bottomNext}=require(pathToApp+'/reading-window.js');
  const w=new BrowserWindow({show:false,webPreferences:{partition:'verification-fixture',
    contextIsolation:true,sandbox:true,nodeIntegration:false}});
  const wc=w.webContents;
  const inspect=()=>wc.executeJavaScriptInIsolatedWorld(1001,[{code:guarded(
    '('+snapshot.toString()+')("chapter","stv")','{challenge:true}')}]);
  const nav=(step,href='')=>wc.executeJavaScriptInIsolatedWorld(1001,[{code:guarded(
    '('+bottomNext.toString()+')(document,'+JSON.stringify(step)+','+JSON.stringify(href)+')','null')}]);
  const href='https://sangtacviet.com/truyen/faloo/1/643050/58/';
  try{
    const html='<!doctype html><meta charset="utf-8"><title>Test chapter</title>'+
      '<div id="content-container"><div id="maincontent">'+('Văn bản kiểm thử. '.repeat(18))+'</div></div>'+
      '<div id="panel"><b>Captcha</b><input placeholder="Nhập mã xác thực"><button>Xác thực</button></div>'+
      '<div style="height:2400px"></div><a id="navnextbot" href="'+href+'">Chương sau ❯</a>';
    await w.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
    const first=await inspect();
    assert.equal(first.challenge,true);assert.equal(first.html,undefined);
    await wc.executeJavaScript('document.getElementById("panel").hidden=true');
    assert.ok((await inspect()).html.includes('Văn bản kiểm thử'));
    await wc.executeJavaScript('document.getElementById("panel").hidden=false');
    assert.equal((await inspect()).challenge,true);
    await wc.executeJavaScript('document.querySelector("#navnextbot").onclick=e=>{e.preventDefault();document.title="next"};true');
    assert.equal(await nav('scroll'),null);
    await wc.executeJavaScript('document.getElementById("panel").hidden=true');
    assert.equal(await nav('scroll'),href);
    assert.ok(await wc.executeJavaScript('scrollY>0'));
    assert.equal(await nav('click',href+'1'),"");
    await wc.executeJavaScript('document.getElementById("panel").hidden=false');
    assert.equal(await nav('click',href),null);
    assert.equal(await wc.executeJavaScript('document.title'),'Test chapter');
    await wc.executeJavaScript('document.getElementById("panel").hidden=true');
    assert.equal(await nav('click',href),href);
    assert.equal(await wc.executeJavaScript('document.title'),'next');
    return {visible:true,hidden:true,repeated:true,bottomNext:true};
  }finally{if(!w.isDestroyed())w.destroy();}
};
