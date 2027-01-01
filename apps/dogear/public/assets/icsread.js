// Reads iCalendar (.ics) text: for importing a file (calendar.js, in the browser) and for
// following another calendar's link (src/calfollow.js, on the server). No network or database.
// Everything comes out as Melbourne days and times, the way Dogear keeps events. Repeats follow
// RFC 5545 as Google, Outlook and iCloud write them: daily to yearly with INTERVAL, COUNT, UNTIL,
// BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS, plus skipped days (EXDATE) and moved ones (RECURRENCE-ID).

const HOME = 'Australia/Melbourne';
const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const MAX_STEPS = 20000;
// Outlook names time zones its own way.
const WINDOWS = {
  'AUS Eastern Standard Time': HOME, 'Tasmania Standard Time': 'Australia/Hobart', 'E. Australia Standard Time': 'Australia/Brisbane',
  'Cen. Australia Standard Time': 'Australia/Adelaide', 'AUS Central Standard Time': 'Australia/Darwin', 'W. Australia Standard Time': 'Australia/Perth',
  'New Zealand Standard Time': 'Pacific/Auckland', 'Singapore Standard Time': 'Asia/Singapore', 'China Standard Time': 'Asia/Shanghai',
  'Tokyo Standard Time': 'Asia/Tokyo', 'SE Asia Standard Time': 'Asia/Bangkok', 'India Standard Time': 'Asia/Kolkata',
  'GMT Standard Time': 'Europe/London', 'Greenwich Standard Time': 'UTC', 'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Budapest', 'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver', 'Pacific Standard Time': 'America/Los_Angeles', 'Hawaiian Standard Time': 'Pacific/Honolulu', 'tzone://Microsoft/Utc': 'UTC',
};
// Zones with Melbourne's clock all year, so a repeat in them can stay a repeat in Dogear.
const LIKE_HOME = new Set([HOME, 'Australia/Sydney', 'Australia/Hobart', 'Australia/Canberra', 'Australia/ACT', 'Australia/NSW', 'Australia/Victoria', 'Australia/Tasmania']);

const pad = (n) => String(n).padStart(2, '0');
const ms = (day, hm = '00:00') => Date.parse(`${day}T${hm}:00Z`);
const isoDay = (t) => new Date(t).toISOString().slice(0, 10);
const addDays = (day, n) => isoDay(ms(day) + n * 86400e3);
const dow = (day) => new Date(ms(day)).getUTCDay();
const lastOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

const formats = new Map();
function wall(t, zone) {
  if (typeof zone === 'number') { const s = new Date(t + zone * 60e3).toISOString(); return { day: s.slice(0, 10), time: s.slice(11, 16) }; }
  let f = formats.get(zone);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); formats.set(zone, f); }
  const p = {};
  for (const x of f.formatToParts(new Date(t))) p[x.type] = x.value;
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
// A clock time in a zone (a name, or minutes from UTC) -> the moment, in ms.
function moment(day, time, zone) {
  const want = ms(day, time);
  if (typeof zone === 'number') return want - zone * 60e3;
  let t = want;
  for (let i = 0; i < 2; i++) { const w = wall(t, zone); t += want - ms(w.day, w.time); }
  return t;
}
function goodZone(z) { try { wall(0, z); return true; } catch { return false; } }

