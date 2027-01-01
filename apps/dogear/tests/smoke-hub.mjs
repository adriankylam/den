// Browser test for what tests/smoke.mjs leaves out: Home, Feeds, Shopping and Alerts (on
// stand-ins for the other apps, tests/hub-fakes.mjs), Settings, the page and task menus, and
// the smaller task lists. Part of npm run smoke.
import { makeEnv, serve } from './serve.mjs';
import { hubEnv, fakeOutside } from './hub-fakes.mjs';
import { smoke, must, DESKTOP, PHONE } from '../../../packages/testing/smoke.mjs';

fakeOutside();
const env = Object.assign(makeEnv(), hubEnv());
const t = await smoke('Dogear hub', await serve(env));
const at = async (page, hash, wait) => { await page.evaluate((h) => { location.hash = h; }, hash); if (wait) await page.locator(wait).first().waitFor(); };
const has = (page, sel, text) => page.locator(sel, { hasText: text }).first().waitFor();
const gone = (page, sel) => page.locator(sel).first().waitFor({ state: 'detached' });

const { ctx, page } = await t.open(DESKTOP);
await t.step('a new Dogear with example pages and two tasks', async () => {
  await page.goto(`${t.base}/`);
  await page.getByText('Start with a few example pages').click();
  await page.locator('.de-ti-link').first().waitFor();
  await at(page, '#/tasks', '.tk-quick-input');
  for (const text of ['Water the garden today 9am @home p1', 'Pack bags tomorrow #Trips']) {
    await page.fill('.tk-quick-input', text);
    await page.press('.tk-quick-input', 'Enter');
    await has(page, '.tk-item', text.split(' ')[0]);
  }
});

// ---------- Home ----------
await t.step('Home shows every card', async () => {
  await at(page, '#/home', '.hb-brief');
  await has(page, '.hb-needs', '2 open pull requests');
  await has(page, '.hb-tasks', 'Water the garden');
  await has(page, '.hb-alerts', 'Server down');
  await has(page, '.hb-weather', 'Fairfield');
  await has(page, '.hb-deps', 'Flinders Street');
  await has(page, '.hb-meals', 'Lemon garlic chicken');
  await has(page, '.hb-parcels', 'Keyboard');
  await has(page, '.hb-heads-host', 'Buses replace trains');
  await page.locator('.hb-cal-host').waitFor();
  await t.shot(page, 'hub-home');
});
await t.step('Home: the Ask bar answers, a task ticks off, an alert is acknowledged', async () => {
  await page.locator('.ask-q').fill('5 km in miles');
  await has(page, '.ask-big', /3\.1/);
  await page.locator('.ask-q').press('Escape');
  await page.locator('[data-hb-done]').first().click();
  await has(page, '.hb-tasks', 'Nothing due today');
  await page.locator('[data-howl-ack]').click();
  await gone(page, '[data-howl-ack]');
  must(env.HOWL.calls.includes('POST /messages/3/ack'), 'Howl was not told');
});

// ---------- Feeds ----------
await t.step('Feeds: list, article, star, next, mark unread', async () => {
  await at(page, '#/feeds', '.fd-row');
  await has(page, '.fd-sources', 'Ars Technica');
  await page.locator('.fd-row', { hasText: 'closer look' }).click();
  await has(page, '.fd-body', 'opening paragraph');
  must(!(await page.locator('.fd-body script, .fd-body [onclick]').count()), 'an article kept a script');
  await has(page, '.fd-body', 'Full text: the rest');
  must(await page.locator('.fd-body img[src^="/api/v1/feeds/img"]').count() === 1, 'the picture should show, the tracking pixel should not');
  must(!(await page.locator('.fd-body', { hasText: 'Whole story' }).count()), 'the whole story should wait for a double click');
  await page.locator('.fd-body p').first().dblclick();
  await has(page, '.fd-body', 'Whole story: the last part');
  await page.locator('[data-act="fd-star"]').first().click();
  await page.locator('[data-act="fd-star"].fd-on').waitFor();
  await page.keyboard.press('j');
  await has(page, '.fd-article h1', 'Slow cooker');
  await t.shot(page, 'hub-feeds');
  await at(page, '#/feeds/s/starred', '.fd-row');
  await has(page, '.fd-row', 'closer look');
  await at(page, '#/feeds/s/label%2FFood', '.fd-row');
  must(!(await page.locator('.fd-row', { hasText: 'The Verge' }).count()), 'a folder shows other feeds');
});
await t.step('Feeds: sort, and mark all as read', async () => {
  await at(page, '#/feeds', '.fd-row');
  const first = await page.locator('.fd-row').first().getAttribute('data-id');
  await page.locator('[data-act="fd-sort"]').click();
  await page.getByText('Oldest first').click();
  await page.waitForFunction((id) => { const r = document.querySelector('.fd-row'); return r && r.dataset.id !== id; }, first);
  await page.locator('[data-act="fd-markall"]').first().click();
  await page.locator('dialog[open] button', { hasText: /mark/i }).first().click();
  await has(page, '.fd-list', 'Feed complete');
});

