'use strict';
// Runs in the reader's isolated document. Only use the book's visible
// bottom link. The caller validates the destination before requesting a click.
function bottomNext(doc,stage,expected){
  const links=doc.querySelectorAll('a#navnextbot[href]');
  if(links.length!==1)return '';
  const el=links[0];
  const label=(el.innerText||el.textContent||'').normalize('NFC').replace(/\s+/g,' ').trim();
  if(!/^(?:chương (?:sau|tiếp(?: theo)?)|next(?: chapter)?)(?:[\s\p{S}\p{P}\p{Co}]*)$/iu.test(label)||
     !el.getClientRects().length||el.closest('[hidden],[disabled],[inert],[aria-hidden="true"],[aria-disabled="true"],.disabled,.locked,.vip,[data-locked="true"]')||
     el.querySelector('.fa-lock,.icon-lock')||el.hasAttribute('download')||
     (el.target&&el.target.toLowerCase()!=='_self')||
     (el.checkVisibility&&!el.checkVisibility({visibilityProperty:true,opacityProperty:true})))return '';
  const href=el.href;
  if(!href||expected&&href!==expected)return '';
  if(stage==='scroll')el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  if(stage==='click'){
    const b=el.getBoundingClientRect();
    const hit=doc.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
    if(!expected||!hit||!el.contains(hit)||hit.closest('button,input,iframe,[role="dialog"]'))return '';
    el.click();
  }
  return href;
}
if(typeof module!=='undefined')module.exports=bottomNext;
