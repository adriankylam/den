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
