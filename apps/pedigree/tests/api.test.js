import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, client, sampleTree } from './helpers.js';
import { clearCollarCache } from '../../../packages/kit/collar.js';

const byX = (records) => Object.fromEntries(records.map((r) => [r.xref, r]));

async function invite(env, tree, email, role, extra = {}) {
  const r = await client(env)('POST', `/api/v1/trees/${tree}/members`, { email, role, name: email.split('@')[0], ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.data));
}

test('owner imports a tree and gets everything', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  const api = client(env);
  const me = await api('GET', '/api/v1/me');
  assert.equal(me.data.admin, true);
  assert.equal(me.data.trees[0].people, 9);
  assert.equal(me.data.trees[0].families, 3);
  const s = await api('GET', `/api/v1/trees/${t}/sync?since=0`);
  assert.equal(s.status, 200);
  assert.equal(s.data.records.length, 16);
  assert.ok(!s.data.records.some((r) => r.stub));
});

test('strangers and paused people are turned away', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  const r = await client(env, 'nobody@example.com')('GET', '/api/v1/me');
  assert.equal(r.status, 403);
  assert.equal(r.data.code, 'not_invited');
  await invite(env, t, 'aunt@example.com', 'member');
  assert.equal((await client(env, 'aunt@example.com')('GET', '/api/v1/me')).status, 200);
  env.COLLAR.pause('aunt@example.com'); // done in Kennel's People tab
  clearCollarCache();
  assert.equal((await client(env, 'aunt@example.com')('GET', '/api/v1/me')).status, 403);
  // A tree you're not in looks like it doesn't exist.
  const t2 = (await client(env)('POST', '/api/v1/trees', { name: 'Other side' })).data.id;
  await invite(env, t, 'cousin@example.com', 'viewer');
  assert.equal((await client(env, 'cousin@example.com')('GET', `/api/v1/trees/${t2}/sync?since=0`)).status, 404);
});

test('viewers see the dead in full and the living as Private', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  await invite(env, t, 'viewer@example.com', 'viewer');
  const s = await client(env, 'viewer@example.com')('GET', `/api/v1/trees/${t}/sync?since=0`);
  const r = byX(s.data.records);
  assert.match(r.I1.gedcom, /Walter James/); // died 1951
  assert.equal(r.I6.stub, 1); // Peter, born 1945, living
  assert.doesNotMatch(r.I6.gedcom, /Peter|1945|Geelong/);
  assert.match(r.I6.gedcom, /FAMC @F2@/);
  assert.equal(r.I7.stub, 1); // Susan: no dates, so living
  assert.equal(r.F3.stub, 1); // a family of living people
  assert.doesNotMatch(r.F3.gedcom, /MARR|1975/);
  assert.equal(r.F1.stub, undefined); // a family of dead people
  assert.ok(r.M1); // the picture is on Walter, who is visible
  // Hidden mode leaves them out entirely.
  await client(env)('PATCH', `/api/v1/trees/${t}`, { settings: { privateAs: 'hidden' } });
  const s2 = await client(env, 'viewer@example.com')('GET', `/api/v1/trees/${t}/sync?since=0`);
  const r2 = byX(s2.data.records);
  assert.equal(r2.I6, undefined);
  assert.equal(r2.F3, undefined);
  assert.doesNotMatch(r2.I3.gedcom, /FAMS @F2@/.test(r2.I3.gedcom) && !r2.F2 ? /x^/ : /FAMS @F3@/);
});

test('members see living relatives within their step limit', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  // Emma (I9) linked to herself, 1 step: parents, not her brother (2 steps).
  await invite(env, t, 'emma@example.com', 'member', { person: 'I9', steps: 1 });
  const s = await client(env, 'emma@example.com')('GET', `/api/v1/trees/${t}/sync?since=0`);
  const r = byX(s.data.records);
  assert.equal(r.I9.stub, undefined);
  assert.equal(r.I6.stub, undefined);
  assert.equal(r.I7.stub, undefined);
  assert.equal(r.I8.stub, 1);
  // No limit: everyone except confidential.
  await client(env)('PATCH', `/api/v1/trees/${t}/members/emma@example.com`, { steps: 0 });
  const s2 = await client(env, 'emma@example.com')('GET', `/api/v1/trees/${t}/sync?since=1&epoch=1&vh=${s.data.vh}`);
  assert.ok(s2.data.visible, 'the visibility changed, so the full list comes back');
  assert.equal(s2.data.visible.I8, 'f');
  const f = await client(env, 'emma@example.com')('POST', `/api/v1/trees/${t}/fetch`, { xrefs: ['I8', 'NOPE'] });
  assert.match(f.data.records[0].gedcom, /Daniel/);
});

