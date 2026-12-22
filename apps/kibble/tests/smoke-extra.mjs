// Kibble checks on top of packages/testing/site-smoke.mjs. Called once per page, size and theme.
//   - every page shows the Kibble header (icon + name linking home) with the same game switch, the right
//     game marked, the app switcher in the top-right corner, and ?solo hides
//     them;
//   - the switch links go to the other games;
//   - each new game can be played: Mines opens an area, a Nonogram can be
//     solved, Letters takes a word, Solitaire deals and moves, Mahjong takes
//     a pair.

const GAMES = [['', 'Fetch'], ['letters/', 'Letters'], ['sudoku/', 'Sudoku'], ['nonograms/', 'Nonograms'], ['minesweeper/', 'Mines'], ['solitaire/', 'Solitaire'], ['mahjong/', 'Mahjong'], ['2048/', '2048']];
const NAMES = Object.fromEntries(GAMES);
const SWITCH = GAMES.map(([path, label]) => `/${path} ${label}`).join(' | ');
export default async function (page, { name, colorScheme, pagePath, fail }) {
  const current = await page.locator('.kb-switch a[aria-current="page"]').textContent().catch(() => null);
  if (current !== NAMES[pagePath]) fail(`switch marks "${current}", expected "${NAMES[pagePath]}"`);
  if (name === 'desktop' && !(await page.locator('.kb-head .kb-brand').isVisible())) fail('Kibble name is not visible');
  const icon = page.locator('.kb-head .kb-brand img.mini-brand-icon');
  if (!(await icon.isVisible())) fail('the Kibble icon is not shown beside the name');
  else if (!(await icon.evaluate((img) => img.complete && img.naturalWidth > 0))) fail('the Kibble icon did not load');
  if ((await page.locator('.kb-head .kb-brand').getAttribute('href')) !== '/') fail('the Kibble icon + name should link to the Kibble home page');
  const apps = await page.locator('.mini-apps > summary').boundingBox();
  const width = page.viewportSize().width;
  if (!apps || Math.round(apps.y) !== 14 || Math.round(width - apps.x - apps.width) !== 8) fail(`app switcher is not in the top-right corner (${JSON.stringify(apps)})`);
  const shown = await page.locator('.kb-switch').evaluate((el) => getComputedStyle(el).display);
  if (!/flex/.test(shown)) fail(`Kibble header is unstyled (${shown})`);
  const links = await page.locator('.kb-switch a').evaluateAll((as) => as.map((a) => `${a.getAttribute('href')} ${a.textContent}`).join(' | '));
  if (links !== SWITCH) fail(`game switch differs from the others: ${links}`);

  if (colorScheme === 'dark') {
    // ?solo: just the game.
    await page.goto(page.url().replace(/[?#].*$/, '') + '?solo', { waitUntil: 'networkidle' });
    if (await page.locator('.kb-head').isVisible() || await page.locator('.mini-bar').isVisible() || await page.locator('.mini-apps').isVisible()) fail('?solo still shows the header');
  }
  if (colorScheme === 'light') await checkOptions(page, name, fail);
  if (name === 'phone' && colorScheme === 'light') await playGame(page, pagePath, fail);

  if (name !== 'desktop' || colorScheme !== 'light') return;
  const next = pagePath === '' ? 'Letters' : 'Fetch';
  await page.locator('.kb-switch a', { hasText: next }).click();
  await page.waitForLoadState('networkidle');
  if ((await page.locator('.kb-switch a[aria-current="page"]').textContent()) !== next) fail(`switch link to ${next} did not open it`);

}

// The shared Options panel: under the gear on desktop, a bottom sheet on a
// phone, with the This game section; Esc closes it and focus goes back.
async function checkOptions(page, name, fail) {
  // Wait for each close event: the game takes focus away then, and Enter would miss the gear.
  await page.evaluate(() => Promise.all([...document.querySelectorAll('dialog[open]')].map((d) => new Promise((done) => {
    d.addEventListener('close', done, { once: true });
    d.close();
  }))));
  const gear = page.locator('.kg-head [data-kg-options]').locator('visible=true').first();
  if (!(await gear.count())) { fail('no Options gear in the game head'); return; }
  await gear.focus();
  await page.keyboard.press('Enter');
  const dlg = page.locator('dialog.kgo[open]');
  if (!(await dlg.count())) { fail('the gear did not open the shared Options panel'); return; }
  await dlg.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)));
  const box = await dlg.boundingBox(), g = await gear.boundingBox(), vp = page.viewportSize();
  if (name === 'desktop') {
    if (box.width > 441 || box.y < g.y + g.height || Math.abs(box.x + box.width - (g.x + g.width)) > 16) fail(`Options panel is not a popover under the gear (${JSON.stringify(box)})`);
  } else if (Math.round(box.y + box.height) !== vp.height || Math.round(box.width) !== vp.width) fail(`Options panel is not a bottom sheet on a phone (${JSON.stringify(box)})`);
  if (box.y + box.height > vp.height + 1) fail('Options panel runs off the screen');
  if (!(await dlg.locator('.kgo-game h3').count())) fail('Options panel has no This game section');
  if ((await dlg.locator('h3').count()) < 2) fail('Options panel has no game options, only This game');
  await page.keyboard.press('Escape');
  if (await dlg.count()) fail('Esc did not close the Options panel');
  else if (name === 'desktop' && !(await gear.evaluate((b) => b === document.activeElement))) fail('focus did not go back to the gear');
}

