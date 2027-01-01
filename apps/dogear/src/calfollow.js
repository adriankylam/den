// Other calendars shown in Dogear: a private iCal link (Google, Outlook, iCloud, a school or club)
// that Dogear reads on its own, view-only. Like Dogear's own calendars, each is put in a space
// and that space's people see it. Its events are kept written out, one row per month, from three
// months back to two years ahead; a copy older than half an hour is read again the next time
// anyone (or an app using a subscribe link) looks at the calendar, so no cron is needed. Reading
// runs in the CalendarClock Durable Object (an instance of its own), which has the time for a
// long calendar. The link is a key to someone's calendar: it is never sent back to a page (only
// its host is) or put in an error or a log.
import { json, error } from '../../../packages/kit/http.js';
import { access } from './roles.js';
import { COLORS, localDay } from './calrules.js';
import { addDays } from './holidays.js';
import { readIcs, spreadIcs } from '../public/assets/icsread.js';

const STALE = 30 * 60e3;
const MAX_BYTES = 5e6;
const MAX_MONTH = 900e3; // a D1 row holds at most 2 MB
const WAIT = 15000;
const PER_PERSON = 10;
const BACK = 92; const AHEAD = 731;

class Problem extends Error {} // its message is for people
async function body(req) { try { return await req.json(); } catch { return null; } }
const cleanName = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 60);