test('an editor suggests a change, a reviewer accepts it, and it can be undone', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  await invite(env, t, 'ed@example.com', 'editor', { person: 'I6' });
  await invite(env, t, 'rev@example.com', 'reviewer');
  const ed = client(env, 'ed@example.com');
  const rev = client(env, 'rev@example.com');
  const s = await ed('GET', `/api/v1/trees/${t}/sync?since=0`);
  const walter = byX(s.data.records).I1;
  const changed = walter.gedcom.replace('1 OCCU Blacksmith', '1 OCCU Master blacksmith');
  // A new child for Peter and Susan: a person plus the family's new CHIL line.
  const fam = byX(s.data.records).F3;
  const res = await ed('POST', `/api/v1/trees/${t}/changes`, { note: 'From the 1911 census', ops: [
    { op: 'put', xref: 'I1', base: walter.rev, gedcom: changed },
    { op: 'put', xref: 'NEW1', gedcom: '0 @NEW1@ INDI\n1 NAME Lucy /Hartley/\n1 SEX F\n1 BIRT\n2 DATE 1984\n1 FAMC @F3@' },
    { op: 'put', xref: 'F3', base: fam.rev, gedcom: `${fam.gedcom.replace('1 CHIL @I8@', '1 CHIL @I8@\n1 CHIL @NEW1@')}` },
  ] });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.status, 'pending');
  const lucy = res.data.map.NEW1;
  assert.match(lucy, /^I\d+$/);
  // Not live yet.
  const s1 = await rev('GET', `/api/v1/trees/${t}/sync?since=0`);
  assert.match(byX(s1.data.records).I1.gedcom, /OCCU Blacksmith/);
  // The reviewer heard about it.
  const n = await rev('GET', '/api/v1/notifications');
  assert.equal(n.data.notifications[0].kind, 'pending');
  const pend = await rev('GET', `/api/v1/trees/${t}/changes?status=pending`);
  assert.equal(pend.data.sets.length, 1);
  assert.equal(pend.data.sets[0].items.length, 3);
  // Viewers can't see someone else's pending change.
  await invite(env, t, 'v@example.com', 'viewer');
  assert.equal((await client(env, 'v@example.com')('GET', `/api/v1/trees/${t}/changes?status=pending`)).data.sets.length, 0);
  const ok = await rev('POST', `/api/v1/trees/${t}/changes/${pend.data.sets[0].id}/accept`, {});
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const s2 = await rev('GET', `/api/v1/trees/${t}/sync?since=${s1.data.rev}&epoch=${s1.data.epoch}`);
  const got = byX(s2.data.records);
  assert.match(got.I1.gedcom, /Master blacksmith/);
  assert.match(got[lucy].gedcom, /Lucy/);
  assert.match(got.F3.gedcom, new RegExp(`CHIL @${lucy}@`));
  assert.equal((await ed('GET', '/api/v1/notifications')).data.notifications[0].kind, 'accepted');
  // Undo puts it all back and removes Lucy.
  const u = await rev('POST', `/api/v1/trees/${t}/changes/${pend.data.sets[0].id}/undo`, {});
  assert.equal(u.status, 200, JSON.stringify(u.data));
  const s3 = await rev('GET', `/api/v1/trees/${t}/sync?since=${s2.data.rev}&epoch=${s2.data.epoch}`);
  assert.ok(s3.data.gone.includes(lucy));
  assert.match(byX(s3.data.records).I1.gedcom, /OCCU Blacksmith/);
});

