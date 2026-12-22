// The owner's linked phones, kept by Collar (one list, in Kennel under People). For an app whose
// owner tokens have their own prefix (Dogear dg1_, Schnauzer sz1_) and a COLLAR binding with
// props { app }.
//
// Both apps used to keep these phones themselves. `old` reads what is left there, and each
// phone moves to Collar the first time it is seen, without being linked again:
//   { find(hash) -> row | null, all() -> rows, remove(id) }, row = { id, name, hash, created, used } (ms)

import { CollarUnavailable } from './collar.js';

const CACHE_MS = 60_000; // a removed phone is out within a minute
const GRACE_MS = 3600_000; // while Collar can't answer, a phone it knew this recently stays in
const MAX = 100;
const cache = new Map(); // hash -> { at, device }

export async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Collar's answer, or { ok: false } when it can't be reached.
async function asked(call) {
  try { return (await call()) || { ok: false, error: 'no answer' }; } catch (err) { return { ok: false, error: String(err && err.message || err) }; }
}

// true once Collar has the phone and the app's own copy is gone.
async function move(env, old, row) {
  const r = await asked(() => env.COLLAR.adoptOwnerDevice({ hash: row.hash, label: row.name, createdAt: row.created, usedAt: row.used }));
  if (!r.ok) { console.warn('linked phone not moved to Collar yet:', r.error); return false; }
  await old.remove(row.id);
  return true;
}

// Bearer token -> { id, name }, or null when the phone isn't linked.
export async function ownerDevice(env, token, old, now = Date.now()) {
  const hash = await sha256hex(token);
  const hit = cache.get(hash);
  if (hit && now - hit.at < CACHE_MS) return hit.device;
  const keep = (user) => {
    const device = { id: user.deviceId, name: user.label };
    if (cache.size >= MAX) cache.delete(cache.keys().next().value);
    cache.set(hash, { at: now, device });
    return device;
  };
  const verify = () => asked(() => env.COLLAR.verifyDeviceToken(token));
  let r = await verify();
  if (r.ok && r.user && r.user.owner) return keep(r.user);
  if (r.ok) cache.delete(hash);
  const row = await old.find(hash);
  if (row) {
    if (!(await move(env, old, row))) return { id: row.id, name: row.name };
    r = await verify();
    if (r.ok) return r.user && r.user.owner ? keep(r.user) : null;
  }
  if (r.ok) return null;
  if (hit && now - hit.at < GRACE_MS) return hit.device;
  throw new CollarUnavailable(r.error || 'Collar did not answer');
}

// Every linked phone: { ok, devices: [{ id, name, created, used }] } (ms), or Collar's error.
export async function ownerDevices(env, old) {
  for (const row of await old.all()) await move(env, old, row);
  const r = await asked(() => env.COLLAR.ownerDevices());
  if (!r.ok) return r;
  return { ok: true, devices: r.devices.map((d) => ({ id: d.id, name: d.label || 'Device', created: Date.parse(d.createdAt) || null, used: d.usedAt ? Date.parse(d.usedAt) : null })) };
}

export const linkOwnerDevice = (env, label) => asked(() => env.COLLAR.issueOwnerDevice({ label }));

export async function unlinkOwnerDevice(env, id) {
  const r = await asked(() => env.COLLAR.revokeOwnerDevice({ id }));
  if (r.ok) for (const [k, v] of cache) if (v.device.id === id) cache.delete(k);
  return r;
}

export function clearOwnerDevices() { cache.clear(); }
