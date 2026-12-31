'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractWebsiteChapter } = require('../src/web-import-utils');
const url = 'https://example.com/truyen/chuong-1';
const p1 = 'Nhân vật bước ra khỏi căn nhà nhỏ, nhìn về phía chân trời đang dần sáng lên sau cơn mưa kéo dài.';
const p2 = 'Trên con đường ấy, những hàng cây xanh rì rào trong gió, và mọi người bắt đầu một ngày mới bình yên.';
const nav = '<div class="chapter-nav"><a href="/prev">Chương trước</a><a href="/toc">Mục lục</a><a href="/next">Chương sau</a></div>';
test('auto extracts common chapter container without navigation and excludes chrome', () => {
  const result = extractWebsiteChapter('<title>Chương 1</title><header>MENU</header><div id="chapter-c"><p>'+p1+'</p><div class="ads">QUẢNG CÁO</div><p>'+p2+'</p><div class="comments">BÌNH LUẬN</div></div><footer>FOOTER</footer>',url);
  assert.equal(result.method,'auto');
  assert.equal(result.title,'Chương 1');
  assert.equal(result.content,p1+'\n\n'+p2);
});
test('recognizes another chapter class and retains inline text and BR boundaries', () => {
  const result = extractWebsiteChapter('<div class="reading-content">Một &lt;hai&gt; <em>ba</em><br>'+p1+'<br>'+p2+'</div>',url);
  assert.equal(result.content,'Một <hai> ba\n\n'+p1+'\n\n'+p2);
});
test('automatic fallback and strict keep the bounded legacy extraction', () => {
  const html = '<title>Chương 1</title>'+nav+'<div><p>'+p1+'</p><p>'+p2+'</p></div>'+nav+'<p>OUTSIDE</p>';
  for (const mode of ['auto','strict']) {
    const result = extractWebsiteChapter(html,url,{mode});
    assert.equal(result.method,'strict');
    assert.ok(result.content.includes(p1)); assert.ok(result.content.includes(p2));
    assert.ok(!result.content.includes('OUTSIDE'));
  }
});
test('strict does not fall back to selector when navigation absent', () => {
  assert.throws(() => extractWebsiteChapter('<div id="chapter-c">'+p1+p2+'</div>',url,{mode:'strict'}),/điều hướng/);
});
test('manual CSS selector picks one region and refuses entire body and duplicate matches', () => {
  const html = '<div class="custom"><p>'+p1+'</p><p>'+p2+'</p></div><div class="duplicate">'+p1+'</div><div class="duplicate">'+p2+'</div>';
  assert.equal(extractWebsiteChapter(html,url,{mode:'selector',selector:'.custom'}).content,p1+'\n\n'+p2);
  for (const selector of ['body','main','.duplicate','[','']) assert.throws(() => extractWebsiteChapter(html,url,{mode:'selector',selector}));
});
test('rejects ambiguous, generic, short and challenge pages', () => {
  for (const html of [
    '<article>'+p1+p2+'</article>',
    '<div class="chapter-content">Ngắn</div>',
    '<div class="chapter-content">'+p1+'</div><div class="chapter-content">'+p2+'</div>',
    '<title>Just a moment...</title><div id="chapter-c">'+p1+p2+'</div>'
  ]) assert.throws(() => extractWebsiteChapter(html,url));
});

test('ignores hidden chapter clones and inline-style hidden content', () => {
  const html = '<div hidden><div class="chapter-content">'+p2+'</div></div><div id="chapter-c"><p>'+p1+'</p><div style="display: none">NOISE</div></div>';
  assert.equal(extractWebsiteChapter(html,url).content,p1);
});

test('Dich Tieng Hoa prefers observed paired button navigation and chapter heading', () => {
  const buttons = '<div><button>⬅ Chương trước</button><button>Mục lục</button><button>Chương sau ➡</button></div>';
  const bottom = '<div><button>⬅ Trước</button><button>Mục lục</button><button>Sau ➡</button></div>';
  const html = '<title>Trang truyện</title><h1>Chương 1: Khởi đầu</h1>'+buttons+'<div><a>Cập nhật lại nội dung</a><p>'+p1+'</p><p>'+p2+'</p></div>'+bottom;
  const result = extractWebsiteChapter(html,'https://dichtienghoa.net/truyen/3303/3366300');
  assert.equal(result.method,'strict');
  assert.equal(result.title,'Chương 1: Khởi đầu');
  assert.ok(result.content.includes(p1) && result.content.includes(p2));
  assert.ok(!result.content.includes('Cập nhật lại nội dung'));
});
test('source profiles reject known home and book listing URLs without taking page chrome', () => {
  for (const url of ['https://dichtienghoa.net/','https://dichtienghoa.net/truyen/3303','https://sangtacviet.com/','https://sangtacviet.com/truyen/jjwxc/1/8725299/']) {
    assert.throws(() => extractWebsiteChapter('<div id="chapter-c">'+p1+p2+'</div>',url),/mở một chương/);
  }
});
test('Sang Tac Viet chapter URL uses generic extraction if a standard chapter region is present', () => {
  const result = extractWebsiteChapter('<div class="chapter-content">'+p1+'</div>','https://sangtacviet.com/truyen/jjwxc/1/8725299/21/');
  assert.equal(result.content,p1);
  assert.match(result.methodLabel,/Sáng Tác Việt/);
});
test('Sang Tac Viet content container ignores exact repeated chapter title and noise',()=>{
  const html='<h1>Chương 10: Đi xa</h1><div id="content-container"><p>Chương 10: Đi xa</p><p>'+p1+'</p><nav>Quay lại</nav><p>'+p2+'</p></div>';
  const result=extractWebsiteChapter(html,'https://sangtacviet.com/truyen/jjwxc/1/8725299/21/');
  assert.equal(result.content,p1+'\n\n'+p2);
  assert.throws(()=>extractWebsiteChapter(html,url));
});