// "TZID=...;VALUE=DATE:20270109" lines -> { name, params, value }.
function parseLine(line) {
  let quoted = false; let at = -1;
  for (let i = 0; i < line.length; i++) { const c = line[i]; if (c === '"') quoted = !quoted; else if (c === ':' && !quoted) { at = i; break; } }
  if (at < 0) return null;
  const [name, ...ps] = line.slice(0, at).match(/(?:[^;"]|"[^"]*")+/g) || [''];
  const params = {};
  for (const p of ps) { const e = p.indexOf('='); if (e > 0) params[p.slice(0, e).toUpperCase()] = p.slice(e + 1).replace(/^"|"$/g, ''); }
  return { name: name.toUpperCase(), params, value: line.slice(at + 1) };
}
const unesc = (s) => s.replace(/\\([nN\\;,])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));

// Time zones the file describes but this computer has no name for: their standard offset.
function fileZones(text) {
  const out = new Map();
  for (const block of text.match(/BEGIN:VTIMEZONE[\s\S]*?END:VTIMEZONE/g) || []) {
    const id = /^TZID[^:\n]*:(.+)$/m.exec(block);
    const std = /BEGIN:STANDARD[\s\S]*?^TZOFFSETTO:([+-])(\d\d)(\d\d)/m.exec(block);
    if (id && std) out.set(id[1].trim(), (std[1] === '-' ? -1 : 1) * (Number(std[2]) * 60 + Number(std[3])));
  }
  return out;
}

// A DTSTART-like value -> { day, time (null = a whole day), zone, at (ms; whole days: UTC midnight) }.
function when(p, zones) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)\d{0,2}(Z?))?$/.exec(p.value.trim());
  if (!m) return null;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  if (Number.isNaN(ms(day)) || isoDay(ms(day)) !== day) return null;
  if (m[4] == null) return { day, time: null, zone: null, at: ms(day) };
  const time = `${m[4]}:${m[5]}`;
  if (Number.isNaN(ms(day, time))) return null;
  let zone = HOME; // no zone given: a clock time wherever you are
  if (m[6]) zone = 'UTC';
  else if (p.params.TZID) {
    const id = p.params.TZID;
    zone = WINDOWS[id] || (goodZone(id) ? id : zones.has(id) ? zones.get(id) : HOME);
  }
  return { day, time, zone, at: moment(day, time, zone) };
}
function duration(v) {
  const m = /^([+-]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(v.trim());
  if (!m || m[1] === '-') return 0;
  return ((Number(m[2] || 0) * 7 + Number(m[3] || 0)) * 24 * 60 + Number(m[4] || 0) * 60 + Number(m[5] || 0)) * 60e3;
}

// The text -> { name, events }. since (a day): one-off events that ended before it are skipped
// without being read in full, which keeps a long calendar quick.
export function readIcs(text, { since = null } = {}) {
  const src = String(text || '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '');
  if (!/^\uFEFF?\s*BEGIN:VCALENDAR/i.test(src)) throw new Error('That is not a calendar (.ics) file');
  const zones = fileZones(src);
  const name = /^X-WR-CALNAME[^:\n]*:(.*)$/m.exec(src);
  const events = [];
  let pos = 0;
  for (;;) {
    const a = src.indexOf('BEGIN:VEVENT\n', pos);
    if (a < 0) break;
    const b = src.indexOf('\nEND:VEVENT', a);
    if (b < 0) break;
    pos = b + 11;
    const block = src.slice(a + 13, b);
    if (since && !/^(RRULE|RDATE)/m.test(block)) {
      const d = /^DT(?:END|START)[^\n]*?:(\d{4})(\d\d)(\d\d)/gm;
      let last = ''; let x;
      while ((x = d.exec(block))) { const day = `${x[1]}-${x[2]}-${x[3]}`; if (day > last) last = day; }
      if (last && !/^(DURATION|RECURRENCE-ID)/m.test(block) && addDays(last, 1) < since) continue;
    }
    const e = { uid: '', title: '', place: '', notes: '', start: null, end: null, rule: null, ex: [], extra: [], of: null, off: false };
    let dur = null; let depth = 0;
    for (const line of block.split('\n')) {
      if (line.startsWith('BEGIN:')) { depth++; continue; } // alarms inside the event
      if (line.startsWith('END:')) { depth--; continue; }
      if (depth) continue;
      const p = parseLine(line);
      if (!p) continue;
      if (p.name === 'UID') e.uid = p.value.trim();
      else if (p.name === 'SUMMARY') e.title = unesc(p.value).trim();
      else if (p.name === 'LOCATION') e.place = unesc(p.value).trim();
      else if (p.name === 'DESCRIPTION') e.notes = unesc(p.value).replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '').trim();
      else if (p.name === 'DTSTART') e.start = when(p, zones);
      else if (p.name === 'DTEND') e.end = when(p, zones);
      else if (p.name === 'DURATION') dur = duration(p.value);
      else if (p.name === 'RRULE') e.rule = Object.fromEntries(p.value.trim().toUpperCase().split(';').map((s) => s.split('=')));
      else if (p.name === 'EXDATE' || p.name === 'RDATE') {
        for (const value of p.value.split(',')) { const w = when({ ...p, value: value.split('/')[0] }, zones); if (w) (p.name === 'EXDATE' ? e.ex : e.extra).push(w); }
      } else if (p.name === 'RECURRENCE-ID') e.of = when(p, zones);
      else if (p.name === 'STATUS') e.off = p.value.trim().toUpperCase() === 'CANCELLED';
    }
    if (!e.start) continue;
    e.title = e.title || 'Busy'; // Outlook can share only when you are busy
    const whole = e.start.time == null;
    e.length = e.end ? e.end.at - e.start.at : dur != null ? dur : whole ? 86400e3 : 0;
    if (!(e.length >= 0)) e.length = 0;
    if (whole) e.length = Math.max(Math.round(e.length / 86400e3), 1) * 86400e3;
    events.push(e);
  }
  return { name: name ? unesc(name[1]).trim() : '', events };
}

// The days a rule lands on, from the event's first day up to `to`, in the event's own zone.
function ruleDays(e, from, to) {
  const r = e.rule; const s = e.start;
  const step = Math.max(1, Number(r.INTERVAL) || 1);
  const count = Number(r.COUNT) || 0;
  let until = null;
  if (r.UNTIL) {
    const u = when({ value: r.UNTIL, params: {} }, new Map());
    if (u) until = u.time == null || s.time == null ? { day: u.day, time: '23:59' } : wall(r.UNTIL.endsWith('Z') ? u.at : moment(u.day, u.time, s.zone), s.zone);
  }
  const byDay = (r.BYDAY || '').split(',').map((x) => /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x)).filter(Boolean).map((m) => ({ n: Number(m[1] || 0), d: WD.indexOf(m[2]) }));
  const nums = (k) => (r[k] || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n !== 0);
  const monthDays = nums('BYMONTHDAY'); const months = nums('BYMONTH'); const setPos = nums('BYSETPOS');
  const out = [];
  let n = 0;
  const [y0, m0, d0] = s.day.split('-').map(Number);
  const inMonth = (y, m) => {
    const last = lastOf(y, m); const key = `${y}-${pad(m)}-`;
    const hit = (d) => {
      if (monthDays.length && !monthDays.some((x) => (x > 0 ? x : last + 1 + x) === d)) return false;
      if (byDay.length) { const w = dow(key + pad(d)); return byDay.some((b) => b.d === w && (!b.n || (b.n > 0 ? Math.ceil(d / 7) === b.n : Math.ceil((last - d + 1) / 7) === -b.n))); }
      return monthDays.length > 0 || d === d0;
    };
    const days = [];
    for (let d = 1; d <= last; d++) if (hit(d)) days.push(key + pad(d));
    return days;
  };
  // A long daily or weekly repeat with no count starts near the days asked for.
  const unit = { DAILY: 1, WEEKLY: 7 }[r.FREQ];
  let i = unit && !count && from > s.day ? Math.max(0, Math.floor((ms(from) - ms(s.day)) / 86400e3 / (unit * step)) - 1) : 0;
  for (let guard = 0; guard < MAX_STEPS; i++, guard++) {
    let days; let first;
    if (r.FREQ === 'DAILY') {
      first = addDays(s.day, i * step);
      const last = lastOf(...first.split('-').slice(0, 2).map(Number));
      const d = Number(first.slice(8));
      days = (!months.length || months.includes(Number(first.slice(5, 7)))) && (!byDay.length || byDay.some((b) => b.d === dow(first)))
        && (!monthDays.length || monthDays.some((x) => (x > 0 ? x : last + 1 + x) === d)) ? [first] : [];
    } else if (r.FREQ === 'WEEKLY') {
      const ws = Math.max(0, WD.indexOf(r.WKST || 'MO'));
      first = addDays(s.day, -((dow(s.day) - ws + 7) % 7) + i * step * 7);
      const want = byDay.length ? byDay.map((b) => b.d) : [dow(s.day)];
      days = [];
      for (let k = 0; k < 7; k++) { const d = addDays(first, k); if (want.includes(dow(d)) && (!months.length || months.includes(Number(d.slice(5, 7))))) days.push(d); }
    } else if (r.FREQ === 'MONTHLY') {
      const k = m0 - 1 + i * step; const y = y0 + Math.floor(k / 12); const m = (k % 12) + 1;
      first = `${y}-${pad(m)}-01`;
      days = !months.length || months.includes(m) ? inMonth(y, m) : [];
    } else if (r.FREQ === 'YEARLY') {
      const y = y0 + i * step;
      first = `${y}-01-01`;
      days = (months.length ? [...months].sort((a, b) => a - b) : [m0]).flatMap((m) => inMonth(y, m));
    } else return [s.day]; // hourly and the like: just the first
    if (first > to) break;
    if (setPos.length) days = days.filter((_, k) => setPos.some((p) => (p > 0 ? p - 1 : days.length + p) === k));
    for (const d of days) {
      if (d < s.day || (d === s.day && n)) continue;
      // The first day always counts, even when the rule itself wouldn't land on it.
      if (!n && d !== s.day && i === 0) { n++; out.push(s.day); if (count && n >= count) return out; }
      if (until && (d > until.day || (d === until.day && s.time && s.time > until.time))) return out;
      if (d > to) return out;
      n++;
      out.push(d);
      if (count && n >= count) return out;
    }
  }
  if (!out.length && !n && from <= s.day) out.push(s.day);
  return out;
}

