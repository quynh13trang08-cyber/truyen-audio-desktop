const fs=require('node:fs'),vm=require('node:vm'), assert=require('node:assert/strict')
class El{
 constructor(tag){this.tag=tag;this.childNodes=[];this.value='';this.style={};this.dataset={};this.textContent='';this.classList={toggle(){},add(){},remove(){}};this.handlers={}}
 replaceChildren(){this.childNodes=[]}
 append(...nodes){this.childNodes.push(...nodes)}
 addEventListener(key,fn){this.handlers[key]=fn}
 click(){if(!this.disabled)return this.handlers.click?.({target:this})}
 focus(){} getBoundingClientRect(){return {top:0,bottom:300}} scrollIntoView(){} showModal(){this.open=true}close(){this.open=false}pause(){this.paused=true}load(){this.currentTime=0}removeAttribute(){this.src=''}
 async play(){this.paused=false;this.currentTime=0;this.duration=8}
 querySelectorAll(){return []}
}
const wait=ms=>new Promise(r=>setTimeout(r,ms))
require('node:test').test('renderer preserves inputs on disk error, isolates edits and follows queue and parts',async()=>{
 const dir=__dirname+'/../src/', els={},D=id=>els[id]??=new El(id)
 let p='file',events=[],stored=[],timer=0,sequence=new Map(),fail=false,alerts=[]
 const fixture={library:[{id:'a',title:'Truyện A',createdAt:'2026-12-02',content:'Chương 1: Buổi sáng\nMặt trời vừa lên.\n\nChương 3: Buổi tối\nMặt trời đã lặn.',progress:0},{id:'b',title:'Truyện B',createdAt:'2026-12-02',content:'Chương 1: Ngôi nhà\nNgôi nhà bên suối.',progress:0}],settings:{}}
 const document={body:new El(),getElementById:D,createElement:t=>new El(t),createDocumentFragment:()=>new El(),querySelectorAll:()=>[],querySelector:()=>({dataset:{source:p}}),addEventListener(){}}
 const speechSynthesis={paused:false,addEventListener(){},getVoices:()=>[{name:'vi',lang:'vi-VN',voiceURI:'vi'}],cancel(){this.paused=false},speak(u){events.push(u);u.onstart()},pause(){this.paused=true},resume(){this.paused=false}}
 let google=0, attempts=0,free=700,released=0;
 const api={offlineStatus:async()=>({freeMiB:free,totalMiB:3800,installed:true}),releaseOffline:async()=>{released++},offlineRead:async text=>{attempts++;return {wav:new Uint8Array([5]),duration:5,elapsedMs:145,loadMs:10,rssMiB:100,freeMiB:free,totalMiB:3800}},loadLibrary:async()=>structuredClone(fixture),saveLibrary:async d=>{if(fail)throw Error('Lỗi lưu mẫu');stored.push(structuredClone(d));return true},listSnapshots:async()=>[],getTtsStatus:async()=>({}),onFlushRequest(){},synthesizeSpeech:async()=>{google++;return {audioContent:'mock'}}}
 const env=vm.createContext({document,console,URL,Blob,queueMicrotask,window:{audioAPI:api,speechSynthesis,addEventListener(){}},Audio:El,SpeechSynthesisUtterance:class{constructor(text){this.text=text}},alert:s=>alerts.push(s),confirm:()=>true,setTimeout:(f,ms)=>{sequence.set(++timer,{f,ms});return timer},clearTimeout:id=>sequence.delete(id)})
 for(const script of ['player-utils.js','import-utils.js','voice-options.js','offline-player.js','renderer.js'])vm.runInContext(fs.readFileSync(dir+script,'utf8'),env,{filename:script})
 await wait(1)
 const s=vm.runInContext('state',env)
 const {openSelectedChapter:ch,openStory:open,addChapterToQueue:q,showView:view,stopSpeech:stop}=env
 const tick=ms=>{for(const [i,t] of [...sequence])if(t.ms===ms&&sequence.has(i)){sequence.delete(i);t.f()}}
 const reset=()=>{stop(false);env.clearSleepTimer();s.library=structuredClone(fixture.library);s.playQueue=[];s.settings.playQueue=[];s.settings.engine='windows';s.settings.replacementRules=[];fail=false;stored=[];s.pendingFile=null;p='file';open('a',true)}
 assert.equal(s.activeId,'a')
 view('add');p='paste';D('storyTitle').value='Mưa';D('pastedText').value='Giọt mưa bên hiên nhà.'
 fail=true
 assert.equal(await D('saveStory').click(),false)
 assert.equal(s.library.length,2);assert.ok(D('pastedText').value);assert.match(D('addStatus').textContent,/Chưa lưu/)
 fail=false
 assert.equal(await D('saveStory').click(),true);assert.equal(s.library.length,3);assert.equal(D('pastedText').value,'')
 reset();ch(0);D('playPause').click();events.at(-1).onboundary({charIndex:20});D('playPause').click()
 ch(1);await env.flushLibrary();assert.equal(stored.at(-1).library[0].progress,20)
 env.continueFromSavedPosition();assert.equal(s.position,20)
 D('editAllStory').click();const before=env.activeStory().content;D('editorText').value=before+' Một câu mới.'
 fail=true;await D('saveEditorText').click();assert.equal(env.activeStory().content,before)
 assert.ok(D('editorDialog').open);assert.ok(D('editorText').value.endsWith('mới.'))
 fail=false;await D('saveEditorText').click();assert.ok(env.activeStory().content.endsWith('mới.'))
 await D('undoEdit').click();assert.equal(env.activeStory().content,before)
 D('editAllStory').click();open('b');await D('saveEditorText').click()
 assert.equal(env.activeStory().content,fixture.library[1].content);env.closeTextEditor()
 reset();ch(1);D('playPause').click();D('playPause').click()
 D('rateSlider').handlers.input({target:{value:'2'}})
 D('playPause').click();assert.equal(events.at(-1).rate,2)
 D('forward30').click();assert.equal(s.position,env.activeStory().content.length);assert.equal(s.isPlaying,false)
 reset();Object.assign(s.library[0],{splitGroupId:'g',splitPartIndex:0})
 Object.assign(s.library[1],{splitGroupId:'g',splitPartIndex:1})
 ch(1);D('playPause').click();events.at(-1).onend();tick(1500)
 assert.equal(s.activeId,'b');assert.equal(s.isPlaying,true)
 reset();ch(0);q('b',0);D('playPause').click();D('editAllStory').click()
 events.at(-1).onend();tick(2000);assert.equal(s.activeId,'a');env.closeTextEditor()
 reset();ch(0);D('playPause').click();view('library')
 events.at(-1).onend();tick(2000);view('listen');assert.match(D('readingTitle').textContent,/Buổi tối/)
 reset();ch(0);D('playPause').click();D('playPause').click()
 D('nextChapter').click();assert.equal(s.isPlaying,false)
 assert.equal(google,0)
})
