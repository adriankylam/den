import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Reminders } from '../src/oldclock.js';

test('the old reminder clock hands over to dogear-tasks once, and tries again if it is away', async () => {
  const store = new Map([['sentUntil', 1234]]);
  let alarm = 5000; let up = false; const got = [];
  const state = { storage: { get: async (k) => store.get(k), deleteAlarm: async () => { alarm = null; }, deleteAll: async () => store.clear() } };
  const env = { REMINDERS: { idFromName: (n) => n, get: () => ({ fetch: async (url, init) => { got.push(JSON.parse(init.body)); return new Response('', { status: up ? 200 : 503 }); } }) } };
  const old = new Reminders(state, env);
  await assert.rejects(old.alarm());
  assert.equal(store.get('sentUntil'), 1234);
  up = true;
  await old.alarm();
  assert.deepEqual(got, [{ sentUntil: 1234 }, { sentUntil: 1234 }]);
  assert.equal(alarm, null);
  assert.equal(store.size, 0);
});

test('Dogear wakes the clock in dogear-tasks, not its own', () => {
  const c = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  assert.equal(c.durable_objects.bindings.find((b) => b.name === 'REMINDERS').script_name, 'dogear-tasks');
});
