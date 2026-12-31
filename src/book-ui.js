'use strict';
function initBookUI(){
  const api=window.audioAPI.books;
  let catalogTimer;
  let damaged=false,plan=null,job=null,running=false,pause=false,page=0,rejected=[],indexMap=new Map(),existing=null;
  const say=(message,warn=false)=>{
    $('bookShow').textContent=message.startsWith('Đang chờ xác minh')?'Mở trang xác minh':'Mở cửa sổ nguồn';
    $('bookStatus').textContent=message;$('bookStatus').classList.toggle('error',warn);
  };
  const errorText=e=>String(e?.message||e).replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'');
  const on=(id,fn)=>$(id).addEventListener('click',fn);
  const data=()=>job?.book||plan?.book;
  const target=()=>state.library.find(x=>x.webBook?.url===data()?.url);
  const activeRange=()=>job?[job.first,job.last]:[Number($('bookFirst').value)-1,Number($('bookLast').value)-1];
  function controls(){
    const locked=!!job||running;
    for(const id of ['bookUrl','bookAll','bookScan','bookFirst','bookLast','bookStart','urlBook'])$(id).disabled=locked;
    $('bookTab').classList.toggle('pending',locked);
    $('bookPause').hidden=!running;
    $('bookPause').disabled=pause;
    $('bookShow').hidden=!running||!/^https?:\/\/(?:www\.)?(?:sangtacviet\.(?:com|app)|dichtienghoa\.net)\//i.test($('bookUrl').value.trim());
    $('bookResume').hidden=running||!job;
    $('bookDiscard').hidden=running||(!job&&!damaged);
    $('bookSave').hidden=running||!job||!Object.keys(job.done).length;
    $('bookInfo').hidden=!data();
    $('fetchUrl').disabled=running||$('fetchUrl').textContent==='Đang tải...';
  }
  function drawList(){
    const book=data();if(!book)return;
    const list=book.chapters;
    const max=Math.ceil(list.length/50);
    page=Math.max(0,Math.min(max-1,page));
    const start=page*50;
    $('bookRows').textContent=list.slice(start,start+50).map((c,k)=>{
      const i=start+k;
      return (i+1)+'. '+c.label+(c.locked?' · Khóa':indexMap.has(c.url)?' · Đã lưu':job?.done[i]?' · Đã tải':'');
    }).join('\n');
    $('bookPage').textContent=(page+1)+' / '+max;
    $('bookPrev').disabled=page===0;$('bookNext').disabled=page===max-1;
  }
  function showRange(){
    const book=data();if(!book)return;
    const [a,b]=activeRange();
    const list=book.chapters;
    const error=a>b||!list[a]||!list[b];
    $('bookEnds').textContent=error?'Kiểm tra lại hai số thứ tự.':(b-a+1)+' mục · '+list[a].label+' → '+list[b].label;
    $('bookBar').max=error?1:b-a+1;
  }
  function sync(){
    existing=target();
    indexMap=new Map((existing?.webBook?.items||[]).map(x=>[x.url,x]));
    const book=data();
    controls();
    if(!book)return;
    const info=book.info;
    const alerts=[];
    if(book.unresolved||info.missing)alerts.push('Mục lục chưa đủ. Còn ít nhất '+Math.max(book.unresolved,info.missing)+' mục chưa có link.');
    if(info.gaps.length)alerts.push('Có thể thiếu số chương '+info.gaps.join(', ')+'.');
    if(info.duplicates.length)alerts.push('Trùng số chương '+info.duplicates.join(', ')+'.');
    if(info.locked)alerts.push(info.locked+' chương có khóa sẽ được bỏ qua.');
    $('bookWarning').textContent=alerts.length?'Toàn bộ mục lục · '+alerts.join(' '):'';
    $('bookUrl').value=book.url;
    $('bookName').textContent=book.title;
    $('bookSummary').textContent=book.chapters.length+' mục · '+new URL(book.url).hostname+(existing?' · Đã lưu '+indexMap.size+' chương trong thư viện':'');
    $('bookFirst').max=$('bookLast').max=book.chapters.length;
    $('bookFirst').value=job?job.first+1:1;
    $('bookLast').value=job?job.last+1:book.chapters.length;
    drawList();showRange();
    count();
  }
  function count(){
    const [start,end]=activeRange();
    let amount=0;
    if(job)for(let i=start;i<=end;i++)if(job.done[i]||indexMap.has(job.book.chapters[i].url))amount++;
    $('bookBar').value=amount;
    $('bookCounter').textContent=job?amount+' / '+(end-start+1)+' đã có · '+rejected.length+' cần kiểm tra':'';
    $('bookProblems').hidden=!rejected.length;
    $('bookErrorCount').textContent=rejected.length+' mục cần kiểm tra';
    $('bookErrors').textContent=rejected.slice(0,100).join('\n');
    return amount;
  }
  function alive(){
    if(!libraryReady||writing||restoring||$('editorDialog').open)throw Error('Hoàn tất thao tác thư viện trước khi lưu. Tiến độ tải vẫn được giữ.');
  }
  async function save(){
    alive();
    const old=target();
    if(old!==existing)throw Error('Truyện đã thay đổi trong lúc tải. Hãy bấm Tải tiếp để đối chiếu lại.');
    const records=await api.take(job.id);
    alive();
    if(target()!==old)throw Error('Truyện đã thay đổi. Hãy tải tiếp để kiểm tra lại.');
    const book=job.book;
    const {content,added,webBook}=BookMerge.gather(old,book,records);
    let ok=true;
    if(added&&old){
      ok=await applyContentChange(old,content,'Cập nhật '+added+' chương',{webBook});
    }else if(added){
      const item={id:'book-'+job.id,title:book.title,source:'url',sourceUrl:book.url,createdAt:new Date().toISOString(),
        progress:0,content,webBook};
      ok=await commitChange([item,...state.library]);
      if(ok)renderLibrary();
    }
    if(!ok)throw Error('Chưa ghi được thư viện. Kiểm tra ổ đĩa rồi bấm Lưu phần đã tải.');
    const missing=book.info.missing||book.unresolved||book.info.gaps.length||book.info.duplicates.length;
    const partial=webBook.items.length!==book.chapters.length;
    const message=added?'Đã lưu thêm '+added+' chương · Thư viện có '+webBook.items.length+' chương của “'+book.title+'”.':'Không có chương mới trong khoảng này.';
    await api.discard(job.id);
    job=null;plan=null;existing=null;page=0;
    say(message+(missing?' Kiểm tra lại các số chương thiếu hoặc trùng.':partial?' Đã lưu một phần. Bấm Cập nhật chương mới trên thẻ truyện để tải các chương còn lại.':''),!!missing);
    toast(message);
  }
  async function process(){
    const book=job.book;
    rejected=[];sync();
    const used=new Set([...indexMap.values()].map(c=>c.digest));
    for(const key of Object.values(job.done))used.add(key);
    for(let i=job.first;i<=job.last;i++){
      if(pause)break;
      const c=book.chapters[i];
      if(job.done[i]||indexMap.has(c.url))continue;
      say('Đang tải mục '+(i+1)+' · '+c.label);
      try{
        if(c.locked)throw Error('Có khóa');
        const key=await api.step(job.id,i,Array.from(indexMap.values(),x=>x.digest));
        if(used.has(key))throw Error('Trùng nội dung đã lưu');
        job.done[i]=key;used.add(key);
      }catch(e){
        const error=errorText(e);
        if(pause)break;
        rejected.push((i+1)+'. '+c.label+' — '+error);
        if(!c.locked&&(!/trùng nội dung|nội dung trùng/iu.test(error)||rejected.length>=3)){
          say('Đã dừng ở mục '+(i+1)+'. '+error+' Có thể tải tiếp hoặc lưu phần đã có.',true);
          count();drawList();return;
        }
      }
      count();
      if(i>=page*50&&i<(page+1)*50)drawList();
    }
    if(pause){say('Đã tạm dừng. Những chương tải xong được giữ trên máy.');return;}
    if(rejected.length){say('Còn '+rejected.length+' mục có khóa hoặc bị trùng. Xem chi tiết bên dưới.',true);return;}
    if(!Object.keys(job.done).length){
      await api.discard(job.id);job=null;plan=null;
      say('Không có chương mới trong khoảng này. Các chương đã lưu được giữ nguyên.');toast('Không có chương mới.');return;
    }
    await save();
  }
  async function run(operation){
    if(running)return;
    clearTimeout(catalogTimer);
    pause=false;running=true;controls();
    try{await operation();}
    catch(e){say(pause?'Đã dừng. Có thể tiếp tục từ chương chưa tải.':errorText(e),!pause);}
    finally{
      if(!pause&&plan&&!job&&/^https:\/\/(?:www\.)?sangtacviet\.(?:com|app)\//i.test(plan.book.url)){
        // Give the user a short window to choose a range on an already open
        // catalog, then release the site window on low-memory machines.
        catalogTimer=setTimeout(()=>{
          if(!running&&$('fetchUrl').textContent!=='Đang tải...')void api.close().catch(()=>{});
        },90000);
      }else await api.close().catch(()=>{});
      running=false;pause=false;controls();
      if(job){count();drawList();}
    }
  }
  async function start(){
    showRange();
    const [a,b]=activeRange();
    const list=plan.book.chapters;
    if(!list[a]||!list[b]||a>b)throw Error('Khoảng tải phải nằm trong danh sách chương.');
    job=await api.begin(plan.id,a,b);
    await process();
  }
  async function scan(all){
    if(job)throw Error('Đang có truyện tải dở.');
    const url=$('bookUrl').value.trim();
    if(!url)throw Error('Hãy dán một đường dẫn truyện.');
    if($('fetchUrl').textContent==='Đang tải...')throw Error('Hãy đợi tải xong chương đang xem trước.');
    plan=null;page=0;rejected=[];controls();$('bookProblems').hidden=true;
    say('Đang đọc mục lục từ trang nguồn…');
    plan=await api.scan(url);
    sync();
    if(pause)return;
    const book=plan.book;
    if(all&&!book.unresolved&&!book.info.missing)await start();
    else say(book.unresolved||book.info.missing?'Nguồn chưa cung cấp đủ liên kết. Chỉ những mục có trong danh sách bên dưới mới tải được.':'Chọn theo số thứ tự trong mục lục rồi bấm Tải khoảng đã chọn.');
  }
  function openBook(url){
    setSource('book');showView('add');
    if(job||running){toast('Đang có một lượt tải. Hãy tiếp tục hoặc bỏ lượt này trước.');return;}
    $('bookUrl').value=url;run(()=>scan(true));
  }
  $('bookUrl').addEventListener('keydown',e=>{
    if(e.key==='Enter'&&!running&&!job){e.preventDefault();run(()=>scan(true));}
  });
  on('urlBook',()=>openBook($('storyUrl').value.trim()));
  on('bookAll',()=>run(()=>scan(true)));
  on('bookScan',()=>run(()=>scan(false)));
  on('bookStart',()=>run(start));
  on('bookShow',async()=>{if(!await api.show())toast('Nguồn này không cần mở cửa sổ riêng.');});
  on('bookPause',()=>{
    pause=true;controls();say('Đang dừng sau yêu cầu hiện tại…');void api.close();
  });
  on('bookResume',()=>run(process));
  on('bookSave',()=>run(async()=>{
    if(confirm('Lưu các chương đã nhận rồi kết thúc lượt này? Có thể bổ sung sau bằng Cập nhật chương mới.')){sync();await save();}
  }));
  on('bookDiscard',()=>run(async()=>{
    if(!confirm('Bỏ dữ liệu tải dở? Truyện trong thư viện được giữ nguyên.'))return;
    await api.discard(job?.id);damaged=false;job=null;plan=null;rejected=[];page=0;$('bookProblems').hidden=true;
    say('Đã bỏ lượt tải.');
  }));
  on('bookPrev',()=>{page--;drawList();});
  on('bookNext',()=>{page++;drawList();});
  for(const id of ['bookFirst','bookLast'])$(id).addEventListener('input',showRange);
  $('bookUrl').addEventListener('input',()=>{if(!job&&!running){plan=null;controls();say('Bấm Tải cả bộ hoặc xem mục lục trước.');}});
  window.audioAPI.onBookNotice(message=>{
    if(running)say(message,message.startsWith('Đang chờ xác minh'));
    else $('addStatus').textContent=message;
    if(message.startsWith('Đang chờ xác minh'))toast('Cần xác minh trên trang nguồn. Tiến độ tải được giữ.');
  });
  running=true;controls();
  api.resume().then(saved=>{
    if(!saved)return;
    job=saved;sync();say('Có lượt tải dở. Bấm Tải tiếp để tiếp tục từ những mục còn thiếu.');
    toast('Đang tải dở “'+job.book.title+'”. Vào Thêm truyện → Tải cả bộ.');
  }).catch(e=>{
    damaged=true;say('Không đọc được lượt tải dở. '+errorText(e),true);$('bookDiscard').hidden=false;
  }).finally(()=>{running=false;controls();});
  return {update:story=>openBook(story.webBook.url)};
}
