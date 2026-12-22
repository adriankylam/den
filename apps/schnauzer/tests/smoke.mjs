// Schnauzer in a real browser: all good, a problem, the history, linking an iPhone, and phone width.
//   npm run smoke
import { makeEnv, report, send, serve } from './serve.mjs';
import { smoke, must, DESKTOP, PHONE } from '../../../packages/testing/smoke.mjs';

const { env, headers } = await makeEnv();
const t = await smoke('Schnauzer', await serve(env, 0, { headers }));
const post = async (body) => { const r = await send(t.base, body); must(r.ok, `the report answered ${r.status}`); };

const { ctx, page } = await t.open(DESKTOP);
await t.step('all good when everything is up', async () => {
  await post(report());
  await page.goto(`${t.base}/`);
  await page.locator('main', { hasText: 'All good' }).waitFor();
  for (const text of ['Charon', 'Styx', 'kavita', 'Radarr']) await page.locator('main', { hasText: text }).waitFor();
  await t.shot(page, 'schnauzer-good');
});
await t.step('the last 24 hours open', async () => {
  await page.getByRole('button', { name: 'Last 24 hours' }).first().click();
  await page.locator('main svg').first().waitFor();
});
await t.step('an iPhone can be linked', async () => {
  await page.getByRole('button', { name: 'Link an iPhone' }).click();
  await page.locator('dialog[open] svg, dialog[open] img, dialog[open] canvas').first().waitFor();
  await page.locator('dialog[open]').getByRole('button', { name: 'Done' }).click();
});
await t.step('a server that is down shows as a problem', async () => {
  const down = report();
  down.hosts[1] = { ...down.hosts[1], online: false, stats: null, stacks: [] };
  for (let i = 0; i < 5; i += 1) await post(down);
  await page.reload();
  await page.locator('main', { hasText: /\d problems?/ }).waitFor();
  await t.shot(page, 'schnauzer-problem');
});
await t.step('no errors on the page', async () => t.noErrors(page));
await ctx.close();

await t.step('phone: nothing runs off the side', async () => {
  const phone = await t.open(PHONE);
  await phone.page.goto(`${t.base}/`);
  await phone.page.locator('main', { hasText: 'Charon' }).waitFor();
  await t.fits(phone.page, 'the page');
  await t.shot(phone.page, 'schnauzer-phone');
  t.noErrors(phone.page);
  await phone.ctx.close();
});
await t.done();
