// The owner's phones: Collar's side, through packages/kit/owner-devices.js as the apps use it.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { FakeD1 } from '../../../packages/testing/d1.js';
import { CollarApp, CollarAdmin } from '../src/worker.js';
import { resetSchemaCache } from '../src/db.js';
import { resetOwnerCache } from '../src/store.js';
import { ownerDevice, ownerDevices, linkOwnerDevice, unlinkOwnerDevice, clearOwnerDevices, sha256hex } from '../../../packages/kit/owner-devices.js';

let db;
const app = (id) => ({ COLLAR: new CollarApp({ props: { app: id } }, { DB: db, OWNER_EMAIL: 'owner@example.com' }) });
const admin = () => new CollarAdmin({}, { DB: db, OWNER_EMAIL: 'owner@example.com' });
const oldStore = (rows = []) => ({
  rows,
  find: async (hash) => rows.find((r) => r.hash === hash) || null,
  all: async () => [...rows],
  remove: async (id) => { rows.splice(rows.findIndex((r) => r.id === id), 1); },
});

beforeEach(() => { resetSchemaCache(); resetOwnerCache(); clearOwnerDevices(); db = new FakeD1(); });

test('link, use, list and remove an owner phone', async () => {
  const env = app('schnauzer');
  const { device } = await linkOwnerDevice(env, 'iPhone');
  assert.match(device.token, /^sz1_[A-Za-z0-9]{40}$/);
  assert.equal(JSON.stringify((await db.prepare('SELECT * FROM devices').all()).results).includes(device.token), false);
  assert.deepEqual(await ownerDevice(env, device.token, oldStore()), { id: device.id, name: 'iPhone' });
  assert.equal(await ownerDevice(app('dogear'), device.token.replace('sz1_', 'dg1_'), oldStore()), null);
  assert.equal((await app('dogear').COLLAR.verifyDeviceToken(device.token)).user, null); // another app's token
  assert.deepEqual((await ownerDevices(env, oldStore())).devices.map((d) => d.name), ['iPhone']);
  assert.equal((await ownerDevices(app('dogear'), oldStore())).devices.length, 0);
  assert.equal((await unlinkOwnerDevice(env, device.id)).ok, true);
  assert.equal(await ownerDevice(env, device.token, oldStore()), null);
  assert.equal((await unlinkOwnerDevice(env, device.id)).status, 404);
});

test('Kennel lists owner phones and signs one out, within a minute', async () => {
  const env = app('dogear');
  const { device } = await linkOwnerDevice(env, 'iPad');
  const now = Date.now();
  assert.ok(await ownerDevice(env, device.token, oldStore(), now));
  const [d] = (await admin().listDevices()).devices;
  assert.deepEqual([d.app, d.label], ['dogear', 'iPad']);
  await admin().revokeDevice({ id: d.id, by: 'kennel' });
  assert.equal(await ownerDevice(env, device.token, oldStore(), now + 61_000), null);
});

test('a phone the app linked itself moves over once, and stays out after it is removed', async () => {
  const env = app('dogear');
  const token = 'dg1_' + 'a'.repeat(40);
  const row = { id: 'x', name: 'Old iPhone', hash: await sha256hex(token), created: Date.now() - 9e9, used: Date.now() - 1000 };
  const old = oldStore([row]);
  const moved = await ownerDevice(env, token, old);
  assert.equal(moved.name, 'Old iPhone');
  assert.equal(old.rows.length, 0);
  await unlinkOwnerDevice(env, moved.id);
  // As if the app never heard that Collar took it, and asked again.
  assert.equal(await ownerDevice(env, token, oldStore([row])), null);
});

test('the list moves phones that have not been seen yet', async () => {
  const old = oldStore([{ id: 'x', name: 'iPad', hash: 'ab'.repeat(32), created: 1e12, used: null }]);
  const { devices } = await ownerDevices(app('schnauzer'), old);
  assert.deepEqual(devices, [{ id: `d_${'ab'.repeat(12)}`, name: 'iPad', created: 1e12, used: null }]);
  assert.equal(old.rows.length, 0);
});

test('only apps with owner tokens have them, 20 phones each, and nobody is invited to Schnauzer', async () => {
  assert.equal((await linkOwnerDevice(app('pedigree'), 'x')).code, 'no_owner_phones');
  for (let i = 0; i < 20; i++) assert.equal((await linkOwnerDevice(app('dogear'), `d${i}`)).ok, true);
  assert.equal((await linkOwnerDevice(app('dogear'), 'one more')).status, 409);
  assert.equal((await admin().invite({ email: 'a@example.com', app: 'schnauzer', role: 'admin' })).code, 'bad_role');
});
