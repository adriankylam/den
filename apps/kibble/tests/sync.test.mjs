// Sync across devices: the Worker API (src/worker.mjs) against a real SQLite
// stand-in for D1, and the browser side's pure parts (public/common/
// sync.*.js: codes, key derivation, encryption, merging) with Node's Web
// Crypto.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import worker, { ROUTES } from '../src/worker.js';
import { LIMITS, SCHEMA, TOTALS, resetSchemaCache } from '../src/routes/progress.js';
import { fakeD1 } from './fake-d1.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, '../public/common');
const file = fs.readdirSync(dir).filter((f) => /^sync\.[\d.]+\.js$/.test(f)).sort().pop();
const ctx = { crypto, TextEncoder, TextDecoder, btoa, atob, Response, Blob, CompressionStream, DecompressionStream, Uint8Array, Promise, JSON };
ctx.window = ctx;
vm.runInNewContext(fs.readFileSync(path.join(dir, file), 'utf8'), ctx);
const core = ctx.KibbleSync._core;

const ORIGIN = 'https://kibble.adrianlam.com';
let clock = 1_800_000_000;
const MIGRATIONS = fs.readdirSync(path.join(here, '../migrations')).sort().map((f) => fs.readFileSync(path.join(here, '../migrations', f), 'utf8'));
function setup(extra = {}) {
  resetSchemaCache();
  const DB = fakeD1();
  MIGRATIONS.forEach((sql) => DB.sqlite.exec(sql));
  return { DB, NOW: () => clock, ...extra };
}
const at = (s) => new Date(s * 1000).toISOString();
function call(env, method, p, { body, origin = ORIGIN, type = 'application/json' } = {}) {
  const h = {};
  if (origin) h.Origin = origin;
  if (body !== undefined) h['Content-Type'] = type;
  return worker.fetch(new Request(ORIGIN + p, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) }), env);
}
const plain = (o) => JSON.parse(JSON.stringify(o));

test('codes: 16 Crockford base32 characters, forgiving input', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const c = core.newCode();
    assert.match(c, /^[0-9A-HJKMNP-TV-Z]{16}$/);
    seen.add(c);
  }
  assert.equal(seen.size, 200);
  assert.equal(core.showCode('K7QD9XHM2B4TZRWC'), 'K7QD-9XHM-2B4T-ZRWC');
  assert.equal(core.cleanCode('k7qd-9xhm 2b4t-zrwc'), 'K7QD9XHM2B4TZRWC');
  assert.equal(core.cleanCode('O0IL-9XHM-2B4T-ZRWC'), '0011' + '9XHM2B4TZRWC');
  assert.equal(core.cleanCode('https://kibble.adrianlam.com/#sync=K7QD-9XHM-2B4T-ZRWC'), 'K7QD9XHM2B4TZRWC');
  assert.equal(core.cleanCode('K7QD-9XHM-2B4T'), null);
  assert.equal(core.cleanCode('UUUU-9XHM-2B4T-ZRWC'), null);
});

