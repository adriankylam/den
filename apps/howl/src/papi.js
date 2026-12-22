// The Pushover-compatible API at /1/* (Access lets it through; the app token is the sign-in).
// Scripts written for api.pushover.net work by changing the host to howl.adrianlam.com.
//
//   POST /1/messages.json                      send (form, multipart with "attachment", or JSON)
//   GET  /1/receipts/:receipt.json             emergency receipt status
//   POST /1/receipts/:receipt/cancel.json      stop repeating an emergency alert
//   POST /1/receipts/cancel_by_tag/:tag.json   stop every emergency alert with that tag
//   POST /1/users/validate.json                check a user or group key (and device name)
//   GET  /1/sounds.json                        the sound names
//   GET  /1/apps/limits.json                   this month's limit for the app
//   POST /1/glances.json                       update widget data (title, text, subtext, count, percent)
//   GET  /1/groups/:group.json                 a group's name and devices
import { json } from '../../../packages/kit/http.js';
import { userKey } from './db.js';
import { SOUNDS } from './sounds.js';
import { appForToken, createMessage, readAttachment, resolveTargets, receiptStatus, pokeGlances, LIMITS } from './send.js';

const reply = (data, status = 200, headers = {}) => json(data, { status, headers });
const fail = (request, errors, status = 400, extra = {}) => reply({ ...extra, errors, status: 0, request }, status);

// Pushover accepts form fields, multipart and JSON; also query parameters on GETs.
export async function readFields(req, url) {
  const out = Object.fromEntries(url.searchParams);
  const type = req.headers.get('content-type') || '';
  if (req.method === 'GET' || req.method === 'HEAD') return out;
  try {
    if (/application\/json/i.test(type)) Object.assign(out, await req.json());
    else if (/multipart\/form-data|application\/x-www-form-urlencoded/i.test(type)) {
      const fd = await req.formData();
      for (const [k, v] of fd.entries()) out[k] = v;
    } else if (type === '') {
      const text = await req.text();
      if (text) Object.assign(out, Object.fromEntries(new URLSearchParams(text)));
    }
  } catch { return null; }
  return out;
}

function nextMonth(now) {
  const d = new Date(now);
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000);
}

function limitHeaders(app, now) {
  const m = new Date(now).toISOString().slice(0, 7);
  const used = app.month === m ? app.sent : 0;
  return {
    'x-limit-app-limit': String(app.monthly_limit),
    'x-limit-app-remaining': String(Math.max(0, app.monthly_limit - used)),
    'x-limit-app-reset': String(nextMonth(now)),
  };
}

