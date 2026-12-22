import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Library, parseQuery, warmAllAssets, ASSET_STEP } from '../src/library.js';
import { buildSeed } from '../tools/seed.js';
import { fakeCtx } from './do.js';

const OWNER = { owner: true };
const PUBLIC = { owner: false };
const lib = () => new Library(fakeCtx(), {});

test('the 18F seed imports as public books on one shelf, once', () => {
  const L = lib();
  const seed = buildSeed('.');
  const made = L.importBooks(seed, { mark: 'seeded-18f' });
  assert.equal(made.length, 10);
  assert.deepEqual(L.importBooks(seed, { mark: 'seeded-18f' }), []);
  const n = L.one('SELECT COUNT(*) AS n FROM pages').n;
  assert.equal(n, 245);
  const home = L.home(PUBLIC);
  assert.ok(JSON.stringify(home).includes('18F Guides'));
  const r = L.search('plain language', PUBLIC);
  assert.ok(r.results.length > 0, 'search finds seeded pages');
  assert.ok(L.redirect('/18f/content-guide/our-style/active-voice/') || L.redirect('/18f/content-guide/our-style/active-voice'), 'old URLs redirect');
});

test('private books are hidden from the public', () => {
  const L = lib();
  const b = L.saveBook({ name: 'House manual' });
  assert.equal(L.one('SELECT visibility FROM books WHERE id = ?', b.id).visibility, 'private');
  const p = L.createPage({ book_id: b.id, name: 'Dishwasher' });
  L.savePage({ id: p.id, name: 'Dishwasher', html: '<p>Reset by holding Start for three seconds.</p>', base: p.revision ?? 0 });
  assert.equal(L.book(b.slug, PUBLIC), null);
  assert.ok(L.book(b.slug, OWNER));
  assert.equal(L.search('dishwasher', PUBLIC).results.length, 0);
  assert.equal(L.search('dishwasher', OWNER).results.length, 1);
});

test('saving makes revisions, catches conflicts, and restores', () => {
  const L = lib();
  const b = L.saveBook({ name: 'Notes', visibility: 'public' });
  const p = L.createPage({ book_id: b.id, name: 'One' });
  const s1 = L.savePage({ id: p.id, name: 'One', html: '<p>first</p>', base: 0 });
  const s2 = L.savePage({ id: p.id, name: 'One', html: '<p>second</p>', base: s1.revision });
  assert.equal(s2.revision, s1.revision + 1);
  assert.throws(() => L.savePage({ id: p.id, name: 'One', html: '<p>stale</p>', base: s1.revision }), (e) => e.code === 'conflict');
  assert.equal(L.revisions(p.id).revisions.length, 2);
  const cmp = L.compare(p.id, s1.revision, s2.revision);
  assert.match(cmp.html, /<ins>second<\/ins>/);
  L.restoreRevision(p.id, s1.revision);
  assert.match(L.pageForEdit(p.id).page.html, /first/);
});

test('a renamed page keeps its old address', () => {
  const L = lib();
  const b = L.saveBook({ name: 'Guide', visibility: 'public' });
  const p = L.createPage({ book_id: b.id, name: 'Old name' });
  const s = L.savePage({ id: p.id, name: 'Old name', html: '<p>x</p>', base: 0 });
  L.savePage({ id: p.id, name: 'New name', html: '<p>x</p>', base: s.revision });
  const got = L.page('guide', 'old-name', PUBLIC);
  const redirect = L.redirect('/books/guide/page/old-name');
  assert.ok(got?.redirect || redirect, 'old slug redirects');
});

test('the recycle bin restores deleted pages', () => {
  const L = lib();
  const b = L.saveBook({ name: 'Bin', visibility: 'public' });
  const p = L.createPage({ book_id: b.id, name: 'Gone' });
  L.savePage({ id: p.id, name: 'Gone', html: '<p>findme</p>', base: 0 });
  L.deletePage(p.id);
  assert.equal(L.search('findme', OWNER).results.length, 0);
  assert.equal(L.bin().length >= 1 || L.bin().pages?.length >= 1, true);
  L.restore('page', p.id);
  assert.equal(L.search('findme', OWNER).results.length, 1);
});

test('search query syntax', () => {
  const q = parseQuery('"exact words" -skip [os=linux] {in:house} {type:page} cat');
  assert.deepEqual(q.phrases, ['exact words']);
  assert.deepEqual(q.not, ['skip']);
  assert.equal(q.tags[0].name, 'os'); assert.equal(q.tags[0].value, 'linux');
  assert.equal(q.in, 'house');
  assert.deepEqual(q.types, ['page']);
  assert.deepEqual(q.words, ['cat']);
});

