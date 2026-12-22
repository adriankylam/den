// A local server for an app: its public/ folder as static files and its real Worker on whatever
// env it is given (in-memory database and so on). No outside network. The page policy from
// _headers is sent too, so a Content-Security-Policy problem shows up here.
//   const { assets, serve } = site(import.meta.url, handle);     // from apps/<name>/tests/
//   const server = await serve({ DB, ASSETS: assets }, 8787);
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.ico': 'image/x-icon', '.txt': 'text/plain' };

export function site(testsFile, handle) {
  const root = fileURLToPath(new URL('../public', testsFile));
  const csp = readFileSync(join(root, '_headers'), 'utf8').match(/^\/\*\n(?:.*\n)*?\s+Content-Security-Policy: (.*)$/m)[1];

  const assets = { fetch: async (req) => {
    const path = decodeURIComponent(new URL(req.url).pathname);
    if (path.includes('..')) return new Response('bad path', { status: 400 });
    try {
      const file = path.endsWith('/') ? `${path}index.html` : path;
      const body = await readFile(join(root, file));
      return new Response(body, { headers: { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store', ...(file.endsWith('.html') ? { 'content-security-policy': csp } : {}) } });
    } catch { return new Response('not found', { status: 404 }); }
  } };

  // headers: added to every request, as Cloudflare Access does with its sign-in token.
  const serve = (env, port = 0, { headers = {} } = {}) => new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const url = `http://localhost:${server.address().port}${req.url}`;
      const waits = [];
      try {
        const r = await handle(new Request(url, { method: req.method, headers: { ...req.headers, ...headers }, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) }), server.env, { waitUntil: (p) => waits.push(p), passThroughOnException() {} });
        res.writeHead(r.status, Object.fromEntries(r.headers));
        res.end(Buffer.from(await r.arrayBuffer()));
      } catch (e) {
        console.error(e);
        res.writeHead(500); res.end(String(e.stack || e));
      }
      await Promise.allSettled(waits);
    });
    server.env = env;
    server.listen(port, () => resolve(server));
  });
  return { assets, serve };
}
