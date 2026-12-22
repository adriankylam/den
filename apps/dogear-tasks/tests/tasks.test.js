import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshEnv } from '../../dogear/tests/helpers.js';
import { DogearTasks } from '../src/entry.js';
import { Reminders } from '../src/reminders.js';
import worker from '../src/worker.js';

test('DogearTasks service entrypoint', async () => {
  const env = freshEnv();
  const svc = new DogearTasks({ waitUntil() {} }, env);
  let r = await svc.addTask({ text: 'Read this article today #Reading' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.task.project.name, 'Reading');
  assert.match(r.task.url, /^https:\/\/dogear\.adrianlam\.com\/#\/tasks\/p\//);
  r = await svc.listTasks({ view: 'today' });
  assert.equal(r.ok, true);
  assert.equal(r.tasks.length, 1);
  r = await svc.addTask({});
  assert.equal(r.ok, false);
  assert.equal(r.code, 'bad_request');
  r = await svc.completeTask('nope');
  assert.equal(r.ok, false);
  r = await svc.listProjects();
  assert.equal(r.projects[0].name, 'Reading');
});

test('asking for tasks starts the clock once', async () => {
  const kicks = [];
  const env = freshEnv({ REMINDERS: { idFromName: (n) => n, get: (id) => ({ fetch: async (url, init) => { kicks.push([id, init.method]); return new Response('ok'); } }) } });
  const svc = new DogearTasks({ waitUntil() {} }, env);
  await svc.listTasks();
  await svc.listTasks();
  assert.deepEqual(kicks, [['main', 'POST']]);
});

test('no web address, and no link back to an app that uses it', async () => {
  assert.equal((await worker.fetch(new Request('https://x.test/'))).status, 404);
  const w = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const config = JSON.parse(w);
  assert.equal(config.workers_dev, false);
  assert.equal(config.routes, undefined);
  for (const s of config.services) assert.ok(['howl', 'collar'].includes(s.service), s.service);
  assert.ok(config.durable_objects.bindings.every((b) => !b.script_name));
});

// A clock with a fake Durable Object state, and Howl standing in.
async function clock() {
  const sent = [];
  const env = freshEnv({ PUSH: { pushKeys: async () => ({ jwk: {}, pub: 'P' }), push: async (x) => { sent.push(x.message.task); return { ok: true, results: x.subs.map((s) => ({ id: s.id, result: 'ok' })) }; } } });
  await new DogearTasks({ waitUntil() {} }, env).listTasks(); // makes the tables
  await env.DB.prepare("INSERT INTO push_subs (endpoint, p256dh, auth, name, created_at) VALUES ('https://fcm.googleapis.com/fcm/send/a', 'p', 'a', 'x', 1)").run();
  const add = async (title, at) => {
    const r = await new DogearTasks({ waitUntil() {} }, env).addTask({ title });
    await env.DB.prepare('UPDATE tasks SET remind_at = ? WHERE id = ?').bind(at, r.task.id).run();
    return r.task.id;
  };
  const store = new Map();
  const s = { alarm: null };
  const state = { storage: { get: async (k) => store.get(k), put: async (k, v) => { store.set(k, v); }, setAlarm: async (t) => { s.alarm = t; }, deleteAlarm: async () => { s.alarm = null; } } };
  const at = async (t, fn) => { const real = Date.now; Date.now = () => t; try { return await fn(); } finally { Date.now = real; } };
  const kick = (body) => new Request('https://reminders/kick', { method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) });
  return { rem: new Reminders(state, env), sent, add, store, s, at, kick };
}

test('taking over from the old clock: nothing missed, nothing twice', async () => {
  const c = await clock();
  const T = Date.now() + 3600e3;
  await c.add('Already sent by the old clock', T - 600e3);
  const late = await c.add('Rang while it moved', T - 120e3); // over a minute ago: only sentUntil finds it
  const next = await c.add('Later', T + 600e3);
  await c.at(T, () => c.rem.fetch(c.kick({ sentUntil: T - 300e3 })));
  assert.equal(c.s.alarm, T + 1000);
  await c.at(T + 1000, () => c.rem.alarm());
  assert.deepEqual(c.sent, [late]);
  assert.equal(c.s.alarm, T + 600e3);
  // A second hand-over (or a late one) changes nothing.
  await c.at(T + 2000, () => c.rem.fetch(c.kick({ sentUntil: T - 900e3 })));
  assert.equal(c.s.alarm, T + 600e3);
  await c.at(T + 600e3, () => c.rem.alarm());
  assert.deepEqual(c.sent, [late, next]);
  assert.equal(c.s.alarm, null);
});

test('a plain kick starts an empty clock from now', async () => {
  const c = await clock();
  const T = Date.now() + 3600e3;
  const id = await c.add('Soon', T + 60e3);
  await c.at(T, () => c.rem.fetch(c.kick()));
  assert.equal(c.s.alarm, T + 60e3);
  assert.equal(c.store.has('sentUntil'), false);
  await c.at(T + 60e3, () => c.rem.alarm());
  assert.deepEqual(c.sent, [id]);
});
