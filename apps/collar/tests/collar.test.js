import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { FakeD1 } from '../../../packages/testing/d1.js';
import { CollarApp, CollarAdmin } from '../src/worker.js';
import { resetSchemaCache } from '../src/db.js';
import { resetOwnerCache } from '../src/store.js';
import { collarUser, collarRole, clearCollarCache } from '../../../packages/kit/collar.js';

const OWNER = 'owner@example.com';
let env;
const app = (id) => new CollarApp({ props: { app: id } }, env);
const admin = () => new CollarAdmin({}, env);

beforeEach(() => {
  resetSchemaCache();
  resetOwnerCache();
  clearCollarCache();
  env = { DB: new FakeD1(), OWNER_EMAIL: OWNER };
});

test('owner is admin everywhere without setup', async () => {
  const r = await app('pedigree').whoami('Owner@Example.com');
  assert.equal(r.ok, true);
  assert.equal(r.user.owner, true);
  assert.equal(r.user.admin, true);
  const m = await app('dogear').membership(r.user.userId, 'space1');
  assert.equal(m.membership.role, 'admin');
});

test('strangers and people invited elsewhere get no entry', async () => {
  assert.equal((await app('pedigree').whoami('nobody@example.com')).user, null);
  await app('dogear').invite({ email: 'cousin@example.com', scope: 'family', role: 'editor' });
  assert.equal((await app('pedigree').whoami('cousin@example.com')).user, null);
  assert.ok((await app('dogear').whoami('cousin@example.com')).user);
});

test('invite before first sign-in, then active on first whoami', async () => {
  const inv = await app('pedigree').invite({ email: 'Aunt@Example.com', name: 'Aunt May', scope: 'tree1', role: 'member', by: 'u_owner' });
  assert.equal(inv.ok, true);
  assert.equal(inv.user.status, 'invited');
  assert.equal(inv.access.code, 'not_set_up'); // no Cloudflare token in tests
  const who = await app('pedigree').whoami('aunt@example.com');
  assert.equal(who.user.status, 'active');
  assert.deepEqual(who.user.scopes, { tree1: 'member' });
  assert.equal((await app('pedigree').membership(who.user.userId, 'tree1')).membership.role, 'member');
  assert.equal((await app('pedigree').membership(who.user.userId, 'tree2')).membership, null);
});

test('bad input is refused with codes', async () => {
  assert.equal((await app('pedigree').invite({ email: 'x', role: 'member' })).code, 'bad_email');
  assert.equal((await app('pedigree').invite({ email: 'a@b.co', role: 'owner' })).code, 'bad_role');
  assert.equal((await app('pedigree').invite({ email: 'a@b.co', scope: 't1', role: 'admin' })).code, 'bad_role');
  assert.equal((await app('pedigree').invite({ email: 'a@b.co', scope: 'bad scope!', role: 'member' })).code, 'bad_scope');
  assert.equal((await new CollarApp({}, env).whoami('a@b.co')).code, 'no_app');
  assert.equal((await new CollarApp({ props: { app: 'nope' } }, env).whoami('a@b.co')).code, 'no_app');
  assert.equal((await app('pedigree').setRole({ userId: 'u_missing', scope: 't1', role: 'member' })).code, 'not_found');
});

test('an app cannot touch another app\'s roles', async () => {
  const inv = await app('dogear').invite({ email: 'kid@example.com', scope: 'family', role: 'editor' });
  const uid = inv.user.userId;
  await app('pedigree').removeFromApp({ userId: uid });
  assert.equal((await app('dogear').membership(uid, 'family')).membership.role, 'editor');
  // Pedigree listing shows nobody from Dogear
  assert.deepEqual((await app('pedigree').listMembers('family')).members, []);
});

test('highest role wins across scope, * and groups', async () => {
  const uid = (await app('pedigree').invite({ email: 'bro@example.com', scope: 'tree1', role: 'viewer' })).user.userId;
  const g = (await admin().createGroup({ name: 'Family' })).group;
  await admin().setGroupMembers({ groupId: g.id, userIds: [uid] });
  await admin().setGrant({ app: 'pedigree', scope: '*', kind: 'group', principal: g.id, role: 'editor' });
  const m = (await app('pedigree').membership(uid, 'tree1')).membership;
  assert.equal(m.role, 'editor');
  assert.equal(m.via, 'group');
  const user = await collarUser({ COLLAR: app('pedigree') }, 'bro@example.com');
  const ORDER = ['viewer', 'member', 'editor', 'reviewer', 'manager'];
  assert.equal(collarRole(user, 'tree1', ORDER), 'editor');
  assert.equal(collarRole(user, 'tree9', ORDER), 'editor');
});

test('a phone nobody used for 90 days is signed out', async () => {
  const uid = (await app('dogear').invite({ email: 'idle@example.com', scope: 'family', role: 'editor' })).user.userId;
  const { token, id } = (await app('dogear').issueDeviceToken({ userId: uid, label: 'Old iPhone' })).device;
  const db = env.DB;
  const ago = (days) => new Date(Date.now() - days * 86400e3).toISOString();
  await db.prepare('UPDATE devices SET created_at = ?, used_at = ? WHERE id = ?').bind(ago(400), ago(80), id).run();
  assert.equal((await app('dogear').verifyDeviceToken(token)).user.userId, uid); // counts as use
  await db.prepare('UPDATE devices SET used_at = ? WHERE id = ?').bind(ago(91), id).run();
  assert.equal((await app('dogear').verifyDeviceToken(token)).user, null);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM devices WHERE id = ?').bind(id).first()).n, 0);
});

