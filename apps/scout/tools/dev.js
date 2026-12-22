// Local run: `npm run dev` (or `node tools/dev.js --port 8787`). Writes wrangler.local.json
// (gitignored), a copy of wrangler.jsonc without the Workers AI binding, which only works
// signed in to Cloudflare. "Ask the wiki" then answers that AI isn't set up; all else works.
import fs from 'node:fs';
import { spawn } from 'node:child_process';

const text = fs.readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
// Strip // comments that are not inside strings, then parse.
const json = text.split('\n').map((line) => { let out = '', q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (c === '"' && line[i - 1] !== '\\') q = !q; if (!q && c === '/' && line[i + 1] === '/') break; out += c; } return out; }).join('\n');
const cfg = JSON.parse(json);
delete cfg.ai;
delete cfg.routes;
fs.writeFileSync(new URL('../wrangler.local.json', import.meta.url), JSON.stringify(cfg, null, 2));
const args = ['--yes', 'wrangler@4', 'dev', '-c', 'wrangler.local.json', ...process.argv.slice(2)];
spawn('npx', args, { stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname }).on('exit', (code) => process.exit(code ?? 0));
