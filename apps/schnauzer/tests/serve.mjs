// Local server for trying Schnauzer and for the browser test: public/ as static files, the real
// Worker (src/worker.js) and the real store on an in-memory database. No outside network.
//   npm run serve   -> http://localhost:8787, with two made-up servers
// Schnauzer has no "signed in for testing" switch, so this signs in the way Cloudflare Access
// does: a token from a key made here, which the Worker checks like a real one.
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import worker from '../src/worker.js';
import { Flock } from '../src/flock.js';
import { sha256hex } from '../../../packages/kit/owner-devices.js';
import { CollarApp } from '../../collar/src/worker.js';
import { FakeD1 } from '../../../packages/testing/d1.js';
import { site } from '../../../packages/testing/serve.mjs';

const { assets, serve } = site(import.meta.url, worker.fetch);
export { serve };
export const REPORTER_KEY = 'reporter-key-for-tests-only-0123456789';

function storage() {
  const db = new DatabaseSync(':memory:');
  return {
    async setAlarm() {},
    transactionSync(fn) { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    sql: { exec(q, ...args) { const s = db.prepare(q); const rows = /^\s*SELECT/i.test(q) ? s.all(...args).map((r) => ({ ...r })) : (s.run(...args), []); return { toArray: () => rows }; } },
  };
}

// -> { env, headers }: headers carry the sign-in; leave them out to be signed out.
export async function makeEnv() {
  const env = { ASSETS: assets, ACCESS_TEAM: 'test', ACCESS_AUD: 'aud', ALLOWED_EMAIL: 'me@example.com', REPORTER_KEY_HASH: await sha256hex(REPORTER_KEY) };
  const alerts = [];
  const flock = new Flock({ storage: storage() }, { HOWL: { send: async (a) => { alerts.push(a); return { status: 1 }; } } });
  env.COLLAR = new CollarApp({ props: { app: 'schnauzer' } }, { DB: new FakeD1(), OWNER_EMAIL: 'me@example.com' });
  env.FLOCK = { idFromName: () => 'home', get: () => flock };

  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...await crypto.subtle.exportKey('jwk', pair.publicKey), kid: 'k1' };
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url) === 'https://test.cloudflareaccess.com/cdn-cgi/access/certs' ? Response.json({ keys: [jwk] }) : real(url, init));
  const part = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const secs = Math.floor(Date.now() / 1000);
  const body = `${part({ alg: 'RS256', kid: 'k1' })}.${part({ aud: 'aud', iss: 'https://test.cloudflareaccess.com', email: 'me@example.com', exp: secs + 86400 })}`;
  const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(body))).toString('base64url');
  return { env, alerts, headers: { 'cf-access-jwt-assertion': `${body}.${sig}` } };
}

// What the reporter at home sends every minute.
export const report = (over = {}) => ({
  v: 1, sources: { portainer: true, kuma: true, sabnzbd: true },
  hosts: [
    { name: 'Charon', online: true, stats: { cpu: 12, mem: 41, memTotal: 32e9, uptime: 900000, disks: [{ name: 'System', percent: 55, free: 90e9 }] },
      stacks: [{ name: 'kavita', containers: [{ name: 'kavita', state: 'running', health: 'healthy' }] }] },
    { name: 'Styx', online: true, stats: { cpu: 7, mem: 30, memTotal: 16e9, uptime: 90000, disks: [{ name: 'System', percent: 20, free: 200e9 }] },
      stacks: [{ name: 'radarr', containers: [{ name: 'radarr', state: 'running', health: 'healthy' }] }] },
  ],
  checks: [{ name: 'Radarr', state: 'up', uptime: 99.9 }], downloads: null, ...over,
});

export const send = (base, body) => fetch(`${base}/api/home/report`, { method: 'POST', headers: { authorization: `Bearer ${REPORTER_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { env, headers } = await makeEnv();
  const server = await serve(env, Number(process.env.PORT || 8787), { headers });
  const base = `http://localhost:${server.address().port}`;
  await send(base, report());
  console.log(`Schnauzer on ${base}`);
}