test('backup dump restores into an empty library', () => {
  const A = lib();
  A.importBooks(buildSeed('.'), { mark: 'seeded-18f' });
  const B = lib();
  B.restoreBegin();
  for (const t of A.dumpTables()) B.restoreRows(t.table, t.rows);
  let after = 0, rows;
  while ((rows = A.dumpPages(after)).length) { B.restoreRows('pages', rows); after = rows.at(-1).id; }
  after = 0;
  while ((rows = A.dumpRevisions(after)).length) { B.restoreRows('revisions', rows); after = rows.at(-1).id; }
  B.restoreEnd();
  assert.equal(B.one('SELECT COUNT(*) AS n FROM pages').n, 245);
  assert.ok(B.search('plain language', PUBLIC).results.length > 0);
});

test('clip adds a shared web page to a private Inbox book', () => {
  const L = lib();
  const r = L.clip({ url: 'https://example.com/post/', title: 'A post', text: 'Line one\n\nLine <two>', note: 'Read later' });
  assert.equal(r.ok, true); assert.equal(r.book, 'Inbox');
  const p = L.pageForEdit(r.id).page;
  assert.match(p.html.replace(/\n/g, ""), /<blockquote><p>Line one<\/p><p>Line &lt;two&gt;<\/p><\/blockquote>/);
  assert.match(p.html, /href="https:\/\/example.com\/post\/"/);
  assert.equal(L.book('inbox', PUBLIC), null, 'Inbox is private');
  assert.equal(L.clip({ url: 'https://example.com/b', title: 'B' }).book, 'Inbox');
  assert.equal(L.one("SELECT COUNT(*) AS n FROM books WHERE name = 'Inbox'").n, 1);
  assert.equal(L.clip({ url: 'javascript:alert(1)' }).ok, false);
});

test('household inventory: items, table view and coming-up dates', () => {
  const L = lib();
  const inv = L.newInventory();
  assert.equal(L.newInventory().existed, true);
  const b = L.one('SELECT * FROM books WHERE slug = ?', inv.slug);
  assert.equal(b.visibility, 'private');
  const chapters = L.all('SELECT name FROM chapters WHERE book_id = ?', b.id).map((c) => c.name);
  assert.ok(chapters.includes('Kitchen'));
  const p = L.createPage({ book_id: b.id, name: 'Dishwasher' });
  assert.match(L.pageForEdit(p.id).page.html, /Receipt and manual/, 'new items start from the Item template');
  const soon = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
  L.savePage({ id: p.id, name: 'Dishwasher', html: '<p>Bosch</p>', base: 0, tags: [{ name: 'room', value: 'Kitchen' }, { name: 'warranty until', value: soon }, { name: 'review by', value: '2099-01-01' }] });
  const t = L.table(inv.slug, OWNER);
  assert.deepEqual(t.columns, ['room', 'warranty until', 'review by']);
  assert.equal(t.rows.length, 1); assert.equal(t.rows[0].tags.room, 'Kitchen');
  assert.equal(L.table(inv.slug, PUBLIC), null);
  const due = L.due(OWNER);
  assert.equal(due.length, 1); assert.equal(due[0].kind, 'warranty until'); assert.equal(due[0].date, soon);
  assert.deepEqual(L.due(PUBLIC), []);
});

test('ask context finds pages and keeps text short', () => {
  const L = lib();
  L.importBooks(buildSeed('.'), { mark: 'seeded-18f' });
  const ctx = L.askContext('How should I write in plain language?', PUBLIC);
  assert.ok(ctx.length > 0 && ctx.length <= 6);
  assert.ok(ctx.every((c) => c.text.length <= 1602 && c.path.startsWith('/books/')));
  assert.deepEqual(L.askContext('the of and', PUBLIC), []);
});

test('a plain-words question falls back to matching any meaningful word', () => {
  const L = lib();
  const b = L.saveBook({ name: 'House', visibility: 'public' });
  const p = L.createPage({ book_id: b.id, name: 'Dishwasher' });
  L.savePage({ id: p.id, name: 'Dishwasher', html: '<p>Hold Start to reset.</p>', base: 0 });
  const r = L.search('how do I reset the dishwasher', PUBLIC);
  assert.equal(r.results.length, 1); assert.equal(r.query.loosened, true);
});

test('backupTo writes a restorable copy and a readable zip; restoreFrom puts it back', async () => {
  const store = new Map();
  const BACKUPS = {
    put: async (k, v, o = {}) => { store.set(k, { body: typeof v === 'string' ? v : Buffer.from(v), meta: o.customMetadata }); },
    get: async (k) => { const x = store.get(k); return x ? { text: async () => String(x.body), arrayBuffer: async () => x.body } : null; },
  };
  const A = new Library(fakeCtx(), { BACKUPS });
  A.importBooks(buildSeed('.'), { mark: 'seeded-18f' });
  const b = A.saveBook({ name: 'House manual' });
  const p = A.createPage({ book_id: b.id, name: 'Fuse box' });
  A.savePage({ id: p.id, name: 'Fuse box', html: '<p>In the garage.</p>', base: 0 });
  const r = await A.backupTo('2026-12-20');
  assert.equal(r.pages, 246);
  assert.ok(store.has('scout/2026-12-20.json') && store.has('scout/2026-12-20/readable.zip'));
  const zip = store.get('scout/2026-12-20/readable.zip').body;
  assert.equal(zip.readUInt32LE(0), 0x04034b50, 'readable copy is a zip');
  assert.ok(zip.includes(Buffer.from('markdown/house-manual/')) && zip.includes(Buffer.from('web/house-manual/index.html')), 'has both forms, private books included');
  const B = new Library(fakeCtx(), { BACKUPS });
  const back = await B.restoreFrom('2026-12-20');
  assert.equal(back.pages, 246);
  assert.equal(B.search('garage', OWNER).results.length, 1);
});

