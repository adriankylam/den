import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, client } from './helpers.js';
import { tripsFeed, zoned } from '../src/tripsfeed.js';
import { tripTasks } from '../src/triptasks.js';
import { runLeaveAlerts } from '../src/leavewatch.js';
import { tally, usage, skuOf } from '../src/travel.js';

test('trips feed: next trip, today\'s timed stops, days away', async () => {
  const env = freshEnv();
  const api = client(env);
  const now = Date.parse('2027-01-05T00:00:00Z'); // 11 am Melbourne
  const t = (await api('POST', '/api/v1/trips', { household: 'home', name: 'Sydney', start: '2027-01-05', end: '2027-01-07', place: { name: 'Sydney', country: 'AU' } })).data.trip;
  await api('POST', `/api/v1/trips/${t.id}/stops`, { day: '2027-01-05', time: '18:30', kind: 'food', title: 'Dinner', place: { name: 'Chin Chin', lat: -37.8, lng: 144.9 } });
  await api('POST', `/api/v1/trips/${t.id}/stops`, { day: '2027-01-06', kind: 'activity', title: 'No time' });
  const f = await tripsFeed(env, { now });
  assert.equal(f.trips[0].name, 'Sydney');
  assert.equal(f.trips[0].now, true);
  assert.deepEqual(f.soon.map((s) => s.title), ['Dinner']);
  assert.equal(f.soon[0].at, new Date(zoned('2027-01-05', '18:30')).toISOString());
  assert.equal(f.soon[0].at, '2027-01-05T07:30:00.000Z');
  assert.deepEqual(f.away, [{ id: t.id, name: 'Sydney', start: '2027-01-05', end: '2027-01-07' }]);
});

test('Dogear to-dos: check-in the day before a flight, passport for overseas, once each', async () => {
  const added = [];
  const env = freshEnv({ DOGEAR: { addTask: async (t) => { added.push(t); return { ok: true }; } } });
  const api = client(env);
  const t = (await api('POST', '/api/v1/trips', { household: 'home', name: 'Tokyo', start: '2027-04-01', end: '2027-04-10', place: { name: 'Tokyo', country: 'JP' } })).data.trip;
  await api('POST', `/api/v1/trips/${t.id}/stops`, { day: '2027-04-01', time: '09:15', kind: 'flight', title: 'QF79 MEL → HND', ref: 'XY12' });
  // Made as the trip and the flight were added (Adrian is the admin here).
  const user = { admin: true };
  const titles = added.map((x) => x.title).sort();
  assert.deepEqual(titles, ['Check in for QF79 MEL → HND', 'Check passport is valid until 10 Oct 2027 (Tokyo)']);
  assert.equal(added.find((x) => x.title.startsWith('Check in')).due, '2027-03-31');
  assert.equal(await tripTasks(env, user, t.id, { today: '2026-12-18' }), 0, 'once');
  assert.equal(await tripTasks(env, { admin: false }, t.id), 0, 'only for Adrian');
});

test('usage counts billed calls by month', async () => {
  const env = freshEnv();
  await env.DB.prepare('SELECT 1').first().catch(() => null);
  const api = client(env);
  await api('GET', '/api/v1/me');
  assert.equal(skuOf('https://places.googleapis.com/v1/places:searchText'), 'places_search');
  assert.equal(skuOf('https://places.googleapis.com/v1/places/abc?languageCode=en'), 'place_details');
  assert.equal(skuOf('https://tile.googleapis.com/v1/createSession?key=x'), null);
  await tally(env, 'https://routes.googleapis.com/directions/v2:computeRoutes');
  await tally(env, 'https://routes.googleapis.com/directions/v2:computeRoutes');
  const u = await usage(env);
  assert.equal(u.google.find((x) => x.sku === 'routes').used, 2);
});

test('leave-now alerts: 15 minutes before leaving home, once, in the hours set in Howl', async () => {
  const sent = []; let asked = 0; let watch = { on: true, open: true, tz: 'Australia/Melbourne' }; let answer = { status: 1 };
  const env = freshEnv({ GOOGLE_MAPS_KEY: 'k', HOWL: { watching: async (kind) => { asked += 1; assert.equal(kind, 'trips'); return watch; }, send: async (a) => { sent.push(a); return answer; } } });
  const api = client(env);
  const at = (hm) => Date.parse(`2027-01-05T${hm}:00Z`); // Melbourne is 11 hours ahead
  await api('GET', '/api/v1/me'); // makes the tables
  assert.equal(await runLeaveAlerts(env, at('06:00')), at('06:30'));
  assert.equal(asked, 0, 'no stops: Howl is not even asked');

  const t = (await api('POST', '/api/v1/trips', { household: 'home', name: 'Weekend', start: '2027-01-05', end: '2027-01-07' })).data.trip;
  await api('POST', `/api/v1/trips/${t.id}/stops`, { day: '2027-01-05', time: '18:30', kind: 'food', title: 'Dinner', place: { name: 'Chin Chin', lat: -37.8, lng: 144.9 } });
  await env.DB.prepare("INSERT INTO saved_places (id, household, list, name, lat, lng, created_at, updated_at) VALUES ('h', 'home', '_home', 'Home', -37.77, 145.01, 0, 0)").run();
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => { assert.match(String(url), /routes\.googleapis\.com/); return Response.json({ routes: [{ duration: '1500s', staticDuration: '1500s', distanceMeters: 8000, legs: [{ steps: [] }] }] }); };
  try {
    // 18:30, 5 minutes early, 25 minutes away: leave by 18:00, so the alert goes from 17:45.
    assert.equal(await runLeaveAlerts(env, at('06:30')), at('06:40'));
    assert.equal(sent.length, 0, 'too early');
    watch = { ...watch, open: false };
    assert.equal(await runLeaveAlerts(env, at('06:50')), at('07:20'));
    assert.equal(sent.length, 0, 'outside the hours');
    watch = { ...watch, open: true }; answer = { status: 0 };
    await runLeaveAlerts(env, at('06:50'));
    answer = { status: 1 };
    await runLeaveAlerts(env, at('06:52'));
    await runLeaveAlerts(env, at('06:55'));
    assert.equal(sent.length, 2, 'tried again after a refusal, then once only');
    assert.equal(sent[1].title, 'Leave by 6:00 pm: Dinner');
    assert.equal(sent[1].message, '25 min by public transport from home to Chin Chin, for 6:30 pm.\nTrip: Weekend');
    assert.equal(sent[1].priority, 1);
  } finally { globalThis.fetch = real; }
});
