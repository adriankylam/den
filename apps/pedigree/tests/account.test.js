import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, client, sampleTree } from './helpers.js';

async function invite(env, tree, email, role) {
  const r = await client(env)('POST', `/api/v1/trees/${tree}/members`, { email, role, name: email.split('@')[0] });
  assert.equal(r.status, 201, JSON.stringify(r.data));
}

test('display choices: only allowed values are kept, for a person and for a tree', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  const owner = client(env);
  const r = await owner('PATCH', '/api/v1/me', { prefs: { display: { dateFormat: 'iso', nameOrder: 'sideways', surnameCaps: 1, treeAncestors: '4', treeDescendants: 99, evil: '<x>' }, messages: false, start: { [t]: 'I1', 'bad tree!': 'I2' } } });
  assert.equal(r.status, 200);
  const me = (await owner('GET', '/api/v1/me')).data;
  assert.deepEqual(me.prefs.display, { dateFormat: 'iso', surnameCaps: true, treeAncestors: 4 });
  assert.equal(me.prefs.messages, false);
  assert.deepEqual(me.prefs.start, { [t]: 'I1' });
  const p = await owner('PATCH', `/api/v1/trees/${t}`, { settings: { display: { density: 'compact', startPage: 'nowhere' }, surnameTradition: 'spanish', description: 'The Hartleys of Ballarat' } });
  assert.equal(p.status, 200);
  const s = (await owner('GET', '/api/v1/me')).data.trees[0].settings;
  assert.deepEqual(s.display, { density: 'compact' });
  assert.equal(s.surnameTradition, 'spanish');
  assert.equal(s.description, 'The Hartleys of Ballarat');
  await owner('PATCH', `/api/v1/trees/${t}`, { settings: { surnameTradition: 'klingon' } });
  assert.equal((await owner('GET', '/api/v1/me')).data.trees[0].settings.surnameTradition, 'paternal');
});

test('people can turn off messages from other members, but not from managers', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  await invite(env, t, 'aunt@example.com', 'member');
  await invite(env, t, 'cousin@example.com', 'member');
  const aunt = client(env, 'aunt@example.com');
  const cousin = client(env, 'cousin@example.com');
  await aunt('GET', '/api/v1/me');
  await aunt('PATCH', '/api/v1/me', { prefs: { messages: false } });
  const r = await cousin('POST', `/api/v1/trees/${t}/messages`, { to: ['aunt@example.com'], body: 'hi' });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, 'messages_off');
  assert.equal((await client(env)('POST', `/api/v1/trees/${t}/messages`, { to: ['aunt@example.com'], body: 'from the manager' })).status, 201);
  // She can still write to the managers.
  assert.equal((await aunt('POST', `/api/v1/trees/${t}/messages`, { toManagers: true, body: 'thanks' })).status, 201);
});

test('download my data holds my own things only', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  await invite(env, t, 'aunt@example.com', 'member');
  const aunt = client(env, 'aunt@example.com');
  const owner = client(env);
  await aunt('POST', `/api/v1/trees/${t}/comments`, { xref: 'I1', body: 'He was my grandfather' });
  await owner('POST', `/api/v1/trees/${t}/comments`, { xref: 'I1', body: 'Owner note' });
  await aunt('POST', `/api/v1/trees/${t}/messages`, { toManagers: true, body: 'hello' });
  const r = await aunt('GET', '/api/v1/me/export');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="pedigree-my-data-/);
  assert.equal(r.data.email, 'aunt@example.com');
  assert.deepEqual(r.data.comments.map((c) => c.body), ['He was my grandfather']);
  assert.equal(r.data.messages.sent.length, 1);
  assert.equal(r.data.messages.received.length, 0);
  assert.equal(r.data.trees[0].tree, t);
});
