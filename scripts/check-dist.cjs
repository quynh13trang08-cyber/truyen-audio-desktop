'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const {spawnSync} = require('node:child_process');
const data=fs.mkdtempSync(path.join(os.tmpdir(),'ta-smoke-'));
const exe=require('electron');
const mode=process.argv.includes('--source')?'source':'package';
// Request a single live check explicitly on a build, never in the shipped app.
let requested=process.env.TA_LIVE_BOOKS==='1';
let falooOnly=false;
if(process.env.GITHUB_EVENT_NAME==='push'&&process.env.GITHUB_EVENT_PATH){
  const event=JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
  requested||=event.head_commit?.message?.includes('[verify-book-sites]');
  falooOnly=!!event.head_commit?.message?.includes('[verify-faloo]');
}
const live=mode==='package'&&(requested||falooOnly);
try {
  const r=spawnSync(exe,[path.join(__dirname,'smoke-app.cjs'),data,mode],{
    env:{...process.env,TA_VOICE_QA:'1',TA_LIVE_BOOKS:live?'1':'0',TA_FALOO_QA:falooOnly?'1':'0'},
    encoding:'utf8',timeout:live?675000:145000,windowsHide:true
  });
  const info=path.join(data,'qa-result.json');
  if (!fs.existsSync(info) || r.status!==0) {
    console.error(r.error,r.stdout?.slice(-1800),r.stderr?.slice(-5400));
    throw Error('Windows Electron audio smoke failed, exit '+r.status);
  }
  console.log('Windows Electron audio smoke', mode,fs.readFileSync(info,'utf8'));
} finally {fs.rmSync(data,{force:true,recursive:true,maxRetries:4,retryDelay:400});}
