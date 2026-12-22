// Pedigree Worker: /api/* only (everything else is static files from public/).
//   /api/app/v1/*  the iPhone app: a per-device token (src/devices.js, kept in Collar), then
//                  the same routes
//   /api/v1/*      everything else: Access sign-in, then the person must be invited to
//                  Pedigree in Collar, rate limit, write guard, then src/api.js
// No cron and no queues.

import { WorkerEntrypoint } from 'cloudflare:workers';
import { error } from '../../../packages/kit/http.js';
import { ensureSchema } from './db.js';
import { makeApi } from './api.js';
import { signedIn, loadUser, cleanEmail, CollarUnavailable } from './roles.js';
import { deviceFromRequest } from './devices.js';
import { isLocal, ownPage, limited, limitedByAddress } from '../../../packages/kit/web.js';
import { pedigreeToday } from './today.js';
import { calendarBirthdays, calendarPeople } from './calendar.js';
import { recordTime } from '../../../packages/kit/timespent.js';

const api = makeApi();
const SERVICE_READS = /^\/api\/v1\/health\/?$/;

// Writes must come from the app's own page. Uploads send the file's own type instead of JSON.
const writeGuard = (request, url) => ownPage(request, url, 'x-pedigree', { anyType: url.pathname.endsWith('/media') && request.method === 'PUT' });

async function schemaOr500(env) {
  try { await ensureSchema(env.DB); return null; } catch (err) {
    console.error('schema upgrade failed', err && err.stack || err);
    return error(500, 'db_upgrade_failed', `The database upgrade failed: ${String(err && err.message || err).slice(0, 300)}`);
  }
}

function collarDown(err) {
  if (!(err instanceof CollarUnavailable)) throw err;
  console.error('collar', err.message);
  return error(503, 'collar_down', 'Sign-in checks are not answering. Try again in a minute.', { headers: { 'retry-after': '30' } });
}

export async function handle(request, env, ctx, { apiImpl = api } = {}) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
  if (url.pathname.startsWith('/api/app/')) return handleApp(request, env, ctx, url, apiImpl);

  let who = await signedIn(request, env);
  // wrangler dev and tests only (no Access in front): DEV_EMAIL, or x-dev-email to act as
  // someone else.
  if (who.fail && env.DEV_EMAIL && !env.ACCESS_AUD && isLocal(url)) who = { email: cleanEmail(request.headers.get('x-dev-email') || env.DEV_EMAIL) };
  if (who.fail) return error(401, who.fail, who.message);

  const write = !['GET', 'HEAD'].includes(request.method);
  if (who.service) {
    if (write || !SERVICE_READS.test(url.pathname)) return error(403, 'read_only', 'This token can only read health');
    const fail = await schemaOr500(env);
    if (fail) return fail;
    return (await apiImpl(request, env, { ...ctx, user: { email: 'service', admin: false, prefs: {} } })) || error(404, 'not_found', 'Not found');
  }
  if (write && !writeGuard(request, url)) return error(403, 'cross_site', 'Changes must come from the Pedigree page');
  const slow = await limited(env.API_LIMIT, `api:${who.email}`);
  if (slow) return slow;
  const fail = await schemaOr500(env);
  if (fail) return fail;
  if (!env.COLLAR) return error(503, 'not_set_up', 'The pedigree Worker has no COLLAR binding');
  let user;
  try { user = await loadUser(env, who.email, ctx); } catch (err) { return collarDown(err); }
  if (!user) return error(403, 'not_invited', `${who.email} hasn't been invited (or is paused). Ask whoever runs the family tree to add you.`);
  if (url.pathname === '/api/v1/time') return recordTime(request, env, 'pedigree', who.email);
  const res = await apiImpl(request, env, { ...ctx, user });
  return res || error(404, 'not_found', 'Not found');
}

const APP_PATH = /^\/api\/app(\/v1\/.*)$/;

async function handleApp(request, env, ctx, url, apiImpl) {
  const m = APP_PATH.exec(url.pathname);
  if (!m || m[1].startsWith('/v1/devices') || m[1].includes('/members')) return error(404, 'not_found', 'Not found');
  const busy = await limitedByAddress(env.API_LIMIT, request); // before the token lookup
  if (busy) return busy;
  const fail = await schemaOr500(env);
  if (fail) return fail;
  if (!env.COLLAR) return error(503, 'not_set_up', 'The pedigree Worker has no COLLAR binding');
  let device;
  let user;
  try {
    device = await deviceFromRequest(request, env);
    if (!device) return error(401, 'device_signin', 'This device is not linked (or was removed). Link it again from Settings on the web.');
    const slow = await limited(env.API_LIMIT, `app:${device.id}`);
    if (slow) return slow;
    user = await loadUser(env, device.email, ctx);
  } catch (err) { return collarDown(err); }
  if (!user) return error(403, 'not_invited', 'Your access was removed or paused.');
  const write = !['GET', 'HEAD'].includes(request.method);
  const type = request.headers.get('content-type');
  if (write && !m[1].endsWith('/media') && type && !/^application\/json\b/i.test(type)) return error(415, 'bad_type', 'Send JSON');
  const inner = new URL(url);
  inner.pathname = `/api${m[1]}`;
  const res = await apiImpl(new Request(inner, request), env, { ...ctx, user, device });
  return res || error(404, 'not_found', 'Not found');
}

// For Kennel only (its PEDIGREE service binding; nothing on the internet can reach this): the
// homepage's Pedigree card.
export class PedigreeHome extends WorkerEntrypoint {
  async today() { await ensureSchema(this.env.DB); return pedigreeToday(this.env.DB); }
  async fetch() { return error(404, 'not_found', 'Use the RPC methods'); }
}

// For Dogear's family calendar only (its PEDIGREE service binding): birthdays of the people
// chosen in Dogear (immediate family plus picked people, living only), and a name search for
// picking them. Read only; see src/calendar.js.
export class PedigreeCalendar extends WorkerEntrypoint {
  async birthdays(opts = {}) { await ensureSchema(this.env.DB); return calendarBirthdays(this.env, opts, this.ctx); }
  async people(opts = {}) { await ensureSchema(this.env.DB); return calendarPeople(this.env, opts, this.ctx); }
  async fetch() { return error(404, 'not_found', 'Use the RPC methods'); }
}

export default {
  fetch: (request, env, ctx) => handle(request, env, ctx),
};
