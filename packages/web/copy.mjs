#!/usr/bin/env node
// Puts shared browser files into an app's public/ folder, because Cloudflare serves a page's
// files from there. Run from the app's folder, naming what it uses from packages/web/public:
//   node ../../packages/web/copy.mjs shared assets/timespent.js
// Each app's wrangler.jsonc runs it before every deploy, so the copies are never committed.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('public/', import.meta.url));
const names = process.argv.slice(2);
if (!names.length) { console.error('usage: node copy.mjs <file or folder in packages/web/public>...'); process.exit(2); }
if (!existsSync('wrangler.jsonc') || !existsSync('public')) { console.error("Run this from an app's folder"); process.exit(2); }

for (const name of names) {
  if (!existsSync(join(from, name))) { console.error(`packages/web/public has no ${name}`); process.exit(1); }
  rmSync(join('public', name), { recursive: true, force: true });
  cpSync(join(from, name), join('public', name), { recursive: true });
}
// The style check compares public/shared with this list.
if (names.includes('shared')) {
  const sums = readdirSync(join(from, 'shared')).sort()
    .map((f) => `${createHash('sha256').update(readFileSync(join(from, 'shared', f))).digest('hex')}  ${f}\n`);
  mkdirSync('.github', { recursive: true });
  writeFileSync('.github/mini-shared.sha256', sums.join(''));
}
