// The family calendar: calendars (each in a space, so sharing and roles come from the space:
// Collar for shared spaces), events with repeats and reminders, and layers read live from the
// other apps (nothing copied):
//   trips and flights  Satchel (CHOW binding, ChowShop.calendar)
//   birthdays          Pedigree (PEDIGREE binding, PedigreeCalendar): immediate family of the
//                      tree's home person plus people picked one by one, living people only
//   parcels            Paws (PAWS binding, GET /parcels/summary), the owner's own view only
//   other calendars    followed by their iCal link (src/calfollow.js), view-only
//   holidays, terms    src/holidays.js (Victoria), each person turns them on or off
// The owner chooses which calendar trips and birthdays go on (that calendar's people see them;
// "just me" when none) in meta key 'calendar'. Reminders: src/calclock.js. Subscribe links:
// src/calics.js. No cron: occurrences are worked out when read.
import { json, error } from '../../../packages/kit/http.js';
import { access } from './roles.js';
import { cleanEvent, occurrences, occurrence, nextReminder, localDay, validDay, dayDiff, zoned, COLORS, LIMITS, TZ } from './calrules.js';
import { holidaysBetween, termsBetween, addDays } from './holidays.js';
import { followedRange } from './calfollow.js';

export const ORIGIN = 'https://dogear.adrianlam.com';
const CAL_ID = /^[A-Za-z0-9_-]{8,40}$/;
const XREF = /^[A-Za-z0-9_.-]{1,32}$/;
const LAYER_TTL = 5 * 60e3;
const LAYER_WAIT = 6000;

function newId(prefix) {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return prefix + Array.from(crypto.getRandomValues(new Uint8Array(18)), (x) => abc[x % 62]).join('');
}
async function body(req) { try { return await req.json(); } catch { return null; } }
const parse = (s, fallback) => { if (s == null) return fallback; try { return JSON.parse(s); } catch { return fallback; } };
async function timed(p, ms, label) {
  let t;
  try { return await Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`${label} took too long`)), ms); })]); }
  finally { clearTimeout(t); }
}

// ---------- Settings (the owner's) and each person's view ----------
export const DEFAULT_SETTINGS = {
  trips: { on: true, calendar: null, all: true, ids: [] },
  birthdays: { on: true, calendar: null, immediate: true, include: [], exclude: [], years: false },
  parcels: { on: true },
};
const DEFAULT_PREFS = { hidden: [], holidays: true, terms: false };

export async function getSettings(env) {
  const row = await env.DB.prepare(`SELECT value FROM meta WHERE key = 'calendar'`).first();
  const s = parse(row && row.value, {});
  return {
    trips: { ...DEFAULT_SETTINGS.trips, ...(s.trips || {}) },
    birthdays: { ...DEFAULT_SETTINGS.birthdays, ...(s.birthdays || {}) },
    parcels: { ...DEFAULT_SETTINGS.parcels, ...(s.parcels || {}) },
  };
}

function cleanSettings(b, cur, calIds) {
  const list = (v, re, n = 200) => [...new Set((Array.isArray(v) ? v : []).map(String).filter((x) => re.test(x)))].slice(0, n);
  const cal = (v) => (v == null || v === '' ? null : calIds.has(String(v)) ? String(v) : undefined);
  const out = JSON.parse(JSON.stringify(cur));
  if (b.trips && typeof b.trips === 'object') {
    const t = b.trips;
    if ('on' in t) out.trips.on = !!t.on;
    if ('all' in t) out.trips.all = !!t.all;
    if ('ids' in t) out.trips.ids = list(t.ids, /^[A-Za-z0-9_-]{1,60}$/);
    if ('calendar' in t) { const c = cal(t.calendar); if (c === undefined) return { err: 'No such calendar for trips' }; out.trips.calendar = c; }
  }
  if (b.birthdays && typeof b.birthdays === 'object') {
    const t = b.birthdays;
    for (const k of ['on', 'immediate', 'years']) if (k in t) out.birthdays[k] = !!t[k];
    if ('include' in t) out.birthdays.include = list(t.include, XREF);
    if ('exclude' in t) out.birthdays.exclude = list(t.exclude, XREF);
    if ('calendar' in t) { const c = cal(t.calendar); if (c === undefined) return { err: 'No such calendar for birthdays' }; out.birthdays.calendar = c; }
  }
  if (b.parcels && typeof b.parcels === 'object' && 'on' in b.parcels) out.parcels.on = !!b.parcels.on;
  return { settings: out };
}

async function getPrefs(env, userId) {
  const row = await env.DB.prepare('SELECT prefs FROM cal_prefs WHERE user_id = ?').bind(userId).first();
  return { ...DEFAULT_PREFS, ...parse(row && row.prefs, {}) };
}

