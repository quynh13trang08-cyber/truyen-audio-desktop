'use strict';
const {bookSpec,accepts,chapterNumber}=require('./book-source');
const {extractWebsiteChapter}=require('./web-import-utils');
const pause=ms=>new Promise(r=>setTimeout(r,ms));

// Runs in an isolated world in a sandboxed source window. No preload or app data.
function snapshot(kind,source){
  const title=document.title,origin=location.origin;
  const challenge=/just a moment|checking your browser|attention required|access denied|xác minh bạn là người|captcha|403 forbidden/i.test(title)||!!document.querySelector('#challenge-form,#cf-challenge-running,iframe[src*="challenges.cloudflare.com"]');
  if(challenge)return {challenge:true};
  if(!document.body)return {};
  const stv=source==='stv',list=kind==='catalog';
  const content=document.querySelector('#maincontent')||document.querySelector('#content-container');
  if(stv&&list&&!document.querySelector('#chaptercontainerinner a,.listchapitem,#chapterlist a[href*="/truyen/"]'))return {};
  if(stv&&!list&&content){
    const text=content.innerText.trim();
    if(text.length<80||/nhấp vào để tải chương|đang tải nội dung/i.test(text))return {needsClick:/nhấp vào để tải chương/i.test(text)};
  }
  const doc=document.documentElement.cloneNode(true);
  doc.querySelectorAll('script,style,link,noscript,iframe,svg,object,video,audio,canvas,img,input,textarea,form,template').forEach(el=>el.remove());
  if(stv&&!list&&content){
    const c=doc.querySelector('#maincontent')||doc.querySelector('#content-container');
    if(c)c.innerText=content.innerText;
    const heading=doc.querySelector('#bookchapnameholder');
    if(heading&&heading.textContent.trim().length>2)heading.classList.add('chapter-title');
  }
  const html=doc.outerHTML;
  if(html.length>8*1024*1024)return {large:true};
  return {html,origin,url:location.href};
}
// Only use the link and the text that the website exposes to the reader.
function openVisibleEntry(label,number,source){
  const clean=s=>String(s||'').normalize('NFC').replace(/\s+/g,' ').trim();
  const query=source==='stv'?'#chaptercontainerinner a.listchapitem, #chapterlist a.listchapitem':'a, button, [role="link"], [role="button"]';
  const links=Array.from(document.querySelectorAll(query));
  const chosen=links.find(a=>clean(a.textContent)===label);
  if(!chosen||chosen.matches('.locked,.vip,[disabled],[aria-disabled="true"]')||chosen.querySelector('.fa-lock,.icon-lock'))return false;
  chosen.scrollIntoView({block:'center'});
  if(!chosen.getClientRects().length)return false;
  chosen.click();
  return true;
}

