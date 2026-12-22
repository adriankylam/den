// Stash in a real browser: the overview, adding a transaction, finding it, reports, offline and phone.
//   npm run smoke
import { makeEnv, serve } from './serve.mjs';
import { seed } from './demo.js';
import { smoke, must, DESKTOP, PHONE } from '../../../packages/testing/smoke.mjs';

const env = makeEnv();
await seed(env);
const t = await smoke('Stash', await serve(env));
const PAGES = ['#/', '#/tx', '#/accounts', '#/invest', '#/budgets', '#/bills', '#/goals', '#/recurring', '#/reports', '#/rules', '#/categories', '#/import', '#/settings'];

const { ctx, page } = await t.open(DESKTOP);
await t.step('the overview shows the net worth and accounts', async () => {
  await page.goto(`${t.base}/`);
  await page.locator('#main', { hasText: 'Net worth' }).waitFor();
  await page.locator('#main', { hasText: 'Everyday' }).waitFor();
  await t.shot(page, 'stash-overview');
});
await t.step('a transaction is added and found again', async () => {
  await page.getByRole('button', { name: 'Add', exact: true }).first().click();
  const box = page.locator('dialog[open]');
  await box.locator('[name=amount]').fill('12.34');
  await box.locator('[name=payee]').fill('Smoke Test Bakery');
  await box.locator('button[type=submit]').first().click();
  await box.waitFor({ state: 'detached' });
  await page.goto(`${t.base}/#/tx`);
  await page.reload();
  const row = page.locator('#main', { hasText: 'Smoke Test Bakery' });
  await row.waitFor();
  must((await row.innerText()).includes('12.34'), 'the amount is missing');
});
await t.step('every page opens', async () => {
  for (const hash of PAGES) {
    await page.goto(`${t.base}/${hash}`);
    const name = await page.locator(`#nav a[href="${hash}"]`).first().innerText();
    if (hash !== '#/') await page.locator('#main h1, #main h2', { hasText: name.split('\n')[0].trim() }).first().waitFor();
  }
});
await t.step('no errors on the pages', async () => t.noErrors(page));
// Money is never kept on the device, so offline Stash opens and says so.
await t.step('offline it opens and says it can\'t reach Stash', async () => {
  await t.offline({ ctx, page }, '/', 'Stash');
  await ctx.setOffline(true);
  await page.reload();
  await page.locator('body', { hasText: "Can't reach Stash" }).waitFor();
  must(!(await page.locator('body').innerText()).includes('Everyday'), 'an account shows offline');
  await ctx.setOffline(false);
});
await ctx.close();

await t.step('phone: the menu opens and nothing runs off the side', async () => {
  const phone = await t.open(PHONE);
  await phone.page.goto(`${t.base}/`);
  await phone.page.locator('#main', { hasText: 'Net worth' }).waitFor();
  for (const hash of PAGES) {
    await phone.page.goto(`${t.base}/${hash}`);
    await phone.page.waitForTimeout(300);
    await t.fits(phone.page, hash);
  }
  await phone.page.locator('#menu').click();
  await phone.page.locator('#nav a', { hasText: 'Budgets' }).click();
  await phone.page.locator('#main', { hasText: 'Budgeted' }).waitFor();
  await t.shot(phone.page, 'stash-phone');
  t.noErrors(phone.page);
  await phone.ctx.close();
});
await t.done();
