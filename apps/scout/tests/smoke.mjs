// The browser test: starts the real Worker (wrangler dev), then runs the shared page checks
// (packages/testing/site-smoke.mjs) and Scout's own (smoke-extra.mjs) in headless Chrome.
//   npm run smoke      CHROME=path picks the browser, PORT the address
import { spawn } from 'node:child_process';

const port = process.env.PORT || '8787';
const url = `http://127.0.0.1:${port}/`;
let log = '';
// detached: wrangler starts processes of its own, so the whole group is stopped at the end.
const server = spawn('node', ['tools/dev.js', '--port', port, '--ip', '127.0.0.1'], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let stopped = false;
server.on('exit', () => { stopped = true; });
for (const s of [server.stdout, server.stderr]) s.on('data', (d) => { log = (log + d).slice(-4000); });

let code = 1;
try {
  let up = false;
  for (let i = 0; i < 60 && !up && !stopped; i++) {
    up = await fetch(url).then((r) => r.ok, () => false);
    if (!up) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!up) throw new Error('Scout did not start');
  code = await new Promise((done) => {
    spawn('node', ['../../packages/testing/site-smoke.mjs', url, 'tests/smoke-extra.mjs'], { stdio: 'inherit' }).on('exit', (c) => done(c ?? 1));
  });
} catch (err) { console.error(err.message); }
if (code) console.error(log);
try { process.kill(-server.pid); } catch { /* already gone */ }
process.exit(code);
