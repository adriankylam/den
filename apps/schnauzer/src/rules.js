// What counts as a problem. Pure functions: a report in, a list of problems out.
//
// Each problem has a key (the same problem keeps its key), how long it must last before the
// phone hears about it, and the source it came from. When that source didn't answer, its open
// problems are held as they are: no news is not good news.
// Apps being down is Uptime Kuma's to report, so checks never raise an alert here.

export const MINUTE = 60_000;
export const OFFLINE_AFTER = 5 * MINUTE;
const LASTING = 10 * MINUTE;
const DISK = [[95, 'high'], [90, 'normal']];
// Days left on a certificate. Automatic renewal happens well before this, also for the
// 45-day certificates Let's Encrypt is moving to, so getting here means it failed.
const CERT = [[5, 'high'], [14, 'normal']];
const DAY = 24 * 60 * MINUTE;
const DISK_SLACK = 2; // a disk alert clears 2 points below its limit, so it can't flap

export function problems(report, open = new Set(), now = Date.now()) {
  const found = [];
  const held = []; // key prefixes to leave alone this time
  const portainer = report.sources.portainer;
  for (const h of report.hosts) {
    if (portainer === false || h.online === null) held.push(`host:${h.name}`, `container:${h.name}/`);
    else if (h.online === false) {
      found.push({ key: `host:${h.name}`, wait: LASTING, level: 'high', title: `${h.name} is offline`, text: `Portainer can't reach ${h.name}.` });
      held.push(`container:${h.name}/`);
    }
    for (const s of h.stacks) {
      for (const c of s.containers) {
        const why = c.health === 'unhealthy' ? 'is unhealthy' : c.state === 'restarting' ? 'keeps restarting' : c.state === 'dead' ? 'has failed' : null;
        if (why) found.push({ key: `container:${h.name}/${c.name}`, wait: LASTING, level: 'normal', title: `${c.name} ${why}`, text: `On ${h.name}, stack ${s.name}.` });
      }
    }
    if (!h.stats) held.push(`disk:${h.name}/`);
    for (const d of h.stats?.disks || []) {
      if (d.percent === null) continue;
      for (const [limit, level] of DISK) {
        const key = `disk:${h.name}/${d.name}:${limit}`;
        if (d.percent >= limit || (open.has(key) && d.percent > limit - DISK_SLACK)) {
          found.push({ key, wait: 0, level, title: `${h.name}: ${d.name} is ${Math.round(d.percent)}% full`, text: `A disk on ${h.name} is filling up.` });
          break; // only the most serious limit
        }
      }
    }
  }
  for (const c of report.certs || []) {
    if (c.expires === null) { held.push(`cert:${c.name}/`); continue; }
    if (c.expires > now && c.trusted === false) {
      found.push({ key: `cert:${c.name}/trust`, wait: LASTING, level: 'high', title: `${c.name} isn't trusted`, text: 'Browsers will show a warning.' });
      held.push(`cert:${c.name}/days/`);
      continue;
    }
    const days = Math.floor((c.expires - now) / DAY);
    const limit = CERT.find(([most]) => days < most);
    if (limit) {
      const when = c.expires <= now ? 'has expired' : days < 1 ? 'expires today' : `expires in ${days} day${days === 1 ? '' : 's'}`;
      found.push({ key: `cert:${c.name}/days/${limit[0]}`, wait: 0, level: limit[1], title: `${c.name} ${when}`, text: 'It should have renewed itself by now.' });
    }
  }
  return { found, held };
}

// Compares with what was open before. rows: [{ key, since, notified, title, level }].
// Returns what to store, whom to tell and what has cleared.
export function compare(rows, { found, held }, now) {
  const before = new Map(rows.map((r) => [r.key, r]));
  const keys = new Set(found.map((p) => p.key));
  const next = [];
  const raise = [];
  const cleared = [];
  for (const p of found) {
    const old = before.get(p.key);
    const row = { ...p, since: old?.since ?? now, notified: old?.notified ?? 0 };
    if (!row.notified && now - row.since >= p.wait) raise.push(row);
    next.push(row);
  }
  for (const r of rows) {
    if (keys.has(r.key)) continue;
    if (held.some((h) => (h.endsWith('/') ? r.key.startsWith(h) : r.key === h))) next.push(r);
    // A disk or certificate that moved from one limit to the other is still the same story.
    else if (r.notified && !(/^(disk|cert):.*\d$/.test(r.key) && [...keys].some((k) => k.startsWith(r.key.replace(/\d+$/, ''))))) cleared.push(r);
  }
  return { next, raise, cleared };
}
