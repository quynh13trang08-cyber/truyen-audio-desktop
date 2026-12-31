'use strict';
// Only follow chapter links from the chosen book's own table of contents.
const cheerio=require('cheerio');
const {sourceProfile,isBlocked}=require('./web-import-utils');
const clean=s=>String(s||'').normalize('NFC').replace(/\s+/g,' ').trim();
const host=u=>u.hostname.replace(/^www\./,'');
const stv=/^\/truyen\/([\w.-]+)\/(\d+)\/(\d+)(?:\/([\w.-]+))?\/?$/;
const dth=/^\/truyen\/(\d+)(?:\/(\d+))?\/?$/;
function canonical(link) {
  const u=new URL(link);
  if(!/^https?:$/.test(u.protocol)||u.username||u.password||u.port)throw Error('Đường dẫn phải trỏ tới trang truyện công khai.');
  u.hash='';
  for(const key of [...u.searchParams.keys()])if(/^(utm_|fbclid|gclid)/i.test(key))u.searchParams.delete(key);
  return u.href;
}
function bookSpec(link){
  const u=new URL(canonical(link));
  if(sourceProfile(u.href).id!=='generic')u.protocol='https:';
  const base=u.origin,h=host(u),p=u.pathname.replace(/\/+$/,'');
  const profile=sourceProfile(u.href);
  let id=profile.id, match, root, key;
  if(id==='dth'){
    match=dth.exec(p);
    if(!match)throw Error('Dán link truyện hoặc chương của Dịch Tiếng Hoa.');
    key=match[1];root='/truyen/'+key;
  }else if(id==='stv'){
    match=stv.exec(p);
    if(!match)throw Error('Dán link truyện hoặc chương của Sáng Tác Việt.');
    key=match[1]+'/'+match[3];
    root='/truyen/'+match[1]+'/'+match[2]+'/'+match[3]+'/';
  }else if((h==='truclamtruyen.com'||h==='me.truclamtruyen.com')&&(match=/^\/truyen\/([^/]+)(?:\/.*)?$/.exec(p))){
    id='tat';key='/truyen/'+match[1];root=key+'/muc-luc';
  }else if(h==='hangtruyenchu.com'&&(match=/^\/(?:doc-truyen|truyen)\/(\d+)/.exec(p))){
    id='htc';key=match[1];root=p.startsWith('/doc-truyen/')?p:'/truyen/'+key;
  }else if(h==='vi.wikisource.org'&&p.startsWith('/wiki/')){
    id='wiki';key=p.split('/').slice(0,3).join('/');root=key;
  }else if(h==='sachhayonline.com'){id='sho';root=p;}
  else if(h==='truyenhh3d.com'&&(match=/^\/truyen\/([^/]+)/.exec(p))){id='hh';root=key='/truyen/'+match[1];}
  const url=root?base+root:u.href;
  return {id,key,url,origin:base,dynamic:id==='stv'||id==='dth'};
}
function accepts(spec,link){
  const u=new URL(link);
  if(u.origin!==spec.origin)return false;
  const p=u.pathname;
  switch(spec.id){
    case 'stv':{const m=stv.exec(p);return !!m?.[4] && m[1]+'/'+m[3]===spec.key;}
    case 'dth':{const m=dth.exec(p);return !!m?.[2] && m[1]===spec.key;}
    case 'tat':return p.startsWith(spec.key+'/chuong/')&&/\/chuong\/\d+\/?$/.test(p);
    case 'wiki':return p.startsWith(spec.key+'/')&&!u.search;
    case 'htc':return p.startsWith('/doc-truyen/'+spec.key+'/chuong/');
    case 'sho':return /^\/doc-online\/[^/]+\/\d+\/?$/.test(p);
    case 'hh':return p.startsWith(spec.key+'/chuong-');
    default:return u.href!==spec.url;
  }
}
function chapterNumber(name){
  const m=clean(name).match(/^(?:(?:chương|chapter|chap|hồi)\s*|#)(\d{1,7})(?!\d|[.,]\d)/iu);
  return m?Number(m[1]):null;
}
function pageCatalog(html,address,spec){
  const $=cheerio.load(html);
  if(isBlocked($))throw Error('Website yêu cầu xác minh. Hãy mở cửa sổ nguồn.');
  $('script,style,template,noscript,header nav,footer,aside,.comment,.comments,[hidden],[aria-hidden="true"]').remove();
  let title=clean($('h1').first().text()||$('meta[property="og:title"]').attr('content')||$('title').text());
  if(spec.id==='sho')title=clean($('h2').first().text())||title.split(' | ')[0];
  if(spec.id==='htc')title=clean($('#storyTitleLink').text())||title;
  title=title.replace(/\s*[-–|]\s*[\d.,]+ chương.*$/iu,'').replace(/^Mục lục\s*[:–-]?\s*/iu,'').slice(0,160);
  const chapters=[],pages=[],visited=new Set();
  const pick={
    stv:'#chaptercontainerinner a, #chapterlist a, .listchapitem, a[href*="/truyen/"]',
    dth:'a[href], [data-href], [data-url],button,[role="link"],[role="button"]',sho:'.dropdown-menu a[href*="/doc-online/"], .chapter-list a[href*="/doc-online/"]',
    wiki:'#mw-content-text .mw-parser-output a[href]',htc:'a[href*="/doc-truyen/"]',
    generic:'.chapter-list a, .list-chapter a, #chapter-list a, #list-chapter a, #muc-luc a, .list-chapters a, a[href*="/chuong-"],a[href*="/chuong/"]'
  }[spec.id]||'a[href]';
  let unresolved=0;
  const visibleIds=$('.listchapitem[id]').toArray().filter(n=>n.attribs.id);
  const numbered=spec.id==='stv' && spec.key.startsWith('jjwxc/') && visibleIds.length>=2 &&
    visibleIds.every(n=>clean($(n).text()).match(/^\[(\d+)\]/)?.[1]===n.attribs.id);
  $(pick).each((_,el)=>{
    const a=$(el);
    if(a.closest('.pagination, .pager, [role="navigation"]').length)return;
    const copy=a.clone();
    copy.find('time,small,.badge,svg,.date,.time,.status,.text-muted,.ml-ngay,script').remove();
    let label=clean(copy.text()||a.attr('title')).replace(/^#\d+\s+(?=Chương\s)/iu,'').replace(/\s+\d{1,2}\/\d{1,2}\/\d{4}$/,'').replace(/\s*Đang đọc$/iu,'').trim();
    if(!label||/^(?:đọc (?:ngay|tiếp|từ đầu)|chương (?:trước|sau|tiếp)|mục lục|bắt đầu đọc)$/iu.test(label))return;
    if(spec.id==='generic' && !/^(?:chương|chapter|chap|hồi|ngoại truyện|mở đầu|kết thúc)\s*/iu.test(label))return;
    let raw=a.attr('href')||a.attr('data-href')||a.attr('data-url');
    let jump=false;
    const locked=a.is('.vip,.locked,[data-locked="true"]')||a.find('.icon-lock,.fa-lock').length>0;
    if(spec.id==='stv' && a.hasClass('listchapitem') && (!raw||raw==='about:blank'||raw==='#')){
      const chapterId=a.attr('id')||a.attr('data-chapter-id')||(numbered&&label.match(/^\[(\d+)\]/)?.[1])||'';
      if(!/^[\w-]+$/.test(chapterId||''))jump=true;
      else raw=spec.url+chapterId+'/';
    }
    if(spec.id==='dth'&&(!raw||raw==='#')&&/^Chương\s+\d+/iu.test(label))jump=true;
    if(jump){
      const entryText=clean(a.text());
      const key=spec.url+'#item-'+encodeURIComponent(entryText.slice(0,170));
      if(visited.has(key)){unresolved++;return;}
      visited.add(key);
      const pretty=label.replace(/^\[\d+\]\s*(?=chương)/iu,'').replace(/::+/,':');
      chapters.push({url:key,label:pretty.slice(0,200),num:chapterNumber(pretty),locked,jump:entryText.slice(0,600)});
      return;
    }
    if(!raw||raw.startsWith('#'))return;
    let url;
    try{url=canonical(new URL(raw,address));}catch{return;}
    if(!accepts(spec,url))return;
    const u=new URL(url);
    if(spec.id==='stv'||spec.id==='dth'){u.search='';u.pathname=u.pathname.replace(/\/+$/,'')+(spec.id==='stv'?'/':'');}
    if(visited.has(u.href))return;
    visited.add(u.href);
    label=label.replace(/^\[\d+\]\s*(?=chương)/iu,'').replace(/::+/,':');
    const num=chapterNumber(label);
    chapters.push({url:u.href,label:label.slice(0,200),num,locked});
  });
  $('a[href]').each((_,el)=>{
    const a=$(el),href=a.attr('href');
    if(!href||href.startsWith('#'))return;
    const name=clean(a.attr('aria-label')||a.text());
    if(!a.is('[rel="next"],.next,.page-link')&&!a.closest('.pagination,.pager,nav[aria-label*="trang"]').length &&
       !/^(?:trang (?:sau|tiếp)|xem thêm chương|[›»→])$/iu.test(name))return;
    try{
      const u=new URL(canonical(new URL(href,address)));
      if(u.origin!==spec.origin||accepts(spec,u.href)&&spec.id!=='generic')return;
      if(u.pathname.replace(/\/+$/,'')===new URL(spec.url).pathname.replace(/\/+$/,'')||u.pathname.startsWith(new URL(spec.url).pathname.replace(/\/+$/,'')+'/trang/'))pages.push(u.href);
    }catch{}
  });
  const countText=clean($('#noofchapter').text());
  const declared=clean($('title').text()+' '+$('h1,h2,h3,.chapter-count,[data-chapter-count]').text()).match(/([\d.,]+)\s+chương(?:\s|$|[).,|])/iu);
  const total=spec.id==='dth'?clean($('body').text()).match(/tất cả chương\s*([\d.,]+)/iu):null;
  const expected=Math.max(Number(total?.[1].replace(/\D/g,''))||0,Number(countText.replace(/\D/g,''))||0,Number(declared?.[1]?.replace(/\D/g,''))||0);
  return {title,chapters,pages,expected,unresolved};
}
function inspectOrder(chapters,expected=0){
  const numbers=chapters.map(c=>c.num).filter(Number.isSafeInteger);
  const gaps=[],duplicates=[];
  const seen=new Set();
  let previous=0;
  for(const n of numbers){
    if(seen.has(n)&&duplicates.length<30)duplicates.push(n);
    seen.add(n);
  }
  // A mislabeled duplicate must not make the previous hundred items look missing.
  // Keep the actual catalog order intact for downloading and resuming.
  for(const n of [...seen].sort((a,b)=>a-b)){
    if(n>previous+1 && gaps.length<30)gaps.push(previous+1===n-1?String(n-1):(previous+1)+'–'+(n-1));
    previous=n;
  }
  return {gaps,duplicates,locked:chapters.filter(x=>x.locked).length,missing:Math.max(0,expected-chapters.length)};
}
async function discover(link,read){
  const spec=bookSpec(link);
  let pending=[spec.url],title='',expected=0,unresolved=0;
  const seen=new Set(),all=new Map();
  while(pending.length){
    const page=pending.shift();
    if(seen.has(page))continue;
    if(seen.size>=200)throw Error('Mục lục vượt 200 trang. Hãy chọn nguồn có danh sách gọn hơn.');
    seen.add(page);
    const data=await read(page,'catalog',spec);
    if(new URL(data.url).origin!==spec.origin)throw Error('Nguồn đã đổi tên miền. Hãy dán đường dẫn sau khi chuyển trang.');
    const part=pageCatalog(data.html,data.url,spec);
    if(!title)title=part.title;
    unresolved+=part.unresolved;expected=Math.max(expected,part.expected);
    for(const c of part.chapters)if(!all.has(c.url))all.set(c.url,c);
    if(all.size>20000)throw Error('Mục lục vượt 20.000 chương.');
    pending=[...new Set([...pending,...part.pages.filter(x=>!seen.has(x))])];
  }
  if(!all.size)throw Error(unresolved?'Trang chưa cung cấp đường dẫn chương. Hãy mở nguồn và kiểm tra mục lục.':'Chưa thấy liên kết chương. Hãy thử dán link mục lục đầy đủ hoặc dùng chế độ một chương.');
  const chapters=[...all.values()];
  const nums=chapters.map(c=>c.num).filter(Number.isSafeInteger);
  if(nums.length>=2 && nums[0]>nums.at(-1) && nums.every((n,i)=>!i||nums[i-1]>=n))chapters.reverse();
  const info=inspectOrder(chapters,expected);
  return {url:spec.url,title:title||new URL(spec.url).hostname,chapters,expected,unresolved,info};
}
module.exports={canonical,bookSpec,accepts,chapterNumber,discover,inspectOrder,pageCatalog};