// ---------- Calendars ----------
// The calendars a person can see, with their role. A person with none of their own gets a
// private "My calendar" on first use.
export async function calendarsFor(env, a) {
  const ids = a.ids;
  const read = async () => (ids.length ? (await env.DB.prepare(`SELECT id, space_id, name, color, pos, created_by, created_at, updated_at FROM calendars
    WHERE space_id IN (${ids.map(() => '?').join(',')}) ORDER BY pos, created_at LIMIT 200`).bind(...ids).all()).results : []);
  let rows = await read();
  if (!rows.some((c) => c.space_id === a.personal)) {
    const t = Date.now();
    await env.DB.prepare(`INSERT INTO calendars (id, space_id, name, color, pos, created_by, created_at, updated_at)
      VALUES (?, ?, 'My calendar', 'purple', 'a', ?, ?, ?) ON CONFLICT(id) DO NOTHING`).bind(`cal-${a.personal}`.slice(0, 40), a.personal, a.user.id, t, t).run();
    rows = await read();
  }
  return rows.map((c) => {
    const s = a.spaces.find((x) => x.id === c.space_id);
    return { ...c, space_name: s ? s.name : '', shared: s ? s.kind === 'shared' : false, role: a.role(c.space_id) };
  });
}

// ---------- Events ----------
// The last day an event is on (for the range read): '9999-12-31' for a repeat with no end.
export function lastDay(e) {
  const rep = e.repeat ? parse(e.repeat, null) : null;
  const len = dayDiff(e.start_day, e.end_day);
  if (!rep) return e.end_day;
  if (rep.until) return addDays(rep.until, len);
  if (rep.count) {
    const days = occurrences({ ...e, skip: '[]' }, e.start_day, addDays(e.start_day, 366 * 100));
    return addDays(days.length ? days[days.length - 1] : e.start_day, len);
  }
  return '9999-12-31';
}

export function eventOut(ev, { mine = false } = {}) {
  return {
    id: ev.id, calendar_id: ev.calendar_id, title: ev.title, notes: ev.notes, place: ev.place,
    all_day: !!ev.all_day, start_day: ev.start_day, end_day: ev.end_day, start_time: ev.start_time, end_time: ev.end_time,
    repeat: parse(ev.repeat, null), skip: parse(ev.skip, []), people: parse(ev.people, []),
    reminders: mine ? parse(ev.reminders, []) : [], created_by: ev.created_by, updated_at: ev.updated_at,
  };
}

async function readEvents(env, calIds, from, to) {
  if (!calIds.length) return [];
  const out = [];
  for (let i = 0; i < calIds.length; i += 50) {
    const part = calIds.slice(i, i + 50);
    const { results } = await env.DB.prepare(`SELECT * FROM events WHERE calendar_id IN (${part.map(() => '?').join(',')})
      AND start_day <= ? AND last_day >= ? ORDER BY start_day LIMIT 3000`).bind(...part, to, from).all();
    out.push(...results);
  }
  return out;
}

// ---------- Layers from the other apps (cached a few minutes per isolate) ----------
const layerCache = new Map();
export function clearLayerCache() { layerCache.clear(); }
async function cachedLayer(key, fn, now = Date.now()) {
  const hit = layerCache.get(key);
  if (hit && now - hit.at < LAYER_TTL) return hit.data;
  const data = await fn();
  layerCache.set(key, { at: now, data });
  if (layerCache.size > 200) layerCache.delete(layerCache.keys().next().value);
  return data;
}

// "2026-12-27T09:00:00+11:00" -> { day, time } in Melbourne.
function melbourne(isoText) {
  const t = Date.parse(isoText || '');
  if (Number.isNaN(t)) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

async function tripItems(env, s, from, to) {
  if (!env.CHOW || typeof env.CHOW.calendar !== 'function') throw new Error('Satchel is not connected (CHOW binding)');
  const r = await cachedLayer(`trips:${from}:${to}`, () => timed(env.CHOW.calendar({ from, to }), LAYER_WAIT, 'Satchel'));
  if (!r || r.ok === false) throw new Error((r && r.error) || 'Satchel did not answer');
  const shown = (id) => s.all || s.ids.includes(id);
  const trips = (r.trips || []).filter((t) => shown(t.id));
  const tripIds = new Set(trips.map((t) => t.id));
  const items = trips.map((t) => ({
    id: `trip:${t.id}`, kind: 'trip', title: t.name, place: t.place || '', day: t.start, end: t.end, all_day: true, url: t.url, trip: t.id,
  }));
  for (const f of r.flights || []) {
    if (f.trip ? !tripIds.has(f.trip) : !s.all) continue;
    const at = melbourne(f.departs);
    items.push({
      id: `flight:${f.id}`, kind: 'flight', title: `${f.flight ? `${f.flight} ` : ''}${f.from || '?'} → ${f.to || '?'}`.trim(),
      day: at ? at.day : f.day, end: at ? at.day : f.day, all_day: !at, start_time: at ? at.time : null, url: f.url, trip: f.trip,
    });
  }
  return items;
}

async function birthdayItems(env, s, from, to, { owner }) {
  if (!env.PEDIGREE || typeof env.PEDIGREE.birthdays !== 'function') throw new Error('Pedigree is not connected (PEDIGREE binding)');
  const key = `bdays:${s.immediate}:${s.include.join(',')}:${s.exclude.join(',')}`;
  const r = await cachedLayer(key, () => timed(env.PEDIGREE.birthdays({ immediate: s.immediate, include: s.include, exclude: s.exclude }), LAYER_WAIT, 'Pedigree'));
  const items = [];
  const showYear = owner || s.years;
  for (const p of (r && r.people) || []) {
    for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
      let m = p.month; let d = p.day;
      const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      if (m === 2 && d === 29 && !leap) d = 28;
      const day = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (day < from || day > to) continue;
      const age = p.year && showYear ? y - p.year : null;
      const who = p.given || p.name;
      items.push({
        id: `bday:${p.xref}:${y}`, kind: 'birthday', title: age != null && age > 0 ? `${who} turns ${age}` : `${who}'s birthday`,
        day, end: day, all_day: true, person: p.xref, name: p.name, url: owner ? p.url : null,
      });
    }
  }
  return items;
}

