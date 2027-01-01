// Personal API keys, for apps and services that can't sign in through Cloudflare Access:
// Shortcuts, Zapier, IFTTT, n8n, Home Assistant, scripts. Each key has one scope, and never
// reaches pages or settings (/api/ext/v1/* maps to /api/v1/quick/*):
//   tasks     the small tasks API (src/taskapi.js)
//   calendar  adding calendar events, nothing else (src/eventapi.js)
//   list      one to-do list, chosen when the key is made (src/listapi.js)
// Keys are made in Settings (behind Access), shown once, and only their SHA-256 hash is kept.
// Checking a key reads one indexed row.

import { json, error } from '../../../packages/kit/http.js';
import { sha256hex } from '../../../packages/kit/owner-devices.js';
import { access } from './roles.js';

export const MAX_KEYS = 20;
export const SCOPES = ['tasks', 'calendar', 'list'];
const KEY_RE = /^dgk_[A-Za-z0-9]{40}$/;
const SEEN_EVERY = 3600e3;
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function random62(n) {
  let out = '';
  while (out.length < n) {
    for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) if (b < 248 && out.length < n) out += ABC[b % 62];
  }
  return out;
}

// The key row for "Authorization: Bearer dgk_...", or null.
export async function keyFromRequest(request, env, ctx, now = Date.now()) {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') || '');
  if (!m || !KEY_RE.test(m[1])) return null;
  const row = await env.DB.prepare('SELECT id, name, scope, list_id, last_used_at FROM api_keys WHERE hash = ?').bind(await sha256hex(m[1])).first();
  if (!row) return null;
  if (!row.last_used_at || now - row.last_used_at > SEEN_EVERY) {
    const seen = env.DB.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').bind(now, row.id).run();
    if (ctx && ctx.waitUntil) ctx.waitUntil(seen); else await seen;
  }
  return row;
}

// /api/v1/keys: through Access only (device tokens and API keys can't reach it).
export const keyRoutes = {
  'GET /api/v1/keys': async (req, env) => {
    const { results } = await env.DB.prepare(`SELECT k.id, k.name, k.scope, k.created_at, k.last_used_at, p.name AS list FROM api_keys k
      LEFT JOIN projects p ON p.id = k.list_id ORDER BY k.created_at DESC LIMIT ${MAX_KEYS}`).all();
    return json({ keys: results });
  },
  'POST /api/v1/keys': async (req, env, ctx) => {
    let body = {};
    try { body = await req.json(); } catch { /* empty body is fine */ }
    const name = String(body.name || 'API key').trim().slice(0, 60) || 'API key';
    const scope = body.scope == null ? 'tasks' : body.scope;
    if (!SCOPES.includes(scope)) return error(400, 'bad_request', `scope must be one of: ${SCOPES.join(', ')}`);
    let list = null;
    if (scope === 'list') {
      list = await env.DB.prepare('SELECT id, name, space_id FROM projects WHERE id = ? AND archived = 0').bind(String(body.list_id || '')).first();
      if (!list || !(await access(env, ctx)).can(list.space_id, 'editor')) return error(400, 'bad_request', 'Pick the list the key is for');
    }
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM api_keys').first(); // at most MAX_KEYS rows
    if (n >= MAX_KEYS) return error(409, 'too_many_keys', `You can have up to ${MAX_KEYS} API keys. Remove one first.`);
    const key = `dgk_${random62(40)}`;
    const row = { id: random62(16), name, scope, list: list && list.name, created_at: Date.now(), last_used_at: null };
    await env.DB.prepare('INSERT INTO api_keys (id, name, scope, list_id, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(row.id, row.name, row.scope, list && list.id, await sha256hex(key), row.created_at).run();
    return json({ key: row, secret: key, base: `${new URL(req.url).origin}/api/ext/v1` }, { status: 201 });
  },
  'DELETE /api/v1/keys/:id': async (req, env, ctx, { id }) => {
    const r = await env.DB.prepare('DELETE FROM api_keys WHERE id = ?').bind(id).run();
    if (!r.meta || !r.meta.changes) return error(404, 'not_found', 'No such key');
    return json({ ok: true });
  },
};
