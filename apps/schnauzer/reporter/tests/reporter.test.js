import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadConfig, parseHosts, parseCertificates, fingerprint } from '../src/config.js';
import { safeName, assertClean } from '../src/clean.js';
import * as src from '../src/sources.js';
import { getJson, pinnedAgent, readCertificate } from '../src/http.js';
import { buildReport, sendReport } from '../src/report.js';

const KEY = 'k'.repeat(64);
const ENV = {
  SCHNAUZER_URL: 'https://schnauzer.example/', SCHNAUZER_KEY: KEY,
  HOSTS: 'NAS;local;http://10.0.0.1:61208, Node1;Node1;http://10.0.0.2:61208',
  PORTAINER_URL: 'https://10.0.0.1:9443', PORTAINER_KEY: 'ptr_secretsecret', PORTAINER_CERT_SHA256: 'AB:'.repeat(31) + 'AB',
  KUMA_URL: 'http://10.0.0.1:3001', SABNZBD_URL: 'http://10.0.0.1:8080', SABNZBD_KEY: 'sabsabsabsab',
};

// Answers shaped like the real services (Glances 5, Portainer, Kuma 2, SABnzbd).
const answers = {
  '/api/5/cpu': { total: 22.04, user: 20 }, '/api/5/mem': { percent: 61.2, total: 34e9 }, '/api/5/load': { min5: 1.234, cpucore: 8 },
  '/api/5/uptime': { seconds: 541 },
  '/api/5/fs': { data: [
    { mnt_point: '/etc/hosts', device_name: '/dev/md0', fs_type: 'ext4', size: 1e10, free: 5e9, percent: 50 },
    { mnt_point: '/rootfs', device_name: '/dev/md0', fs_type: 'ext4', size: 1e10, free: 5e9, percent: 50 },
    { mnt_point: '/rootfs/volume1', device_name: '/dev/vg1', fs_type: 'btrfs', size: 4e13, free: 4e12, percent: 91.3 },
    { mnt_point: '/rootfs/volume1/@docker', device_name: '/dev/vg1', fs_type: 'btrfs', size: 4e13, free: 4e12, percent: 91.3 },
    { mnt_point: '/rootfs/snap', device_name: '/dev/loop0', fs_type: 'squashfs', size: 3e9, free: 0, percent: 100 }] },
  '/api/endpoints': [{ Id: 1, Name: 'local', URL: 'unix:///var/run/docker.sock' }, { Id: 4, Name: 'Node1', URL: 'tcp://10.0.0.2:9001' }],
  '/api/stacks': [{ Id: 1, Name: 'arr', EndpointId: 1, Env: [{ name: 'RADARR_API_KEY', value: 'topsecret' }] }, { Id: 2, Name: 'kavita', EndpointId: 4 }],
  '/api/endpoints/1/docker/containers/json?all=1': [
    { Names: ['/radarr'], State: 'running', Status: 'Up 3 hours (healthy)', Created: 1797800000, Image: 'x', Labels: { 'com.docker.compose.project': 'arr' }, NetworkSettings: { Networks: { a: { IPAddress: '172.17.0.2' } } } },
    { Names: ['/sonarr'], State: 'running', Status: 'Up 1 minute (health: starting)', Created: 1797800000, Labels: { 'com.docker.compose.project': 'arr' } },
    { Names: ['/portainer'], State: 'running', Status: 'Up 2 days', Created: 1797000000, Labels: {} }],
  '/api/status-page/homepage': { publicGroupList: [{ name: 'All', monitorList: [{ id: 5, name: 'Radarr' }, { id: 6, name: 'http://10.0.0.1:7878' }] }] },
  '/api/status-page/heartbeat/homepage': { heartbeatList: { 5: [{ status: 0 }, { status: 1 }], 6: [{ status: 0 }] }, uptimeList: { '5_24': 0.99871, '6_24': 0.5 } },
  '/api?mode=queue': { queue: { paused: false, kbpersec: '1024.5', noofslots_total: 7, timeleft: '0:18:42', slots: [{ filename: 'Some.Movie.2026' }] } },
};
const get = async (url) => {
  const { pathname, search } = new URL(url);
  const a = answers[pathname + search] ?? answers[pathname] ?? answers[pathname + '?mode=queue'];
  if (!a) throw new Error('HTTP 404');
  return a;
};
const sources = {
  glances: (u) => src.glances(u, get), portainer: (c, e) => src.portainer({ ...c, cert: null }, e, get),
  kuma: (c) => src.kuma(c, get), sabnzbd: (c) => src.sabnzbd(c, get),
};