async function parcelItems(env, from, to) {
  if (!env.PAWS) throw new Error('Paws is not connected (PAWS binding)');
  const r = await cachedLayer('parcels', async () => {
    const res = await timed(env.PAWS.fetch(new Request('https://paws.internal/parcels/summary')), LAYER_WAIT, 'Paws');
    if (!res.ok) throw new Error(`Paws answered ${res.status}`);
    return res.json();
  });
  const items = [];
  for (const p of (r && r.parcels) || []) {
    if (p.status === 'delivered' || !p.eta) continue;
    const day = String(p.eta).slice(0, 10);
    if (!validDay(day) || day < from || day > to) continue;
    items.push({ id: `parcel:${p.id}`, kind: 'parcel', title: p.name || p.number, sub: p.status_label || '', day, end: day, all_day: true, url: p.url || null });
  }
  return items;
}

// Every item between from and to that this person may see. -> { calendars, items, errors, ... }
export async function calendarRange(env, ctx, from, to, { layers = true } = {}) {
  const a = await access(env, ctx);
  const owner = a.user.owner;
  const [cals, prefs, settings] = await Promise.all([calendarsFor(env, a), getPrefs(env, a.user.id), getSettings(env)]);
  const byId = new Map(cals.map((c) => [c.id, c]));
  const hidden = new Set(prefs.hidden);
  const items = [];
  for (const ev of await readEvents(env, cals.map((c) => c.id), from, to)) {
    const c = byId.get(ev.calendar_id);
    const mine = ev.created_by === a.user.id;
    const out = eventOut(ev, { mine });
    for (const d of occurrences(ev, from, to)) {
      const o = occurrence(ev, d);
      items.push({
        ...out, id: `${ev.id}:${d}`, event_id: ev.id, kind: 'event', day: o.day, end: o.end, color: c.color,
        editable: a.can(c.space_id, 'editor'),
      });
    }
  }
  const followed = await followedRange(env, ctx, a, from, to);
  items.push(...followed.items);
  // A layer is seen by whoever can see the calendar it is put on (only the owner when none).
  const sees = (calId) => (calId ? byId.has(calId) : owner);
  const errors = [];
  const tasks = [];
  if (layers) {
    if (settings.trips.on && sees(settings.trips.calendar)) tasks.push(['trips', tripItems(env, settings.trips, from, to)]);
    if (settings.birthdays.on && sees(settings.birthdays.calendar)) tasks.push(['birthdays', birthdayItems(env, settings.birthdays, from, to, { owner })]);
    if (owner && settings.parcels.on) tasks.push(['parcels', parcelItems(env, from, to)]);
  }
  for (const [layer, p] of tasks) {
    try {
      const list = await p;
      if (!hidden.has(`layer:${layer}`)) items.push(...list.map((x) => ({ ...x, layer })));
    } catch (err) {
      errors.push({ layer, error: String(err && err.message || err).slice(0, 200) });
    }
  }
  if (prefs.holidays) for (const h of holidaysBetween(from, to)) items.push({ id: `hol:${h.day}:${h.name}`, kind: 'holiday', title: h.name, day: h.day, end: h.day, all_day: true, expected: !!h.expected, layer: 'holidays' });
  const terms = termsBetween(addDays(from, -366), addDays(to, 730));
  if (prefs.terms) {
    for (const t of terms) {
      if (t.start >= from && t.start <= to) items.push({ id: `term:${t.year}:${t.term}:start`, kind: 'term', title: `Term ${t.term} starts`, day: t.start, end: t.start, all_day: true, layer: 'terms' });
      if (t.end >= from && t.end <= to) items.push({ id: `term:${t.year}:${t.term}:end`, kind: 'term', title: `Term ${t.term} ends`, day: t.end, end: t.end, all_day: true, layer: 'terms' });
    }
  }
  const visible = items.filter((x) => x.kind !== 'event' || !hidden.has(x.calendar_id));
  visible.sort((x, y) => x.day.localeCompare(y.day) || (y.all_day ? 1 : 0) - (x.all_day ? 1 : 0) || String(x.start_time || '').localeCompare(String(y.start_time || '')) || x.title.localeCompare(y.title));
  return {
    from, to, today: localDay(), user: { id: a.user.id, owner, name: a.user.name || (owner ? 'Adrian' : '') },
    calendars: cals, follows: followed.follows, spaces: a.spaces.filter((s) => a.can(s.id, 'editor')).map((s) => ({ id: s.id, name: s.name, kind: s.kind })),
    items: visible, errors, prefs, terms: terms.map(({ year, term, start, end }) => ({ year, term, start, end })),
    layers: {
      trips: { on: settings.trips.on, calendar: settings.trips.calendar, visible: sees(settings.trips.calendar) },
      birthdays: { on: settings.birthdays.on, calendar: settings.birthdays.calendar, visible: sees(settings.birthdays.calendar) },
      parcels: { on: settings.parcels.on, visible: owner },
    },
    ...(owner ? { settings } : {}),
  };
}

