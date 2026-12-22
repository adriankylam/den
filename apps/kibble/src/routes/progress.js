// /api/v1/progress: the store behind "Sync across devices" (public/common/
// sync.*.js). Kibble has no accounts: a device makes a random sync code and
// you type it (or open its link) on your other devices. The browser turns the
// code into two things with HKDF: an id, which is all this Worker ever sees,
// and an AES-GCM key, which never leaves the browser. Saves are encrypted
// before they're sent, so the server only stores ciphertext it can't read,
// and the table keys on a hash of the id, so not even the id is stored.
//
//   GET    /api/v1/progress/:id[?rev=N]  {rev, iv, ct, updated}, or
//                                        {rev, same: true} when the copy is
//                                        still at rev N (saves bytes)
//   PUT    /api/v1/progress/:id          JSON {rev, iv, ct}. rev 0 makes a new
//                                        save (409 "exists" if the id is
//                                        taken); otherwise rev must be the
//                                        current one (409 "conflict" with the
//                                        current rev, so the page pulls,
//                                        merges and tries again).
//                                        -> {rev, updated}
//   DELETE /api/v1/progress/:id          drops the save ("Delete synced copy")
//
// Abuse limits: ids are 256-bit and codes 80-bit, so guessing is hopeless at
// these rates; every call is rate limited per IP (READ_LIMIT, WRITE_LIMIT,
// CREATE_LIMIT: Workers rate limiting bindings, nothing about the IP is
// stored); a save is capped at LIMITS.maxCiphertext; the table holds at most
// LIMITS.maxSaves; and saves no device has changed for LIMITS.idleDays are
// deleted by the daily cron. Table: migrations/0001_progress.sql, which the
// Worker also runs itself (CREATE ... IF NOT EXISTS) the first time it needs
// the database, so a deploy needs no manual migration step.
import { guardPaused, retryAfter } from '../../../../packages/kit/guard.js';
import { json as kitJson, error as kitError } from '../../../../packages/kit/http.js';

// Extra hardening on every answer (the kit already sets Content-Type and
// Cache-Control: no-store).
const HARDEN = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow',
};
const json = (data, status = 200) => kitJson(data, { status, headers: HARDEN });
const error = (status, code, message, headers = {}, extra = {}) => kitError(status, code, message, { headers: { ...HARDEN, ...headers }, extra });

export const LIMITS = {
  // base64url characters of ciphertext (about 300 KB). The page compresses
  // before encrypting; all of Kibble's saves are usually well under 50 KB.
  maxCiphertext: 400_000,
  maxBody: 401_000,
  // Most saves the table will hold. 1,000 x 400 KB stays inside D1's free
  // 500 MB. Existing saves keep working when it's full; only new ones fail.
  maxSaves: 1000,
  idleDays: 180,
};

// The same statements as migrations/0001_progress.sql (a test checks they match).
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS saves (
  id_hash TEXT PRIMARY KEY,
  rev INTEGER NOT NULL,
  iv TEXT NOT NULL,
  ct TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
)`,
  'CREATE INDEX IF NOT EXISTS saves_updated_at ON saves (updated_at)',
  // Number of saves, kept by the triggers in TOTALS, so the "full" check reads one row
  // instead of counting up to 1,000 on every new code (which, at the rate limit, could use
  // up the account's shared D1 read allowance).
  'CREATE TABLE IF NOT EXISTS totals (k TEXT PRIMARY KEY, n INTEGER NOT NULL)',
];
// Run once per database (when the totals row is missing), in one transaction: count what
// is there, then let the triggers keep the count. migrations/0002_totals.sql is the same.
export const TOTALS = [
  "INSERT OR IGNORE INTO totals (k, n) SELECT 'saves', COUNT(*) FROM saves",
  `CREATE TRIGGER IF NOT EXISTS saves_count_add AFTER INSERT ON saves BEGIN
  UPDATE totals SET n = n + 1 WHERE k = 'saves';
END`,
  `CREATE TRIGGER IF NOT EXISTS saves_count_drop AFTER DELETE ON saves BEGIN
  UPDATE totals SET n = n - 1 WHERE k = 'saves';
