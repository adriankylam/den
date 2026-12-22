#!/usr/bin/env node
// Give every JS and CSS file in an assets/ folder a content-hash name
// (app.3f2a91bc.js) and update the references to it. Run it after editing an asset:
//   node tools/rev.js
// Safe to run repeatedly; unchanged files keep their names.
//
// Copied into each app as tools/rev.js by the shared template's sync.sh; don't
// edit an app's copy. Master copy: github.com/adriankylam/mini-apps-shared (kit/rev.js).
//
// The static folder is public/ (or the repo root for an app that hasn't moved yet).
// Assets folders: <static>/assets/ and <static>/<part>/assets/ (Tricks has study/ and
// typing/). Absolute references (/assets/app.js, /study/assets/app.js) are
// rewritten in every .html, .js, .css, .webmanifest and _headers file in the static
// folder outside shared/ and the assets folders themselves.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const repo = path.join(__dirname, '..');
const root = fs.existsSync(path.join(repo, 'public')) ? path.join(repo, 'public') : repo;
const SKIP = new Set(['.git', 'node_modules', 'shared', 'tools', 'tests', '.github', '.wrangler']);

const parts = [''];
for (const name of fs.readdirSync(root)) {
  if (SKIP.has(name) || name === 'assets') continue;
  if (fs.statSync(path.join(root, name)).isDirectory() && fs.existsSync(path.join(root, name, 'assets'))) parts.push(name);
}
const folders = parts.filter((p) => fs.existsSync(path.join(root, p, 'assets')));

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else if (/\.(html|js|mjs|css|webmanifest)$/.test(name) || name === '_headers') out.push(p);
  }
  return out;
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const renames = [];
for (const part of folders) {
  const dir = path.join(root, part, 'assets');
  const prefix = (part ? `/${part}` : '') + '/assets/';
  for (const file of fs.readdirSync(dir)) {
    const m = /^(.+?)(?:\.[0-9a-f]{8})?\.(js|css)$/.exec(file);
    if (!m || !fs.statSync(path.join(dir, file)).isFile()) continue;
    const [, base, ext] = m;
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, file))).digest('hex').slice(0, 8);
    const next = `${base}.${hash}.${ext}`;
    if (next !== file) {
      fs.renameSync(path.join(dir, file), path.join(dir, next));
      console.log(`${part ? part + '/' : ''}assets/${file} -> ${next}`);
    }
    renames.push({ prefix, base, ext, next });
  }
}

// Rewrite references in pages, service workers, manifests and _headers (never inside
// an assets folder: a hashed file's content must not change after it is named).
const assetDirs = new Set(folders.map((p) => path.join(root, p, 'assets')));
const inAssets = (f) => [...assetDirs].some((d) => f.startsWith(d + path.sep));
for (const f of walk(root)) {
  if (inAssets(f)) continue;
  let text = fs.readFileSync(f, 'utf8');
  const before = text;
  for (const { prefix, base, ext, next } of renames) {
    // The lookbehind keeps /assets/app.js from matching inside /study/assets/app.js.
    text = text.replace(new RegExp(`(?<![\\w.-])${escape(prefix + base)}(?:\\.[0-9a-f]{8})?\\.${ext}(?![\\w])`, 'g'), prefix + next);
  }
  if (text !== before) fs.writeFileSync(f, text);
}
