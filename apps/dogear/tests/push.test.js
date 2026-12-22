import test from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, client } from './helpers.js';
import { Reminders } from '../../dogear-tasks/src/reminders.js';

test('subscriptions and the reminder clock', async () => {
  const calls = [];
  const PUSH = { pushKeys: async () => ({ jwk: { k: calls.push('keys') }, pub: 'PUB' }), push: async (x) => { calls.push(x); return { ok: true, results: x.subs.map((s) => ({ id: s.id, result: gone ? 'gone' : 'ok' })) }; } };
  let gone = false;
  const env = freshEnv({ PUSH });
  const api = client(env);
  const b = { sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'P', auth: 'A' } };
  let r = await api('POST', '/api/v1/push/subscribe', { subscription: { endpoint: 'https://evil.example/push', keys: { p256dh: b.sub.p256dh, auth: b.sub.auth } } });
  assert.equal(r.status, 400);
  r = await api('POST', '/api/v1/push/subscribe', { subscription: { endpoint: b.sub.endpoint, keys: { p256dh: b.sub.p256dh, auth: b.sub.auth } }, name: 'Laptop' });
  assert.equal(r.status, 200);

  // A fake Durable Object state with an alarm.
  const store = new Map();
  let alarm = null;
  const state = { storage: { get: async (k) => store.get(k), put: async (k, v) => { store.set(k, v); }, setAlarm: async (t) => { alarm = t; }, deleteAlarm: async () => { alarm = null; } } };
  const rem = new Reminders(state, env);
  const soon = Date.now() + 60000;
  await api('POST', '/api/v1/tasks/batch', { tasks: [
    { id: 'taskrem001', title: 'Call Mum', pos: 'V', due: '2026-12-12', time: '17:00', remind_at: soon },
    { id: 'taskrem002', title: 'Done already', pos: 'W', due: '2026-12-12', time: '09:00', remind_at: soon - 1000, done_at: Date.now() },
  ] });
  await rem.fetch(new Request('https://reminders/kick'));
  assert.equal(alarm, soon);

  // Ring it after the time: one push for the open task, none for the done one.
  const realNow = Date.now;
  Date.now = () => soon + 1000;
  try { await rem.alarm(); } finally { Date.now = realNow; }
  const sent = calls.filter((c) => c.message);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].message.title, 'Call Mum');
  assert.deepEqual(sent[0].subs, [{ id: b.sub.endpoint, ...b.sub }]);
  assert.equal(alarm, null); // nothing else to remind

  // The key pair is made once, and kept: browsers are tied to it.
  assert.equal((await api('GET', '/api/v1/push/key')).data.key, 'PUB');
  assert.equal(calls.filter((c) => c === 'keys').length, 1);
  assert.deepEqual(sent[0].keys, { jwk: { k: 1 }, pub: 'PUB' });

  // Howl down: nothing breaks, and the browser stays. Gone: it is forgotten.
  const push = PUSH.push;
  PUSH.push = async () => { throw new Error('down'); };
  assert.deepEqual((await api('POST', '/api/v1/push/test')).data, { devices: 1, sent: 0 });
  PUSH.push = push; gone = true;
  assert.deepEqual((await api('POST', '/api/v1/push/test')).data, { devices: 1, sent: 0 });
  assert.deepEqual((await api('POST', '/api/v1/push/test')).data, { devices: 0, sent: 0 });
});
