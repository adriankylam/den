// Trips and flights for Dogear's family calendar (ChowShop.calendar over RPC; only Dogear's
// owner reaches that binding). Read only: Dogear asks when its calendar is opened and keeps the
// answer for a few minutes. Which trips other people see is chosen in Dogear, not here.
import { parseJSON } from './db.js';
import { households } from './util.js';
import { ORIGIN } from './origin.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// { from, to, household? } (days, at most ~400 days apart) ->
// { trips: [{ id, name, place, start, end, url }], flights: [{ id, trip, day, from, to, flight, departs, arrives, url }] }
export async function calendarFeed(env, { from, to, household } = {}) {
  if (!DAY.test(String(from)) || !DAY.test(String(to)) || from > to) throw new Error('from and to must be YYYY-MM-DD');
  if (Date.parse(to) - Date.parse(from) > 400 * 86400e3) throw new Error('At most 400 days at a time');
  const all = await households(env);
  const hh = all.find((h) => h.id === household) || all[0];
  if (!hh) return { trips: [], flights: [] };
  const [t, f] = await env.DB.batch([
    env.DB.prepare(`SELECT id, name, place, start_day, end_day FROM trips WHERE household = ? AND start_day IS NOT NULL
      AND start_day <= ? AND COALESCE(end_day, start_day) >= ? ORDER BY start_day LIMIT 100`).bind(hh.id, to, from),
    env.DB.prepare(`SELECT id, trip, day, from_code, to_code, airline_code, flight_no, departs, arrives, dep_sched, arr_sched
      FROM flights WHERE household = ? AND day >= ? AND day <= ? ORDER BY day LIMIT 200`).bind(hh.id, from, to),
  ]);
  const trips = t.results.map((r) => ({
    id: r.id, name: r.name, place: parseJSON(r.place, {}).name || '', start: r.start_day, end: r.end_day || r.start_day,
    url: `${ORIGIN}/#/trips/${r.id}`,
  }));
  const flights = f.results.map((r) => ({
    id: r.id, trip: r.trip || null, day: r.day, from: r.from_code, to: r.to_code,
    flight: `${r.airline_code || ''}${r.flight_no ? ` ${r.flight_no}` : ''}`.trim(),
    departs: r.departs || r.dep_sched || null, arrives: r.arrives || r.arr_sched || null,
    url: `${ORIGIN}/#/flights`,
  }));
  return { trips, flights };
}
