'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { atomicWrite } = require('./library-store');

function createAudioCache(directory, limit = 512 * 1024 * 1024) {
  let tail = Promise.resolve();
  async function prune() {
    const names = await fs.readdir(directory);
    const entries = [];
    for (const name of names) {
      if (!/^[a-f0-9]{64}\.mp3$/.test(name)) continue;
      const file = path.join(directory, name);
      try {
        const info = await fs.stat(file);
        if (info.isFile()) entries.push({ file, size: info.size, time: info.mtimeMs });
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    let total = entries.reduce((sum, item) => sum + item.size, 0);
    for (const item of entries.sort((a, b) => a.time - b.time)) {
      if (total <= limit) break;
      await fs.rm(item.file, { force: true });
      total -= item.size;
    }
  }
  return {
    async read(file) {
      try {
        const data = await fs.readFile(file);
        if (!data.length) return null;
        const now = new Date();
        fs.utimes(file, now, now).catch(() => {});
        return data;
      } catch { return null; }
    },
    write(file, data) {
      const task = tail.then(async () => {
        if (data.length > limit) return;
        await fs.mkdir(directory, { recursive: true });
        await atomicWrite(file, data);
        await prune();
      });
      tail = task.catch(() => {});
      return task;
    },
    trim() {
      const task = tail.then(() => prune()).catch(error => { if (error.code !== 'ENOENT') throw error; });
      tail = task.catch(() => {});
      return task;
    }
  };
}
module.exports = { createAudioCache };
