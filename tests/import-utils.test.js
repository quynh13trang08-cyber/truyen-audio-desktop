const test = require('node:test');
const assert = require('node:assert/strict');
const { parseChapterSections, appendChapters, countChapters } = require('../src/import-utils');

test('recognizes a chapter heading at the beginning of a TXT file', () => {
  const parsed = parseChapterSections('Chương 1: Mở đầu\nNội dung một.\n\nChương 2: Tiếp theo\nNội dung hai.');
  assert.equal(parsed.hasHeadings, true);
  assert.equal(parsed.blocks.length, 2);
  assert.equal(parsed.blocks[0].title, 'Chương 1: Mở đầu');
  assert.equal(countChapters(parsed.text), 2);
});

test('appends new chapters and keeps previous chapters in order', () => {
  const existing = 'Chương 1: Một\nNội dung 1.\n\nChương 2: Hai\nNội dung 2.';
  const incoming = 'Chương 3: Ba\nNội dung 3.\n\nChương 4: Bốn\nNội dung 4.';
  const result = appendChapters(existing, incoming);
  assert.equal(result.addedCount, 2);
  assert.equal(result.replacedCount, 0);
  assert.ok(result.content.indexOf('Chương 2: Hai') < result.content.indexOf('Chương 3: Ba'));
  assert.ok(result.content.indexOf('Chương 3: Ba') < result.content.indexOf('Chương 4: Bốn'));
});

test('skips exact duplicate chapters and conflicting chapters by default', () => {
  const existing = 'Chương 5: Phần năm\nNội dung cũ.';
  const incoming = 'Chương 5: Phần năm\nNội dung cũ.\n\nChương 6: Phần sáu\nNội dung khác.';
  const result = appendChapters(existing, incoming);
  assert.equal(result.exactDuplicateCount, 1);
  assert.equal(result.addedCount, 1);
  assert.equal(result.content.match(/Chương 5:/g).length, 1);
});

test('can replace a same-title chapter when requested', () => {
  const result = appendChapters('Chương 5: Phần năm\nNội dung cũ.', 'Chương 5: Phần năm\nNội dung mới.', { duplicateMode: 'replace' });
  assert.equal(result.replacedCount, 1);
  assert.match(result.content, /Nội dung mới/);
  assert.doesNotMatch(result.content, /Nội dung cũ/);
});

test('sorts all numerically numbered chapters by chapter number', () => {
  const result = appendChapters('Chương 2: Hai\nB\n\nChương 1: Một\nA', 'Chương 3: Ba\nC');
  assert.ok(result.content.indexOf('Chương 1: Một') < result.content.indexOf('Chương 2: Hai'));
  assert.ok(result.content.indexOf('Chương 2: Hai') < result.content.indexOf('Chương 3: Ba'));
  assert.equal(result.sortedByChapterNumber, true);
});

test('appends TXT without recognized headings as one raw content block and warns', () => {
  const result = appendChapters('Nội dung truyện cũ.', 'Đây là đoạn nội dung mới.', { fallbackTitle: 'Phần bổ sung' });
  assert.equal(result.addedCount, 1);
  assert.equal(result.warnings.length, 2);
  assert.match(result.content, /Nội dung truyện cũ\.\n\nĐây là đoạn nội dung mới\./);
});

test('keeps leading metadata text from the imported file', () => {
  const result = appendChapters('Chương 10: Mười\nĐã có.', 'Tên truyện: Ví dụ\nTác giả: A\n\nChương 11: Mười một\nNội dung mới.');
  assert.match(result.content, /Chương 11: Mười một\nTên truyện: Ví dụ\nTác giả: A/);
  assert.match(result.content, /Nội dung mới/);
});

test('splits a large TXT into independent parts near 50k-60k at chapter boundaries and preserves every character', () => {
  const chapters = [];
  for (let chapter = 1; chapter <= 12; chapter++) {
    const words = Array.from({ length: 25_000 }, (_, index) => `c${chapter}w${index}`);
    chapters.push(`Chương ${chapter}: Tiêu đề\n${words.join(' ')}`);
  }
  const source = chapters.join('\n\n');
  const parts = require('../src/import-utils').splitIntoStoryParts(source);
  assert.equal(parts.length, 6);
  assert.equal(parts.map(part => part.content).join(''), source);
  assert.deepEqual(parts.map(part => part.words), Array(6).fill(50_008));
  assert.ok(parts.every(part => part.content.startsWith('Chương ')));
});

