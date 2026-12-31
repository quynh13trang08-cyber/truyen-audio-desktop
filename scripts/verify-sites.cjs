'use strict';
// Optional network check in the temporary Windows smoke profile. No account,
// challenge solving, or automatic retries. Only aggregate counts enter logs.
async function checkSources(){
  const api=window.audioAPI.books;
  const cases=[
    ['DTH','https://dichtienghoa.net/truyen/3303'],
    ['STV','https://sangtacviet.com/truyen/jjwxc/1/8725299/21/'],
    ['TAT','https://truclamtruyen.com/truyen/tat-den']
  ];
  const results={};
  let notice='';
  window.audioAPI.onBookNotice(message=>{notice=message.includes('xác minh')?'verification':'waiting';});
  for(const [name,url] of cases){
    let started,timeout;
    notice='';
    const status=results[name]={};
    const timer=()=>{
      clearTimeout(timeout);
      timeout=setTimeout(()=>{void api.close();},24500);
    };
    try{
      timer();
      const p=await api.scan(url);
      status.list=p.book.chapters.length;
      status.locked=p.book.info.locked;
      const index=p.book.chapters.findIndex(c=>!c.locked&&(name!=='STV'||c.url===url));
      status.position=index+1;
      if(index<0)continue;
      started=await api.begin(p.id,index,index);
      timer();notice='';
      await api.step(started.id,index);
      const data=await api.take(started.id);
      status.received=data.length;
      status.characters=data[0]?.body.length||0;
    }catch(e){
      const reason=String(e.message);
      status.result=notice||(/ENOTFOUND|EAI_AGAIN|internet|network|ERR_|kết nối/i.test(reason)?'network':
        reason.match(/HTTP \d+/)?.[0]||(/đóng cửa sổ/.test(reason)?'timeout':'no-content'));
    }finally{
      clearTimeout(timeout);await api.close();
      if(started)await api.discard(started.id);
    }
  }
  return results;
}
module.exports=checkSources;