function rangeOf(url) {
  const today = localDay();
  const from = url.searchParams.get('from') || today;
  const to = url.searchParams.get('to') || addDays(from, 41);
  if (!validDay(from) || !validDay(to) || to < from) return { err: 'from and to must be dates (YYYY-MM-DD), from first' };
  if (dayDiff(from, to) > LIMITS.range) return { err: `Ask for at most ${LIMITS.range} days at a time` };
  return { from, to };
}

// The next seven days, for Dogear Home, the iPhone widget and the dashboard card.
export async function weekAhead(env, ctx, { days = 7 } = {}) {
  const from = localDay();
  const to = addDays(from, days - 1);
  const r = await calendarRange(env, ctx, from, to);
  const list = r.items;
  const out = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(from, i);
    // Items on that day; on the first day also longer ones already under way (a trip).
    const shown = list.filter((x) => x.day === day || (i === 0 && x.day < day && x.end >= day && x.kind !== 'term'));
    if (shown.length) out.push({ day, items: shown.slice(0, 8).map((x) => ({ id: x.id, kind: x.kind, title: x.title, all_day: !!x.all_day, start_time: x.start_time || null, end: x.end, color: x.color || null, place: x.place || '' })) });
  }
  return { today: from, days: out, errors: r.errors, url: `${ORIGIN}/#/calendar` };
}

// The dashboard (adrianlam.com) reads the owner's week from the shared HOME KV namespace
// (key cal:week), so it never calls Dogear. Written only when it changed.
export async function publishWeek(env, week) {
  if (!env.HOME || typeof env.HOME.put !== 'function') return false;
  const body = JSON.stringify({ today: week.today, days: week.days, url: week.url });
  const old = await env.HOME.get('cal:week');
  let same = false;
  try { same = old && JSON.stringify((({ today, days, url }) => ({ today, days, url }))(JSON.parse(old))) === body; } catch { same = false; }
  if (same) return false;
  await env.HOME.put('cal:week', JSON.stringify({ ...JSON.parse(body), updated: new Date().toISOString() }), { expirationTtl: 3 * 86400 });
  return true;
}

function kickClock(env, ctx) {
  if (!env.CAL_CLOCK) return;
  const k = env.CAL_CLOCK.get(env.CAL_CLOCK.idFromName('main')).fetch('https://clock/kick', { method: 'POST' }).catch((err) => console.error('calendar clock', err));
  if (ctx && ctx.waitUntil) ctx.waitUntil(k);
}

// After the owner changes something: refresh the dashboard's copy of the week.
function refreshWeek(env, ctx, a) {
  if (!a.user.owner || !env.HOME || typeof env.HOME.put !== 'function') return;
  const p = weekAhead(env, { ...ctx, _access: a }).then((w) => publishWeek(env, w)).catch((err) => console.error('calendar week', err));
  if (ctx && ctx.waitUntil) ctx.waitUntil(p);
}

async function eventFor(env, a, id, need) {
  const ev = await env.DB.prepare('SELECT e.*, c.space_id FROM events e JOIN calendars c ON c.id = e.calendar_id WHERE e.id = ?').bind(id).first();
  if (!ev || !a.role(ev.space_id)) return { err: error(404, 'not_found', 'No such event') };
  if (!a.can(ev.space_id, need)) return { err: error(403, 'read_only', 'You can only look at this calendar') };
  return { ev };
}

async function calendarFor(env, a, id, need) {
  if (!CAL_ID.test(String(id || ''))) return { err: error(400, 'bad_request', 'Pick a calendar') };
  const c = await env.DB.prepare('SELECT * FROM calendars WHERE id = ?').bind(String(id)).first();
  if (!c || !a.role(c.space_id)) return { err: error(404, 'not_found', 'No such calendar') };
  if (!a.can(c.space_id, need)) return { err: error(403, 'read_only', 'You can only look at this calendar') };
  return { c };
}