// A moment and a length -> Dogear's own fields, in Melbourne.
function fields(e, day, at = null) {
  const base = { title: e.title.slice(0, 200), place: e.place.slice(0, 200), notes: e.notes.slice(0, 4000) };
  if (e.start.time == null) return { ...base, all_day: true, start_day: day, end_day: addDays(day, e.length / 86400e3 - 1), start_time: null, end_time: null };
  const t = at == null ? moment(day, e.start.time, e.start.zone) : at;
  const a = wall(t, HOME); let b = e.length ? wall(t + e.length, HOME) : { day: a.day, time: null };
  if (b.time === '00:00' && b.day > a.day) b = { day: addDays(b.day, -1), time: '23:59' }; // ends at midnight
  return { ...base, all_day: false, start_day: a.day, end_day: b.day, start_time: a.time, end_time: b.time };
}

// Groups an event with its moved days. -> [{ main, moved: [events] }]
function groups(events) {
  const by = new Map(); const out = [];
  for (const e of events) if (!e.of) { const g = { main: e, moved: [] }; out.push(g); if (e.uid && e.rule) by.set(e.uid, g); }
  for (const e of events) if (e.of) { const g = by.get(e.uid); if (g) g.moved.push(e); else out.push({ main: { ...e, rule: null }, moved: [] }); }
  return out;
}
const startAt = (e, day) => (e.start.time == null ? ms(day) : moment(day, e.start.time, e.start.zone));
// Is this occurrence one of those (an EXDATE or RECURRENCE-ID, which may be just a day)?
const among = (list, e, day) => { const t = startAt(e, day); return list.some((w) => (w.time == null || e.start.time == null ? w.day === day : w.at === t)); };