// ---------- Shopping ----------
await t.step('Shopping: pick a list, add, tick, remove', async () => {
  await at(page, '#/shop', '.sh-lists');
  await page.locator('.sh-lists a', { hasText: 'Groceries' }).click();
  await has(page, '.sh-aisle', 'Lemons');
  await page.fill('.sh-add input', 'Smoke apples');
  await page.press('.sh-add input', 'Enter');
  await has(page, '.sh-item', 'Smoke apples');
  await page.locator('.sh-item:not(.done)', { hasText: 'Milk' }).locator('input').click();
  await page.locator('.sh-done .sh-item', { hasText: 'Milk' }).waitFor({ state: 'attached' });
  await page.locator('.sh-item', { hasText: 'Smoke apples' }).locator('[data-act="sh-del"]').click();
  await page.locator('.sh-item', { hasText: 'Smoke apples' }).waitFor({ state: 'detached' });
  await t.shot(page, 'hub-shop');
});

// ---------- Alerts ----------
await t.step('Alerts: the list, and removing one', async () => {
  await at(page, '#/alerts', '.hw-alert');
  await has(page, '.hw-alert', 'Backup finished');
  await page.locator('.hw-alert', { hasText: 'Backup finished' }).locator('[data-act="del"]').click();
  await page.locator('.hw-alert', { hasText: 'Backup finished' }).waitFor({ state: 'detached' });
  await page.getByRole('tab', { name: 'Send' }).click();
  await page.locator('.hw-send').waitFor();
});
await t.step('Bookshelf and Calendar open', async () => {
  await at(page, '#/books', '.hb-host > *');
  await at(page, '#/calendar', '.hb-host > *');
});
await t.step('Calendar: a month shows only its own weeks', async () => {
  for (let i = 0; i < 12; i++) {
    const weeks = await page.locator('.cl-day').evaluateAll((els) => Array.from({ length: els.length / 7 }, (_, w) => els.slice(w * 7, w * 7 + 7).some((e) => !e.classList.contains('out'))));
    const days = await page.locator('.cl-day:not(.out)').count();
    if (weeks.includes(false) || days < 28) throw new Error(`${await page.locator('.cl-title').textContent()}: weeks ${weeks}, ${days} days`);
    await page.click('[data-cal="next"]');
  }
  await page.click('[data-cal="today"]');
});
await t.step('Calendar: follow another calendar, import a file and undo it', async () => {
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
  const ics = (name, uid, title, n) => `BEGIN:VCALENDAR\r\nX-WR-CALNAME:${name}\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART;VALUE=DATE:${day(n)}\r\nSUMMARY:${title}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  const real = globalThis.fetch;
  globalThis.fetch = async (u, o) => (String(u).startsWith('https://school.example/') ? new Response(String(u).endsWith('.ics') ? ics('School', 's1', 'Sports day', 2) : '<html>') : real(u, o));
  await page.click('[data-cal="settings"]');
  await page.click('[data-bring="follow"]');
  await page.fill('.cl-follow [name="url"]', 'https://school.example/page');
  await page.click('.cl-follow .btn.primary');
  await has(page, '.cl-follow .cl-bad', 'opens a web page');
  await page.fill('.cl-follow [name="url"]', 'webcal://school.example/a.ics');
  await t.shot(page, 'calendar-follow');
  await page.click('.cl-follow .btn.primary');
  await gone(page, '.cl-follow');
  await has(page, '.cl-set-body', 'School');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-bring="file"]')]);
  await chooser.setFiles({ name: 'club.ics', mimeType: 'text/calendar', buffer: Buffer.from(ics('Club', 'c1', 'Club night', 3)) });
  await has(page, '.cl-import', 'Club night');
  if (await page.locator('.cl-imp-list li').count() !== 1) throw new Error('the import preview repeats an event');
  await t.shot(page, 'calendar-import');
  await page.click('.cl-import .btn.primary');
  await has(page, '.cl-import', 'Added 1 event.');
  await page.click('.cl-import [data-cancel]');
  await gone(page, '.cl-import');
  await t.shot(page, 'calendar-settings');
  await page.keyboard.press('Escape');
  await page.click('[data-view="agenda"]');
  await has(page, '.cl-body', 'Sports day');
  if ((await page.locator('.cl-body').textContent()).includes('Club night')) throw new Error('the import was not undone');
  await page.click('[data-view="month"]');
  globalThis.fetch = real;
});
await t.step('Calendar: an event every fortnight, then every 3 weeks', async () => {
  const saved = async () => (await page.evaluate(() => fetch('/api/v1/calendar', { headers: { 'x-dogear': '1' } }).then((r) => r.json()))).items.find((x) => x.title === 'Bins');
  await page.click('[data-cal="new"]');
  await page.fill('.cl-edit [name="title"]', 'Bins');
  await page.selectOption('.cl-edit [name="freq"]', 'fortnight');
  await page.click('.cl-edit .btn.primary');
  await gone(page, '.cl-edit');
  let r = (await saved()).repeat;
  if (r.freq !== 'weekly' || r.interval !== 2) throw new Error(JSON.stringify(r));
  await page.locator('.cl-chip', { hasText: 'Bins' }).first().click();
  if (await page.inputValue('.cl-edit [name="freq"]') !== 'fortnight') throw new Error('the form forgot the fortnight');
  await page.selectOption('.cl-edit [name="freq"]', 'custom');
  await page.fill('.cl-edit [name="interval"]', '3');
  await page.selectOption('.cl-edit [name="ends"]', 'count');
  await page.fill('.cl-edit [name="count"]', '6');
  await t.shot(page, 'calendar-repeat');
  await page.click('.cl-edit .btn.primary');
  await page.locator('.cl-scope [value="all"]').click();
  await gone(page, '.cl-edit');
  r = (await saved()).repeat;
  if (r.interval !== 3 || r.count !== 6) throw new Error(JSON.stringify(r));
});
await t.step('Calendar settings: a link for an app, and its menu takes clicks', async () => {
  await page.click('[data-cal="settings"]');
  await page.click('[data-feed="new"]');
  await page.fill('dialog input[name="v"]', 'Tesserae');
  await page.press('dialog input[name="v"]', 'Enter');
  await has(page, '.cl-feed-url', 'Link for Tesserae');
  await page.click('[data-feed="menu"]');
  await page.locator('.de-mi', { hasText: 'Rename' }).click();
  await page.fill('dialog input[name="v"]', 'Kitchen screen');
  await page.press('dialog input[name="v"]', 'Enter');
  await has(page, '.cl-cals', 'Kitchen screen');
  await page.click('[data-feed="menu"]');
  await t.shot(page, 'calendar-link-menu');
  // All of it can be clicked, past the window's edge too. Safari clips a window's own content there;
  // a transform makes Chrome do the same.
  const whole = await page.locator('.de-pop').evaluate((el) => {
    const box = el.closest('dialog');
    const was = el.getBoundingClientRect();
    box.style.transform = 'translateZ(0)';
    const r = el.getBoundingClientRect();
    const edge = box.getBoundingClientRect().right;
    if (Math.abs(r.left - was.left) > 1) return false;
    return r.right > edge + 20 && el.contains(document.elementFromPoint(r.right - 12, r.top + r.height / 2));
  });
  if (!whole) throw new Error('the menu is cut off at the edge of the window');
  await page.locator('.de-mi', { hasText: 'Remove' }).click();
  await page.locator('dialog .danger-fill').click();
  await has(page, '.cl-cals', 'No links yet');
  await page.keyboard.press('Escape');
});

// ---------- Tasks: details, menus, board, filters, history ----------
await t.step('a task: details, comment, subtask, menu', async () => {
  await at(page, '#/tasks', '.tk-item');
  await page.locator('.tk-item', { hasText: 'Pack bags' }).locator('.tk-title').click();
  await page.locator('.tk-detail').waitFor();
  await page.fill('.tk-d-addsub input', 'Passports');
  await page.press('.tk-d-addsub input', 'Enter');
  await has(page, '.tk-d-subs', 'Passports');
  await page.fill('.tk-d-addcomment textarea', 'Smoke comment');
  await page.locator('.tk-d-addcomment button').click();
  await has(page, '.tk-comments', 'Smoke comment');
  await page.locator('.tk-detail [data-act="close"]').click();
  await gone(page, '.tk-detail');
  await page.locator('.tk-item', { hasText: 'Pack bags' }).hover();
  await page.locator('.tk-item', { hasText: 'Pack bags' }).locator('[data-act="more"]').click();
  await has(page, '.de-menu', 'Duplicate');
  await page.keyboard.press('Escape');
});
await t.step('a collection: board, section, sort', async () => {
  await page.locator('.de-task-nav a', { hasText: 'Trips' }).click();
  await has(page, '.tk-head', 'Trips');
  await page.locator('[data-act="viewmenu"]').click();
  await page.locator('.de-mi', { hasText: 'Board' }).click();
  await page.locator('.tk-board').waitFor();
  await page.locator('[data-act="viewmenu"]').click();
  await page.locator('.de-mi', { hasText: /^\W*List/ }).click();
  await gone(page, '.tk-board');
  await page.locator('[data-act="projectmenu"]').click();
  await page.locator('.de-mi', { hasText: 'Duplicate' }).click();
  await has(page, '.tk-head', /Trips.*copy|copy.*Trips/i);
  await has(page, '.tk-item', 'Pack bags');
  await page.locator('[data-act="projectmenu"]').click();
  await page.locator('.de-mi', { hasText: 'Archive' }).click();
  await at(page, '#/tasks/archived', '[data-act="unarchive"]');
});
await t.step('filters, Done and Progress', async () => {
  await at(page, '#/tasks/filters', '[data-act="usefilter"]');
  await page.locator('[data-act="newfilter"]').click();
  await page.fill('.tk-filterdlg [name=name]', 'Smoke filter');
  await page.fill('.tk-filterdlg [name=query]', '#Trips');
  await has(page, '.tk-filter-check', /Matches 1 |Matches 2 /);
  await page.locator('.tk-filterdlg button[value=ok]').click();
  await has(page, '.tk-head', 'Smoke filter');
  await has(page, '.tk-item', 'Pack bags');
  await at(page, '#/tasks/done', '.tk-doneitem');
  await has(page, '.tk-doneitem', 'Water the garden');
  await at(page, '#/tasks/progress', '.tk-bars');
});
await t.step('Alt+T adds a task from anywhere', async () => {
  await page.keyboard.press('Alt+KeyT');
  await page.locator('dialog[open] .tk-quick-input').fill('Dialog task today');
  await page.locator('dialog[open] .tk-quick-input').press('Enter');
  await page.keyboard.press('Escape');
  await at(page, '#/tasks', '.tk-item');
  await has(page, '.tk-item', 'Dialog task');
});

// ---------- Pages and Settings ----------
await t.step('a page: menu, duplicate, history, move, trash and restore', async () => {
  await page.locator('.de-ti-link', { hasText: 'Getting started' }).first().click();
  await page.locator('.ed .blk').first().waitFor();
  const menu = async (label) => { await page.locator('[data-act="pagemenu"]').click(); await page.locator('.de-mi', { hasText: label }).first().click(); };
  await menu('Page history');
  await page.locator('dialog[open]').waitFor();
  await page.keyboard.press('Escape');
  await gone(page, 'dialog[open]');
  await menu('Move to…');
  await page.locator('.de-picker input').waitFor();
  await page.keyboard.press('Escape');
  await menu('Duplicate');
  await has(page, '.de-title', '(copy)');
  await menu('Move to trash');
  await at(page, '#/trash', '.de-trash li[data-id]');
  await page.locator('[data-restore]').first().click();
  await has(page, '.de-tree', '(copy)');
});
await t.step('the space menu and a new shared space', async () => {
  await page.locator('[data-act="space"]').click();
  await page.locator('.de-mi', { hasText: 'New shared space' }).click();
  await page.locator('dialog[open] input').fill('Smoke family');
  await page.locator('dialog[open] input').press('Enter');
  await has(page, '.de-space-name', 'Smoke family');
  await page.locator('[data-act="space"]').click();
  await page.locator('.de-mi', { hasText: 'People and sharing' }).click();
  await page.locator('.de-people').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('[data-act="space"]').click();
  await page.locator('.de-mi', { hasText: 'Private' }).click();
});
await t.step('Settings: every tab, a font change and an export', async () => {
  await at(page, '#/settings', '.de-settings');
  await page.locator('[data-set="font"]').selectOption('serif');
  must(await page.evaluate(() => document.documentElement.dataset.font) === 'serif', 'the font did not change');
  for (const pane of ['transfer', 'connect', 'storage']) {
    await page.locator(`[data-pane-btn="${pane}"]`).click();
    await page.locator(`[data-pane="${pane}"]`).waitFor();
    if (pane === 'connect') await has(page, '.de-devices:not(.de-keys)', 'No devices linked');
  }
  await page.locator('[data-pane-btn="transfer"]').click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('[data-act="export"]').click()]);
  must(/\.zip$/.test(file.suggestedFilename()), 'no zip was made');
});
await t.step('no errors on the pages', async () => t.noErrors(page));
await ctx.close();

// ---------- Phone ----------
await t.step('phone: Home, Feeds, an article, Shopping and Alerts fit', async () => {
  const phone = await t.open(PHONE);
  await phone.page.goto(`${t.base}/#/home`);
  await phone.page.locator('.hb-brief').waitFor();
  await t.fits(phone.page, 'Home');
  await at(phone.page, '#/feeds', '.fd-phead');
  await phone.page.locator('.fd-list [data-show="all"]').click();
  await phone.page.locator('.fd-prow').first().waitFor();
  await t.fits(phone.page, 'Feeds');
  await t.shot(phone.page, 'hub-phone-feeds');
  await phone.page.locator('.fd-prow').first().click();
  await phone.page.locator('.fd-particle').waitFor();
  await t.fits(phone.page, 'an article');
  await at(phone.page, '#/feeds/s/all', '.fd-prow');
  await phone.page.locator('.fd-prow', { hasText: 'closer look' }).click();
  await has(phone.page, '.fd-body', 'Full text: the rest');
  const para = phone.page.locator('.fd-body p').first();
  await para.tap();
  await phone.page.waitForTimeout(700);
  must(!(await phone.page.locator('.fd-body', { hasText: 'Whole story' }).count()), 'one tap should not load the whole story');
  await para.tap(); await para.tap();
  await has(phone.page, '.fd-body', 'Whole story: the last part');
  await t.shot(phone.page, 'hub-phone-full-article');
  await at(phone.page, '#/feeds/s/all', '.fd-prow');
  await phone.page.locator('.fd-prow', { hasText: 'Slow cooker' }).click();
  await has(phone.page, '.fd-article h1', 'Slow cooker');
  await has(phone.page, '.fd-body', 'Full text: the rest');
  await para.tap(); await para.tap();
  await has(phone.page, '.de-toast', 'no more text');
  await at(phone.page, '#/feeds/sources', '.fd-src');
  await at(phone.page, '#/shop', '.sh-wrap h1');
  await t.fits(phone.page, 'Shopping');
  await at(phone.page, '#/alerts', '.hw-alert');
  await t.fits(phone.page, 'Alerts');
  t.noErrors(phone.page);
  await phone.ctx.close();
});
await t.done();
