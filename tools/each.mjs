#!/usr/bin/env node
// Runs an npm script in every app, or only in the ones named:
//   node tools/each.mjs test [app...]
// Exits 1 if any app fails, after running them all.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const [script, ...names] = process.argv.slice(2);
if (!script) { console.error('usage: node tools/each.mjs <script> [app...]'); process.exit(2); }

const all = readdirSync(join(root, 'apps')).filter((n) => existsSync(join(root, 'apps', n, 'package.json')));
const unknown = names.filter((n) => !all.includes(n));
if (unknown.length) { console.error(`No such app: ${unknown.join(', ')}`); process.exit(2); }

const failed = [];
const has = (app) => JSON.parse(readFileSync(join(root, 'apps', app, 'package.json'), 'utf8')).scripts?.[script];
for (const app of names.length ? names : all) {
  if (script === 'smoke' && !has(app)) { console.log(`\n== ${app}: no browser test`); continue; }
  console.log(`\n== ${app}: ${script}`);
  const dir = join(root, 'apps', app);
  // Apps with npm packages have a lock file; install them once.
  if (existsSync(join(dir, 'package-lock.json')) && !existsSync(join(dir, 'node_modules'))) {
    const install = spawnSync('npm', ['ci', '--prefer-offline', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'inherit' });
    if (install.status !== 0) { failed.push(app); continue; }
  }
  const run = spawnSync('npm', ['run', '--silent', script], { cwd: dir, stdio: 'inherit' });
  if (run.status !== 0) failed.push(app);
}
if (failed.length) { console.error(`\nFailed: ${failed.join(', ')}`); process.exit(1); }
