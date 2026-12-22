// Email to Adrian from an app's Worker, through Cloudflare Email Routing's send_email
// binding (free; it can only send to addresses verified in Email Routing). Copied into each
// app as src/lib/notify.js by the shared template's sync.sh (or by hand for apps not in
// apps.txt); don't edit an app's copy. Master copy:
// github.com/adriankylam/mini-apps-shared (kit/notify.js).
//
//   import { emailReady, sendEmail } from './lib/notify.js';
//   if (emailReady(env)) await sendEmail(env, 'Subject', 'Plain text body');
//
// Settings:
//   EMAIL         send_email binding (wrangler.jsonc "send_email": [{ "name": "EMAIL" }])
//   EMAIL_FROM    sender on the Email Routing domain, e.g. kennel@lamaservers.com
//   NOTIFY_EMAIL  recipient (a verified address); ALLOWED_EMAIL is used when it's missing
//   EMAIL_NAME    optional display name; defaults to the sender's name part ("Kennel")
// Off (sendEmail returns { sent: false }) until EMAIL, EMAIL_FROM and a recipient exist,
// so nothing breaks before email is set up. No dependencies.

const clean = (v) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim();

export function emailReady(env) {
  return Boolean(env.EMAIL && env.EMAIL_FROM && (env.NOTIFY_EMAIL || env.ALLOWED_EMAIL));
}

// "kennel@lamaservers.com" -> "Kennel"
export function senderName(from) {
  const local = clean(from).split('@')[0].replace(/[^A-Za-z0-9 ._-]/g, '');
  return local ? local[0].toUpperCase() + local.slice(1) : '';
}

// Plain-text MIME message. Header values are stripped of line breaks, so text from guests
// (file names, page titles) can't add headers.
export function buildMime({ from, to, subject, text, name = senderName(from), date = new Date(), id = crypto.randomUUID() }) {
  const domain = clean(from).split('@')[1] || 'app.local';
  const display = clean(name).replace(/["<>\\]/g, '');
  return [
    `From: ${display ? `${display} ` : ''}<${clean(from)}>`,
    `To: ${clean(to)}`,
    `Subject: ${clean(subject)}`,
    `Date: ${date.toUTCString()}`,
    `Message-ID: <${id}@${domain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    String(text).replace(/\r?\n/g, '\r\n'),
  ].join('\r\n');
}

/**
 * @param {any} env
 * @param {string} subject
 * @param {string} text
 * @param {{ name?: string }} [options]
 */
// Returns { sent: true, to } or { sent: false, reason }. Throws if the binding refuses
// (for example an unverified recipient), so the caller can show or log the error.
export async function sendEmail(env, subject, text, { name } = {}) {
  if (!emailReady(env)) return { sent: false, reason: 'Email is not set up' };
  const to = env.NOTIFY_EMAIL || env.ALLOWED_EMAIL;
  // Tests pass env.EmailMessage; in Workers it comes from cloudflare:email.
  const EmailMessage = env.EmailMessage || (await import('cloudflare:email')).EmailMessage;
  const raw = buildMime({ from: env.EMAIL_FROM, to, subject, text, name: name ?? (env.EMAIL_NAME || senderName(env.EMAIL_FROM)) });
  await env.EMAIL.send(new EmailMessage(env.EMAIL_FROM, to, raw));
  return { sent: true, to };
}
