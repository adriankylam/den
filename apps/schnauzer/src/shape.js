// Checks a report from home before it is stored. Home already sends only listed fields; this
// makes sure a stolen reporter key can't store anything odd or huge either. Unknown fields are
// dropped and wrong types become null.

export const MAX_BODY = 256 * 1024;

const text = (v, max = 80) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v, lo = 0, hi = 1e16) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const list = (v, max, fn) => (Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === 'object').map(fn) : []);
const oneOf = (v, options, other = null) => (options.includes(v) ? v : other);

const STATES = ['created', 'running', 'paused', 'restarting', 'removing', 'exited', 'dead'];

export function shapeReport(r) {
  if (!r || typeof r !== 'object' || r.v !== 1 || !Array.isArray(r.hosts) || !r.hosts.length) return null;
  const sources = {};
  for (const name of ['portainer', 'kuma', 'sabnzbd']) if (typeof r.sources?.[name] === 'boolean') sources[name] = r.sources[name];
  return {
    v: 1,
    sources,
    hosts: list(r.hosts, 10, (h) => ({
      name: text(h.name) || 'Unnamed',
      online: typeof h.online === 'boolean' ? h.online : null,
      stats: h.stats && typeof h.stats === 'object' ? {
        cpu: num(h.stats.cpu, 0, 100), mem: num(h.stats.mem, 0, 100), memTotal: num(h.stats.memTotal),
        load: num(h.stats.load, 0, 1e4), cores: num(h.stats.cores, 1, 1e3), uptime: num(h.stats.uptime),
        disks: list(h.stats.disks, 12, (d) => ({ name: text(d.name) || 'Disk', percent: num(d.percent, 0, 100), size: num(d.size), free: num(d.free) })),
      } : null,
      stacks: list(h.stacks, 60, (s) => ({
        name: text(s.name) || 'Unnamed',
        containers: list(s.containers, 40, (c) => ({
          name: text(c.name) || 'Unnamed', state: oneOf(c.state, STATES, 'unknown'),
          health: oneOf(c.health, ['healthy', 'unhealthy', 'starting']), deployed: num(c.deployed),
        })),
      })),
    })),
    checks: list(r.checks, 100, (c) => ({ name: text(c.name) || 'Unnamed', state: oneOf(c.state, ['up', 'down', 'pending', 'maintenance'], 'unknown'), uptime: num(c.uptime, 0, 100) })),
    downloads: r.downloads && typeof r.downloads === 'object' ? {
      paused: r.downloads.paused === true, speed: num(r.downloads.speed), items: num(r.downloads.items), left: num(r.downloads.left),
    } : null,
    certs: list(r.certs, 10, (c) => ({ name: text(c.name) || 'Unnamed', expires: num(c.expires), trusted: typeof c.trusted === 'boolean' ? c.trusted : null })),
  };
}