// Every event between two days written out one by one (a followed calendar). Each has a key that
// stays the same from one read to the next.
export function spreadIcs(events, from, to, max = 2000) {
  const out = [];
  const add = (e, key, f) => { if (!e.off && f.end_day >= from && f.start_day <= to) out.push({ key, ...f }); };
  for (const { main, moved } of groups(events)) {
    const id = main.uid || `${main.title}|${main.start.at}`;
    const pad2 = Math.ceil(main.length / 86400e3) + 1;
    const days = main.rule ? ruleDays(main, addDays(from, -pad2), addDays(to, 1)) : [main.start.day];
    const skip = [...main.ex, ...moved.map((m) => m.of)];
    for (const d of days) if (!among(skip, main, d)) add(main, main.rule ? `${id}|${d}` : main.of ? `${id}|${main.of.day}` : id, fields(main, d));
    for (const w of main.extra) if (!days.includes(w.day)) add(main, `${id}|+${w.day}`, fields(main, w.day, main.start.time == null ? null : w.at));
    for (const m of moved) add(m, `${id}|${m.of.day}`, fields(m, m.start.day));
  }
  out.sort((a, b) => a.start_day.localeCompare(b.start_day));
  return { items: out.slice(0, max), more: Math.max(0, out.length - max) };
}

