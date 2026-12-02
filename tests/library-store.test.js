'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createLibraryStore } = require('../src/library-store');
const story = n => ({ library: [{ id: 'x', title: 'Truyện', content: 'Nội dung', progress: n }], settings: {} });
async function withStore(t, options) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'truyen-store-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'library.json');
  return { file, dir, store: createLibraryStore(file, options) };
}
test('first launch and serialized saves keep the previous valid version', async t => {
  const { store, file } = await withStore(t);
  assert.deepEqual(await store.load(), { library: [], settings: {} });
  await Promise.all([store.save(story(1)), store.save(story(2)), store.save(story(3))]);
  assert.deepEqual(await store.load(), story(3));
  assert.deepEqual(JSON.parse(await fs.readFile(file + '.bak', 'utf8')), story(2));
});
test('recover backup and preserve corrupt original', async t => {
  const { file, dir, store } = await withStore(t);
  await store.save(story(1)); await store.save(story(2));
  await fs.writeFile(file, 'broken');
  const fresh = createLibraryStore(file);
  assert.deepEqual(await fresh.load(), { ...story(1), recovered: true });
  await fresh.save(story(3));
  assert.deepEqual(await fresh.load(), story(3));
  assert.equal(JSON.parse(await fs.readFile(file + '.bak', 'utf8')).library[0].progress, 1);
  const corrupt = (await fs.readdir(dir)).find(n => n.includes('.corrupt-'));
  assert.equal(await fs.readFile(path.join(dir, corrupt), 'utf8'), 'broken');
});
test('corrupt primary and no backup never get overwritten', async t => {
  const { store, file } = await withStore(t);
  await fs.writeFile(file, 'broken');
  await assert.rejects(store.load(), /Không thể đọc/);
  await assert.rejects(store.save(story(1)), /Không thể đọc/);
  assert.equal(await fs.readFile(file, 'utf8'), 'broken');
});
test('reject invalid or oversized data and allow a later valid save', async t => {
  const { store } = await withStore(t, { maxChars: 160 });
  await assert.rejects(store.save({ library: [{}] }), /không hợp lệ/);
  await assert.rejects(store.save({ library: [{ title: 'x', content: 'x'.repeat(500) }] }), /quá lớn/);
  await store.save(story(1));
  assert.deepEqual(await store.load(), story(1));
});
