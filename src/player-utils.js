'use strict';

const PlayerUtils = (() => {
  function headings(text){
    const result=[],occurrences=new Map();
    let scope='',volume='';
    const re=/^\s*(?:#{1,6}\s*)?((?:chương|chapter|hồi|phần|quyển|tập)\s+[^\n]{1,100})\s*$/iu;
    for(const line of text.matchAll(/[^\n]+/gu)){
      const match=re.exec(line[0]);
      if(!match)continue;
      const title=match[1].trim();
      const normalized=title.normalize('NFC').toLocaleLowerCase('vi').replace(/\s+/gu,' ');
      const header=/^(?:quyển|tập|phần)\s/iu.test(title);
      const key=JSON.stringify([header?'':scope,normalized]);
      const n=(occurrences.get(key)||0)+1;
      occurrences.set(key,n);
      const id=key+'#'+n;
      if(header){scope=id;volume=title;}
      result.push({title,start:line.index,id,volume:header?'':volume});
    }
    if(!result.length)result.push({title:'Toàn bộ truyện',start:0,id:'intro'});
    else if(result[0].start)result.unshift({title:'Phần mở đầu',start:0,id:'intro'});
    return result;
  }
  function mapWithin(a,b,offset){
    if(a===b)return offset;
    let left=0,right=0;
    while(left<a.length && left<b.length && a[left]===b[left])left++;
    if(offset<=left)return offset;
    while(right<a.length-left && right<b.length-left && a[a.length-right-1]===b[b.length-right-1])right++;
    if(offset>=a.length-right)return b.length-(a.length-offset);
    for(const [pre,post] of [[24,32],[0,24],[20,0],[6,9]]){
      const start=Math.max(0,offset-pre);
      const key=a.slice(start,offset+post);
      if(key.length<4)continue;
      const match=b.indexOf(key);
      if(match>=0 && b.indexOf(key,match+1)<0)return match+offset-start;
    }
    return Math.min(b.length-right,offset);
  }
  function mapStory(before,after){
    const old=headings(before),now=headings(after);
    const lookup=new Map(now.map((c,i)=>[c.id,i]));
    function remap(position){
      const p=Math.max(0,Math.min(before.length,Number(position)||0));
      const i=chapterIndexAt(old,p),j=lookup.get(old[i].id);
      if(j===undefined)return mapWithin(before,after,p);
      const a=old[i].start,b=now[j].start;
      return b+mapWithin(before.slice(a,old[i+1]?.start),after.slice(b,now[j+1]?.start),p-a);
    }
    function queueEntry(q){
      const previous=old.find(c=>c.id===q.chapterId)||old.find(c=>c.start===q.chapterStart && c.title===q.chapterTitle);
      if(!previous)return null;
      let c=now[lookup.get(previous.id)];
      if(!c && old.length===now.length)c=now[old.indexOf(previous)];
      return c?{storyId:q.storyId,chapterStart:c.start,chapterTitle:c.title,chapterId:c.id,volume:c.volume||''}:null;
    }
    return {remap,queueEntry};
  }
  function replaceText(text,from,to,begin,end,positions){
    if(!from)throw Error('Thiếu nội dung cần tìm.');
    const pattern=new RegExp(from.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&'),'gi');
    const mapped=positions.slice();
    let count=0,delta=0;
    const changed=text.slice(begin,end).replace(pattern,(value,index)=>{
      const start=begin+index;
      for(let i=0;i<positions.length;i++){
        const p=positions[i];
        if(p>=start+value.length)mapped[i]+=to.length-value.length;
        else if(p>start)mapped[i]=start+delta+Math.min(to.length,p-start);
      }
      count++;delta+=to.length-value.length;
      if(delta+text.length>15*1024*1024)throw Error('Nội dung sau khi thay quá dài.');
      return to;
    });
    return {content:text.slice(0,begin)+changed+text.slice(end),positions:mapped,count};
  }
  function nextPart(story,library){
    if(!story?.splitGroupId || !Number.isInteger(story.splitPartIndex))return null;
    return library.find(s=>s.splitGroupId===story.splitGroupId && s.splitPartIndex===story.splitPartIndex+1)||null;
  }

  function chapterIndexAt(chapters, position) {
    if (!Array.isArray(chapters) || !chapters.length) return 0;
    let index = 0;
    for (let i = 0; i < chapters.length; i++) {
      if (Number(chapters[i].start) <= Number(position)) index = i;
      else break;
    }
    return index;
  }

  function chapterRange(chapters, index, contentLength) {
    const safeIndex = Math.max(0, Math.min(Number(index) || 0, (chapters || []).length - 1));
    const chapter = chapters?.[safeIndex] || { title: 'Toàn bộ truyện', start: 0 };
    return {
      index: safeIndex,
      title: chapter.title || 'Chương hiện tại',
      start: Math.max(0, Number(chapter.start) || 0),
      end: Number(chapters?.[safeIndex + 1]?.start ?? contentLength) || 0
    };
  }

  function estimateCharacterOffset(seconds, rate = 1, charsPerSecond = 12.5) {
    const amount = Number(seconds) || 0;
    const speed = Math.max(0.1, Number(rate) || 1);
    return Math.round(amount * charsPerSecond * speed);
  }

  function estimateCloudPosition(segment, currentTime, deltaSeconds, playbackRate = 1) {
    const duration = Number(segment?.duration);
    const length = Number(segment?.length);
    if (!segment || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(length) || length < 0) {
      return Math.max(0, Number(segment?.start) || 0);
    }
    const rate = Math.max(0.1, Number(playbackRate) || 1);
    const targetTime = (Number(currentTime) || 0) + (Number(deltaSeconds) || 0) * rate;
    return Math.max(0, Math.round((Number(segment.start) || 0) + length * (targetTime / duration)));
  }

  function normalizeQueue(queue, library) {
    const ids = new Set((Array.isArray(library) ? library : []).map(story => story?.id));
    return (Array.isArray(queue) ? queue : []).filter(item => item && ids.has(item.storyId)
      && Number.isFinite(Number(item.chapterStart)) && typeof item.chapterTitle === 'string')
      .map(item => ({ storyId: item.storyId, chapterStart: Number(item.chapterStart), chapterTitle: item.chapterTitle, ...(typeof item.chapterId==="string"?{chapterId:item.chapterId,volume:String(item.volume||"")}:{}) }));
  }

  function queueKey(item) {
    return `${item.storyId}:${item.chapterStart}:${item.chapterTitle}`;
  }

  return { headings,mapStory,replaceText,nextPart,chapterIndexAt, chapterRange, estimateCharacterOffset, estimateCloudPosition, normalizeQueue, queueKey };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = PlayerUtils;
