// The family calendar's date rules, with no database or network: cleaning an event, repeats
// (occurrences between two days), Melbourne local time to UTC, and reminder times.
// All days are "YYYY-MM-DD" and times "HH:MM", in Melbourne (Australia/Melbourne).
import { addDays } from './holidays.js';

export const TZ = 'Australia/Melbourne';
export const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const FREQS = ['daily', 'weekly', 'monthly', 'yearly'];
export const COLORS = ['blue', 'purple', 'teal', 'green', 'orange', 'red', 'pink', 'grey'];
export const LIMITS = { title: 200, notes: 4000, place: 200, people: 20, reminders: 5, skip: 200, range: 120, calendars: 30 };
const MAX_STEPS = 6000; // a daily repeat that started 16 years ago

export const validDay = (d) => typeof d === 'string' && DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
export const dayDiff = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400e3);
const weekday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();

// "YYYY-MM-DD" + "HH:MM" in Melbourne -> epoch ms (daylight saving included).
export function zoned(d, hm = '00:00', zone = TZ) {
  const guess = Date.parse(`${d}T${hm}:00Z`);
  const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  const asLocal = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  return guess - (asLocal - guess);
}

// Today in Melbourne.
export function localDay(now = Date.now(), zone = TZ) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
}

const str = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// Body -> clean columns, or { err }. cur: the stored row when editing (missing fields keep it).
export function cleanEvent(b, cur = {}) {
  if (!b || typeof b !== 'object') return { err: 'Send a JSON object' };
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
  const e = {};
  e.title = has('title') ? str(b.title, LIMITS.title) : cur.title;
  if (!e.title) return { err: 'An event needs a title' };
  e.notes = has('notes') ? String(b.notes ?? '').slice(0, LIMITS.notes) : (cur.notes || '');
  e.place = has('place') ? str(b.place, LIMITS.place) : (cur.place || '');
  e.start_day = has('start_day') ? b.start_day : cur.start_day;
  if (!validDay(e.start_day)) return { err: 'start_day must be a date (YYYY-MM-DD)' };
  e.end_day = has('end_day') ? (b.end_day || e.start_day) : (cur.end_day || e.start_day);
  if (!validDay(e.end_day) || e.end_day < e.start_day) return { err: 'end_day must be a date on or after start_day' };
  if (dayDiff(e.start_day, e.end_day) > 366) return { err: 'An event can last at most a year' };
  e.all_day = has('all_day') ? (b.all_day ? 1 : 0) : (cur.all_day ?? 1);
  e.start_time = has('start_time') ? (b.start_time || null) : (cur.start_time ?? null);
  e.end_time = has('end_time') ? (b.end_time || null) : (cur.end_time ?? null);
  if (e.all_day) { e.start_time = null; e.end_time = null; } else {
    if (!TIME.test(e.start_time || '')) return { err: 'A timed event needs start_time (HH:MM)' };
    if (e.end_time && !TIME.test(e.end_time)) return { err: 'end_time must be HH:MM' };
    if (e.end_time && e.start_day === e.end_day && e.end_time < e.start_time) return { err: 'The event ends before it starts' };
  }
  // repeat: null or { freq, interval, days: [0-6] (weekly), until: day | null, count: n | null }
  const r = has('repeat') ? b.repeat : (cur.repeat ? JSON.parse(cur.repeat) : null);
  if (r) {
    if (!FREQS.includes(r.freq)) return { err: `repeat.freq must be one of ${FREQS.join(', ')}` };
    const rep = { freq: r.freq, interval: Math.min(Math.max(Math.round(Number(r.interval) || 1), 1), 99) };
    if (r.freq === 'weekly') {
      const days = [...new Set((Array.isArray(r.days) ? r.days : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
      rep.days = days.length ? days : [weekday(e.start_day)];
    }
    if (r.until) { if (!validDay(r.until) || r.until < e.start_day) return { err: 'repeat.until must be a date on or after the start' }; rep.until = r.until; }
    if (r.count) rep.count = Math.min(Math.max(Math.round(Number(r.count)), 1), 999);
    e.repeat = JSON.stringify(rep);
  } else e.repeat = null;
  const skip = has('skip') ? b.skip : (cur.skip ? JSON.parse(cur.skip) : []);
  e.skip = JSON.stringify([...new Set((Array.isArray(skip) ? skip : []).filter(validDay))].sort().slice(-LIMITS.skip));
  const people = has('people') ? b.people : (cur.people ? JSON.parse(cur.people) : []);
  e.people = JSON.stringify((Array.isArray(people) ? people : []).map((p) => str(p, 60)).filter(Boolean).slice(0, LIMITS.people));
  const rem = has('reminders') ? b.reminders : (cur.reminders ? JSON.parse(cur.reminders) : []);
  e.reminders = JSON.stringify([...new Set((Array.isArray(rem) ? rem : []).map((m) => Math.round(Number(m))).filter((m) => Number.isFinite(m) && m >= 0 && m <= 60 * 24 * 28))].sort((a, b2) => a - b2).slice(0, LIMITS.reminders));
  return { e };
}

// Occurrence start days of an event, between from and to (inclusive), as start days. Takes the
// event's length into account: an occurrence that started before `from` but is still on counts.
export function occurrences(ev, from, to) {
  const len = dayDiff(ev.start_day, ev.end_day || ev.start_day);
  const lo = addDays(from, -len);
  const skip = new Set(ev.skip ? (typeof ev.skip === 'string' ? JSON.parse(ev.skip) : ev.skip) : []);
  const rep = ev.repeat ? (typeof ev.repeat === 'string' ? JSON.parse(ev.repeat) : ev.repeat) : null;
  const out = [];
  if (!rep) {
    if (ev.start_day <= to && ev.start_day >= lo && !skip.has(ev.start_day)) out.push(ev.start_day);
    return out;
  }
  const until = rep.until && rep.until < to ? rep.until : to;
  let n = 0; // occurrences so far (for count)
  const take = (d) => {
    n++;
    if (rep.count && n > rep.count) return false;
    if (d >= lo && d <= until && !skip.has(d)) out.push(d);
    return true;
  };
  const [y0, m0, d0] = ev.start_day.split('-').map(Number);
  const step = rep.interval || 1;
  for (let i = 0, guard = 0; guard < MAX_STEPS; i++, guard++) {
    if (rep.freq === 'daily') {
      const d = addDays(ev.start_day, i * step);
      if (d > until || !take(d)) break;
    } else if (rep.freq === 'weekly') {
      // Weeks run Monday to Sunday, which matters for every second week on several days.
      const weekStart = addDays(ev.start_day, i * 7 * step - ((weekday(ev.start_day) + 6) % 7));
      if (weekStart > until) break;
      let stop = false;
      for (const offset of (rep.days || [weekday(ev.start_day)]).map((wd) => (wd + 6) % 7).sort()) {
        const d = addDays(weekStart, offset);
        if (d < ev.start_day) continue;
        if (d > until || !take(d)) { stop = true; break; }
      }
      if (stop) break;
    } else {
      const months = rep.freq === 'monthly' ? i * step : i * step * 12;
      const y = y0 + Math.floor((m0 - 1 + months) / 12);
      const m = ((m0 - 1 + months) % 12) + 1;
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const first = `${y}-${String(m).padStart(2, '0')}-01`;
      if (first > until) break;
      if (d0 > last) continue; // no 31st this month, no 29 Feb this year
      if (!take(`${y}-${String(m).padStart(2, '0')}-${String(d0).padStart(2, '0')}`)) break;
    }
  }
  return out;
}

// One occurrence as the page sees it.
export function occurrence(ev, day) {
  const len = dayDiff(ev.start_day, ev.end_day || ev.start_day);
  return { day, end: addDays(day, len) };
}

// When the next reminder of an event is due after `after` (ms), or null. Looks a year ahead.
export function nextReminder(ev, after = Date.now()) {
  const mins = ev.reminders ? (typeof ev.reminders === 'string' ? JSON.parse(ev.reminders) : ev.reminders) : [];
  if (!mins.length) return null;
  const from = localDay(after - 29 * 86400e3);
  const to = localDay(after + 370 * 86400e3);
  let best = null;
  for (const d of occurrences(ev, from, to)) {
    const start = zoned(d, ev.all_day ? '09:00' : ev.start_time); // all-day: counted from 9 am
    for (const m of mins) {
      const t = start - m * 60e3;
      if (t > after && (best == null || t < best)) best = t;
    }
    if (best != null && start - 29 * 86400e3 > best) break;
  }
  return best;
}
