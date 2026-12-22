// Browser test for the public sites: what every page with the shared template must do.
// Run from the app's folder by its "smoke" script.
//   node ../../packages/testing/site-smoke.mjs <static-folder | http://address/> [extra-checks.mjs] [page,page,...]
// Pages default to the root; Latchkey passes "passwords/,2fa/,paste/".
// Serves the folder (or uses a running server, such as wrangler dev), opens the page at desktop and phone sizes in light and
// dark, and fails on any console error or uncaught exception. It also checks
// the shared mini-apps parts: the site bar shows on desktop and hides on a
// phone, and ? opens the keyboard shortcuts dialog.
// Needs playwright-core and an installed Chrome (GitHub's Ubuntu runners have one).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const target = process.argv[2] || '.';
const live = /^https?:\/\//.test(target);
const root = resolve(live ? '.' : target);
const extraChecks = process.argv[3] ? (await import(resolve(process.argv[3]))).default : null;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };

// Serve the CSPs from _headers too (all that apply to a path, as Cloudflare joins them),
// so a CSP violation fails the test like any other console error.
const cspRules = [];
{
  let pat = null;
  const text = await readFile(join(root, '_headers'), 'utf8').catch(() => '');
  for (const line of text.split('\n')) {
    if (line.startsWith('/')) pat = new RegExp('^' + line.trim().replace(/[.]/g, '\\.').replace(/\*/g, '.*') + '$');
    else if (pat && /^\s+Content-Security-Policy:/.test(line)) cspRules.push([pat, line.slice(line.indexOf(':') + 1).trim()]);
  }
}
const cspFor = (path) => cspRules.filter(([re]) => re.test(path)).map(([, v]) => v).join(', ');

const server = createServer(async (req, res) => {
  try {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    let file = join(root, path);
    if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file);
    const headers = { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' };
    const csp = cspFor(new URL(req.url, 'http://x').pathname);
    if (csp) headers['Content-Security-Policy'] = csp;
    res.writeHead(200, headers);
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});
if (!live) await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = live ? target.replace(/\/?$/, '/') : `http://127.0.0.1:${server.address().port}/`;
const pages = (process.argv[4] || '').split(',');

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' });
const failures = [];
const views = {
  desktop: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
for (const pagePath of pages) for (const [name, opts] of Object.entries(views)) {
  const url = base + pagePath;
  for (const colorScheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ ...opts, colorScheme });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(`uncaught: ${e.message}`));
    page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()}`));
    page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
    await page.goto(url, { waitUntil: 'networkidle' });
    const tag = `${pagePath || '/'} ${name}/${colorScheme}`;
    // No site bar (Adrian asked for no header): the theme and shortcuts
    // buttons live in a row at the bottom of the app switcher instead.
    if (await page.locator('.mini-bar').count()) failures.push(`${tag}: the site bar is back on the page`);
    if (!(await page.locator('.mini-apps .mini-apps-tools [data-mini-theme]').count())) failures.push(`${tag}: theme button missing from the app switcher`);
    if (!(await page.locator('.mini-apps .mini-apps-tools [data-mini-help]').count())) failures.push(`${tag}: shortcuts button missing from the app switcher`);
    if (await page.locator('.mini-foot').count()) failures.push(`${tag}: old footer is still on the page`);
    if (name === 'desktop') {
      await page.keyboard.press('Escape');
      await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
      await page.keyboard.press('Shift+Slash');
      if (!(await page.locator('dialog.mini-help[open]').count())) failures.push(`${tag}: ? did not open the shortcuts dialog`);
      await page.keyboard.press('Escape');
    }
    if (extraChecks) await extraChecks(page, { tag, name, colorScheme, pagePath, fail: (m) => failures.push(`${tag}: ${m}`) });
    for (const e of errors) failures.push(`${tag}: ${e}`);
    await ctx.close();
  }
}
await browser.close();
if (!live) server.close();
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log('Smoke test passed: desktop and phone, light and dark.');
