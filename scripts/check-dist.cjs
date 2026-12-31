'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const {spawnSync} = require('node:child_process');
const data=fs.mkdtempSync(path.join(os.tmpdir(),'ta-smoke-'));
const exe=require('electron');
const mode=process.argv.includes('--source')?'source':'package';
try {
  const r=spawnSync(exe,[path.join(__dirname,'smoke-app.cjs'),data,mode],{
    env:{...process.env,TA_VOICE_QA:'1'},
    encoding:'utf8',timeout:110000,windowsHide:true
  });
  const info=path.join(data,'qa-result.json');
  if (!fs.existsSync(info) || r.status!==0) {
    console.error(r.error,r.stdout?.slice(-1800),r.stderr?.slice(-5400));
    throw Error('Windows Electron audio smoke failed, exit '+r.status);
  }
  console.log('Windows Electron audio smoke', mode,fs.readFileSync(info,'utf8'));
} finally {fs.rmSync(data,{force:true,recursive:true,maxRetries:4,retryDelay:400});}