// The link as typed -> a URL that may be read. https only, a public name, not Dogear itself
// (its own feed would show everything twice, then again on every read).
export function cleanLink(text) {
  let u;
  try { u = new URL(String(text || '').trim().replace(/^webcals?:/i, 'https:').replace(/^http:/i, 'https:')); } catch { throw new Problem('Paste the whole link, starting with https:// or webcal://'); }
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (u.protocol !== 'https:' || u.href.length > 2000) throw new Problem('Paste the whole link, starting with https:// or webcal://');
  if (u.username || u.password) throw new Problem('Links with a user name or password in them are not supported');
  if (host === 'dogear.adrianlam.com') throw new Problem('That is a link to Dogear itself');
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[') || /\.(local|internal|localhost|lan|home|arpa)$/.test(host)) throw new Problem('Dogear can only read calendars on the internet');
  u.hash = '';
  return u;
}

async function download(link) {
  const signal = AbortSignal.timeout(WAIT);
  let u = cleanLink(link); let res;
  try {
    for (let hop = 0; ; hop++) {
      res = await fetch(u.href, { redirect: 'manual', signal, headers: { accept: 'text/calendar, text/plain;q=0.5, */*;q=0.1', 'user-agent': 'Mozilla/5.0 (compatible; calendar subscription)' } });
      const to = res.status >= 300 && res.status < 400 && res.headers.get('location');
      if (!to) break;
      if (hop >= 4) throw new Problem('The link keeps sending Dogear somewhere else');
      u = cleanLink(new URL(to, u).href);
    }
    if (res.status === 401 || res.status === 403) throw new Problem(`The other calendar refused (${res.status}). Use its private or secret iCal link.`);
    if (res.status === 404 || res.status === 410) throw new Problem(`The link doesn't work (${res.status}). It may have been reset or turned off.`);
    if (!res.ok) throw new Problem(`The other calendar answered with an error (${res.status})`);
    const parts = []; let size = 0;
    if (res.body) {
      for await (const chunk of res.body) {
        size += chunk.length;
        if (size > MAX_BYTES) throw new Problem('That calendar is too big (over 5 MB)');
        parts.push(chunk);
      }
    }
    return new TextDecoder().decode(await new Blob(parts).arrayBuffer());
  } catch (err) {
    if (err instanceof Problem) throw err;
    throw new Problem(err && err.name === 'TimeoutError' ? 'The other calendar took too long to answer' : 'The other calendar could not be reached');
  }
}

function parseIcs(text, from, to) {
  if (/^\s*(<!doctype|<html)/i.test(text)) throw new Problem('That link opens a web page, not a calendar. Look for the iCal (.ics) link.');
  try {
    const r = readIcs(text, { since: from });
    return { name: cleanName(r.name), ...spreadIcs(r.events, from, to) };
  } catch { throw new Problem('That link is not an iCal (.ics) calendar'); }
}

// Events -> { '2027-01': '[...]' }; one that crosses into another month is in both.
function byMonth(items) {
  const months = new Map();
  for (const x of items) {
    const e = { ...x, notes: x.notes.slice(0, 1000) };
    for (let m = x.start_day.slice(0, 7); m <= x.end_day.slice(0, 7); m = addDays(`${m}-28`, 7).slice(0, 7)) {
      if (!months.has(m)) months.set(m, []);
      months.get(m).push(e);
    }
  }
  return new Map([...months].map(([m, list]) => {
    const s = JSON.stringify(list);
    return [m, s.length < MAX_MONTH ? s : JSON.stringify(list.map((e) => ({ ...e, notes: '' })))];
  }));
}

// Reads the link and keeps what changed. Runs in the Durable Object. -> { ok, name } or { error }
export async function readFollow(env, id) {
  const f = await env.DB.prepare('SELECT id, url FROM cal_follows WHERE id = ?').bind(id).first();
  if (!f) return { error: 'No such calendar' };
  const today = localDay();
  const t = Date.now();
  let r;
  try { r = parseIcs(await download(f.url), addDays(today, -BACK), addDays(today, AHEAD)); } catch (err) {
    const text = err instanceof Problem ? err.message : 'The calendar could not be read';
    if (!(err instanceof Problem)) console.error('follow calendar', err && err.name);
    await env.DB.prepare('UPDATE cal_follows SET error = ?, checked_at = ? WHERE id = ? AND url = ?').bind(text, t, id, f.url).run();
    return { error: text };
  }
  const now = byMonth(r.items);
  const { results } = await env.DB.prepare('SELECT month, items FROM cal_follow_months WHERE follow_id = ?').bind(id).all();
  const old = new Map(results.map((x) => [x.month, x.items]));
  const batch = [];
  // Only while it is still this link: it may have been changed or removed during the read.
  const still = 'EXISTS (SELECT 1 FROM cal_follows WHERE id = ? AND url = ?)';
  for (const [m, items] of now) {
    if (old.get(m) !== items) batch.push(env.DB.prepare(`INSERT INTO cal_follow_months (follow_id, month, items) SELECT ?, ?, ? WHERE ${still}
      ON CONFLICT(follow_id, month) DO UPDATE SET items = excluded.items`).bind(id, m, items, id, f.url));
  }
  for (const m of old.keys()) if (!now.has(m)) batch.push(env.DB.prepare(`DELETE FROM cal_follow_months WHERE follow_id = ? AND month = ? AND ${still}`).bind(id, m, id, f.url));
  batch.push(env.DB.prepare(`UPDATE cal_follows SET error = NULL, checked_at = ?, read_at = ?, name = CASE WHEN name = '' THEN ? ELSE name END WHERE id = ? AND url = ?`)
    .bind(t, t, r.name || 'Calendar', id, f.url));
  await env.DB.batch(batch);
  return { ok: true };
}

async function refresh(env, id) {
  if (!env.CAL_CLOCK) return readFollow(env, id);
  const res = await env.CAL_CLOCK.get(env.CAL_CLOCK.idFromName('follow')).fetch(`https://clock/follow?id=${encodeURIComponent(id)}`, { method: 'POST' });
  return res.json();
}

const COLS = 'id, user_id, space_id, name, color, host, error, checked_at, read_at, created_at';
async function followsFor(env, a) {
  if (!a.ids.length) return [];
  return (await env.DB.prepare(`SELECT ${COLS} FROM cal_follows WHERE space_id IN (${a.ids.map(() => '?').join(',')}) ORDER BY created_at LIMIT 100`).bind(...a.ids).all()).results;
}
// Whoever added it, or the owner of the space it is in.
const manages = (a, f) => f.user_id === a.user.id || a.role(f.space_id) === 'owner';
const show = (a, f) => {
  const s = a.spaces.find((x) => x.id === f.space_id);
  return { id: f.id, name: f.name, color: f.color, host: f.host, error: f.error, read_at: f.read_at, shared: s ? s.kind === 'shared' : false, space_name: s ? s.name : '', manage: manages(a, f) };
};

// For calendarRange: the calendars and their events between two days. Starts a new read of
// any that are stale, without waiting for it.
export async function followedRange(env, ctx, a, from, to) {
  const follows = await followsFor(env, a);
  if (!follows.length) return { follows: [], items: [] };
  const { results } = await env.DB.prepare(`SELECT follow_id, items FROM cal_follow_months WHERE follow_id IN (${follows.map(() => '?').join(',')}) AND month >= ? AND month <= ?`)
    .bind(...follows.map((f) => f.id), from.slice(0, 7), to.slice(0, 7)).all();
  const byId = new Map(follows.map((f) => [f.id, f]));
  const items = []; const seen = new Set();
  for (const r of results) {
    const f = byId.get(r.follow_id);
    for (const e of JSON.parse(r.items)) {
      const id = `${f.id}:${e.key}`;
      if (e.start_day > to || e.end_day < from || seen.has(id)) continue;
      seen.add(id);
      items.push({
        id, kind: 'event', calendar_id: f.id, from: f.name, title: e.title, place: e.place, notes: e.notes, day: e.start_day, end: e.end_day,
        all_day: e.all_day, start_time: e.start_time, end_time: e.end_time, people: [], color: f.color, editable: false,
      });
    }
  }
  const t = Date.now();
  if (ctx && ctx.waitUntil) {
    for (const f of follows) {
      if (t - (f.checked_at || 0) < STALE) continue;
      // Whoever moves checked_at first does the read.
      ctx.waitUntil(env.DB.prepare('UPDATE cal_follows SET checked_at = ? WHERE id = ? AND checked_at IS ?').bind(t, f.id, f.checked_at).run()
        .then((r) => (r.meta.changes ? refresh(env, f.id) : null)).catch((err) => console.error('follow calendar', err && err.name)));
    }
  }
  return { follows: follows.map((f) => show(a, f)), items };
}

async function followFor(env, a, id) {
  const f = await env.DB.prepare(`SELECT ${COLS} FROM cal_follows WHERE id = ?`).bind(id).first();
  if (!f || !a.role(f.space_id)) return { err: error(404, 'not_found', 'No such calendar') };
  if (!manages(a, f)) return { err: error(403, 'read_only', 'Only whoever added this calendar can change it') };
  return { f };
}
async function again(env, a, id) {
  const r = await refresh(env, id);
  const f = await env.DB.prepare(`SELECT ${COLS} FROM cal_follows WHERE id = ?`).bind(id).first();
  return { r, follow: f && show(a, f) };
}

export const followRoutes = {
  // { url, name, space_id, color }: read straight away, and kept only if that works.
  'POST /api/v1/calendar/follows': async (req, env, ctx) => {
    const a = await access(env, ctx);
    const b = await body(req) || {};
    const space = String(b.space_id || a.personal);
    if (!a.role(space)) return error(404, 'not_found', 'No such space');
    if (!a.can(space, 'editor')) return error(403, 'read_only', 'You can only look at that space');
    let u;
    try { u = cleanLink(b.url); } catch (err) { return error(400, 'bad_link', err.message); }
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM cal_follows WHERE user_id = ?').bind(a.user.id).first();
    if (n >= PER_PERSON) return error(409, 'too_many', `You can follow up to ${PER_PERSON} calendars. Stop following one first.`);
    const id = `fol-${crypto.randomUUID()}`;
    const t = Date.now();
    await env.DB.prepare('INSERT INTO cal_follows (id, user_id, space_id, name, color, url, host, checked_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, a.user.id, space, cleanName(b.name), COLORS.includes(b.color) ? b.color : 'teal', u.href, u.hostname, t, t).run();
    let out;
    try { out = await again(env, a, id); } catch { out = { r: { error: 'The calendar could not be read. Try again.' } }; }
    if (out.r.error) {
      await env.DB.prepare('DELETE FROM cal_follows WHERE id = ?').bind(id).run();
      return error(422, 'not_read', out.r.error);
    }
    return json({ follow: out.follow }, { status: 201 });
  },

  'PATCH /api/v1/calendar/follows/:id': async (req, env, ctx, { id }) => {
    const a = await access(env, ctx);
    const { f, err } = await followFor(env, a, id);
    if (err) return err;
    const b = await body(req) || {};
    const name = 'name' in b ? cleanName(b.name) : f.name;
    if (!name) return error(400, 'bad_request', 'A calendar needs a name');
    const color = COLORS.includes(b.color) ? b.color : f.color;
    await env.DB.prepare('UPDATE cal_follows SET name = ?, color = ? WHERE id = ?').bind(name, color, id).run();
    return json({ follow: show(a, { ...f, name, color }) });
  },

  // Read it now rather than at the next look.
  'POST /api/v1/calendar/follows/:id/refresh': async (req, env, ctx, { id }) => {
    const a = await access(env, ctx);
    const { err } = await followFor(env, a, id);
    if (err) return err;
    const { r, follow } = await again(env, a, id);
    if (r.error) return error(422, 'not_read', r.error);
    return json({ follow });
  },

  'DELETE /api/v1/calendar/follows/:id': async (req, env, ctx, { id }) => {
    const a = await access(env, ctx);
    const { err } = await followFor(env, a, id);
    if (err) return err;
    await env.DB.batch([
      env.DB.prepare('DELETE FROM cal_follow_months WHERE follow_id = ?').bind(id),
      env.DB.prepare('DELETE FROM cal_follows WHERE id = ?').bind(id),
    ]);
    return json({ ok: true });
  },
};
