// Builds one report. A source that fails is marked not ok and the rest still goes out.
import * as live from './sources.js';
import { assertClean, safeName } from './clean.js';

export const VERSION = 1;

export async function buildReport(config, { sources = live, now = Date.now(), log = () => {} } = {}) {
  const ok = {};
  const run = async (name, fn) => {
    try { const v = await fn(); ok[name] = true; return v; }
    catch (err) { ok[name] = false; log(`${name}: ${err.message}`); return null; }
  };
  const [envs, checks, downloads, stats, certs] = await Promise.all([
    config.portainer ? run('portainer', () => sources.portainer(config.portainer, config.hosts.map((h) => h.environment))) : null,
    config.kuma ? run('kuma', () => sources.kuma(config.kuma)) : null,
    config.sabnzbd ? run('sabnzbd', () => sources.sabnzbd(config.sabnzbd)) : null,
    Promise.all(config.hosts.map((h) => (h.glances
      ? sources.glances(h.glances).catch((err) => { log(`glances (${h.name}): ${err.message}`); return null; })
      : null))),
    // One that can't be read is reported without a date, so it never looks fine by mistake.
    Promise.all((config.certificates || []).map(async (c) => ({
      name: safeName(c.name),
      ...await sources.certificate(c).catch((err) => { log(`certificate (${c.name}): ${err.code || err.message}`); return { expires: null, trusted: null }; }),
    }))),
  ]);
  const report = {
    v: VERSION,
    at: now,
    sources: ok,
    hosts: config.hosts.map((h, i) => {
      const env = envs?.[h.environment];
      if (env?.missing) log(`portainer: no environment called "${h.environment}"`);
      return { name: safeName(h.name), online: env ? env.online : null, stats: stats[i], stacks: env?.stacks || [] };
    }),
    checks: checks || [],
    downloads,
    certs,
  };
  assertClean(report, config.secrets);
  return report;
}

export async function sendReport(config, report, fetchFn = fetch) {
  const res = await fetchFn(`${config.url}/api/home/report`, {
    method: 'POST',
    headers: { authorization: `Bearer ${config.key}`, 'content-type': 'application/json', 'user-agent': 'schnauzer-reporter' },
    body: JSON.stringify(report),
    redirect: 'manual', // Access answers with a redirect when its Bypass rule is missing
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status >= 300 && res.status < 400) throw new Error('Cloudflare Access asked for a sign-in: add the Bypass rule for /api/home');
  if (!res.ok) throw new Error(`Schnauzer said HTTP ${res.status}`);
}
