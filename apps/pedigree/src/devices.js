// The iPhone app signs in with a per-device token instead of Cloudflare Access. Collar makes the
// token (cl1_...) when the person links a phone in Settings on the web (behind Access); it is
// shown once as a QR code and only its hash is kept, in Collar. The app sends it as
// "Authorization: Bearer cl1_..." to /api/app/v1/*, which the Worker maps to the same /api/v1
// routes as that person. Pausing or removing someone in Collar ends their tokens too.

import { json, error } from '../../../packages/kit/http.js';

const BEARER = /^Bearer\s+(cl1_[A-Za-z0-9_-]{20,100})$/i;
export const MAX_DEVICES = 10; // per person

// The person ({ userId, email, deviceId, label }) for a valid bearer token, or null.
export async function deviceFromRequest(request, env) {
  const m = BEARER.exec(request.headers.get('authorization') || '');
  if (!m) return null;
  const r = await env.COLLAR.verifyDeviceToken(m[1]);
  if (!r || !r.ok || !r.user) return null;
  return { id: r.user.deviceId, email: r.user.email, userId: r.user.userId, label: r.user.label };
}

const out = (d) => ({ id: d.id, name: d.label || 'Phone', createdAt: d.createdAt, usedAt: d.usedAt || null });

export const deviceRoutes = {
  'GET /api/v1/devices': async (req, env, ctx) => {
    const r = await env.COLLAR.listDevices(ctx.user.userId);
    if (!r.ok) return error(502, 'collar', r.error || 'The people service didn\'t answer');
    return json({ devices: r.devices.map(out) });
  },
  'POST /api/v1/devices': async (req, env, ctx) => {
    if (ctx.device) return error(403, 'web_only', 'Link new devices from the website');
    let body = {};
    try { body = await req.json(); } catch { /* empty body is fine */ }
    const name = String(body.name || 'iPhone').trim().slice(0, 60) || 'iPhone';
    const list = await env.COLLAR.listDevices(ctx.user.userId);
    if (list.ok && list.devices.length >= MAX_DEVICES) return error(409, 'too_many_devices', `You can link up to ${MAX_DEVICES} devices. Remove one first.`);
    const r = await env.COLLAR.issueDeviceToken({ userId: ctx.user.userId, label: name });
    if (!r.ok) return error(r.status && r.status < 500 ? r.status : 502, r.code || 'collar', r.error || 'The people service didn\'t answer');
    const server = new URL(req.url).origin;
    const pair = `pedigree://pair?server=${encodeURIComponent(server)}&token=${encodeURIComponent(r.device.token)}&name=${encodeURIComponent(name)}`;
    return json({ device: out(r.device), token: r.device.token, pair }, { status: 201 });
  },
  'DELETE /api/v1/devices/:id': async (req, env, ctx, { id }) => {
    const r = await env.COLLAR.revokeDevice({ id, userId: ctx.user.userId });
    if (!r.ok) return error(r.status === 404 ? 404 : 502, r.code || 'collar', r.error || 'No such device');
    return json({ ok: true });
  },
};
