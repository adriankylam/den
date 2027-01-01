// Adding calendar events from other apps (Home Assistant), in plain fields:
//   { title, date, time?, end_date?, end_time?, place?, notes?, reminders?, calendar? }
// Mounted at POST /api/v1/quick/events; a key made for the calendar reaches it as
// POST /api/ext/v1/events and reaches nothing else (see handleExt in worker.js). Add only:
// it can't read, change or delete what is in the calendar. Days and times are Melbourne's.
import { json, error } from '../../../packages/kit/http.js';
import { access } from './roles.js';
import { calendarsFor, createEvent, ORIGIN } from './calendar.js';
import { cleanEvent, localDay } from './calrules.js';
import { addDays } from './holidays.js';

// Home Assistant's form sends times as HH:MM:SS and leaves empty fields as "" (or "None").
const blank = (v) => v == null || v === '' || v === 'None';
const text = (v) => (blank(v) ? '' : String(v));
function day(v, today) {
  if (blank(v)) return null;
  if (v === 'today') return today;
  if (v === 'tomorrow') return addDays(today, 1);
  return String(v);
}
const time = (v) => (blank(v) ? null : String(v).replace(/^(\d\d:\d\d):\d\d$/, '$1'));

// Plain fields -> the calendar's own, or { err }.
export function eventFields(b, today = localDay()) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return { err: 'Send a JSON object, like { "title": "Dentist", "date": "2027-01-20", "time": "15:30" }' };
  const start = day(b.date, today);
  if (!start) return { err: 'An event needs a date (YYYY-MM-DD, today or tomorrow)' };
  const from = time(b.time);
  const to = time(b.end_time);
  if (to && !from) return { err: 'end_time needs a time as well' };
  let end = day(b.end_date, today);
  // 20:00 to 01:00 with no end date finishes the next day.
  if (!end) end = from && to && to < from ? addDays(start, 1) : start;
  const r = cleanEvent({
    title: text(b.title), notes: text(b.notes), place: text(b.place), start_day: start, end_day: end,
    all_day: !from, start_time: from, end_time: to, reminders: Array.isArray(b.reminders) ? b.reminders : [],
  });
  if (!r.err) return r;
  return { err: r.err.replace('start_day', 'date').replace('end_day', 'end_date').replace('start_time', 'time') };
}

// The calendar named (or given by id). With no name: the only one there is.
function pick(cals, want) {
  const names = cals.map((c) => c.name).join(', ');
  if (blank(want)) return cals.length === 1 ? { c: cals[0] } : { err: `Say which calendar: ${names}` };
  const w = String(want).trim().toLowerCase();
  const hits = cals.filter((c) => c.id === want || c.name.toLowerCase() === w);
  if (hits.length === 1) return { c: hits[0] };
  return { err: hits.length ? `More than one calendar is called "${hits[0].name}". Rename one in Dogear.` : `No calendar called "${String(want).slice(0, 60)}". There is: ${names}` };
}

export const eventApiRoutes = {
  'POST /api/v1/quick/events': async (req, env, ctx) => {
    let b;
    try { b = await req.json(); } catch { return error(400, 'bad_request', 'Send JSON, like { "title": "Dentist", "date": "2027-01-20", "time": "15:30" }'); }
    const f = eventFields(b);
    if (f.err) return error(400, 'bad_request', f.err);
    const a = await access(env, ctx);
    const { c, err } = pick((await calendarsFor(env, a)).filter((x) => a.can(x.space_id, 'editor')), b.calendar);
    if (err) return error(400, 'bad_request', err);
    const ev = await createEvent(env, ctx, a, c.id, f.e);
    return json({
      event: {
        id: ev.id, title: ev.title, date: ev.start_day, time: ev.start_time, end_date: ev.end_day, end_time: ev.end_time, place: ev.place,
      },
      calendar: c.name, url: `${ORIGIN}/#/calendar`,
    }, { status: 201 });
  },
};
