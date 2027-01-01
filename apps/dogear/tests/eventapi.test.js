import test from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, client } from './helpers.js';
import worker, { handle } from '../src/worker.js';
import { eventFields } from '../src/eventapi.js';
import { MIGRATIONS } from '../src/db.js';

const ext = (env, key) => async (path, body, method = 'POST') => {
  const init = { method, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' } };
  if (method === 'POST') init.body = JSON.stringify(body);
  const res = await handle(new Request(`https://dogear.test/api/ext/v1${path}`, init), env, {});
  return { status: res.status, data: await res.json() };
};

test('event fields: all day, timed, past midnight, and what Home Assistant forms send', () => {
  const f = (b) => eventFields(b, '2027-01-01');
  const e = (b) => { const r = f({ title: 'x', ...b }).e; return [r.start_day, r.start_time, r.end_day, r.end_time, r.all_day]; };
  assert.deepEqual(e({ date: 'tomorrow' }), ['2027-01-02', null, '2027-01-02', null, 1]);
  assert.deepEqual(e({ date: '2027-01-20', time: '', end_date: '', end_time: '', place: '', notes: '' }), ['2027-01-20', null, '2027-01-20', null, 1]);
  assert.deepEqual(e({ date: '2027-01-20', time: '15:30:00', end_time: '16:15:00' }), ['2027-01-20', '15:30', '2027-01-20', '16:15', 0]);
  assert.deepEqual(e({ date: '2027-01-20', time: '20:00', end_time: '01:00' }), ['2027-01-20', '20:00', '2027-01-21', '01:00', 0]);
  assert.deepEqual(e({ date: '2027-01-20', end_date: '2027-01-22' }), ['2027-01-20', null, '2027-01-22', null, 1]);
  assert.match(f({ title: 'x' }).err, /needs a date/);
  assert.match(f({ date: 'today' }).err, /title/);
  assert.match(f({ title: 'x', date: '2027-02-30' }).err, /^date must be/);
  assert.match(f({ title: 'x', date: '2027-01-20', end_date: '2027-01-19' }).err, /^end_date must be a date on or after date/);
  assert.match(f({ title: 'x', date: '2027-01-20', end_time: '10:00' }).err, /needs a time/);
  assert.match(f({ title: 'x', date: '2027-01-20', time: '9am' }).err, /needs time \(HH:MM\)/);
});

test('a calendar key adds events to the named calendar and reaches nothing else', async () => {
  const env = freshEnv();
  const api = client(env);
  let r = await api('POST', '/api/v1/keys', { name: 'Home Assistant', scope: 'calendar' });
  assert.equal(r.status, 201);
  const call = ext(env, r.data.secret);
  const tasksKey = (await api('POST', '/api/v1/keys', { name: 'Shortcuts' })).data;
  assert.equal(tasksKey.key.scope, 'tasks');
  assert.equal((await api('POST', '/api/v1/keys', { name: 'x', scope: 'all' })).status, 400);

  // Only one calendar yet: no name needed.
  const event = { title: 'Dentist', date: '2027-01-20', time: '15:30:00', place: 'Fairfield' };
  r = await call('/events', event);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.calendar, 'My calendar');

  // With a second one it has to be named, and nothing is saved on a wrong name.
  await api('POST', '/api/v1/calendar/calendars', { name: 'Family' });
  r = await call('/events', event);
  assert.equal(r.status, 400);
  assert.match(r.data.error, /My calendar, Family/);
  assert.match((await call('/events', { ...event, calendar: 'Work' })).data.error, /No calendar called "Work"/);
  r = await call('/events', { ...event, title: 'Swimming', calendar: 'family', reminders: [60] });
  assert.equal(r.status, 201);

  const { items, calendars } = (await api('GET', '/api/v1/calendar?from=2027-01-20&to=2027-01-20')).data;
  const mine = items.filter((x) => x.kind === 'event');
  assert.deepEqual(mine.map((x) => x.title), ['Dentist', 'Swimming']);
  assert.equal(mine[1].calendar_id, calendars.find((c) => c.name === 'Family').id);
  assert.deepEqual(mine[1].reminders, [60]);

  // Each key only does its own job, and events can't be read back.
  assert.equal((await call('/tasks', { text: 'x' })).status, 403);
  assert.equal((await call('/tasks?view=open', null, 'GET')).status, 403);
  assert.equal((await ext(env, tasksKey.secret)('/events', event)).status, 403);
  assert.equal((await call('/events', null, 'GET')).status, 405);
  for (const p of ['/events/1', '/calendar', '/keys']) assert.equal((await call(p, null, 'GET')).status, 404, p);
});

test('keys made before scopes existed stay tasks keys', async () => {
  const env = freshEnv();
  await client(env)('GET', '/api/v1/keys'); // runs every migration
  await env.DB.prepare(`INSERT INTO api_keys (id, name, hash, created_at) VALUES ('old', 'Old', 'h', 1)`).run();
  assert.equal((await env.DB.prepare(`SELECT scope FROM api_keys WHERE id = 'old'`).first()).scope, 'tasks');
  assert.match(MIGRATIONS.at(-1)[0], /ALTER TABLE api_keys/);
});

test('background work is handed to the real waitUntil, which lives on the prototype', async () => {
  const waited = [];
  class Ctx { waitUntil(p) { assert.ok(this instanceof Ctx); waited.push(p); } }
  const kicks = [];
  const env = freshEnv({ CAL_CLOCK: { idFromName: () => 'main', get: () => ({ fetch: async (u) => { kicks.push(u); return new Response('ok'); } }) } });
  const headers = { 'x-dogear': '1', origin: 'http://localhost', 'content-type': 'application/json' };
  const res = await worker.fetch(new Request('http://localhost/api/v1/quick/events', { method: 'POST', headers, body: JSON.stringify({ title: 'x', date: 'today' }) }), env, new Ctx());
  assert.equal(res.status, 201);
  assert.ok(waited.length >= 1);
  await Promise.all(waited);
  assert.equal(kicks.length, 1);
});