test('the same code gives the same id on every device; different codes differ', async () => {
  const a = await core.derive('K7QD9XHM2B4TZRWC');
  const b = await core.derive('K7QD9XHM2B4TZRWC');
  const c = await core.derive('K7QD9XHM2B4TZRWD');
  assert.match(a.id, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(a.id, b.id);
  assert.notEqual(a.id, c.id);
});

test('saves are compressed and encrypted, and only the right code opens them', async () => {
  const { key } = await core.derive('K7QD9XHM2B4TZRWC');
  const save = { v: 1, data: { 'sudoku:prefs': '{"x":1}', 'nonograms:solved': JSON.stringify(Array.from({ length: 300 }, (_, i) => 'p' + i)) }, times: { 'sudoku:prefs': 5 } };
  const box = await core.pack(save, key);
  assert.match(box.iv, /^[A-Za-z0-9_-]{16}$/);
  assert.ok(box.ct.length < JSON.stringify(save).length, 'compressed');
  assert.ok(!box.ct.includes('sudoku'));
  assert.deepEqual(plain(await core.unpack(box, key)), save);
  const other = (await core.derive('K7QD9XHM2B4TZRWD')).key;
  await assert.rejects(core.unpack(box, other));
});

test('merge: newest change wins per key, deletions carry over, theme stays local', () => {
  const now = 2_000_000_000_000;
  const local = { data: { 'a:1': 'L', 'b:1': 'same', 'c:1': 'mine only', 'mini:theme': 'dark' }, times: { 'a:1': 200, 'b:1': 5, 'c:1': 9, 'gone:1': now - 1000 } };
  const remote = { data: { 'a:1': 'R', 'b:1': 'same', 'd:1': 'theirs only', 'gone:1': 'old', 'mini:theme': 'light' }, times: { 'a:1': 100, 'b:1': 7, 'd:1': 3, 'gone:1': 50 } };
  const m = core.merge(local, remote, null, now);
  assert.deepEqual(plain(m.data), { 'a:1': 'L', 'b:1': 'same', 'c:1': 'mine only', 'd:1': 'theirs only' });
  assert.equal(m.times['b:1'], 7);
  assert.equal(m.times['gone:1'], now - 1000, 'deletion remembered');
  assert.deepEqual(plain(m.changed), ['d:1']);
  assert.equal(m.push, true);

  const back = core.merge({ data: remote.data, times: remote.times }, { data: m.data, times: m.times }, null, now);
  assert.deepEqual(plain(back.changed).sort(), ['a:1', 'c:1', 'gone:1']);
  assert.equal(back.push, false, 'nothing on that side is newer');
});

test('merge: a remote newer change replaces local, and old deletions are forgotten', () => {
  const now = 2_000_000_000_000;
  const m = core.merge({ data: { 'x:1': 'old' }, times: { 'x:1': 10, 'y:1': 1 } }, { data: { 'x:1': 'new' }, times: { 'x:1': 20 } }, null, now);
  assert.deepEqual(plain(m.data), { 'x:1': 'new' });
  assert.deepEqual(plain(m.changed), ['x:1']);
  assert.equal(m.push, false);
  assert.ok(!('y:1' in m.times), 'a deletion older than the tombstone window is dropped');
});

test('merge: joining with a preference settles clashes either way', () => {
  const local = { data: { 'a:1': 'L', 'b:1': 'mine' }, times: { 'a:1': 900 } };
  const remote = { data: { 'a:1': 'R', 'c:1': 'theirs' }, times: { 'a:1': 100, 'c:1': 1 } };
  assert.deepEqual(plain(core.clashes(local, remote)), ['a:1']);
  const r = core.merge(local, remote, 'remote', 1e12);
  assert.deepEqual(plain(r.data), { 'a:1': 'R', 'b:1': 'mine', 'c:1': 'theirs' }, 'remote wins the clash; keys only one side has stay');
  assert.deepEqual(plain(r.changed), ['a:1', 'c:1']);
});

test('merge: "keep this device" dates the kept saves after the remote ones', () => {
  const local = { data: { 'a:1': 'L' }, times: {} };
  const remote = { data: { 'a:1': 'R', 'c:1': 'theirs' }, times: { 'a:1': 500, 'c:1': 1 } };
  const m = core.merge(local, remote, 'local', 1e12);
  assert.deepEqual(plain(m.data), { 'a:1': 'L', 'c:1': 'theirs' });
  assert.ok(m.times['a:1'] > 500);
  assert.equal(m.push, true);
});

test('worker: create, read, update with revisions, conflict, delete', async () => {
  const env = setup();
  const { id, key } = await core.derive(core.newCode());
  const box = await core.pack({ v: 1, data: { 'sudoku:prefs': '1' }, times: {} }, key);

  const made = await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 0, ...box } });
  assert.equal(made.status, 201);
  assert.deepEqual(await made.json(), { rev: 1, updated: at(clock) });
  assert.equal((await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 0, ...box } })).status, 409, 'id taken');

  const got = await call(env, 'GET', `/api/v1/progress/${id}`, { origin: null });
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('Cache-Control'), 'no-store');
  const j = await got.json();
  assert.equal(j.rev, 1);
  assert.deepEqual(plain(await core.unpack(j, key)).data, { 'sudoku:prefs': '1' });
  assert.deepEqual(await (await call(env, 'GET', `/api/v1/progress/${id}?rev=1`)).json(), { rev: 1, same: true });

  clock += 10;
  const up = await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 1, ...box } });
  assert.deepEqual(await up.json(), { rev: 2, updated: at(clock) });
  const stale = await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 1, ...box } });
  assert.equal(stale.status, 409);
  assert.deepEqual(await stale.json(), { rev: 2, error: 'Another device saved first.', code: 'conflict' });

  // The table keys on a hash of the id, never the id itself.
  const rows = env.DB.sqlite.prepare('SELECT * FROM saves').all();
  assert.equal(rows.length, 1);
  assert.ok(!JSON.stringify(rows).includes(id));

  assert.equal((await call(env, 'DELETE', `/api/v1/progress/${id}`, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call(env, 'DELETE', `/api/v1/progress/${id}`)).status, 200);
  assert.equal((await call(env, 'GET', `/api/v1/progress/${id}`)).status, 404);
  assert.equal((await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 2, ...box } })).status, 404);
});

