// Subscribe links for other calendar apps: private, read-only, one per app so each can be reset
// or removed on its own (https://dogear.adrianlam.com/cal/<token>.ics). The link is the only key,
// so Access lets /cal/* through (a Bypass path) and the Worker checks the token: only its SHA-256
// is kept, "Reset" makes a new one (the old one stops at once). The feed shows what that person sees
// in Dogear today: their calendars plus the layers shared with them, from a month back to a
// year ahead, with repeats written out as separate events.
import { json, error } from '../../../packages/kit/http.js';
import { collarUser, CollarUnavailable } from '../../../packages/kit/collar.js';
import { access } from './roles.js';
import { calendarRange, ORIGIN } from './calendar.js';
import { localDay, zoned } from './calrules.js';
import { addDays } from './holidays.js';

const TOKEN = /^dgc_[A-Za-z0-9]{40}$/;

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function newToken() {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return 'dgc_' + Array.from(crypto.getRandomValues(new Uint8Array(40)), (x) => abc[x % 62]).join('');
}

const LINK_MAX = 20; // per person
const cleanName = (b) => String((b && b.name) || '').replace(/\s+/g, ' ').trim().slice(0, 60);
const show = (r) => ({ id: r.id, name: r.name, created_at: r.created_at, used_at: r.used_at });
const withUrl = (link, token) => {
  const url = `${ORIGIN}/cal/${token}.ics`;
  return { link: show(link), url, webcal: url.replace(/^https:/, 'webcal:') };
};
async function body(req) { try { return await req.json(); } catch { return null; } }
const mine = (env, a, id) => env.DB.prepare('SELECT * FROM cal_links WHERE id = ? AND user_id = ?').bind(id, a.user.id).first();
const gone = () => error(404, 'not_found', 'No such link');

export const feedRoutes = {
  'GET /api/v1/calendar/links': async (req, env, ctx) => {
    const a = await access(env, ctx);
    const { results } = await env.DB.prepare(`SELECT id, name, created_at, used_at FROM cal_links WHERE user_id = ? ORDER BY created_at LIMIT ${LINK_MAX}`).bind(a.user.id).all();
    return json({ links: results });
  },
  // { name }: a link for one app. The address is shown once; only its hash is kept.
  'POST /api/v1/calendar/links': async (req, env, ctx) => {
    const a = await access(env, ctx);
    const name = cleanName(await body(req));
    if (!name) return error(400, 'bad_request', 'Say which app the link is for');
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM cal_links WHERE user_id = ?').bind(a.user.id).first();
    if (n >= LINK_MAX) return error(409, 'too_many_links', `You can have up to ${LINK_MAX} links. Remove one first.`);
    const token = newToken();
    const email = a.user.owner ? null : String(a.user.email || '').toLowerCase() || null;
    const link = { id: crypto.randomUUID(), name, created_at: Date.now(), used_at: null };
    await env.DB.prepare('INSERT INTO cal_links (id, user_id, email, name, token_hash, created_at, used_at) VALUES (?, ?, ?, ?, ?, ?, NULL)')
      .bind(link.id, a.user.id, email, name, await sha256(token), link.created_at).run();
    return json(withUrl(link, token), { status: 201 });
  },
  'PATCH /api/v1/calendar/links/:id': async (req, env, ctx, { id }) => {
    const a = await access(env, ctx);
    const name = cleanName(await body(req));
    if (!name) return error(400, 'bad_request', 'A link needs a name');
    const link = await mine(env, a, id);
    if (!link) return gone();
    await env.DB.prepare('UPDATE cal_links SET name = ? WHERE id = ?').bind(name, id).run();
    return json({ link: show({ ...link, name }) });
  },
  // A new address for this link only: its old one stops at once, the other links carry on.
  'POST /api/v1/calendar/links/:id/reset': async (req, env, ctx, { id }) => {
    const a = await access(env, ctx);
    const link = await mine(env, a, id);
    if (!link) return gone();
    const token = newToken();
    const t = Date.now();
    await env.DB.prepare('UPDATE cal_links SET token_hash = ?, created_at = ?, used_at = NULL WHERE id = ?').bind(await sha256(token), t, id).run();
    return json(withUrl({ ...link, created_at: t, used_at: null }, token));
  },
  'DELETE /api/v1/calendar/links/:id': async (req, env, ctx, { id }) => {
    const a = await access(env, ctx);
    if (!(await mine(env, a, id))) return gone();
    await env.DB.prepare('DELETE FROM cal_links WHERE id = ?').bind(id).run();
    return json({ ok: true });
  },
};

