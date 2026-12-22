// Schnauzer's page. Everything shown comes from /api/v1/ and is set as text, never as HTML.
const $ = (id) => document.getElementById(id);
const REFRESH = 30_000;

function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return n;
}
const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, ...children) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...children);
  return n;
}
const PATHS = { ok: 'M4 12.5 9.5 18 20 6.5', bad: 'M12 3 22 20H2ZM12 10v4M12 17v.01', off: 'M6 6 18 18M18 6 6 18', wait: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18' };
const icon = (name, cls = '') => svg('svg', { class: `icon ${cls}`, viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: PATHS[name] }));

// ---------- Words ----------

const pct = (n) => (n === null || n === undefined ? 'No data' : `${Math.round(n)}%`);
function span(ms) {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 1) return 'less than a minute';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} hr`;
  return `${Math.floor(h / 24)} days`;
}
const ago = (t, now) => (now - t < 60_000 ? 'just now' : `${span(now - t)} ago`);
function bytes(n) {
  if (n === null || n === undefined) return 'No data';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  while (n >= 1000 && i < units.length - 1) { n /= 1000; i++; }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${units[i]}`;
}
const when = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------- Parts ----------

function meter(label, value, detail) {
  const fill = el('div', { class: `fill ${value >= 95 ? 'bad' : value >= 90 ? 'warn' : ''}` });
  fill.style.width = `${Math.min(100, Math.max(0, value ?? 0))}%`;
  return el('div', { class: 'meter' },
    el('div', { class: 'meter-row' }, el('span', {}, label), el('span', {}, value >= 90 ? icon('bad', value >= 95 ? 'bad' : 'warn') : null, ` ${pct(value)}${detail ? ` · ${detail}` : ''}`)),
    el('div', { class: 'track', 'aria-hidden': 'true' }, fill));
}

function headline(d) {
  const box = $('headline');
  const down = (d.report?.checks || []).filter((c) => c.state === 'down');
  const items = [
    ...d.problems.map((p) => ({ title: p.title, text: `${p.text} Since ${ago(p.since, d.now)}.` })),
    ...(d.offline ? [] : down.map((c) => ({ title: `${c.name} is down`, text: 'Uptime Kuma can’t reach it.' }))),
  ];
  const quiet = Object.entries(d.report?.sources || {}).filter(([, ok]) => ok === false).map(([n]) => ({ portainer: 'Portainer', kuma: 'Uptime Kuma', sabnzbd: 'SABnzbd' })[n]);
  box.className = `headline ${items.length ? 'bad' : 'ok'}`;
  box.replaceChildren(
    el('h2', {}, items.length ? icon('bad', 'bad') : icon('ok', 'good'), d.offline ? 'Home is offline' : items.length ? plural(items.length, 'problem') : 'All good'),
    ...(items.length ? [el('ul', {}, items.map((i) => el('li', {}, el('strong', {}, i.title), el('span', { class: 'muted' }, i.text))))] : []),
    ...(quiet.length && !d.offline ? [el('p', { class: 'muted' }, `No answer from ${quiet.join(' or ')} in the last report.`)] : []));
}

let openHistory = null; // the host whose history is showing

function servers(d) {
  const cards = d.report.hosts.map((h) => {
    const s = h.stats;
    const up = d.offline ? null : h.online ?? (s ? true : null);
    const state = up === null ? el('span', { class: 'state muted' }, icon('wait'), ' Unknown')
      : up ? el('span', { class: 'state' }, icon('ok', 'good'), ' Online') : el('span', { class: 'state' }, icon('off', 'bad'), ' Offline');
    return el('article', { class: 'card server' },
      el('div', { class: 'server-head' }, el('h3', {}, h.name), state),
      ...(s ? [meter('CPU', s.cpu), meter('Memory', s.mem, s.memTotal ? `of ${bytes(s.memTotal)}` : ''),
        ...s.disks.map((k) => meter(k.name === 'System' ? 'System disk' : `Disk ${k.name}`, k.percent, `${bytes(k.free)} free`)),
        el('p', { class: 'meter muted' }, `Up for ${span((s.uptime || 0) * 1000)}`)] : [el('p', { class: 'muted' }, 'No load figures in the last report.')]),
      el('button', { type: 'button', 'aria-expanded': String(openHistory === h.name), onclick: () => { openHistory = openHistory === h.name ? null : h.name; render(); } }, openHistory === h.name ? 'Hide last 24 hours' : 'Last 24 hours'));
  });
  $('servers').replaceChildren(...cards);
  if (openHistory) showHistory(openHistory);
}