test('settings are read and checked', () => {
  const c = loadConfig(ENV);
  assert.equal(c.url, 'https://schnauzer.example');
  assert.deepEqual(c.hosts[0], { name: 'NAS', environment: 'local', glances: 'http://10.0.0.1:61208' });
  assert.equal(c.interval, 60_000);
  assert.throws(() => loadConfig({ ...ENV, SCHNAUZER_URL: 'http://schnauzer.example' }), /https/);
  assert.throws(() => loadConfig({ ...ENV, SCHNAUZER_KEY: 'short' }), /too short/);
  assert.throws(() => loadConfig({ ...ENV, PORTAINER_CERT_SHA256: '' }), /fingerprint/);
  assert.throws(() => parseHosts('JustAName'), /each entry/);
  assert.equal(fingerprint('sha256 Fingerprint=' + 'AB:'.repeat(31) + 'AB'), 'ab'.repeat(32));
});

test('a full report has the listed fields and nothing private', async () => {
  const r = await buildReport(loadConfig(ENV), { sources, now: 1 });
  assert.deepEqual(r.sources, { portainer: true, kuma: true, sabnzbd: true });
  const [nas, node1] = r.hosts;
  assert.equal(nas.online, true);
  assert.equal(nas.stats.cpu, 22);
  assert.deepEqual(nas.stats.disks.map((d) => [d.name, d.percent]), [['System', 50], ['volume1', 91.3]]);
  assert.deepEqual(nas.stacks.map((s) => s.name), ['arr', 'Not in a stack']);
  assert.deepEqual(nas.stacks[0].containers.map((c) => [c.name, c.health]), [['radarr', 'healthy'], ['sonarr', 'starting']]);
  assert.equal(node1.online, false); // its containers call answers 404 here
  assert.deepEqual(r.checks, [{ name: 'Radarr', state: 'up', uptime: 99.87 }, { name: 'Hidden name', state: 'down', uptime: 50 }]);
  assert.deepEqual(r.downloads, { paused: false, speed: 1049088, items: 7, left: 1122 });
  const text = JSON.stringify(r);
  for (const bad of ['10.0.0', '172.17', 'topsecret', 'RADARR_API_KEY', 'Some.Movie', '://', 'ptr_']) assert.ok(!text.includes(bad), bad);
});

test('one broken source does not stop the report', async () => {
  const logs = [];
  const r = await buildReport(loadConfig(ENV), { sources: { ...sources, kuma: async () => { throw new Error('timed out'); }, glances: async () => { throw new Error('x'); } }, log: (t) => logs.push(t) });
  assert.equal(r.sources.kuma, false);
  assert.equal(r.sources.portainer, true);
  assert.equal(r.hosts[0].stats, null);
  assert.ok(logs.includes('kuma: timed out'));
});

test('private text is hidden in names and blocked in reports', () => {
  for (const s of ['nas 10.0.0.9', 'x http://a', 'fe80:0:0:1::1', 'aa:bb:cc:dd:ee:ff']) assert.equal(safeName(s), 'Hidden name', s);
  for (const s of ['radarr', 'Uptime Kuma 2.0.1', '0:18:42', 'Tdarr :: node']) assert.equal(safeName(s), s);
  assert.throws(() => assertClean({ a: [{ b: '10.1.2.3' }] }), /IP address/);
  assert.throws(() => assertClean({ a: 'xx-secret-key-xx' }, ['secret-key']), /contains a key/);
  assertClean({ a: 'fine', n: 192168150 });
});

