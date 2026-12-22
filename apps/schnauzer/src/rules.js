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
const DISK_SLACK = 2; // a disk alert clears 2 points below its limit, so it can't flap

export function problems(report, open = new Set()) {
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
    // A disk that moved from one limit to the other is still the same story.
    else if (r.notified && !(r.key.startsWith('disk:') && [...keys].some((k) => k.startsWith(r.key.replace(/\d+$/, ''))))) cleared.push(r);
  }
  return { next, raise, cleared };
}
