import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv } from './serve.mjs';
import { pairLink, cleanName } from '../src/devices.js';
import { sha256hex } from '../../../packages/kit/owner-devices.js';
import worker from '../src/worker.js';

const { env, headers } = await makeEnv(); // one for all: the sign-in keys are cached

const ask = (path, key, method = 'GET') => worker.fetch(new Request(`https://s.example${path}`, { method, headers: key ? { authorization: `Bearer ${key}` } : {} }), env);
const web = (path, method = 'GET', body) => worker.fetch(new Request(`https://s.example${path}`, { method, headers: { ...headers, 'x-schnauzer': '1' }, body: body && JSON.stringify(body) }), env);
const link = async () => new URL((await (await web('/api/v1/devices', 'POST', { name: '  My   iPhone ' })).json()).pair).searchParams.get('token');

test('a linked iPhone reads status and history, and only until it is removed', async () => {
  const key = await link();
  assert.match(key, /^sz1_[A-Za-z0-9]{40}$/);
  assert.equal((await ask('/api/app/v1/status', key)).status, 200);
  assert.equal((await ask('/api/app/v1/history?host=NAS&hours=24', key)).status, 200);
  for (const bad of [null, 'nope', `sz1_${'a'.repeat(40)}`]) assert.equal((await ask('/api/app/v1/status', bad)).status, 401);
  const { devices } = await (await web('/api/v1/devices')).json();
  assert.deepEqual(devices.map((d) => d.name), ['My iPhone']);
  assert.ok(devices[0].seen > 0);
  assert.equal((await ask('/api/app/v1/link', key, 'DELETE')).status, 200);
  assert.equal((await ask('/api/app/v1/status', key)).status, 401);
});

test('a device key opens nothing but the app routes', async () => {
  const key = await link();
  for (const [m, p] of [['GET', '/api/v1/status'], ['GET', '/api/v1/devices'], ['POST', '/api/v1/devices'], ['DELETE', '/api/v1/devices/x'], ['POST', '/api/home/report']]) {
    assert.equal((await ask(p, key, m)).status, 401, `${m} ${p}`);
  }
  assert.equal((await ask('/api/app/v1/devices', key)).status, 404);
});

test('too many requests are turned away before anything is asked', async () => {
  const busy = { APP_LIMIT: { limit: async () => ({ success: false }) }, FLOCK: null };
  assert.equal((await worker.fetch(new Request('https://s.example/api/app/v1/status'), busy)).status, 429);
});

test('an iPhone linked before Collar kept them stays linked and moves over; an idle one does not', async () => {
  const { store } = env.FLOCK.get();
  const add = async (id, key, days) => store.sql.exec('INSERT INTO devices (id, name, hash, created, seen) VALUES (?, ?, ?, ?, ?)', id, id, await sha256hex(key), 1, Date.now() - days * 86400_000);
  const [mine, idle] = [`sz1_${'m'.repeat(40)}`, `sz1_${'i'.repeat(40)}`];
  await add('mine', mine, 80);
  await add('idle', idle, 91);
  assert.equal((await ask('/api/app/v1/status', idle)).status, 401);
  const collar = env.COLLAR;
  env.COLLAR = {}; // Collar away: the phone still gets in
  assert.equal((await ask('/api/app/v1/status', mine)).status, 200);
  assert.equal((await web('/api/v1/devices')).status, 503);
  env.COLLAR = collar;
  assert.equal((await ask('/api/app/v1/status', mine)).status, 200);
  assert.equal(store.oldDevices().length, 0);
  const { devices } = await (await web('/api/v1/devices')).json();
  assert.ok(!devices.some((d) => d.name === 'idle'));
  const moved = devices.find((d) => d.name === 'mine');
  assert.equal((await web(`/api/v1/devices/${moved.id}`, 'DELETE')).status, 200);
  assert.equal((await ask('/api/app/v1/status', mine)).status, 401);
});

test('the link code carries the server, key and name', () => {
  const u = new URL(pairLink('https://s.example', 'sz1_x', 'Mum & Dad'));
  assert.equal(u.protocol, 'schnauzer:');
  assert.deepEqual([...u.searchParams], [['server', 'https://s.example'], ['token', 'sz1_x'], ['name', 'Mum & Dad']]);
  assert.equal(cleanName(''), 'iPhone');
});
