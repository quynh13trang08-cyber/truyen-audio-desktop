'use strict';
const {bookSpec,accepts,chapterNumber}=require('./book-source');
const {extractWebsiteChapter}=require('./web-import-utils');
const verificationVisible=require('./verification');
const bottomNext=require('./next-button');
const checkPage='('+verificationVisible.toString()+')(document)';
function guarded(code,blocked='false'){
  return '('+checkPage+' ? '+blocked+' : ('+code+'))';
}
const pause=ms=>new Promise(r=>setTimeout(r,ms));

// Handle only the language picker and the explicit chapter placeholder.
// Never follow a sign-in, permission, payment or verification control.
function stvAction(action){
  const visible=e=>e.getClientRects().length>0 && !e.closest('[hidden],[aria-hidden="true"],[disabled]');
  const label=e=>e.textContent.normalize('NFC').trim().replace(/\s+/g,' ');
  const exact=(selector,name)=>Array.from(document.querySelectorAll(selector)).find(e=>visible(e)&&label(e)===name);
  if(action==='select'){
    const vi=exact('.modal-body .seloption','Tiếng Việt');
    if(!vi||!Array.from(vi.closest('.modal-body').querySelectorAll('.seloption')).some(e=>label(e)==='English'))return false;
    vi.click();return true;
  }
  const prompt=document.querySelector('#maincontent center');
  if(!prompt||!visible(prompt)||!/^nhấp vào để tải chương[.…\s]*$/iu.test(label(prompt)))return false;
  if(action==='load'){prompt.click();return true;}
  if(action!=='menu')return false;
  const link=exact('a','Chọn ngôn ngữ');
  if(!link||link.getAttribute('href')?.trim()!=='javascript:showLangSelect()')return false;
  link.click();return true;
}

