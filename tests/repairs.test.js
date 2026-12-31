'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {createLibraryStore,mergeLibraries}=require('../src/library-store');
const {decodeTextFile}=require('../src/text-file');
const {headings,mapStory,nextPart,replaceText}=require('../src/player-utils');
const {appendChapters}=require('../src/import-utils');
const data=n=>({library:[{id:'book',title:'Truyện '+n,content:'Nội dung '+n,progress:1}],settings:{rate:1}});
async function setup(t,options){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'truyenaudio-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const file=path.join(dir,'library.json');
  return {dir,file,store:createLibraryStore(file,options)};
}
test('only a validated restore can recover when both files are unreadable',async t=>{
  const {dir,file,store}=await setup(t);
  await fs.writeFile(file,'bad-primary');
  await fs.writeFile(file+'.bak','bad-backup');
  await assert.rejects(store.load());
  await assert.rejects(store.save(data(1)));
  await assert.rejects(store.restore({library:[{}]}));
  assert.equal(await fs.readFile(file,'utf8'),'bad-primary');
  await store.restore(data(2));
  await store.save(data(3));
  const rescue=path.join(dir,'recovery');
  const bytes=await Promise.all((await fs.readdir(rescue)).map(n=>fs.readFile(path.join(rescue,n),'utf8')));
  assert.ok(bytes.includes('bad-primary') && bytes.includes('bad-backup'));
  assert.deepEqual(await store.load(),data(3));
});
test('pre-restore snapshot survives repeated saves and can roll back',async t=>{
  const {file,store}=await setup(t);
  await store.save(data(1));
  await store.restore(data(2));
  const [name]=await store.snapshots();assert.ok(name);
  for(let i=3;i<9;i++)await store.save(data(i));
  const fresh=createLibraryStore(file);
  await fresh.restore(await fresh.readSnapshot(name));
  assert.deepEqual(await fresh.load(),data(1));
  assert.equal((await fresh.snapshots()).length,2);
  await assert.rejects(fresh.readSnapshot('invalid'));
});
test('merge leaves current settings, skips exact duplicates and keeps id conflicts separate',()=>{
  const a=data(1),b=data(2);
  b.settings.rate=2;
  b.library.push(a.library[0]);
  const result=mergeLibraries(a,b);
  assert.equal(result.library.length,2);
  assert.equal(result.settings.rate,1);
  assert.notEqual(result.library[0].id,result.library[1].id);
});
test('progress journal survives restart, participates in restore and never rewrites the book',async t=>{
  const {store,file}=await setup(t);
  await store.save(data(1));
  const raw=await fs.readFile(file,'utf8');
  await store.saveProgress({rows:[{id:'book',position:6,time:1754}],lastPlayedId:'book'});
  assert.equal(await fs.readFile(file,'utf8'),raw);
  const fresh=createLibraryStore(file);
  const read=await fresh.load();
  assert.equal(read.library[0].progress,6);assert.equal(read.library[0].lastPlayedAt,1754);
  assert.equal(read.settings.lastPlayedId,'book');
  await fresh.restore(data(2));
  assert.deepEqual(await fresh.load(),data(2));
  assert.equal((await fresh.readSnapshot((await fresh.snapshots())[0])).library[0].progress,6);
});
test('refuse an oversized restore without rotating any files',async t=>{
  const {file,store}=await setup(t,{maxChars:180});
  await store.save(data(1));
  const big=data(2);big.library[0].content='a'.repeat(220);
  await assert.rejects(store.restore(big));
  assert.deepEqual(await store.load(),data(1));assert.deepEqual(await store.snapshots(),[]);
  await assert.rejects(fs.access(file+'.bak'));
});
test('Vietnamese input works with UTF-8 and UTF-16 in both byte orders',()=>{
  const sample='Chương 1\nTrời mưa ở Huế, em vẫn chờ.';
  for(const bom of ['','\ufeff']){
    const s=bom+sample.replace('\n','\r\n');
    assert.equal(decodeTextFile(Buffer.from(s)).content,sample);
    const le=Buffer.from(s,'utf16le');
    assert.equal(decodeTextFile(le).content,sample);
    assert.equal(decodeTextFile(le.swap16()).content,sample);
  }
  assert.equal(decodeTextFile(Buffer.from([0x61,0xec]),'windows-1258').content,'á');
  assert.throws(()=>decodeTextFile(Buffer.from([255,250,255])));
});
test('same chapter numbers across volumes are sorted and replaced only in their volume',()=>{
  const old='Quyển 1\nChương 1\nA\nChương 2\nB\nQuyển 2\nChương 1\nC\nChương 3\nD';
  const res=appendChapters(old,'Quyển 2\nChương 2\nMới\nChương 1\nThay',{duplicateMode:'replace'});
  assert.equal(res.replacedCount,1);assert.equal(res.addedCount,1);
  assert.equal(res.content.replace(/\n+/g,' '),'Quyển 1 Chương 1 A Chương 2 B Quyển 2 Chương 1 Thay Chương 2 Mới Chương 3 D');
  const implicit=appendChapters(old,'Chương 2\nMới');
  assert.ok(implicit.content.includes('Mới'));assert.match(implicit.warnings.join(' '),/Quyển 2/);
});
test('inserting a chapter moves both listening progress and queued duplicate title',()=>{
  const old='Quyển 1\nChương 1\nA\nChương 3\nMưa đầu mùa.\nQuyển 2\nChương 1\nB';
  const next=appendChapters(old,'Quyển 1\nChương 2\nĐêm dài').content;
  const map=mapStory(old,next), q=headings(old).at(-1);
  assert.equal(map.remap(old.indexOf('đầu')),next.indexOf('đầu'));
  const item=map.queueEntry({storyId:'x',chapterStart:q.start,chapterTitle:q.title});
  assert.equal(item.chapterStart,next.lastIndexOf('Chương 1'));
  assert.equal(item.volume,'Quyển 2');
});
test('whole and partial edits remap progress and viewing positions independently',()=>{
  const s='Chương 1\nAnh thấy mưa. Anh chờ em về.';
  const r=replaceText(s,'anh','Người ấy',0,s.length,[s.indexOf('mưa'),s.indexOf('về')]);
  assert.deepEqual(r.positions,[r.content.indexOf('mưa'),r.content.indexOf('về')]);
  const after=s.replace('thấy','đã trông thấy');
  assert.equal(mapStory(s,after).remap(s.indexOf('chờ')),after.indexOf('chờ'));
  assert.equal(replaceText('a.$','.$','$&',0,3,[]).content,'a$&');
});
test('auto advance only accepts the immediately following part of the same set',()=>{
  const p={splitGroupId:'A',splitPartIndex:0},other={splitGroupId:'B',splitPartIndex:1};
  const q={...p,splitPartIndex:1};
  assert.equal(nextPart(p,[other,q]),q);
  assert.equal(nextPart(p,[other,{...q,splitPartIndex:2}]),null);
});
