#!/usr/bin/env node
// Builds Scout's browser files and the 18F seed into public/, and src/manifest.js (their
// hashed names, which the Worker puts in its pages).
//
//   node tools/build.js           # write
//   node tools/build.js --check   # fail if anything is out of date (CI)
//
// Pages are not built here any more: the Worker renders them from the Library (a Durable
// Object). public/ holds only static files: the shared template, icons, 18F images and these
// content-hashed assets, so they can be cached for a year.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildSeed } from './seed.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const hash = (d) => crypto.createHash('sha256').update(d).digest('hex').slice(0, 8);
const out = new Map(); // path under the repo -> contents

// Module files, in dependency order. Each one's imports are rewritten to the hashed names.
const MODULES = [
  ['vendor/marked.js', 'src/vendor/marked.18.4.2.js'],
  ['vendor/turndown.js', 'src/vendor/turndown.7.2.5.js'],
  ['vendor/turndown-plugin-gfm.js', 'src/vendor/turndown-plugin-gfm.1.0.2.js'],
  ['html.js', 'src/html.js'],
  ['symbols.js', '../../packages/kit/symbols.js'],
  ['covers.js', 'src/covers.js'],
  ['zip.js', 'src/zip.js'],
  ['mdconv.js', 'src/client/mdconv.js'],
  ['wiki.js', 'src/client/wiki.js'],
  ['manage.js', 'src/client/manage.js'],
  ['editor.js', 'src/client/editor.js'],
  ['import.js', 'src/client/import.js'],
  ['covers-pick.js', 'src/client/covers-pick.js'],
  ['tidy.js', 'src/client/tidy.js'],
];
const PLAIN = [['prefs.js', 'src/client/prefs.js'], ['wiki.css', 'src/client/wiki.css']];
const ASSETS = {};
const bySource = new Map();
const put = (name, data) => {
  const ext = path.extname(name); const base = name.slice(0, -ext.length);
  const rel = `assets/${base}.${hash(data)}${ext}`;
  out.set(`public/${rel}`, data);
  ASSETS[name] = '/' + rel;
  return '/' + rel;
};
for (const [name, src] of PLAIN) put(name, fs.readFileSync(path.join(ROOT, src), 'utf8'));
for (const [name, src] of MODULES) {
  const file = path.join(ROOT, src);
  let code = fs.readFileSync(file, 'utf8');
  code = code.replace(/(\bfrom\s*|\bimport\s*\(\s*)(['"])(\.{1,2}\/[^'"]+)\2/g, (m, pre, q, spec) => {
    const target = path.normalize(path.join(path.dirname(file), spec));
    const url = bySource.get(target);
    if (!url) throw new Error(`${src} imports ${spec}, which isn't built before it`);
    return `${pre}${q}${url}${q}`;
  });
  bySource.set(path.normalize(file), put(name, code));
}
out.set('public/assets/vendor-licences.txt', fs.readFileSync(path.join(ROOT, 'src/vendor/LICENSES.txt'), 'utf8'));

// The 18F guides, rebuilt as wiki books.
const seed = JSON.stringify(buildSeed(ROOT));
const seedPath = `/seed/18f.${hash(seed)}.json`;
out.set(`public${seedPath}`, seed);

out.set('src/manifest.js', `// Made by tools/build.js: the hashed names of the browser files and the 18F seed. Don't edit.\nexport const ASSETS = ${JSON.stringify(ASSETS, null, 2)};\nexport const SEED = ${JSON.stringify(seedPath)};\n`);

// ---------- write, or check ----------
const generated = [];
for (const dir of ['public/assets', 'public/seed']) {
  const abs = path.join(ROOT, dir);
  if (fs.existsSync(abs)) for (const f of fs.readdirSync(abs, { recursive: true })) if (fs.statSync(path.join(abs, f)).isFile()) generated.push(`${dir}/${f.split(path.sep).join('/')}`);
}
const stale = generated.filter((r) => !out.has(r));
const changed = [...out].filter(([r, d]) => !fs.existsSync(path.join(ROOT, r)) || fs.readFileSync(path.join(ROOT, r), 'utf8') !== d);
if (check) {
  if (stale.length || changed.length) {
    console.error(`Build output is out of date (${changed.length} changed, ${stale.length} to remove). Run: node tools/build.js`);
    [...changed.map(([r]) => r), ...stale].slice(0, 10).forEach((r) => console.error('  ' + r));
    process.exit(1);
  }
  console.log(`Build is up to date: ${out.size} files.`);
} else {
  for (const r of stale) fs.rmSync(path.join(ROOT, r));
  for (const [r, d] of changed) { fs.mkdirSync(path.dirname(path.join(ROOT, r)), { recursive: true }); fs.writeFileSync(path.join(ROOT, r), d); }
  console.log(`Built ${Object.keys(ASSETS).length} assets and the 18F seed: ${changed.length} files written, ${stale.length} removed.`);
}