// Runs in an isolated world in a sandboxed source window. No preload or app data.
function snapshot(kind,source){
  const origin=location.origin;
  if(!document.body)return {};
  const stv=source==='stv',list=kind==='catalog';
  if(stv){
    const choices=Array.from(document.querySelectorAll('.modal-body .seloption'));
    const option=choices.find(c=>c.textContent.trim()==='Tiếng Việt'&&c.getClientRects().length);
    if(option&&choices.some(c=>c.textContent.trim()==='English'))return {language:true};
  }
  const box=document.querySelector('#content-container');
  let active=null;
  if(stv&&!list&&box?.querySelector('.contentbox[id^="cld-"]')){
    const ids=location.pathname.split('/').filter(Boolean).slice(-2);
    active=Array.from(box.querySelectorAll('.contentbox[id^="cld-"]')).find(n=>n.id==='cld-'+ids.join('-')&&n.getClientRects().length);
    if(!active)return {};
  }
  const content=active||document.querySelector('#maincontent')||box;
  if(stv&&list&&!document.querySelector('#chaptercontainerinner a,.listchapitem,#chapterlist a[href*="/truyen/"]'))return {};
  if(stv&&!list&&!content)return {};
  if(stv&&!list&&content){
    const text=content.innerText.trim();
    if(text.length<80||/nhấp vào để tải chương|đang tải nội dung/i.test(text))return {needsClick:/nhấp vào để tải chương/i.test(text)};
  }
  const doc=document.documentElement.cloneNode(true);
  doc.querySelectorAll('script,style,link,noscript,iframe,svg,object,video,audio,canvas,img,input,textarea,form,template').forEach(el=>el.remove());
  if(stv&&!list&&content){
    // Keep exactly the visible translation. Some chapters replace the placeholder's ID.
    const c=doc.querySelector('#content-container')||doc.querySelector('#maincontent');
    if(c)c.innerText=content.innerText;
    const heading=doc.querySelector('#bookchapnameholder');
    if(heading&&heading.textContent.trim().length>2)heading.classList.add('chapter-title');
  }
  const html=doc.outerHTML;
  if(html.length>8*1024*1024)return {large:true};
  return {html,origin,url:location.href};
}
// Some reader links use about:blank until the site processes a pointer press.
// Return coordinates only for the named, unobstructed control in the page itself.
function readerPoint(action,label,scroll){
  const clean=t=>String(t||'').normalize('NFC').replace(/\s+/g,' ').trim();
  const visible=e=>e.getClientRects().length&&!e.closest('[hidden],[aria-hidden="true"],[disabled],[aria-disabled="true"],.locked,.vip');
  if(document.querySelector('#challenge-form,#cf-challenge-running,iframe[src*="challenges.cloudflare.com"]'))return null;
  let el;
  if(action==='entry'){
    const links=Array.from(document.querySelectorAll('a.listchapitem')).filter(e=>clean(e.textContent)===label&&visible(e));
    if(links.length!==1||links[0].querySelector('.fa-lock,.icon-lock'))return null;
    el=links[0];
  }else if(action==='load'){
    el=document.querySelector('#maincontent center');
    if(!el||!visible(el)||!/^nhấp vào để tải chương[.…\s]*$/iu.test(clean(el.innerText)))return null;
  }else if(action==='select'){
    el=Array.from(document.querySelectorAll('.modal-body .seloption')).find(e=>visible(e)&&clean(e.innerText)==='Tiếng Việt');
    if(!el||!Array.from(el.closest('.modal-body').querySelectorAll('.seloption')).some(e=>clean(e.textContent)==='English'))return null;
  }else return null;
  if(scroll)el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  const b=el.getBoundingClientRect();
  const x=Math.floor(b.left+b.width/2),y=Math.floor(b.top+b.height/2);
  const hit=document.elementFromPoint(x,y);
  if(!hit||!el.contains(hit)||(hit!==el&&hit.closest('button,input,iframe,[role=button]')))return null;
  return {x,y};
}
async function pressReaderControl(win,action,label,origin,current){
  const wc=win.webContents;
  const allowed=()=>current()&&wc.getURL().startsWith(origin+'/');
  if(!allowed())return false;
  const before=wc.getURL();
  const point=scroll=>wc.executeJavaScriptInIsolatedWorld(1001,[{code:guarded('('+readerPoint.toString()+')('+JSON.stringify(action)+','+JSON.stringify(label)+','+scroll+')','null')}]);
  const first=await point(true);
  if(!first||!allowed()||wc.getURL()!==before)return false;
  if(!win.isVisible())win.show();
  wc.focus();
  await pause(150);
  if(!allowed()||wc.getURL()!==before)return false;
  const p=await point(false);
  if(!p||!allowed()||wc.getURL()!==before)return false;
  wc.sendInputEvent({type:'mouseMove',...p});
  await pause(100);
  if(!allowed()||wc.getURL()!==before)return false;
  const check=await point(false);
  if(!check||p.x!==check.x||p.y!==check.y||!allowed()||wc.getURL()!==before)return false;
  wc.sendInputEvent({type:'mouseDown',...p,button:'left',clickCount:1});
  wc.sendInputEvent({type:'mouseUp',...p,button:'left',clickCount:1});
  return true;
}
function sameEntryTitle(result,entry){
  const norm=t=>String(t||'').normalize('NFC').trim().replace(/^\[\d+\]\s*/,'').replace(/^Thứ\s+(\d+)\s+chương/iu,'Chương $1');
  const title=norm(result.title);
  const n=chapterNumber(title);
  if(n!==null&&Number.isInteger(entry.num))return n===entry.num;
  return !!title&&title.includes(norm(entry.label).slice(0,25));
}
function readerNext(spec,from,href){
  // The "next" link can temporarily point to chapter zero even after
  // the chapter body is already visible. Use the catalog in that case.
  try{
    const u=new URL(href);
    if(!accepts(spec,u.href)||!u.href.startsWith(spec.url)||u.username||u.password)return null;
    const path=u.pathname.replace(/\/+$/,'');
    if(path===new URL(from).pathname.replace(/\/+$/,'')||path.endsWith('/0'))return null;
    return u.href;
  }catch{return null;}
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
  let viewer,source,stop=0,nextChapter=null;
  function close(){
    ++stop;
    if(viewer&&!viewer.isDestroyed())viewer.destroy();
    viewer=null;nextChapter=null;
  }
  function show(){
    if(viewer&&!viewer.isDestroyed()){if(viewer.isMinimized?.())viewer.restore();viewer.show();viewer.focus();return true;}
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
      webPreferences:{partition,backgroundThrottling:false,contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true,webviewTag:false,allowRunningInsecureContent:false}});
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
    // A step is requested only after the previous chapter has been saved.
    // Indexes refer to the catalog, never to URL ids (which can skip numbers).
    let forward=kind==='chapter'&&spec.id==='stv'&&nextChapter?.book===spec.url&&
      nextChapter.ordinal===entry?.ordinal&&wc.getURL()===nextChapter.from?nextChapter:null;
    nextChapter=null;
    let attempted=false,requested=false,languageSelected=false,menuOpened=false,recovered=false;
    let followingHint=false;
    const bottom=(stage,href='')=>wc.executeJavaScriptInIsolatedWorld(1001,[{
      code:guarded('('+bottomNext.toString()+')(document,'+JSON.stringify(stage)+','+JSON.stringify(href)+')','null')
    }]);
    let landedAt=0;
    const press=(action,label='')=>pressReaderControl(win,action,label,spec.origin,current).catch(()=>false);
    const act=action=>wc.executeJavaScriptInIsolatedWorld(1001,[{code:guarded('('+stvAction.toString()+')('+JSON.stringify(action)+')')}]).catch(()=>false);
    const target=u.pathname.replace(/\/+$/,'');
    let t0=Date.now(),waiting=false;
    function waitForUser(){
      if(waiting||!current())return;
      waiting=true;last='';error='';
      notify('Đang chờ xác minh. Nhập mã và bấm Xác thực trong cửa sổ nguồn. Giữ cửa sổ mở, ứng dụng sẽ tự tiếp tục khi có nội dung.');
      win.setTitle('Chờ xác minh · '+spec.origin);
      show();
    }
    function afterChallenge(){
      waiting=false;manual=true;last='';t0=Date.now();landedAt=0;
      if(forward&&!forward.clicked)forward.href='';
      win.setTitle('Nguồn truyện · '+spec.origin);
      notify('Đang chờ trang hiện '+(kind==='catalog'?'mục lục':'đúng nội dung chương')+'. Nếu mã chưa đúng, hãy xác thực lại trên trang.');
    }
    let manual=false,last='',error='',ready=false,loadError='';
    const current=()=>token===stop&&!win.isDestroyed()&&!wc.isDestroyed();
    const onReady=()=>{ready=true;};
    function navigate(address){
      ready=false;loadError='';attempted=false;languageSelected=false;
      requested=false;menuOpened=false;landedAt=0;last='';error='';
      wc.once('dom-ready',onReady);
      wc.loadURL(address).catch(e=>{loadError=e.message;});
    }
    // Selecting the first placeholder can reuse the catalog already scanned.
    // Do not reload the source or discard its current verification state.
    if(forward||(jump&&spec.id==='stv'&&u.href===spec.url&&wc.getURL()===u.href))ready=true;
    else navigate(u.href);
    const menu=guarded('('+snapshot.toString()+')("catalog",'+JSON.stringify(spec.id)+')','{challenge:true}');
    const script=guarded('('+snapshot.toString()+')('+JSON.stringify(kind)+','+JSON.stringify(spec.id)+')','{challenge:true}');
    try{
      // A real person may need longer than a network timeout. Closing or
      // pausing still cancels the read. Do not navigate, click or clone the
      // page while a challenge is visible, even in the middle of a catalog jump.
      while(current() && (waiting||Date.now()-t0<(manual?120000:39000))){
        await pause(waiting?1000:700);
        if(!current())break;
        if(!ready){if(loadError&&!wc.isLoading())throw Error('Không mở được trang nguồn. Hãy kiểm tra kết nối.');continue;}
        if(waiting||jump||forward){
          let blocked;
          try{blocked=await wc.executeJavaScriptInIsolatedWorld(1001,[{code:checkPage}]);}catch{continue;}
          if(!current())break;
          if(blocked){waitForUser();continue;}
          if(waiting){
            if(wc.isLoadingMainFrame?.())continue;
            afterChallenge();continue;
          }
        }
        if(forward){
          const here=wc.getURL();
          if(wc.isLoadingMainFrame?.())continue;
          if(here!==forward.from&&readerNext(spec,forward.from,here)){
            if(!jump&&new URL(here).pathname.replace(/\/+$/,'')!==target)
              throw Error('Trang đã chuyển sang chương khác. Đã dừng để kiểm tra.');
            forward=null;followingHint=!!jump;t0=Date.now();
          }else if(here!==forward.from){
            throw Error('Trang nguồn đã thay đổi. Chọn Tải tiếp để mở đúng chương.');
          }else if(forward.clicked){
            if(!manual&&Date.now()-t0>9000){
              manual=true;notify('Đang chờ chuyển trang. Kiểm tra nút Chương sau ở cuối chương.');show();
            }
            continue;
          }else{
            const expected=forward.href;
            let href;
            try{href=await bottom(expected?'click':'scroll',expected);}
            catch{if(expected)forward.clicked=true;continue;}
            if(!current())break;
            if(href===null){waitForUser();continue;}
            if(expected&&href===expected){forward.clicked=true;continue;}
            const next=readerNext(spec,forward.from,href);
            if(next&&(jump||new URL(next).pathname.replace(/\/+$/,'')===target)){
              forward.href=next;
            }else{
              forward.href='';
              if(Date.now()-t0>3500){
                // Missing/disabled button: only use the known catalog entry.
                if(await wc.executeJavaScriptInIsolatedWorld(1001,[{code:checkPage}])){waitForUser();continue;}
                if(!current())break;
                forward=null;navigate(u.href);
              }
            }
            continue;
          }
        }
        if(jump){
          let here;
          try{here=new URL(wc.getURL());}catch{continue;}
          if(here.href==='about:blank'){
            if(wc.isLoading())continue;
            if(!recovered){
              recovered=true;followingHint=false;navigate(spec.url);
              continue;
            }
            throw Error('Liên kết chương vẫn đang trống. Hãy chọn Tải tiếp để mở lại mục lục.');
          }
          if(here.origin!==spec.origin)throw Error('Trang chương chuyển sang tên miền khác. Đã dừng để tránh lưu nhầm.');
          if(!accepts(spec,here.href)){
            if(!attempted){
              try{
                const now=await wc.executeJavaScriptInIsolatedWorld(1001,[{code:menu}]);
                if(now?.language&&!languageSelected){languageSelected=await press('select')||await act('select');continue;}
                if(now?.challenge){waitForUser();continue;}
                if(now?.html&&spec.id==='stv')attempted=await press('entry',jump);
                else if(now?.html)attempted=await wc.executeJavaScriptInIsolatedWorld(1001,[{code:guarded('('+openVisibleEntry.toString()+')('+JSON.stringify(jump)+','+JSON.stringify(entry.num)+','+JSON.stringify(spec.id)+')')}]);
              }catch{}
            }
            if(!manual&&Date.now()-t0>9000){
              manual=true;notify('Hãy chọn đúng mục “'+entry.label+'” trong cửa sổ nguồn.');
              win.setTitle('Chọn '+entry.label);show();
            }
            continue;
          }
        }
        if(!landedAt){landedAt=Date.now();if(jump)languageSelected=false;}
        let view;
        try{view=await wc.executeJavaScriptInIsolatedWorld(1001,[{code:script}]);}catch{continue;}
        if(!view||!current())continue;
        if(view.challenge){waitForUser();continue;}
        if(spec.id==='stv'){
          if(view.language&&!languageSelected){
            languageSelected=await press('select')||await act('select');
            if(languageSelected)continue;
          }
          if(view.needsClick&&!requested&&Date.now()-landedAt>3500){
            requested=await press('load');
          }else if(view.needsClick&&!menuOpened&&!languageSelected&&Date.now()-landedAt>10000){
            menuOpened=true;
            if(await act('menu'))continue;
          }
        }
        if(view.large)throw Error('Trang vượt giới hạn 8 MB.');
        if(view.html && view.origin===spec.origin && (jump?accepts(spec,view.url):new URL(view.url).pathname.replace(/\/+$/,'')===target)){
          try{
            if(kind==='chapter'){
              const result=extractWebsiteChapter(view.html,view.url);
              if((jump||spec.id==='stv'&&Number.isInteger(entry?.num))&&!sameEntryTitle(result,entry)){
                if(followingHint&&current()){
                  followingHint=false;
                  navigate(spec.url);
                  continue;
                }
                throw Error('Tên chương không khớp với mục đã chọn. Đã dừng để tránh lưu nhầm.');
              }
              if(result.content===last){
                if(spec.id==='stv'&&Number.isInteger(entry?.ordinal)){
                  if(await wc.executeJavaScriptInIsolatedWorld(1001,[{code:checkPage}])){waitForUser();continue;}
                  if(!current()||wc.getURL()!==view.url)continue;
                  nextChapter={ordinal:entry.ordinal+1,book:spec.url,from:view.url,href:'',clicked:false};
                }
                return view;
              }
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
        if(!manual&&Date.now()-t0>11500){
          manual=true;
          notify(spec.id==='stv'?'Chờ Sáng Tác Việt. Trong cửa sổ nguồn, chọn Tiếng Việt nếu được hỏi hoặc bấm “Nhấp vào để tải chương”. App tự tiếp tục khi có chữ.':
            'Hãy mở nội dung trong cửa sổ nguồn nếu trang yêu cầu. App sẽ tự tiếp tục khi có chữ.');
          show();
        }
      }
      if(!current())throw Error(kind==='catalog'?'Đã đóng trang mục lục. Hãy mở lại đường dẫn để kiểm tra.':'Đã đóng cửa sổ nguồn. Những chương tải xong vẫn được giữ.');
      throw Error(error||'Trang chưa hiện nội dung. Tiến độ tải được giữ. Kiểm tra xác minh trên trang và thử lại.');
    }finally{
      if(current()){
        wc.removeListener('dom-ready',onReady);
        // Leave the same source window open between chapters. Avoid switching
        // keyboard focus on every chapter. The owner closes it at the end.
        if(win.isVisible()&&(kind==='catalog'||spec.id!=='stv'))win.hide();
        if(manual&&owner()&&!owner().isDestroyed())owner().focus();
      }
    }
  }
  return {close,show,read};
}
module.exports={guarded,bottomNext,createReadingWindow,snapshot,stvAction,readerPoint,pressReaderControl,sameEntryTitle,readerNext};
