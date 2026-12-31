'use strict';
// Only run on the build machine. Neither the installer nor the app downloads a model.
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const base = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/';
const hub = 'https://huggingface.co/CakeByVPBank/piper-pgl-v4-vi_VN-version39_epoch39/resolve/8ea50134bea762f6a1faac671e1a33c41871289c/vi_VN-csa-voice-piper-v3-medium.onnx';
const assets = [
  ['voice.onnx', 0, '99424831c88afec929eba3aef83a1b3d92f261b0bdc771bc2458f7f1ba63b6d2', hub],
  ['voice.json', 0, null, hub+'.json'],
  ['lexicon-vi.txt', 403469, 'c9ba2697952d3bc68d3edb4faa83e6ba93d1d7ec799ee18db1c7b89d4163cddb'],
  ['vietnamese-tn.tar.bz2', 67428, '64c95ca7fe1f1f2800bc0c03aac0c70e268f53f314ea00bc9bf6e74cf8361737']
];

async function download(dir, [name, bytes, hash, url=base+name]) {
  for (let i = 0; i < 3; ++i) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(100000) });
      if (!res.ok) throw Error(name + ' HTTP ' + res.status);
      const data = Buffer.from(await res.arrayBuffer());
      const digest=createHash('sha256').update(data).digest('hex');
      if ((bytes && data.length!==bytes) || (hash && digest!==hash) ||
          (!hash && (name!=='voice.json'||data.length>20000))) {
        throw Error('Unexpected content for ' + name);
      }
      await fs.writeFile(path.join(dir, name), data);
      console.log('Checked', name, data.length, digest);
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
    // Build-time only, with dependencies isolated in our temporary directory.
    const python = process.platform==='win32'?'python':'python3';
    const deps=path.join(dir,'conversion-deps');
    execFileSync(python,['-m','pip','install','--only-binary=:all:','--no-input','--quiet',
      '--target',deps,'onnx==1.20.1','onnxruntime==1.24.4'],{stdio:'inherit'});
    execFileSync(python,[path.join(__dirname,'convert-voice.py'),dir],{
      stdio:'inherit',env:{...process.env,PYTHONPATH:deps,PYTHONUTF8:'1'}
    });
    await unpack(dir, assets[3][0], [['vietnamese_tn.fst','vietnamese_tn.fst']]);
    await fs.copyFile(path.join(dir, 'lexicon-vi.txt'), path.join(out, 'lexicon-vi.txt'));
    const pkg = 'sherpa-onnx-' + (process.platform === 'win32' ? 'win' : process.platform) + '-' + process.arch;
    const lib = path.dirname(require.resolve('sherpa-onnx-node'));
    const platformLib = path.dirname(require.resolve(pkg, {paths:[lib]}));
    await fs.cp(lib, path.join(out, 'lib'), {recursive:true,filter:p=>path.basename(p)!=='node_modules'});
    await fs.cp(platformLib, path.join(out,pkg), {recursive:true});
    await fs.access(path.join(out,pkg,'sherpa-onnx.node'));
    await fs.copyFile(path.join(root,'src','voice-options.js'),path.join(out,'voice-options.js'));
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
