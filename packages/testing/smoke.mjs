// What every app's browser test (tests/smoke.mjs) shares: headless Chrome with no outside
// network, named steps, and the checks that are the same everywhere.
//   const t = await smoke('Stash', server);
//   const { page } = await t.open(DESKTOP);
//   await t.step('the overview opens', async () => { ... });
//   await t.done();
// CHROME=path picks the browser, SHOTS=dir also saves screenshots.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

export const DESKTOP = { viewport: { width: 1366, height: 860 } };
export const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
export const must = (ok, why) => { if (!ok) throw new Error(why); };

// playwright-core is installed next to the app for the run, never kept in its package.json.
function playwright() {
  for (const from of [join(process.cwd(), 'package.json'), import.meta.url]) {
    for (const name of ['playwright-core', 'playwright']) {
      try { return createRequire(from)(name); } catch { /* try the next */ }
    }
  }
  throw new Error('No Playwright here: run "npm install --no-save --no-package-lock playwright-core@1" first');
}

export async function smoke(name, server) {
  const base = `http://localhost:${server.address().port}`;
  const shots = process.env.SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const browser = await playwright().chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  let failed = 0;

  const t = {
    base,
    async step(what, fn) {
      try { await fn(); console.log(`ok: ${what}`); } catch (err) { failed += 1; console.error(`FAIL: ${what}: ${String(err.message || err).split('\n').slice(0, 3).join(' ')}`); }
    },
    async open(options) {
      const ctx = await browser.newContext({ deviceScaleFactor: shots ? 2 : 1, locale: 'en-AU', timezoneId: 'Australia/Melbourne', ...options });
      ctx.setDefaultTimeout(5000);
      // Only this server answers. The switcher and the shared stylesheet are on adrianlam.com.
      await ctx.route((url) => url.origin !== base, (r) => r.fulfill({ status: 200, contentType: r.request().url().includes('.css') ? 'text/css' : 'text/html', body: '' }));
      const page = await ctx.newPage();
      page.errors = [];
      page.on('pageerror', (e) => page.errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
      page.on('response', (r) => { if (r.status() >= 500) page.errors.push(`${r.status()} from ${new URL(r.url()).pathname}`); });
      return { ctx, page };
    },
    shot: (page, file) => (shots ? page.screenshot({ path: join(shots, `${file}.png`) }) : null),
    noErrors: (page) => must(!page.errors.length, page.errors.join(' | ')),
    async fits(page, where) {
      // Not innerWidth: on a phone it grows with a page that is too wide, so it would always fit.
      const over = await page.evaluate(() => document.documentElement.scrollWidth) - page.viewportSize().width;
      must(over <= 1, `${where} is ${over}px too wide`);
    },
    // Opens a page, then again with no network: the service worker has to have kept it.
    async offline({ ctx, page }, path, text) {
      await page.goto(`${base}${path}`);
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.reload();
      await page.locator('body', { hasText: text }).waitFor();
      await page.waitForFunction(() => navigator.serviceWorker.controller);
      await page.waitForTimeout(1000); // it saves the files after answering
      await ctx.setOffline(true);
      try { await page.reload(); await page.locator('body', { hasText: text }).waitFor(); } finally { await ctx.setOffline(false); }
    },
    async done() {
      await browser.close();
      server.close();
      if (failed) { console.error(`${failed} step(s) failed`); process.exit(1); }
      console.log(`${name} works in Chrome`);
    },
  };
  return t;
}