async function insertEvent(env, a, calId, e, id = newId('ev-')) {
  const t = Date.now();
  if (!a.user.owner) e.reminders = '[]'; // reminders go to Adrian's phone and browsers only
  const row = { ...e, last_day: lastDay(e) };
  const next = nextReminder(row, t);
  await env.DB.prepare(`INSERT INTO events (id, calendar_id, title, notes, place, all_day, start_day, end_day, start_time, end_time,
    repeat, last_day, skip, people, reminders, next_remind_at, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, calId, e.title, e.notes, e.place, e.all_day, e.start_day, e.end_day,
    e.start_time, e.end_time, e.repeat, row.last_day, e.skip, e.people, e.reminders, next, a.user.id, t, t).run();
  return id;
}

async function updateEvent(env, a, ev, e, calId = ev.calendar_id) {
  const t = Date.now();
  if (ev.created_by !== a.user.id || !a.user.owner) e.reminders = ev.reminders;
  const row = { ...e, last_day: lastDay(e) };
  const next = nextReminder(row, t);
  await env.DB.prepare(`UPDATE events SET calendar_id = ?, title = ?, notes = ?, place = ?, all_day = ?, start_day = ?, end_day = ?, start_time = ?, end_time = ?,
    repeat = ?, last_day = ?, skip = ?, people = ?, reminders = ?, next_remind_at = ?, updated_at = ? WHERE id = ?`).bind(calId, e.title, e.notes, e.place, e.all_day,
    e.start_day, e.end_day, e.start_time, e.end_time, e.repeat, row.last_day, e.skip, e.people, e.reminders, next, t, ev.id).run();
}

async function oneEvent(env, a, id) {
  const ev = await env.DB.prepare('SELECT * FROM events WHERE id = ?').bind(id).first();
  return ev ? eventOut(ev, { mine: ev.created_by === a.user.id }) : null;
}

const done = (env, ctx, a) => { kickClock(env, ctx); refreshWeek(env, ctx, a); };

// Saves a cleaned event on a calendar the person may edit (the caller checks that).
export async function createEvent(env, ctx, a, calId, e) {
  const id = await insertEvent(env, a, calId, e);
  done(env, ctx, a);
  return oneEvent(env, a, id);
}

// Adds many events at once (a file the page has read: public/assets/icsread.js). Each has a key
// from the file, and its id is made from that, so importing the same file again adds only what
// is missing. One statement whatever the number of events. -> the ids added
async function importEvents(env, a, calId, list) {
  const t = Date.now();
  const rows = [];
  for (const { key, e } of list) {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${calId}|${key}`));
    rows.push({ ...e, id: `im-${[...new Uint8Array(hash)].slice(0, 15).map((x) => x.toString(16).padStart(2, '0')).join('')}`, last_day: lastDay(e) });
  }
  const cols = ['id', 'title', 'notes', 'place', 'all_day', 'start_day', 'end_day', 'start_time', 'end_time', 'repeat', 'last_day', 'skip', 'people', 'reminders'];
  const { results } = await env.DB.prepare(`INSERT INTO events (${cols.join(', ')}, calendar_id, created_by, created_at, updated_at)
    SELECT ${cols.map((c) => `json_extract(value, '$.${c}')`).join(', ')}, ?, ?, ?, ? FROM json_each(?) WHERE true
    ON CONFLICT(id) DO NOTHING RETURNING id`).bind(calId, a.user.id, t, t, JSON.stringify(rows)).all();
  return results.map((r) => r.id);
}
const IMPORT_MAX = 100; // events in one request; the page sends a long file in parts

