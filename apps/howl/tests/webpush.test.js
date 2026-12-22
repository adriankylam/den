import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptPayload, b64u, makeKeys, pushForApp } from '../src/webpush.js';

// The browser side of RFC 8291, to check what the Worker sends can be read.
async function browserKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { pair, sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: b64u.encode(pub), auth: b64u.encode(auth) }, pub, auth };
}
async function hkdf(salt, ikm, info, n) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, n * 8));
}
async function decrypt(body, { pair, pub, auth }) {
  const salt = body.slice(0, 16);
  const idlen = body[20];
  const asPub = body.slice(21, 21 + idlen);
  const sealed = body.slice(21 + idlen);
  const asKey = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, pair.privateKey, 256));
  const e = new TextEncoder();
  const ikm = await hkdf(auth, shared, new Uint8Array([...e.encode('WebPush: info\0'), ...pub, ...asPub]), 32);
  const cek = await hkdf(salt, ikm, e.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, e.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, sealed));
  return new TextDecoder().decode(plain.slice(0, plain.lastIndexOf(2)));
}

test('push messages are encrypted for the browser and signed with VAPID', async () => {
  const b = await browserKeys();
  const body = await encryptPayload(b.sub, '{"title":"Hi"}');
  assert.equal(await decrypt(body, b), '{"title":"Hi"}');
  const keys = await makeKeys();
  const sent = {};
  const fetchFn = async (url, init) => { Object.assign(sent, { url, init }); return new Response('', { status: url.endsWith('/gone') ? 410 : url.endsWith('/bad') ? 500 : 201 }); };
  const r = await pushForApp({ keys, subs: [{ id: 'a', ...b.sub }], message: { title: 'Milk' } }, { fetchFn });
  assert.deepEqual(r, { ok: true, results: [{ id: 'a', result: 'ok' }] });
  assert.equal(sent.init.headers.ttl, '3600');
  assert.equal(await decrypt(sent.init.body, b), '{"title":"Milk"}');
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(sent.init.headers.authorization);
  assert.ok(m);
  assert.equal(m[4], keys.pub);
  const claims = JSON.parse(new TextDecoder().decode(b64u.decode(m[2])));
  assert.equal(claims.aud, 'https://fcm.googleapis.com');
  const pubKey = await crypto.subtle.importKey('raw', b64u.decode(keys.pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pubKey, b64u.decode(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`)));

  // One browser's trouble doesn't stop the others; an address that isn't a push service is never called.
  sent.url = null;
  assert.deepEqual((await pushForApp({ keys, subs: [{ id: 'x', ...b.sub, endpoint: 'https://evil.example/push' }], message: {} }, { fetchFn })).results, [{ id: 'x', result: 'failed' }]);
  assert.equal(sent.url, null);
  const many = await pushForApp({ keys, subs: ['gone', 'bad', 'fine'].map((id) => ({ id, ...b.sub, endpoint: `${b.sub.endpoint}/${id}` })), message: {} }, { fetchFn });
  assert.deepEqual(many.results.map((x) => x.result), ['gone', 'failed', 'ok']);
  assert.equal((await pushForApp({ subs: [], message: {} })).ok, false);
});
