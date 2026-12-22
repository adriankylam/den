// Web Push to browsers (howl.adrianlam.com on a computer, or added to a Home Screen): the
// VAPID key pair is made on first use and kept in D1 (meta), messages are encrypted here
// (RFC 8291 aes128gcm, RFC 8292 VAPID). The other apps' browser alerts are sent from here too:
// they keep their own subscriptions and keys, and hand both to HowlSend.push (src/worker.js).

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
export async function makeKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { jwk, pub: b64u.encode(await crypto.subtle.exportKey('raw', pair.publicKey)) };
}

export async function vapidKeys(db) {
  const row = await db.prepare("SELECT value FROM meta WHERE key = 'vapid'").first();
  if (row) return JSON.parse(row.value);
  const keys = await makeKeys();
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
export async function sendWebPush(keys, sub, message, { fetchFn = fetch, ttl = 86400, urgency = 'normal', subject = 'mailto:noreply@adrianlam.com' } = {}) {
  const body = await encryptPayload(sub, JSON.stringify(message));
  const res = await fetchFn(sub.endpoint, {
    method: 'POST',
    headers: {
      authorization: await vapidHeader(keys, sub.endpoint, subject),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: String(ttl),
      urgency,
    },
    body,
  });
  if (res.status === 404 || res.status === 410) return 'gone';
  return res.ok ? 'ok' : 'failed';
}

// Only the push services of the main browsers (Chrome, Firefox, Safari, Edge).
export const PUSH_HOSTS = /(^|\.)(googleapis\.com|mozilla\.com|mozaws\.net|push\.apple\.com|notify\.windows\.com)$/;

// Another app's browser alert: { keys, subs: [{ id, endpoint, p256dh, auth }], message, ttl?, urgency? }
// -> { ok, results: [{ id, result: 'ok' | 'gone' | 'failed' }] }. Nothing is kept here.
export const MAX_SUBS = 40; // one outgoing request each, under the Free plan's 50
export async function pushForApp({ keys, subs, message, ttl = 3600, urgency = 'high' } = {}, { fetchFn = fetch } = {}) {
  if (!keys || !keys.jwk || !keys.pub || !Array.isArray(subs) || !message) return { ok: false, error: 'Give keys, subs and a message' };
  const send = async (sub) => {
    try {
      const u = new URL(sub.endpoint);
      if (u.protocol !== 'https:' || !PUSH_HOSTS.test(u.hostname)) return 'failed';
      return await sendWebPush(keys, sub, message, { fetchFn, ttl, urgency });
    } catch (err) { console.warn('push for an app', err && err.message); return 'failed'; }
  };
  return { ok: true, results: await Promise.all(subs.slice(0, MAX_SUBS).map(async (s) => ({ id: s.id, result: await send(s) }))) };
}