function chart(label, points, key) {
  const vals = points.filter((p) => p[key] !== null);
  const [t0, t1] = [points[0].at, points.at(-1).at];
  const x = (t) => ((t - t0) / Math.max(1, t1 - t0)) * 300;
  const y = (v) => 100 - v;
  let path = '';
  let last = null;
  for (const p of vals) { path += `${last && p.at - last < 16 * 60_000 ? 'L' : 'M'}${x(p.at).toFixed(1)} ${y(p[key]).toFixed(1)}`; last = p.at; }
  const cross = svg('line', { class: 'cross', y1: 0, y2: 100, visibility: 'hidden' });
  const peak = Math.max(...vals.map((p) => p[key]));
  const rest = `Peak ${pct(peak)}`;
  const value = el('span', { class: 'muted' }, rest);
  const pic = svg('svg', { viewBox: '0 -2 300 104', preserveAspectRatio: 'none', role: 'img', 'aria-label': `${label}, last 24 hours. ${rest}, now ${pct(vals.at(-1)[key])}.` },
    ...[0, 50, 100].map((v) => svg('line', { class: 'gridline', x1: 0, x2: 300, y1: y(v), y2: y(v) })), svg('path', { class: 'line', d: path }), cross);
  pic.addEventListener('pointermove', (e) => {
    const box = pic.getBoundingClientRect();
    const t = t0 + ((e.clientX - box.left) / box.width) * (t1 - t0);
    const near = vals.reduce((a, b) => (Math.abs(b.at - t) < Math.abs(a.at - t) ? b : a));
    cross.setAttribute('x1', x(near.at)); cross.setAttribute('x2', x(near.at)); cross.setAttribute('visibility', 'visible');
    value.textContent = `${pct(near[key])} at ${clock.format(near.at)}`;
  });
  pic.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); value.textContent = rest; });
  return el('figure', { class: 'chart' }, el('figcaption', {}, el('span', {}, `${label} (0 to 100%)`), value), pic,
    el('div', { class: 'ends' }, el('span', {}, when.format(t0)), el('span', {}, when.format(t1))));
}

const histories = new Map(); // host -> { at, points }
async function showHistory(host) {
  const box = el('div', { class: 'card history' });
  const fill = (points) => box.replaceChildren(el('h3', {}, `${host}, last 24 hours`), points.filter((p) => p.cpu !== null && p.mem !== null).length < 2
    ? el('p', { class: 'muted' }, 'Not enough history yet. A point is saved every 5 minutes.')
    : el('div', { class: 'charts' }, chart('CPU', points, 'cpu'), chart('Memory', points, 'mem')));
  $('servers').append(box);
  const saved = histories.get(host);
  if (saved) fill(saved.points); else box.append(el('p', { class: 'muted' }, 'Loading history…'));
  if (saved && Date.now() - saved.at < 5 * 60_000) return;
  try {
    const { points } = await call(`history?hours=24&host=${encodeURIComponent(host)}`);
    histories.set(host, { at: Date.now(), points });
    fill(points);
  } catch { if (!saved) box.replaceChildren(el('p', { class: 'muted' }, 'Couldn’t load the history. Try again in a moment.')); }
}

