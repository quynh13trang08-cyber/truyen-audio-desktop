'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {bookSpec,discover,pageCatalog,accepts}=require('../src/book-source');
const {createDownloads}=require('../src/book-download');
const {gather}=require('../src/book-merge');
const {extractWebsiteChapter}=require('../src/web-import-utils');
const {headings,mapStory}=require('../src/player-utils');
const dth='https://dichtienghoa.net/truyen/980';
const stv='https://sangtacviet.com/truyen/jjwxc/1/123/';
const body=n=>'Sáng sớm, đoàn người lên đường. Dưới tán cây bên bờ suối, chiếc lá thứ '+n+' rơi xuống, chạm nhẹ vào mặt nước.';
const list=ns=>'<h1>Đường về</h1>'+ns.map(n=>'<a href="'+dth+'/'+(100+n)+'">Chương '+n+': Buổi sáng</a>').join('');
const wrap=n=>'<div id="chapter-content"><p>'+body(n)+'</p></div>';
async function tmp(t){
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'ta-books-'));
 t.after(()=>fs.rm(folder,{recursive:true,force:true}));return folder;
}
test('derive the actual book from chapter links, limit chapters to the originating title',()=>{
 assert.equal(bookSpec(dth+'/4420?read=1').url,dth);
 assert.equal(bookSpec(stv+'13/').url,stv);
 assert.equal(bookSpec('https://truclamtruyen.com/truyen/tat-den/chuong/3').url,'https://truclamtruyen.com/truyen/tat-den/muc-luc');
 assert.equal(accepts(bookSpec(dth),dth+'1/877'),false);
 assert.equal(accepts(bookSpec(stv),stv.replace('/123/','/234/')+'10/'),false);
 assert.throws(()=>bookSpec('file:///tmp/a.html'));
 assert.throws(()=>bookSpec('https://sangtacviet.com/'));
});
test('Dịch Tiếng Hoa follows same-book pagination, drops repeats and detects gaps',async()=>{
 const seen=[];
 const b=await discover(dth+'/999',async url=>{
  seen.push(url);
  return {url,html:(url===dth?list([1,2])+'<a rel="next" href="?page=2">Trang sau</a>':list([2,4]))+
    '<a href="/truyen/12/13">Chương 3</a><a href="https://other.test/truyen/980/109">Chương 9</a><b>Tất cả chương 4</b>'};
 });
 assert.equal(seen.length,2);assert.deepEqual(b.chapters.map(c=>c.num),[1,2,4]);
 assert.deepEqual(b.info.gaps,['3']);assert.equal(b.info.missing,1);
});
test('catalog sorts descending chapter lists and reports repeated numbers without overwriting',async()=>{
 const b=await discover(dth,async url=>({url,html:list([4,3,2,1])}));
 assert.deepEqual(b.chapters.map(c=>c.num),[1,2,3,4]);
 const c=await discover(dth,async url=>({url,html:list([1,2])+'<a href="/truyen/980/989">Chương 2: khác</a>'}));
 assert.deepEqual(c.info.duplicates,[2]);
});
test('rendered STV numbered labels, missing links and VIPs are kept separate',async()=>{
 const html='<title>Một ngày - 3 chương</title><div id="chaptercontainerinner">'+[1,2,3].map(n=>
  '<a class="listchapitem '+(n===3?'vip':'')+'" href="about:blank" '+(n>1?'id="'+n+'"':'')+'>['+n+'] Chương '+n+':: Mưa</a>').join('')+'</div>';
 const b=await discover(stv+'3/',async url=>({url,html}));
 assert.deepEqual(b.chapters.map(c=>c.url),[stv+'1/',stv+'2/',stv+'3/']);
 assert.equal(b.info.locked,1);assert.equal(b.expected,3);assert.equal(b.title,'Một ngày');
 const alt=bookSpec(stv.replace('jjwxc','qidian'));
 const c=pageCatalog(html,alt.url,alt);
 assert.ok(c.chapters[0].jump);assert.ok(!c.chapters[0].url.endsWith('/1/'));
});
test('never save the real loading prompt, a verification page or a login message',()=>{
 const prompt='<div id="content-container">Đọc trên web để có chất lượng dịch cao và ủng hộ website.<div id="maincontent">Nhấp vào để tải chương...</div></div>';
 assert.throws(()=>extractWebsiteChapter(prompt,stv+'1/'));
 assert.throws(()=>extractWebsiteChapter('<title>Just a moment...</title>'+wrap(1),dth+'/1'));
 assert.throws(()=>extractWebsiteChapter('<div id="chapter-content">Đăng nhập để đọc chương. '+body(1)+'</div>',stv+'1/'));
 assert.equal(extractWebsiteChapter('<div id="maincontent">'+body(1)+'</div>',stv+'1/').content,body(1));
});
test('Sách Hay mobile and desktop copies produce one body',()=>{
 const html='<div class="chapter-content">'+wrap(3)+'<p>'+body(3)+'</p></div>';
 assert.equal(extractWebsiteChapter(html,'https://www.sachhayonline.com/doc-online/xxx/2').content,body(3));
});
test('stop, restart after a failed request, resume and only fetch unfinished entries',async t=>{
 const folder=await tmp(t);let fail=true,calls=[];
 const reader=async(url,mode)=>{
  if(mode==='catalog')return {url,html:list([1,2,3,4])};
  calls.push(url);
  if(fail&&url.endsWith('/103'))throw Error('Mạng chậm');
  return {url,html:wrap(url.slice(-1))};
 };
 let d=createDownloads(folder,reader,0);
 const plan=await d.scan(dth+'/101');
 await assert.rejects(d.begin(plan.id,0,4));
 const j=await d.begin(plan.id,1,3);
 await assert.rejects(d.step(j.id,0));
 await d.step(j.id,1);
 await assert.rejects(d.step(j.id,2),/Mạng chậm/);
 d=createDownloads(folder,reader,0);fail=false;
 const restored=await d.resume();
 assert.deepEqual(Object.keys(restored.done),['1']);
 await d.step(j.id,1);await d.step(j.id,2);await d.step(j.id,3);
 assert.equal(calls.length,4);
 const output=gather(null,j.book,await d.take(j.id));
 assert.equal(headings(output.content).length,3);
 assert.equal(output.webBook.items.length,3);
 assert.equal(gather(output,j.book,await d.take(j.id)).added,0);
 await d.discard(j.id);assert.equal(await d.resume(),null);
});
test('fill missing chapters while retaining edits, reading anchor and queue identity',async()=>{
 const book=await discover(dth,async url=>({url,html:list([1,2,3])}));
 const rows=[0,1,2].map(i=>({i,digest:String(i),body:body(i)}));
 const a=gather(null,book,[rows[0],rows[2]]);
 a.content=a.content.replace('Sáng sớm','Bình minh');
 const pos=a.content.indexOf('thứ 2');
 const b=gather(a,book,rows);
 assert.ok(b.content.includes('Bình minh'));assert.equal(b.added,1);
 assert.equal(mapStory(a.content,b.content).remap(pos),b.content.indexOf('thứ 2'));
 assert.throws(()=>gather({...a,content:'Khác'},book,rows));
 assert.throws(()=>gather(a,{...book,chapters:book.chapters.slice(1)},rows));
});
test('duplicate chapters, redirected pages and locked entries are never accepted',async t=>{
 const dir=await tmp(t);
 const d=createDownloads(dir,async(url,mode)=>mode==='catalog'?{url,html:list([1,2,3])+'<a class="vip" href="/truyen/980/104">Chương 4</a>'}:
  {url:url.endsWith('103')?dth+'/107':url,html:wrap(1)},0);
 const plan=await d.scan(dth);const j=await d.begin(plan.id,0,3);
 await d.step(j.id,0);
 await assert.rejects(d.step(j.id,1),/trùng/);
 await assert.rejects(d.step(j.id,2),/chuyển hướng/);
 await assert.rejects(d.step(j.id,3),/khóa/);
 assert.equal((await d.take(j.id)).length,1);
});
test('STV reads the translated content rather than its surrounding controls and resolves chapter 21',async()=>{
  const links=Array.from({length:24},(_,k)=>'<a class="listchapitem unvip" href="about:blank" id="'+(k+1)+'">['+(k+1)+'] Chương '+(k+1)+':: Buổi sáng</a>').join('');
  const book=await discover(stv+'21/',async url=>({url,html:'<h1>Học viện</h1><div id="chaptercontainerinner">'+links+'</div>'}));
  assert.equal(book.chapters[20].url,stv+'21/');
  const r=extractWebsiteChapter('<span class="chapter-title">[21] Thứ 21 chương</span><div id="content-container"><div class="contentbox" id="cld-123-21"><span>'+body(21)+'</span><br><span>'+body(22)+'</span></div></div>',stv+'21/');
  assert.equal(r.content,body(21)+'\n\n'+body(22));assert.match(r.title,/21/);
});