test('certificates to watch: settings, the report, and one that cannot be read', async () => {
  assert.deepEqual(parseCertificates('Home names;proxy:443;home.example, Other;other.example:8443'), [
    { name: 'Home names', host: 'proxy', port: 443, servername: 'home.example' }, { name: 'Other', host: 'other.example', port: 8443, servername: 'other.example' }]);
  for (const bad of ['Name', 'Name;proxy', 'Name;https://proxy:443', 'Name;proxy:99999']) assert.throws(() => parseCertificates(bad), /each entry/, bad);
  const c = loadConfig({ ...ENV, CERTIFICATES: 'Home names;proxy:443;home.example,Other;other.example:8443' });
  const logs = [];
  const read = async (t) => { if (t.host === 'proxy') return { expires: 1800000000000, trusted: true }; throw Object.assign(new Error('connect 10.0.0.1:8443'), { code: 'ECONNREFUSED' }); };
  const r = await buildReport(c, { sources: { ...sources, certificate: (t) => src.certificate(t, read) }, log: (t) => logs.push(t) });
  assert.deepEqual(r.certs, [{ name: 'Home names', expires: 1800000000000, trusted: true }, { name: 'Other', expires: null, trusted: null }]);
  assert.deepEqual(logs.filter((l) => l.startsWith('certificate')), ['certificate (Other): ECONNREFUSED']);
  assert.deepEqual((await buildReport(loadConfig(ENV), { sources })).certs, []);
});

test('a certificate is read without sending a request, trusted or not', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cert-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '30', '-subj', '/CN=home.example', '-addext', 'subjectAltName=DNS:home.example', '-keyout', join(dir, 'k'), '-out', join(dir, 'c')], { stdio: 'ignore' });
  let requests = 0;
  const names = [];
  const cert = readFileSync(join(dir, 'c'));
  const server = https.createServer({ key: readFileSync(join(dir, 'k')), cert, SNICallback: (n, done) => { names.push(n); done(null); } }, (_q, res) => { requests++; res.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const target = { host: '127.0.0.1', port: server.address().port, servername: 'home.example' };
  try {
    const seen = await readCertificate(target, { ca: cert });
    assert.ok(Math.abs(seen.expires - Date.now() - 30 * 86400_000) < 120_000);
    assert.equal(seen.trusted, true);
    assert.equal((await readCertificate(target)).trusted, false, 'unknown issuer');
    assert.equal((await readCertificate({ ...target, servername: 'other.example' }, { ca: cert })).trusted, false, 'wrong name');
    assert.equal(names[0], 'home.example');
    assert.equal(requests, 0);
  } finally { server.close(); }
  await assert.rejects(readCertificate(target), /ECONNREFUSED/);
});

test('sending explains a missing Bypass rule', async () => {
  const c = loadConfig(ENV);
  let seen;
  await sendReport(c, { v: 1 }, async (url, init) => { seen = { url, init }; return new Response('{}', { status: 200 }); });
  assert.equal(seen.url, 'https://schnauzer.example/api/home/report');
  assert.equal(seen.init.headers.authorization, `Bearer ${KEY}`);
  await assert.rejects(sendReport(c, {}, async () => new Response(null, { status: 302 })), /Bypass/);
  await assert.rejects(sendReport(c, {}, async () => new Response(null, { status: 401 })), /401/);
});

test('the pinned certificate is checked before the key is sent', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pin-'));
  const make = (n) => execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1', '-subj', '/CN=x', '-keyout', join(dir, `${n}.key`), '-out', join(dir, `${n}.crt`)], { stdio: 'ignore' });
  make('a');
  const print = fingerprint(execFileSync('openssl', ['x509', '-in', join(dir, 'a.crt'), '-noout', '-fingerprint', '-sha256'], { encoding: 'utf8' }).trim());
  let requests = 0;
  const server = https.createServer({ key: readFileSync(join(dir, 'a.key')), cert: readFileSync(join(dir, 'a.crt')) }, (_q, res) => { requests++; res.end('{"ok":true}'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `https://127.0.0.1:${server.address().port}/`;
  try {
    assert.deepEqual(await getJson(url, { agent: pinnedAgent(print) }), { ok: true });
    await assert.rejects(getJson(url, { agent: pinnedAgent('0'.repeat(64)), headers: { 'x-api-key': 'k' } }), /does not match/);
    assert.equal(requests, 1);
  } finally { server.close(); }
});

test('the reporter has no way to change anything at home', () => {
  const dir = new URL('../src/', import.meta.url);
  for (const f of readdirSync(dir)) {
    const text = readFileSync(new URL(f, dir), 'utf8');
    const methods = [...text.matchAll(/method: '([A-Z]+)'/g)].map((m) => m[1]);
    assert.deepEqual(methods.filter((m) => m !== 'GET'), f === 'report.js' ? ['POST'] : [], f);
  }
});