test('pause and remove shut the door and kill devices', async () => {
  const uid = (await app('dogear').invite({ email: 'sis@example.com', scope: 'family', role: 'editor' })).user.userId;
  const dev = (await app('dogear').issueDeviceToken({ userId: uid, label: 'iPhone' })).device;
  assert.match(dev.token, /^cl1_[A-Za-z0-9_-]{43}$/);
  assert.equal((await app('dogear').verifyDeviceToken(dev.token)).user.userId, uid);
  assert.equal((await app('pedigree').verifyDeviceToken(dev.token)).user, null); // other app
  const wrong = dev.token.slice(0, -1) + (dev.token.endsWith('A') ? 'B' : 'A'); // always differs
  assert.equal((await app('dogear').verifyDeviceToken(wrong)).user, null);

  await admin().setStatus({ userId: uid, status: 'paused' });
  assert.equal((await app('dogear').verifyDeviceToken(dev.token)).user, null);
  assert.equal((await app('dogear').whoami('sis@example.com')).user.status, 'paused');
  assert.equal(await collarUser({ COLLAR: app('dogear') }, 'sis@example.com'), null);
  assert.equal((await app('dogear').membership(uid, 'family')).membership, null);

  await admin().setStatus({ userId: uid, status: 'active' });
  const r = await admin().removeUser({ userId: uid });
  assert.equal(r.everywhere, true);
  assert.equal((await app('dogear').whoami('sis@example.com')).user, null);
  assert.equal((await admin().listUsers()).users.some((u) => u.userId === uid), false);
  const log = (await admin().auditLog()).entries.map((e) => e.action);
  assert.ok(log.includes('remove') && log.includes('pause'));
});

test('owner cannot be paused or removed', async () => {
  const uid = (await app('pedigree').whoami(OWNER)).user.userId;
  assert.equal((await admin().setStatus({ userId: uid, status: 'paused' })).code, 'owner');
  assert.equal((await admin().removeUser({ userId: uid })).code, 'owner');
});

test('removed person can be invited again', async () => {
  const uid = (await app('pedigree').invite({ email: 'old@example.com', scope: 't', role: 'member' })).user.userId;
  await admin().removeUser({ userId: uid });
  const again = await app('pedigree').invite({ email: 'old@example.com', scope: 't', role: 'viewer' });
  assert.equal(again.created, true);
  assert.equal(again.user.userId, uid);
  assert.deepEqual((await app('pedigree').whoami('old@example.com')).user.scopes, { t: 'viewer' });
});

test('client caches whoami for a minute and fails closed', async () => {
  let calls = 0;
  const real = app('pedigree');
  await real.invite({ email: 'c@example.com', scope: 't', role: 'member' });
  const COLLAR = { whoami: (e) => { calls++; return real.whoami(e); } };
  await collarUser({ COLLAR }, 'c@example.com', { now: 1000 });
  await collarUser({ COLLAR }, 'c@example.com', { now: 30_000 });
  assert.equal(calls, 1);
  await collarUser({ COLLAR }, 'c@example.com', { now: 70_000 });
  assert.equal(calls, 2);
  clearCollarCache();
  await assert.rejects(collarUser({ COLLAR: { whoami: async () => ({ ok: false, error: 'down' }) } }, 'c@example.com'));
});

test('access sync sends the invited list and signs out removed people', async () => {
  const sent = [];
  const fetchFn = async (url, init) => {
    sent.push({ url, method: init.method, body: init.body && JSON.parse(init.body) });
    if (url.includes('/access/users?')) return Response.json({ success: true, result: [{ email: 'gone@example.com', seat_uid: 'seat1' }] });
    return Response.json({ success: true, result: {} });
  };
  const { syncAccessGroup, signOutEverywhere } = await import('../src/access-sync.js');
  env.CF_API_TOKEN = 't'; env.CF_ACCOUNT_ID = 'acc'; env.ACCESS_GROUP_ID = 'grp';
  await app('pedigree').invite({ email: 'in@example.com', scope: 't', role: 'member' });
  const r = await syncAccessGroup(env, { fetchFn });
  assert.equal(r.ok, true);
  const put = sent.find((s) => s.method === 'PUT');
  assert.equal(put.url, 'https://api.cloudflare.com/client/v4/accounts/acc/access/groups/grp');
  assert.deepEqual(put.body.include.map((i) => i.email.email).sort(), ['in@example.com', OWNER]);
  const out = await signOutEverywhere(env, 'gone@example.com', { fetchFn });
  assert.deepEqual(out, { ok: true, revoke: 'done', seat: 'freed' });
  assert.ok(sent.some((s) => s.url.endsWith('/access/organizations/revoke_user') && s.body.email === 'gone@example.com'));
});

test('whoami reads stay small (indexed lookups only)', async () => {
  await app('pedigree').invite({ email: 'r@example.com', scope: 't', role: 'member' });
  await app('pedigree').whoami('r@example.com'); // first sight writes seen_at
  const plans = [];
  const orig = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    if (/^\s*select/i.test(sql)) plans.push(env.DB.sqlite.prepare('EXPLAIN QUERY PLAN ' + sql).all(...Array(sql.split('?').length - 1).fill('x')).map((r) => r.detail).join('; '));
    return orig(sql);
  };
  await app('pedigree').whoami('r@example.com');
  assert.ok(plans.length >= 2);
  for (const p of plans) assert.doesNotMatch(p, /SCAN (users|grants|group_members)\b(?! USING)/, p);
});
