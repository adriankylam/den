// Study (was Cramble) smoke test: serve the site with the CSPs from _headers and
// click through Study's main flows in headless Chrome.
//   node .github/smoke-study.mjs            (CHROME=/path/to/chrome to pick a browser)
//   SHOTS=dir node .github/smoke-study.mjs  also saves screenshots
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';

import { cspFor } from './csp.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright-core')); } catch { ({ chromium } = require('playwright')); }

const root = join(import.meta.dirname, '..', 'public');
const csp = cspFor(await readFile(join(root, '_headers'), 'utf8'));
const types = { '.json': 'application/json', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p.endsWith('/')) p += 'index.html';
  try { const body = await readFile(join(root, p)); const h = { 'Content-Type': types[extname(p)] || 'application/octet-stream' }; const c = csp(new URL(req.url, 'http://x').pathname); if (c) h['Content-Security-Policy'] = c; res.writeHead(200, h); res.end(body); }
  catch { res.writeHead(404); res.end('not found'); }
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/study/`;

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
const shots = process.env.SHOTS;
let failed = false;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failed = true; };

async function run(viewport, label) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', e => errors.push(label + ': ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(label + ': ' + m.text()); });
  const shot = async name => { if (shots) await page.screenshot({ path: `${shots}/${label}-${name}.png` }); };

  await page.goto(base);
  await page.waitForSelector('#h-decks .deck-card');
  check(await page.locator('#h-decks article.deck-card').count() === 6, `${label}: six built-in decks on the home page`);
  check(/cards to study/.test(await page.textContent('#h-title')), `${label}: new cards are offered`);
  const apps = await page.locator('.mini-apps > summary').boundingBox();
  const mark = await page.locator('.brand img.mini-brand-icon').boundingBox();
  check(!!apps && !!mark && Math.abs((apps.y + apps.height / 2) - (mark.y + mark.height / 2)) <= 2 && Math.round(viewport.width - apps.x - apps.width) === 8, `${label}: the app switcher is in the top-right corner, in line with the icon`);
  const icon = page.locator('.brand img.mini-brand-icon');
  check(await icon.isVisible(), `${label}: the Tricks icon is shown beside the name`);
  check(await icon.evaluate((img) => img.complete && img.naturalWidth > 0), `${label}: the Tricks icon loads`);
  check((await page.locator('.brand').getAttribute('href')) === '/#/home', `${label}: the icon + name link to Tricks home`);
  check((await page.textContent('.course-menu summary')).trim() === 'Study', `${label}: the section menu says Study`);
  check(await page.locator('.course-list a[href="/typing/"]').count() === 1 && await page.locator('.course-list a[href="/#/courses"]').count() === 1, `${label}: the section menu links to Typing and Courses`);
  await shot('home');

  // flashcards
  await page.click('#h-go');
  await page.waitForSelector('#view-session:not([hidden])');
  const before = await page.textContent('#s-count');
  await page.keyboard.press('Space');
  await page.waitForTimeout(600);
  check(await page.locator('#grades.show').count() === 1, `${label}: Space flips the card and shows the grades`);
  await shot('card-back');
  await page.keyboard.press('3');
  await page.waitForTimeout(400);
  check(+(await page.textContent('#s-count')) === +before - 1, `${label}: grading Good moves on`);
  await page.keyboard.press('Space'); await page.waitForTimeout(100);
  await page.keyboard.press('1'); await page.waitForTimeout(400);
  check(+(await page.textContent('#s-count')) === +before - 1, `${label}: Again keeps the card in the session`);
  await page.keyboard.press('u'); await page.waitForTimeout(300);
  const saved = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('cramble:v1')).cards).length);
  check(saved === 1, `${label}: progress is saved and undo removes the last answer`);

  // quiz, multiple choice
  await page.goto(base + '#/quiz/b-capitals');
  await page.waitForSelector('#q-setup:not([hidden])');
  await page.click('#q-setup [data-val="mc"]');
  await page.click('#q-start');
  await page.waitForSelector('#q-options .opt');
  check(await page.locator('#q-options .opt').count() === 4, `${label}: multiple choice shows four answers`);
  await shot('quiz');
  for (let i = 0; i < 10; i++) {
    const answer = await page.evaluate(() => {
      const q = document.getElementById('q-text').textContent;
      return window.StudyDecks[0].cards.find(c => c.front === q).back;
    });
    await page.locator('#q-options .opt', { hasText: answer }).first().click();
    await page.waitForTimeout(50);
    if (await page.locator('#q-next:not([hidden])').count()) await page.click('#q-next');
  }
  await page.waitForSelector('#q-result:not([hidden])');
  check((await page.textContent('#r-pct')) === '100%', `${label}: right answers score 100%`);
  await page.waitForTimeout(1200);
  await shot('quiz-result');

  // quiz, typed with a typo
  await page.click('#r-setup');
  await page.click('#q-setup [data-val="type"]');
  await page.click('#q-start');
  await page.waitForSelector('#q-type:not([hidden])');
  const ans = await page.evaluate(() => { const q = document.getElementById('q-text').textContent; return window.StudyDecks[0].cards.find(c => c.front === q).back.split(';')[0]; });
  await page.fill('#q-input', ans.toLowerCase());
  await page.keyboard.press('Enter');
  check(await page.locator('#q-feedback.ok').count() === 1, `${label}: a typed answer is accepted`);
  await page.keyboard.press('Escape');

  // make a deck by pasting text, then edit it
  await page.goto(base + '#/decks');
  await page.click('#k-import');
  await page.fill('#k-paste', 'bonjour - hello\nmerci - thank you\nau revoir - goodbye');
  await page.fill('#k-paste-name', 'French');
  await page.click('#k-paste-go');
  check(/3 cards/.test(await page.textContent('#k-note')), `${label}: pasted text makes a deck`);
  await page.click('.deck-row:has-text("French") a:has-text("Edit")');
  await page.fill('#e-front', 'oui'); await page.fill('#e-back', 'yes');
  await page.click('#e-add button[type=submit]');
  check(await page.locator('#e-cards li[data-card]').count() === 4, `${label}: a card can be added in the editor`);
  await shot('editor');

  // certification practice: exam-style question with an explanation
  await page.goto(base + '#/quiz/c-aws-clf');
  await page.waitForSelector('#q-setup:not([hidden])');
  check(!(await page.locator('#q-focus-row').isHidden()), `${label}: certification decks offer a topic focus`);
  await page.click('#q-start');
  await page.waitForSelector('#q-options .qopt');
  const right = await page.evaluate(() => {
    const deck = window.StudyStore.deck('c-aws-clf');
    const text = document.getElementById('q-text').textContent;
    const card = deck.cards.find(c => window.StudyCore.md(c.front).replace(/<[^>]+>/g, '') === text || c.front.replace(/`/g, '') === text);
    return card ? card.answer : null;
  });
  check(!!right, `${label}: the question comes from the bank`);
  if (right) {
    for (const a of right) await page.click(`#q-options [data-q="${a}"]`);
    if (right.length > 1) await page.click('#q-check');
  }
  await page.waitForSelector('#q-feedback .explain');
  check(await page.locator('#q-feedback.ok').count() === 1, `${label}: the right exam-style answer is marked right, with an explanation`);
  await shot('cert-question');
  const domTally = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('cramble:v1')).dom['c-aws-clf'] || {}).length);
  check(domTally === 1, `${label}: the answer counts towards its topic area`);

  // timed exam
  await page.goto(base + '#/exam/c-claude');
  await page.waitForSelector('#x-setup:not([hidden])');
  await page.click('#x-setup [data-val="20"]');
  await page.click('#x-start');
  await page.waitForSelector('#x-play:not([hidden])');
  check(/^\d+:\d\d/.test(await page.textContent('#x-timer')), `${label}: the exam has a running timer`);
  check(await page.locator('#x-grid button').count() === 20, `${label}: the question map has 20 questions`);
  await page.keyboard.press('b');
  await page.keyboard.press('f');
  await shot('exam');
  await page.keyboard.press('ArrowRight');
  check(/2 of 20/.test(await page.textContent('#x-num')), `${label}: arrow keys move between questions`);
  await page.click('#x-submit');
  await page.waitForSelector('#x-confirm:not([hidden])');
  check(/19 questions unanswered and 1 question flagged/.test(await page.textContent('#x-confirm-text')), `${label}: submitting warns about unanswered and flagged questions`);
  await page.click('#x-confirm-yes');
  await page.waitForSelector('#x-result:not([hidden])');
  check(await page.locator('#x-doms .dom-row').count() >= 3, `${label}: results show a score by topic`);
  check(await page.locator('#x-review > li').count() >= 19, `${label}: results list the questions to review`);
  await page.waitForTimeout(1100);
  await shot('exam-result');

  // AI prompt
  await page.goto(base + '#/decks');
  if (await page.locator('#k-import-box').isHidden()) await page.click('#k-import');
  await page.fill('#k-ai-topic', 'Azure Fundamentals');
  check(/practice questions for Azure Fundamentals/.test(await page.inputValue('#k-ai-prompt')), `${label}: the AI prompt includes the topic`);

  // home page shows the certification banks
  await page.goto(base + '#/');
  await page.waitForSelector('#h-certs .cert-card');
  check(await page.locator('#h-certs .cert-card').count() === 7, `${label}: seven certification banks on the home page`);
  await page.evaluate(() => document.getElementById('h-certs').scrollIntoView());
  await shot('home-certs');

  // flashcard view of an exam question
  await page.goto(base + '#/study/c-claude-dev');
  await page.waitForSelector('#flash.is-q');
  await page.keyboard.press('Space'); await page.waitForTimeout(650);
  check(await page.locator('#f-a .f-opts li.right').count() >= 1, `${label}: the back of a question card marks the right option`);
  await shot('cert-card');

  for (const v of ['stats', 'options']) {
    await page.goto(base + '#/' + v);
    await page.waitForSelector(`#view-${v}:not([hidden])`);
    await shot(v);
  }
  check(await page.locator('#st-heat i').count() === 112, `${label}: the heatmap has 16 weeks`);
  await page.close();
}

try {
  await run({ width: 1280, height: 860 }, 'desktop');
  await run({ width: 390, height: 780 }, 'phone');
} catch (e) { console.error(e); failed = true; }
check(!errors.length, 'no page errors' + (errors.length ? ':\n  ' + errors.join('\n  ') : ''));
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