const WORDS = { running: 'Running', restarting: 'Restarting', exited: 'Stopped', created: 'Not started', paused: 'Paused', dead: 'Failed', removing: 'Being removed', unknown: 'Unknown' };
function containerState(c) {
  if (c.health === 'unhealthy') return [icon('bad', 'bad'), ' Unhealthy'];
  if (c.state === 'restarting' || c.state === 'dead') return [icon('bad', 'bad'), ` ${WORDS[c.state]}`];
  if (c.state !== 'running') return [icon('off', 'muted'), ` ${WORDS[c.state]}`];
  return c.health === 'starting' ? [icon('wait', 'warn'), ' Starting'] : [icon('ok', 'good'), ' Running'];
}

const closed = new Set();
function stacks(d) {
  $('stacks').replaceChildren(...d.report.hosts.map((h) => {
    const all = h.stacks.flatMap((s) => s.containers);
    const box = el('details', { class: 'card host', open: !closed.has(h.name) },
      el('summary', {}, `${h.name} `, el('span', { class: 'muted' }, h.stacks.length ? `${plural(h.stacks.length, 'stack')}, ${all.filter((c) => c.state === 'running').length} of ${plural(all.length, 'container')} running` : 'No stacks in the last report')),
      el('ul', { class: 'rows' }, h.stacks.flatMap((s) => (s.containers.length ? s.containers : [null]).map((c) => el('li', {},
        el('div', {}, c && c.name !== s.name ? c.name : s.name, el('div', { class: 'muted' }, [c && c.name !== s.name ? s.name : null, c?.deployed ? `Deployed ${ago(c.deployed * 1000, d.now)}` : null].filter(Boolean).join(' · '))),
        el('div', {}, c ? containerState(c) : 'No containers'))))));
    box.addEventListener('toggle', () => (box.open ? closed.delete(h.name) : closed.add(h.name)));
    return box;
  }));
}

function lists(d) {
  const { downloads, checks } = d.report;
  $('downloads-section').hidden = !downloads;
  if (downloads) {
    const idle = !downloads.items;
    $('downloads').replaceChildren(el('div', { class: 'card pad' }, el('strong', {}, downloads.paused ? 'Paused' : idle ? 'Nothing downloading' : `${bytes(downloads.speed)}/s`),
      idle ? null : el('div', { class: 'muted' }, `${plural(downloads.items, 'item')} in the queue${downloads.left && !downloads.paused ? `, ${span(downloads.left * 1000)} left` : ''}`)));
  }
  $('checks-section').hidden = !checks.length;
  const order = { down: 0, pending: 1, unknown: 2, maintenance: 3, up: 4 };
  const look = { up: ['ok', 'good', 'Up'], down: ['bad', 'bad', 'Down'], pending: ['wait', 'warn', 'Checking'], maintenance: ['wait', 'muted', 'Maintenance'], unknown: ['wait', 'muted', 'Unknown'] };
  $('checks').replaceChildren(el('ul', { class: 'rows card' }, [...checks].sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name)).map((c) => el('li', {},
    el('div', {}, c.name, c.uptime === null ? null : el('div', { class: 'muted' }, `${c.uptime}% up in 24 hours`)), el('div', {}, icon(look[c.state][0], look[c.state][1]), ` ${look[c.state][2]}`)))));
  $('activity').replaceChildren(d.events.length
    ? el('ul', { class: 'rows card' }, d.events.map((e) => el('li', {}, el('div', {}, e.title, e.text ? el('div', { class: 'muted' }, e.text) : null), el('div', { class: 'muted' }, when.format(e.at)))))
    : el('p', { class: 'muted' }, 'Nothing yet. Problems and fixes show up here.'));
}

// ---------- Loading ----------