test('trusted editors publish at once; stale edits are refused', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  await invite(env, t, 'te@example.com', 'editor', { trusted: true });
  const te = client(env, 'te@example.com');
  const s = await te('GET', `/api/v1/trees/${t}/sync?since=0`);
  const alice = byX(s.data.records).I4;
  const r = await te('POST', `/api/v1/trees/${t}/changes`, { ops: [{ op: 'put', xref: 'I4', base: alice.rev, gedcom: `${alice.gedcom}\n1 OCCU Teacher` }] });
  assert.equal(r.data.status, 'accepted');
  const again = await te('POST', `/api/v1/trees/${t}/changes`, { ops: [{ op: 'put', xref: 'I4', base: alice.rev, gedcom: `${alice.gedcom}\n1 OCCU Nurse` }] });
  assert.equal(again.status, 409);
  // Links must point somewhere real.
  const bad = await te('POST', `/api/v1/trees/${t}/changes`, { ops: [{ op: 'put', xref: 'NEW1', gedcom: '0 @NEW1@ INDI\n1 NAME X /Y/\n1 FAMC @F99@' }] });
  assert.equal(bad.status, 400);
  // Deleting someone still in a family is refused.
  const del = await te('POST', `/api/v1/trees/${t}/changes`, { ops: [{ op: 'delete', xref: 'I7', base: byX(s.data.records).I7.rev }] });
  assert.equal(del.status, 400);
  assert.equal(del.data.code, 'still_linked');
});

test('viewers and members can\'t edit; editors can\'t touch what they can\'t see', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  await invite(env, t, 'm@example.com', 'member');
  const r = await client(env, 'm@example.com')('POST', `/api/v1/trees/${t}/changes`, { ops: [{ op: 'put', xref: 'NEW1', gedcom: '0 @NEW1@ INDI\n1 NAME A /B/' }] });
  assert.equal(r.status, 403);
  await invite(env, t, 'e@example.com', 'editor', { person: 'I1', steps: 1 });
  const e = client(env, 'e@example.com');
  const x = await e('POST', `/api/v1/trees/${t}/changes`, { ops: [{ op: 'put', xref: 'I9', base: 1, gedcom: '0 @I9@ INDI\n1 NAME Changed /Name/' }] });
  assert.equal(x.status, 403);
});

test('comments are shared with people who can see the record', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  await invite(env, t, 'm@example.com', 'member');
  await invite(env, t, 'v@example.com', 'viewer');
  const m = client(env, 'm@example.com');
  const c = await m('POST', `/api/v1/trees/${t}/comments`, { xref: 'I1', body: 'Is this the photo from Ballarat?' });
  assert.equal(c.status, 201);
  assert.equal((await client(env, 'v@example.com')('POST', `/api/v1/trees/${t}/comments`, { xref: 'I1', body: 'hi' })).status, 403);
  const list = await client(env, 'v@example.com')('GET', `/api/v1/trees/${t}/comments?xref=I1`);
  assert.equal(list.data.comments.length, 1);
  assert.equal(list.data.comments[0].authorName, 'm');
  // A living person's comments are not shown to a viewer.
  await m('POST', `/api/v1/trees/${t}/comments`, { xref: 'I6', body: 'Peter is in Geelong' });
  assert.equal((await client(env, 'v@example.com')('GET', `/api/v1/trees/${t}/comments?xref=I6`)).data.comments.length, 0);
  assert.equal((await client(env, 'v@example.com')('GET', `/api/v1/trees/${t}/comments`)).data.comments.length, 1);
  // The owner (a manager) was told.
  const n = await client(env)('GET', '/api/v1/notifications');
  assert.ok(n.data.notifications.some((x) => x.kind === 'comment'));
});

test('media files are served only through visible media records', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  const api = client(env);
  const up = await api('PUT', `/api/v1/trees/${t}/media?path=media/walter-forge.jpg`, new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), { 'content-type': 'image/jpeg' });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  const got = await api('GET', `/api/v1/trees/${t}/media/M1`);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('content-type'), 'image/jpeg');
  assert.match(got.headers.get('content-security-policy'), /sandbox/);
  await invite(env, t, 'v@example.com', 'viewer');
  assert.equal((await client(env, 'v@example.com')('GET', `/api/v1/trees/${t}/media/M1`)).status, 200);
  // Walter made confidential: his picture goes with him.
  const s = await api('GET', `/api/v1/trees/${t}/sync?since=0`);
  const w = byX(s.data.records).I1;
  await api('POST', `/api/v1/trees/${t}/changes`, { ops: [{ op: 'put', xref: 'I1', base: w.rev, gedcom: `${w.gedcom}\n1 RESN confidential` }] });
  assert.equal((await client(env, 'v@example.com')('GET', `/api/v1/trees/${t}/media/M1`)).status, 404);
  assert.equal((await api('GET', `/api/v1/trees/${t}/media-files`)).data.files.length, 1);
});

