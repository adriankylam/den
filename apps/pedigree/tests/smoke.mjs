// Pedigree in a real browser: a new tree, a GEDCOM import, a person, the charts, offline and phone.
//   npm run smoke
import { fileURLToPath } from 'node:url';
import { makeEnv, serve } from './serve.mjs';
import { smoke, must, DESKTOP, PHONE } from '../../../packages/testing/smoke.mjs';

const t = await smoke('Pedigree', await serve(makeEnv()));
const SAMPLE = fileURLToPath(new URL('./fixtures/sample.ged', import.meta.url));
let tree = '';

const { ctx, page } = await t.open(DESKTOP);
await t.step('a tree is made', async () => {
  await page.goto(`${t.base}/`);
  await page.getByRole('button', { name: 'New tree' }).first().click();
  await page.locator('dialog[open] [name=name]').fill('Smoke family');
  await page.locator('dialog[open] button[value=ok]').click();
  await page.waitForURL(/#\/t\/[^/]+\/tools\/import/);
  tree = page.url().match(/#\/t\/[^/]+/)[0];
});
await t.step('a GEDCOM file is imported', async () => {
  await page.locator('[data-import]').setInputFiles(SAMPLE);
  await page.locator('.pg-import [data-go]').click();
  // Not the "Imported 9 people" line: the page is redrawn with the new tree right after it shows.
  await page.locator('.pg-toast', { hasText: 'Import finished' }).waitFor({ state: 'attached', timeout: 15000 });
});
await t.step('a person and their family show', async () => {
  await page.goto(`${t.base}/${tree}/people`);
  await page.locator('a', { hasText: 'Hartley' }).first().waitFor();
  await page.goto(`${t.base}/${tree}/x/I1`);
  await page.locator('main', { hasText: 'Blacksmith' }).waitFor();
  must((await page.locator('main').innerText()).includes('Mary Ellen'), 'the wife is missing');
  await t.shot(page, 'pedigree-person');
});
await t.step('the charts draw', async () => {
  for (const kind of ['pedigree', 'fan', 'descendants']) {
    await page.goto(`${t.base}/${tree}/chart/${kind}/I1`);
    await page.locator('main svg', { hasText: 'Walter' }).first().waitFor();
  }
  await t.shot(page, 'pedigree-chart');
});
await t.step('the other pages open', async () => {
  for (const p of ['families', 'sources', 'media', 'places', 'calendar', 'stats', 'map', 'reports', 'tools', 'settings']) {
    await page.goto(`${t.base}/${tree}/${p}`);
    await page.locator('main h1').first().waitFor();
  }
  await page.waitForTimeout(500);
});
await t.step('no errors on the pages', async () => t.noErrors(page));
await t.step('opens offline with the copy on the device', () => t.offline({ ctx, page }, `/${tree}/people`, 'Hartley'));
await ctx.close();

await t.step('phone: nothing runs off the side', async () => {
  const phone = await t.open(PHONE);
  await phone.page.goto(`${t.base}/${tree}/x/I1`);
  await phone.page.locator('main', { hasText: 'Blacksmith' }).waitFor();
  await t.shot(phone.page, 'pedigree-phone');
  for (const p of ['', '/people', '/x/I1', '/chart/pedigree/I1', '/calendar', '/stats', '/tools']) {
    await phone.page.goto(`${t.base}/${tree}${p}`);
    await phone.page.waitForTimeout(300);
    await t.fits(phone.page, p || 'the tree');
  }
  t.noErrors(phone.page);
  await phone.ctx.close();
});
await t.done();
