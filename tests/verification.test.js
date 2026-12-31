'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {EventEmitter}=require('node:events');
const visible=require('../src/verification');
const {guarded,createReadingWindow}=require('../src/reading-window');
const {bookSpec}=require('../src/book-source');
function onPage(placeholder,shown=true){
  const field={getClientRects:()=>shown?[{}]:[],closest:()=>null,getAttribute:key=>key==='placeholder'?placeholder:'',
    get value(){throw Error('Answer values must not be read');}};
  return {title:'Một trang chương',querySelectorAll:s=>s.startsWith('input:')?[field]:[]};
}
test('recognize a visible verification prompt but not a hidden template or search box',()=>{
  for(const s of ['Nhập mã xác thực','Nhập mã xác thực'.normalize('NFD'),'Captcha','Mã xác minh']){
    assert.equal(visible(onPage(s)),true);
    assert.equal(visible(onPage(s,false)),false);
  }
  assert.equal(visible(onPage('Tìm truyện')),false);
  assert.equal(visible({title:'Just a moment...'}),true);
});
test('no automatic action, clone or extraction while a reader verification prompt is present',()=>{
  const script=guarded('action()','null');
  const action=()=>{throw Error('Called while waiting');};
  assert.equal(vm.runInNewContext(script,{document:onPage('Nhập mã xác thực'),action}),null);
  assert.equal(vm.runInNewContext(script,{document:onPage('Tìm truyện'),action:()=>1}),1);
});
function fakeSource({cancel=false}={}){
  let current,reads=0,shows=0,loads=0,clock=0,notices=[];
  const url='https://sangtacviet.com/truyen/faloo/1/643050/2/';
  class FakeWindow extends EventEmitter{
    constructor(){
      super();current=this;const wc=this.webContents=new EventEmitter();
      wc.setWindowOpenHandler=()=>{};
      wc.loadURL=async()=>{loads++;wc.emit('dom-ready')};
      wc.getURL=()=>url;
      wc.isLoading=()=>false;
      wc.isDestroyed=()=>this.destroyed;
      wc.executeJavaScriptInIsolatedWorld=async(n,[{code}])=>{
        assert.ok(++reads<18,'unexpected wait loop');
        if(reads===1)return {challenge:true};
        if(cancel){this.destroyed=true;return true;}
        if(reads===2||reads===3){clock+=150000;return true;}
        if(reads===4)return false;
        if(reads===5)return {challenge:true};
        if(reads===6)return false;
        assert.ok(code.includes('function snapshot'));
        return {origin:new URL(url).origin,url,html:'<div id="maincontent">'+('Đoạn văn kiểm thử. '.repeat(12))+'</div>'};
      };
    }
    isVisible(){return true}show(){shows++}focus(){}setTitle(){}hide(){}
    isDestroyed(){return !!this.destroyed}destroy(){this.destroyed=true}
  }
  const ses=new EventEmitter();ses.setPermissionRequestHandler=ses.setPermissionCheckHandler=()=>{};
  const r=createReadingWindow({BrowserWindow:FakeWindow,session:{fromPartition:()=>ses},validate:async raw=>new URL(raw),
    owner:()=>null,notify:s=>notices.push(s)});
  return {run:async()=>{
    const now=Date.now,timeout=global.setTimeout;
    try{
      Date.now=()=>clock;global.setTimeout=f=>queueMicrotask(f);
      return await r.read(url,'chapter',bookSpec(url));
    }finally{Date.now=now;global.setTimeout=timeout;current?.destroy();}
  },stats:()=>({loads,shows,reads,notices,clock})};
}
test('two verification prompts and five minutes of waiting keep the same chapter and window',async()=>{
  const s=fakeSource();const result=await s.run();
  assert.ok(result.url.endsWith('/643050/2/'));
  const {loads,shows,notices,clock,reads}=s.stats();
  assert.equal(loads,1);assert.equal(shows,2);assert.equal(clock,300000);assert.equal(reads,8);
  assert.equal(notices.filter(x=>x.startsWith('Đang chờ xác minh')).length,2);
});
test('closing the verification window cancels the pending read instead of saving it',async()=>{
  const s=fakeSource({cancel:true});
  await assert.rejects(s.run(),/đóng cửa sổ nguồn/i);
  assert.equal(s.stats().loads,1);
});
