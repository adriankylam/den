// Typing (was Typefall) smoke test: serve the site with the CSPs from _headers
// and click through Typing's views in headless Chrome.
//   node .github/smoke-typing.mjs            (CHROME=/path/to/chrome to pick a browser)
//   SHOTS=dir node .github/smoke-typing.mjs  also saves screenshots
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';
import { cspFor } from './csp.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright-core')); } catch { ({ chromium } = require('playwright')); }

const root = join(import.meta.dirname, '..', 'public');
const csp = cspFor(await readFile(join(root, '_headers'), 'utf8'));
const types = { '.json': 'application/json', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  let p = normalize(decodeURIComponent(path)).replace(/^(\.\.[/\\])+/, '');
  if (p.endsWith('/')) p += 'index.html';
  try {
    const body = await readFile(join(root, p));
    const h = { 'Content-Type': types[extname(p)] || 'application/octet-stream' };
    const c = csp(path); if (c) h['Content-Security-Policy'] = c;
    res.writeHead(200, h); res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/typing/`;

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
const shots = process.env.SHOTS;
let failed = false;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed = true; };

async function run(viewport, label) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', e => errors.push(label + ': ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(label + ': ' + m.text()); });
  const shot = async name => { if (shots) await page.screenshot({ path: `${shots}/typing-${label}-${name}.png` }); };

  await page.goto(base);
  await page.waitForSelector('#words .word');
  const apps = await page.locator('.mini-apps > summary').boundingBox();
  const mark = await page.locator('.brand img.mini-brand-icon').boundingBox();
  check(!!apps && !!mark && Math.abs((apps.y + apps.height / 2) - (mark.y + mark.height / 2)) <= 2 && Math.round(viewport.width - apps.x - apps.width) === 8, `${label}: the app switcher is in the top-right corner, in line with the icon`);
  check(await page.locator('.brand img.mini-brand-icon').evaluate((img) => img.complete && img.naturalWidth > 0), `${label}: the Tricks icon loads`);
  check((await page.locator('.brand').getAttribute('href')) === '/#/home', `${label}: the icon links to Tricks home`);
  check((await page.textContent('.course-menu summary')).trim() === 'Typing', `${label}: the section menu says Typing`);
  check(await page.locator('.course-list a[href="/study/"]').count() === 1 && await page.locator('.course-list a[href="/#/courses"]').count() === 1, `${label}: the section menu links to Study and Courses`);
  for (const a of await page.locator('.nav a').all()) {
    const box = await a.boundingBox();
    if (!box || box.x + box.width > viewport.width - 44) { check(false, `${label}: tab ${await a.getAttribute('data-view')} is cut off or under the app switcher`); break; }
  }
  await shot('test');

  // a short words test, typed correctly
  await page.click('[data-mode="words"]');
  await page.locator('#amount button').first().click();
  await page.waitForTimeout(100);
  const words = await page.evaluate(() => [...document.querySelectorAll('#words .word')].map((w) => w.textContent));
  await page.click('#typing');
  await page.keyboard.type(words.join(' '), { delay: 5 });
  await page.waitForSelector('#results:not([hidden])', { timeout: 5000 }).catch(() => {});
  check(await page.locator('#results:not([hidden])').count() === 1, `${label}: finishing a words test shows the result`);
  const saved = await page.evaluate(() => (JSON.parse(localStorage.getItem('typefall:v1') || '{}').results || []).length);
  check(saved === 1, `${label}: the result is saved`);
  await shot('result');

  await page.goto(base + '#/learn');
  await page.waitForSelector('#l-list li');
  check(await page.locator('#l-list li').count() >= 20, `${label}: Learn lists the lessons`);
  check(await page.locator('.l-legend .lg-pinky').evaluate((i) => getComputedStyle(i).backgroundColor !== 'rgba(0, 0, 0, 0)'), `${label}: the finger legend is coloured`);

  await page.goto(base + '#/survival');
  await page.waitForSelector('#view-survival:not([hidden])');
  await shot('survival');

  await page.goto(base + '#/stats');
  await page.waitForSelector('#s-keys .key');
  check(await page.locator('#s-keys .key').first().evaluate((k) => k.style.background !== ''), `${label}: key accuracy colours are applied`);
  await shot('stats');

  await page.goto(base + '#/options');
  await page.waitForSelector('#view-options:not([hidden])');

  await page.goto(base + '?solo');
  await page.waitForSelector('#words .word');
  check(!(await page.locator('.brand').isVisible()) && !(await page.locator('.course-menu').isVisible()) && !(await page.locator('.mini-apps').isVisible()), `${label}: ?solo hides the brand, section menu and app switcher`);
  await page.close();
}

try {
  await run({ width: 1280, height: 860 }, 'desktop');
  await run({ width: 360, height: 760 }, 'phone');
} catch (e) { console.error(e); failed = true; }
check(!errors.length, 'no page errors' + (errors.length ? ':\n  ' + errors.join('\n  ') : ''));
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