// A quick real game on each new page, with touch (phone size).
async function playGame(page, pagePath, fail) {
  if (pagePath === 'minesweeper/') {
    await page.locator('#c40').tap();
    const st = await page.evaluate(() => { const b = window.__mines.board; return { status: b.status, open: b.open.filter(Boolean).length }; });
    if (st.status !== 'playing' || st.open < 2) fail(`first tap in Mines should open an area (${JSON.stringify(st)})`);
  }
  if (pagePath === 'nonograms/') {
    await page.locator('.chapter-card').first().tap();
    await page.waitForSelector('#chapter:not([hidden])');
    await page.locator('#chapter-tiles .tile').first().tap();
    await page.waitForSelector('#play:not([hidden])');
    const last = await page.evaluate(() => window.__nonograms.solveAllButOne());
    await page.locator('#g' + last).tap();
    if (await page.locator('#solved').isHidden()) fail('a solved nonogram did not show as solved');
    if (!(await page.locator('#solved-title').textContent()).toLowerCase().includes('heart')) fail('the first picture should be a heart');
    if ((await page.locator('#solved-stars svg.on').count()) !== 3) fail('a clean solve should earn 3 stars');
    await page.evaluate(() => { location.hash = 'gallery'; });
    await page.waitForSelector('#gallery:not([hidden])');
    await page.locator('#gallery-body [data-pic]').first().tap();
    if (!(await page.locator('#dlg-picture').isVisible())) fail('a gallery picture should open the viewer');
    await page.keyboard.press('Escape');
    if (!(await page.waitForFunction(() => window.__nonograms.awards().first, null, { timeout: 3000 }).catch(() => null))) fail('solving a picture should earn First picture');
    // A zoomed-in 30×30 picture on a phone scrolls, with the column numbers pinned on top.
    await page.evaluate(() => { location.hash = 'p/x-bicycle'; });
    await page.waitForFunction(() => window.__nonograms.current && window.__nonograms.current.w === 30);
    const pinned = await page.evaluate(() => {
      window.__nonograms.zoomBy(2);
      const wrap = document.querySelector('#board-wrap'), cols = document.querySelector('.col-clues');
      const before = cols.getBoundingClientRect().top;
      wrap.scrollTop = 200;
      return { scrolls: wrap.scrollHeight > wrap.clientHeight, moved: Math.abs(cols.getBoundingClientRect().top - before) };
    });
    if (!pinned.scrolls || pinned.moved > 1) fail(`big board should scroll with pinned clues (${JSON.stringify(pinned)})`);
    const hinted = await page.evaluate(() => { window.__nonograms.hint(); return window.__nonograms.current.grid.some((v) => v); });
    if (!hinted) fail('a hint should mark a cell');
    // Settings, progress and the tutorial.
    await page.locator('#play [data-open="settings"]').tap();
    if (!(await page.locator('#dlg-settings').isVisible())) fail('the settings button should open Settings');
    await page.locator('#set-mistakes [data-value="lives"]').tap();
    if ((await page.evaluate(() => window.__nonograms.opt('mistakes'))) !== 'lives') fail('picking 3 lives should save');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { location.hash = 'learn'; });
    await page.waitForFunction(() => window.__nonograms.current && window.__nonograms.current.pz.tutorial);
    for (const i of [5, 6, 7, 8, 9]) await page.locator('#g' + i).tap();
    if (!(await page.locator('#tut-step').textContent()).includes('2 of')) fail('filling row 2 should move the tutorial on');
    // The maker: draw a 5×5 heart, check it, play it from its link.
    await page.evaluate(() => { location.hash = 'make'; });
    await page.waitForSelector('#make:not([hidden])');
    await page.fill('#mk-w', '5'); await page.fill('#mk-h', '5'); await page.locator('#mk-size').tap();
    for (const i of [1, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 18, 22]) await page.locator(`#mk-board [data-i="${i}"]`).tap();
    await page.waitForFunction(() => /one answer/i.test(document.querySelector('#mk-status').textContent), null, { timeout: 3000 }).catch(() => fail('a heart should check out as having one answer'));
    await page.locator('#mk-play').tap();
    await page.waitForFunction(() => window.__nonograms.current && window.__nonograms.current.pz.custom).catch(() => fail('Play it should open the made puzzle'));
    // Any size of random grid.
    await page.evaluate(() => { location.hash = 'random/12x7'; });
    await page.waitForFunction(() => window.__nonograms.current && window.__nonograms.current.w === 12 && window.__nonograms.current.h === 7).catch(() => fail('a 12×7 random grid should open'));
  }
  if (pagePath === 'solitaire/') {
    // Deal a known Klondike game, tap the stock, then tap a card that can move.
    await page.evaluate(() => window.__solitaire.deal('klondike', 12345));
    await page.locator('.card[data-at="stock"]').last().tap();
    if ((await page.evaluate(() => window.__solitaire.state.waste.length)) !== 1) fail('tapping the stock should turn a card over');
    const m = await page.evaluate(() => { const s = window.__solitaire; return s.S.moves(s.state).find((x) => x.from[0] === 't' || x.from === 'waste'); });
    if (m) {
      const before = await page.evaluate(() => window.__solitaire.state.moves);
      await page.locator(`.card[data-at="${m.from}"][data-i="${m.idx}"]`).tap();
      if ((await page.evaluate(() => window.__solitaire.state.moves)) <= before) fail('tapping a movable card should move it');
    }
    for (const g of ['spider', 'freecell']) {
      await page.evaluate((g) => { location.hash = g; }, g);
      await page.waitForFunction((g) => window.__solitaire.state.game === g, g);
      if ((await page.locator('.card').count()) !== (g === 'spider' ? 104 : 52)) fail(`${g} should show every card`);
    }
  }
  if (pagePath === 'mahjong/') {
    // Deal a known board, tap a free matching pair, then undo it.
    await page.evaluate(() => window.__mahjong.deal('turtle', 2024));
    if ((await page.locator('.tile').count()) !== 144) fail('the Turtle should show 144 tiles');
    const m = await page.evaluate(() => { const s = window.__mahjong; return s.M.pairs(s.state)[0]; });
    await page.locator(`.tile[data-i="${m.a}"]`).tap();
    await page.locator(`.tile[data-i="${m.b}"]`).tap();
    if ((await page.evaluate(() => window.__mahjong.M.left(window.__mahjong.state))) !== 142) fail('tapping a free pair should take it off');
    await page.locator('#undo').tap();
    if ((await page.evaluate(() => window.__mahjong.M.left(window.__mahjong.state))) !== 144) fail('undo should put the pair back');
  }
  if (pagePath === 'letters/') {
    await page.keyboard.press('Escape'); // first-visit help
    const seed = await page.evaluate(() => window.__letters.wheel.seed);
    for (const ch of seed) await page.locator('#wheel .tile:not(.used)', { hasText: new RegExp('^' + ch.toUpperCase() + '$') }).first().tap();
    await page.locator('#btn-enter').tap();
    const found = await page.evaluate(() => window.__letters.found);
    if (!found.includes(seed)) fail(`tapping the full-wheel word ${seed} did not count it`);
  }
}
