import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { Store, minutes } from '../src/store.js';
import { MINUTE } from '../src/rules.js';
import { shapeReport } from '../src/shape.js';
import worker from '../src/worker.js';

// Node's SQLite behind the parts of Durable Object storage that Store uses.
function fakeStorage() {
  const db = new DatabaseSync(':memory:');
  return {
    alarmAt: null,
    async setAlarm(t) { this.alarmAt = t; },
    transactionSync(fn) { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    sql: { exec(q, ...args) { const s = db.prepare(q); const rows = /^\s*SELECT/i.test(q) ? s.all(...args).map((r) => ({ ...r })) : (s.run(...args), []); return { toArray: () => rows }; } },
  };
}

function setup() {
  const sent = [];
  const t = { now: Date.UTC(2026, 11, 22), fail: false };
  const storage = fakeStorage();
  const store = new Store(storage, async (a) => { if (t.fail) throw new Error('down'); sent.push(a); }, () => t.now);
  return { store, storage, sent, t };
}

const report = ({ disk = 50, health = 'healthy', online = true, portainer = true, stats = true } = {}) => shapeReport({
  v: 1, sources: { portainer, kuma: true, sabnzbd: true },
  hosts: [{ name: 'Node1', online, stats: stats ? { cpu: 10, mem: 20, disks: [{ name: 'System', percent: disk }] } : null,
    stacks: online && portainer ? [{ name: 'kavita', containers: [{ name: 'kavita', state: 'running', health }] }] : [] }],
  checks: [{ name: 'Radarr', state: 'down', uptime: 99 }], downloads: null,
});

async function run(s, minutesLong, r) {
  for (let i = 0; i < minutesLong; i++) { s.t.now += MINUTE; await s.store.report(r); }
}

test('home going quiet raises one high alert, and one when it is back', async () => {
  const s = setup();
  await run(s, 1, report());
  assert.equal(s.storage.alarmAt, s.t.now + 5 * MINUTE);
  s.t.now += 4 * MINUTE; await s.store.alarm();
  assert.equal(s.sent.length, 0);
  s.t.now += MINUTE; await s.store.alarm(); await s.store.alarm();
  assert.deepEqual(s.sent.map((a) => [a.title, a.priority]), [['Home is offline', 1]]);
  assert.equal(s.store.status().offline, true);
  s.t.now += 25 * MINUTE; await s.store.report(report());
  assert.equal(s.sent[1].title, 'Home is back online');
  assert.match(s.sent[1].message, /30 minutes/);
  assert.equal(s.store.status().offline, false);
  assert.equal(s.store.status().problems.length, 0);
});

test('an offline alert Howl could not take is tried again', async () => {
  const s = setup();
  await run(s, 1, report());
  s.t.fail = true; s.t.now += 5 * MINUTE; await s.store.alarm();
  assert.equal(s.storage.alarmAt, s.t.now + MINUTE);
  s.t.fail = false; s.t.now += MINUTE; await s.store.alarm();
  assert.equal(s.sent.length, 1);
});

test('an unhealthy container is reported after ten minutes, once', async () => {
  const s = setup();
  await run(s, 10, report({ health: 'unhealthy' }));
  assert.equal(s.sent.length, 0);
  assert.equal(s.store.status().problems.length, 1); // the page shows it at once
  await run(s, 20, report({ health: 'unhealthy' }));
  assert.deepEqual(s.sent.map((a) => a.title), ['kavita is unhealthy']);
  await run(s, 1, report());
  assert.equal(s.sent[1].title, 'Fixed: kavita is unhealthy');
});

test('a short restart stays quiet', async () => {
  const s = setup();
  await run(s, 6, report({ online: false, stats: false }));
  await run(s, 5, report());
  assert.equal(s.sent.length, 0);
});

test('an open problem is held while its source is silent', async () => {
  const s = setup();
  await run(s, 12, report({ health: 'unhealthy' }));
  await run(s, 5, report({ portainer: false }));
  assert.equal(s.sent.length, 1);
  assert.equal(s.store.status().problems.length, 1);
});

test('a filling disk alerts at 90 and again at 95, without flapping', async () => {
  const s = setup();
  for (const d of [89, 90, 91, 89, 90, 95, 96, 94, 95]) await run(s, 1, report({ disk: d }));
  assert.deepEqual(s.sent.map((a) => [a.title, a.priority]), [['Node1: System is 90% full', 0], ['Node1: System is 95% full', 1]]);
  await run(s, 1, report({ disk: 60 }));
  assert.match(s.sent.at(-1).title, /^Fixed: Node1: System/);
});

test('apps that are down are left to Uptime Kuma', async () => {
  const s = setup();
  await run(s, 30, report());
  assert.equal(s.sent.length, 0);
});

test('history keeps a point every five minutes and thins long periods', async () => {
  const s = setup();
  await run(s, 60, report());
  const h = s.store.history('Node1', 24);
  assert.equal(h.points.length, 12);
  assert.deepEqual([h.points[0].cpu, h.points[0].mem, h.points[0].disk], [10, 20, 50]);
  assert.equal(s.store.history('Nobody', 24).points.length, 0);
});

test('reports are reshaped: odd fields dropped, odd values null', () => {
  const r = shapeReport({ v: 1, extra: 1, sources: { portainer: 'yes' }, hosts: [{ name: 'x'.repeat(500), ip: '1.2.3.4', stats: { cpu: 'a', mem: 900 }, stacks: 'no' }], checks: [null, { name: 'a', state: 'weird' }] });
  assert.equal(r.hosts[0].name.length, 80);
  assert.deepEqual([r.extra, r.hosts[0].ip, r.hosts[0].stats.cpu, r.hosts[0].stats.mem], [undefined, undefined, null, null]);
  assert.deepEqual(r.checks, [{ name: 'a', state: 'unknown', uptime: null }]);
  for (const bad of [null, {}, { v: 2, hosts: [{}] }, { v: 1, hosts: [] }]) assert.equal(shapeReport(bad), null);
});

const KEY = 'a'.repeat(64);
const envFor = (over = {}) => ({
  REPORTER_KEY_HASH: createHash('sha256').update(KEY).digest('hex'),
  FLOCK: { idFromName: () => 1, get: () => ({ report: async (r) => ({ ok: true, hosts: r.hosts.length }), status: async () => ({ secret: 1 }) }) },
  ...over,
});
const post = (key, body, env = envFor()) => worker.fetch(new Request('https://s.example/api/home/report', { method: 'POST', headers: key ? { authorization: `Bearer ${key}` } : {}, body }), env, {});

test('only the right key can report', async () => {
  const body = JSON.stringify({ v: 1, hosts: [{ name: 'a' }] });
  assert.equal((await post(KEY, body)).status, 200);
  assert.equal((await post('b'.repeat(64), body)).status, 401);
  assert.equal((await post(null, body)).status, 401);
  assert.equal((await post(KEY, body, envFor({ REPORTER_KEY_HASH: '' }))).status, 401);
  assert.equal((await post(KEY, '{')).status, 400);
  assert.equal((await post(KEY, 'x'.repeat(300_000))).status, 413);
  assert.equal((await post(KEY, body, envFor({ HOME_LIMIT: { limit: async () => ({ success: false }) } }))).status, 429);
  // A wrong key never touches the reporter's allowance.
  let counted = 0;
  const wrong = await post('x'.repeat(43), body, envFor({ HOME_LIMIT: { limit: async () => { counted++; return { success: true }; } } }));
  assert.equal(wrong.status, 401);
  assert.equal(counted, 0);
});

test('the reporter key cannot read, and nobody reads without Access', async () => {
  for (const p of ['status', 'history?host=Node1']) {
    const r = await worker.fetch(new Request(`https://s.example/api/v1/${p}`, { headers: { authorization: `Bearer ${KEY}` } }), envFor(), {});
    assert.equal(r.status, 401);
    assert.ok(!(await r.text()).includes('secret'));
  }
});

test('durations read naturally', () => {
  assert.deepEqual([30_000, 5 * MINUTE, 180 * MINUTE, 4320 * MINUTE].map(minutes), ['1 minute', '5 minutes', '3 hours', '3 days']);
});

test('a certificate that did not renew alerts at 14 days and at 5, once each', async () => {
  const s = setup();
  const DAY = 24 * 60 * MINUTE;
  const expires = s.t.now + 20 * DAY;
  const cert = (over) => ({ ...report(), certs: [{ name: 'Home names', expires, trusted: true, ...over }] });
  await run(s, 3, cert());
  assert.equal(s.sent.length, 0);
  s.t.now = expires - 13.5 * DAY; await run(s, 2, cert());
  s.t.now += DAY; await run(s, 2, cert()); // the title changes daily, the alert doesn't repeat
  await run(s, 1, cert({ expires: null, trusted: null })); // unreadable: held, not "fixed"
  assert.equal(s.store.status().problems[0].title, 'Home names expires in 12 days');
  s.t.now = expires - 4.5 * DAY; await run(s, 2, cert());
  assert.deepEqual(s.sent.map((a) => [a.title, a.priority]), [['Home names expires in 13 days', 0], ['Home names expires in 4 days', 1]]);
  s.t.now = expires + DAY; await run(s, 1, cert({ trusted: false }));
  assert.equal(s.store.status().problems[0].title, 'Home names has expired');
  await run(s, 1, cert({ expires: s.t.now + 90 * DAY }));
  assert.match(s.sent.at(-1).title, /^Fixed: /);
  assert.equal(s.store.status().problems.length, 0);
});

test('an untrusted certificate alerts after 10 minutes', async () => {
  const s = setup();
  const cert = (trusted) => ({ ...report(), certs: [{ name: 'Home names', expires: s.t.now + 300 * 24 * 60 * MINUTE, trusted }] });
  await run(s, 9, cert(false));
  assert.equal(s.sent.length, 0);
  await run(s, 3, cert(false));
  assert.deepEqual(s.sent.map((a) => a.title), ["Home names isn't trusted"]);
  await run(s, 1, cert(true));
  assert.equal(s.sent.length, 2);
});
