// Search for Dogear's quick find (ChowShop.search): trips, what is in their plans, recipes and
// saved places, across every household (Dogear lets only its owner ask).
import { ORIGIN } from './origin.js';
import { parseJSON } from './db.js';

const like = (w) => `%${w.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;

export async function satchelSearch(env, { q, limit = 5 } = {}) {
  const words = (String(q || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).slice(0, 6);
  if (!words.length) return [];
  const n = Math.min(10, Math.max(1, Number(limit) || 5));
  // Every word has to be somewhere in the columns.
  const has = (cols) => words.map(() => `(${cols.map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ')})`).join(' AND ');
  const args = (cols) => words.flatMap((w) => cols.map(() => like(w)));
  const T = ['name', "json_extract(place, '$.name')", 'notes'];
  const S = ['s.title', 's.ref', 's.notes', "json_extract(s.place, '$.name')", "json_extract(s.dest, '$.name')"];
  const P = ['name', 'address', 'note'];
  const db = env.DB;
  const [trips, stops, recipes, places] = (await db.batch([
    db.prepare(`SELECT id, name, start_day, end_day FROM trips WHERE ${has(T)} ORDER BY start_day DESC LIMIT ?`).bind(...args(T), n),
    db.prepare(`SELECT s.title, s.day, s.trip, t.name AS trip_name FROM trip_stops s JOIN trips t ON t.id = s.trip WHERE ${has(S)} ORDER BY s.day DESC LIMIT ?`).bind(...args(S), n),
    db.prepare(`SELECT slug, name, summary FROM recipes WHERE ${has(['name'])} ORDER BY name LIMIT ?`).bind(...args(['name']), n),
    db.prepare(`SELECT name, address, lat, lng, place_id FROM saved_places WHERE ${has(P)} ORDER BY name LIMIT ?`).bind(...args(P), n),
  ])).map((r) => r.results || []);
  const mins = (r) => { const m = Number(parseJSON(r.summary, {}).totalMin); return m > 0 ? `${m} min` : ''; };
  const kinds = [
    trips.map((t) => ({ kind: 'Trip', title: t.name, text: [t.start_day, t.end_day !== t.start_day && t.end_day].filter(Boolean).join(' to '), url: `${ORIGIN}/#/trips/${t.id}` })),
    recipes.map((r) => ({ kind: 'Recipe', title: r.name, text: mins(r), url: `${ORIGIN}/#/r/${r.slug}` })),
    stops.map((s) => ({ kind: 'Trip plan', title: s.title, text: [s.trip_name, s.day].filter(Boolean).join(' · '), url: `${ORIGIN}/#/trips/${s.trip}` })),
    places.map((p) => ({ kind: 'Place', title: p.name, text: p.address, url: `${ORIGIN}/#/maps?${new URLSearchParams({ name: p.name, ...(p.lat != null ? { at: `${p.lat},${p.lng}` } : {}), ...(p.place_id ? { place: p.place_id } : {}) })}` })),
  ];
  // Take turns, so many recipes can't hide a trip.
  const out = [];
  for (let i = 0; out.length < n && kinds.some((k) => k[i]); i++) for (const k of kinds) if (k[i] && out.length < n) out.push(k[i]);
  return out;
}
