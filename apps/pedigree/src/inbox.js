// Notifications: a row in each person's in-app list, plus a push to their devices if they
// turned that on (prefs.push, default on). Email only reaches addresses verified in Cloudflare
// Email Routing, so it is used for the owner alone (prefs.email).

import { json } from '../../../packages/kit/http.js';
import { pushTo } from './push.js';
import { emailReady, sendEmail } from '../../../packages/kit/notify.js';

const KEEP = 200; // per person

// items: one notification for several people. Never throws (a failed push is only logged).
export function notify(env, ctx, emails, { tree = null, kind, xref = null, ref = null, text, url = '/' }, { except = null } = {}) {
  const to = [...new Set(emails.filter((e) => e && e !== except))];
  if (!to.length) return;
  const now = Date.now();
  const work = (async () => {
    await env.DB.batch(to.map((email) => env.DB.prepare('INSERT INTO notes_in (email, tree, kind, xref, ref, text, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(email, tree, kind, xref, ref, String(text).slice(0, 300), now)));
    const prefs = await Promise.all(to.map((e) => env.DB.prepare('SELECT prefs FROM users WHERE email = ?').bind(e).first()));
    const pushList = [];
    const mailList = [];
    to.forEach((email, i) => {
      let p = {};
      try { p = JSON.parse((prefs[i] && prefs[i].prefs) || '{}'); } catch { p = {}; }
      const kinds = p.kinds || {};
      if (kinds[kind] === false) return;
      if (p.push !== false) pushList.push(email);
      if (p.email && email === String(env.ALLOWED_EMAIL || '').toLowerCase()) mailList.push(email);
    });
    if (pushList.length) await pushTo(env, pushList, { title: 'Pedigree', body: String(text).slice(0, 200), url, tag: `${kind}:${ref || xref || ''}` });
    if (mailList.length && emailReady(env)) await sendEmail(env, `Pedigree: ${String(text).slice(0, 80)}`, `${text}\n\n${env.APP_URL || 'https://pedigree.adrianlam.com'}${url}`);
  })().catch((err) => console.error('notify failed', err && err.stack || err));
  if (ctx && ctx.waitUntil) ctx.waitUntil(work);
  return work;
}

export const inboxRoutes = {
  'GET /api/v1/notifications': async (req, env, ctx, p, url) => {
    const before = Number(url.searchParams.get('before')) || 9e15;
    const { results } = await env.DB.prepare('SELECT id, tree, kind, xref, ref, text, at, read FROM notes_in WHERE email = ? AND id < ? ORDER BY id DESC LIMIT 50')
      .bind(ctx.user.email, before).all();
    return json({ notifications: results.map((r) => ({ ...r, read: !!r.read })) });
  },
  'POST /api/v1/notifications/read': async (req, env, ctx) => {
    let body = {};
    try { body = await req.json(); } catch { /* all */ }
    const upto = Number(body.upto) || 9e15;
    // Only unread rows are touched (and the list is trimmed to the newest KEEP).
    await env.DB.batch([
      env.DB.prepare('UPDATE notes_in SET read = 1 WHERE email = ? AND id <= ? AND read = 0').bind(ctx.user.email, upto),
      env.DB.prepare(`DELETE FROM notes_in WHERE email = ? AND id < (SELECT id FROM notes_in WHERE email = ? ORDER BY id DESC LIMIT 1 OFFSET ${KEEP - 1})`).bind(ctx.user.email, ctx.user.email),
    ]);
    return json({ ok: true });
  },
};

// Unread count for the bell (capped, so it reads at most 100 index rows).
export async function unread(env, email) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM notes_in WHERE email = ? AND read = 0 ORDER BY id DESC LIMIT 100)').bind(email).first();
  return r ? r.n : 0;
}