test('STV picker accepts only the visible Vietnamese option or a known menu when a chapter is pending',()=>{
  const {stvAction}=require('../src/reading-window');
  const vm=require('node:vm');
  const clicks=[];
  function make(text,attr){
    return {textContent:text,closest:sel=>sel==='.modal-body'?document:null,
      getAttribute:()=>attr,getClientRects:()=>[{}],click:()=>clicks.push(text)};
  }
  const menu=make('Chọn ngôn ngữ','javascript:showLangSelect()');
  const vi=make('Tiếng Việt'),en=make('English');
  const prompt=make('Nhấp vào để tải chương...');
  const document={querySelector:q=>q==='#maincontent center'?prompt:null,querySelectorAll:q=>q==='a'?[menu]:[vi,en]};
  const act=action=>vm.runInNewContext('('+stvAction.toString()+')(action)',{document,action});
  assert.equal(act('menu'),true);
  assert.equal(act('select'),true);
  assert.equal(act('load'),true);
  assert.deepEqual(clicks,['Chọn ngôn ngữ','Tiếng Việt','Nhấp vào để tải chương...']);
  menu.getAttribute=()=>'/dang-nhap';
  assert.equal(act('menu'),false);
  vi.getClientRects=()=>[];
  assert.equal(act('select'),false);
  prompt.textContent='Nhấp vào để tải chương trả phí';
  assert.equal(act('load'),false);
  assert.equal(clicks.length,3);
});

