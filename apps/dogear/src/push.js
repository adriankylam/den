// Browser alerts for task reminders: which browsers get them, and sending through Howl
// (packages/kit/push.js). Works for browsers on computers and for Dogear added to an iPhone's
// Home Screen.
import { json, error } from '../../../packages/kit/http.js';
import { browserSub, pushBrowsers, vapidKeys } from '../../../packages/kit/push.js';

export const pushRoutes = {
  'GET /api/v1/push/key': async (req, env) => json({ key: (await vapidKeys(env)).pub }),

  'POST /api/v1/push/subscribe': async (req, env) => {
    let body;
    try { body = await req.json(); } catch { return error(400, 'bad_request', 'Send JSON'); }
    const s = browserSub(body && body.subscription);
    if (!s) {
      return error(400, 'bad_request', 'That is not a push subscription from a known browser');
    }
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subs').first(); // at most 20 rows
    const exists = await env.DB.prepare('SELECT id FROM push_subs WHERE endpoint = ?').bind(s.endpoint).first();
    if (!exists && n >= 20) return error(409, 'too_many', 'Up to 20 devices can get reminders. Turn one off first.');
    const name = String(body.name || 'Browser').slice(0, 60);
    await env.DB.prepare(`INSERT INTO push_subs (endpoint, p256dh, auth, name, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, name = excluded.name`)
      .bind(s.endpoint, s.p256dh, s.auth, name, Date.now()).run();
    return json({ ok: true });
  },

  'POST /api/v1/push/unsubscribe': async (req, env) => {
    let body = {};
    try { body = await req.json(); } catch { /* empty */ }
    await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(String(body.endpoint || '')).run();
    return json({ ok: true });
  },

  'POST /api/v1/push/test': async (req, env) => {
    const sent = await sendToAll(env, { title: 'Dogear', body: 'Reminders work on this device.', url: '/#/tasks', tag: 'test' });
    return json(sent);
  },
};

export async function sendToAll(env, message) {
  const { results } = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subs LIMIT 20').all();
  const { sent, gone } = await pushBrowsers(env, results, message);
  for (const e of gone) await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(e).run();
  return { devices: results.length, sent };
}
