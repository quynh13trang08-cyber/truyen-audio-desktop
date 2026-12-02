'use strict';
const zlib = require('node:zlib');
const { validateLibrary, MAX_BYTES } = require('./library-store');
function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
// Supports the single backup.json entry produced by Truyen Audio Desktop.
// No files are extracted to disk; bounds are checked before inflation.
function readBackupZip(zip, limit = MAX_BYTES) {
  if (!Buffer.isBuffer(zip) || zip.length < 98 || zip.length > limit + 1024 * 1024) throw new Error('Tệp ZIP không hợp lệ hoặc quá lớn.');
  const end = zip.length - 22;
  if (zip.readUInt32LE(end) !== 0x06054b50 || zip.readUInt16LE(end + 4) || zip.readUInt16LE(end + 6) ||
      zip.readUInt16LE(end + 8) !== 1 || zip.readUInt16LE(end + 10) !== 1 || zip.readUInt16LE(end + 20)) throw new Error('Chỉ hỗ trợ ZIP sao lưu do Truyện Audio Desktop tạo.');
  const central = zip.readUInt32LE(end + 16), size = zip.readUInt32LE(end + 12);
  if (central < 30 || size < 46 || central + size !== end || zip.readUInt32LE(central) !== 0x02014b50) throw new Error('ZIP bị lỗi.');
  const flags = zip.readUInt16LE(central + 8), method = zip.readUInt16LE(central + 10);
  const checksum = zip.readUInt32LE(central + 16), compressed = zip.readUInt32LE(central + 20), plain = zip.readUInt32LE(central + 24);
  const nameLen = zip.readUInt16LE(central + 28), extra = zip.readUInt16LE(central + 30), comment = zip.readUInt16LE(central + 32);
  if ((flags & ~0x0800) !== 0 || ![0, 8].includes(method) || plain > limit || zip.readUInt32LE(central + 42) !== 0 ||
      46 + nameLen + extra + comment !== size || zip.toString('utf8', central + 46, central + 46 + nameLen) !== 'backup.json') throw new Error('ZIP sao lưu không hợp lệ.');
  if (zip.readUInt32LE(0) !== 0x04034b50 || zip.readUInt16LE(6) !== flags || zip.readUInt16LE(8) !== method ||
      zip.readUInt32LE(14) !== checksum || zip.readUInt32LE(18) !== compressed || zip.readUInt32LE(22) !== plain) throw new Error('Header ZIP không hợp lệ.');
  const localNameLen = zip.readUInt16LE(26), offset = 30 + localNameLen + zip.readUInt16LE(28);
  if (offset + compressed !== central || zip.toString('utf8', 30, 30 + localNameLen) !== 'backup.json') throw new Error('Nội dung ZIP không hợp lệ.');
  const payload = zip.subarray(offset, offset + compressed);
  const raw = method === 8 ? zlib.inflateRawSync(payload, { maxOutputLength: limit }) : payload;
  if (raw.length !== plain || crc32(raw) !== checksum) throw new Error('Bản sao lưu bị hỏng.');
  const data = JSON.parse(raw.toString('utf8'));
  if (data.format !== 'truyen-audio-backup' || data.version !== 1) throw new Error('Định dạng sao lưu không được hỗ trợ.');
  return validateLibrary(data);
}
module.exports = { readBackupZip, crc32 };