test('warmAssets copies 18F images into R2 in steps so backups stay under the subrequest limit', async () => {
  const files = new Map(); let fetches = 0;
  const FILES = {
    list: async ({ prefix }) => ({ objects: [...files.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
    put: async (k, v) => { files.set(k, Buffer.from(v)); },
    get: async (k) => { const b = files.get(k); return b ? { arrayBuffer: async () => b } : null; },
  };
  const ASSETS = { fetch: async (req) => { fetches += 1; const u = new URL(req.url).pathname; return u.includes('nope') ? new Response('', { status: 404 }) : new Response(`img:${u}`, { headers: { 'content-type': 'image/png' } }); } };
  const L = new Library(fakeCtx(), { FILES, ASSETS });
  L.importBooks(buildSeed('.'), { mark: 'seeded-18f' });
  const b = L.saveBook({ name: 'Odd' }); const p = L.createPage({ book_id: b.id, name: 'Gone' });
  L.savePage({ id: p.id, name: 'Gone', html: '<p><img src="/files/18f/nope.png"></p>', base: 0 });
  const urls = L.assetUrls();
  assert.ok(urls.length > ASSET_STEP, 'more images than one step');
  const first = await L.warmAssets();
  assert.equal(first.done, false); assert.ok(fetches <= ASSET_STEP);
  await warmAllAssets(L);
  assert.equal(files.size, urls.length - 1, 'every image but the missing one copied');
  const before = fetches;
  const bytes = await L.fileBytes(urls.find((u) => !u.includes('nope')), OWNER);
  assert.ok(bytes && fetches === before, 'read from R2, no asset fetch');
  await warmAllAssets(L);
  assert.equal(fetches, before + 1, 'later runs only retry the missing one');
});

test('a new book gets a cover from its name, and imports get one too', () => {
  const L = lib();
  assert.equal(L.saveBook({ name: 'Car' }).cover.symbol, 'car');
  assert.equal(L.saveBook({ name: 'Qwzx' }).cover.symbol, 'book');
  assert.equal(L.saveBook({ name: 'Recipes', cover: { symbol: 'pizza', color: '#EA580C' } }).cover.symbol, 'pizza');
  L.importBooks({ books: [{ name: 'Wedding', items: [{ type: 'page', name: 'Guests', html: '<p>List</p>' }] }] });
  assert.equal(L.cover(L.one("SELECT cover FROM books WHERE name = 'Wedding'").cover).symbol, 'ring');
});

test('tidy library suggests covers, shelves, duplicates and empty books, leaving 18F alone', () => {
  const L = lib();
  L.importBooks(buildSeed('.'), { mark: 'seeded-18f' });
  const car = L.saveBook({ name: 'Car' });
  L.run('UPDATE books SET cover = NULL WHERE id = ?', car.id); // e.g. made before covers existed
  L.saveBook({ name: 'Homelab', cover: { symbol: 'book', color: '#475569' } });
  L.saveBook({ name: 'Homelab (2)', cover: { symbol: 'server', color: '#2563EB' } });
  const r = L.tidyReport();
  assert.equal(r.books, 3);
  assert.deepEqual(r.covers.map((c) => [c.name, c.suggestion.symbol]).sort(), [['Car', 'car'], ['Homelab', 'server']]);
  assert.ok(r.shelves.some((s) => s.name === 'Car' && s.shelf.name === 'Travel' && !s.shelf.id));
  assert.equal(r.duplicates.length, 1);
  assert.equal(r.empty.length, 3);
  const out = L.applyTidy({ covers: r.covers.map((c) => ({ id: c.id, ...c.suggestion })), shelves: r.shelves.map((s) => ({ book_id: s.id, shelf_id: s.shelf.id, shelf_name: s.shelf.name })) });
  assert.ok(out.changed >= 4);
  const after = L.tidyReport();
  assert.equal(after.covers.length, 0);
  assert.equal(after.shelves.length, 0);
  assert.equal(L.one("SELECT COUNT(*) AS n FROM shelves WHERE name = 'Tech'").n, 1);
  assert.deepEqual(L.applyTidy({ covers: [{ id: car.id, symbol: 'no-such-symbol' }] }), { changed: 0 });
});