function createReadingWindow({BrowserWindow,session,validate,owner,notify}){
  let viewer,source,stop=0;
  function close(){
    ++stop;
    if(viewer&&!viewer.isDestroyed())viewer.destroy();
    viewer=null;
  }
  function show(){
    if(viewer&&!viewer.isDestroyed()){viewer.show();viewer.focus();return true;}
    return false;
  }
  function ensure(spec){
    if(viewer&&!viewer.isDestroyed()&&source===spec.origin)return viewer;
    close();
    source=spec.origin;
    const partition='book-reader-'+spec.id;
    const ses=session.fromPartition(partition,{cache:false});
    ses.setPermissionRequestHandler((_c,_p,reply)=>reply(false));
    ses.setPermissionCheckHandler(()=>false);
    ses.removeAllListeners('will-download');
    ses.on('will-download',e=>e.preventDefault());
    const win=new BrowserWindow({show:false,width:940,height:760,autoHideMenuBar:true,title:'Nguồn truyện',
      webPreferences:{partition,contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true,webviewTag:false,allowRunningInsecureContent:false}});
    viewer=win;
    const wc=win.webContents;
    wc.setWindowOpenHandler(()=>({action:'deny'}));
    function guard(event,url){
      if(event.isMainFrame===false)return;
      try{if(new URL(event.url||url).origin===spec.origin)return;}catch{}
      event.preventDefault();
    }
    wc.on('will-navigate',guard);
    wc.on('will-redirect',guard);
    wc.on('page-title-updated',e=>{e.preventDefault();win.setTitle('Nguồn truyện · '+spec.origin);});
    win.on('closed',()=>{if(viewer===win)viewer=null;});
    return win;
  }
  async function read(link,kind,spec,entry){
    const u=await validate(link);
    if(u.protocol!=='https:'||u.origin!==spec.origin||!bookSpec(link).dynamic)throw Error('Nguồn này cần đường dẫn HTTPS hợp lệ.');
    const win=ensure(spec),wc=win.webContents,token=stop;
    const jump=entry?.jump;
    let attempted=false,requested=false;
    const target=u.pathname.replace(/\/+$/,'');
    const t0=Date.now();
    let manual=false,last='',error='',ready=false,loadError='';
    const current=()=>token===stop&&!win.isDestroyed()&&!wc.isDestroyed();
    const onReady=()=>{ready=true;};
    wc.once('dom-ready',onReady);
    wc.loadURL(u.href).catch(e=>{loadError=e.message;});
    const menu='('+snapshot.toString()+')("catalog",'+JSON.stringify(spec.id)+')';
    const script='('+snapshot.toString()+')('+JSON.stringify(kind)+','+JSON.stringify(spec.id)+')';
    try{
      while(current() && Date.now()-t0<(manual?120000:39000)){
        await pause(700);
        if(!current())break;
        if(!ready){if(loadError&&!wc.isLoading())throw Error('Không mở được trang nguồn. Hãy kiểm tra kết nối.');continue;}
        if(jump){
          let here;
          try{here=new URL(wc.getURL());}catch{continue;}
          if(here.origin!==spec.origin)throw Error('Sai nguồn truyện.');
          if(!accepts(spec,here.href)){
            if(!attempted){
              try{
                const now=await wc.executeJavaScriptInIsolatedWorld(1001,[{code:menu}]);
                if(now?.html)attempted=await wc.executeJavaScriptInIsolatedWorld(1001,[{code:'('+openVisibleEntry.toString()+')('+JSON.stringify(jump)+','+JSON.stringify(entry.num)+','+JSON.stringify(spec.id)+')'}]);
              }catch{}
            }
            if(!manual&&Date.now()-t0>9000){
              manual=true;notify('Hãy chọn đúng mục “'+entry.label+'” trong cửa sổ nguồn.');
              win.setTitle('Chọn '+entry.label);show();
            }
            continue;
          }
        }
        let view;
        try{view=await wc.executeJavaScriptInIsolatedWorld(1001,[{code:script}]);}catch{continue;}
        if(!view||!current())continue;
        if(view.needsClick&&!requested&&Date.now()-t0>4000){
          requested=true;
          await wc.executeJavaScriptInIsolatedWorld(1001,[{code:`(()=>{
            const prompt=document.querySelector('#maincontent center');
            if(prompt&&/^nhấp vào để tải chương/i.test(prompt.innerText.trim()))prompt.click();
          })()`}]).catch(()=>{});
        }
        if(view.large)throw Error('Trang vượt giới hạn 8 MB.');
        if(view.html && view.origin===spec.origin && (jump?accepts(spec,view.url):new URL(view.url).pathname.replace(/\/+$/,'')===target)){
          try{
            if(kind==='chapter'){
              const result=extractWebsiteChapter(view.html,view.url);
              if(jump){
                const n=chapterNumber(result.title.replace(/^\[\d+\]\s*/,''));
                if(n!==null&&entry.num!==null&&n!==entry.num)throw Error('Tên chương không khớp với mục đã chọn.');
                if(n===null&&!result.title.includes(entry.label.slice(0,25)))throw Error('Không xác nhận được tên chương. Đã dừng để tránh lưu nhầm.');
              }
              if(result.content===last)return view;
              last=result.content;
            }else{
              const {pageCatalog}=require('./book-source');
              const part=pageCatalog(view.html,view.url,spec);
              const stamp=part.chapters.length+'|'+part.chapters.at(-1)?.url;
              if(part.chapters.length&&last===stamp)return view;
              if(part.chapters.length)last=stamp;
              if(part.unresolved)error='Một số mục chưa hiện đường dẫn chương.';
            }
          }catch(e){error=e.message;}
        }
        if(!manual&&(view.challenge||Date.now()-t0>11500)){
          manual=true;
          notify(view.challenge?'Nguồn yêu cầu xác minh. Hãy xác minh trong cửa sổ nguồn.':'Hãy mở nội dung trong cửa sổ nguồn nếu trang yêu cầu. App sẽ tự tiếp tục khi có chữ.');
          show();
        }
      }
      if(!current())throw Error('Đã đóng cửa sổ nguồn. Tiến độ tải vẫn được giữ.');
      throw Error(error||'Chưa đọc được nội dung sau khi chờ trang nguồn. Hãy thử lại sau.');
    }finally{
      if(current()){
        wc.removeListener('dom-ready',onReady);
        if(win.isVisible())win.hide();
        if(manual&&owner()&&!owner().isDestroyed())owner().focus();
      }
    }
  }
  return {close,show,read};
}
module.exports={createReadingWindow,snapshot};
