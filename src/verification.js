'use strict';
// Only check visible UI labels and control metadata. Never inspect image data,
// answer values, tokens or iframe contents. This also runs in an isolated world.
function verificationVisible(doc) {
  const clean=s=>String(s||'').normalize('NFC').toLowerCase().replace(/\s+/g,' ').trim();
  if(/just a moment|checking your browser|attention required|access denied|xác minh bạn là người|captcha|403 forbidden/i.test(doc.title||''))return true;
  const visible=el=>{
    if(!el.getClientRects().length||el.closest('[hidden],[aria-hidden="true"]'))return false;
    if(typeof el.checkVisibility==='function'&&!el.checkVisibility({visibilityProperty:true,opacityProperty:true}))return false;
    return true;
  };
  const any=(selector,ok=()=>true)=>Array.from(doc.querySelectorAll(selector)).some(e=>ok(e)&&visible(e));
  if(any('#challenge-form,#cf-challenge-running,#cf-challenge-stage,iframe[src*="challenges.cloudflare.com"],iframe[src*="hcaptcha.com"],iframe[title*="captcha" i],.cf-turnstile,.g-recaptcha'))return true;
  const fields='input:not([type=hidden]),textarea';
  if(any(fields,el=>/captcha|mã (?:xác thực|xác minh|bảo mật|kiểm tra)|verification code|security code/.test(
    clean(['placeholder','aria-label','name','id'].map(key=>el.getAttribute(key)).join(' ')))))return true;
  if(any('dialog,[role="dialog"],.modal,.modal-title,.modal-header,[id*="captcha" i],[class*="captcha" i],form',el=>{
    const heading=clean([el.id,el.className,el.getAttribute('aria-label'),el.getAttribute('title')].join(' '));
    if(/captcha/.test(heading)&&el.matches('dialog,[role="dialog"],form,iframe,canvas,img,button,div,section'))return true;
    // Look at fixed labels only, never the content of an input or editable field.
    const captions=Array.from(el.querySelectorAll('label,button,h1,h2,h3,h4,h5,h6,.modal-title,[role="heading"]'));
    if(el.matches('.modal-title,.modal-header'))captions.push(el);
    return captions.some(c=>visible(c)&&/captcha|xác minh bạn là người|nhập mã xác thực/.test(clean(c.textContent).slice(0,110)));
  }))return true;
  return any('button,[role=button]',el=>/^xác thực$/i.test(clean(el.textContent))&&
    !!el.parentElement?.parentElement?.querySelector('input:not([type=hidden]),canvas'));
}
if(typeof module!=='undefined')module.exports=verificationVisible;
