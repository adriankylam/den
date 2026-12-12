import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, client, sampleTree } from './helpers.js';

async function invite(env, tree, email, role) {
  const r = await client(env)('POST', `/api/v1/trees/${tree}/members`, { email, role, name: email.split('@')[0] });
  assert.equal(r.status, 201, JSON.stringify(r.data));
}

test('news is written by managers and read by everyone; journals are private', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  await invite(env, t, 'viewer@example.com', 'viewer');
  const owner = client(env);
  const viewer = client(env, 'viewer@example.com');
  assert.equal((await owner('POST', `/api/v1/trees/${t}/posts`, { kind: 'news', title: 'Reunion', body: 'At **Ballarat** in March' })).status, 201);
  assert.equal((await viewer('POST', `/api/v1/trees/${t}/posts`, { kind: 'news', body: 'hi' })).status, 403);
  const news = await viewer('GET', `/api/v1/trees/${t}/posts?kind=news`);
  assert.equal(news.data.posts.length, 1);
  assert.equal(news.data.posts[0].title, 'Reunion');
  assert.equal(news.data.canWrite, false);
  // Everyone keeps their own journal, and nobody else sees it.
  assert.equal((await viewer('POST', `/api/v1/trees/${t}/posts`, { kind: 'journal', body: 'Ask Gran about Walter' })).status, 201);
  assert.equal((await viewer('GET', `/api/v1/trees/${t}/posts?kind=journal`)).data.posts.length, 1);
  assert.equal((await owner('GET', `/api/v1/trees/${t}/posts?kind=journal`)).data.posts.length, 0);
  const id = (await viewer('GET', `/api/v1/trees/${t}/posts?kind=journal`)).data.posts[0].id;
  assert.equal((await owner('DELETE', `/api/v1/trees/${t}/posts/${id}`)).status, 404);
});

test('stories only reach people who can see the person', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  await invite(env, t, 'viewer@example.com', 'viewer');
  const owner = client(env);
  assert.equal((await owner('POST', `/api/v1/trees/${t}/posts`, { kind: 'story', xref: 'I1', title: 'The forge', body: 'Walter kept a forge.' })).status, 201);
  assert.equal((await owner('POST', `/api/v1/trees/${t}/posts`, { kind: 'story', xref: 'I6', title: 'Peter', body: 'Living person story' })).status, 201);
  const v = client(env, 'viewer@example.com');
  assert.equal((await v('GET', `/api/v1/trees/${t}/posts?kind=story&xref=I1`)).data.posts.length, 1);
  assert.equal((await v('GET', `/api/v1/trees/${t}/posts?kind=story&xref=I6`)).data.posts.length, 0);
  assert.equal((await v('GET', `/api/v1/trees/${t}/posts?kind=story`)).data.posts.length, 1);
});

test('favourites: the tree\'s for managers, your own for you', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  await invite(env, t, 'aunt@example.com', 'member');
  const owner = client(env);
  const aunt = client(env, 'aunt@example.com');
  assert.equal((await owner('POST', `/api/v1/trees/${t}/favourites`, { xref: 'I1', tree: true })).status, 201);
  assert.equal((await aunt('POST', `/api/v1/trees/${t}/favourites`, { xref: 'I2', tree: true })).status, 403);
  assert.equal((await aunt('POST', `/api/v1/trees/${t}/favourites`, { xref: 'I2' })).status, 201);
  assert.equal((await aunt('POST', `/api/v1/trees/${t}/favourites`, { url: 'javascript:alert(1)', title: 'x' })).status, 400);
  const f = await aunt('GET', `/api/v1/trees/${t}/favourites`);
  assert.deepEqual(f.data.tree.map((x) => x.xref), ['I1']);
  assert.deepEqual(f.data.mine.map((x) => x.xref), ['I2']);
  assert.equal((await owner('GET', `/api/v1/trees/${t}/favourites`)).data.mine.length, 0);
  assert.equal((await aunt('DELETE', `/api/v1/trees/${t}/favourites/${f.data.tree[0].id}`)).status, 403);
});

