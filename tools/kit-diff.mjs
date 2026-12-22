#!/usr/bin/env node
// Reports files in packages/ that differ from their master copy in mini-apps-shared:
//   node tools/kit-diff.mjs ../mini-apps-shared
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
if (!process.argv[2]) { console.error('usage: node tools/kit-diff.mjs <mini-apps-shared folder>'); process.exit(2); }
const master = resolve(process.argv[2]);

const sources = JSON.parse(readFileSync(join(root, 'packages/sources.json'), 'utf8'));
const differ = Object.entries(sources).filter(([ours, theirs]) =>
  readFileSync(join(root, ours), 'utf8') !== readFileSync(join(master, theirs), 'utf8'));
for (const [ours, theirs] of differ) console.error(`${ours} differs from ${theirs}`);
if (differ.length) process.exit(1);
console.log(`${Object.keys(sources).length} shared files match`);
