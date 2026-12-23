import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, client } from './helpers.js';
import { ChowShop } from '../src/entry.js';

test("ChowShop.calendar: trips overlapping the days asked for, and that range's flights", async () => {
  const env = freshEnv();
  const api = client(env);
  await api('POST', '/api/v1/trips', { name: 'Sydney', place: { name: 'Sydney' }, start: '2026-12-27', end: '2026-12-30' });
  await api('POST', '/api/v1/trips', { name: 'Hobart', start: '2027-03-01', end: '2027-03-03' }); // outside
  await api('POST', '/api/v1/trips', { name: 'Started', start: '2026-11-28', end: '2026-12-02' }); // overlaps the start
  const f = await api('POST', '/api/v1/flights', { day: '2026-12-27', from: { iata: 'MEL', icao: 'YMML' }, to: { iata: 'SYD', icao: 'YSSY' }, airlineCode: 'QF', flightNo: '412', departs: '2026-12-27T09:00:00+11:00' });
  assert.ok(f.status < 300, JSON.stringify(f.data));
  const shop = new ChowShop({}, env);
  const r = await shop.calendar({ from: '2026-12-01', to: '2026-12-31' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.trips.map((t) => t.name), ['Started', 'Sydney']);
  assert.equal(r.trips[1].place, 'Sydney');
  assert.equal(r.trips[1].end, '2026-12-30');
  assert.equal(r.flights.length, 1);
  assert.equal(r.flights[0].from, 'MEL');
  assert.equal(r.flights[0].day, '2026-12-27');
  const bad = await shop.calendar({ from: 'x', to: '2026-12-31' });
  assert.equal(bad.ok, false);
});
