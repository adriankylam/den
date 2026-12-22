// Phone app tokens, bound to one person and one app. Format: cl1_<43 base64url chars>
// (256 random bits). Only its SHA-256 is stored, so a leaked database can't sign anyone in.
// Removing or pausing a person deletes their tokens, which signs out every phone at once.
//
// The owner's phones in Dogear and Schnauzer have the app's own prefix instead (apps.js
// ownerToken): dg1_ or sz1_ and 40 letters and digits. Those apps kept such tokens themselves
// before Collar did, so adoptOwnerDevice takes over an old one by its hash and the phone stays
// linked.

import { CollarError, newId, userById, publicUser, audit, ensureOwner } from './store.js';
import { APPS } from './apps.js';

const PREFIX = 'cl1_';
const TOKEN_RE = /^cl1_[A-Za-z0-9_-]{43}$/;
// A phone nobody has used for this long has to be linked again, so a lost or sold one
// doesn't stay signed in for good.
export const IDLE_MS = 90 * 86400e3;
const MAX_OWNER_DEVICES = 20; // per app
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

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
// n random letters and digits. Bytes from 248 up are skipped so each one is equally likely.
function random62(n) {
  let out = '';
  while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) if (b < 248 && out.length < n) out += ABC[b % 62];
  return out;
}

const isToken = (app, token) => typeof token === 'string'
  && (TOKEN_RE.test(token) || (!!APPS[app]?.ownerToken && token.startsWith(APPS[app].ownerToken) && /^[A-Za-z0-9]{40}$/.test(token.slice(APPS[app].ownerToken.length))));

async function ownerFor(env, app) {
  if (!APPS[app]?.ownerToken) throw new CollarError('no_owner_phones', `Collar keeps no owner phones for "${app}"`, 404);
  await ensureOwner(env);
  const u = await env.DB.prepare('SELECT * FROM users WHERE owner = 1 LIMIT 1').first();
  if (!u) throw new CollarError('no_owner', 'Collar has no owner yet (OWNER_EMAIL)', 503);
  return u;
}

export async function listOwnerDevices(env, app) {
  return listDevices(env, { app, userId: (await ownerFor(env, app)).id });
}

export async function issueOwnerDevice(env, app, label = '') {
  const u = await ownerFor(env, app);
  if ((await listDevices(env, { app, userId: u.id })).length >= MAX_OWNER_DEVICES) {
    throw new CollarError('too_many_devices', `You can link up to ${MAX_OWNER_DEVICES} devices. Remove one first.`, 409);
  }
  const token = APPS[app].ownerToken + random62(40);
  return { ...await saveDevice(env, app, u.id, label, await hashToken(token)), token };
}

export async function revokeOwnerDevice(env, app, id) {
  return revokeDevice(env, id, { app, userId: (await ownerFor(env, app)).id });
}

// Take over a phone an app linked itself: { hash (hex SHA-256), label, createdAt, usedAt (ms) }.
// Each one is taken once. Asking again after it was removed doesn't bring it back.
export async function adoptOwnerDevice(env, app, { hash, label = '', createdAt, usedAt } = {}) {
  const u = await ownerFor(env, app);
  if (!/^[0-9a-f]{64}$/.test(String(hash))) throw new CollarError('bad_hash', 'That is not a device hash');
  const id = `d_${hash.slice(0, 24)}`;
  if (await env.DB.prepare(`SELECT id FROM audit WHERE action = 'device_adopt' AND target = ? LIMIT 1`).bind(id).first()) return { id };
  const iso = (ms) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null);
  const bytes = new Uint8Array(hash.match(/../g).map((x) => parseInt(x, 16)));
  await env.DB.prepare(`INSERT OR IGNORE INTO devices (id, user_id, app, label, hash, created_at, used_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, u.id, app, String(label).slice(0, 80), b64url(bytes), iso(createdAt) || new Date().toISOString(), iso(usedAt)).run();
  await audit(env, { actor: u.id, app, action: 'device_adopt', target: id, detail: { label: String(label).slice(0, 80) } });
  return { id };
}

async function saveDevice(env, app, userId, label, hash) {
  const id = newId('d');
  const at = new Date().toISOString();
  const name = String(label).slice(0, 80);
  await env.DB.prepare(`INSERT INTO devices (id, user_id, app, label, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(id, userId, app, name, hash, at).run();
  await audit(env, { actor: userId, app, action: 'device_add', target: id, detail: { label: name } });
  return { id, label: name, createdAt: at };
}

export async function issueDevice(env, app, userId, label = '') {
  if (!APPS[app]) throw new CollarError('unknown_app', `Collar doesn't know the app "${app}"`, 404);
  const u = await userById(env, userId);
  if (!u || u.status === 'removed' || u.status === 'paused') throw new CollarError('not_allowed', 'That person has no access', 403);
  const token = PREFIX + b64url(crypto.getRandomValues(new Uint8Array(32)));
  // The token is shown once; only the hash is kept.
  return { ...await saveDevice(env, app, u.id, label, await hashToken(token)), token };
}

// Token -> the person and device, or null. Checks the app, so a Dogear token can't open Pedigree.
export async function verifyDevice(env, app, token) {
  if (!isToken(app, token)) return null;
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
