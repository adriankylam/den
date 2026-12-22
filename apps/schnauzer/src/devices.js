// Linked iPhones. A link is made on the web page (behind Access), shown once as a QR code, and
// only the SHA-256 of its key is stored. The app sends the key as "Authorization: Bearer sz1_..."
// to /api/app/v1/*, which can read status and history and unlink itself, nothing else.

export const MAX_DEVICES = 10;
// An iPhone that hasn't asked for this long has to be linked again (as in Collar and Dogear).
export const IDLE_MS = 90 * 86400_000;
export const SEEN_EVERY = 3600_000; // "last used" is written at most once an hour per device
const KEY = /^Bearer (sz1_[A-Za-z0-9]{40})$/;
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

// n random base-62 characters. Bytes from 248 up are skipped so each one is equally likely.
export function random62(n) {
  let out = '';
  while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) if (b < 248 && out.length < n) out += ABC[b % 62];
  return out;
}

export async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// The hash of the request's device key, or null when it doesn't look like one.
export async function deviceHash(request) {
  const key = KEY.exec(request.headers.get('authorization') || '')?.[1];
  return key ? sha256(key) : null;
}

export async function newDevice(name) {
  const key = `sz1_${random62(40)}`;
  return { key, row: { id: random62(16), name: String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'iPhone', hash: await sha256(key) } };
}

export const pairLink = (origin, key, name) => `schnauzer://pair?server=${encodeURIComponent(origin)}&token=${key}&name=${encodeURIComponent(name)}`;
