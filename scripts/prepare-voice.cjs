'use strict';
// Only run on the build machine. Neither the installer nor the app downloads a model.
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const base = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/';
const assets = [
  ['vits-piper-vi_VN-vais1000-medium-int8.tar.bz2', 21574925, '60e8b82a27cfb9bfa527f5789f0879d02ec73a7397659973b937c823c326d5dd'],
  ['lexicon-vi.txt', 403469, 'c9ba2697952d3bc68d3edb4faa83e6ba93d1d7ec799ee18db1c7b89d4163cddb'],
  ['vietnamese-tn.tar.bz2', 67428, '64c95ca7fe1f1f2800bc0c03aac0c70e268f53f314ea00bc9bf6e74cf8361737']
];

async function download(dir, [name, bytes, hash]) {
  for (let i = 0; i < 3; ++i) {
    try {
      const res = await fetch(base + name, { signal: AbortSignal.timeout(100000) });
      if (!res.ok) throw Error(name + ' HTTP ' + res.status);
      const data = Buffer.from(await res.arrayBuffer());
      if (data.length !== bytes || createHash('sha256').update(data).digest('hex') !== hash) {
        throw Error('Unexpected content for ' + name);
      }
      await fs.writeFile(path.join(dir, name), data);
      console.log('Checked', name, bytes);
      return;
    } catch (e) {
      if (i === 2) throw e;
      await new Promise(r => setTimeout(r, 2000 * (i + 1)));
    }
  }
}

async function unpack(dir, archive, files) {
  const tar = process.platform === 'win32' ? 'tar.exe' : 'tar';
  const names = execFileSync(tar, ['-tf', archive], {cwd: dir, encoding: 'utf8'})
    .split(/\r?\n/).filter(Boolean);
  for (const [suffix, target] of files) {
    const entries = names.filter(n => n.endsWith(suffix) && !n.includes('..') && /^[\w.][\w.\/-]*$/.test(n));
    if (entries.length !== 1) throw Error('Archive entry missing or ambiguous: ' + suffix);
    const file = execFileSync(tar, ['-xOf', archive, entries[0]], {cwd: dir, maxBuffer: 96 * 1024 * 1024});
    if (!file.length) throw Error('Empty ' + target);
    await fs.writeFile(path.join(dir, 'out', target), file);
  }
}
async function prepare() {
  const dir = await fs.mkdtemp(path.join(root, '.voice-build-'));
  const out = path.join(dir, 'out');
  try {
    await fs.mkdir(out);
    await Promise.all(assets.map(info => download(dir, info)));
    await unpack(dir, assets[0][0], [['.onnx','model.onnx'], ['/tokens.txt','tokens.txt']]);
    await unpack(dir, assets[2][0], [['vietnamese_tn.fst','vietnamese_tn.fst']]);
    await fs.copyFile(path.join(dir, 'lexicon-vi.txt'), path.join(out, 'lexicon-vi.txt'));
    const pkg = 'sherpa-onnx-' + (process.platform === 'win32' ? 'win' : process.platform) + '-' + process.arch;
    const lib = path.dirname(require.resolve('sherpa-onnx-node'));
    const platformLib = path.dirname(require.resolve(pkg, {paths:[lib]}));
    await fs.cp(lib, path.join(out, 'lib'), {recursive:true,filter:p=>path.basename(p)!=='node_modules'});
    await fs.cp(platformLib, path.join(out,pkg), {recursive:true});
    await fs.access(path.join(out,pkg,'sherpa-onnx.node'));
    await fs.copyFile(path.join(root,'src','voice-worker.js'),path.join(out,'voice-worker.js'));
    await fs.copyFile(path.join(root,'VOICE-NOTICES.txt'),path.join(out,'VOICE-NOTICES.txt'));
    await fs.copyFile(path.join(root,'LICENSE-sherpa-onnx.txt'),path.join(out,'LICENSE-sherpa-onnx.txt'));
    const target=path.join(root,'voice-vi');
    await fs.rm(target,{force:true,recursive:true});
    await fs.rename(out,target);
    console.log('Offline Vietnamese voice ready:', pkg);
  } finally {
    await fs.rm(dir, {force:true, recursive:true});
  }
}
prepare().catch(e=>{console.error(e);process.exitCode=1;});