class SignIn extends Error {}
async function call(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api/v1/${path}`, { method, body: body && JSON.stringify(body), redirect: 'manual', headers: { accept: 'application/json', ...(method === 'GET' ? {} : { 'x-schnauzer': '1', 'content-type': 'application/json' }) } });
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) throw new SignIn();
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `HTTP ${res.status}`);
  return res.json();
}

// ---------- iPhones ----------

async function phones(message = '') {
  const box = $('phones');
  let devices;
  try { ({ devices } = await call('devices')); } catch { box.replaceChildren(el('p', { class: 'muted' }, 'Couldn’t load the linked iPhones.')); return; }
  const now = Date.now();
  box.replaceChildren(el('div', { class: 'card' },
    el('ul', { class: 'rows' }, devices.map((d) => el('li', {},
      el('div', {}, d.name, el('div', { class: 'muted' }, `Linked ${ago(d.created, now)} · ${d.seen ? `last used ${ago(d.seen, now)}` : 'not used yet'}`)),
      el('button', { type: 'button', class: 'plain', 'aria-label': `Remove ${d.name}`, onclick: (e) => remove(e.currentTarget, d) }, 'Remove')))),
    el('div', { class: 'pad' }, devices.length ? null : el('p', { class: 'muted' }, 'No iPhone linked yet.'), message ? el('p', { class: 'bad', role: 'alert' }, message) : null,
      el('button', { type: 'button', class: 'main', onclick: link }, 'Link an iPhone'))));
}

// Two presses: the first asks, the second removes.
async function remove(button, device) {
  if (button.dataset.sure !== '1') { button.dataset.sure = '1'; button.textContent = 'Remove now?'; setTimeout(() => { button.dataset.sure = ''; button.textContent = 'Remove'; }, 5000); return; }
  let message = '';
  try { await call(`devices/${encodeURIComponent(device.id)}`, { method: 'DELETE' }); } catch (err) { message = err.message; }
  phones(message);
}

async function link() {
  let out;
  try { out = await call('devices', { method: 'POST', body: { name: 'iPhone' } }); } catch (err) { phones(err.message); return; }
  const { default: qrcode } = await import('/assets/vendor/qrcode-generator.2.0.4.js');
  const qr = qrcode(0, 'M');
  qr.addData(out.pair);
  qr.make();
  const n = qr.getModuleCount();
  let path = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c + 4} ${r + 4}h1v1h-1z`;
  const box = el('dialog', { class: 'pair', 'aria-labelledby': 'pair-title' },
    el('h2', { id: 'pair-title' }, 'Scan with the Schnauzer app'),
    el('p', { class: 'muted' }, 'On your iPhone, open Schnauzer and tap Scan link code. The code is shown only now. Treat it like a password.'),
    svg('svg', { class: 'qr', viewBox: `0 0 ${n + 8} ${n + 8}`, role: 'img', 'aria-label': 'Link code', 'shape-rendering': 'crispEdges' }, svg('path', { d: path })),
    el('details', {}, el('summary', {}, 'Can’t scan? Copy the code'), el('input', { readonly: true, value: out.pair, 'aria-label': 'Link code as text', onfocus: (e) => e.currentTarget.select() })),
    el('button', { type: 'button', class: 'main', onclick: () => box.close() }, 'Done'));
  box.addEventListener('close', () => { box.remove(); phones(); });
  document.body.append(box);
  box.showModal();
}

let data = null;
let failed = false;
function notice(title, text, action) {
  $('notice').hidden = false; $('content').hidden = true;
  $('notice').className = 'notice';
  $('notice').replaceChildren(el('h2', {}, title), el('p', { class: 'muted' }, text), ...(action ? [action] : []));
}
function render() {
  if (!data) return;
  if (!data.report) { notice('Waiting for the first report', 'Schnauzer is ready. Start the reporter at home and this page fills in within a minute.'); return; }
  $('notice').hidden = true; $('content').hidden = false;
  $('updated').textContent = failed ? 'Can’t refresh right now' : `Updated ${ago(data.at, data.now)}`;
  headline(data); servers(data); stacks(data); lists(data);
}
async function refresh() {
  try { data = await call('status'); failed = false; render(); } catch (err) {
    if (err instanceof SignIn) notice('Sign in to continue', 'Your sign-in has ended.', el('button', { type: 'button', onclick: () => location.reload() }, 'Sign in'));
    else if (data) { failed = true; render(); } else notice('Can’t reach Schnauzer', 'Check your connection. This page tries again by itself.');
  }
}
addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'r' && !e.metaKey && !e.ctrlKey && !e.altKey) refresh(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
setInterval(() => { if (!document.hidden) refresh(); }, REFRESH);
refresh();
phones();
