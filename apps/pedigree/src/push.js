// Browser alerts for notifications: which browsers each person turned them on in, and sending
// through Howl (packages/kit/push.js).
import { json, error } from '../../../packages/kit/http.js';
import { browserSub, pushBrowsers, vapidKeys } from '../../../packages/kit/push.js';

const MAX_SUBS = 10; // per person

export const pushRoutes = {
  'GET /api/v1/push/key': async (req, env) => json({ key: (await vapidKeys(env)).pub }),

  'POST /api/v1/push/subscribe': async (req, env, ctx) => {
    let body;
    try { body = await req.json(); } catch { return error(400, 'bad_request', 'Send JSON'); }
    const s = browserSub(body && body.subscription);
    if (!s) {
      return error(400, 'bad_request', 'That is not a push subscription from a known browser');
    }
    const { results } = await env.DB.prepare('SELECT endpoint FROM push_subs WHERE email = ? LIMIT 50').bind(ctx.user.email).all();
    if (!results.some((r) => r.endpoint === s.endpoint) && results.length >= MAX_SUBS) return error(409, 'too_many', `Up to ${MAX_SUBS} devices can get notifications. Turn one off first.`);
    await env.DB.prepare(`INSERT INTO push_subs (endpoint, email, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET email = excluded.email, p256dh = excluded.p256dh, auth = excluded.auth`)
      .bind(s.endpoint, ctx.user.email, s.p256dh, s.auth, Date.now()).run();
    return json({ ok: true });
  },

  'POST /api/v1/push/unsubscribe': async (req, env, ctx) => {
    let body = {};
    try { body = await req.json(); } catch { /* empty */ }
    await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ? AND email = ?').bind(String(body.endpoint || ''), ctx.user.email).run();
    return json({ ok: true });
  },

  'POST /api/v1/push/test': async (req, env, ctx) => json(await pushTo(env, [ctx.user.email], { title: 'Pedigree', body: 'Notifications work on this device.', url: '/', tag: 'test' })),
};

// Sends one message to every device of these people.
export async function pushTo(env, emails, message) {
  let devices = 0; let sent = 0;
  for (const email of emails.slice(0, 50)) {
    const { results } = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subs WHERE email = ? LIMIT 10').bind(email).all();
    const r = await pushBrowsers(env, results, message);
    devices += results.length; sent += r.sent;
    for (const e of r.gone) await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(e).run();
  }
  return { devices, sent };
}
