// Web Push for notifications, with nothing to set up: the VAPID key pair is made on first use
// and kept in D1 (meta), and messages are encrypted here (RFC 8291 aes128gcm, RFC 8292 VAPID).
// Works for browsers on computers and for the app added to an iPhone Home Screen.

import { json, error } from '../../../packages/kit/http.js';

const enc = new TextEncoder();
export const b64u = {
  encode(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  decode(str) {
    const s = atob(String(str).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(str).length + 3) % 4));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  },
};

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

// ---------- VAPID keys (made once, kept in meta) ----------
export async function vapidKeys(db) {
  const row = await db.prepare("SELECT value FROM meta WHERE key = 'vapid'").first();
  if (row) return JSON.parse(row.value);
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const pub = b64u.encode(await crypto.subtle.exportKey('raw', pair.publicKey));
  const keys = { jwk, pub };
  // Two first requests at once: keep whichever was written first.
  await db.prepare("INSERT INTO meta (key, value) VALUES ('vapid', ?) ON CONFLICT(key) DO NOTHING").bind(JSON.stringify(keys)).run();
  const saved = await db.prepare("SELECT value FROM meta WHERE key = 'vapid'").first();
  return JSON.parse(saved.value);
}

async function vapidHeader(keys, endpoint, subject) {
  const aud = new URL(endpoint).origin;
  const header = b64u.encode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u.encode(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey('jwk', keys.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${body}`));
  return `vapid t=${header}.${body}.${b64u.encode(sig)}, k=${keys.pub}`;
}

// ---------- Encryption (RFC 8291) ----------
export async function encryptPayload(sub, plaintext, { salt = crypto.getRandomValues(new Uint8Array(16)), local } = {}) {
  const uaPublic = b64u.decode(sub.p256dh);
  const authSecret = b64u.decode(sub.auth);
  const pair = local || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, pair.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const record = concat(enc.encode(plaintext), new Uint8Array([2])); // one record, padding delimiter 2
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, record));
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, sealed);
}

// Sends one message. Returns 'ok', 'gone' (remove the subscription) or 'failed'.
export async function sendPush(db, sub, message, { fetchFn = fetch, subject = 'mailto:noreply@adrianlam.com' } = {}) {
  const keys = await vapidKeys(db);
  const body = await encryptPayload(sub, JSON.stringify(message));
  const res = await fetchFn(sub.endpoint, {
    method: 'POST',
    headers: {
      authorization: await vapidHeader(keys, sub.endpoint, subject),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: '3600',
      urgency: 'high',
    },
    body,
  });
  if (res.status === 404 || res.status === 410) return 'gone';
  return res.ok ? 'ok' : 'failed';
}

// Only the push services of the main browsers (Chrome, Firefox, Safari, Edge).
const PUSH_HOSTS = /(^|\.)(googleapis\.com|mozilla\.com|mozaws\.net|push\.apple\.com|notify\.windows\.com)$/;
const MAX_SUBS = 10; // per person

export const pushRoutes = {
  'GET /api/v1/push/key': async (req, env) => json({ key: (await vapidKeys(env.DB)).pub }),

  'POST /api/v1/push/subscribe': async (req, env, ctx) => {
    let body;
    try { body = await req.json(); } catch { return error(400, 'bad_request', 'Send JSON'); }
    const s = body && body.subscription;
    let host = '';
    try { host = new URL(s.endpoint).hostname; } catch { /* checked below */ }
    if (!s || !/^https:/.test(s.endpoint || '') || !PUSH_HOSTS.test(host) || !s.keys || !s.keys.p256dh || !s.keys.auth) {
      return error(400, 'bad_request', 'That is not a push subscription from a known browser');
    }
    const { results } = await env.DB.prepare('SELECT endpoint FROM push_subs WHERE email = ? LIMIT 50').bind(ctx.user.email).all();
    if (!results.some((r) => r.endpoint === s.endpoint) && results.length >= MAX_SUBS) return error(409, 'too_many', `Up to ${MAX_SUBS} devices can get notifications. Turn one off first.`);
    await env.DB.prepare(`INSERT INTO push_subs (endpoint, email, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET email = excluded.email, p256dh = excluded.p256dh, auth = excluded.auth`)
      .bind(s.endpoint, ctx.user.email, String(s.keys.p256dh), String(s.keys.auth), Date.now()).run();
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
export async function pushTo(env, emails, message, opts = {}) {
  let devices = 0; let sent = 0;
  for (const email of emails.slice(0, 50)) {
    const { results } = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subs WHERE email = ? LIMIT 10').bind(email).all();
    for (const sub of results) {
      devices++;
      const r = await sendPush(env.DB, sub, message, opts).catch(() => 'failed');
      if (r === 'gone') await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(sub.endpoint).run();
      if (r === 'ok') sent++;
    }
  }
  return { devices, sent };
}
