// Schnauzer's API. Only /api/* reaches this script; the pages are static and hold no data.
//
//   POST /api/home/report        the reporter (its own key; Access Bypass on /api/home)
//   GET  /api/v1/status          latest report, open problems, activity
//   GET  /api/v1/history?host=&hours=   CPU, memory and fullest disk over time
//   GET, POST, DELETE /api/v1/devices   linked iPhones (see devices.js)
//   /api/app/v1/*                the iPhone app (its own key; Access Bypass on /api/app)
import { router, json, error } from '../../../packages/kit/http.js';
import { verifyAccess, signinReason } from '../../../packages/kit/access.js';
import { CollarUnavailable } from '../../../packages/kit/collar.js';
import { shapeReport, MAX_BODY } from './shape.js';
import { deviceFrom, cleanName, pairLink, old } from './devices.js';
import { ownerDevices, linkOwnerDevice, unlinkOwnerDevice, sha256hex } from '../../../packages/kit/owner-devices.js';

const flock = (env) => env.FLOCK.get(env.FLOCK.idFromName('home'));

// Schnauzer holds only the SHA-256 of the reporter's key. Comparing hashes of a 256-bit random
// key leaks nothing useful through timing, and every character is still looked at.
export async function isReporter(request, env) {
  const want = String(env.REPORTER_KEY_HASH || '').trim().toLowerCase();
  const key = /^Bearer (\S{32,200})$/.exec(request.headers.get('authorization') || '')?.[1];
  if (!/^[0-9a-f]{64}$/.test(want) || !key) return false;
  const got = await sha256hex(key);
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

const owner = (handler) => async (request, env, ctx, params, url) => {
  const who = await verifyAccess(request, env);
  if (!who || who === 'service') return error(401, 'signin', `Sign in first (${signinReason(request, env)})`);
  return handler(request, env, ctx, params, url);
};

// Changes must come from Schnauzer's own page: another site can't send this header.
const change = (handler) => owner(async (request, ...rest) => (request.headers.get('x-schnauzer') === '1'
  ? handler(request, ...rest) : error(403, 'wrong_page', 'Use the Schnauzer page for this')));

const asked = (url) => [String(url.searchParams.get('host') || '').slice(0, 80), Math.min(720, Math.max(1, Number(url.searchParams.get('hours')) || 24))];

const collarFail = (r) => error(r.status >= 400 && r.status < 600 ? r.status : 503, r.code || 'collar_unavailable', r.status ? r.error : 'The shared sign-in did not answer. Try again in a minute.');

const app = (answer) => async (request, env, _ctx, _params, url) => {
  if (env.APP_LIMIT && !(await env.APP_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'app' })).success) return error(429, 'slow_down', 'Too many requests');
  let device;
  try { device = await deviceFrom(request, env, flock(env)); } catch (err) {
    if (err instanceof CollarUnavailable) return collarFail({});
    throw err;
  }
  return device ? answer(env, device, url) : error(401, 'not_linked', 'This iPhone is not linked');
};

const api = router({
  'POST /api/home/report': async (request, env) => {
    // The key first (one hash, no storage): strangers must not use up the reporter's allowance,
    // because missed reports raise a "Home is offline" alert.
    if (!(await isReporter(request, env))) return error(401, 'bad_key', 'Unknown reporter key');
    if (env.HOME_LIMIT && !(await env.HOME_LIMIT.limit({ key: 'home' })).success) return error(429, 'slow_down', 'Too many requests');
    const body = await request.text();
    if (body.length > MAX_BODY) return error(413, 'too_large', 'Report too large');
    let report = null;
    try { report = shapeReport(JSON.parse(body)); } catch { /* handled below */ }
    if (!report) return error(400, 'bad_report', 'Not a version 1 report');
    return json(await flock(env).report(report));
  },

  'GET /api/v1/status': owner(async (_req, env) => json(await flock(env).status())),

  'GET /api/v1/history': owner(async (_req, env, _ctx, _params, url) => json(await flock(env).history(...asked(url)))),

  'GET /api/v1/devices': owner(async (_req, env) => {
    const r = await ownerDevices(env, old(flock(env)));
    return r.ok ? json({ devices: r.devices.map((d) => ({ id: d.id, name: d.name, created: d.created, seen: d.used })) }) : collarFail(r);
  }),
  'POST /api/v1/devices': change(async (request, env, _ctx, _params, url) => {
    const { name } = await request.json().catch(() => ({})) || {};
    const label = cleanName(name);
    const r = await linkOwnerDevice(env, label);
    return r.ok ? json({ name: label, pair: pairLink(url.origin, r.device.token, label) }, { status: 201 }) : collarFail(r);
  }),
  'DELETE /api/v1/devices/:id': change(async (_req, env, _ctx, { id }) => {
    const r = await unlinkOwnerDevice(env, id);
    return r.ok ? json({ ok: true }) : collarFail(r);
  }),

  'GET /api/app/v1/status': app(async (env) => json(await flock(env).status())),
  'GET /api/app/v1/history': app(async (env, _device, url) => json(await flock(env).history(...asked(url)))),
  'DELETE /api/app/v1/link': app(async (env, device) => {
    const r = await unlinkOwnerDevice(env, device.id);
    return r.ok ? json({ ok: true }) : collarFail(r);
  }),
});

export default {
  async fetch(request, env, ctx) {
    return (await api(request, env, ctx)) || env.ASSETS.fetch(request);
  },
};
