// Browser alerts (Web Push) for an app that keeps its own list of browsers. Howl encrypts and
// sends them (its HowlSend entrypoint, binding PUSH), so that code is in one place:
//   "services": [{ "binding": "PUSH", "service": "howl", "entrypoint": "HowlSend" }]
// The app's key pair stays in its own meta table: browsers that said yes are tied to it.

// Only the push services of the main browsers (Chrome, Firefox, Safari, Edge).
const PUSH_HOSTS = /(^|\.)(googleapis\.com|mozilla\.com|mozaws\.net|push\.apple\.com|notify\.windows\.com)$/;

// What a browser's PushSubscription.toJSON() gives, checked: { endpoint, p256dh, auth } or null.
export function browserSub(s) {
  let u;
  try { u = new URL(s.endpoint); } catch { return null; }
  if (u.protocol !== 'https:' || !PUSH_HOSTS.test(u.hostname) || !s.keys || !s.keys.p256dh || !s.keys.auth) return null;
  return { endpoint: s.endpoint, p256dh: String(s.keys.p256dh), auth: String(s.keys.auth) };
}

export async function vapidKeys(env) {
  const read = async () => { const r = await env.DB.prepare("SELECT value FROM meta WHERE key = 'vapid'").first(); return r ? JSON.parse(r.value) : null; };
  const have = await read();
  if (have) return have;
  // Two first requests at once: keep whichever was written first.
  await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('vapid', ?) ON CONFLICT(key) DO NOTHING").bind(JSON.stringify(await env.PUSH.pushKeys())).run();
  return read();
}

// subs: [{ endpoint, p256dh, auth }]. -> { sent, gone: [endpoints to forget] }. Never throws.
export async function pushBrowsers(env, subs, message) {
  if (!subs.length) return { sent: 0, gone: [] };
  try {
    const r = await env.PUSH.push({ keys: await vapidKeys(env), subs: subs.map((s) => ({ id: s.endpoint, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth })), message });
    if (!r.ok) throw new Error(r.error);
    return { sent: r.results.filter((x) => x.result === 'ok').length, gone: r.results.filter((x) => x.result === 'gone').map((x) => x.id) };
  } catch (err) {
    console.error('browser alerts', err && err.message);
    return { sent: 0, gone: [] };
  }
}
