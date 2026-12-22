import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.js';
import { newDevice, pairLink, deviceHash, MAX_DEVICES } from '../src/devices.js';
import worker from '../src/worker.js';

function fakeStore() {
  const db = new DatabaseSync(':memory:');
  const t = { now: 1_000_000_000_000 };
  const store = new Store({ sql: { exec(q, ...a) { const s = db.prepare(q); const rows = /^\s*SELECT/i.test(q) ? s.all(...a).map((r) => ({ ...r })) : (s.run(...a), []); return { toArray: () => rows }; } } }, async () => {}, () => t.now);
  return { store, t };
}
const env = (store, extra = {}) => ({
  FLOCK: { idFromName: (n) => n, get: () => ({
    forDevice: async (hash, ask, ...args) => { const d = store.device(hash); if (!d) return null; return ask === 'unlink' ? { ok: store.removeDevice(d.id) } : ask === 'history' ? store.history(...args) : store.status(); },
  }) }, ...extra });
const ask = (path, key, method = 'GET', e) => worker.fetch(new Request(`https://s.example${path}`, { method, headers: key ? { authorization: `Bearer ${key}` } : {} }), e);

test('a linked iPhone reads status and history, and only until it is removed', async () => {
  const { store } = fakeStore();
  const { key, row } = await newDevice('  My   iPhone ');
  assert.equal(row.name, 'My iPhone');
  assert.ok(!JSON.stringify(row).includes(key), 'the key itself is never stored');
  assert.equal(store.addDevice(row), true);
  const e = env(store);
  assert.equal((await ask('/api/app/v1/status', key, 'GET', e)).status, 200);
  assert.equal((await ask('/api/app/v1/history?host=NAS&hours=24', key, 'GET', e)).status, 200);
  for (const bad of [null, 'nope', `sz1_${'a'.repeat(40)}`]) assert.equal((await ask('/api/app/v1/status', bad, 'GET', e)).status, 401);
  assert.equal((await ask('/api/app/v1/link', key, 'DELETE', e)).status, 200);
  assert.equal((await ask('/api/app/v1/status', key, 'GET', e)).status, 401);
});

test('a device key opens nothing but the app routes', async () => {
  const { store } = fakeStore();
  const { key, row } = await newDevice('iPhone');
  store.addDevice(row);
  const e = env(store, { ACCESS_TEAM: 't', ACCESS_AUD: 'a', ALLOWED_EMAIL: 'a@b.c' });
  for (const [m, p] of [['GET', '/api/v1/status'], ['GET', '/api/v1/devices'], ['POST', '/api/v1/devices'], ['DELETE', `/api/v1/devices/${row.id}`], ['POST', '/api/home/report']]) {
    assert.equal((await ask(p, key, m, e)).status, 401, `${m} ${p}`);
  }
  assert.equal((await ask('/api/app/v1/devices', key, 'GET', e)).status, 404);
});

test('too many requests are turned away before the store is asked', async () => {
  const e = { APP_LIMIT: { limit: async () => ({ success: false }) }, FLOCK: null };
  assert.equal((await ask('/api/app/v1/status', `sz1_${'a'.repeat(40)}`, 'GET', e)).status, 429);
});

test('the device list is capped, and last used is written at most hourly', async () => {
  const { store, t } = fakeStore();
  const rows = await Promise.all(Array.from({ length: MAX_DEVICES + 1 }, (_, i) => newDevice(`Phone ${i}`)));
  assert.deepEqual(rows.map((r) => store.addDevice(r.row)), [...Array(MAX_DEVICES).fill(true), false]);
  const hash = rows[0].row.hash;
  store.device(hash); const first = t.now; t.now += 60_000; store.device(hash);
  assert.equal(store.devices().find((d) => d.name === 'Phone 0').seen, first);
  assert.ok(!('hash' in store.devices()[0]));
  assert.equal(store.removeDevice('nope'), false);
});

test('a phone nobody used for 90 days has to be linked again', async () => {
  const { store, t } = fakeStore();
  const { row } = await newDevice('Old iPhone');
  store.addDevice(row);
  t.now += 80 * 86400_000;
  assert.ok(store.device(row.hash));
  t.now += 91 * 86400_000;
  assert.equal(store.device(row.hash), null);
  assert.equal(store.devices().length, 0);
});

test('the link code carries the server, key and name', async () => {
  const u = new URL(pairLink('https://s.example', 'sz1_x', 'Mum & Dad'));
  assert.equal(u.protocol, 'schnauzer:');
  assert.deepEqual([...u.searchParams], [['server', 'https://s.example'], ['token', 'sz1_x'], ['name', 'Mum & Dad']]);
  assert.equal(await deviceHash(new Request('https://s.example')), null);
});
