// Browser smoke test: serves public/ and the real Worker (src/worker.js) on an in-memory
// database (tests/serve.mjs), then uses Dogear in headless Chrome on desktop and phone sizes:
// example pages, writing, the slash menu, a database board, sharing a list, tasks, and offline.
//   npm run smoke            (SHOTS=dir also saves screenshots)
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { serve, makeEnv } from './serve.mjs';

let chromium;
try { ({ chromium } = await import('playwright-core')); } catch { ({ chromium } = createRequire(import.meta.url)('playwright')); }
const server = await serve(makeEnv(), 0);
const base = `http://localhost:${server.address().port}`;
const shots = process.env.SHOTS;
if (shots) await mkdir(shots, { recursive: true });
let failed = 0;
const fail = (msg) => { console.error(`FAIL: ${msg}`); failed++; };
const ok = (msg) => console.log(`ok: ${msg}`);

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});

async function newPage(viewport, extra = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: shots ? 2 : 1, ...extra });
  // The real switcher frame and shared stylesheet are on adrianlam.com: keep the test offline-safe.
  await ctx.route('https://adrianlam.com/apps/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '' }));
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/adrianlam\.com|Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  page.on('dialog', (d) => d.dismiss());
  return { ctx, page };
}

// ---------- Desktop ----------
{
  const { ctx, page } = await newPage({ width: 1366, height: 860 });
  await page.goto(base + '/');
  await page.getByText('Start with a few example pages').click();
  await page.waitForSelector('.de-ti-link', { timeout: 5000 }).catch(() => fail('example pages not made'));
  const n = await page.locator('.de-ti-link').count();
  if (n < 3) fail(`expected 3+ pages in the sidebar, got ${n}`); else ok('example pages');

  // Write on a new page with Markdown shortcuts and the slash menu.
  await page.keyboard.press('Alt+KeyN');
  await page.waitForSelector('.de-title');
  await page.locator('.de-title').fill('Smoke page');
  await page.keyboard.press('Enter');
  await page.keyboard.type('# Heading');
  await page.keyboard.press('Enter');
  await page.keyboard.type('[] a to-do');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/quote');
  await page.waitForSelector('.de-slash', { timeout: 3000 }).catch(() => fail('slash menu did not open'));
  await page.keyboard.press('Enter');
  await page.keyboard.type('Said someone');
  await page.waitForTimeout(1500);
  const types = await page.locator('.ed .blk').evaluateAll((els) => els.map((e) => [...e.classList].find((c) => c.startsWith('blk-') && c !== 'blk-gutter')));
  for (const t of ['blk-h1', 'blk-todo', 'blk-quote']) if (!types.includes(t)) fail(`no ${t} block (got ${types.join(', ')})`);
  ok('editor blocks');
  await page.waitForFunction(() => document.querySelector('#status')?.textContent === 'Saved', null, { timeout: 8000 }).catch(() => fail('page not saved'));
  if (shots) await page.screenshot({ path: `${shots}/desktop-page.png` });

  // A database board from the examples.
  await page.locator('.de-ti-link', { hasText: 'Tasks' }).first().click();
  await page.waitForSelector('.db-board .db-card', { timeout: 5000 }).catch(() => fail('database board not shown'));
  if (shots) await page.screenshot({ path: `${shots}/desktop-board.png` });
  ok('database board');

  // Find.
  await page.keyboard.press('Control+KeyK');
  await page.keyboard.type('smoke');
  await page.waitForSelector('.de-find .de-mi', { timeout: 3000 }).catch(() => fail('find shows nothing'));
  await page.keyboard.press('Escape');
  await page.waitForSelector('.de-find', { state: 'detached' }); // or the next Ctrl+K is ignored
  ok('find');

  // The same box searches the owner's other apps, and says when one doesn't answer.
  const env = server.env;
  const was = { CHOW: env.CHOW, STASH: env.STASH };
  env.CHOW = { async search({ q }) { return { ok: true, results: q === 'bali' ? [{ kind: 'Trip', title: 'Bali <b>2027</b>', text: '2 Jan', url: 'https://satchel.adrianlam.com/#/trips/t1' }] : [] }; } };
  env.STASH = { async search() { throw new Error('down'); } };
  await page.keyboard.press('Control+KeyK');
  await page.waitForSelector('.de-find input:focus');
  await page.keyboard.type('bali');
  const row = page.locator('.de-find .de-mi', { hasText: 'Bali <b>2027</b>' });
  await row.waitFor({ timeout: 4000 }).catch(() => fail('find does not show the other apps'));
  if (!/Satchel/.test(await row.textContent())) fail('find does not name the app');
  if (!/Stash didn't answer/.test(await page.locator('.de-find').textContent())) fail('find hides that an app is down');
  if (shots) await page.screenshot({ path: `${shots}/desktop-find.png` });
  await page.keyboard.press('Escape');
  Object.assign(env, was);
  ok('find in other apps');

  // Tasks with quick add.
  await page.goto(base + '/#/tasks/today');
  await page.fill('.tk-quick-input', 'Buy milk today 5pm #Home @shops p1');
  await page.press('.tk-quick-input', 'Enter');
  await page.waitForSelector('.tk-item', { timeout: 3000 }).catch(() => fail('task not added'));
  const meta = await page.locator('.tk-item .tk-meta').first().innerText().catch(() => '');
  if (!/Today/.test(meta) || !/@shops/.test(meta) || !/Home/.test(meta)) fail(`quick add didn't read the task: "${meta}"`); else ok('tasks quick add');
  if (shots) await page.screenshot({ path: `${shots}/desktop-tasks.png` });
  await page.locator('.tk-item [data-act="check"]').first().click();
  await page.waitForTimeout(400);
  if (await page.locator('.tk-item').count()) fail('completed task still in Today'); else ok('task completed');
  // "+ Add task" under a day: the new task shows at once, and the box opens again for the next.
  await page.locator('[data-act="addin"]').first().click();
  await page.fill('form.inline .tk-quick-input', 'Inline smoke task');
  await page.press('form.inline .tk-quick-input', 'Enter');
  await page.waitForSelector('.tk-item:has-text("Inline smoke task")', { timeout: 2000 }).then(() => ok('inline add shows the task'), () => fail('inline add: task hidden until the box loses focus'));
  if (!(await page.locator('form.inline .tk-quick-input').count())) fail('inline add box did not open again');
  await page.locator('.tk-item:has-text("Inline smoke task") [data-act="check"]').click();
  await page.waitForTimeout(400);

  // Share a list for editing, and use it from a phone.
  await page.goto(base + '/');
  await page.locator('.de-ti-link', { hasText: 'Getting started' }).first().click();
  await page.locator('[data-act="share"]').click();
  await page.locator('[data-mode="edit"] input[type="checkbox"]').check();
  await page.waitForFunction(() => document.querySelector('[data-mode="edit"] .de-share-link input')?.value, null, { timeout: 5000 }).catch(() => fail('no list link'));
  const listUrl = await page.locator('[data-mode="edit"] .de-share-link input').inputValue();
  const phone = await newPage({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await phone.page.goto(listUrl);
  await phone.page.waitForSelector('.ls-item', { timeout: 5000 }).catch(() => fail('shared list not shown'));
  await phone.page.fill('#new', 'Smoke item');
  await phone.page.press('#new', 'Enter');
  await phone.page.waitForFunction(() => document.querySelector('#status')?.textContent === 'Saved.', null, { timeout: 5000 }).catch(() => fail('list item not saved'));
  if (shots) await phone.page.screenshot({ path: `${shots}/phone-list.png` });
  const r = await page.evaluate(async () => (await fetch('/api/v1/search?q=smoke%20item', { headers: { 'x-dogear': '1' } })).json());
  if (!r.results || !r.results.length) fail('owner does not find the visitor\'s item'); else ok('shared list');
  if (phone.page.errors.length) fail(`list page errors: ${phone.page.errors.join(' | ')}`);
  await phone.ctx.close();

  if (page.errors.length) fail(`desktop errors: ${page.errors.join(' | ')}`);
  await ctx.close();
}

// ---------- Phone: swipe in from the left edge goes back ----------
{
  const { ctx, page } = await newPage({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  const cdp = await ctx.newCDPSession(page);
  const swipe = async (to = 260) => {
    const pt = (x) => [{ x, y: 420 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(6) });
    for (let x = 30; x <= to; x += 30) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(450);
  };
  const hash = () => page.evaluate(() => location.hash);
  await page.goto(base + '/#/tasks');
  await page.waitForSelector('.tk-host', { timeout: 5000 });
  await page.evaluate(() => { location.hash = '#/tasks/inbox'; });
  await page.waitForTimeout(300);
  await page.evaluate(() => { location.hash = '#/tasks/done'; });
  await page.waitForTimeout(300);
  await swipe(60); // too short: stays
  if (await hash() !== '#/tasks/done') fail(`swipe back: a short swipe moved to ${await hash()}`);
  await swipe();
  if (await hash() !== '#/tasks/inbox') fail(`swipe back: Done went to ${await hash()}, not the Inbox`);
  await swipe();
  if (await hash() !== '#/tasks') fail(`swipe back: Inbox went to ${await hash()}, not My tasks`);
  // Opened straight from a link: back goes up to the parent page.
  const child = await page.evaluate(async () => (await (await fetch('/api/v1/tree', { headers: { 'x-dogear': '1' } })).json()).pages.find((p) => p.parent_id && p.kind === 'page' && !p.trashed_at));
  if (child) {
    await page.goto(`${base}/#/p/${child.id}`);
    await page.reload(); // a fresh start, with nothing to go back to
    await page.waitForSelector('.de-page', { timeout: 5000 });
    await page.waitForTimeout(300);
    await swipe();
    if (await hash() !== `#/p/${child.parent_id}`) fail(`swipe back: a sub-page went to ${await hash()}, not its parent`);
  }
  // A task's details close.
  await page.goto(base + '/#/tasks/inbox');
  await page.reload(); // a fresh start, so nothing from before can redraw the screen meanwhile
  await page.waitForSelector('.tk-host', { timeout: 5000 });
  await page.waitForTimeout(800); // the first sync settles (it can redraw the list)
  await page.evaluate(() => { window.__hashes = []; addEventListener('hashchange', () => window.__hashes.push(location.hash)); });
  await page.evaluate(async () => { const [{ quickAdd }, { openTask }, { tasks }] = await Promise.all(['taskrow', 'taskdetail', 'taskstore'].map((f) => import(`/assets/${f}.js`))); const t = quickAdd('Swipe test'); openTask((t && t.id) || [...tasks.tasks.keys()].pop()); });
  await page.waitForSelector('dialog.tk-detail[open]', { timeout: 3000 }).catch(() => fail('swipe back: task details did not open'));
  await page.waitForTimeout(300);
  if (!await page.locator('dialog.tk-detail[open]').count()) fail('swipe back: task details closed on their own');
  await swipe();
  if (await page.locator('dialog.tk-detail[open]').count()) fail('swipe back: task details still open');
  if (await hash() !== '#/tasks/inbox') fail(`swipe back: closing task details moved to ${await page.evaluate(() => window.__hashes.join(' -> '))}`);
  if (page.errors.length) fail(`swipe back errors: ${page.errors.join(' | ')}`);
  ok('phone swipe back');
  await ctx.close();
}

// ---------- Phone, then offline ----------
{
  const { ctx, page } = await newPage({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await page.goto(base + '/');
  await page.waitForSelector('.de-menu-btn, .de-welcome', { timeout: 5000 });
  await page.locator('.de-menu-btn').first().tap().catch(() => {});
  await page.waitForTimeout(300);
  const first = page.locator('.de-ti-link').first();
  await first.tap();
  await page.waitForSelector('.ed .blk', { timeout: 5000 }).catch(() => fail('phone: page did not open'));
  if (shots) await page.screenshot({ path: `${shots}/phone-page.png` });
  ok('phone page');
  // Turn on the full offline copy, wait for it, then go offline and reload.
  await page.goto(base + '/#/settings');
  await page.locator('[data-set="offline"]').check();
  await page.waitForFunction(() => /Every page is on this device/.test(document.querySelector('[data-offline-status]')?.textContent || ''), null, { timeout: 10000 }).catch(() => fail('offline copy did not finish'));
  await page.waitForTimeout(1500); // the service worker caches the app shell
  await page.reload(); // a second visit, so the worker also keeps the live shared stylesheet
  await page.waitForTimeout(1000);
  const pages = await page.evaluate(async () => (await (await fetch('/api/v1/tree', { headers: { 'x-dogear': '1' } })).json()).pages.filter((p) => p.kind === 'page' && !p.trashed_at).map((p) => p.id));
  await ctx.setOffline(true);
  await page.goto(base + '/').catch(() => {});
  await page.waitForSelector('.de-side', { timeout: 5000 }).catch(() => fail('offline: app did not open'));
  let opened = 0;
  for (const id of pages.slice(0, 4)) {
    await page.goto(`${base}/#/p/${id}`).catch(() => {});
    await page.waitForSelector('.ed .blk, .db', { timeout: 4000 }).then(() => opened++).catch(() => fail(`offline: page ${id} did not open`));
  }
  // An edit while offline waits, then syncs.
  const status = await page.locator('#status').innerText().catch(() => '');
  if (!/Offline/.test(status)) fail(`offline status says "${status}"`);
  const styled = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  if (/Times|serif$/.test(styled) && !/sans/.test(styled)) fail(`offline: shared stylesheet missing (font ${styled})`);
  if (shots) await page.screenshot({ path: `${shots}/phone-offline.png` });
  await ctx.setOffline(false);
  if (opened) ok(`offline: ${opened} page(s) opened`);
  await ctx.close();
}

await browser.close();
server.close();
if (failed) { console.error(`${failed} problem(s)`); process.exit(1); }
console.log('Smoke test passed');
