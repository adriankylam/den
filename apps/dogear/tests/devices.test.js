import test from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, client } from './helpers.js';
import { handle } from '../src/worker.js';
import { fakeCollar } from './fake-collar.js';
import { clearOwnerDevices, sha256hex } from '../../../packages/kit/owner-devices.js';

const linkedEnv = () => { clearOwnerDevices(); return freshEnv({ COLLAR: fakeCollar() }); };

// A request from the phone app: no Access, no origin, a bearer token.
function app(env, token) {
  return async (method, path, body) => {
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    const init = { method, headers };
    if (body !== undefined) { init.body = JSON.stringify(body); headers['content-type'] = 'application/json'; }
    const res = await handle(new Request(`https://dogear.example${path}`, init), env, {});
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}

test('a phone linked before Collar kept them still works, and moves there', async () => {
  const env = linkedEnv();
  const token = 'dg1_' + 'k'.repeat(40);
  await client(env)('GET', '/api/v1/tree'); // makes the tables
  const add = async (id, tok, days) => env.DB.prepare('INSERT INTO devices (id, name, hash, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)').bind(id, id, await sha256hex(tok), 1, Date.now() - days * 86400e3).run();
  await add('mine', token, 80);
  await add('idle', 'dg1_' + 'i'.repeat(40), 91);
  const taken = [];
  // An older Collar that can't take phones over yet: nobody is signed out.
  assert.equal((await app(env, token)('GET', '/api/app/v1/tree')).status, 200);
  env.COLLAR.adoptOwnerDevice = async (d) => { taken.push(d); env.COLLAR.devices.set(token, { id: 'd_moved', userId: 'u_owner', label: d.label, createdAt: new Date(d.createdAt).toISOString(), usedAt: null }); return { ok: true, device: { id: 'd_moved' } }; };
  assert.equal((await app(env, token)('GET', '/api/app/v1/tree')).status, 200);
  assert.deepEqual(taken.map((d) => [d.label, d.hash]), [['mine', await sha256hex(token)]]);
  assert.equal(await env.DB.prepare('SELECT id FROM devices WHERE id = ?').bind('mine').first(), null);
  assert.deepEqual((await client(env)('GET', '/api/v1/devices')).data.devices.map((d) => d.id), ['d_moved']);
  assert.equal((await app(env, 'dg1_' + 'i'.repeat(40))('GET', '/api/app/v1/tree')).status, 401);
});

test('a linked phone stays in while Collar is briefly away, a stranger gets "try again"', async () => {
  const env = linkedEnv();
  const { token } = (await client(env)('POST', '/api/v1/devices', { name: 'iPhone' })).data;
  assert.equal((await app(env, token)('GET', '/api/app/v1/tree')).status, 200);
  env.COLLAR.verifyDeviceToken = async () => { throw new Error('down'); };
  assert.equal((await app(env, token)('GET', '/api/app/v1/tree')).status, 200);
  assert.equal((await app(env, 'dg1_' + 'b'.repeat(40))('GET', '/api/app/v1/tree')).status, 503);
});

test('link a device, use it, remove it', async () => {
  const env = linkedEnv();
  const web = client(env);
  let r = await web('POST', '/api/v1/devices', { name: "Adrian's iPhone" });
  assert.equal(r.status, 201);
  const { token, device, pair } = r.data;
  assert.match(token, /^dg1_[A-Za-z0-9]{40}$/);
  assert.match(pair, /^dogear:\/\/pair\?server=http%3A%2F%2Flocalhost&token=dg1_/);
  const phone = app(env, token);
  r = await phone('POST', '/api/app/v1/pages', { id: 'phonepage01', title: 'From the phone' });
  assert.equal(r.status, 201);
  r = await phone('GET', '/api/app/v1/tree');
  assert.equal(r.status, 200);
  assert.ok(r.data.pages.some((p) => p.title === 'From the phone'));
  // The web sees it too, and last_used_at was recorded.
  r = await web('GET', '/api/v1/devices');
  assert.equal(r.data.devices.length, 1);
  assert.ok(r.data.devices[0].last_used_at > 0);
  assert.equal(r.data.devices[0].hash, undefined);

  // A device can't list or make more devices.
  r = await phone('GET', '/api/app/v1/devices');
  assert.equal(r.status, 404);
  r = await phone('POST', '/api/app/v1/devices', { name: 'x' });
  assert.equal(r.status, 404);

  // Wrong or missing tokens.
  r = await app(env, 'dg1_' + 'a'.repeat(40))('GET', '/api/app/v1/tree');
  assert.equal(r.status, 401);
  assert.equal(r.data.error.code ?? r.data.code, 'device_signin');
  r = await app(env, null)('GET', '/api/app/v1/tree');
  assert.equal(r.status, 401);
  // The /api/v1 routes still need Access, even with a valid device token.
  r = await phone('GET', '/api/v1/tree');
  assert.equal(r.status, 401);

  // Removing the device signs it out at once.
  r = await web('DELETE', `/api/v1/devices/${device.id}`);
  assert.equal(r.status, 200);
  r = await phone('GET', '/api/app/v1/tree');
  assert.equal(r.status, 401);
});
