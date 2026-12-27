// The short version for Kennel's "Home servers" card: is home all good, and if not, what's
// wrong. Same rule as the page: Schnauzer's open problems, then the apps Uptime Kuma can't
// reach (left out while home is offline, when those checks are old).
export function summary({ at, offline, report, problems }) {
  const list = problems.map(({ title, text, since }) => ({ title, text, since }));
  if (!offline) for (const c of report?.checks || []) if (c.state === 'down') list.push({ title: `${c.name} is down`, text: 'Uptime Kuma can’t reach it.', since: null });
  return {
    at, offline, problems: list,
    // Expiry dates stay true while home is offline.
    certs: (report?.certs || []).map(({ name, expires, trusted }) => ({ name, expires, trusted })),
    // Nothing is known about the servers while home is offline.
    hosts: (report?.hosts || []).map((h) => ({ name: h.name, online: offline ? null : h.online ?? (h.stats ? true : null) })),
  };
}
