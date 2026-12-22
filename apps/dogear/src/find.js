// Search across Adrian's other apps, for Dogear's quick find. Owner only: the route is not in
// worker.js MEMBER_PATHS, so invited people get 403 owner_only.
//
//   GET /api/v1/find?q=  -> { groups: [{ app, name, results: [{ kind, title, text, url }], failed? }] }
//
// Each app searches its own data and answers search({ q, limit }) over the service binding
// Dogear already has: { ok: true, results: [{ kind, title, text, url }] }. One that is slow or
// down is marked failed, and the others still show. Paws gives an article's number instead of
// a url, because Dogear opens articles in its own Feeds tab.
import { json } from '../../../packages/kit/http.js';

export const FIND_APPS = [
  { app: 'satchel', name: 'Satchel', binding: 'CHOW' },
  { app: 'paws', name: 'Paws', binding: 'PAWS' },
  { app: 'scout', name: 'Scout', binding: 'SCOUT' },
  { app: 'stash', name: 'Stash', binding: 'STASH' },
];
const LIMIT = 5;
const WAIT_MS = 5000;
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// Only links to Adrian's own sites, or to a place inside Dogear.
function safeUrl(u) {
  const v = String(u || '');
  if (v.startsWith('#/')) return v;
  try { const x = new URL(v); return x.protocol === 'https:' && x.hostname.endsWith('.adrianlam.com') ? x.href : null; } catch { return null; }
}

async function ask(env, { app, name, binding }, q, wait) {
  let t;
  try {
    const late = new Promise((_, no) => { t = setTimeout(() => no(new Error('took too long')), wait); });
    const r = await Promise.race([env[binding].search({ q, limit: LIMIT }), late]);
    if (!r || !r.ok) throw new Error((r && r.error) || 'no answer');
    const results = (r.results || []).slice(0, LIMIT)
      .map((x) => ({ kind: clip(x.kind, 30), title: clip(x.title, 200) || 'Untitled', text: clip(x.text, 200), url: x.article ? `#/feeds/s/all/a/${Number(x.article)}` : safeUrl(x.url) }))
      .filter((x) => x.url);
    return { app, name, results };
  } catch (err) {
    console.warn(`find: ${app}`, err && err.message);
    return { app, name, results: [], failed: true };
  } finally { clearTimeout(t); }
}

export async function findEverywhere(env, q, { wait = WAIT_MS } = {}) {
  const text = clip(q, 100);
  if ((text.match(/[\p{L}\p{N}]/gu) || []).length < 3) return [];
  return Promise.all(FIND_APPS.filter((a) => env[a.binding]).map((a) => ask(env, a, text, wait)));
}

export const findRoutes = {
  'GET /api/v1/find': async (req, env, ctx, p, url) => json({ groups: await findEverywhere(env, url.searchParams.get('q')) }, { headers: { 'cache-control': 'no-store' } }),
};