test('messages go only to people in the same tree', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  await invite(env, t, 'aunt@example.com', 'member');
  const aunt = client(env, 'aunt@example.com');
  const r = await aunt('POST', `/api/v1/trees/${t}/messages`, { toManagers: true, subject: 'Hello', body: 'Can you add my wedding?' });
  assert.equal(r.status, 201);
  assert.equal(r.data.sent, 1);
  assert.equal((await aunt('POST', `/api/v1/trees/${t}/messages`, { to: ['stranger@example.com'], body: 'hi' })).status, 400);
  assert.equal((await aunt('POST', `/api/v1/trees/${t}/messages`, { toAll: true, body: 'hi all' })).status, 403);
  const owner = client(env);
  assert.equal((await owner('GET', '/api/v1/me')).data.messages, 1);
  const inbox = await owner('GET', '/api/v1/messages');
  assert.equal(inbox.data.messages[0].subject, 'Hello');
  await owner('POST', `/api/v1/messages/${inbox.data.messages[0].id}/read`);
  assert.equal((await owner('GET', '/api/v1/me')).data.messages, 0);
  assert.equal((await aunt('GET', '/api/v1/messages?box=sent')).data.messages.length, 1);
  await owner('DELETE', `/api/v1/messages/${inbox.data.messages[0].id}`);
  assert.equal((await owner('GET', '/api/v1/messages')).data.messages.length, 0);
  assert.equal((await aunt('GET', '/api/v1/messages?box=sent')).data.messages.length, 1);
});

test('tree settings: age limit, fact rules and saved map points', async () => {
  const env = freshEnv();
  const t = await sampleTree(env);
  await invite(env, t, 'viewer@example.com', 'viewer');
  const owner = client(env);
  const v = client(env, 'viewer@example.com');
  const before = (await v('GET', `/api/v1/trees/${t}/sync?since=0`)).data.records.find((r) => r.xref === 'I1');
  assert.match(before.gedcom, /OCCU/);
  const p = await owner('PATCH', `/api/v1/trees/${t}`, { settings: { maxAge: 500, factRules: { OCCU: 'member', BAD: 'nobody' }, historic: ['uk-census', 'made-up'] } });
  assert.equal(p.status, 200);
  const s = (await owner('GET', '/api/v1/me')).data.trees[0].settings;
  assert.equal(s.maxAge, 150);
  assert.deepEqual(s.factRules, { OCCU: 'member' });
  assert.deepEqual(s.historic, ['uk-census']);
  const after = (await v('GET', `/api/v1/trees/${t}/sync?since=0`)).data.records.find((r) => r.xref === 'I1');
  assert.doesNotMatch(after.gedcom, /OCCU/);
  assert.match((await owner('GET', `/api/v1/trees/${t}/sync?since=0`)).data.records.find((r) => r.xref === 'I1').gedcom, /OCCU/);
  // Map points: editors save them, everyone reads the ones for places they ask about.
  assert.equal((await v('PUT', `/api/v1/trees/${t}/places`, { points: [{ place: 'Ballarat, Victoria, Australia', lat: -37.56, lng: 143.85 }] })).status, 403);
  assert.equal((await owner('PUT', `/api/v1/trees/${t}/places`, { points: [{ place: 'Ballarat, Victoria, Australia', lat: -37.56, lng: 143.85 }] })).status, 200);
  assert.equal((await owner('PUT', `/api/v1/trees/${t}/places`, { points: [{ place: 'Nowhere', lat: 200, lng: 0 }] })).status, 400);
  const pts = await v('POST', `/api/v1/trees/${t}/places/lookup`, { places: ['Ballarat, Victoria, Australia', 'Geelong'] });
  assert.deepEqual(pts.data.points, { 'Ballarat, Victoria, Australia': [-37.56, 143.85] });
});