END`,
];
let schemaReady = null;
function ensureSchema(db) {
  if (!schemaReady) {
    schemaReady = (async () => {
      await db.batch(SCHEMA.map((q) => db.prepare(q)));
      const have = await db.prepare("SELECT n FROM totals WHERE k = 'saves'").first();
      if (!have) await db.batch(TOTALS.map((q) => db.prepare(q)));
    })().catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}
export function resetSchemaCache() { schemaReady = null; }

const ID = /^[A-Za-z0-9_-]{43}$/; // 32 bytes from HKDF
const B64URL = /^[A-Za-z0-9_-]+$/;

const nowSeconds = (env) => (env.NOW ? env.NOW() : Math.floor(Date.now() / 1000));
const iso = (s) => new Date(s * 1000).toISOString();
const slowDown = () => error(429, 'slow-down', 'Too many requests. Try again in a minute.', { 'Retry-After': '60' });
const gone = () => error(404, 'gone', 'No saves for that code.');

async function sha256(text) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function allowed(limiter, request) {
  if (!limiter) return true;
  const key = request.headers.get('CF-Connecting-IP') || 'unknown';
  try { return (await limiter.limit({ key })).success; } catch { return true; }
}

// Writes must come from Kibble itself: a same-origin fetch always carries an
// Origin header, and a JSON body can't be sent cross-site without a CORS
// preflight, which this Worker never approves.
function badWrite(request, url, needsJson = true) {
  if (request.headers.get('Origin') !== url.origin) return error(403, 'bad-origin', 'Only Kibble itself can change saves.');
  if (needsJson && !/^application\/json\b/i.test(request.headers.get('Content-Type') || '')) return error(415, 'json-only', 'Send JSON.');
  return null;
}

async function readJson(request) {
  const tooBig = () => ({ problem: error(413, 'too-large', 'That save is too big to sync.') });
  if (Number(request.headers.get('Content-Length') || 0) > LIMITS.maxBody) return tooBig();
  const text = await request.text();
  if (text.length > LIMITS.maxBody) return tooBig();
  try { return { body: JSON.parse(text) }; } catch { return { problem: error(400, 'bad-json', "That isn't JSON.") }; }
}

export function validSave(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'bad-body';
  if (!Number.isSafeInteger(p.rev) || p.rev < 0) return 'bad-rev';
  if (typeof p.iv !== 'string' || p.iv.length !== 16 || !B64URL.test(p.iv)) return 'bad-iv';
  if (typeof p.ct !== 'string' || p.ct.length < 22 || !B64URL.test(p.ct)) return 'bad-ciphertext';
  if (p.ct.length > LIMITS.maxCiphertext) return 'too-large';
  return null;
}

// Checks the :id and the database, then hands the handler the id's hash.
function withSave(handler) {
  return async (request, env, ctx, params, url) => {
    if (!env.DB) return error(503, 'not-configured', "Sync isn't set up on this server yet.");
    if (!ID.test(params.id)) return gone();
    await ensureSchema(env.DB);
    return handler(request, env, url, await sha256(params.id));
  };
}

export const read = withSave(async (request, env, url, idHash) => {
  if (!(await allowed(env.READ_LIMIT, request))) return slowDown();
  const row = await env.DB.prepare('SELECT rev, iv, ct, updated_at FROM saves WHERE id_hash = ?1').bind(idHash).first();
  if (!row) return gone();
  const known = url.searchParams.get('rev');
  if (known !== null && String(row.rev) === known) return json({ rev: row.rev, same: true });
  return json({ rev: row.rev, iv: row.iv, ct: row.ct, updated: iso(row.updated_at) });
});

export const write = withSave(async (request, env, url, idHash) => {
  const bad = badWrite(request, url);
  if (bad) return bad;
  // Kennel's cost guard (packages/kit/guard.js): D1 is nearly used up for the day and Kibble sync is a
  // big part of it, so saves wait (games keep progress on the device and sync later). Reading a
  // save still works, so a new device can restore.
  const paused = await guardPaused(env, 'kibble:sync');
  if (paused) return error(429, 'slow-down', 'Sync is resting until the daily reset. Your progress is kept on this device.', { 'Retry-After': String(retryAfter(paused)) });
  if (!(await allowed(env.WRITE_LIMIT, request))) return slowDown();
  const { body, problem } = await readJson(request);
  if (problem) return problem;
  const invalid = validSave(body);
  if (invalid === 'too-large') return error(413, 'too-large', 'That save is too big to sync.');
  if (invalid) return error(400, invalid, 'That save is not in the expected shape.');
  const now = nowSeconds(env);

  if (body.rev === 0) {
    if (!(await allowed(env.CREATE_LIMIT, request))) return slowDown();
    // New codes are rare (and rate limited), so they also clear out idle saves: an index
    // range that reads only the saves it deletes. That replaced a daily cron (the account's
    // five free cron slots are all used).
    await cleanUp(env, now);
    const count = await env.DB.prepare("SELECT n FROM totals WHERE k = 'saves'").first();
    if (count && count.n >= LIMITS.maxSaves) return error(507, 'full', "Kibble can't take any more new sync codes right now.");
    const made = await env.DB.prepare(
      'INSERT INTO saves (id_hash, rev, iv, ct, size, created_at, updated_at) VALUES (?1, 1, ?2, ?3, ?4, ?5, ?5) ON CONFLICT (id_hash) DO NOTHING',
    ).bind(idHash, body.iv, body.ct, body.ct.length, now).run();
    if (!made.meta || !made.meta.changes) return error(409, 'exists', 'That code is already in use.');
    return json({ rev: 1, updated: iso(now) }, 201);
  }

  // Only a device that saw the latest copy can replace it; anyone else is
  // told the current rev, pulls, merges and tries again.
  const done = await env.DB.prepare(
    'UPDATE saves SET rev = rev + 1, iv = ?3, ct = ?4, size = ?5, updated_at = ?6 WHERE id_hash = ?1 AND rev = ?2',
  ).bind(idHash, body.rev, body.iv, body.ct, body.ct.length, now).run();
  if (done.meta && done.meta.changes) return json({ rev: body.rev + 1, updated: iso(now) });
  const row = await env.DB.prepare('SELECT rev FROM saves WHERE id_hash = ?1').bind(idHash).first();
  if (!row) return gone();
  return error(409, 'conflict', 'Another device saved first.', {}, { rev: row.rev });
});

export const remove = withSave(async (request, env, url, idHash) => {
  const bad = badWrite(request, url, false);
  if (bad) return bad;
  if (!(await allowed(env.WRITE_LIMIT, request))) return slowDown();
  await env.DB.prepare('DELETE FROM saves WHERE id_hash = ?1').bind(idHash).run();
  return json({ deleted: true });
});

export async function cleanUp(env, now = nowSeconds(env)) {
  if (!env.DB) return;
  await ensureSchema(env.DB);
  await env.DB.prepare('DELETE FROM saves WHERE updated_at < ?1').bind(now - LIMITS.idleDays * 86400).run();
}
