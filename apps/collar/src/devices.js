// Phone app tokens, bound to one person and one app. Format: cl1_<43 base64url chars>
// (256 random bits). Only its SHA-256 is stored, so a leaked database can't sign anyone in.
// Removing or pausing a person deletes their tokens, which signs out every phone at once.

import { CollarError, newId, userById, publicUser, audit } from './store.js';
import { APPS } from './apps.js';

const PREFIX = 'cl1_';
const TOKEN_RE = /^cl1_[A-Za-z0-9_-]{43}$/;
// A phone nobody has used for this long has to be linked again, so a lost or sold one
// doesn't stay signed in for good.
export const IDLE_MS = 90 * 86400e3;
const USED_EVERY_MS = 3600e3; // stamp used_at at most hourly (saves D1 writes)

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hashToken(token) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return b64url(new Uint8Array(d));
}

export async function issueDevice(env, app, userId, label = '') {
  if (!APPS[app]) throw new CollarError('unknown_app', `Collar doesn't know the app "${app}"`, 404);
  const u = await userById(env, userId);
  if (!u || u.status === 'removed' || u.status === 'paused') throw new CollarError('not_allowed', 'That person has no access', 403);
  const token = PREFIX + b64url(crypto.getRandomValues(new Uint8Array(32)));
  const id = newId('d');
  const at = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO devices (id, user_id, app, label, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(id, u.id, app, String(label).slice(0, 80), await hashToken(token), at).run();
  await audit(env, { actor: u.id, app, action: 'device_add', target: id, detail: { label: String(label).slice(0, 80) } });
  // The token is shown once; only the hash is kept.
  return { id, token, label: String(label).slice(0, 80), createdAt: at };
}

// Token -> the person and device, or null. Checks the app, so a Dogear token can't open Pedigree.
export async function verifyDevice(env, app, token) {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null;
  const row = await env.DB.prepare(
    `SELECT d.id AS device_id, d.app, d.label, d.used_at, d.created_at AS linked_at, u.* FROM devices d JOIN users u ON u.id = d.user_id WHERE d.hash = ?`,
  ).bind(await hashToken(token)).first();
  if (!row || row.app !== app) return null;
  if (row.status !== 'active' && row.status !== 'invited') return null;
  if (Date.now() - Date.parse(row.used_at || row.linked_at) > IDLE_MS) {
    await env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(row.device_id).run();
    await audit(env, { actor: 'system', app, action: 'device_expire', target: row.device_id });
    return null;
  }
  if (!row.used_at || Date.now() - Date.parse(row.used_at) > USED_EVERY_MS) {
    await env.DB.prepare(`UPDATE devices SET used_at = ? WHERE id = ?`).bind(new Date().toISOString(), row.device_id).run();
  }
  return { ...publicUser(row), deviceId: row.device_id, label: row.label };
}

export async function listDevices(env, { app = null, userId = null } = {}) {
  const where = [];
  const args = [];
  if (app) { where.push('app = ?'); args.push(app); }
  if (userId) { where.push('user_id = ?'); args.push(userId); }
  const { results } = await env.DB.prepare(
    `SELECT id, user_id, app, label, created_at, used_at FROM devices ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC`,
  ).bind(...args).all();
  return results.map((r) => ({ id: r.id, userId: r.user_id, app: r.app, label: r.label, createdAt: r.created_at, usedAt: r.used_at }));
}

// Revoke one device. With userId/app set, only that person's device in that app can go.
export async function revokeDevice(env, id, { app = null, userId = null, by = null } = {}) {
  const row = await env.DB.prepare(`SELECT * FROM devices WHERE id = ?`).bind(String(id || '')).first();
  if (!row || (app && row.app !== app) || (userId && row.user_id !== userId)) throw new CollarError('not_found', 'No such device', 404);
  await env.DB.prepare(`DELETE FROM devices WHERE id = ?`).bind(row.id).run();
  await audit(env, { actor: by || userId, app: row.app, action: 'device_remove', target: row.id });
  return { removed: true };
}