test('uses paragraph boundaries if a single chapter is too large to keep whole', () => {
  const paragraphs = Array.from({ length: 20 }, (_, paragraph) =>
    Array.from({ length: 10_000 }, (_, index) => `p${paragraph}w${index}`).join(' ')
  );
  const source = paragraphs.join('\n\n');
  const parts = require('../src/import-utils').splitIntoStoryParts(source);
  assert.equal(parts.length, 4);
  assert.equal(parts.map(part => part.content).join(''), source);
  assert.deepEqual(parts.map(part => part.words), [50_000, 50_000, 50_000, 50_000]);
});

test('does not split TXT files below the 60k threshold and reports a useful part estimate', () => {
  const utils = require('../src/import-utils');
  const source = 'Chương 1\n' + Array.from({ length: 40_000 }, (_, index) => `word${index}`).join(' ');
  assert.equal(utils.estimatePartCount(utils.countWords(source)), 1);
  const parts = utils.splitIntoStoryParts(source);
  assert.equal(parts.length, 1);
  assert.equal(parts[0].content, source);
});


test('targets parts near 55k words and handles totals near the size limits', () => {
  const utils = require('../src/import-utils');
  assert.equal(utils.DEFAULT_PART_MIN_WORDS, 50_000);
  assert.equal(utils.DEFAULT_PART_MAX_WORDS, 60_000);
  assert.equal(utils.DEFAULT_PART_TARGET_WORDS, 55_000);
  assert.equal(utils.estimatePartCount(74_000), 1);
  assert.equal(utils.estimatePartCount(80_000), 1);
  assert.equal(utils.estimatePartCount(90_000), 2);
  assert.equal(utils.estimatePartCount(110_000), 2);
  const unevenTotal = Array.from({ length: 130 }, (_, index) => Array(1_000).fill(`p${index}`).join(' ')).join('\n\n');
  const balancedParts = utils.splitIntoStoryParts(unevenTotal);
  assert.deepEqual(balancedParts.map(part => part.words), [65_000, 65_000]);
  assert.equal(utils.estimatePartCount(155_000), 3);
  assert.equal(utils.estimatePartCount(180_000), 3);
});


test('falls back to paragraph boundaries when whole-chapter grouping would leave an oversized final part', () => {
  const paragraph = Array(10_000).fill('x').join(' ');
  const chapters = [];
  for (let chapter = 1; chapter <= 10; chapter++) {
    const body = Array(11).fill(paragraph).join('\n\n');
    chapters.push(`Chương ${chapter}\n${body}`);
  }
  const source = chapters.join('\n\n');
  const parts = require('../src/import-utils').splitIntoStoryParts(source);
  assert.equal(parts.length, 20);
  assert.equal(parts.map(part => part.content).join(''), source);
  assert.ok(parts.every(part => part.words >= 50_000 && part.words <= 60_000));
});

test('compact indexes retain accents, line endings and whole chapters across splits', () => {
  const helpers=require('../src/import-utils');
  const source=Array.from({length:120},(_,i)=>'Chương '+(i+1)+'\r\n'+('Một đêm mùa hạ. '.repeat(250))+'\r\n\r\n').join('');
  const normalized=helpers.normalizeText(source);
  assert.equal(helpers.countChapters(source),120);
  assert.equal(helpers.countWords(source),120240);
  const parts=helpers.splitIntoStoryParts(source);
  assert.equal(parts.length,2);
  assert.equal(parts.map(p=>p.content).join(''),normalized);
  assert.ok(parts.every(p=>p.content.startsWith('Chương ')));
  assert.equal(helpers.countChapters(''),0);
  assert.equal(helpers.countChapters('Lời tựa\n# Chương 1\n Một\n\nChương 2\n Hai'),2);
});
