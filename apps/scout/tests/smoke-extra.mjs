// Extra smoke checks for the Scout wiki (run against `wrangler dev`): the home page
// lists the 18F Guides shelf, a page renders with its book tree and contents, the old
// /18f/ addresses redirect, search finds pages, the phone menu opens, the app switcher
// sits in the top-right corner, and the Scout icon + name link home.
export default async function (page, { name, colorScheme, fail }) {
  const apps = await page.locator('.mini-apps > summary').boundingBox();
  if (!apps || Math.round(page.viewportSize().width - apps.x - apps.width) > 16) fail(`app switcher is not in the top-right corner (${JSON.stringify(apps)})`);
  if ((await page.locator('.brand').getAttribute('href')) !== '/') fail('the Scout icon + name should link home');
  if (!(await page.getByText('18F Guides').count())) fail('home page does not show the 18F Guides shelf');
  if (colorScheme !== 'light') return;
  const base = page.url().replace(/\/$/, '');
  await page.goto(base + '/18f/content-guide/our-style/active-voice/', { waitUntil: 'networkidle' });
  if (!/\/books\/content-guide\/page\/active-voice$/.test(page.url())) fail(`old guide address did not redirect (${page.url()})`);
  if ((await page.locator('h1').textContent()).trim() !== 'Active voice') fail('page title is wrong');
  if (!(await page.locator('.side [aria-current="page"]').count())) fail('book tree does not mark the current page');
  if (await page.locator('a[href^="/edit/"]:not([href^="/edit/signin"])').count()) fail('a signed-out visitor sees editing links');
  if (name === 'desktop') {
    await page.keyboard.press('/');
    await page.keyboard.type('plain language');
    await page.waitForSelector('[data-results] a', { timeout: 5000 }).catch(() => fail('search showed no results'));
  } else {
    await page.click('[data-menu]');
    await page.waitForTimeout(300);
    const x = await page.locator('#side').evaluate((el) => el.getBoundingClientRect().left).catch(() => -999);
    if (x < -5) fail('phone menu did not open');
  }
}