test('Faloo 1122 rows: a later 478 must not flag existing 479 to 577 as missing',async()=>{
  const {inspectOrder}=require('../src/book-source');
  const rows=Array.from({length:1122},(_,i)=>({num:i===0?null:i===578?478:i}));
  const info=inspectOrder(rows);
  assert.deepEqual(info.gaps,['578']);assert.deepEqual(info.duplicates,[478]);
  assert.equal(rows[2].num,2);assert.equal(rows[99].num,99);
});
test('Faloo resumes the original 1.6.0 range without changing keys, including links resolved on click',async t=>{
  const base='https://sangtacviet.com/truyen/faloo/1/643050/';
  const folder=await tmp(t);
  const html='<h1>Thử nghiệm</h1>'+Array.from({length:100},(_,i)=>
    '<a href="about:blank" class="listchapitem" '+(i>=58?'id="'+(i+1)+'"':'')+'>'+(i?'Chương '+i+': Mưa':'Lời mở đầu')+'</a>').join('');
  const reader=async(url,kind,spec,c)=>kind==='catalog'?{url,html}:{url:base+(c.jump?c.num:c.num+1)+'/',html:wrap(c.num)};
  const d=createDownloads(folder,reader,0);
  const p=await d.scan(base);const j=await d.begin(p.id,2,99);
  assert.equal(j.book.chapters[2].jump,'Chương 2: Mưa');
  assert.equal(j.book.chapters[99].url,base+'100/');
  j.book.info.gaps=['479–578'];
  await fs.writeFile(path.join(folder,'pending.json'),JSON.stringify(j));
  const a=createDownloads(folder,reader,0);const first=await a.resume();
  assert.deepEqual(first.book.info.gaps,[]);
  await a.step(j.id,2);
  const b=createDownloads(folder,reader,0);const next=await b.resume();
  assert.deepEqual(Object.keys(next.done),['2']);
  for(let i=3;i<=99;i++)await b.step(j.id,i);
  const rows=await b.take(j.id);
  assert.equal(rows.length,98);assert.equal(rows[97].body,body(99));
  assert.equal(gather(null,j.book,rows).webBook.items.length,98);
});
test('match STV translated chapter title with catalog, including decomposed Vietnamese accents',()=>{
  const {sameEntryTitle}=require('../src/reading-window');
  const e={num:2,label:'Chương 2: Xuyên qua cùng ngày liền bật hack!'};
  assert.ok(sameEntryTitle({title:'Thứ 2 chương Xuyên qua cùng ngày liền bật hack!'.normalize('NFD')},e));
  assert.equal(sameEntryTitle({title:'Thứ 3 chương Khác'},e),false);
});
test('STV presses a real catalog control, refuses shifted targets and different origins',async()=>{
  const {pressReaderControl}=require('../src/reading-window');
  const clicks=[];let shift=false,x=70;
  const wc={getURL:()=>stv,focus(){},executeJavaScriptInIsolatedWorld:async()=>({x:shift?++x:x,y:88}),
    sendInputEvent:event=>clicks.push(event.type)};
  const win={webContents:wc,isVisible:()=>true};
  const press=()=>pressReaderControl(win,'entry','Chương 2',new URL(stv).origin,()=>true);
  assert.equal(await press(),true);
  assert.deepEqual(clicks,['mouseMove','mouseDown','mouseUp']);
  shift=true;clicks.length=0;assert.equal(await press(),false);assert.deepEqual(clicks,['mouseMove']);
  wc.getURL=()=>'https://example.org/';clicks.length=0;assert.equal(await press(),false);assert.equal(clicks.length,0);
});
test('ignore transient STV zero and stale next links, allow the actual nonconsecutive ID',()=>{
  const {readerNext}=require('../src/reading-window');
  const base='https://sangtacviet.com/truyen/faloo/1/643050/';
  const next=href=>readerNext(bookSpec(base),base+'56/',href);
  for(const url of ['about:blank',base+'0/',base+'56/?view=1',base.replace('643050','643051')+'58/','https://other.test/58/'])assert.equal(next(url),null);
  assert.equal(next(base+'58/'),base+'58/');
});
