'use strict';
// Keep one short look-ahead. Do not cache book text or speech on disk.
function createOfflinePlayer(api) {
  let next=null, url=null;
  function detach() {
    if (url) URL.revokeObjectURL(url);
    url=null;
  }
  function clear(release=false) {
    next=null;
    detach();
    if (release) api.releaseOffline().catch(()=>{});
  }
  function preload(session,index,text) {
    if (next?.session===session && next?.index===index && next?.text===text) return;
    next={session,index,text,promise:api.offlineRead(text).catch(()=>null)};
  }
  async function load(session,index,text) {
    const item=next;
    next=null;
    if (item && item.session===session && item.index===index && item.text===text) {
      const audio=await item.promise;
      if (audio) return audio;
    }
    return api.offlineRead(text);
  }
  function source(result) {
    detach();
    url=URL.createObjectURL(new Blob([result.wav],{type:'audio/wav'}));
    return url;
  }
  return {load,preload,source,detach,clear};
}
if (typeof module!=='undefined') module.exports={createOfflinePlayer};