export const calendarRoutes = {
  // { calendar_id, events: [{ key, ...an event }] } -> { added: [ids], already, skipped }
  'POST /api/v1/calendar/import': async (req, env, ctx) => {
    const a = await access(env, ctx);
    const b = await body(req);
    const { c, err } = await calendarFor(env, a, b && b.calendar_id, 'editor');
    if (err) return err;
    if (!Array.isArray(b.events) || !b.events.length || b.events.length > IMPORT_MAX) return error(400, 'bad_request', `Send 1 to ${IMPORT_MAX} events`);
    const good = new Map(); let skipped = 0;
    for (const x of b.events) {
      const r = cleanEvent(x);
      if (r.err || !x.key || good.has(String(x.key))) { skipped++; continue; }
      r.e.reminders = '[]';
      good.set(String(x.key), { key: String(x.key), e: r.e });
    }
    const added = good.size ? await importEvents(env, a, c.id, [...good.values()]) : [];
    if (b.last !== false) refreshWeek(env, ctx, a);
    return json({ added, already: good.size - added.length, skipped });
  },

  // Takes an import back: { calendar_id, ids } from above.
  'POST /api/v1/calendar/import/undo': async (req, env, ctx) => {
    const a = await access(env, ctx);
    const b = await body(req);
    const { c, err } = await calendarFor(env, a, b && b.calendar_id, 'editor');
    if (err) return err;
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter((x) => /^im-[0-9a-f]{30}$/.test(x)).slice(0, 5000);
    const r = await env.DB.prepare('DELETE FROM events WHERE calendar_id = ? AND created_by = ? AND id IN (SELECT value FROM json_each(?))').bind(c.id, a.user.id, JSON.stringify(ids)).run();
    done(env, ctx, a);
    return json({ removed: r.meta.changes });
  },

  // ?from=&to= (at most 120 days) -> everything this person can see.
  'GET /api/v1/calendar': async (req, env, ctx, p, url) => {
    const r = rangeOf(url);
    if (r.err) return error(400, 'bad_request', r.err);
    return json(await calendarRange(env, ctx, r.from, r.to));
  },

  'GET /api/v1/calendar/week': async (req, env, ctx) => {
    const a = await access(env, ctx);
    const w = await weekAhead(env, { ...ctx, _access: a });
    if (a.user.owner) {
      const pub = publishWeek(env, w).catch((err) => console.error('calendar week', err));
      if (ctx && ctx.waitUntil) ctx.waitUntil(pub); else await pub;
    }
    return json(w);
  },

  // ---- calendars ----
  'POST /api/v1/calendar/calendars': async (req, env, ctx) => {
    const a = await access(env, ctx);
    const b = await body(req) || {};
    const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) return error(400, 'bad_request', 'A calendar needs a name');
    const space = String(b.space_id || a.personal);
    if (!a.role(space)) return error(404, 'not_found', 'No such space');
    if (!a.can(space, 'editor')) return error(403, 'read_only', 'You can only look at that space');
    const { n } = await env.DB.prepare(`SELECT COUNT(*) AS n FROM calendars WHERE space_id IN (${a.ids.map(() => '?').join(',')})`).bind(...a.ids).first();
    if (n >= LIMITS.calendars) return error(507, 'full', `Up to ${LIMITS.calendars} calendars`);
    const color = COLORS.includes(b.color) ? b.color : 'blue';
    const id = newId('cal-');
    const t = Date.now();
    await env.DB.prepare(`INSERT INTO calendars (id, space_id, name, color, pos, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'm', ?, ?, ?)`)
      .bind(id, space, name, color, a.user.id, t, t).run();
    const cal = await env.DB.prepare('SELECT * FROM calendars WHERE id = ?').bind(id).first();
    return json({ calendar: { ...cal, role: a.role(space) } }, { status: 201 });
  },

  'PATCH /api/v1/calendar/calendars/:id': async (req, env, ctx, { id }) => {
    const a = await access(env, ctx);
    const { c, err } = await calendarFor(env, a, id, 'editor');
    if (err) return err;
    const b = await body(req) || {};
    const name = 'name' in b ? String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60) : c.name;
    if (!name) return error(400, 'bad_request', 'A calendar needs a name');
    const color = 'color' in b ? (COLORS.includes(b.color) ? b.color : c.color) : c.color;
    const pos = /^[0-9A-Za-z]{1,64}$/.test(String(b.pos || '')) ? String(b.pos) : c.pos;
    await env.DB.prepare('UPDATE calendars SET name = ?, color = ?, pos = ?, updated_at = ? WHERE id = ?').bind(name, color, pos, Date.now(), c.id).run();
    return json({ calendar: { ...c, name, color, pos, role: a.role(c.space_id) } });
  },

  // Deletes the calendar and its events. Space owners only (and never someone's last private one).
  'DELETE /api/v1/calendar/calendars/:id': async (req, env, ctx, { id }) => {
    const a = await access(env, ctx);
    const { c, err } = await calendarFor(env, a, id, 'owner');
    if (err) return err;
    if (c.space_id === a.personal) {
      const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM calendars WHERE space_id = ?').bind(a.personal).first();
      if (n <= 1) return error(409, 'last_calendar', 'Keep at least one private calendar');
    }
    await env.DB.batch([
      env.DB.prepare('DELETE FROM events WHERE calendar_id = ?').bind(c.id),
      env.DB.prepare('DELETE FROM calendars WHERE id = ?').bind(c.id),
    ]);
    // Trips or birthdays on it go back to "just me".
    if (a.user.owner) {
      const s = await getSettings(env);
      let changed = false;
      for (const k of ['trips', 'birthdays']) if (s[k].calendar === c.id) { s[k].calendar = null; changed = true; }
      if (changed) await env.DB.prepare(`INSERT INTO meta (key, value) VALUES ('calendar', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(JSON.stringify(s)).run();
    }
    done(env, ctx, a);
    return json({ ok: true });
  },

  // ---- events ----
  'POST /api/v1/calendar/events': async (req, env, ctx) => {
    const a = await access(env, ctx);
    const b = await body(req);
    const { c, err } = await calendarFor(env, a, b && b.calendar_id, 'editor');
    if (err) return err;
    const r = cleanEvent(b);
    if (r.err) return error(400, 'bad_request', r.err);
    return json({ event: await createEvent(env, ctx, a, c.id, r.e) }, { status: 201 });
  },

  'GET /api/v1/calendar/events/:id': async (req, env, ctx, { id }) => {
    const a = await access(env, ctx);
    const { err } = await eventFor(env, a, id, 'viewer');
    if (err) return err;
    return json({ event: await oneEvent(env, a, id) });
  },

  // Changes. With "day" (an occurrence of a repeating event) and scope:
  //   'one'        only that day: it is skipped in the series and becomes an event of its own
  //   'following'  that day and after: the series ends the day before, a new one starts there
  //   (none/'all') the whole series
  'PATCH /api/v1/calendar/events/:id': async (req, env, ctx, { id }) => {
    const a = await access(env, ctx);
    const { ev, err } = await eventFor(env, a, id, 'editor');
    if (err) return err;
    const b = await body(req);
    if (!b || typeof b !== 'object') return error(400, 'bad_request', 'Send a JSON object');
    let calId = ev.calendar_id;
    if (b.calendar_id && b.calendar_id !== ev.calendar_id) {
      const t = await calendarFor(env, a, b.calendar_id, 'editor');
      if (t.err) return t.err;
      calId = t.c.id;
    }
    const scope = b.scope || 'all';
    if (ev.repeat && b.day && scope !== 'all') {
      if (!validDay(b.day) || !occurrences(ev, b.day, b.day).includes(b.day)) return error(400, 'bad_request', 'That day is not in this series');
      const len = dayDiff(ev.start_day, ev.end_day);
      const changes = { ...b };
      delete changes.scope; delete changes.day; delete changes.calendar_id;
      if (scope === 'one') {
        const single = cleanEvent({ ...changes, repeat: null, skip: [] }, { ...ev, start_day: b.day, end_day: addDays(b.day, len), repeat: null });
        if (single.err) return error(400, 'bad_request', single.err);
        const skip = [...new Set([...parse(ev.skip, []), b.day])];
        const orig = cleanEvent({ skip }, ev);
        await updateEvent(env, a, ev, orig.e);
        const newId2 = await insertEvent(env, a, calId, single.e);
        done(env, ctx, a);
        return json({ event: await oneEvent(env, a, newId2), series: await oneEvent(env, a, ev.id) });
      }
      if (scope === 'following') {
        if (b.day === ev.start_day) { /* same as the whole series */ } else {
          const rep = parse(ev.repeat, {});
          // "10 times": the new series gets the times that are left.
          const left = rep.count ? rep.count - occurrences({ ...ev, skip: '[]' }, ev.start_day, addDays(b.day, -1)).length : undefined;
          const repeat = 'repeat' in changes ? changes.repeat && { ...changes.repeat, ...(rep.count && Number(changes.repeat.count) === rep.count ? { count: left } : {}) } : { ...rep, count: left };
          const next = cleanEvent({ ...changes, start_day: changes.start_day || b.day, end_day: changes.end_day || addDays(b.day, len), repeat, skip: parse(ev.skip, []).filter((d) => d >= b.day) }, ev);
          if (next.err) return error(400, 'bad_request', next.err);
          const ended = cleanEvent({ repeat: { ...rep, until: addDays(b.day, -1), count: undefined }, skip: parse(ev.skip, []).filter((d) => d < b.day) }, ev);
          if (ended.err) return error(400, 'bad_request', ended.err);
          await updateEvent(env, a, ev, ended.e);
          const newId2 = await insertEvent(env, a, calId, next.e);
          done(env, ctx, a);
          return json({ event: await oneEvent(env, a, newId2), series: await oneEvent(env, a, ev.id) });
        }
      }
    }
    const changes = { ...b };
    delete changes.scope; delete changes.day; delete changes.calendar_id;
    const r = cleanEvent(changes, ev);
    if (r.err) return error(400, 'bad_request', r.err);
    await updateEvent(env, a, ev, r.e, calId);
    done(env, ctx, a);
    return json({ event: await oneEvent(env, a, ev.id) });
  },

  // ?day=&scope=one|following|all (default all).
  'DELETE /api/v1/calendar/events/:id': async (req, env, ctx, { id }, url) => {
    const a = await access(env, ctx);
    const { ev, err } = await eventFor(env, a, id, 'editor');
    if (err) return err;
    const day = url.searchParams.get('day');
    const scope = url.searchParams.get('scope') || 'all';
    if (ev.repeat && day && validDay(day) && scope !== 'all' && day > ev.start_day) {
      const rep = parse(ev.repeat, {});
      const r = scope === 'one'
        ? cleanEvent({ skip: [...new Set([...parse(ev.skip, []), day])] }, ev)
        : cleanEvent({ repeat: { ...rep, until: addDays(day, -1), count: undefined } }, ev);
      if (r.err) return error(400, 'bad_request', r.err);
      await updateEvent(env, a, ev, r.e);
      done(env, ctx, a);
      return json({ ok: true, series: await oneEvent(env, a, ev.id) });
    }
    if (ev.repeat && day && scope === 'one' && day === ev.start_day) {
      const r = cleanEvent({ skip: [...new Set([...parse(ev.skip, []), day])] }, ev);
      await updateEvent(env, a, ev, r.e);
      done(env, ctx, a);
      return json({ ok: true, series: await oneEvent(env, a, ev.id) });
    }
    await env.DB.prepare('DELETE FROM events WHERE id = ?').bind(ev.id).run();
    done(env, ctx, a);
    return json({ ok: true });
  },

  // ---- each person's view ----
  'PUT /api/v1/calendar/prefs': async (req, env, ctx) => {
    const a = await access(env, ctx);
    const b = await body(req) || {};
    const cur = await getPrefs(env, a.user.id);
    const prefs = {
      hidden: 'hidden' in b ? [...new Set((Array.isArray(b.hidden) ? b.hidden : []).map(String).filter((x) => /^[A-Za-z0-9_:-]{1,60}$/.test(x)))].slice(0, 60) : cur.hidden,
      holidays: 'holidays' in b ? !!b.holidays : cur.holidays,
      terms: 'terms' in b ? !!b.terms : cur.terms,
    };
    await env.DB.prepare(`INSERT INTO cal_prefs (user_id, prefs, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET prefs = excluded.prefs, updated_at = excluded.updated_at`).bind(a.user.id, JSON.stringify(prefs), Date.now()).run();
    return json({ prefs });
  },

  // ---- the owner's choices for the other apps' layers ----
  'GET /api/v1/calendar/settings': async (req, env, ctx) => {
    const a = await access(env, ctx);
    if (!a.user.owner) return error(403, 'owner_only', 'Only Adrian can change this');
    return json({ settings: await getSettings(env) });
  },
  'PUT /api/v1/calendar/settings': async (req, env, ctx) => {
    const a = await access(env, ctx);
    if (!a.user.owner) return error(403, 'owner_only', 'Only Adrian can change this');
    const b = await body(req);
    if (!b || typeof b !== 'object') return error(400, 'bad_request', 'Send a JSON object');
    const cals = await calendarsFor(env, a);
    const r = cleanSettings(b, await getSettings(env), new Set(cals.map((c) => c.id)));
    if (r.err) return error(400, 'bad_request', r.err);
    await env.DB.prepare(`INSERT INTO meta (key, value) VALUES ('calendar', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(JSON.stringify(r.settings)).run();
    clearLayerCache();
    refreshWeek(env, ctx, a);
    return json({ settings: r.settings });
  },
  // Pedigree people for picking birthdays: ?q= (empty: immediate family).
  'GET /api/v1/calendar/people': async (req, env, ctx, p, url) => {
    const a = await access(env, ctx);
    if (!a.user.owner) return error(403, 'owner_only', 'Only Adrian can change this');
    if (!env.PEDIGREE || typeof env.PEDIGREE.people !== 'function') return error(503, 'not_set_up', 'Pedigree is not connected yet');
    try {
      const s = (await getSettings(env)).birthdays;
      const [found, chosen] = await Promise.all([
        timed(env.PEDIGREE.people({ q: url.searchParams.get('q') || '', limit: 20 }), LAYER_WAIT, 'Pedigree'),
        timed(env.PEDIGREE.birthdays({ immediate: s.immediate, include: s.include, exclude: [] }), LAYER_WAIT, 'Pedigree'),
      ]);
      return json({ people: found.people || [], chosen: (chosen.people || []).map((x) => ({ xref: x.xref, name: x.name, month: x.month, day: x.day, immediate: x.immediate })), home: chosen.home || null });
    } catch (err) {
      return error(502, 'pedigree_unavailable', String(err && err.message || err).slice(0, 200));
    }
  },
  // Satchel trips coming up (and the last month's), for choosing which ones others see.
  'GET /api/v1/calendar/trips': async (req, env, ctx) => {
    const a = await access(env, ctx);
    if (!a.user.owner) return error(403, 'owner_only', 'Only Adrian can change this');
    if (!env.CHOW || typeof env.CHOW.calendar !== 'function') return error(503, 'not_set_up', 'Satchel is not connected yet');
    const from = addDays(localDay(), -31);
    try {
      const r = await timed(env.CHOW.calendar({ from, to: addDays(from, 399) }), LAYER_WAIT, 'Satchel');
      if (!r || r.ok === false) return error(502, 'satchel_unavailable', (r && r.error) || 'Satchel did not answer');
      return json({ trips: r.trips || [] });
    } catch (err) {
      return error(502, 'satchel_unavailable', String(err && err.message || err).slice(0, 200));
    }
  },
};

export { zoned };
