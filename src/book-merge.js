'use strict';
const BookMerge=(()=>{
  function heading(c,i){
    let label=c.label.trim().replace(/\s+/gu,' ');
    if(!/^(chương|hồi|chapter)\s+/iu.test(label))label='Chương '+(i+1)+' · '+label;
    return [...label].slice(0,96).join('').trim();
  }
  function gather(story,book,records){
    const old=story?.webBook?.items||[];
    const indices=new Map(book.chapters.map((c,i)=>[c.url,i]));
    const byIndex=new Map(),hashes=new Set();
    let prev=-1,offset=0;
    if(story){
      if(!old.length || story.webBook.url!==book.url)throw Error('Thông tin nguồn đã thay đổi.');
      for(let k=0;k<old.length;k++){
        const entry=old[k],i=indices.get(entry.url);
        if(i===undefined||i<=prev)throw Error('Mục lục nguồn đã đổi thứ tự hoặc mất chương cũ. Thư viện được giữ nguyên.');
        prev=i;
        if(!story.content.startsWith(entry.heading+'\n',offset))throw Error('Tiêu đề chương đã chỉnh sửa. Không tự động ghi đè lên bản hiện tại.');
        let end=story.content.length;
        if(k+1<old.length){
          const next='\n\n'+old[k+1].heading+'\n';
          end=story.content.indexOf(next,offset+entry.heading.length);
          if(end<0)throw Error('Không xác định được ranh giới chương cũ. Đã giữ nguyên truyện.');
        }
        byIndex.set(i,{entry,text:story.content.slice(offset,end)});
        hashes.add(entry.digest);offset=end+2;
      }
    }
    for(const {i,digest,body} of records){
      if(byIndex.has(i))continue;
      const c=book.chapters[i];
      if(hashes.has(digest))throw Error('Nội dung chương '+(i+1)+' bị trùng. Hãy kiểm tra nguồn.');
      hashes.add(digest);
      const h=heading(c,i);
      let text=body.trim(),line=text.split('\n',1)[0].trim();
      if(line===h||line===c.label)text=text.slice(line.length).trim();
      if(!text)throw Error('Chương chỉ có tiêu đề.');
      byIndex.set(i,{entry:{url:c.url,heading:h,digest},text:h+'\n\n'+text});
    }
    const list=[...byIndex.entries()].sort((a,b)=>a[0]-b[0]).map(x=>x[1]);
    if(!list.length)throw Error('Chưa có chương nào để lưu.');
    const content=list.map(x=>x.text).join('\n\n');
    if(content.length>36*1024*1024)throw Error('Bộ truyện vượt giới hạn 36 triệu ký tự. Hãy chọn khoảng ngắn hơn.');
    return {content,added:list.length-old.length,webBook:{url:book.url,items:list.map(x=>x.entry)}};
  }
  return {gather,heading};
})();
if(typeof module!=='undefined')module.exports=BookMerge;
