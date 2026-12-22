// Howl in a real browser: make an app, send an alert with its token and from the page, offline and phone.
//   npm run smoke
import { makeEnv, serve } from './serve.mjs';
import { smoke, must, DESKTOP, PHONE } from '../../../packages/testing/smoke.mjs';

const t = await smoke('Howl', await serve(makeEnv()));
const tab = (page, name) => page.getByRole('tab', { name }).or(page.getByRole('button', { name, exact: true })).first();
const TABS = ['Alerts', 'Send', 'Apps', 'Devices', 'Settings'];

const { ctx, page } = await t.open(DESKTOP);
await t.step('the alerts open', async () => {
  await page.goto(`${t.base}/`);
  await page.locator('#howl', { hasText: 'No alerts yet' }).waitFor();
});
await t.step('an app is made, and its token can send', async () => {
  await tab(page, 'Apps').click();
  await page.locator('[data-act=new-app]').click();
  await page.locator('[data-new-app] [name=name]').fill('Smoke app');
  await page.locator('[data-new-app] button[type=submit]').click();
  const token = (await page.locator('.hw-token').first().innerText()).match(/[A-Za-z0-9_-]{20,}/);
  must(token, 'no token was shown');
  const user = await page.locator('.hw-key code').first().innerText();
  const r = await fetch(`${t.base}/1/messages.json`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: token[0], user, message: 'Sent by a script' }) });
  must(r.status === 200, `sending answered ${r.status}`);
});
await t.step('an alert is sent from the page', async () => {
  await tab(page, 'Send').click();
  await page.locator('.hw-send [name=title]').fill('Smoke title');
  await page.locator('.hw-send [name=message]').fill('Sent from the page');
  await page.locator('.hw-send button[type=submit]').click();
  await tab(page, 'Alerts').click();
  for (const text of ['Sent from the page', 'Smoke title', 'Sent by a script']) await page.locator('#howl', { hasText: text }).waitFor();
  await t.shot(page, 'howl-alerts');
});
await t.step('no errors on the pages', async () => t.noErrors(page));
await ctx.close();

await t.step('phone: every tab opens and nothing runs off the side', async () => {
  const phone = await t.open(PHONE);
  await phone.page.goto(`${t.base}/`);
  await phone.page.locator('#howl', { hasText: 'Sent from the page' }).waitFor();
  for (const name of TABS) {
    await tab(phone.page, name).click();
    await phone.page.waitForTimeout(300);
    await t.fits(phone.page, name);
  }
  await t.shot(phone.page, 'howl-phone');
  t.noErrors(phone.page);
  await phone.ctx.close();
});
await t.done();