// Dogear's own repeat for a rule, or null when it can't say the same thing.
function simpleRepeat(e) {
  const r = e.rule; const s = e.start;
  if (s.time != null && !LIKE_HOME.has(s.zone)) return null;
  if (e.extra.length || r.BYSETPOS || r.BYWEEKNO || r.BYYEARDAY || r.BYHOUR) return null;
  const rep = { freq: String(r.FREQ || '').toLowerCase(), interval: Number(r.INTERVAL) || 1 };
  if (rep.interval > 99) return null;
  const [, m, d] = s.day.split('-').map(Number);
  const by = (r.BYDAY || '').split(',').filter(Boolean);
  const same = (k, n) => !r[k] || r[k] === String(n);
  if (rep.freq === 'daily') { if (by.length || r.BYMONTH || r.BYMONTHDAY) return null; }
  else if (rep.freq === 'weekly') {
    rep.days = by.length ? by.map((x) => WD.indexOf(x)) : [dow(s.day)];
    if (rep.days.includes(-1) || r.BYMONTH || !rep.days.includes(dow(s.day))) return null;
    if (rep.interval > 1 && rep.days.length > 1 && (r.WKST || 'MO') !== 'MO') return null; // Dogear's weeks start on Monday
    rep.days.sort();
  } else if (rep.freq === 'monthly') { if (by.length || r.BYMONTH || !same('BYMONTHDAY', d)) return null; }
  else if (rep.freq === 'yearly') { if (by.length || !same('BYMONTH', m) || !same('BYMONTHDAY', d)) return null; }
  else return null;
  if (r.COUNT) { if (Number(r.COUNT) > 999) return null; rep.count = Number(r.COUNT); }
  if (r.UNTIL) {
    const u = when({ value: r.UNTIL, params: {} }, new Map());
    if (!u) return null;
    const w = u.time == null ? { day: u.day, time: '23:59' } : r.UNTIL.endsWith('Z') ? wall(u.at, HOME) : u;
    rep.until = s.time && s.time > w.time ? addDays(w.day, -1) : w.day;
    if (rep.until < s.day) return null;
  }
  return rep;
}

// Events ready to save as Dogear's own (an imported file). Repeats stay repeats where Dogear has
// the same one; others are written out for two years (`spread` counts those).
export function importIcs(events, today, max = 2000) {
  const out = []; let spread = 0;
  const to = addDays(today, 730);
  for (const { main, moved } of groups(events)) {
    const id = main.uid || `${main.title}|${main.start.at}`;
    const rep = main.rule && !main.off ? simpleRepeat(main) : null;
    if (main.rule && !rep && !main.off) {
      spread++;
      out.push(...spreadIcs([main, ...moved], today, to, max).items);
      continue;
    }
    if (!main.off) out.push({ key: main.of ? `${id}|${main.of.day}` : id, ...fields(main, main.start.day), ...(rep ? { repeat: rep, skip: [...new Set([...main.ex, ...moved.map((m) => m.of)].map((w) => (w.time == null ? w.day : wall(w.at, HOME).day)))].sort() } : {}) });
    if (!main.rule) for (const w of main.extra) out.push({ key: `${id}|+${w.day}`, ...fields(main, w.day, main.start.time == null ? null : w.at) });
    if (rep) for (const m of moved) if (!m.off) out.push({ key: `${id}|${m.of.day}`, ...fields(m, m.start.day) });
  }
  out.sort((a, b) => a.start_day.localeCompare(b.start_day));
  // Too many: the oldest one-off events are left out.
  let drop = Math.max(0, out.length - max);
  const more = drop;
  const items = drop ? out.filter((x) => x.repeat || drop-- <= 0).slice(0, max) : out;
  return { items, more, spread };
}
