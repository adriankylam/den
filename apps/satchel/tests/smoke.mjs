// Browser smoke test: serves public/ and the real Worker (src/worker.js) on an in-memory
// database (tests/serve.mjs), then uses Satchel in headless Chrome on desktop and phone
// sizes: typing in a recipe, finding and scaling it, planning a dinner, making a trip, and
// opening it all again offline.
//   npm run smoke     (SHOTS=dir also saves screenshots)
import { serve, makeEnv } from './serve.mjs';
import { PANCAKES } from './helpers.js';
import { smoke, must, DESKTOP, PHONE } from '../../../packages/testing/smoke.mjs';

const t = await smoke('Satchel', await serve(makeEnv()));
const { base } = t;

const { ctx, page } = await t.open(DESKTOP);
await t.step('Today opens', async () => {
  await page.goto(`${base}/`);
  await page.locator('main', { hasText: 'No trips planned' }).waitFor();
});
await t.step('a recipe is saved and shown', async () => {
  const made = await page.evaluate(async (body) => {
    const me = await (await fetch('/api/v1/me')).json();
    const r = await fetch('/api/v1/recipes', { method: 'POST', headers: { 'x-chow': '1', 'content-type': 'application/json' }, body: JSON.stringify({ ...body, household: me.households[0].id }) });
    return r.status;
  }, PANCAKES);
  must(made === 201, `saving answered ${made}`);
  await page.goto(`${base}/#/meals`);
  await page.reload();
  await page.locator('main', { hasText: '1 recipe' }).waitFor();
  await page.getByPlaceholder(/Search recipes/).fill('pancak');
  await page.locator('main a', { hasText: 'Pancakes' }).first().click();
  await page.locator('main', { hasText: 'Whisk the flour' }).waitFor();
  await t.shot(page, 'recipe');
});
await t.step('servings scale', async () => {
  must((await page.locator('main').innerText()).includes('300 ml milk'), 'no milk to start with');
  await page.getByLabel('More', { exact: true }).click();
  await page.locator('main', { hasText: '375 ml milk' }).waitFor();
});
await t.step('a dinner goes on the plan', async () => {
  await page.goto(`${base}/#/meals/plan`);
  await page.locator('.ch-day-empty').first().click();
  await page.getByRole('button', { name: 'A recipe' }).click();
  await page.locator('dialog[open]').getByText('Pancakes').first().click();
  await page.locator('main', { hasText: 'Pancakes' }).waitFor();
  await t.shot(page, 'plan');
});
await t.step('a trip is made', async () => {
  await page.goto(`${base}/#/trips`);
  await page.getByRole('button', { name: 'New trip' }).click();
  await page.getByPlaceholder('Trip name').fill('Smoke trip');
  await page.getByRole('button', { name: 'Make the trip' }).click();
  await page.locator('main', { hasText: 'Smoke trip' }).waitFor();
  await t.shot(page, 'trip');
});
await t.step('no errors on the pages', async () => t.noErrors(page));

await t.step('opens offline with the copy on the device', () => t.offline({ ctx, page }, '/#/meals', 'Pancakes'));
await ctx.close();

await t.step('phone: the menu opens and nothing runs off the side', async () => {
  const phone = await t.open(PHONE);
  await phone.page.goto(`${base}/#/meals`);
  await phone.page.locator('main', { hasText: 'Pancakes' }).waitFor();
  for (const hash of ['#/today', '#/meals', '#/r/pancakes', '#/meals/plan', '#/trips']) {
    await phone.page.goto(`${base}/${hash}`);
    await phone.page.waitForTimeout(400);
    await t.fits(phone.page, hash);
  }
  await phone.page.getByLabel('Menu', { exact: true }).click();
  await phone.page.locator('#side a', { hasText: 'Trips' }).first().waitFor();
  await t.shot(phone.page, 'phone');
  t.noErrors(phone.page);
  await phone.ctx.close();
});

await t.done();
