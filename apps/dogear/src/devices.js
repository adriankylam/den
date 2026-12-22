// Phone and tablet apps sign in with a per-device token instead of Cloudflare Access.
// A token is made in Settings (behind Access), shown once as a QR code, and Collar keeps only
// its hash (one list of every linked phone, in Kennel under People). The app sends it as
// "Authorization: Bearer ..." to /api/app/v1/*, which the Worker maps to the same /api/v1
// routes. The owner's tokens start dg1_, invited people's cl1_.

import { json, error } from '../../../packages/kit/http.js';
import { ownerDevice, ownerDevices, linkOwnerDevice, unlinkOwnerDevice } from '../../../packages/kit/owner-devices.js';

const TOKEN_RE = /^dg1_[A-Za-z0-9]{40}$/;
const IDLE_MS = 90 * 86400e3;

// Owner phones linked before Collar kept them. Each moves to Collar when it is next seen, or
// when the list is opened, and then leaves this table.
const old = (env) => {
  const shape = (r) => r && { id: r.id, name: r.name, hash: r.hash, created: r.created_at, used: r.last_used_at };
  const since = Date.now() - IDLE_MS;
  return {
    find: async (hash) => shape(await env.DB.prepare('SELECT * FROM devices WHERE hash = ? AND COALESCE(last_used_at, created_at) > ?').bind(hash, since).first()),
    all: async () => (await env.DB.prepare('SELECT * FROM devices WHERE COALESCE(last_used_at, created_at) > ? LIMIT 20').bind(since).all()).results.map(shape),
    remove: (id) => env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(id).run(),
  };
};

// { id, name } for a valid owner token, or null.
export async function deviceFromRequest(request, env) {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') || '');
  return m && TOKEN_RE.test(m[1]) ? ownerDevice(env, m[1], old(env)) : null;
}

// People invited through Collar link their phones with Collar device tokens (cl1_...), which
// Collar checks, saying who the person is.
const COLLAR_TOKEN_RE = /^cl1_[A-Za-z0-9_-]{43}$/;

// -> the Collar user (as whoami gives it, with scopes) for a cl1_ bearer token, or null.
export async function collarDeviceUser(request, env, collarUser) {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') || '');
  if (!m || !COLLAR_TOKEN_RE.test(m[1]) || !env.COLLAR) return null;
  const r = await env.COLLAR.verifyDeviceToken(m[1]);
  if (!r || !r.ok || !r.user || !r.user.email) return null;
  const user = await collarUser(env, r.user.email);
  return user ? { user, deviceId: r.user.deviceId } : null;
}

function collarFail(r) {
  return error(r && r.status >= 400 && r.status < 600 ? r.status : 503, (r && r.code) || 'collar_unavailable', (r && r.error) || 'The shared sign-in did not answer. Try again in a minute.');
}

async function nameFrom(req) {
  let body = {};
  try { body = await req.json(); } catch { /* empty body is fine */ }
  return String((body && body.name) || 'iPhone').trim().slice(0, 60) || 'iPhone';
}

// The answer to "link a phone": the token, and the link its QR code holds. Shown once.
function linked(req, device, name) {
  const pair = `dogear://pair?server=${encodeURIComponent(new URL(req.url).origin)}&token=${device.token}&name=${encodeURIComponent(name)}`;
  return json({ device: { id: device.id, name, created_at: Date.now(), last_used_at: null }, token: device.token, pair }, { status: 201 });
}

const memberDeviceRoutes = {
  'GET': async (req, env, ctx) => {
    const r = await env.COLLAR.listDevices(ctx.member.userId);
    if (!r || !r.ok) return collarFail(r);
    return json({ devices: r.devices.map((d) => ({ id: d.id, name: d.label || 'Device', created_at: Date.parse(d.createdAt) || null, last_used_at: d.usedAt ? Date.parse(d.usedAt) : null })) });
  },
  'POST': async (req, env, ctx) => {
    const name = await nameFrom(req);
    const r = await env.COLLAR.issueDeviceToken({ userId: ctx.member.userId, label: name });
    return r && r.ok ? linked(req, r.device, name) : collarFail(r);
  },
  'DELETE': async (req, env, ctx, id) => {
    const r = await env.COLLAR.revokeDevice({ id, userId: ctx.member.userId });
    if (!r || !r.ok) return collarFail(r);
    return json({ ok: true });
  },
};

// Routes under /api/v1/devices: only reachable through Access (a device token can't make more).
export const deviceRoutes = {
  'GET /api/v1/devices': async (req, env, ctx) => {
    if (ctx && ctx.member) return memberDeviceRoutes.GET(req, env, ctx);
    const r = await ownerDevices(env, old(env));
    if (!r.ok) return collarFail(r);
    return json({ devices: r.devices.map((d) => ({ id: d.id, name: d.name, created_at: d.created, last_used_at: d.used })) });
  },
  'POST /api/v1/devices': async (req, env, ctx) => {
    if (ctx && ctx.member) return memberDeviceRoutes.POST(req, env, ctx);
    const name = await nameFrom(req);
    const r = await linkOwnerDevice(env, name);
    return r.ok ? linked(req, r.device, name) : collarFail(r);
  },
  'DELETE /api/v1/devices/:id': async (req, env, ctx, { id }) => {
    if (ctx && ctx.member) return memberDeviceRoutes.DELETE(req, env, ctx, id);
    const r = await unlinkOwnerDevice(env, id);
    return r.ok ? json({ ok: true }) : collarFail(r);
  },
};
