import test from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, client } from './helpers.js';
import { clearCollarCache } from '../../../packages/kit/collar.js';
import { fakeCollar } from './fake-collar.js';
import { findEverywhere } from '../src/find.js';

const app = (results) => ({ asked: [], async search(o) { this.asked.push(o); return { ok: true, results }; } });

test('find asks every connected app and passes on tidy results', async () => {
  const PAWS = app([{ kind: 'Article', title: 'Bali in winter', text: 'Blog', article: 12 }]);
  const CHOW = app([{ kind: 'Trip', title: 'Bali', text: '2027-01-02', url: 'https://satchel.adrianlam.com/#/trips/t1' }, { kind: 'Trip', title: 'Odd', url: 'javascript:alert(1)' }, { kind: 'Trip', title: 'Elsewhere', url: 'https://adrianlam.com.evil.test/' }]);
  const r = await client(freshEnv({ PAWS, CHOW }))('GET', '/api/v1/find?q=%20bali%20');
  assert.equal(r.status, 200);
  assert.deepEqual(CHOW.asked, [{ q: 'bali', limit: 5 }]);
  assert.deepEqual(r.data.groups, [
    { app: 'satchel', name: 'Satchel', results: [{ kind: 'Trip', title: 'Bali', text: '2027-01-02', url: 'https://satchel.adrianlam.com/#/trips/t1' }] },
    { app: 'paws', name: 'Paws', results: [{ kind: 'Article', title: 'Bali in winter', text: 'Blog', url: '#/feeds/s/all/a/12' }] },
  ]);
});

test('find: one app failing or slow leaves the others; short searches ask nobody', async () => {
  const CHOW = { async search() { throw new Error('no such method'); } };
  const SCOUT = { search: () => new Promise(() => {}) };
  const STASH = app([{ kind: 'Bill', title: 'Rent', url: 'https://stash.adrianlam.com/#/bills' }]);
  const g = await findEverywhere({ CHOW, SCOUT, STASH }, 'rent', { wait: 20 });
  assert.deepEqual(g.map((x) => [x.app, !!x.failed, x.results.length]), [['satchel', true, 0], ['scout', true, 0], ['stash', false, 1]]);
  assert.deepEqual(await findEverywhere({ STASH }, 're'), []);
  assert.deepEqual(await findEverywhere({ STASH }, '%_%_ '), []);
  assert.equal(STASH.asked.length, 1);
});

test('find is the owner\'s only', async () => {
  clearCollarCache();
  const STASH = app([]);
  const COLLAR = fakeCollar();
  await COLLAR.invite({ email: 'ann@x.com', name: 'Ann', scope: 's1', role: 'editor' });
  const r = await client({ ...freshEnv({ STASH, COLLAR }), DEV_EMAIL: undefined, DEV_MEMBER: 'ann@x.com' })('GET', '/api/v1/find?q=rent');
  assert.equal(r.data.code, 'owner_only');
  assert.equal(r.status, 403);
  assert.equal(STASH.asked.length, 0);
});