test('worker: refuses cross-site writes, bad bodies, bad ids and oversize saves', async () => {
  const env = setup();
  const { id, key } = await core.derive(core.newCode());
  const box = await core.pack({ v: 1, data: {}, times: {} }, key);
  assert.equal((await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 0, ...box }, origin: 'https://evil.example' })).status, 403);
  assert.equal((await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 0, ...box }, origin: null })).status, 403);
  assert.equal((await call(env, 'PUT', `/api/v1/progress/${id}`, { body: JSON.stringify({ rev: 0, ...box }), type: 'text/plain' })).status, 415);
  assert.equal((await call(env, 'PUT', `/api/v1/progress/${id}`, { body: '{nope' })).status, 400);
  assert.equal((await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: -1, ...box } })).status, 400);
  assert.equal((await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 0, iv: 'short', ct: box.ct } })).status, 400);
  assert.equal((await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 0, iv: box.iv, ct: 'A'.repeat(LIMITS.maxCiphertext + 1) } })).status, 413);
  assert.equal((await call(env, 'GET', '/api/v1/progress/short')).status, 404);
  assert.equal((await call(env, 'GET', '/api/other')).status, 404);
  assert.equal((await call(env, 'GET', '/api/sync/' + id)).status, 404, 'only the v1 path');
  assert.equal((await call(env, 'POST', `/api/v1/progress/${id}`, { body: {} })).status, 405);
});

test('worker: rate limits, a full table, no database, and clearing idle saves', async () => {
  const no = { limit: async () => ({ success: false }) };
  const { id, key } = await core.derive(core.newCode());
  const box = await core.pack({ v: 1, data: {}, times: {} }, key);
  assert.equal((await call(setup({ READ_LIMIT: no }), 'GET', `/api/v1/progress/${id}`)).status, 429);
  assert.equal((await call(setup({ WRITE_LIMIT: no }), 'PUT', `/api/v1/progress/${id}`, { body: { rev: 0, ...box } })).status, 429);
  assert.equal((await call(setup({ CREATE_LIMIT: no }), 'PUT', `/api/v1/progress/${id}`, { body: { rev: 0, ...box } })).status, 429);

  const env = setup();
  await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 0, ...box } });
  const ins = env.DB.sqlite.prepare("INSERT INTO saves VALUES (?, 1, 'x', 'y', 1, 0, ?)");
  for (let i = 1; i < LIMITS.maxSaves; i++) ins.run('h' + i, clock);
  const other = await core.derive(core.newCode());
  const full = await call(env, 'PUT', `/api/v1/progress/${other.id}`, { body: { rev: 0, ...box } });
  assert.equal(full.status, 507);
  assert.equal((await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 1, ...box } })).status, 200, 'existing saves still update');

  // Idle saves are cleared when the next new code is made, which then fits.
  env.DB.sqlite.prepare('UPDATE saves SET updated_at = ? WHERE id_hash IN (\'h1\', \'h2\', \'h3\')').run(clock - 200 * 86400);
  assert.equal((await call(env, 'PUT', `/api/v1/progress/${other.id}`, { body: { rev: 0, ...box } })).status, 201);
  const count = env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM saves').get().n;
  assert.equal(count, LIMITS.maxSaves - 2);
  assert.equal(env.DB.sqlite.prepare("SELECT n FROM totals WHERE k = 'saves'").get().n, count);
  await call(env, 'DELETE', `/api/v1/progress/${other.id}`);
  assert.equal(env.DB.sqlite.prepare("SELECT n FROM totals WHERE k = 'saves'").get().n, count - 1);

  const none = await call({}, 'GET', `/api/v1/progress/${id}`);
  assert.equal(none.status, 503);
  const nj = await none.json();
  assert.equal(nj.code, 'not-configured');
  assert.equal(typeof nj.error, 'string');
});

