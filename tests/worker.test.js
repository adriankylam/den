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
