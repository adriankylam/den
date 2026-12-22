import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, client } from './helpers.js';
import { satchelSearch } from '../src/find.js';

test('find: trips, plans, recipes and places, each with a link; LIKE signs are plain text', async () => {
  const env = freshEnv();
  const api = client(env);
  const hh = (await api('GET', '/api/v1/me')).data.households[0].id;
  await api('POST', '/api/v1/recipes', { name: 'Bali beef curry', ingredients: [], steps: [{ text: 'Cook.' }] });
  await env.DB.prepare(`INSERT INTO trips (id, household, name, place, start_day, end_day, created_at, updated_at) VALUES ('t1', ?, 'Summer holiday', '{"name":"Bali"}', '2027-01-02', '2027-01-12', 1, 1)`).bind(hh).run();
  await env.DB.prepare(`INSERT INTO trip_stops (id, trip, day, kind, title, ref, dest, created_at, updated_at) VALUES ('s1', 't1', '2027-01-02', 'flight', 'QF43', 'XK9PQ2', '{"name":"Bali airport"}', 1, 1)`).run();
  await env.DB.prepare(`INSERT INTO saved_places (id, household, name, address, lat, lng, created_at, updated_at) VALUES ('p1', ?, 'Bali Cafe', 'Station St', -37.7, 145, 1, 1)`).bind(hh).run();

  const r = await satchelSearch(env, { q: 'bali' });
  assert.deepEqual(r.map((x) => [x.kind, x.title, x.text]), [
    ['Trip', 'Summer holiday', '2027-01-02 to 2027-01-12'], ['Recipe', 'Bali beef curry', ''], ['Trip plan', 'QF43', 'Summer holiday · 2027-01-02'], ['Place', 'Bali Cafe', 'Station St'],
  ]);
  assert.match(r[0].url, /\/#\/trips\/t1$/);
  assert.match(r[3].url, /#\/maps\?name=Bali\+Cafe&at=-37\.7%2C145$/);
  assert.deepEqual((await satchelSearch(env, { q: 'xk9pq2' })).map((x) => x.title), ['QF43']);
  assert.deepEqual((await satchelSearch(env, { q: 'summer bali' })).map((x) => x.kind), ['Trip']);
  assert.deepEqual(await satchelSearch(env, { q: '%' }), []);
  assert.equal((await satchelSearch(env, { q: 'bali', limit: 2 })).length, 2);
});
