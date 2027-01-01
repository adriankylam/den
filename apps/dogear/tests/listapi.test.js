import test from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, client } from './helpers.js';
import { handle } from '../src/worker.js';

const ext = (env, key) => async (method, path, body) => {
  const init = { method, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' } };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await handle(new Request(`https://dogear.test/api/ext/v1${path}`, init), env, {});
  return { status: res.status, data: await res.json() };
};
const FAM = 'listFamily01'; const PRIV = 'listPrivate1';

async function setup() {
  const env = freshEnv();
  const api = client(env);
  const space = (await api('POST', '/api/v1/spaces', { name: 'Family' })).data.space;
  const task = (id, title, project_id, more = {}) => ({ id, title, project_id, pos: 'm', priority: 4, ...more });
  const r = await api('POST', '/api/v1/tasks/batch', {
    projects: [{ id: FAM, name: 'Family to-dos', pos: 'm', space_id: space.id }, { id: PRIV, name: 'Mine', pos: 'n' }],
    tasks: [task('taskFamily01', 'Milk', FAM), task('taskFamily02', 'Bread', FAM, { assignee: 'someone' }), task('taskPrivate1', 'Secret', PRIV), task('taskInbox001', 'Inbox', null)],
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const made = await api('POST', '/api/v1/keys', { name: 'Home Assistant', scope: 'list', list_id: FAM });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  return { env, api, call: ext(env, made.data.secret), key: made.data.key };
}

test('a key for one list reads and changes that list', async () => {
  const { env, api, call, key } = await setup();
  assert.equal(key.list, 'Family to-dos');
  let r = await call('GET', '/list');
  assert.deepEqual([r.data.list.name, r.data.items.map((x) => x.title).sort()], ['Family to-dos', ['Bread', 'Milk']]);

  // The title is kept as written: no "#" or date words are read from it.
  r = await call('POST', '/list/items', { title: 'Call Ana tomorrow #Mine', due: '2027-01-20', time: '09:30', notes: 'Hi' });
  assert.equal(r.status, 201);
  const { item } = r.data;
  assert.deepEqual([item.title, item.due, item.time, item.notes, item.done], ['Call Ana tomorrow #Mine', '2027-01-20', '09:30', 'Hi', false]);
  const row = () => env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(item.id).first();
  assert.equal(new Date((await row()).remind_at).toISOString(), '2027-01-19T22:30:00.000Z');

  // Changing one field leaves the rest; the reminder follows the date.
  r = await call('PATCH', `/list/items/${item.id}`, { due: '2027-01-21' });
  assert.deepEqual([r.data.item.title, r.data.item.due, r.data.item.time], ['Call Ana tomorrow #Mine', '2027-01-21', '09:30']);
  assert.equal(new Date((await row()).remind_at).toISOString(), '2027-01-20T22:30:00.000Z');
  r = await call('PATCH', `/list/items/${item.id}`, { title: 'Call Ana', due: null });
  assert.deepEqual([r.data.item.title, r.data.item.due, r.data.item.time], ['Call Ana', null, null]);
  assert.equal((await row()).remind_at, null);
  assert.equal((await call('PATCH', `/list/items/${item.id}`, { title: ' ' })).status, 400);
  assert.equal((await call('PATCH', `/list/items/${item.id}`, { due: 'soon' })).status, 400);

  // Ticked off (someone else's too), still listed for a day, and back.
  r = await call('PATCH', '/list/items/taskFamily02', { done: true });
  assert.equal(r.data.item.done, true);
  assert.equal((await call('GET', '/list')).data.items.find((x) => x.id === 'taskFamily02').done, true);
  await call('PATCH', '/list/items/taskFamily02', { done: false });
  assert.equal((await call('GET', '/list')).data.items.find((x) => x.id === 'taskFamily02').done, false);
  await call('PATCH', '/list/items/taskFamily02', { done: true });
  await env.DB.prepare(`UPDATE tasks SET done_at = done_at - 90000000 WHERE id = 'taskFamily02'`).run();
  assert.ok(!(await call('GET', '/list')).data.items.some((x) => x.id === 'taskFamily02'));

  // Deleted here means deleted in Dogear's pages too (they learn of it from "gone").
  assert.equal((await call('DELETE', `/list/items/${item.id}`)).status, 200);
  assert.equal(await row(), null);
  assert.ok(await env.DB.prepare('SELECT 1 FROM gone WHERE id = ?').bind(item.id).first());
  assert.equal((await api('GET', '/api/v1/keys')).data.keys[0].list, 'Family to-dos');
});

test('a repeating item moves on when ticked off', async () => {
  const { env, call } = await setup();
  await env.DB.prepare(`UPDATE tasks SET due = '2020-01-01', repeat = 'every week' WHERE id = 'taskFamily01'`).run();
  const { item } = (await call('PATCH', '/list/items/taskFamily01', { done: true })).data;
  assert.equal(item.done, false);
  assert.ok(item.due > '2027-01-01' || item.due > new Date().toISOString().slice(0, 10));
});

test('the key reaches nothing but its list', async () => {
  const { env, api, call } = await setup();
  for (const [m, p, b] of [['PATCH', '/list/items/taskPrivate1', { done: true }], ['PATCH', '/list/items/taskInbox001', { title: 'x' }], ['DELETE', '/list/items/taskPrivate1']]) assert.equal((await call(m, p, b)).status, 404, p);
  assert.equal((await env.DB.prepare(`SELECT done_at FROM tasks WHERE id = 'taskPrivate1'`).first()).done_at, null);
  for (const [m, p, b] of [['GET', '/tasks?view=open'], ['GET', '/projects'], ['POST', '/tasks', { text: 'x' }], ['POST', '/tasks/taskPrivate1/complete', {}], ['POST', '/events', { title: 'x', date: 'today' }]]) assert.equal((await call(m, p, b)).status, 403, p);
  for (const p of ['/listing', '/keys', '/calendar']) assert.equal((await call('GET', p)).status, 404, p);
  // A tasks key can't use the list routes, nor can the signed-in page (it has no list).
  const tasksKey = (await api('POST', '/api/v1/keys', { name: 'x' })).data.secret;
  assert.equal((await ext(env, tasksKey)('GET', '/list')).status, 403);
  assert.equal((await api('GET', '/api/v1/quick/list')).status, 403);
  // No list, no key.
  assert.equal((await api('POST', '/api/v1/keys', { scope: 'list' })).status, 400);
  assert.equal((await api('POST', '/api/v1/keys', { scope: 'list', list_id: 'listNobody01' })).status, 400);
  // The list is archived: the key stops.
  await env.DB.prepare('UPDATE projects SET archived = 1 WHERE id = ?').bind(FAM).run();
  assert.equal((await call('GET', '/list')).status, 404);
});
