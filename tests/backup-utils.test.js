'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { crc32, readBackupZip } = require('../src/backup-utils');
function zipFor(data) {
  const name = Buffer.from('backup.json'), raw = Buffer.from(JSON.stringify(data)), compressed = zlib.deflateRawSync(raw);
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22), crc = crc32(raw);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8); local.writeUInt32LE(crc, 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10); central.writeUInt32LE(crc, 16); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length + name.length, 12); end.writeUInt32LE(local.length + name.length + compressed.length, 16);
  return Buffer.concat([local, name, compressed, central, name, end]);
}
const data = { format: 'truyen-audio-backup', version: 1, library: [{ id: 'a', title: 'Truyện', content: 'Chương 1' }], settings: { rate: 1.2 } };
test('desktop ZIP restores Vietnamese content and settings', () => {
  assert.deepEqual(readBackupZip(zipFor(data)), { library: data.library, settings: data.settings });
});
test('malformed, corrupt, oversized and unknown backup formats are rejected', () => {
  assert.throws(() => readBackupZip(Buffer.from('bad')));
  const zip = zipFor(data); zip[43] ^= 0xff;
  assert.throws(() => readBackupZip(zip));
  assert.throws(() => readBackupZip(zipFor(data), 32));
  assert.throws(() => readBackupZip(zipFor({ ...data, version: 2 })));
});
