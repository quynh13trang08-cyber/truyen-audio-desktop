'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_CHARS = 80 * 1024 * 1024;
const MAX_BYTES = 256 * 1024 * 1024;
function validateLibrary(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.library) ||
      data.library.some(s => !s || typeof s.title !== 'string' || typeof s.content !== 'string')) {
    throw new Error('Dữ liệu thư viện không hợp lệ.');
  }
  return { library: data.library, settings: data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings) ? data.settings : {} };
}
async function atomicWrite(file, data) {
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  try {
    const handle = await fs.open(temp, 'wx');
    try { await handle.writeFile(data); await handle.sync(); } finally { await handle.close(); }
    await fs.rename(temp, file);
  } finally { await fs.rm(temp, { force: true }).catch(() => {}); }
}

function createLibraryStore(file, { maxChars = MAX_CHARS, maxBytes = MAX_BYTES } = {}) {
  const backup = file + '.bak';
  let queue = Promise.resolve(), initialized = false, primaryValid = false, primaryMissing = false;
  const run = fn => {
    const task = queue.then(fn);
    queue = task.catch(() => {});
    return task;
  };
  async function read(candidate) {
    const stat = await fs.stat(candidate);
    if (stat.size > maxBytes) throw new Error('Thư viện vượt giới hạn an toàn.');
    return validateLibrary(JSON.parse(await fs.readFile(candidate, 'utf8')));
  }
  async function loadInternal() {
    try {
      const data = await read(file);
      initialized = true; primaryValid = true; primaryMissing = false;
      return data;
    } catch (primaryError) {
      try {
        const data = await read(backup);
        initialized = true; primaryValid = false; primaryMissing = primaryError.code === 'ENOENT';
        return { ...data, recovered: true };
      } catch (backupError) {
        if (primaryError.code === 'ENOENT' && backupError.code === 'ENOENT') {
          initialized = true; primaryValid = false; primaryMissing = true;
          return { library: [], settings: {} };
        }
        initialized = false;
        throw new Error('Không thể đọc thư viện hoặc bản dự phòng. Dữ liệu gốc được giữ nguyên; hãy phục hồi hoặc sao lưu thủ công trước khi tiếp tục.');
      }
    }
  }
  async function saveInternal(data) {
    if (!initialized) await loadInternal();
    const serialized = JSON.stringify(validateLibrary(data));
    if (serialized.length > maxChars || Buffer.byteLength(serialized) > maxBytes) throw new Error('Thư viện quá lớn.');
    await fs.mkdir(path.dirname(file), { recursive: true });
    if (primaryValid) {
      const temporary = backup + '.' + crypto.randomUUID() + '.tmp';
      try {
        await fs.copyFile(file, temporary);
        await fs.rename(temporary, backup);
      } finally { await fs.rm(temporary, { force: true }).catch(() => {}); }
    } else if (!primaryMissing) {
      // Keep the unreadable original for manual recovery, never replace the valid backup.
      await fs.copyFile(file, file + '.corrupt-' + crypto.randomUUID());
      primaryMissing = true;
    }
    await atomicWrite(file, serialized);
    primaryValid = true; primaryMissing = false;
    return true;
  }
  return { load: () => run(loadInternal), save: data => run(() => saveInternal(data)) };
}
module.exports = { createLibraryStore, validateLibrary, MAX_BYTES, atomicWrite };