test('worker: every endpoint is in the route table and every response sets Cache-Control', async () => {
  assert.deepEqual(Object.keys(ROUTES).sort(), ['DELETE /api/v1/progress/:id', 'GET /api/v1/progress/:id', 'PUT /api/v1/progress/:id']);
  const env = setup();
  for (const [m, p] of [['GET', '/api/v1/progress/x'], ['GET', '/api/nope'], ['POST', '/api/v1/progress/' + 'a'.repeat(43)]]) {
    const r = await call(env, m, p, m === 'POST' ? { body: {} } : {});
    assert.equal(r.headers.get('Cache-Control'), 'no-store', p);
    const j = await r.json();
    assert.equal(typeof j.code, 'string');
    assert.equal(typeof j.error, 'string');
  }
});

test('worker: makes its own table on first use, the same as the migration', async () => {
  resetSchemaCache();
  const env = { DB: fakeD1(), NOW: () => clock };
  const { id, key } = await core.derive(core.newCode());
  const box = await core.pack({ v: 1, data: {}, times: {} }, key);
  assert.equal((await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 0, ...box } })).status, 201);
  const norm = (t) => t.replace(/--.*$/gm, '').replace(/\s+/g, ' ').replace(/;/g, '').trim();
  assert.equal(norm([...SCHEMA, ...TOTALS].join(' ')), norm(MIGRATIONS.join(' ')));
  assert.equal(env.DB.sqlite.prepare("SELECT n FROM totals WHERE k = 'saves'").get().n, 1);
});

test('worker: has no cron trigger (the account has no free slot)', async () => {
  const cfg = fs.readFileSync(path.join(here, '../wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.match(cfg, /"crons":\s*\[\s*\]/);
  assert.equal(typeof worker.scheduled, 'undefined');
});

test("worker: Kennel's cost guard pauses saves (reads still work), and fails open", async () => {
  const { resetGuardCache } = await import('../../../packages/kit/guard.js');
  const { id, key } = await core.derive(core.newCode());
  const box = await core.pack({ v: 1, data: { 'sudoku:prefs': '1' }, times: {} }, key);
  resetGuardCache();
  const env = setup({ GUARD: { flags: async () => ({}) } });
  assert.equal((await call(env, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 0, ...box } })).status, 201);
  resetGuardCache();
  const until = new Date(Date.now() + 2 * 3600e3).toISOString();
  const paused = { ...env, GUARD: { flags: async () => ({ 'kibble:sync': { until, reason: 'D1 rows read at 85%', by: 'auto' } }) } };
  const res = await call(paused, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 1, ...box } });
  assert.equal(res.status, 429);
  assert.equal((await res.json()).code, 'slow-down');
  assert.ok(Number(res.headers.get('Retry-After')) <= 3600);
  assert.equal((await call(paused, 'GET', `/api/v1/progress/${id}`, { origin: null })).status, 200);
  resetGuardCache();
  const broken = { ...env, GUARD: { flags: async () => { throw new Error('no entrypoint'); } } };
  assert.equal((await call(broken, 'PUT', `/api/v1/progress/${id}`, { body: { rev: 1, ...box } })).status, 200);
  resetGuardCache();
});
