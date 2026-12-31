'use strict';
// Optional network check in the temporary Windows smoke profile. No account,
// challenge solving, or automatic retries. Only aggregate counts enter logs.
async function checkSources(falooOnly=false){
  const api=window.audioAPI.books;
  const cases=[
    ['FALOO','https://sangtacviet.com/truyen/faloo/1/643050/'],
    ['DTH','https://dichtienghoa.net/truyen/3303'],
    ['STV','https://sangtacviet.com/truyen/jjwxc/1/8725299/21/'],
    ['TAT','https://truclamtruyen.com/truyen/tat-den']
  ];
  const results={};
  let notice='';
  window.audioAPI.onBookNotice(message=>{
    if(message.startsWith('Đang chờ xác minh')){
      notice='verification';
      // An unattended build cannot complete a reader's verification.
      void api.close();
    }else if(notice!=='verification')notice='waiting';
  });
  for(const [name,url] of cases){
    if(falooOnly&&name!=='FALOO')continue;
    let started,timeout;
    notice='';
    const status=results[name]={};
    const timer=()=>{
      clearTimeout(timeout);
      timeout=setTimeout(()=>{void api.close();},name==='FALOO'?42000:name==='STV'?35000:24500);
    };
    try{
      timer();
      const p=await api.scan(url);
      status.list=p.book.chapters.length;
      status.locked=p.book.info.locked;
      if(name==='FALOO'){
        const list=p.book.chapters;
        status.first=list[2]?.num;status.last=list[99]?.num;
        status.gaps=p.book.info.gaps;status.repeated=p.book.info.duplicates;
        status.placeholder=!!list[2]?.jump;
        if(status.first!==2||status.last!==99){status.result='list changed';continue;}
        started=await api.begin(p.id,2,99);
        status.samples=[];
        for(const i of [2,3,56,57,58,99]){
          if(list[i].locked)continue;
          timer();notice='';
          status.position=i+1;
          await api.step(started.id,i);
          const all=await api.take(started.id);
          const row=all.find(r=>r.i===i);
          status.samples.push([i+1,row?.body.length||0]);
          status.unique=new Set(all.map(v=>v.digest)).size;
        }
        continue;
      }
      const index=p.book.chapters.findIndex(c=>!c.locked&&(name!=='STV'||c.url===url));
      status.position=index+1;
      if(index<0)continue;
      const following=p.book.chapters[index+1];
      const pair=name==='STV'&&following&&!following.locked;
      started=await api.begin(p.id,index,pair?index+1:index);
      timer();notice='';
      await api.step(started.id,index);
      const data=await api.take(started.id);
      status.received=data.length;
      status.characters=data[0]?.body.length||0;
      if(pair){
        timer();notice='';
        await api.step(started.id,index+1);
        const more=await api.take(started.id);
        status.received=more.length;
        status.nextCharacters=more[1]?.body.length||0;
        status.different=more[0]?.digest!==more[1]?.digest;
      }
    }catch(e){
      const reason=String(e.message);
      status.result=/tên miền khác|Sai nguồn/.test(reason)?"origin":/liên kết chương/i.test(reason)?"link":/Tên chương không/.test(reason)?"wrong title":notice||(/ENOTFOUND|EAI_AGAIN|internet|network|ERR_|kết nối/i.test(reason)?'network':
        reason.match(/HTTP \d+/)?.[0]||(/đóng cửa sổ/.test(reason)?'timeout':'no-content'));
    }finally{
      clearTimeout(timeout);await api.close();
      if(started)await api.discard(started.id);
    }
  }
  return results;
}
module.exports=checkSources;