export async function publicApi(req, env, ctx, url, { now = Date.now(), fetchFn = fetch } = {}) {
  const request = crypto.randomUUID();
  const path = url.pathname.replace(/\/+$/, '');
  const fields = await readFields(req, url);
  if (!fields) return fail(request, ['could not read the request body'], 400);
  const app = await appForToken(env.DB, String(fields.token || ''));
  if (!app) return fail(request, ['application token is invalid'], 400, { token: 'invalid' });

  if (env.PAPI_LIMIT) {
    const { success } = await env.PAPI_LIMIT.limit({ key: `app:${app.id}` });
    if (!success) return fail(request, ['too many requests; slow down'], 429);
  }

  if (path === '/1/messages.json' && req.method === 'POST') {
    const att = await readAttachment(fields);
    if (att.error) return fail(request, [att.error], 400, { attachment: 'invalid' });
    if (!fields.user) return fail(request, ['user identifier is invalid'], 400, { user: 'invalid' });
    const r = await createMessage(env, ctx, { app, key: String(fields.user), fields, attachment: att, now, fetchFn });
    if (!r.status) return fail(r.request, r.errors, r.http || 400);
    const fresh = await env.DB.prepare('SELECT * FROM apps WHERE id = ?').bind(app.id).first();
    const body = { status: 1, request: r.request };
    if (r.receipt) body.receipt = r.receipt;
    return reply(body, 200, limitHeaders(fresh, now));
  }

  let m = /^\/1\/receipts\/(r[a-z0-9]{29})\.json$/.exec(path);
  if (m && req.method === 'GET') {
    const msg = await env.DB.prepare('SELECT * FROM messages WHERE receipt = ? AND app_id = ?').bind(m[1], app.id).first();
    if (!msg) return fail(request, ['receipt not found; may be invalid or expired'], 404, { receipt: 'not found' });
    return reply({ ...receiptStatus(msg, await userKey(env.DB), now), request });
  }
  m = /^\/1\/receipts\/(r[a-z0-9]{29})\/cancel\.json$/.exec(path);
  if (m && req.method === 'POST') {
    const r = await env.DB.prepare('UPDATE messages SET cancelled = 1 WHERE receipt = ? AND app_id = ? AND acked_at IS NULL').bind(m[1], app.id).run();
    if (!r.meta.changes) {
      const exists = await env.DB.prepare('SELECT 1 FROM messages WHERE receipt = ? AND app_id = ?').bind(m[1], app.id).first();
      if (!exists) return fail(request, ['receipt not found; may be invalid or expired'], 404, { receipt: 'not found' });
    }
    return reply({ status: 1, request });
  }
  m = /^\/1\/receipts\/cancel_by_tag\/([^/]{1,100})\.json$/.exec(path);
  if (m && req.method === 'POST') {
    const tag = decodeURIComponent(m[1]);
    const r = await env.DB.prepare("UPDATE messages SET cancelled = 1 WHERE app_id = ? AND receipt IS NOT NULL AND acked_at IS NULL AND cancelled = 0 AND tags LIKE ? ESCAPE '\\'")
      .bind(app.id, `%,${tag.replace(/[\\%_]/g, (c) => '\\' + c)},%`).run();
    return reply({ status: 1, canceled: r.meta.changes, request });
  }

  if (path === '/1/users/validate.json' && req.method === 'POST') {
    const devices = String(fields.device || '').split(',').map((s) => s.trim()).filter(Boolean);
    const t = await resolveTargets(env.DB, String(fields.user || ''), devices);
    if (t.error) return fail(request, [t.error], 400, { user: 'invalid' });
    const isGroup = String(fields.user).startsWith('g');
    return reply({ status: 1, group: isGroup ? 1 : 0, devices: t.devices.map((d) => d.name), licenses: ['iOS', 'Desktop'], request });
  }

  if (path === '/1/sounds.json' && req.method === 'GET') return reply({ sounds: SOUNDS, status: 1, request });

  if (path === '/1/apps/limits.json' && req.method === 'GET') {
    const h = limitHeaders(app, now);
    return reply({ limit: Number(h['x-limit-app-limit']), remaining: Number(h['x-limit-app-remaining']), reset: Number(h['x-limit-app-reset']), status: 1, request }, 200, h);
  }

  if (path === '/1/glances.json' && req.method === 'POST') {
    const errors = [];
    const g = {};
    for (const [k, max] of [['title', 100], ['text', 100], ['subtext', 100]]) {
      if (fields[k] !== undefined) { g[k] = String(fields[k]); if (g[k].length > max) errors.push(`${k} is too long (${max} characters at most)`); }
    }
    for (const k of ['count', 'percent']) {
      if (fields[k] !== undefined && fields[k] !== '') {
        const n = Number(fields[k]);
        if (!Number.isInteger(n)) errors.push(`${k} must be a whole number`);
        else if (k === 'percent' && (n < 0 || n > 100)) errors.push('percent must be between 0 and 100');
        g[k] = n;
      }
    }
    if (!Object.keys(g).length) errors.push('send at least one of title, text, subtext, count, percent');
    const t = await resolveTargets(env.DB, String(fields.user || ''), fields.device ? [String(fields.device)] : []);
    if (t.error) errors.push(t.error);
    if (errors.length) return fail(request, errors, 400);
    const device = fields.device ? t.devices[0].id : '';
    const cur = await env.DB.prepare('SELECT * FROM glances WHERE device = ?').bind(device).first() || {};
    const row = { title: cur.title ?? null, text: cur.text ?? null, subtext: cur.subtext ?? null, count: cur.count ?? null, percent: cur.percent ?? null, ...g };
    await env.DB.prepare(`INSERT INTO glances (device, title, text, subtext, count, percent, updated) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(device) DO UPDATE SET title = excluded.title, text = excluded.text, subtext = excluded.subtext, count = excluded.count, percent = excluded.percent, updated = excluded.updated`)
      .bind(device, row.title, row.text, row.subtext, row.count, row.percent, now).run();
    // Tell the iPhone to refresh its widgets (a background push; iOS may hold it a while).
    const poke = pokeGlances(env, t.devices, { fetchFn }).catch(() => null);
    if (ctx && ctx.waitUntil) ctx.waitUntil(poke); else await poke;
    return reply({ status: 1, request });
  }

  m = /^\/1\/groups\/(g[a-z0-9]{29})\.json$/.exec(path);
  if (m && req.method === 'GET') {
    const g = await env.DB.prepare('SELECT * FROM groups WHERE key = ?').bind(m[1]).first();
    if (!g) return fail(request, ['group not found'], 404, { group: 'not found' });
    const ids = JSON.parse(g.devices || '[]');
    const { results } = await env.DB.prepare('SELECT id, name FROM devices').all();
    const user = await userKey(env.DB);
    return reply({ name: g.name, users: results.filter((d) => ids.includes(d.id)).map((d) => ({ user, device: d.name, memo: '', disabled: false })), status: 1, request });
  }

  return fail(request, ['not found'], 404);
}

export { LIMITS };