// ---------- iCalendar text ----------
const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const dateOnly = (d) => d.replace(/-/g, '');
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

// Lines longer than 75 octets are folded (RFC 5545 3.1), without splitting a character.
function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let cur = '';
  for (const ch of line) {
    if (enc.encode(cur + ch).length > (parts.length ? 74 : 75)) { parts.push(cur); cur = ''; }
    cur += ch;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

export function icsFor(items, { name = 'Dogear', now = Date.now() } = {}) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//adrianlam.com//Dogear calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(name)}`, 'X-WR-TIMEZONE:Australia/Melbourne', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const x of items) {
    lines.push('BEGIN:VEVENT', `UID:${esc(x.id)}@dogear.adrianlam.com`, `DTSTAMP:${stamp(now)}`);
    if (x.all_day || !x.start_time) {
      lines.push(`DTSTART;VALUE=DATE:${dateOnly(x.day)}`, `DTEND;VALUE=DATE:${dateOnly(addDays(x.end || x.day, 1))}`);
    } else {
      const start = zoned(x.day, x.start_time);
      const end = x.end_time ? zoned(x.end || x.day, x.end_time) : start + 3600e3;
      lines.push(`DTSTART:${stamp(start)}`, `DTEND:${stamp(Math.max(end, start + 60e3))}`);
    }
    lines.push(`SUMMARY:${esc(x.title)}`);
    if (x.place) lines.push(`LOCATION:${esc(x.place)}`);
    const notes = [x.notes, x.people && x.people.length ? `With ${x.people.join(', ')}` : '', x.sub].filter(Boolean).join('\n');
    if (notes) lines.push(`DESCRIPTION:${esc(notes)}`);
    if (x.url) lines.push(`URL:${esc(x.url)}`);
    if (x.kind && x.kind !== 'event') lines.push(`CATEGORIES:${esc(x.kind)}`);
    lines.push('TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

// GET /cal/<token>.ics (no sign-in: the token is the key).
export async function serveFeed(request, env, ctx, token) {
  if (!TOKEN.test(token)) return error(404, 'not_found', 'No such calendar');
  const row = await env.DB.prepare('SELECT id, user_id, email, used_at FROM cal_links WHERE token_hash = ?').bind(await sha256(token)).first();
  if (!row) return error(404, 'not_found', 'No such calendar (the link may have been reset)');
  const inner = { ...(ctx || {}) };
  if (row.user_id !== 'owner') {
    // Someone invited: still only while Collar has them invited to Dogear.
    let user = null;
    try { user = row.email && env.COLLAR ? await collarUser(env, row.email) : null; } catch (err) {
      if (err instanceof CollarUnavailable) return error(503, 'collar_unavailable', 'Try again in a minute');
      throw err;
    }
    if (!user || String(user.userId) !== row.user_id) return error(404, 'not_found', 'No such calendar');
    inner.member = user;
  }
  const today = localDay();
  const r = await calendarRange(env, inner, addDays(today, -31), addDays(today, 365));
  const t = Date.now();
  if (!row.used_at || t - row.used_at > 3600e3) {
    const p = env.DB.prepare('UPDATE cal_links SET used_at = ? WHERE id = ?').bind(t, row.id).run();
    if (ctx && ctx.waitUntil) ctx.waitUntil(p); else await p;
  }
  return new Response(icsFor(r.items, { name: r.user.owner ? 'Dogear' : 'Dogear (family)' }), {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'cache-control': 'private, max-age=900',
      'x-content-type-options': 'nosniff',
      'content-disposition': 'inline; filename="dogear.ics"',
    },
  });
}