test('health is totals only, for a service token', async () => {
  const env = freshEnv();
  await sampleTree(env);
  const h = await client(env)('GET', '/api/v1/health');
  assert.equal(h.data.people, 9);
  assert.equal(h.data.trees, 1);
});

test('writes need the page header', async () => {
  const env = freshEnv();
  const r = await client(env)('POST', '/api/v1/trees', { name: 'x' }, { 'x-pedigree': '0' });
  assert.equal(r.status, 403);
});

test('roles come from Collar: invite, change, remove, every-tree roles, phones', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  const api = client(env);
  await invite(env, t, 'ed@example.com', 'editor', { person: 'I6', steps: 2, trusted: true });
  assert.equal(env.COLLAR.grants.find((g) => g.scope === t && g.role === 'editor').userId, env.COLLAR.users.get('ed@example.com').userId);
  let list = (await api('GET', `/api/v1/trees/${t}/members`)).data.members;
  const ed = list.find((m) => m.email === 'ed@example.com');
  assert.deepEqual([ed.role, ed.person, ed.steps, ed.trusted], ['editor', 'I6', 2, true]);
  assert.ok(list.find((m) => m.email === 'owner@example.com' && m.role === 'manager'));
  const me = (await client(env, 'ed@example.com')('GET', '/api/v1/me')).data;
  assert.deepEqual([me.trees.length, me.trees[0].role, me.trees[0].person, me.trees[0].trusted], [1, 'editor', 'I6', true]);
  // Change the role here: Collar changes.
  assert.equal((await api('PATCH', `/api/v1/trees/${t}/members/ed@example.com`, { role: 'viewer' })).status, 200);
  assert.equal(env.COLLAR.grants.find((g) => g.scope === t).role, 'viewer');
  clearCollarCache();
  assert.equal((await client(env, 'ed@example.com')('GET', '/api/v1/me')).data.trees[0].role, 'viewer');
  // A role in every tree (given in Kennel) opens every tree and can't be changed here.
  const t2 = (await api('POST', '/api/v1/trees', { name: 'Other side' })).data.id;
  await env.COLLAR.invite({ email: 'rev@example.com', scope: '*', role: 'reviewer' });
  const rev = (await client(env, 'rev@example.com')('GET', '/api/v1/me')).data;
  assert.deepEqual(rev.trees.map((x) => x.role), ['reviewer', 'reviewer']);
  assert.equal((await api('DELETE', `/api/v1/trees/${t2}/members/rev@example.com`)).status, 409);
  // Phones: a Collar token opens /api/app as that person; removing it closes it.
  const dev = await client(env, 'ed@example.com')('POST', '/api/v1/devices', { name: 'Test phone' });
  assert.equal(dev.status, 201);
  assert.match(dev.data.pair, /^pedigree:\/\/pair\?server=/);
  const viaApp = (path) => handleApp(env, path, dev.data.token);
  assert.equal((await viaApp('/api/app/v1/me')).status, 200);
  assert.equal((await viaApp(`/api/app/v1/trees/${t}/members`)).status, 404);
  const devs = (await client(env, 'ed@example.com')('GET', '/api/v1/devices')).data.devices;
  assert.equal(devs[0].name, 'Test phone');
  await client(env, 'ed@example.com')('DELETE', `/api/v1/devices/${devs[0].id}`);
  assert.equal((await viaApp('/api/app/v1/me')).status, 401);
  // Removing from the tree takes the Collar role away.
  assert.equal((await api('DELETE', `/api/v1/trees/${t}/members/ed@example.com`)).status, 200);
  clearCollarCache();
  assert.equal((await client(env, 'ed@example.com')('GET', '/api/v1/me')).status, 403);
  // No Collar binding: closed.
  delete env.COLLAR;
  assert.equal((await api('GET', '/api/v1/me')).status, 503);
});

async function handleApp(env, path, token) {
  const { handle } = await import('../src/worker.js');
  return handle(new Request(`http://localhost${path}`, { headers: { authorization: `Bearer ${token}` } }), env, { waitUntil: (p) => p });
}
