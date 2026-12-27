// One function per source. Each picks named fields only, so a field that isn't listed here
// can't end up in a report.
import { getJson, pinnedAgent, readCertificate } from './http.js';
import { safeName, num } from './clean.js';

// ---------- Glances (API v5) ----------

const SKIP_FS = new Set(['squashfs', 'overlay', 'tmpfs', 'devtmpfs', 'iso9660', 'nfs', 'nfs4', 'cifs', 'vfat', 'efivarfs']);

export function shapeDisks(list) {
  const byDevice = new Map();
  for (const d of Array.isArray(list) ? list : []) {
    if (!d || SKIP_FS.has(d.fs_type) || !(d.size > 2e9)) continue;
    // Glances sees the host's disks under /rootfs, and the same device again for each file
    // Docker mounts into it. Keep one per device: the /rootfs one, then the shortest path.
    const path = String(d.mnt_point || '');
    const rank = [path.startsWith('/rootfs') ? 0 : 1, path.length];
    const old = byDevice.get(d.device_name);
    if (!old || rank[0] < old.rank[0] || (rank[0] === old.rank[0] && rank[1] < old.rank[1])) byDevice.set(d.device_name, { d, path, rank });
  }
  const all = [...byDevice.values()];
  const hasRootfs = all.some((x) => x.rank[0] === 0);
  return all.filter((x) => !hasRootfs || x.rank[0] === 0).map(({ d, path }) => {
    const mount = path.replace(/^\/rootfs/, '') || '/';
    return { name: mount === '/' || /^\/etc\//.test(mount) ? 'System' : safeName(mount.replace(/^\/+/, '')), percent: num(d.percent), size: num(d.size, 0), free: num(d.free, 0) };
  }).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 12);
}

export async function glances(url, get = getJson) {
  const api = (p) => get(`${url}/api/5/${p}`);
  const [cpu, mem, load, uptime, fs] = await Promise.all(['cpu', 'mem', 'load', 'uptime', 'fs'].map(api));
  return {
    cpu: num(cpu?.total), mem: num(mem?.percent), memTotal: num(mem?.total, 0),
    load: num(load?.min5, 2), cores: num(load?.cpucore, 0), uptime: num(uptime?.seconds, 0),
    disks: shapeDisks(fs?.data),
  };
}

// ---------- Portainer ----------

const STATES = new Set(['created', 'running', 'paused', 'restarting', 'removing', 'exited', 'dead']);

export function shapeContainer(c) {
  const status = String(c.Status || '');
  const health = /\((healthy|unhealthy|health: starting)\)/.exec(status)?.[1] || null;
  return {
    name: safeName(String(c.Names?.[0] || '').replace(/^\//, '')),
    state: STATES.has(c.State) ? c.State : 'unknown',
    health: health === 'health: starting' ? 'starting' : health,
    deployed: num(c.Created, 0),
  };
}

export function shapeStacks(containers, stacks) {
  const groups = new Map(stacks.map((s) => [String(s.Name), []]));
  for (const c of containers) {
    const project = String(c.Labels?.['com.docker.compose.project'] || '');
    if (!groups.has(project)) groups.set(project, []);
    groups.get(project).push(shapeContainer(c));
  }
  return [...groups].map(([name, list]) => ({
    name: name ? safeName(name) : 'Not in a stack',
    containers: list.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 40),
  })).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 60);
}

// Returns { "<environment name>": { online, stacks } }. A host that doesn't answer is offline;
// it doesn't fail the rest.
export async function portainer({ url, key, cert }, environments, get = getJson) {
  const agent = cert ? pinnedAgent(cert) : undefined;
  const api = (p) => get(`${url}/api/${p}`, { headers: { 'x-api-key': key }, agent, timeout: 15_000 });
  const [endpoints, stacks] = await Promise.all([api('endpoints'), api('stacks')]);
  const out = {};
  await Promise.all(environments.map(async (name) => {
    const ep = endpoints.find((e) => e.Name === name);
    if (!ep) { out[name] = { online: null, stacks: [], missing: true }; return; }
    try {
      const containers = await api(`endpoints/${Number(ep.Id)}/docker/containers/json?all=1`);
      out[name] = { online: true, stacks: shapeStacks(containers, stacks.filter((s) => s.EndpointId === ep.Id)) };
    } catch {
      out[name] = { online: false, stacks: [] };
    }
  }));
  return out;
}

// ---------- Uptime Kuma (its public status page) ----------

export function shapeChecks(page, beats) {
  const out = [];
  for (const group of page?.publicGroupList || []) {
    for (const m of group.monitorList || []) {
      const last = (beats?.heartbeatList?.[m.id] || []).at(-1);
      const up = beats?.uptimeList?.[`${m.id}_24`];
      out.push({
        name: safeName(m.name),
        state: { 0: 'down', 1: 'up', 2: 'pending', 3: 'maintenance' }[last?.status] || 'unknown',
        uptime: typeof up === 'number' ? num(up * 100, 2) : null,
      });
    }
  }
  return out.slice(0, 100);
}

export async function kuma({ url, page }, get = getJson) {
  const slug = encodeURIComponent(page);
  const [info, beats] = await Promise.all([get(`${url}/api/status-page/${slug}`), get(`${url}/api/status-page/heartbeat/${slug}`)]);
  return shapeChecks(info, beats);
}

// ---------- SABnzbd (totals only: no file names) ----------

export function shapeQueue(q) {
  const left = /^(?:(\d+):)?(\d+):(\d+):(\d+)$/.exec(String(q?.timeleft || ''));
  return {
    paused: q?.paused === true,
    speed: num(Number(q?.kbpersec) * 1024, 0),
    items: num(q?.noofslots_total ?? q?.noofslots, 0),
    left: left ? Number(left[1] || 0) * 86400 + Number(left[2]) * 3600 + Number(left[3]) * 60 + Number(left[4]) : null,
  };
}

export async function sabnzbd({ url, key }, get = getJson) {
  const { queue } = await get(`${url}/api?mode=queue&output=json&start=0&limit=1&apikey=${encodeURIComponent(key)}`);
  if (!queue) throw new Error('no queue in the answer (check SABNZBD_KEY)');
  return shapeQueue(queue);
}

// ---------- HTTPS certificates ----------

export async function certificate(target, read = readCertificate) {
  const { expires, trusted } = await read(target);
  return { expires: num(expires, 0), trusted: trusted === true };
}
