// Email in: Cloudflare Email Routing hands mail for the Howl address to this Worker, and it
// becomes an alert (Pushover's "email to push"). The subject is the title, the text is the
// message, and the first picture is attached.
//
// Options go after a + in the address (Email Routing's subaddressing must be on):
//   howl+p1@adrianlam.com            priority 1 (p-2, p-1, p0, p1, p2)
//   howl+kennel@...                  send as the app named "kennel" (else the Email app)
//   howl+p2+siren@...                emergency, siren sound (emergencies repeat every 60 s
//                                    for an hour)
// Settings > Email: on/off, and an optional list of senders allowed in.
import PostalMime from 'postal-mime';
import { settings } from './db.js';
import { createMessage, sniffImage, LIMITS } from './send.js';
import { isSound } from './sounds.js';
import { systemApp } from './owner.js';

export function parseAddress(to) {
  const local = String(to || '').split('@')[0].toLowerCase();
  const parts = local.split('+').slice(1);
  const out = { priority: 0, sound: null, app: null };
  for (const p of parts) {
    const m = /^p(-?[0-2])$/.exec(p);
    if (m) out.priority = Number(m[1]);
    else if (isSound(p)) out.sound = p;
    else if (/^[a-z0-9_-]{1,60}$/.test(p)) out.app = p;
  }
  return out;
}

export function textFromEmail(mail) {
  let t = (mail.text || '').trim();
  if (!t && mail.html) t = mail.html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  t = t.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  // Drop a quoted reply and the signature.
  t = t.split(/\n-- \n/)[0];
  return t.length > LIMITS.message ? t.slice(0, LIMITS.message - 1) + '…' : t;
}

export async function handleEmail(message, env, ctx) {
  const s = await settings(env.DB);
  if (!s.email.on) { message.setReject('Howl email is turned off'); return { ok: false }; }
  const from = String(message.from || '').toLowerCase();
  if (s.email.senders.length && !s.email.senders.some((x) => from === x || (x.startsWith('@') && from.endsWith(x)))) {
    message.setReject('This sender is not allowed to send Howl alerts');
    return { ok: false };
  }
  if (message.rawSize > 5_000_000) { message.setReject('Too large'); return { ok: false }; }
  const mail = await PostalMime.parse(message.raw);
  const opts = parseAddress(message.to);
  let app = null;
  if (opts.app) app = await env.DB.prepare('SELECT * FROM apps WHERE lower(name) = ?').bind(opts.app).first();
  if (!app && s.email.app) app = await env.DB.prepare('SELECT * FROM apps WHERE id = ?').bind(s.email.app).first();
  if (!app) app = await systemApp(env.DB, 'Email');
  const fields = {
    title: (mail.subject || '').slice(0, LIMITS.title) || `Email from ${mail.from && (mail.from.name || mail.from.address) || from}`,
    message: textFromEmail(mail) || '(no text)',
    priority: opts.priority,
  };
  if (opts.sound) fields.sound = opts.sound;
  if (opts.priority === 2) { fields.retry = 60; fields.expire = 3600; }
  let attachment = null;
  for (const a of mail.attachments || []) {
    const bytes = a.content instanceof ArrayBuffer ? new Uint8Array(a.content) : typeof a.content === 'string' ? new TextEncoder().encode(a.content) : new Uint8Array(a.content);
    const type = sniffImage(bytes);
    if (type && bytes.length <= LIMITS.attachment) { attachment = { bytes, type }; break; }
  }
  const r = await createMessage(env, ctx, { app, fields, attachment });
  if (!r.status) message.setReject(`Howl could not use this email: ${r.errors.join('; ')}`);
  return r;
}
