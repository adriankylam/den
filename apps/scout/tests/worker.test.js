import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { whoIs } from '../src/worker.js';

test('without Access settings nobody is the owner', async () => {
  assert.equal(await whoIs(new Request('https://scout.adrianlam.com/'), {}), null);
  assert.equal(await whoIs(new Request('https://scout.adrianlam.com/', { headers: { cookie: 'CF_Authorization=abc' } }), { ACCESS_TEAM: 'x', ACCESS_AUD: 'y', ALLOWED_EMAIL: 'a@b.c' }), null);
});

test('edit API refuses visitors who are not signed in', async () => {
  const res = await worker.fetch(new Request('https://scout.adrianlam.com/api/edit/books', { method: 'POST', body: '{}' }), {}, {});
  assert.equal(res.status, 401);
});

test('ask the wiki sends only found pages to the AI and returns sources', async () => {
  const { Library } = await import('../src/library.js');
  const { fakeCtx } = await import('./do.js');
  const { buildSeed } = await import('../tools/seed.js');
  const L = new Library(fakeCtx(), {});
  L.importBooks(buildSeed('.'), { mark: 'seeded-18f' });
  let sent;
  const env = { LIBRARY: { idFromName: () => 'x', get: () => L }, AI: { run: async (model, input) => { sent = input; return { response: 'Use short words [1].' }; } } };
  const { ask } = await import('../src/worker.js');
  const r = await ask(env, 'plain language tips', { owner: true });
  assert.equal(r.answer, 'Use short words [1].');
  assert.ok(r.sources.length > 0 && r.sources[0].path.startsWith('/books/'));
  assert.match(sent.messages[1].content, /\[1\]/);
  await assert.rejects(ask({ ...env, AI: undefined }, 'x y', { owner: true }), /Workers AI/);
});

test('signed-out page views come from the edge cache; misses are rate limited', async () => {
  const { Library } = await import('../src/library.js');
  const { fakeCtx } = await import('./do.js');
  const { buildSeed } = await import('../tools/seed.js');
  const L = new Library(fakeCtx(), {});
  L.importBooks(buildSeed('.'), { mark: 'seeded-18f' });
  let calls = 0;
  const lib = new Proxy(L, { get: (t, k) => (typeof t[k] === 'function' ? (...a) => { calls++; return t[k](...a); } : t[k]) });
  const store = new Map();
  globalThis.caches = { default: { match: async (r) => store.get(r.url)?.clone(), put: async (r, res) => { store.set(r.url, res); } } };
  const waits = [];
  const ctx = { waitUntil: (p) => waits.push(p) };
  let allow = true;
  const limit = { limit: async () => ({ success: allow }) };
  const env = { LIBRARY: { idFromName: () => 'x', get: () => lib }, PUBLIC_LIMIT: limit, HEAVY_LIMIT: { limit: async () => ({ success: false }) } };
  try {
    const first = await worker.fetch(new Request('https://scout.adrianlam.com/books'), env, ctx);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'no-cache, no-transform');
    await Promise.all(waits);
    assert.equal(store.size, 1);
    const before = calls;
    allow = false; // a hit doesn't touch the limit or the Library
    const second = await worker.fetch(new Request('https://scout.adrianlam.com/books'), env, ctx);
    assert.equal(second.status, 200);
    assert.equal(calls, before);
    assert.equal(second.headers.get('cache-control'), 'no-cache, no-transform');
    assert.equal(second.headers.get('x-scout-cc'), null);
    assert.equal(await second.text(), await first.text());
    // A miss past the limit, and the tighter limit on search.
    assert.equal((await worker.fetch(new Request('https://scout.adrianlam.com/shelves'), env, ctx)).status, 429);
    allow = true;
    assert.equal((await worker.fetch(new Request('https://scout.adrianlam.com/search?q=plain'), env, ctx)).status, 429);
    assert.equal((await worker.fetch(new Request('https://scout.adrianlam.com/api/search?q=plain'), env, ctx)).status, 429);
    // Someone with an Access cookie skips the cache (their view can include private books).
    const n = store.size;
    await worker.fetch(new Request('https://scout.adrianlam.com/recent', { headers: { cookie: 'CF_Authorization=abc' } }), env, ctx);
    await Promise.all(waits);
    assert.equal(store.size, n);
  } finally { delete globalThis.caches; }
});

test('DEV_OWNER only counts where Access is not set up', async () => {
  const { whoIs } = await import('../src/worker.js');
  const visit = new Request('https://scout.example/');
  assert.equal((await whoIs(visit, { DEV_OWNER: '1' })).owner, true);
  assert.equal(await whoIs(visit, { DEV_OWNER: '1', ACCESS_AUD: 'aud', ACCESS_TEAM: 'team', ALLOWED_EMAIL: 'a@example.com' }), null);
});

test('Dogear quick find: search results become titles and links', async () => {
  const { Library } = await import('../src/library.js');
  const { fakeCtx } = await import('./do.js');
  const { buildSeed } = await import('../tools/seed.js');
  const { shapeFind } = await import('../src/worker.js');
  const L = new Library(fakeCtx(), {});
  L.importBooks(buildSeed('.'), { mark: 'seeded-18f' });
  const r = shapeFind(L.search('accessibility', { owner: true }, { limit: 5 }));
  assert.ok(r.length >= 5);
  for (const x of r) { assert.ok(x.title && ['Book', 'Chapter', 'Page'].includes(x.kind)); assert.match(x.url, /^https:\/\/scout\.adrianlam\.com\/books\/[^/]+(\/(page|chapter)\/[^/]+)?$/); }
  assert.deepEqual(shapeFind({}), []);
});
