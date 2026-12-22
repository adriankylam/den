// The cost guard's pause flags, for every app. Kennel decides (it reads the usage and has the
// settings page) and writes the answer to one key in the shared settings store; Collar only
// hands it out. So an app asks Collar, which depends on nothing, instead of Kennel, which
// depends on every app. Kept in KV, not Collar's database: D1 running out is one of the reasons
// to pause something, and this has to work then too.
export const FLAGS_KEY = 'guard:flags'; // written by Kennel's src/guard.js

// { [feature]: { until, reason, by } } for what is paused now. until: null = paused by hand.
// Anything missing or unreadable means nothing is paused.
export async function pauseFlags(env, now = Date.now()) {
  if (!env.SETTINGS) return {};
  // KV's edge cache keeps this to about one read a minute per location.
  const saved = await env.SETTINGS.get(FLAGS_KEY, { type: 'json', cacheTtl: 60 }).catch(() => null);
  const out = {};
  for (const [id, f] of Object.entries(saved && typeof saved === 'object' ? saved : {})) {
    if (f && (f.until === null || Date.parse(f.until) > now)) out[id] = { until: f.until, reason: String(f.reason || ''), by: f.by === 'manual' ? 'manual' : 'auto' };
  }
  return out;
}
