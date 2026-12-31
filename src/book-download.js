'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const {atomicWrite}=require('./library-store');
const {discover,bookSpec,accepts,canonical,inspectOrder}=require('./book-source');
const {extractWebsiteChapter}=require('./web-import-utils');
const MAX_BOOK=36*1024*1024;
const hash=s=>createHash('sha256').update(s).digest('hex');
const fingerprint=s=>hash(s.normalize('NFC').replace(/\s+/gu,' ').trim());
const missing=e=>e.code==='ENOENT';
const wait=n=>new Promise(resolve=>setTimeout(resolve,n));
function createDownloads(directory,reader,delay=1300){
  let plan=null,job=null,busy=false,lastTime=0;
  const manifest=path.join(directory,'pending.json');
  const folder=j=>path.join(directory,j.id);
  const file=(j,i)=>path.join(folder(j),i+'.txt');
  async function exclusive(op){
    if(busy)throw Error('Đang thực hiện một lượt tải.');
    busy=true;
    try{return await op();}finally{busy=false;}
  }
  async function read(url,mode,spec,entry){
    if(lastTime)await wait(Math.max(0,delay+lastTime-Date.now()));
    try{return await reader(url,mode,spec,entry);}finally{lastTime=Date.now();}
  }
  function bounds(j,i){
    if(!Number.isSafeInteger(i)||i<j.first||i>j.last)throw Error('Số thứ tự chương ngoài khoảng đã chọn.');
    return j.book.chapters[i];
  }
  function get(id){
    if(!job||id!==job.id)throw Error('Lượt tải đã thay đổi. Vui lòng mở lại mục tải.');
    return job;
  }
  async function resume(){
    if(job)return job;
    try{
      if((await fs.stat(manifest)).size>32*1024*1024)throw Error('Mục lục đã lưu quá lớn.');
    }catch(e){if(missing(e))return null;throw e;}
    const j=JSON.parse(await fs.readFile(manifest,'utf8'));
    if(!/^[a-f0-9-]{36}$/.test(j.id)||!Array.isArray(j.book?.chapters)||j.first<0||j.first>j.last||!Number.isSafeInteger(j.first)||!Number.isSafeInteger(j.last)||j.last>=j.book.chapters.length)throw Error('Tệp tải dở không hợp lệ.');
    const spec=bookSpec(j.book.url);
    if(j.book.chapters.some(c=>c.jump?(!spec.dynamic||!c.url.startsWith(spec.url+'#item-')):!accepts(spec,canonical(c.url))))throw Error('Địa chỉ chương không thuộc truyện.');
    j.book.info=inspectOrder(j.book.chapters,j.book.expected);
    j.done={};j.size=0;
    for(const name of await fs.readdir(folder(j))){
      if(!/^\d+\.txt$/.test(name))continue;
      const i=Number(name.slice(0,-4));bounds(j,i);
      const body=await fs.readFile(file(j,i),'utf8');
      if(body.length<80||body.length>2000000||j.size+body.length>MAX_BOOK)continue;
      j.done[i]=fingerprint(body);j.size+=body.length;
    }
    job=j;return job;
  }
  async function scan(link){
    if(await resume())throw Error('Hãy tiếp tục hoặc bỏ lượt tải dở trước khi chọn truyện khác.');
    plan=null;
    const book=await discover(link,read);
    plan={id:randomUUID(),book};return plan;
  }
  async function begin(id,first,last){
    if(await resume()||!plan||plan.id!==id)throw Error('Hãy kiểm tra lại mục lục.');
    if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first<0||first>last||last>=plan.book.chapters.length)throw Error('Khoảng tải không hợp lệ.');
    const j={...plan,first,last,done:{},size:0};
    await fs.mkdir(folder(j),{recursive:true});
    await atomicWrite(manifest,JSON.stringify(j));
    job=j;plan=null;return j;
  }
  async function step(id,index,existing=[]){
    const j=get(id),c=bounds(j,index);
    if(j.done[index])return j.done[index];
    if(c.locked)throw Error('Chương có khóa. Đã bỏ qua.');
    const spec=bookSpec(j.book.url);
    const {html,url}=await read(c.jump?spec.url:c.url,'chapter',spec,{...c,ordinal:index});
    if(!accepts(spec,url)||!c.jump&&new URL(url).pathname.replace(/\/+$/,'')!==new URL(c.url).pathname.replace(/\/+$/,''))throw Error('Website chuyển hướng sang chương khác. Đã dừng để kiểm tra.');
    const chapter=extractWebsiteChapter(html,url);
    const body=chapter.content;
    if(j.size+body.length>MAX_BOOK)throw Error('Bộ truyện quá lớn. Hãy lưu phần đã tải.');
    const key=fingerprint(body);
    if(Object.values(j.done).includes(key)||existing.includes(key))throw Error('Nội dung trùng chương khác.');
    await atomicWrite(file(j,index),body);
    j.done[index]=key;j.size+=body.length;return key;
  }
  async function take(id){
    const j=get(id),records=[];
    for(const k of Object.keys(j.done)){
      const i=Number(k);bounds(j,i);
      const body=await fs.readFile(file(j,i),'utf8');
      if(fingerprint(body)!==j.done[k])throw Error('Nội dung tải dở đã thay đổi. Hãy mở lại ứng dụng.');
      records.push({i,body,digest:j.done[k]});
    }
    return records;
  }
  async function discard(id){
    if(job&&job.id!==id)throw Error('Không đúng lượt tải.');
    if(!job&&id)throw Error('Lượt tải không còn tồn tại.');
    await fs.rm(manifest,{force:true});
    const old=job;job=null;plan=null;
    if(old)await fs.rm(folder(old),{recursive:true,force:true}).catch(()=>{});
    return true;
  }
  const ops={scan,begin,step,take,resume,discard};
  return Object.fromEntries(Object.entries(ops).map(([k,f])=>[k,(...a)=>exclusive(()=>f(...a))]));
}
module.exports={createDownloads,MAX_BOOK};
