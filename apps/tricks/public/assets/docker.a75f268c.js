/*!
 * A pretend Docker for the Docker course, added to the pretend shell as the
 * `docker` command (plus `curl` to reach published ports). Images, containers,
 * networks, volumes, builds from a Dockerfile, a pretend Docker Hub and
 * `docker compose` all live in memory. Each container gets its own small
 * pretend Linux (another Shell), so `docker exec web ls /` really looks inside.
 * No DOM code, so it runs in Node too.
 */
(function (root) {
  'use strict';

  const { Shell } = root.OpenVim;

  /* ---------- small helpers ---------- */

  function h8(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  function hex64(seed) { let out = ''; for (let i = 0; out.length < 64; i++) out += h8(seed + ':' + i); return out.slice(0, 64); }
  const short = (id) => id.slice(0, 12);
  const mkdir = () => ({ type: 'dir', children: {} });
  const mkfile = (c) => ({ type: 'file', content: c || '' });
  function fromObj(o) { const d = mkdir(); for (const [k, v] of Object.entries(o || {})) d.children[k] = typeof v === 'string' ? mkfile(v) : fromObj(v); return d; }
  function toObj(n) { if (n.type === 'file') return n.content; const o = {}; for (const k of Object.keys(n.children).sort()) o[k] = toObj(n.children[k]); return o; }
  const copy = (o) => JSON.parse(JSON.stringify(o));
  function norm(p) { const out = []; for (const s of String(p).split('/')) { if (!s || s === '.') continue; if (s === '..') out.pop(); else out.push(s); } return '/' + out.join('/'); }
  const join = (base, p) => (String(p).startsWith('/') ? norm(p) : norm(base + '/' + p));
  const dirname = (p) => norm(p).replace(/\/[^/]*$/, '') || '/';
  const basename = (p) => norm(p).split('/').pop();
  function getNode(rootNode, p) { let n = rootNode; for (const s of norm(p).split('/').filter(Boolean)) { if (!n || n.type !== 'dir') return null; n = n.children[s]; } return n || null; }
  function mkdirp(rootNode, p) { let n = rootNode; for (const s of norm(p).split('/').filter(Boolean)) { if (!n.children[s] || n.children[s].type !== 'dir') n.children[s] = mkdir(); n = n.children[s]; } return n; }
  function setNode(rootNode, p, node) { mkdirp(rootNode, dirname(p)).children[basename(p)] = node; }
  function bytes(n) { if (!n) return 0; if (n.type === 'file') return n.content.length; return Object.values(n.children).reduce((a, c) => a + bytes(c), 0); }
  function fmtSize(b) { if (b < 1000) return Math.round(b) + 'B'; const u = ['kB', 'MB', 'GB', 'TB']; let v = b / 1000; let i = 0; while (v >= 1000 && i < 3) { v /= 1000; i++; } return parseFloat(v.toPrecision(3)) + u[i]; }
  function fmtMiB(b) { if (b >= 1024 ** 3) return (b / 1024 ** 3).toFixed(2) + 'GiB'; if (b >= 1024 ** 2) return (b / 1024 ** 2).toFixed(2) + 'MiB'; return (b / 1024).toFixed(1) + 'KiB'; }
  function parseMem(s) {
    const m = /^(\d+(?:\.\d+)?)([bkmg]?)b?$/i.exec(String(s).trim());
    if (!m) throw new DockerError(`invalid size: '${s}'`);
    return Math.round(parseFloat(m[1]) * { '': 1, b: 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3 }[m[2].toLowerCase()]);
  }
  const lines = (s) => { const l = String(s).split('\n'); if (l[l.length - 1] === '') l.pop(); return l; };
  const quoteArg = (a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${String(a).replace(/'/g, "'\\''")}'`);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  class DockerError extends Error {}
  const fail = (msg) => { throw new DockerError(msg); };

  /** Columns padded like docker's tabwriter (three spaces between). */
  function table(head, rows) {
    const all = [head].concat(rows).map((r) => r.map((c) => String(c == null ? '' : c)));
    const w = head.map((_, i) => Math.max(...all.map((r) => (r[i] || '').length)));
    return all.map((r) => r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(w[i] + 3))).join('').replace(/\s+$/, '')).join('\n') + '\n';
  }

  /** Command-line options: 'd|detach name= p|publish=*' (= takes a value, * repeats). */
  const specCache = {};
  function spec(str) {
    if (specCache[str]) return specCache[str];
    const m = {};
    for (const tok of str.trim().split(/\s+/)) {
      const names = tok.replace(/[=*]/g, '').split('|');
      const s = { key: names.find((x) => x.length > 1) || names[0], val: tok.includes('='), multi: tok.includes('*') };
      names.forEach((n) => { m[n] = s; });
    }
    return (specCache[str] = m);
  }
  function getopts(args, specStr, cmd, stopAtFirst) {
    const sp = spec(specStr + ' help'); const o = {}; const rest = [];
    const set = (s, v) => { if (s.multi) (o[s.key] = o[s.key] || []).push(v); else o[s.key] = v; };
    const bad = (m) => fail(`${m}\nSee 'docker ${cmd} --help'.`);
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--') { rest.push(...args.slice(i + 1)); break; }
      if (a.startsWith('--') && a.length > 2) {
        const eq = a.indexOf('='); const n = eq < 0 ? a.slice(2) : a.slice(2, eq); let v = eq < 0 ? undefined : a.slice(eq + 1);
        const s = sp[n]; if (!s) bad(`unknown flag: --${n}`);
        if (s.val) { if (v === undefined) { v = args[++i]; if (v === undefined) bad(`flag needs an argument: --${n}`); } } else v = v === undefined ? true : v !== 'false';
        set(s, v); continue;
      }
      if (a.startsWith('-') && a.length > 1 && !/^-\d/.test(a)) {
        for (let k = 1; k < a.length; k++) {
          const c = a[k]; const s = sp[c]; if (!s) bad(`unknown shorthand flag: '${c}' in ${a}`);
          if (s.val) { let v = a.slice(k + 1); if (v.startsWith('=')) v = v.slice(1); if (!v) { v = args[++i]; if (v === undefined) bad(`flag needs an argument: '${c}' in -${c}`); } set(s, v); break; }
          set(s, true);
        }
        continue;
      }
      if (stopAtFirst) { rest.push(...args.slice(i)); break; }
      rest.push(a);
    }
    return { o, rest };
  }

  /* ---------- base images: a tiny Linux for each ---------- */

  const BUSYBOX = ['sh', 'ash', 'busybox', 'cat', 'cp', 'echo', 'env', 'grep', 'hostname', 'ls', 'mkdir', 'mv', 'ping', 'ps', 'rm', 'sleep', 'tail', 'uname', 'wget', 'whoami'];
  const OS = {
    alpine: { release: 'NAME="Alpine Linux"\nID=alpine\nVERSION_ID=3.21.0\nPRETTY_NAME="Alpine Linux v3.21"\nHOME_URL="https://alpinelinux.org/"\n', shell: '/bin/sh', bin: BUSYBOX, sbin: ['apk'], usrbin: [] },
    busybox: { release: null, shell: 'sh', bin: BUSYBOX, sbin: [], usrbin: [] },
    debian: { release: 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nNAME="Debian GNU/Linux"\nVERSION_ID="12"\nVERSION="12 (bookworm)"\nVERSION_CODENAME=bookworm\nID=debian\nHOME_URL="https://www.debian.org/"\n', shell: '/bin/bash', bin: ['bash', 'cat', 'cp', 'echo', 'grep', 'hostname', 'ls', 'mkdir', 'mv', 'rm', 'sh', 'sleep', 'tail', 'uname'], sbin: [], usrbin: ['apt', 'apt-get', 'env', 'whoami', 'ps'] },
    ubuntu: { release: 'PRETTY_NAME="Ubuntu 24.04.1 LTS"\nNAME="Ubuntu"\nVERSION_ID="24.04"\nVERSION="24.04.1 LTS (Noble Numbat)"\nVERSION_CODENAME=noble\nID=ubuntu\nID_LIKE=debian\nHOME_URL="https://www.ubuntu.com/"\n', shell: '/bin/bash', bin: ['bash', 'cat', 'cp', 'echo', 'grep', 'hostname', 'ls', 'mkdir', 'mv', 'rm', 'sh', 'sleep', 'tail', 'uname'], sbin: [], usrbin: ['apt', 'apt-get', 'env', 'whoami', 'ps'] },
    scratch: null
  };
  const BIN = '\x7fELF (pretend program)\n';
  const files = (names) => Object.fromEntries(names.map((n) => [n, BIN]));
  function baseFs(os) {
    const d = OS[os];
    if (!d) return {};
    const fs = { bin: files(d.bin), dev: { null: '' }, etc: { hostname: '', hosts: '127.0.0.1\tlocalhost\n', passwd: 'root:x:0:0:root:/root:' + (d.shell.startsWith('/') ? d.shell : '/bin/sh') + '\n' }, home: {}, proc: {}, root: {}, sbin: files(d.sbin), tmp: {}, usr: { bin: files(d.usrbin), local: { bin: {} }, share: {} }, var: { log: {} } };
    if (d.release) fs.etc['os-release'] = d.release;
    if (os === 'alpine') fs.etc['alpine-release'] = '3.21.0\n';
    if (os === 'debian') fs.etc.debian_version = '12.8\n';
    return fs;
  }
  function merge(a, b) { for (const [k, v] of Object.entries(b || {})) { if (typeof v === 'object' && typeof a[k] === 'object') merge(a[k], v); else a[k] = v; } return a; }

  const NGINX_HTML = '<!DOCTYPE html>\n<html>\n<head>\n<title>Welcome to nginx!</title>\n</head>\n<body>\n<h1>Welcome to nginx!</h1>\n<p>If you see this page, the nginx web server is successfully installed and\nworking. Further configuration is required.</p>\n<p><em>Thank you for using nginx.</em></p>\n</body>\n</html>\n';
  const HELLO = `
Hello from Docker!
This message shows that your installation appears to be working correctly.

To generate this message, Docker took the following steps:
 1. The Docker client contacted the Docker daemon.
 2. The Docker daemon pulled the "hello-world" image from the Docker Hub.
 3. The Docker daemon created a new container from that image which runs the
    executable that produces the output you are currently reading.
 4. The Docker daemon streamed that output to the Docker client, which sent it
    to your terminal.

To try something more ambitious, you can run an Ubuntu container with:
 $ docker run -it ubuntu bash

Share images, automate workflows, and more with a free Docker ID:
 https://hub.docker.com/

For more examples and ideas, visit:
 https://docs.docker.com/get-started/
`;

  /** The pretend Docker Hub. Sizes are roughly the real ones. */
  const HUB = {
    'hello-world': { tags: ['latest'], os: 'scratch', size: 13.3e3, cmd: ['/hello'], fs: { hello: BIN }, desc: 'Hello World! (an example of minimal Dockerization)', stars: 2400, age: '20 months ago' },
    alpine: { tags: ['latest', '3.21', '3.20'], os: 'alpine', size: 7.8e6, cmd: ['/bin/sh'], desc: 'A minimal Docker image based on Alpine Linux with a complete package index', stars: 11300, age: '3 weeks ago' },
    busybox: { tags: ['latest', '1.37'], os: 'busybox', size: 4.27e6, cmd: ['sh'], desc: 'Busybox base image.', stars: 3300, age: '3 months ago' },
    ubuntu: { tags: ['latest', '24.04', '22.04'], os: 'ubuntu', size: 78.1e6, cmd: ['/bin/bash'], desc: 'Ubuntu is a Debian-based Linux operating system based on free software.', stars: 17600, age: '5 weeks ago' },
    debian: { tags: ['latest', 'bookworm', 'bookworm-slim'], os: 'debian', size: 117e6, cmd: ['bash'], desc: 'Debian is a Linux distribution that\'s composed entirely of free and open-source software.', stars: 5200, age: '3 weeks ago' },
    nginx: { tags: ['latest', '1.27', 'alpine'], os: 'debian', size: 192e6, cmd: ['nginx', '-g', 'daemon off;'], entrypoint: ['/docker-entrypoint.sh'], expose: ['80/tcp'], env: { NGINX_VERSION: '1.27.3' }, stop: 'SIGQUIT',
      fs: { 'docker-entrypoint.sh': '#!/bin/sh\n', etc: { nginx: { 'nginx.conf': 'user  nginx;\nworker_processes  auto;\n\nevents {\n    worker_connections  1024;\n}\n\nhttp {\n    include /etc/nginx/conf.d/*.conf;\n}\n', 'conf.d': { 'default.conf': 'server {\n    listen       80;\n    server_name  localhost;\n\n    location / {\n        root   /usr/share/nginx/html;\n        index  index.html index.htm;\n    }\n}\n' } } }, usr: { sbin: { nginx: BIN }, bin: { curl: BIN }, share: { nginx: { html: { 'index.html': NGINX_HTML, '50x.html': '<!DOCTYPE html>\n<html>\n<head><title>Error</title></head>\n<body>\n<h1>An error occurred.</h1>\n</body>\n</html>\n' } } } } },
      desc: 'Official build of Nginx.', stars: 20500, age: '2 weeks ago' },
    httpd: { tags: ['latest', '2.4'], os: 'debian', size: 148e6, cmd: ['httpd-foreground'], workdir: '/usr/local/apache2', expose: ['80/tcp'], env: { HTTPD_VERSION: '2.4.62' },
      fs: { usr: { local: { bin: { 'httpd-foreground': '#!/bin/sh\n' }, apache2: { htdocs: { 'index.html': '<html><body><h1>It works!</h1></body></html>\n' }, conf: { 'httpd.conf': 'ServerRoot "/usr/local/apache2"\nListen 80\nDocumentRoot "/usr/local/apache2/htdocs"\n' } } } } },
      desc: 'The Apache HTTP Server Project', stars: 4800, age: '2 months ago' },
    redis: { tags: ['latest', '7', '7-alpine'], os: 'debian', size: 117e6, cmd: ['redis-server'], entrypoint: ['docker-entrypoint.sh'], workdir: '/data', expose: ['6379/tcp'], env: { REDIS_VERSION: '7.4.1' },
      fs: { data: {}, usr: { local: { bin: { 'redis-server': BIN, 'redis-cli': BIN, 'docker-entrypoint.sh': '#!/bin/sh\n' } } } },
      desc: 'Redis is the world\'s fastest data platform for caching, vector search, and NoSQL databases.', stars: 13100, age: '6 weeks ago' },
    postgres: { tags: ['latest', '17', '16', '17-alpine'], os: 'debian', size: 435e6, cmd: ['postgres'], entrypoint: ['docker-entrypoint.sh'], expose: ['5432/tcp'], env: { PG_MAJOR: '17', PGDATA: '/var/lib/postgresql/data' }, stop: 'SIGINT',
      fs: { usr: { bin: { psql: BIN }, local: { bin: { 'docker-entrypoint.sh': '#!/bin/sh\n' } }, lib: { postgresql: { 17: { bin: { postgres: BIN } } } } }, var: { lib: { postgresql: { data: {} } } } },
      desc: 'The PostgreSQL object-relational database system provides reliability and data integrity.', stars: 14200, age: '3 weeks ago' },
    node: { tags: ['latest', '22', '20', 'lts', '22-alpine', '20-alpine', '22-slim'], os: 'debian', size: 1.12e9, cmd: ['node'], entrypoint: ['docker-entrypoint.sh'], env: { NODE_VERSION: '22.12.0', YARN_VERSION: '1.22.22' },
      fs: { usr: { bin: { curl: BIN }, local: { bin: { node: BIN, npm: BIN, npx: BIN, 'docker-entrypoint.sh': '#!/bin/sh\n' }, lib: { node_modules: { npm: {} } } } } },
      desc: 'Node.js is a JavaScript-based platform for server-side and networking applications.', stars: 13900, age: '2 weeks ago' },
    python: { tags: ['latest', '3.13', '3.12', '3.12-slim', '3.12-alpine'], os: 'debian', size: 1.02e9, cmd: ['python3'], env: { PYTHON_VERSION: '3.12.8', LANG: 'C.UTF-8' },
      fs: { usr: { bin: { curl: BIN }, local: { bin: { python: BIN, python3: BIN, pip: BIN, pip3: BIN }, lib: { 'python3.12': { 'site-packages': {} } } } } },
      desc: 'Python is an interpreted, interactive, object-oriented, open-source programming language.', stars: 10100, age: '2 weeks ago' },
    registry: { tags: ['latest', '2'], os: 'alpine', size: 25.4e6, cmd: ['/etc/docker/registry/config.yml'], entrypoint: ['/entrypoint.sh'], expose: ['5000/tcp'], fs: { 'entrypoint.sh': '#!/bin/sh\n', bin: { registry: BIN }, etc: { docker: { registry: { 'config.yml': 'version: 0.1\nhttp:\n  addr: :5000\n' } } } },
      desc: 'Distribution implementation for storing and distributing of container images and artifacts', stars: 4100, age: '14 months ago' }
  };

  function hubImage(name, tag) {
    const h = HUB[name]; if (!h || !h.tags.includes(tag)) return null;
    let os = h.os; let size = h.size;
    if (/alpine/.test(tag)) { os = 'alpine'; size = Math.round(h.size * (name === 'node' ? 0.14 : name === 'python' ? 0.055 : 0.3)); }
    if (/slim/.test(tag)) size = Math.round(h.size * 0.18);
    if (name === 'nginx' && tag === 'alpine') size = 47.9e6;
    const fs = merge(baseFs(os), copy(h.fs || {}));
    if (os === 'alpine' && fs.usr && fs.usr.bin) delete fs.usr.bin.curl;
    const id = hex64('hub:' + name + ':' + tag);
    const nLayers = h.os === 'scratch' ? 1 : name === 'alpine' || name === 'busybox' ? 1 : 3 + (name.length % 4);
    const history = [];
    for (let i = 0; i < nLayers; i++) history.push({ by: i === 0 ? `/bin/sh -c #(nop) ADD file:${h8(name + i)}${h8(tag)} in / ` : `RUN /bin/sh -c set -eux; # (${name} setup step ${i})`, size: Math.round(size / nLayers), age: h.age });
    const cmdJson = JSON.stringify(h.cmd);
    if (h.entrypoint) history.push({ by: `ENTRYPOINT ${JSON.stringify(h.entrypoint)}`, size: 0, age: h.age });
    if (h.expose) history.push({ by: `EXPOSE map[${h.expose[0]}:{}]`, size: 0, age: h.age });
    history.push({ by: `CMD ${cmdJson}`, size: 0, age: h.age });
    return {
      id, tags: [`${name}:${tag}`], size, fs, os, age: h.age, history: history.reverse(), digest: 'sha256:' + hex64('digest:' + name + tag),
      config: { cmd: h.cmd.slice(), entrypoint: (h.entrypoint || []).slice(), env: Object.assign({ PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' }, h.env || {}), workdir: h.workdir || '/', expose: (h.expose || []).slice(), user: '', labels: {}, volumes: [], stop: h.stop || 'SIGTERM' }
    };
  }

  /** "nginx" -> { repo: "nginx", tag: "latest", registry: "docker.io" } */
  function parseRef(ref) {
    let s = String(ref); let digest = null;
    const at = s.indexOf('@'); if (at >= 0) { digest = s.slice(at + 1); s = s.slice(0, at); }
    const slash = s.lastIndexOf('/'); const colon = s.lastIndexOf(':');
    let tag = 'latest'; let repo = s;
    if (colon > slash) { tag = s.slice(colon + 1); repo = s.slice(0, colon); }
    if (!/^[a-z0-9]+([._-][a-z0-9]+)*(:\d+)?(\/[a-z0-9]+([._-]+[a-z0-9]+)*)*$/.test(repo)) fail(`invalid reference format: repository name (${repo}) must be lowercase`);
    let registry = 'docker.io';
    const first = repo.split('/')[0];
    if (repo.includes('/') && (first.includes('.') || first.includes(':') || first === 'localhost')) registry = first;
    if (repo.startsWith('docker.io/')) repo = repo.slice(10);
    if (repo.startsWith('library/')) repo = repo.slice(8);
    return { repo, tag, registry, digest, full: `${repo}:${tag}` };
  }

  /* ---------- the engine ---------- */

  const ADJ = ['admiring', 'brave', 'clever', 'dreamy', 'eager', 'festive', 'gentle', 'happy', 'jolly', 'keen', 'lucid', 'merry', 'nifty', 'optimistic', 'quirky', 'relaxed', 'sharp', 'tender', 'upbeat', 'vibrant', 'wizardly', 'zen'];
  const WHO = ['turing', 'lovelace', 'hopper', 'curie', 'noether', 'hamilton', 'ritchie', 'thompson', 'torvalds', 'franklin', 'goodall', 'johnson', 'meitner', 'babbage', 'shannon', 'darwin', 'tesla', 'yalow', 'wozniak', 'kare', 'liskov', 'knuth'];

  class Engine {
    constructor(host) {
      this.host = host; this.tick = 0; this.n = 0;
      this.images = []; this.containers = []; this.volumes = {}; this.cache = {};
      this.networks = {};
      ['bridge', 'host', 'none'].forEach((n) => { this.networks[n] = { id: hex64('net:' + n), name: n, driver: n === 'none' ? 'null' : n, builtin: true, subnet: n === 'bridge' ? '172.17.0.0/16' : '', created: 0, labels: {} }; });
      this.netSeq = 0; this.login = null; this.registries = { 'docker.io': {} };
    }
    now() { return this.tick; }
    id(kind) { this.n++; return hex64(kind + ':' + this.n + ':' + h8(String(this.tick))); }
    age(t) { return age((this.tick - t) * 17); }
    /* images */
    findImage(ref, quiet) {
      if (!ref) return null;
      const s = String(ref).replace(/^sha256:/, '');
      if (/^[0-9a-f]{4,64}$/.test(s)) { const hit = this.images.find((i) => i.id.startsWith(s)); if (hit) return hit; }
      let r; try { r = parseRef(ref); } catch (e) { if (quiet) return null; throw e; }
      const full = r.registry !== 'docker.io' ? `${r.repo}:${r.tag}` : r.full;
      return this.images.find((i) => i.tags.includes(full)) || null;
    }
    addImage(img) {
      for (const t of img.tags) for (const o of this.images) if (o !== img) o.tags = o.tags.filter((x) => x !== t);
      if (!this.images.includes(img)) this.images.push(img);
      return img;
    }
    /* containers */
    findCtr(ref) {
      if (!ref) return null;
      const s = String(ref).replace(/^\//, '');
      return this.containers.find((c) => c.name === s) || (s.length >= 2 && this.containers.find((c) => c.id.startsWith(s))) || null;
    }
    ctr(ref) { const c = this.findCtr(ref); if (!c) fail(`Error response from daemon: No such container: ${ref}`); return c; }
    freeName() { for (let i = 0; ; i++) { const n = `${ADJ[(this.n * 7 + i) % ADJ.length]}_${WHO[(this.n * 3 + i * 5) % WHO.length]}`; if (!this.findCtr(n)) return n; } }
    network(ref) {
      if (this.networks[ref]) return this.networks[ref];
      return Object.values(this.networks).find((n) => n.id.startsWith(ref) && ref.length >= 2) || null;
    }
    ipFor(net) {
      const idx = net.name === 'bridge' ? 17 : net.idx;
      const used = new Set(this.containers.map((c) => c.networks[net.name] && c.networks[net.name].ip).filter(Boolean));
      for (let i = 2; ; i++) { const ip = `172.${idx}.0.${i}`; if (!used.has(ip)) return ip; }
    }
    volume(name, labels) {
      if (!this.volumes[name]) this.volumes[name] = { name, node: mkdir(), created: this.tick, labels: labels || {}, fresh: true };
      return this.volumes[name];
    }
  }
  function age(sec) {
    if (sec < 1) return 'Less than a second';
    if (sec < 60) return `${sec} seconds`;
    if (sec < 120) return 'About a minute';
    if (sec < 3600) return `${Math.floor(sec / 60)} minutes`;
    if (sec < 7200) return 'About an hour';
    return `${Math.floor(sec / 3600)} hours`;
  }
  function engine(sh) { if (!sh.docker) sh.docker = new Engine(sh); return sh.docker; }

  /* ---------- pulling and the registry ---------- */

  function registryFor(eng, r) {
    if (r.registry === 'docker.io') return eng.registries['docker.io'];
    const port = (r.registry.split(':')[1]) | 0;
    const up = (r.registry.startsWith('localhost') || r.registry.startsWith('127.0.0.1')) && eng.containers.find((c) => c.state === 'running' && c.proc && c.proc.kind === 'registry' && c.ports.some((p) => p.host === port));
    if (!up) return null;
    const key = 'local:' + up.id; return (eng.registries[key] = eng.registries[key] || {});
  }
  function remoteImage(eng, r) {
    const reg = registryFor(eng, r);
    if (reg === null) fail(`Error response from daemon: Get "https://${r.registry}/v2/": dial tcp ${r.registry}: connect: connection refused`);
    if (reg[r.full]) return copy(reg[r.full]);
    if (r.registry !== 'docker.io') return null;
    return hubImage(r.repo, r.tag);
  }
  function pull(eng, ref, opts) {
    const r = parseRef(ref);
    const img = remoteImage(eng, r);
    if (!img) {
      const known = r.registry === 'docker.io' && (HUB[r.repo] || eng.registries['docker.io'][r.repo + ':latest'] || Object.keys(eng.registries['docker.io']).some((k) => k.startsWith(r.repo + ':')));
      if (known) fail(`Error response from daemon: manifest for ${r.full} not found: manifest unknown: manifest unknown`);
      fail(`Error response from daemon: pull access denied for ${r.repo}, repository does not exist or may require 'docker login': denied: requested access to the resource is denied`);
    }
    const name = r.registry !== 'docker.io' ? `${r.repo}:${r.tag}` : r.full;
    const have = eng.findImage(name, true);
    const ns = r.registry !== 'docker.io' ? r.repo : r.repo.includes('/') ? r.repo : 'library/' + r.repo;
    if (have && have.id === img.id) return { out: (opts && opts.quiet) ? '' : `${r.tag}: Pulling from ${ns}\nDigest: ${img.digest}\nStatus: Image is up to date for ${name}\n${r.registry === 'docker.io' ? 'docker.io/' + ns : r.repo}:${r.tag}\n`, img: have };
    const existing = eng.images.find((i) => i.id === img.id);
    img.tags = [name]; img.pulledAt = eng.tick;
    if (existing) { existing.tags.push(name); eng.addImage(existing); } else eng.addImage(img);
    const layers = img.history.filter((h) => h.size).map((h, i) => `${h8(img.id + i)}${h8(name + i).slice(0, 4)}: Pull complete`);
    let out = '';
    if (!(opts && opts.quiet)) {
      if (!/:/.test(String(ref).split('/').pop()) && !(opts && opts.implicit)) out += 'Using default tag: latest\n';
      out += `${r.tag}: Pulling from ${ns}\n${layers.join('\n')}\nDigest: ${img.digest}\nStatus: Downloaded newer image for ${name}\n`;
      if (!(opts && opts.implicit)) out += `${r.registry === 'docker.io' ? 'docker.io/' + ns : r.repo}:${r.tag}\n`;
    }
    return { out, img: existing || img };
  }
  function imageOrPull(eng, ref, out) {
    let img = eng.findImage(ref, true);
    if (img) return img;
    if (/^[0-9a-f]{12,64}$/.test(ref)) fail(`Error response from daemon: No such image: ${ref}`);
    const r = parseRef(ref);
    out.push(`Unable to find image '${r.registry !== 'docker.io' ? r.repo : r.repo}:${r.tag}' locally\n`);
    const p = pull(eng, ref, { implicit: true });
    out.push(p.out);
    img = p.img;
    return img;
  }

  /* ---------- containers ---------- */

  const RUN_SPEC = 'd|detach i|interactive t|tty rm name= p|publish=* P|publish-all e|env=* env-file=* v|volume=* mount=* network|net= network-alias=* w|workdir= entrypoint= restart= m|memory= memory-swap= cpus= c|cpu-shares= cpuset-cpus= cap-add=* cap-drop=* read-only u|user= h|hostname= link=* l|label=* expose=* privileged init pull= platform= tmpfs=* add-host=* dns=* security-opt=* ulimit=* device=* log-driver= log-opt=* sig-proxy= a|attach=* q|quiet stop-signal= stop-timeout= pids-limit= cidfile= gpus= health-cmd= health-interval= label-file=* oom-kill-disable shm-size= ipc= pid= runtime= group-add=*';

  function parsePorts(list, img) {
    const out = [];
    for (const raw of list || []) {
      const s = String(raw);
      const m = /^(?:(\d+\.\d+\.\d+\.\d+|\[[^\]]*\]):)?(?:(\d*)(?:-\d+)?:)?(\d+)(?:-\d+)?(?:\/(tcp|udp|sctp))?$/.exec(s);
      if (!m) fail(`docker: invalid publish opts format (should be name=value but got '${s}')`);
      out.push({ ip: m[1] || '0.0.0.0', host: m[2] ? parseInt(m[2], 10) : 0, ctr: parseInt(m[3], 10), proto: m[4] || 'tcp' });
    }
    void img;
    return out;
  }
  function envList(sh, o, base) {
    const env = Object.assign({}, base);
    for (const f of o['env-file'] || []) {
      const txt = sh.read(f);
      if (txt == null) fail(`docker: open ${f}: no such file or directory`);
      for (const l of lines(txt)) { const t = l.trim(); if (!t || t.startsWith('#')) continue; const i = t.indexOf('='); if (i > 0) env[t.slice(0, i)] = t.slice(i + 1); }
    }
    for (const e of o.env || []) { const i = e.indexOf('='); if (i > 0) env[e.slice(0, i)] = e.slice(i + 1); else if (e) delete env[e]; }
    return env;
  }
  function parseMounts(sh, o) {
    const out = [];
    for (const v of o.volume || []) {
      const parts = String(v).split(':');
      if (parts.length === 1) { out.push({ type: 'volume', source: '', target: parts[0], ro: false }); continue; }
      const [src, dst, mode] = parts;
      if (!dst || !dst.startsWith('/')) fail(`docker: Error response from daemon: invalid volume specification: '${v}'.`);
      const bind = src.startsWith('/') || src.startsWith('.') || src.startsWith('~');
      out.push({ type: bind ? 'bind' : 'volume', source: bind ? sh.abs(src) : src, target: norm(dst), ro: /\bro\b/.test(mode || '') });
    }
    for (const m of o.mount || []) {
      const kv = {}; String(m).split(',').forEach((p) => { const i = p.indexOf('='); kv[i < 0 ? p : p.slice(0, i)] = i < 0 ? true : p.slice(i + 1); });
      const src = kv.source || kv.src || ''; const dst = kv.target || kv.destination || kv.dst;
      if (!dst) fail('invalid argument "' + m + '" for "--mount" flag: target is required');
      const type = kv.type || 'volume';
      if (type === 'bind' && !sh.node(src)) fail(`docker: Error response from daemon: invalid mount config for type "bind": bind source path does not exist: ${sh.abs(src)}`);
      out.push({ type: type === 'tmpfs' ? 'tmpfs' : type, source: type === 'bind' ? sh.abs(src) : src, target: norm(dst), ro: !!(kv.readonly || kv.ro) });
    }
    for (const t of o.tmpfs || []) out.push({ type: 'tmpfs', source: '', target: norm(String(t).split(':')[0]), ro: false });
    return out;
  }

  function createContainer(eng, sh, o, imageRef, cmdArgs, out, extra) {
    extra = extra || {};
    if (o.rm && o.restart && o.restart !== 'no') fail('docker: Conflicting options: --restart and --rm.');
    if (o.name !== undefined) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(o.name)) fail(`docker: Error response from daemon: Invalid container name (${o.name}), only [a-zA-Z0-9][a-zA-Z0-9_.-] are allowed.`);
      const clash = eng.findCtr(o.name);
      if (clash && clash.name === o.name) fail(`docker: Error response from daemon: Conflict. The container name "/${o.name}" is already in use by container "${clash.id}". You have to remove (or rename) that container to be able to reuse that name.`);
    }
    const netName = o.network || 'bridge';
    const net = eng.network(netName);
    if (!net) fail(`docker: Error response from daemon: network ${netName} not found.`);
    if (o.pull === 'always') { const p = pull(eng, imageRef, { implicit: true }); out.push(p.out); }
    const img = imageOrPull(eng, imageRef, out);
    const cfg = img.config;
    let entry = cfg.entrypoint.slice(); let cmd = cmdArgs && cmdArgs.length ? cmdArgs.slice() : cfg.cmd.slice();
    if (o.entrypoint !== undefined) { entry = o.entrypoint ? root.OpenVim.shellTokenize(o.entrypoint).map((t) => t.w) : []; if (!(cmdArgs && cmdArgs.length)) cmd = []; }
    let memory = 0; if (o.memory) { memory = parseMem(o.memory); if (memory < 6 * 1024 * 1024) fail('docker: Error response from daemon: Minimum memory limit allowed is 6MB.'); }
    let cpus = 0; if (o.cpus) { cpus = parseFloat(o.cpus); if (!(cpus > 0)) fail(`invalid argument "${o.cpus}" for "--cpus" flag`); if (cpus > 8) fail(`docker: Error response from daemon: range of CPUs is from 0.01 to 8.00, as there are only 8 CPUs available.`); }
    const ports = net.driver === 'host' ? [] : parsePorts(o.publish, img);
    if (o['publish-all']) for (const e of cfg.expose.concat(o.expose || [])) { const p = parseInt(e, 10); if (!ports.some((x) => x.ctr === p)) ports.push({ ip: '0.0.0.0', host: 0, ctr: p, proto: 'tcp', random: true }); }
    const id = eng.id('ctr');
    const ctr = {
      id, name: o.name || eng.freeName(), image: img.id, imageRef: String(imageRef), created: eng.tick, started: null, finished: null,
      state: 'created', exitCode: 0, entry, cmd, os: img.os,
      env: envList(sh, o, cfg.env), workdir: o.workdir ? norm(o.workdir) : cfg.workdir || '/', user: o.user || cfg.user || '',
      hostname: o.hostname || short(id), tty: !!o.tty, interactive: !!o.interactive,
      ports, mounts: parseMounts(sh, o), restart: o.restart || 'no', autoRemove: !!o.rm,
      memory, cpus, capAdd: (o['cap-add'] || []).map((c) => c.toUpperCase().replace(/^CAP_/, '')), capDrop: (o['cap-drop'] || []).map((c) => c.toUpperCase().replace(/^CAP_/, '')),
      readOnly: !!o['read-only'], privileged: !!o.privileged, labels: Object.assign({}, cfg.labels, labelsOf(o.label)), links: {},
      networks: {}, logs: [], expose: cfg.expose.concat((o.expose || []).map((e) => (String(e).includes('/') ? e : e + '/tcp'))), stopSignal: cfg.stop || 'SIGTERM', compose: extra.compose || null
    };
    for (const l of o.link || []) { const [target, alias] = String(l).split(':'); const t = eng.findCtr(target); if (!t) fail(`docker: Error response from daemon: could not get container for ${target}`); ctr.links[alias || t.name] = t.name; }
    if (net.driver !== 'host' && net.driver !== 'null') ctr.networks[net.name] = { ip: eng.ipFor(net), aliases: (o['network-alias'] || []).concat(extra.aliases || []) };
    else ctr.networks[net.name] = { ip: '', aliases: [] };
    if (net.driver === 'host' && (o.publish || []).length) out.push('WARNING: Published ports are discarded when using host network mode\n');
    // The container's own little Linux, from the image's files.
    const inner = new Shell({ extra: copy(img.fs), cwd: '/' });
    if (!img.fs.home) delete inner.root.children.home;
    inner.container = ctr; inner.engine = eng; inner.history = [];
    if (!inner.isDir(ctr.workdir)) mkdirp(inner.root, ctr.workdir);
    inner.cwd = ctr.workdir;
    if (inner.root.children.etc && inner.root.children.etc.type === 'dir') inner.root.children.etc.children.hostname = mkfile(ctr.hostname + '\n');
    ctr.sh = inner;
    for (const m of ctr.mounts) attachMount(eng, sh, ctr, m, img);
    eng.containers.push(ctr);
    return ctr;
  }
  function labelsOf(list) { const o = {}; for (const l of list || []) { const i = String(l).indexOf('='); if (i < 0) o[l] = ''; else o[l.slice(0, i)] = l.slice(i + 1); } return o; }
  function attachMount(eng, sh, ctr, m, img) {
    const inner = ctr.sh;
    if (m.type === 'bind') {
      let node = sh.node(m.source);
      if (!node) node = mkdirp(sh.root, m.source); // -v makes the folder on the host if it's missing
      setNode(inner.root, m.target, node);
    } else if (m.type === 'volume') {
      if (!m.source) m.source = hex64('anon:' + ctr.id + m.target);
      const v = eng.volume(m.source, m.labels);
      const there = getNode(inner.root, m.target);
      if (v.fresh && there && there.type === 'dir' && !Object.keys(v.node.children).length) v.node = fromObj(toObj(there)); // a new volume starts with the image's files
      v.fresh = false;
      setNode(inner.root, m.target, v.node);
    } else if (m.type === 'tmpfs') setNode(inner.root, m.target, mkdir());
    void img;
  }

  /* ---------- what runs inside ---------- */

  const SHELLS = ['sh', 'bash', 'ash', 'zsh'];
  const ENTRY_SCRIPTS = ['docker-entrypoint.sh', '/docker-entrypoint.sh', '/usr/local/bin/docker-entrypoint.sh', '/entrypoint.sh'];
  function argvOf(ctr) { return ctr.entry.concat(ctr.cmd); }
  /** Strip entrypoint wrapper scripts the way the official images do. */
  function program(ctr, argv) {
    let a = argv.slice();
    if (ENTRY_SCRIPTS.includes(a[0])) { a = a.slice(1); if (ctr.image && /node/.test(ctr.imageRef) && (!a.length || a[0].startsWith('-'))) a.unshift('node'); }
    if (a[0] === '/entrypoint.sh' || (a[0] && a[0].endsWith('config.yml'))) a = ['registry', 'serve'].concat(a);
    return a;
  }
  const base = (p) => String(p).split('/').pop();

  function findScript(ctr, file) { const p = join(ctr.sh.cwd, file); return { path: p, text: ctr.sh.read(p) }; }
  function literals(src, re) { const out = []; let m; const r = new RegExp(re.source, 'g'); while ((m = r.exec(src))) out.push(m[2]); return out; }
  /** What a little Node or Python program does: print lines, maybe serve HTTP. */
  function analyse(ctr, lang, file, text, env) {
    const missing = [];
    if (lang === 'node') {
      for (const m of literals(text, /require\((['"])([^'"]+)\1\)/)) {
        if (m.startsWith('.') || m.startsWith('node:') || ['http', 'https', 'fs', 'path', 'os', 'url', 'util', 'events', 'crypto', 'child_process', 'process'].includes(m)) continue;
        const dir = dirname(file);
        if (!ctr.sh.isDir(join(dir, 'node_modules/' + m)) && !ctr.sh.isDir('/node_modules/' + m)) missing.push(m);
      }
    } else {
      const re = /^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm; let m;
      const std = ['os', 'sys', 'http', 'json', 'time', 'socketserver', 'random', 're', 'math', 'datetime', 'pathlib', 'logging'];
      while ((m = re.exec(text))) { const mod = (m[1] || m[2]).split('.')[0]; if (!std.includes(mod) && !ctr.sh.isDir('/usr/local/lib/python3.12/site-packages/' + mod)) missing.push(mod); }
    }
    const long = /\.listen\(|createServer|app\.run\(|serve_forever|HTTPServer|uvicorn\.run|setInterval\(/.test(text);
    let port = 0;
    const pm = /(?:PORT\s*(?:\|\||or|\?\?)\s*|port\s*=\s*|\.listen\(\s*|HTTPServer\(\(['"][^'"]*['"],\s*)(\d{2,5})/.exec(text);
    if (long && /listen|serve|run\(|HTTPServer/.test(text)) port = pm ? parseInt(pm[1], 10) : lang === 'node' ? 3000 : 8000;
    if (env.PORT && /PORT/.test(text)) port = parseInt(env.PORT, 10) || port;
    const sub = (s) => s.replace(/\$\{\s*(?:port|PORT)\s*\}|\{\s*port\s*\}/g, String(port)).replace(/\$\{process\.env\.(\w+)\}|\{os\.environ(?:\.get)?\[?\(?['"](\w+)['"]\]?\)?\}/g, (x, a, b) => env[a || b] || '');
    const printRe = lang === 'node' ? /console\.(?:log|info)\((['"`])((?:(?!\1).)*)\1/ : /print\(f?(['"])((?:(?!\1).)*)\1/;
    const logs = literals(text, printRe).map(sub);
    const bodyRe = lang === 'node' ? /res\.(?:end|send)\((['"`])((?:(?!\1).)*)\1/ : /(?:return|wfile\.write\(b?|write\(b)\s*f?(['"])((?:(?!\1).)*)\1/;
    const body = (literals(text, bodyRe)[0] || 'OK').replace(/\\n/g, '\n');
    return { missing, long, port, logs, body: sub(body) };
  }

  const LOG_TS = (eng) => `2026-12-10 09:${String(Math.floor(eng.tick / 60) % 60).padStart(2, '0')}:${String(eng.tick % 60).padStart(2, '0')}`;
  /**
   * Start what the container runs. Returns { out, err, inside } where out is
   * what an attached terminal shows. mode: { attached, interactive }.
   */
  function start(eng, ctr, mode) {
    if (ctr.state === 'running' || ctr.state === 'paused') return { out: '' };
    for (const p of ctr.ports) {
      if (!p.host) { p.host = 32768 + ((eng.n * 37 + ctr.ports.indexOf(p)) % 20000); p.random = true; }
      const clash = eng.containers.find((c) => c !== ctr && c.state === 'running' && c.ports.some((q) => q.host === p.host));
      if (clash) {
        ctr.state = 'created';
        fail(`Error response from daemon: driver failed programming external connectivity on endpoint ${ctr.name} (${h8(ctr.id)}${h8(ctr.name)}): Bind for 0.0.0.0:${p.host} failed: port is already allocated`);
      }
    }
    const argv = program(ctr, argvOf(ctr));
    if (!argv.length) fail('Error response from daemon: no command specified');
    const prog = base(argv[0]);
    const notFound = () => {
      ctr.state = 'created'; ctr.exitCode = 127;
      fail(`Error response from daemon: failed to create task for container: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: exec: "${argv[0]}": executable file not found in $PATH: unknown`);
    };
    ctr.started = eng.tick; ctr.state = 'running'; ctr.exitCode = 0; ctr.proc = null;
    ctr.sh.cwd = ctr.sh.isDir(ctr.workdir) ? ctr.workdir : '/';
    const log = (s) => { for (const l of lines(s)) ctr.logs.push(l); };
    const finish = (code) => { ctr.state = 'exited'; ctr.exitCode = code; ctr.finished = eng.tick; ctr.proc = null; };
    const env = ctr.env;
    const has = (p) => ctr.sh.isFile(p);
    let shown = '';
    const longRun = (proc, startup) => {
      ctr.proc = proc; log(startup || '');
      if (mode.attached) {
        shown = (startup || '') + '^C\n';
        stopCtr(eng, ctr, 'SIGINT');
        shown += `(This pretend terminal can't leave a program running in the foreground, so it pressed Ctrl+C and the container stopped. Add -d to run it in the background.)\n`;
      }
    };

    if (prog === 'hello' && has('/hello')) { log(HELLO); finish(0); return { out: mode.attached ? HELLO : '' }; }
    if (prog === 'nginx' && has('/usr/sbin/nginx') && !argv.includes('-v') && !argv.includes('-t')) {
      const conf = ctr.sh.read('/etc/nginx/conf.d/default.conf') || '';
      const port = parseInt((/listen\s+(\d+)/.exec(conf) || [0, 80])[1], 10);
      const ts = LOG_TS(eng).replace(/-/g, '/');
      const startup = `/docker-entrypoint.sh: /docker-entrypoint.d/ is not empty, will attempt to perform configuration\n/docker-entrypoint.sh: Configuration complete; ready for start up\n${ts} [notice] 1#1: nginx/1.27.3\n${ts} [notice] 1#1: start worker processes\n`;
      longRun({ kind: 'web', server: 'nginx', ports: [port], docroot: '/usr/share/nginx/html', mem: 7.4e6, intCode: 0, termCode: 0 }, startup);
      return { out: shown };
    }
    if (prog === 'httpd-foreground') {
      const startup = `AH00558: httpd: Could not reliably determine the server's fully qualified domain name, using ${ctr.networks[Object.keys(ctr.networks)[0]].ip || '127.0.0.1'}. Set the 'ServerName' directive globally to suppress this message\n[Thu Dec 10 09:00:00 2026] [mpm_event:notice] [pid 1:tid 1] AH00489: Apache/2.4.62 (Unix) configured -- resuming normal operations\n`;
      longRun({ kind: 'web', server: 'httpd', ports: [80], docroot: '/usr/local/apache2/htdocs', mem: 10.2e6, intCode: 0, termCode: 0 }, startup);
      return { out: shown };
    }
    if (prog === 'redis-server' && has('/usr/local/bin/redis-server')) {
      longRun({ kind: 'redis', ports: [6379], mem: 4.1e6, intCode: 0, termCode: 0, data: ctr.redis || (ctr.redis = {}) }, `1:C 10 Dec 2026 09:00:00.000 * oO0OoO0OoO0Oo Redis is starting oO0OoO0OoO0Oo\n1:M 10 Dec 2026 09:00:00.001 * Running mode=standalone, port=6379.\n1:M 10 Dec 2026 09:00:00.002 * Server initialized\n1:M 10 Dec 2026 09:00:00.002 * Ready to accept connections tcp\n`);
      return { out: shown };
    }
    if (prog === 'postgres' && has('/usr/lib/postgresql/17/bin/postgres')) {
      if (!env.POSTGRES_PASSWORD && env.POSTGRES_HOST_AUTH_METHOD !== 'trust') {
        const msg = 'Error: Database is uninitialized and superuser password is not specified.\n       You must specify POSTGRES_PASSWORD to a non-empty value for the\n       superuser. For example, "-e POSTGRES_PASSWORD=password" on "docker run".\n\n       You may also use "POSTGRES_HOST_AUTH_METHOD=trust" to allow all\n       connections without a password. This is *not* recommended.\n';
        log(msg); finish(1); return { out: mode.attached ? msg : '' };
      }
      const data = env.PGDATA || '/var/lib/postgresql/data';
      const fresh = !ctr.sh.isFile(data + '/PG_VERSION');
      if (fresh) { mkdirp(ctr.sh.root, data); setNode(ctr.sh.root, data + '/PG_VERSION', mkfile('17\n')); }
      longRun({ kind: 'postgres', ports: [5432], mem: 38.5e6, intCode: 0, termCode: 0 }, (fresh ? 'The files belonging to this database system will be owned by user "postgres".\n...\nPostgreSQL init process complete; ready for start up.\n\n' : 'PostgreSQL Database directory appears to contain a database; Skipping initialization\n\n') + `${LOG_TS(eng)}.000 UTC [1] LOG:  starting PostgreSQL 17.2 (Debian 17.2-1.pgdg120+1) on aarch64-unknown-linux-gnu\n${LOG_TS(eng)}.010 UTC [1] LOG:  listening on IPv4 address "0.0.0.0", port 5432\n${LOG_TS(eng)}.050 UTC [1] LOG:  database system is ready to accept connections\n`);
      return { out: shown };
    }
    if (prog === 'registry') {
      longRun({ kind: 'registry', ports: [5000], mem: 9.8e6, intCode: 0, termCode: 0 }, `time="2026-12-10T09:00:00Z" level=info msg="listening on [::]:5000" go.version=go1.20.8 instance.id=${h8(ctr.id)}\n`);
      return { out: shown };
    }
    if ((prog === 'node' || prog === 'python' || prog === 'python3' || prog === 'npm') && argv.length === 1 || (prog === 'npm' && argv[1] === 'start')) {
      if (prog === 'npm') {
        const pkg = ctr.sh.read(join(ctr.sh.cwd, 'package.json'));
        let script = null; try { script = pkg && JSON.parse(pkg).scripts && JSON.parse(pkg).scripts.start; } catch (e) { script = null; }
        if (!script) { const msg = `npm error Missing script: "start"\nnpm error\nnpm error To see a list of scripts, run:\nnpm error   npm run\n`; log(msg); finish(1); return { out: mode.attached ? msg : '' }; }
        const pre = `\n> start\n> ${script}\n\n`;
        ctr.cmdOverride = root.OpenVim.shellTokenize(script).map((t) => t.w);
        const r = startScript(eng, ctr, ctr.cmdOverride, mode, log, finish, longRun, pre);
        return r;
      }
      // A REPL with no program file.
      if (mode.interactive && ctr.tty) { const msg = prog === 'node' ? 'Welcome to Node.js v22.12.0.\nType ".help" for more information.\n> ' : 'Python 3.12.8 (main, Dec  4 2026, 08:00:00) [GCC 12.2.0] on linux\nType "help", "copyright", "credits" or "license" for more information.\n>>> '; finish(0); return { out: msg + '\n(The pretend terminal has no REPL, so it closed. Try running a file instead, like: node server.js)\n' }; }
      finish(0); return { out: '' };
    }
    if (prog === 'node' || prog === 'python' || prog === 'python3') return startScript(eng, ctr, argv, mode, log, finish, longRun, '');
    if (SHELLS.includes(prog) && (has('/bin/' + prog) || has('/usr/bin/' + prog))) {
      const ci = argv.indexOf('-c');
      if (ci > 0) { const r = runIn(ctr, argv[ci + 1] || ''); log(r.out + (r.err || '')); finish(r.code); return { out: mode.attached ? r.out : '', err: mode.attached ? r.err : '' }; }
      if (argv[1] && ctr.sh.isFile(join(ctr.sh.cwd, argv[1]))) { const r = runIn(ctr, ctr.sh.read(join(ctr.sh.cwd, argv[1])).split('\n').filter((l) => l.trim() && !l.startsWith('#')).join('; ')); log(r.out + (r.err || '')); finish(r.code); return { out: mode.attached ? r.out : '', err: mode.attached ? r.err : '' }; }
      if (ctr.interactive && ctr.tty) {
        ctr.proc = { kind: 'shell', ports: [], mem: 0.9e6, intCode: 130, termCode: 137 };
        if (mode.attached) return { out: '', inside: { ctr, how: 'run' } };
        return { out: '' };
      }
      finish(0); return { out: '' };
    }
    if ((prog === 'sleep' && argv[1]) || (prog === 'tail' && argv.includes('-f'))) { ctr.proc = { kind: 'idle', ports: [], mem: 0.4e6, intCode: 130, termCode: 137 }; if (mode.attached) { shown = '^C\n'; stopCtr(eng, ctr, 'SIGINT'); shown += '(The pretend terminal pressed Ctrl+C for you. Add -d to keep it running in the background.)\n'; } return { out: shown }; }
    // Anything else: run it once in the container and stop.
    if (!runnable(ctr, argv[0])) notFound();
    const r = runIn(ctr, argv.map(quoteArg).join(' '));
    log(r.out + (r.err || ''));
    finish(r.code);
    return { out: mode.attached ? r.out : '', err: mode.attached ? r.err : '' };
  }
  function startScript(eng, ctr, argv, mode, log, finish, longRun, pre) {
    const prog = base(argv[0]); const lang = prog === 'node' ? 'node' : 'python';
    const fileArg = argv.slice(1).find((a) => !a.startsWith('-'));
    if (argv.includes('-v') || argv.includes('--version') || argv.includes('-V')) { const v = lang === 'node' ? 'v22.12.0\n' : 'Python 3.12.8\n'; log(v); finish(0); return { out: mode.attached ? v : '' }; }
    if (argv.includes('-e') || argv.includes('-c')) { const i = Math.max(argv.indexOf('-e'), argv.indexOf('-c')); const code = argv[i + 1] || ''; const a = analyse(ctr, lang, '/x', code, ctr.env); const o = a.logs.map((l) => l + '\n').join(''); log(o); finish(0); return { out: mode.attached ? o : '' }; }
    if (!runnable(ctr, argv[0])) { ctr.state = 'created'; ctr.exitCode = 127; fail(`Error response from daemon: failed to create task for container: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: exec: "${argv[0]}": executable file not found in $PATH: unknown`); }
    const { path, text } = findScript(ctr, fileArg || '');
    if (text == null) {
      const msg = lang === 'node' ? `node:internal/modules/cjs/loader:1228\n  throw err;\n  ^\n\nError: Cannot find module '${path}'\n    at Module._resolveFilename (node:internal/modules/cjs/loader:1225:15)\n    at node:internal/main/run_main_module:28:49 {\n  code: 'MODULE_NOT_FOUND',\n  requireStack: []\n}\n\nNode.js v22.12.0\n` : `${prog}: can't open file '${path}': [Errno 2] No such file or directory\n`;
      log(pre + msg); finish(lang === 'node' ? 1 : 2); return { out: mode.attached ? pre : '', err: mode.attached ? msg : '' };
    }
    const a = analyse(ctr, lang, path, text, ctr.env);
    if (a.missing.length) {
      const m = a.missing[0];
      const msg = lang === 'node' ? `node:internal/modules/cjs/loader:1228\n  throw err;\n  ^\n\nError: Cannot find module '${m}'\nRequire stack:\n- ${path}\n    at Module._resolveFilename (node:internal/modules/cjs/loader:1225:15) {\n  code: 'MODULE_NOT_FOUND'\n}\n\nNode.js v22.12.0\n` : `Traceback (most recent call last):\n  File "${path}", line 1, in <module>\nModuleNotFoundError: No module named '${m}'\n`;
      log(pre + msg); finish(1); return { out: mode.attached ? pre : '', err: mode.attached ? msg : '' };
    }
    const printed = pre + a.logs.map((l) => l + '\n').join('');
    if (a.long) {
      let shown = '';
      longRun({ kind: 'app', lang, ports: a.port ? [a.port] : [], body: a.body, mem: lang === 'node' ? 42.3e6 : 24.6e6, intCode: 130, termCode: 137 }, printed);
      if (mode.attached) shown = printed + '^C\n(This pretend terminal can\'t leave a program running in the foreground, so it pressed Ctrl+C and the container stopped. Add -d to run it in the background.)\n';
      return { out: shown };
    }
    log(printed); finish(0); return { out: mode.attached ? printed : '' };
  }

  function stopCtr(eng, ctr, sig) {
    if (ctr.state !== 'running' && ctr.state !== 'paused') return false;
    const p = ctr.proc || {};
    ctr.state = 'exited'; ctr.finished = eng.tick;
    ctr.exitCode = sig === 'SIGKILL' ? 137 : sig === 'SIGINT' ? (p.intCode != null ? p.intCode : 130) : (p.termCode != null ? p.termCode : 0);
    if (p.kind === 'web' && p.server === 'nginx' && sig !== 'SIGKILL') ctr.logs.push(`${LOG_TS(eng).replace(/-/g, '/')} [notice] 1#1: signal ${sig === 'SIGINT' ? '2 (SIGINT)' : '3 (SIGQUIT)'} received, shutting down`);
    if (p.kind === 'redis' && sig !== 'SIGKILL') ctr.logs.push('1:M 10 Dec 2026 09:10:00.000 # User requested shutdown...', '1:M 10 Dec 2026 09:10:00.001 # Redis is now ready to exit, bye bye...');
    if (p.kind === 'postgres' && sig !== 'SIGKILL') ctr.logs.push(`${LOG_TS(eng)}.000 UTC [1] LOG:  database system is shut down`);
    ctr.proc = null;
    if (eng.host.inside && eng.host.inside.ctr === ctr) eng.host.inside = null;
    return true;
  }
  function removeCtr(eng, ctr, withVolumes) {
    eng.containers = eng.containers.filter((c) => c !== ctr);
    if (withVolumes) for (const m of ctr.mounts) if (m.type === 'volume' && /^[0-9a-f]{64}$/.test(m.source)) delete eng.volumes[m.source];
    if (eng.host.inside && eng.host.inside.ctr === ctr) eng.host.inside = null;
  }
  function afterExit(eng, ctr) { if (ctr.autoRemove && ctr.state === 'exited') removeCtr(eng, ctr, true); }

  /* ---------- commands inside a container ---------- */

  function runnable(ctr, cmd) {
    if (!cmd) return false;
    const sh = ctr.sh;
    if (cmd.includes('/')) return sh.isFile(join(sh.cwd, cmd));
    const dirs = (ctr.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin').split(':');
    if (dirs.some((d) => sh.isFile(d + '/' + cmd))) return true;
    if (ctr.os === 'scratch') return false;
    return ['echo', 'cd', 'pwd', 'exit', 'export', 'true', 'false', 'test', 'printf', 'touch', 'head', 'wc', 'sort', 'uniq', 'find', 'tree', 'rmdir', 'help', 'date', 'history'].includes(cmd);
  }
  /** Run one line in the container's shell, with read-only and exit codes handled. */
  function runIn(ctr, line, opts) {
    const sh = ctr.sh; const eng = sh.engine;
    opts = opts || {};
    const savedEnv = sh.execEnv; const savedUser = sh.execUser; const savedCwd = sh.cwd;
    if (opts.env) sh.execEnv = opts.env;
    if (opts.user) sh.execUser = opts.user;
    if (opts.cwd) { if (!sh.isDir(opts.cwd)) mkdirp(sh.root, opts.cwd); sh.cwd = opts.cwd; }
    const snap = ctr.readOnly ? fsSnapshot(ctr) : null;
    const r = sh.run(line);
    let err = r.err || '';
    if (snap && fsSnapshot(ctr) !== snap) {
      restoreFs(ctr, snap);
      err += `${ctr.os === 'alpine' || ctr.os === 'busybox' ? 'sh' : 'bash'}: can't write: Read-only file system\n`;
    }
    if (opts.env) sh.execEnv = savedEnv;
    if (opts.user) sh.execUser = savedUser;
    if (opts.restoreCwd) sh.cwd = savedCwd;
    void eng;
    const code = sh.exitCode != null ? sh.exitCode : err ? (/not found/.test(err) ? 127 : 1) : 0;
    sh.exitCode = null;
    return { out: r.out || '', err, code };
  }
  function fsSnapshot(ctr) {
    const skip = new Set(ctr.mounts.map((m) => m.target).concat(['/tmp', '/proc', '/dev']));
    const walk = (n, p) => { if (skip.has(p)) return null; if (n.type === 'file') return n.content; const o = {}; for (const k of Object.keys(n.children).sort()) { const v = walk(n.children[k], (p === '/' ? '' : p) + '/' + k); if (v !== null) o[k] = v; } return o; };
    return JSON.stringify(walk(ctr.sh.root, '/'));
  }
  function restoreFs(ctr, snap) {
    const keep = ctr.mounts.map((m) => [m.target, getNode(ctr.sh.root, m.target)]).concat(['/tmp', '/proc', '/dev'].map((p) => [p, getNode(ctr.sh.root, p)]));
    ctr.sh.root = fromObj(JSON.parse(snap));
    for (const [p, n] of keep) if (n) setNode(ctr.sh.root, p, n);
  }

  /** DNS on Docker networks: names work on user-defined networks, not the default bridge. */
  function resolve(eng, from, host) {
    if (host === 'localhost' || host === '127.0.0.1') return from ? { ctr: from, ip: '127.0.0.1' } : null;
    const ipHit = (ip) => eng.containers.find((c) => c.state === 'running' && Object.values(c.networks).some((n) => n.ip === ip));
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      const c = ipHit(host); if (!c) return { ip: host, unreachable: true };
      if (from && !Object.keys(from.networks).some((n) => c.networks[n] && c.networks[n].ip === host)) return { ip: host, unreachable: true };
      return { ctr: c, ip: host };
    }
    if (!from) return null;
    if (from.links[host]) { const t = eng.findCtr(from.links[host]); if (t && t.state === 'running') return { ctr: t, ip: t.networks.bridge ? t.networks.bridge.ip : Object.values(t.networks)[0].ip }; }
    for (const [nn, info] of Object.entries(from.networks)) {
      if (nn === 'bridge' || !info.ip) continue;
      const t = eng.containers.find((c) => c.state === 'running' && c.networks[nn] && (c.name === host || c.networks[nn].aliases.includes(host) || c.id.startsWith(host) || c.hostname === host));
      if (t) return { ctr: t, ip: t.networks[nn].ip };
    }
    if (host === from.hostname || host === from.name) return { ctr: from, ip: Object.values(from.networks)[0].ip };
    return null;
  }

  function http(eng, target, port, path, fromIp) {
    const p = target.proc;
    if (!p || target.state !== 'running' || !p.ports.includes(port)) return null;
    const logLine = (status, size) => target.logs.push(`${fromIp} - - [10/Dec/2026:09:${String(eng.tick % 60).padStart(2, '0')}:00 +0000] "GET ${path} HTTP/1.1" ${status} ${size} "-" "curl/8.11.0" "-"`);
    if (p.kind === 'web') {
      let file = norm(p.docroot + '/' + decodeURIComponent(path.split('?')[0]));
      if (target.sh.isDir(file)) file = join(file, 'index.html');
      const body = target.sh.read(file);
      if (body == null) {
        const nf = p.server === 'nginx' ? '<html>\r\n<head><title>404 Not Found</title></head>\r\n<body>\r\n<center><h1>404 Not Found</h1></center>\r\n<hr><center>nginx/1.27.3</center>\r\n</body>\r\n</html>\r\n' : '<!DOCTYPE HTML PUBLIC "-//IETF//DTD HTML 2.0//EN">\n<html><head>\n<title>404 Not Found</title>\n</head><body>\n<h1>Not Found</h1>\n<p>The requested URL was not found on this server.</p>\n</body></html>\n';
        logLine(404, nf.length); return { status: 404, body: nf, server: p.server === 'nginx' ? 'nginx/1.27.3' : 'Apache/2.4.62 (Unix)' };
      }
      logLine(200, body.length); return { status: 200, body, server: p.server === 'nginx' ? 'nginx/1.27.3' : 'Apache/2.4.62 (Unix)', type: /\.css$/.test(file) ? 'text/css' : /\.json$/.test(file) ? 'application/json' : 'text/html' };
    }
    if (p.kind === 'app') { target.logs.push(...[]); return { status: 200, body: p.body.endsWith('\n') ? p.body : p.body, server: null }; }
    if (p.kind === 'registry') {
      const reg = eng.registries['local:' + target.id] || {};
      if (path.startsWith('/v2/_catalog')) return { status: 200, body: JSON.stringify({ repositories: [...new Set(Object.keys(reg).map((k) => k.replace(/:[^:]*$/, '').replace(/^[^/]+\//, '')))].sort() }) + '\n' };
      return { status: 200, body: '{}' };
    }
    if (p.kind === 'redis') return { error: 'curl: (1) Received HTTP/0.9 when not allowed' };
    return { error: 'curl: (52) Empty reply from server' };
  }

  function curl(sh, args) {
    const eng = sh.engine || engine(sh);
    const from = sh.container || null;
    const { f, rest } = Shell.flags(args, 'oXHd');
    const url = rest[0];
    if (!url) return { err: 'curl: try \'curl --help\' for more information\n' };
    const m = /^(?:(https?):\/\/)?([^/:]+)(?::(\d+))?(\/.*)?$/.exec(url);
    if (!m) return { err: `curl: (3) URL rejected: Malformed input to a URL function\n` };
    const host = m[2]; const port = m[3] ? parseInt(m[3], 10) : m[1] === 'https' ? 443 : 80; const path = m[4] || '/';
    let target = null; let tport = port; let fromIp = '172.17.0.1';
    if (!from) {
      if (host !== 'localhost' && host !== '127.0.0.1' && host !== '0.0.0.0') {
        if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return { err: `curl: (28) Failed to connect to ${host} port ${port} after 75000 ms: Couldn't connect to server\n(On a Mac or Windows, containers' own IP addresses can't be reached from your computer. Publish a port with -p and use localhost.)\n` };
        return { err: `curl: (6) Could not resolve host: ${host}\n` };
      }
      for (const c of eng.containers) {
        if (c.state !== 'running') continue;
        const pb = c.ports.find((p) => p.host === port);
        if (pb) { target = c; tport = pb.ctr; break; }
        if (c.networks.host) { target = c; tport = port; break; }
      }
    } else {
      const r = resolve(eng, from, host);
      if (!r) return { err: `curl: (6) Could not resolve host: ${host}\n` };
      if (r.unreachable) return { err: `curl: (28) Failed to connect to ${host} port ${port} after 75000 ms: Couldn't connect to server\n` };
      target = r.ctr; fromIp = Object.values(from.networks)[0].ip || '127.0.0.1';
    }
    const res = target && http(eng, target, tport, path, fromIp);
    if (!res) return { err: `curl: (7) Failed to connect to ${host} port ${port} after 0 ms: Couldn't connect to server\n` };
    if (res.error) return { err: res.error + '\n' };
    const head = `HTTP/1.1 ${res.status} ${res.status === 200 ? 'OK' : 'Not Found'}\n${res.server ? 'Server: ' + res.server + '\n' : ''}Content-Type: ${res.type || 'text/html'}\nContent-Length: ${res.body.length}\n\n`;
    const outText = f.I ? head : (f.i ? head : '') + res.body;
    if (f.o) { sh.run(': > ' + quoteArg(f.o)); const n = sh.node(f.o); if (n) n.content = res.body; return { out: '' }; }
    return { out: outText };
  }

  const INNER = {
    env() { const c = this.container; const env = Object.assign({ HOSTNAME: c.hostname, HOME: (this.execUser || c.user) ? '/home/' + (this.execUser || c.user) : '/root' }, c.env, this.execEnv || {}); return { out: Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n' }; },
    which(args) { const c = this.container; const dirs = (c.env.PATH || '').split(':'); let out = ''; let miss = false; for (const a of args) { const d = dirs.find((x) => this.isFile(x + '/' + a)); if (d) out += d + '/' + a + '\n'; else miss = true; } if (miss) this.exitCode = 1; return { out }; },
    hostname() { return { out: this.container.hostname + '\n' }; },
    whoami() { return { out: (this.execUser || this.container.user || 'root').split(':')[0] + '\n' }; },
    uname(args) { return { out: args.includes('-a') ? `Linux ${this.container.hostname} 6.10.14-linuxkit #1 SMP Wed Nov 27 09:00:00 UTC 2026 aarch64 GNU/Linux\n` : args.includes('-r') ? '6.10.14-linuxkit\n' : 'Linux\n' }; },
    ps() {
      const c = this.container; const argv = program(c, argvOf(c));
      return { out: c.os === 'alpine' || c.os === 'busybox' ? `PID   USER     TIME  COMMAND\n    1 root      0:00 ${argv.join(' ')}\n   ${7 + c.logs.length % 9} root      0:00 ps\n` : `    PID TTY          TIME CMD\n      1 ${c.tty ? 'pts/0' : '?    '}    00:00:00 ${base(argv[0])}\n     ${7 + c.logs.length % 9} ${c.tty ? 'pts/1' : '?    '}    00:00:00 ps\n` };
    },
    exit(args) { this.exitCode = parseInt(args[0] || '0', 10) || 0; return { out: '' }; },
    true() { return { out: '' }; },
    false() { this.exitCode = 1; return { out: '' }; },
    export(args) { const c = this.container; for (const a of args) { const i = a.indexOf('='); if (i > 0) { this.execEnv = Object.assign({}, this.execEnv || {}, { [a.slice(0, i)]: a.slice(i + 1) }); } } void c; return { out: '' }; },
    printf(args) { return { out: (args[0] || '').replace(/\\n/g, '\n').replace(/%s/g, () => args.splice(1, 1)[0] || '') }; },
    ping(args) {
      const c = this.container; const eng = this.engine;
      const { f, rest } = Shell.flags(args, 'cWw');
      const host = rest[0]; const n = Math.max(1, Math.min(parseInt(f.c || '3', 10) || 3, 5));
      if (!host) return { err: 'BusyBox v1.37.0 multi-call binary.\n\nUsage: ping [OPTIONS] HOST\n' };
      if (c.capDrop.includes('NET_RAW') || (c.capDrop.includes('ALL') && !c.capAdd.includes('NET_RAW'))) return { err: 'ping: permission denied (are you root?)\n' };
      const r = resolve(eng, c, host);
      if (!r) return { err: `ping: bad address '${host}'\n` };
      if (r.unreachable) return { out: `PING ${host} (${host}): 56 data bytes\n\n--- ${host} ping statistics ---\n${n} packets transmitted, 0 packets received, 100% packet loss\n`, err: ' ' };
      let out = `PING ${host} (${r.ip}): 56 data bytes\n`;
      for (let i = 0; i < n; i++) out += `64 bytes from ${r.ip}: seq=${i} ttl=64 time=0.${80 + ((i * 37) % 19)} ms\n`;
      out += `\n--- ${host} ping statistics ---\n${n} packets transmitted, ${n} packets received, 0% packet loss\nround-trip min/avg/max = 0.080/0.089/0.098 ms\n`;
      return { out };
    },
    curl(args) { return curl(this, args); },
    wget(args) {
      const { f, rest } = Shell.flags(args, 'O');
      const r = curl(this, [rest[0] || '']);
      if (r.err) return { err: r.err.replace(/^curl: \(\d+\) /, 'wget: ') };
      if (f.O === '-' || f.q) return { out: f.O === '-' ? r.out : '' };
      const name = f.O || 'index.html'; this.run(': > ' + quoteArg(name)); const n = this.node(name); if (n) n.content = r.out;
      return { err: f.q ? '' : `Connecting to ${rest[0]}\nsaving to '${name}'\n'${name}' saved\n`, ok: true };
    },
    apk(args) {
      const sub = args[0]; const pk = args.slice(1).filter((a) => !a.startsWith('-'));
      if (sub === 'update') return { out: 'fetch https://dl-cdn.alpinelinux.org/alpine/v3.21/main/aarch64/APKINDEX.tar.gz\nOK: 24165 distinct packages available\n' };
      if (sub === 'add') {
        if (!pk.length) return { err: 'ERROR: missing package name\n' };
        let out = 'fetch https://dl-cdn.alpinelinux.org/alpine/v3.21/main/aarch64/APKINDEX.tar.gz\n';
        pk.forEach((p, i) => { out += `(${i + 1}/${pk.length}) Installing ${p} (pretend)\n`; installBin(this, p); });
        return { out: out + `OK: ${(9 + pk.length * 2.4).toFixed(0)} MiB in ${20 + pk.length} packages\n` };
      }
      return { out: 'apk-tools 2.14.6, compiled for aarch64.\nusage: apk [<OPTIONS>...] COMMAND [<ARGUMENTS>...]\n' };
    },
    'apt-get'(args) {
      const sub = args.find((a) => !a.startsWith('-')); const pk = args.filter((a) => !a.startsWith('-')).slice(1);
      if (sub === 'update') { setNode(this.root, '/var/lib/apt/lists/lists.txt', mkfile('(package lists)\n')); return { out: (this.container.os === 'ubuntu' ? 'Get:1 http://ports.ubuntu.com/ubuntu-ports noble InRelease [256 kB]\n' : 'Get:1 http://deb.debian.org/debian bookworm InRelease [151 kB]\n') + 'Fetched 9071 kB in 1s (8,402 kB/s)\nReading package lists... Done\n' }; }
      if (sub === 'install') {
        if (!this.isDir('/var/lib/apt/lists') || !this.list('/var/lib/apt/lists').length) return { err: `Reading package lists... Done\nE: Unable to locate package ${pk[0] || ''}\n(Run apt-get update first: Docker images ship without the package lists.)\n` };
        if (!args.includes('-y') && !args.includes('--yes')) return { out: 'Do you want to continue? [Y/n] Abort.\n', err: ' ' };
        pk.forEach((p) => installBin(this, p));
        return { out: `Reading package lists... Done\nThe following NEW packages will be installed:\n  ${pk.join(' ')}\n${pk.length} newly installed, 0 to remove.\n` + pk.map((p) => `Setting up ${p} ...\n`).join('') };
      }
      if (sub === 'clean' || sub === 'autoremove') return { out: '' };
      return { out: 'apt 2.6.1 (arm64)\nUsage: apt-get [options] command\n' };
    },
    npm(args) {
      const sub = args[0];
      if (sub === '-v' || sub === '--version') return { out: '10.9.0\n' };
      if (sub === 'install' || sub === 'i' || sub === 'ci') {
        const pkgPath = join(this.cwd, 'package.json'); const txt = this.read(pkgPath);
        const extra = args.slice(1).filter((a) => !a.startsWith('-'));
        if (txt == null && !extra.length) return { err: `npm error code ENOENT\nnpm error syscall open\nnpm error path ${pkgPath}\nnpm error errno -2\nnpm error enoent Could not read package.json: Error: ENOENT: no such file or directory, open '${pkgPath}'\n` };
        let deps = []; try { const j = txt ? JSON.parse(txt) : {}; deps = Object.keys(Object.assign({}, j.dependencies, args.includes('--omit=dev') || args.includes('--production') ? {} : j.devDependencies)); } catch (e) { return { err: `npm error code EJSONPARSE\nnpm error JSON.parse Invalid package.json: ${e.message}\n` }; }
        deps = deps.concat(extra);
        mkdirp(this.root, join(this.cwd, 'node_modules'));
        for (const d of deps) setNode(this.root, join(this.cwd, `node_modules/${d}/package.json`), mkfile(JSON.stringify({ name: d, version: '1.0.0' }) + '\n'));
        const n = deps.length ? deps.length * 23 + 5 : 0;
        return { out: n ? `\nadded ${n} packages, and audited ${n + 1} packages in 2s\n\nfound 0 vulnerabilities\n` : '\nup to date, audited 1 package in 300ms\n\nfound 0 vulnerabilities\n' };
      }
      if (sub === 'start' || sub === 'run') return { out: '(Pretend: npm start keeps a server running in the foreground. Use it as the CMD in a Dockerfile instead.)\n' };
      return { out: 'npm <command>\n\nUsage:\n\nnpm install        install all the dependencies in your project\nnpm start          run the "start" script\n' };
    },
    node(args) { return oneShotScript(this, 'node', args); },
    python(args) { return oneShotScript(this, 'python', args); },
    python3(args) { return oneShotScript(this, 'python3', args); },
    pip(args) { return pipCmd(this, args); },
    pip3(args) { return pipCmd(this, args); },
    'redis-cli'(args) {
      const eng = this.engine; const { f, rest } = Shell.flags(args, 'hp');
      let target = this.container;
      if (f.h) { const r = resolve(eng, this.container, f.h); if (!r || !r.ctr) return { err: `Could not connect to Redis at ${f.h}:6379: Name or service not known\n` }; target = r.ctr; }
      if (!target.proc || target.proc.kind !== 'redis') return { err: 'Could not connect to Redis at 127.0.0.1:6379: Connection refused\n' };
      const data = target.proc.data; const [cmd, ...a] = rest; const c = (cmd || '').toUpperCase();
      if (!cmd) return { out: '(Pretend: no interactive redis-cli here. Give it a command, like: redis-cli ping)\n' };
      if (c === 'PING') return { out: 'PONG\n' };
      if (c === 'SET') { data[a[0]] = a.slice(1).join(' '); return { out: 'OK\n' }; }
      if (c === 'GET') return { out: data[a[0]] === undefined ? '(nil)\n' : `"${data[a[0]]}"\n` };
      if (c === 'DEL') { const had = a.filter((k) => k in data).length; a.forEach((k) => delete data[k]); return { out: `(integer) ${had}\n` }; }
      if (c === 'INCR') { data[a[0]] = String((parseInt(data[a[0]] || '0', 10) || 0) + 1); return { out: `(integer) ${data[a[0]]}\n` }; }
      if (c === 'KEYS') return { out: Object.keys(data).length ? Object.keys(data).map((k, i) => `${i + 1}) "${k}"`).join('\n') + '\n' : '(empty array)\n' };
      if (c === 'DBSIZE') return { out: `(integer) ${Object.keys(data).length}\n` };
      return { err: `(error) ERR unknown command '${cmd}', with args beginning with: ${a.map((x) => `'${x}'`).join(' ')}\n` };
    },
    psql(args) {
      const { f } = Shell.flags(args, 'Uhdc');
      const c = this.container; const eng = this.engine;
      let target = c; if (f.h) { const r = resolve(eng, c, f.h); target = r && r.ctr; }
      if (!target || !target.proc || target.proc.kind !== 'postgres') return { err: `psql: error: connection to server ${f.h ? `at "${f.h}"` : 'on socket "/var/run/postgresql/.s.PGSQL.5432"'} failed: No such file or directory\n` };
      if (!f.c) return { out: '(Pretend: no interactive psql here. Give it a query, like: psql -U postgres -c "select version();")\n' };
      if (/version\(\)/i.test(f.c)) return { out: '                       version\n-----------------------------------------------------\n PostgreSQL 17.2 (Debian 17.2-1.pgdg120+1) on aarch64\n(1 row)\n\n' };
      if (/^\\l/.test(f.c)) return { out: '                     List of databases\n   Name    |  Owner   | Encoding\n-----------+----------+----------\n postgres  | postgres | UTF8\n template0 | postgres | UTF8\n template1 | postgres | UTF8\n(3 rows)\n\n' };
      if (/^\s*select\s+1\s*;?\s*$/i.test(f.c)) return { out: ' ?column?\n----------\n        1\n(1 row)\n\n' };
      return { out: '(Pretend: the query ran.)\n' };
    },
    nginx(args) {
      if (args.includes('-v')) return { err: 'nginx version: nginx/1.27.3\n', ok: true };
      if (args.includes('-t')) return { err: 'nginx: the configuration file /etc/nginx/nginx.conf syntax is ok\nnginx: configuration file /etc/nginx/nginx.conf test is successful\n', ok: true };
      if (args.includes('-s')) { const c = this.container; if (c.proc && c.proc.kind === 'web') { const conf = this.read('/etc/nginx/conf.d/default.conf') || ''; c.proc.ports = [parseInt((/listen\s+(\d+)/.exec(conf) || [0, 80])[1], 10)]; } return { err: `${LOG_TS(this.engine).replace(/-/g, '/')} [notice] 42#42: signal process started\n`, ok: true }; }
      return { err: 'nginx: [emerg] bind() to 0.0.0.0:80 failed (98: Address already in use)\n' };
    }
  };
  const GATE = { node: ['/usr/local/bin/node'], npm: ['/usr/local/bin/npm'], python: ['/usr/local/bin/python'], python3: ['/usr/local/bin/python3'], pip: ['/usr/local/bin/pip'], pip3: ['/usr/local/bin/pip3'], 'redis-cli': ['/usr/local/bin/redis-cli'], psql: ['/usr/bin/psql'], nginx: ['/usr/sbin/nginx'], apk: ['/sbin/apk'], 'apt-get': ['/usr/bin/apt-get'], curl: ['/usr/bin/curl'], wget: ['/bin/wget', '/usr/bin/wget'], ping: ['/bin/ping', '/usr/bin/ping'], ps: ['/bin/ps', '/usr/bin/ps'], env: ['/usr/bin/env', '/bin/env'], hostname: ['/bin/hostname'], uname: ['/bin/uname'], whoami: ['/usr/bin/whoami', '/bin/whoami'] };
  INNER.apt = INNER['apt-get']; GATE.apt = ['/usr/bin/apt'];
  function installBin(sh, p) {
    const map = { curl: '/usr/bin/curl', wget: '/usr/bin/wget', 'iputils-ping': '/usr/bin/ping', ping: '/usr/bin/ping', procps: '/usr/bin/ps', nodejs: '/usr/local/bin/node', npm: '/usr/local/bin/npm', python3: '/usr/local/bin/python3', 'py3-pip': '/usr/local/bin/pip', 'python3-pip': '/usr/local/bin/pip', redis: '/usr/local/bin/redis-cli', 'redis-tools': '/usr/local/bin/redis-cli', 'postgresql-client': '/usr/bin/psql' };
    setNode(sh.root, map[p] || '/usr/bin/' + p, mkfile(BIN));
    if (p === 'nodejs' || p === 'npm') setNode(sh.root, '/usr/local/bin/npm', mkfile(BIN));
  }
  function pipCmd(sh, args) {
    if (args[0] === '--version' || args[0] === '-V') return { out: 'pip 24.3.1 from /usr/local/lib/python3.12/site-packages/pip (python 3.12)\n' };
    if (args[0] !== 'install') return { out: 'Usage:\n  pip <command> [options]\n' };
    let pk = args.slice(1).filter((a) => !a.startsWith('-'));
    const ri = args.indexOf('-r');
    if (ri > 0) {
      const file = args[ri + 1]; const txt = sh.read(join(sh.cwd, file || ''));
      if (txt == null) return { err: `ERROR: Could not open requirements file: [Errno 2] No such file or directory: '${file}'\n` };
      pk = pk.filter((p) => p !== file).concat(lines(txt).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean));
    }
    const names = pk.map((p) => p.split(/[=<>!~[]/)[0]);
    for (const n of names) mkdirp(sh.root, '/usr/local/lib/python3.12/site-packages/' + n.toLowerCase().replace(/-/g, '_'));
    return { out: names.map((n) => `Collecting ${n}\n  Downloading ${n}-3.1.0-py3-none-any.whl (102 kB)\n`).join('') + `Installing collected packages: ${names.join(', ')}\nSuccessfully installed ${names.map((n) => n + '-3.1.0').join(' ')}\n` };
  }
  function oneShotScript(sh, prog, args) {
    const c = sh.container;
    if (args[0] === '-v' || args[0] === '--version' || args[0] === '-V') return { out: prog === 'node' ? 'v22.12.0\n' : 'Python 3.12.8\n' };
    const lang = prog === 'node' ? 'node' : 'python';
    if (args[0] === '-e' || args[0] === '-c') { const a = analyse(c, lang, '/x', args[1] || '', Object.assign({}, c.env, sh.execEnv)); return { out: a.logs.map((l) => l + '\n').join('') }; }
    if (!args[0]) return { out: '(Pretend: there is no interactive REPL here. Run a file, like: ' + prog + ' app.' + (lang === 'node' ? 'js' : 'py') + ')\n' };
    const path = join(sh.cwd, args[0]); const text = sh.read(path);
    if (text == null) return { err: lang === 'node' ? `Error: Cannot find module '${path}'\n` : `${prog}: can't open file '${path}': [Errno 2] No such file or directory\n` };
    const a = analyse(c, lang, path, text, Object.assign({}, c.env, sh.execEnv));
    if (a.missing.length) return { err: lang === 'node' ? `Error: Cannot find module '${a.missing[0]}'\n` : `ModuleNotFoundError: No module named '${a.missing[0]}'\n` };
    return { out: a.logs.map((l) => l + '\n').join('') + (a.long ? `^C\n(Pretend: a server would keep running here. Ctrl+C pressed for you.)\n` : '') };
  }

  /* Hook the shell: containers get their own commands, and "inside" mode routes lines into a container. */
  const baseExec = Shell.prototype.exec;
  Shell.prototype.exec = function (name, args, stdin) {
    const c = this.container;
    if (!c) return baseExec.call(this, name, args, stdin);
    const sh = c.os === 'alpine' || c.os === 'busybox' ? 'sh' : 'bash';
    const nf = () => ({ err: sh === 'sh' ? `sh: ${name}: not found\n` : `bash: ${name}: command not found\n` });
    if (name === 'docker' || name === 'docker-compose') return nf();
    if (Object.prototype.hasOwnProperty.call(INNER, name)) {
      const g = GATE[name];
      if (g && !g.some((p) => this.isFile(p))) return nf();
      try { return INNER[name].call(this, args, stdin) || {}; } catch (e) { return { err: `${name}: ${e.message}\n` }; }
    }
    if (name.includes('/')) {
      const p = join(this.cwd, name);
      if (!this.isFile(p)) return { err: `${sh}: ${name}: No such file or directory\n` };
      const txt = this.read(p);
      if (/^#!/.test(txt)) { const body = txt.split('\n').slice(1).filter((l) => l.trim() && !l.trim().startsWith('#')).join('; '); return body ? this.run(body) : { out: '' }; }
      return { out: '' };
    }
    if (SHELLS.includes(name)) return { out: '' };
    if (!runnable(c, name)) return nf();
    return baseExec.call(this, name, args, stdin);
  };
  const baseRun = Shell.prototype.run;
  /** $(command) substitution, so cheat-sheet lines like docker stop $(docker ps -q) work. */
  function expandSubs(sh, line) {
    let out = ''; let i = 0; let inS = false; let changed = false;
    while (i < line.length) {
      const ch = line[i];
      if (ch === "'") { inS = !inS; out += ch; i++; continue; }
      if (!inS && ch === '$' && line[i + 1] === '(') {
        let depth = 1; let j = i + 2;
        while (j < line.length && depth) { if (line[j] === '(') depth++; else if (line[j] === ')') depth--; j++; }
        if (depth) return line;
        const hist = sh.history.length;
        const r = Shell.prototype.run.call(sh, line.slice(i + 2, j - 1));
        sh.history.length = hist;
        out += (r.out || '').trim().split(/\s+/).join(' '); i = j; changed = true; continue;
      }
      out += ch; i++;
    }
    return changed ? out : line;
  }
  Shell.prototype.run = function (line) {
    if (this.docker) this.docker.tick++;
    const ins = this.inside;
    if (!ins && !this.container && /\$\(/.test(line)) {
      const exp = expandSubs(this, String(line));
      if (exp !== line) { const r = baseRun.call(this, exp); if (String(line).trim()) this.history[this.history.length - 1] = String(line); r.line = String(line); return r; }
    }
    if (!ins) return baseRun.call(this, line);
    const c = ins.ctr; line = String(line);
    if (line.trim()) this.history.push(line);
    const m = /^\s*exit(?:\s+(\d+))?\s*$/.exec(line);
    if (m) {
      this.inside = null;
      if (ins.how === 'run') { c.proc = c.proc || {}; c.proc.termCode = parseInt(m[1] || '0', 10); stopCtr(this.docker, c, 'SIGTERM'); c.exitCode = parseInt(m[1] || '0', 10); afterExit(this.docker, c); }
      this.last = { line, cmds: [['exit']], out: 'exit\n', err: '', inside: c.name };
      return this.last;
    }
    const r = runIn(c, line, ins.env ? { env: ins.env } : null);
    if (c.sh.exitCode != null) c.sh.exitCode = null;
    this.last = { line, cmds: (c.sh.last && c.sh.last.cmds) || [], out: r.out, err: r.err.trim() === '' ? '' : r.err, inside: c.name };
    return this.last;
  };
  /** The prompt to show while inside a container (the terminal asks). */
  Shell.prototype.promptHtml = function (esc) {
    const ins = this.inside; if (!ins) return null;
    const c = ins.ctr; const user = (ins.user || c.user || 'root').split(':')[0]; const mark = user === 'root' ? '#' : '$';
    const cwd = c.sh.cwd === '/root' && user === 'root' ? '~' : c.sh.cwd;
    if (c.os === 'alpine' || c.os === 'busybox') return `<span class="tp-dir">${esc(cwd)}</span> ${mark}`;
    return `<span class="tp-user">${esc(user)}@${esc(c.hostname)}:</span><span class="tp-dir">${esc(cwd)}</span>${mark}`;
  };

  /* ---------- formatting containers ---------- */

  function status(eng, c) {
    if (c.state === 'running') return `Up ${eng.age(c.started)}`;
    if (c.state === 'paused') return `Up ${eng.age(c.started)} (Paused)`;
    if (c.state === 'exited') return `Exited (${c.exitCode}) ${eng.age(c.finished)} ago`;
    return 'Created';
  }
  function portsText(c) {
    const pub = c.state === 'running' || c.state === 'paused' ? c.ports.map((p) => `${p.ip}:${p.host}->${p.ctr}/${p.proto}`) : [];
    const exp = c.expose.filter((e) => !c.ports.some((p) => p.ctr === parseInt(e, 10))).map((e) => e);
    return c.state === 'running' || c.state === 'paused' ? pub.concat(exp).join(', ') : '';
  }
  function cmdText(c, n) { const s = argvOf(c).join(' '); const t = s.length > (n || 20) ? s.slice(0, (n || 20) - 1) + '…' : s; return `"${t}"`; }
  function imageName(eng, c) { const img = eng.images.find((i) => i.id === c.image); if (!img) return short(c.image); const want = c.imageRef.includes(':') || /^[0-9a-f]{12,}$/.test(c.imageRef) ? c.imageRef : c.imageRef + ':latest'; return img.tags.includes(want) ? c.imageRef.replace(/:latest$/, '') : img.tags.length ? img.tags[0].replace(/:latest$/, '') : short(img.id); }

  /** A small Go-template subset for --format: {{.A.B}}, {{json .X}}, {{range}}…{{end}}, (index $x 0). */
  function goTemplate(tpl, data) {
    const toks = []; let i = 0;
    const re = /\{\{-?\s*([\s\S]*?)\s*-?\}\}/g; let m;
    while ((m = re.exec(tpl))) { if (m.index > i) toks.push({ text: tpl.slice(i, m.index) }); toks.push({ act: m[1] }); i = m.index + m[0].length; }
    if (i < tpl.length) toks.push({ text: tpl.slice(i) });
    let pos = 0;
    function evalExpr(expr, dot, vars) {
      expr = expr.trim();
      const fm = /^(json|upper|lower|len|println|title)\s+(.+)$/.exec(expr);
      if (fm) { const v = evalExpr(fm[2], dot, vars); if (fm[1] === 'json') return JSON.stringify(v); if (fm[1] === 'upper') return String(v).toUpperCase(); if (fm[1] === 'lower') return String(v).toLowerCase(); if (fm[1] === 'len') return v ? (Array.isArray(v) ? v.length : Object.keys(v).length) : 0; return String(v); }
      const im = /^\(?index\s+(\S+)\s+("?[^")\s]+"?)\)?(.*)$/.exec(expr);
      if (im) { const v = evalExpr(im[1], dot, vars); const k = im[2].replace(/"/g, ''); let r = v == null ? undefined : Array.isArray(v) ? v[parseInt(k, 10)] : v[k]; if (im[3]) r = path(r, im[3]); return r; }
      if (expr === '.') return dot;
      if (expr.startsWith('$')) { const vm = /^(\$\w*)(.*)$/.exec(expr); return path(vars[vm[1]], vm[2]); }
      if (expr.startsWith('.')) return path(dot, expr);
      if (/^".*"$/.test(expr)) return expr.slice(1, -1);
      throw new DockerError(`template parsing error: template: :1: function "${expr.split(/\s/)[0]}" not defined`);
    }
    function path(v, p) { for (const k of String(p).split('.').filter(Boolean)) v = v == null ? undefined : v[k]; return v; }
    function show(v) { if (v === undefined || v === null) return '<no value>'; if (typeof v === 'object') return Array.isArray(v) ? '[' + v.map(show).join(' ') + ']' : 'map[' + Object.entries(v).map(([k, x]) => `${k}:${show(x)}`).join(' ') + ']'; return String(v); }
    function block(dot, vars) {
      let out = '';
      while (pos < toks.length) {
        const t = toks[pos++];
        if (t.text !== undefined) { out += t.text; continue; }
        if (t.act === 'end') return out;
        const rm = /^range\s+(?:(\$\w+)\s*(?:,\s*(\$\w+))?\s*:=\s*)?(.+)$/.exec(t.act);
        if (rm) {
          const coll = evalExpr(rm[3], dot, vars); const start = pos; let body = '';
          const entries = coll == null ? [] : Array.isArray(coll) ? coll.map((v, k) => [k, v]) : Object.keys(coll).sort().map((k) => [k, coll[k]]);
          if (!entries.length) { block(dot, vars); continue; }
          for (const [k, v] of entries) { pos = start; const nv = Object.assign({}, vars); if (rm[1] && rm[2]) { nv[rm[1]] = k; nv[rm[2]] = v; } else if (rm[1]) nv[rm[1]] = v; body += block(v, nv); }
          out += body; continue;
        }
        const im = /^if\s+(.+)$/.exec(t.act);
        if (im) { const v = evalExpr(im[1], dot, vars); const inner = block(dot, vars); if (v && !(Array.isArray(v) && !v.length)) out += inner; continue; }
        out += show(evalExpr(t.act, dot, vars));
      }
      return out;
    }
    return block(data, { $: data });
  }
  function formatRows(fmt, rows, heads) {
    let tpl = String(fmt).replace(/\\t/g, '\t').replace(/\\n/g, '\n');
    const isTable = /^table\s?/.test(tpl); if (isTable) tpl = tpl.replace(/^table\s?/, '');
    const outRows = rows.map((r) => goTemplate(tpl, r));
    if (!isTable) return outRows.map((r) => r + '\n').join('');
    const head = goTemplate(tpl.replace(/\{\{\s*\.(\w+)\s*\}\}/g, (x, k) => heads[k] || k.toUpperCase()), {});
    const cells = [head].concat(outRows).map((r) => r.split('\t'));
    return table(cells[0], cells.slice(1));
  }

  function ctrInspect(eng, c) {
    const img = eng.images.find((i) => i.id === c.image);
    const portsMap = {}; for (const e of c.expose) portsMap[e.includes('/') ? e : e + '/tcp'] = null;
    for (const p of c.ports) { const k = `${p.ctr}/${p.proto}`; if (c.state === 'running') (portsMap[k] = portsMap[k] || []).push({ HostIp: p.ip, HostPort: String(p.host) }); else portsMap[k] = portsMap[k] || null; }
    const nets = {}; for (const [n, info] of Object.entries(c.networks)) nets[n] = { Aliases: info.aliases.length ? info.aliases : null, NetworkID: eng.networks[n] ? eng.networks[n].id : '', Gateway: info.ip ? info.ip.replace(/\d+$/, '1') : '', IPAddress: c.state === 'running' ? info.ip : '', IPPrefixLen: info.ip ? 16 : 0, MacAddress: c.state === 'running' && info.ip ? '02:42:' + info.ip.split('.').map((x) => (+x).toString(16).padStart(2, '0')).join(':') : '' };
    const bridgeIp = c.state === 'running' && c.networks.bridge ? c.networks.bridge.ip : '';
    return {
      Id: c.id, Created: `2026-12-10T09:${String(c.created % 60).padStart(2, '0')}:00.000000000Z`, Path: argvOf(c)[0] || '', Args: argvOf(c).slice(1),
      State: { Status: c.state, Running: c.state === 'running' || c.state === 'paused', Paused: c.state === 'paused', Restarting: false, OOMKilled: false, Dead: false, Pid: c.state === 'running' ? 1000 + (parseInt(c.id.slice(0, 4), 16) % 9000) : 0, ExitCode: c.exitCode, Error: '', StartedAt: c.started != null ? '2026-12-10T09:00:00Z' : '0001-01-01T00:00:00Z', FinishedAt: c.finished != null ? '2026-12-10T09:10:00Z' : '0001-01-01T00:00:00Z' },
      Image: 'sha256:' + c.image, Name: '/' + c.name, RestartCount: 0,
      HostConfig: { Binds: c.mounts.filter((m) => m.type !== 'tmpfs').map((m) => `${m.source}:${m.target}${m.ro ? ':ro' : ''}`), NetworkMode: Object.keys(c.networks)[0], PortBindings: Object.fromEntries(c.ports.map((p) => [`${p.ctr}/${p.proto}`, [{ HostIp: p.ip === '0.0.0.0' ? '' : p.ip, HostPort: p.random ? '' : String(p.host) }]])), RestartPolicy: { Name: c.restart.split(':')[0], MaximumRetryCount: parseInt(c.restart.split(':')[1] || '0', 10) }, AutoRemove: c.autoRemove, CapAdd: c.capAdd.length ? c.capAdd : null, CapDrop: c.capDrop.length ? c.capDrop : null, Privileged: c.privileged, ReadonlyRootfs: c.readOnly, Memory: c.memory, NanoCpus: Math.round(c.cpus * 1e9), Links: Object.keys(c.links).length ? Object.entries(c.links).map(([a, t]) => `/${t}:/${c.name}/${a}`) : null },
      Mounts: c.mounts.map((m) => ({ Type: m.type, Name: m.type === 'volume' ? m.source : undefined, Source: m.type === 'volume' ? `/var/lib/docker/volumes/${m.source}/_data` : m.source, Destination: m.target, RW: !m.ro })),
      Config: { Hostname: c.hostname, User: c.user, Tty: c.tty, OpenStdin: c.interactive, Env: Object.entries(c.env).map(([k, v]) => `${k}=${v}`), Cmd: c.cmd.length ? c.cmd : null, Image: c.imageRef, WorkingDir: c.workdir === '/' ? '' : c.workdir, Entrypoint: c.entry.length ? c.entry : null, ExposedPorts: c.expose.length ? Object.fromEntries(c.expose.map((e) => [e, {}])) : undefined, Labels: c.labels, StopSignal: c.stopSignal },
      NetworkSettings: { Ports: portsMap, IPAddress: bridgeIp, Gateway: bridgeIp ? '172.17.0.1' : '', MacAddress: nets.bridge ? nets.bridge.MacAddress : '', Networks: nets }
    };
    void img;
  }
  function imgInspect(eng, img) {
    return { Id: 'sha256:' + img.id, RepoTags: img.tags, RepoDigests: img.digest ? img.tags.map((t) => t.replace(/:[^:]*$/, '') + '@' + img.digest) : [], Created: '2026-12-10T09:00:00Z', Size: Math.round(img.size), Architecture: 'arm64', Os: 'linux',
      Config: { Env: Object.entries(img.config.env).map(([k, v]) => `${k}=${v}`), Cmd: img.config.cmd.length ? img.config.cmd : null, Entrypoint: img.config.entrypoint.length ? img.config.entrypoint : null, WorkingDir: img.config.workdir === '/' ? '' : img.config.workdir, ExposedPorts: img.config.expose.length ? Object.fromEntries(img.config.expose.map((e) => [e, {}])) : undefined, User: img.config.user, Labels: Object.keys(img.config.labels).length ? img.config.labels : null, Volumes: img.config.volumes.length ? Object.fromEntries(img.config.volumes.map((v) => [v, {}])) : null },
      RootFS: { Type: 'layers', Layers: img.history.filter((h) => h.size).map((h, i) => 'sha256:' + hex64(img.id + 'layer' + i)) } };
  }
  function netInspect(eng, n) {
    const ctrs = {}; for (const c of eng.containers) if (c.networks[n.name] && (c.state === 'running' || c.state === 'paused')) ctrs[c.id] = { Name: c.name, IPv4Address: c.networks[n.name].ip ? c.networks[n.name].ip + '/16' : '' };
    return { Name: n.name, Id: n.id, Created: '2026-12-10T09:00:00Z', Scope: 'local', Driver: n.driver, IPAM: { Driver: 'default', Config: n.subnet ? [{ Subnet: n.subnet, Gateway: n.subnet.replace(/0\/\d+$/, '1') }] : [] }, Internal: !!n.internal, Containers: ctrs, Labels: n.labels };
  }
  function volInspect(eng, v) { return { CreatedAt: '2026-12-10T09:00:00Z', Driver: 'local', Labels: Object.keys(v.labels).length ? v.labels : null, Mountpoint: `/var/lib/docker/volumes/${v.name}/_data`, Name: v.name, Options: null, Scope: 'local' }; }

  /* ---------- building images ---------- */

  function parseDockerfile(text) {
    const out = []; let buf = ''; let n = 0; let startLine = 0;
    for (const raw of String(text).replace(/\r/g, '').split('\n')) {
      n++;
      const l = raw.replace(/^\s+/, '');
      if (!buf && (l === '' || l.startsWith('#'))) continue;
      if (!buf) startLine = n;
      if (/\\\s*$/.test(l)) { buf += l.replace(/\\\s*$/, ' '); continue; }
      buf += l;
      const m = /^(\w+)\s*(.*)$/.exec(buf.trim());
      if (m) out.push({ ins: m[1].toUpperCase(), arg: m[2].trim(), line: startLine, text: buf.trim().replace(/\s+/g, ' ') });
      buf = '';
    }
    if (buf.trim()) { const m = /^(\w+)\s*(.*)$/.exec(buf.trim()); if (m) out.push({ ins: m[1].toUpperCase(), arg: m[2].trim(), line: startLine, text: buf.trim() }); }
    return out;
  }
  function jsonOrShell(arg) {
    if (/^\[/.test(arg)) { try { const v = JSON.parse(arg); if (Array.isArray(v)) return { list: v.map(String), json: true }; } catch (e) { /* fall through to shell form */ } }
    return { list: ['/bin/sh', '-c', arg], json: false };
  }
  function ignoreList(text) { return lines(text || '').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')); }
  function ignored(rel, pats) {
    let hit = false;
    for (const p of pats) {
      const neg = p.startsWith('!'); const pat = (neg ? p.slice(1) : p).replace(/^\/|\/$/g, '').replace(/^\.\//, '');
      const re = new RegExp('^' + pat.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*') + '(/.*)?$');
      if (re.test(rel)) hit = !neg;
    }
    return hit;
  }
  function contextFiles(sh, dir, pats) {
    const out = {};
    const walk = (p, rel) => {
      for (const n of sh.list(p)) {
        const r = rel ? rel + '/' + n : n; const full = p + '/' + n;
        if (ignored(r, pats)) continue;
        if (sh.isDir(full)) { out[r + '/'] = null; walk(full, r); } else out[r] = sh.read(full);
      }
    };
    walk(sh.abs(dir), '');
    return out;
  }
  function subst(s, vars) { return String(s).replace(/\$\{(\w+)(?::?-([^}]*))?\}|\$(\w+)/g, (m, a, d, b) => { const k = a || b; return vars[k] !== undefined ? vars[k] : d !== undefined ? d : ''; }); }

  function build(eng, sh, o, ctxDir, extraOut) {
    const t0 = eng.tick;
    const ctxAbs = sh.abs(ctxDir || '.');
    if (!sh.isDir(ctxAbs)) fail(`ERROR: unable to prepare context: path "${ctxDir}" not found`);
    const dfPath = o.file ? (o.file === '-' ? null : sh.abs(o.file.startsWith('/') || o.file.startsWith('~') ? o.file : join(sh.cwd, o.file))) : ctxAbs + '/Dockerfile';
    let df = dfPath ? sh.read(dfPath) : o.stdinText;
    if (df == null && !o.file) df = sh.read(ctxAbs + '/dockerfile');
    if (df == null) fail(`ERROR: failed to solve: failed to read dockerfile: open ${o.file || 'Dockerfile'}: no such file or directory`);
    const steps = parseDockerfile(df);
    if (!steps.length) fail('ERROR: failed to solve: file with no instructions');
    const firstReal = steps.find((s) => s.ins !== 'ARG');
    if (!firstReal || firstReal.ins !== 'FROM') fail(`ERROR: failed to solve: no build stage in current context\n(The first instruction in a Dockerfile must be FROM.)`);
    const pats = ignoreList(sh.read(ctxAbs + '/.dockerignore'));
    const ctx = contextFiles(sh, ctxAbs, pats);
    const buildArgs = {}; for (const a of o['build-arg'] || []) { const i = a.indexOf('='); buildArgs[i < 0 ? a : a.slice(0, i)] = i < 0 ? '' : a.slice(i + 1); }
    const known = { FROM: 1, RUN: 1, COPY: 1, ADD: 1, WORKDIR: 1, CMD: 1, ENTRYPOINT: 1, EXPOSE: 1, ENV: 1, ARG: 1, LABEL: 1, USER: 1, VOLUME: 1, HEALTHCHECK: 1, SHELL: 1, STOPSIGNAL: 1, ONBUILD: 1, MAINTAINER: 1 };
    for (const s of steps) if (!known[s.ins]) fail(`ERROR: failed to solve: dockerfile parse error on line ${s.line}: unknown instruction: ${s.ins}`);
    // Split into stages.
    const stages = []; let globalArgs = {};
    for (const s of steps) {
      if (s.ins === 'FROM') stages.push({ from: s, steps: [] });
      else if (!stages.length) { if (s.ins === 'ARG') { const [k, v] = s.arg.split('='); globalArgs[k] = buildArgs[k] !== undefined ? buildArgs[k] : v || ''; } }
      else stages[stages.length - 1].steps.push(s);
    }
    const targetIdx = o.target ? stages.findIndex((st) => (/\bAS\s+(\S+)/i.exec(st.from.arg) || [])[1] === o.target) : stages.length - 1;
    if (targetIdx < 0) fail(`ERROR: failed to solve: target stage "${o.target}" could not be found`);
    const total = stages.slice(0, targetIdx + 1).reduce((a, st) => a + st.steps.filter((x) => /^(RUN|COPY|ADD|WORKDIR)$/.test(x.ins)).length + 1, 0);
    const out = []; let n = 0; const done = {};
    out.push(`[+] Building ${(1 + total * 0.6).toFixed(1)}s (${total + 4}/${total + 4}) FINISHED`);
    out.push(` => [internal] load build definition from ${dfPath ? basename(dfPath) : 'Dockerfile'}`);
    out.push(` => [internal] load .dockerignore`);
    let state = null;
    for (let si = 0; si <= targetIdx; si++) {
      const st = stages[si];
      const fm = /^(\S+)(?:\s+AS\s+(\S+))?/i.exec(subst(st.from.arg, globalArgs));
      const fromRef = fm[1]; const alias = fm[2];
      let baseImg;
      if (done[fromRef]) baseImg = done[fromRef];
      else if (fromRef === 'scratch') baseImg = { id: hex64('scratch'), fs: {}, size: 0, os: 'scratch', tags: [], history: [], config: { cmd: [], entrypoint: [], env: { PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' }, workdir: '/', expose: [], user: '', labels: {}, volumes: [], stop: 'SIGTERM' } };
      else {
        baseImg = eng.findImage(fromRef, true);
        if (!baseImg || o.pull) {
          out.push(` => [internal] load metadata for docker.io/library/${parseRef(fromRef).full}`);
          try { baseImg = pull(eng, fromRef, { quiet: true }).img; } catch (e) { fail(`ERROR: failed to solve: ${fromRef}: failed to resolve source metadata for docker.io/library/${parseRef(fromRef).full}: pull access denied, repository does not exist or may require authorization`); }
        }
      }
      n++;
      out.push(` => [${alias ? alias + ' ' : ''}${n}/${total}] FROM ${fromRef === 'scratch' ? 'scratch' : 'docker.io/library/' + parseRef(fromRef).full}`);
      state = { fs: copy(baseImg.fs), config: copy(baseImg.config), os: baseImg.os, size: baseImg.size, history: (baseImg.history || []).slice(), key: baseImg.id, vars: Object.assign({}, globalArgs) };
      for (const s of st.steps) {
        const vars = Object.assign({}, state.config.env, state.vars);
        const arg = s.ins === 'RUN' || s.ins === 'CMD' || s.ins === 'ENTRYPOINT' ? s.arg : subst(s.arg, vars);
        const label = `${alias ? alias + ' ' : ''}${n + 1}/${total}`;
        let key = state.key + '\n' + s.text;
        const layer = { by: s.text.replace(/^RUN /, 'RUN /bin/sh -c ').slice(0, 200), size: 0, age: null, built: eng.tick };
        if (s.ins === 'COPY' || s.ins === 'ADD') {
          const parts = root.OpenVim.shellTokenize(arg).map((t) => t.w);
          let fromStage = null; const srcs = [];
          for (const p of parts) { if (p.startsWith('--from=')) fromStage = p.slice(7); else if (!p.startsWith('--')) srcs.push(p); }
          let dest = srcs.pop();
          if (!dest || !srcs.length) fail(`ERROR: failed to solve: dockerfile parse error on line ${s.line}: ${s.ins} requires at least two arguments, but only one was provided. Destination could not be determined`);
          dest = dest.startsWith('/') ? dest : join(state.config.workdir || '/', dest) + (dest.endsWith('/') || dest === '.' ? '/' : '');
          let picked = {};
          if (fromStage) {
            const srcImg = done[fromStage] || eng.findImage(fromStage, true);
            if (!srcImg) fail(`ERROR: failed to solve: failed to compute cache key: "${fromStage}" not found`);
            const fsNode = fromObj(srcImg.fs);
            for (const sp of srcs) { const nd = getNode(fsNode, sp); if (!nd) fail(`ERROR: failed to solve: failed to compute cache key: failed to calculate checksum: "${sp}": not found`); picked[sp] = toObj(nd); }
          } else {
            for (const sp of srcs) {
              const rel = norm(sp).slice(1);
              const re = /[*?]/.test(rel) ? new RegExp('^' + rel.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '.') + '$') : null;
              const hits = Object.keys(ctx).filter((k) => (rel === '' ? true : re ? re.test(k.replace(/\/$/, '')) : k === rel || k === rel + '/' || k.startsWith(rel + '/')));
              if (!hits.length) fail(`ERROR: failed to solve: failed to compute cache key: failed to calculate checksum of ref: "/${rel}": not found`);
              const sub = {};
              for (const k of hits) {
                if (ctx[k] === null) continue;
                const inside = rel === '' || re ? k : k === rel ? basename(k) : k.slice(rel.length + 1);
                sub[re && !dest.endsWith('/') && hits.length === 1 ? '' : inside] = ctx[k];
                if (re) { delete sub[inside]; sub[basename(k)] = ctx[k]; }
              }
              picked[sp] = { files: sub, isFile: hits.length === 1 && ctx[hits[0]] !== null && (k0(hits) === rel || re), rel };
            }
          }
          key += '\n' + h8(JSON.stringify(picked)) + h8(JSON.stringify(picked).split('').reverse().join(''));
          const cached = eng.cache[key] && !o['no-cache'];
          out.push(` => ${cached ? 'CACHED ' : ''}[${label}] ${s.ins} ${arg}`);
          if (cached) { Object.assign(state, copy(eng.cache[key])); n++; continue; }
          {
            const fsNode = fromObj(state.fs); let added = 0;
            for (const [sp, val] of Object.entries(picked)) {
              if (fromStage) { const tgt = dest.endsWith('/') && typeof val === 'string' ? dest + basename(sp) : dest; setNode(fsNode, tgt, typeof val === 'string' ? mkfile(val) : fromObj(val)); added += JSON.stringify(val).length; continue; }
              for (const [k, content] of Object.entries(val.files)) {
                let tgt;
                if (val.isFile && Object.keys(val.files).length === 1) tgt = dest.endsWith('/') || srcs.length > 1 ? dest + basename(k || val.rel) : dest;
                else tgt = join(dest, k);
                setNode(fsNode, tgt, mkfile(content)); added += content.length;
              }
              if (!Object.keys(val.files).length) mkdirp(fsNode, dest);
            }
            state.fs = toObj(fsNode); layer.size = added;
          }
        } else if (s.ins === 'RUN') {
          const cached = eng.cache[key] && !o['no-cache'];
          out.push(` => ${cached ? 'CACHED ' : ''}[${label}] RUN ${s.arg}`);
          if (cached) { Object.assign(state, copy(eng.cache[key])); n++; continue; }
          {
            const tmp = { id: 'build', mounts: [], os: state.os, env: Object.assign({}, state.config.env, state.vars), workdir: state.config.workdir, user: state.config.user, hostname: 'buildkitsandbox', capDrop: [], capAdd: [], links: {}, networks: { bridge: { ip: '172.17.0.250', aliases: [] } }, logs: [], entry: [], cmd: [], readOnly: false, imageRef: '' };
            const inner = new Shell({ extra: copy(state.fs), cwd: '/' }); if (!state.fs.home) delete inner.root.children.home;
            inner.container = tmp; inner.engine = eng; tmp.sh = inner;
            if (!inner.isDir(state.config.workdir)) mkdirp(inner.root, state.config.workdir);
            inner.cwd = state.config.workdir || '/';
            const before = JSON.stringify(state.fs).length;
            const runCmd = jsonOrShell(s.arg);
            const line = runCmd.json ? runCmd.list.map(quoteArg).join(' ') : s.arg;
            const r = runIn(tmp, line);
            if (r.code !== 0 || r.err) {
              const msg = (r.out ? r.out.split('\n').filter(Boolean).slice(-3).map((l) => `${(0.2 + n * 0.1).toFixed(3)} ${l}`).join('\n') + '\n' : '') + (r.err ? r.err.split('\n').filter(Boolean).map((l) => `${(0.3 + n * 0.1).toFixed(3)} ${l}`).join('\n') + '\n' : '');
              out.push(` => ERROR [${label}] RUN ${s.arg}`);
              out.push(msg.replace(/\n$/, ''));
              out.push(`------\nERROR: failed to solve: process "/bin/sh -c ${s.arg}" did not complete successfully: exit code: ${r.code || 1}`);
              throw new DockerError(out.join('\n'));
            }
            const shown = r.out.split('\n').filter(Boolean).slice(0, 3);
            for (const l of shown) out.push(`#${n + 4} ${(0.4 + n * 0.3).toFixed(3)} ${l}`);
            state.fs = toObj(inner.root);
            const pk = /npm (install|ci)/.test(s.arg) ? 4.8e6 : /pip install/.test(s.arg) ? 12.3e6 : /apk add|apt-get install|apt install/.test(s.arg) ? 6.4e6 : 0;
            layer.size = Math.max(0, JSON.stringify(state.fs).length - before) + pk;
          }
        } else if (s.ins === 'WORKDIR') {
          const cached = eng.cache[key] && !o['no-cache'];
          out.push(` => ${cached ? 'CACHED ' : ''}[${label}] WORKDIR ${arg}`);
          state.config.workdir = join(state.config.workdir || '/', arg);
          const fsNode = fromObj(state.fs); mkdirp(fsNode, state.config.workdir); state.fs = toObj(fsNode);
        } else {
          // Instructions that only change settings.
          if (s.ins === 'CMD') state.config.cmd = jsonOrShell(arg).list;
          else if (s.ins === 'ENTRYPOINT') { state.config.entrypoint = jsonOrShell(arg).list; state.config.cmd = []; }
          else if (s.ins === 'EXPOSE') arg.split(/\s+/).filter(Boolean).forEach((p) => { const e = p.includes('/') ? p : p + '/tcp'; if (!state.config.expose.includes(e)) state.config.expose.push(e); });
          else if (s.ins === 'ENV') { const kv = /^(\w+)\s+([^=]*)$/.exec(arg) && !arg.includes('=') ? [[arg.split(/\s+/)[0], arg.split(/\s+/).slice(1).join(' ')]] : root.OpenVim.shellTokenize(arg).map((t) => { const i = t.w.indexOf('='); return [t.w.slice(0, i), t.w.slice(i + 1)]; }); kv.forEach(([k, v]) => { state.config.env[k] = v; }); }
          else if (s.ins === 'ARG') { const i = arg.indexOf('='); const k = i < 0 ? arg : arg.slice(0, i); state.vars[k] = buildArgs[k] !== undefined ? buildArgs[k] : globalArgs[k] !== undefined && i < 0 ? globalArgs[k] : i < 0 ? '' : arg.slice(i + 1); }
          else if (s.ins === 'LABEL') root.OpenVim.shellTokenize(arg).forEach((t) => { const i = t.w.indexOf('='); if (i > 0) state.config.labels[t.w.slice(0, i)] = t.w.slice(i + 1); });
          else if (s.ins === 'USER') state.config.user = arg;
          else if (s.ins === 'VOLUME') jsonOrShell(arg).list.slice(jsonOrShell(arg).json ? 0 : 2).join(' ').split(/\s+/).filter(Boolean).forEach((v) => state.config.volumes.push(v));
          else if (s.ins === 'STOPSIGNAL') state.config.stop = arg;
          key = state.key + '\n' + s.text;
        }
        state.history.unshift(Object.assign(layer, { size: layer.size }));
        state.size += layer.size;
        state.key = h8(key) + h8(key + '!');
        eng.cache[key] = copy({ fs: state.fs, config: state.config, os: state.os, size: state.size, history: state.history, key: state.key, vars: state.vars });
        if (/^(RUN|COPY|ADD|WORKDIR)$/.test(s.ins)) n++;
      }
      const stageImg = { id: hex64('img:' + state.key), fs: state.fs, config: state.config, os: state.os, size: state.size, history: state.history, tags: [], age: null, built: eng.tick };
      done[String(si)] = stageImg; if (alias) done[alias] = stageImg;
    }
    const final = done[String(targetIdx)];
    final.config.labels = Object.assign({}, final.config.labels, labelsOf(o.label));
    const tags = (o.tag || []).map((t) => { const r = parseRef(t); return r.registry !== 'docker.io' ? `${r.repo}:${r.tag}` : r.full; });
    const same = eng.images.find((i) => i.id === final.id);
    out.push(' => exporting to image');
    out.push(` => => writing image sha256:${final.id}`);
    for (const t of tags) out.push(` => => naming to docker.io/library/${t}`);
    if (same) { tags.forEach((t) => { if (!same.tags.includes(t)) same.tags.push(t); }); eng.addImage(same); } else { final.tags = tags; final.created = eng.tick; eng.addImage(final); }
    void t0; void extraOut;
    return { out: out.join('\n') + '\n', img: same || final };
  }
  function k0(hits) { return hits[0]; }

  /* ---------- tar files (save/export) ---------- */

  const TAR = '(pretend tar archive made by docker)\n';
  function writeHostFile(sh, name, content) {
    const p = sh.abs(name); const parent = sh.node(dirname(p));
    if (!parent || parent.type !== 'dir') fail(`open ${name}: no such file or directory`);
    parent.children[basename(p)] = mkfile(content);
  }
  function readTar(sh, name, stdin) {
    const txt = name ? sh.read(name) : stdin;
    if (txt == null) fail(name ? `open ${name}: no such file or directory` : 'requested load from stdin, but stdin is empty');
    if (!txt.startsWith(TAR)) fail('Error response from daemon: unexpected EOF\n(That file isn\'t a tar archive made by docker save or docker export.)');
    return JSON.parse(txt.slice(TAR.length));
  }

  /* ---------- docker compose ---------- */

  const COMPOSE_FILES = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'];
  function loadProject(eng, sh, o) {
    const files = o.file && o.file.length ? o.file : null;
    let path = null;
    if (files) { path = sh.abs(files[0]); if (!sh.isFile(path)) fail(`open ${path}: no such file or directory`); }
    else {
      let dir = sh.cwd;
      for (;;) { const hit = COMPOSE_FILES.find((f) => sh.isFile(dir + '/' + f)); if (hit) { path = dir + '/' + hit; break; } if (dir === '/' || dir === '') break; dir = dirname(dir); }
      if (!path) fail('no configuration file provided: not found');
    }
    const dir = dirname(path);
    const envFile = sh.read(dir + '/.env');
    const vars = {}; const warn = [];
    for (const l of lines(envFile || '')) { const t = l.trim(); if (!t || t.startsWith('#')) continue; const i = t.indexOf('='); if (i > 0) vars[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^(['"])(.*)\1$/, '$2'); }
    const text = sh.read(path).replace(/\$\$/g, '\u0001').replace(/\$\{(\w+)(?::?-([^}]*))?\}|\$(\w+)/g, (m, a, d, b) => { const k = a || b; if (vars[k] !== undefined) return vars[k]; if (d !== undefined) return d; warn.push(`WARN[0000] The "${k}" variable is not set. Defaulting to a blank string.`); return ''; }).replace(/\u0001/g, '$');
    const parsed = root.OpenVim.Yaml.parse(text);
    if (!parsed.ok) fail(`yaml: line ${parsed.line}: ${parsed.error}`);
    const doc = parsed.value || {};
    if (!doc.services || typeof doc.services !== 'object') fail(`${path}: services must be a mapping`);
    const name = String(o['project-name'] || doc.name || basename(dir)).toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const services = {};
    for (const [sname, raw] of Object.entries(doc.services)) {
      const s = raw || {};
      if (!s.image && !s.build) fail(`service "${sname}" has neither an image nor a build context specified: invalid compose project`);
      const listOrMap = (v, sep) => (Array.isArray(v) ? v.map(String) : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => (x == null ? k : `${k}${sep}${x}`)) : []);
      const words = (v) => (v == null ? null : Array.isArray(v) ? v.map(String) : root.OpenVim.shellTokenize(String(v)).map((t) => t.w));
      let build = null;
      if (s.build) build = typeof s.build === 'string' ? { context: s.build } : { context: s.build.context || '.', dockerfile: s.build.dockerfile, args: s.build.args };
      const deps = Array.isArray(s.depends_on) ? s.depends_on : s.depends_on ? Object.keys(s.depends_on) : [];
      for (const d of deps) if (!doc.services[d]) fail(`service "${sname}" depends on undefined service "${d}": invalid compose project`);
      const limits = s.deploy && s.deploy.resources && s.deploy.resources.limits || {};
      services[sname] = {
        name: sname, image: s.image ? String(s.image) : null, build, command: words(s.command), entrypoint: words(s.entrypoint), environment: listOrMap(s.environment, '='), envFile: [].concat(s.env_file || []),
        ports: (s.ports || []).map((p) => (typeof p === 'object' ? `${p.published}:${p.target}` : String(p))), volumes: (s.volumes || []).map((v) => (typeof v === 'object' ? `${v.source}:${v.target}${v.read_only ? ':ro' : ''}` : String(v))),
        deps, networks: Array.isArray(s.networks) ? s.networks : s.networks ? Object.keys(s.networks) : null, restart: s.restart, workdir: s.working_dir, user: s.user != null ? String(s.user) : null,
        containerName: s.container_name, hostname: s.hostname, labels: listOrMap(s.labels, '='), tty: !!s.tty, stdin: !!s.stdin_open, memory: s.mem_limit || limits.memory, cpus: s.cpus || limits.cpus, expose: (s.expose || []).map(String)
      };
    }
    // Start order: dependencies first.
    const order = []; const seen = {};
    const visit = (n, stack) => { if (seen[n] === 2) return; if (seen[n] === 1) fail(`dependency cycle detected: ${stack.concat(n).join(' -> ')}`); seen[n] = 1; services[n].deps.forEach((d) => visit(d, stack.concat(n))); seen[n] = 2; order.push(n); };
    Object.keys(services).forEach((n) => visit(n, []));
    return { name, dir, path, services, order, volumes: Object.keys(doc.volumes || {}), networks: Object.keys(doc.networks || {}), warn, doc };
  }
  function projCtrs(eng, proj, svc) { return eng.containers.filter((c) => c.compose && c.compose.project === proj.name && (!svc || c.compose.service === svc)); }
  function svcImage(proj, s) { return s.image || `${proj.name}-${s.name}`; }

  function composeUp(eng, sh, proj, o, only) {
    const out = proj.warn.slice(); const res = [];
    const names = only && only.length ? proj.order.filter((n) => only.includes(n) || only.some((x) => dependsOn(proj, x, n))) : proj.order;
    // Networks and volumes.
    const nets = proj.networks.length ? proj.networks : [];
    const needDefault = names.some((n) => !proj.services[n].networks);
    const netList = (needDefault ? ['default'] : []).concat(nets);
    for (const n of netList) {
      const full = `${proj.name}_${n}`;
      if (!eng.networks[full]) { createNetwork(eng, full, { labels: { 'com.docker.compose.project': proj.name } }); res.push([`Network ${full}`, 'Created']); }
    }
    for (const v of proj.volumes) { const full = `${proj.name}_${v}`; if (!eng.volumes[full]) { eng.volume(full, { 'com.docker.compose.project': proj.name }); res.push([`Volume "${full}"`, 'Created']); } }
    // Images.
    for (const n of names) {
      const s = proj.services[n];
      if (s.build) {
        const ref = svcImage(proj, s);
        if (!eng.findImage(ref, true) || o.build) {
          const b = build(eng, sh, { tag: [ref], file: s.build.dockerfile ? join(join(proj.dir, s.build.context), s.build.dockerfile) : undefined, 'build-arg': s.build.args ? Object.entries(s.build.args).map(([k, v]) => `${k}=${v}`) : [] }, join(proj.dir, s.build.context));
          out.push(b.out.replace(/\n$/, ''));
          res.push([`Service ${n}`, 'Built']);
        }
      } else if (!eng.findImage(s.image, true)) { pull(eng, s.image, { quiet: true }); res.push([`${n}`, 'Pulled']); }
    }
    // Containers.
    for (const n of names) {
      const s = proj.services[n];
      const img = eng.findImage(svcImage(proj, s), true);
      const hash = h8(JSON.stringify(s) + img.id);
      let c = projCtrs(eng, proj, n)[0];
      if (c && (c.compose.hash !== hash || o['force-recreate'])) {
        stopCtr(eng, c, 'SIGTERM'); removeCtr(eng, c, false);
        c = makeSvcCtr(eng, sh, proj, s, hash, out); res.push([`Container ${c.name}`, 'Recreated']);
        start(eng, c, { attached: false }); continue;
      }
      if (!c) { c = makeSvcCtr(eng, sh, proj, s, hash, out); res.push([`Container ${c.name}`, o.noStart ? 'Created' : 'Started']); if (!o.noStart) start(eng, c, { attached: false }); continue; }
      if (c.state === 'running') res.push([`Container ${c.name}`, 'Running']);
      else { start(eng, c, { attached: false }); res.push([`Container ${c.name}`, 'Started']); }
    }
    let text = (out.length ? out.join('\n') + '\n' : '') + `[+] Running ${res.length}/${res.length}\n` + table(['x', 'y'], res.map(([a, b]) => [' ✔ ' + a, b])).split('\n').slice(1).join('\n');
    if (!o.detach) {
      const ctrs = names.map((n) => projCtrs(eng, proj, n)[0]).filter(Boolean);
      text += `Attaching to ${ctrs.map((c) => svcLabel(c)).join(', ')}\n`;
      const w = Math.max(...ctrs.map((c) => svcLabel(c).length));
      for (const c of ctrs) for (const l of c.logs) text += `${svcLabel(c).padEnd(w)}  | ${l}\n`;
      text += 'Gracefully stopping... (press Ctrl+C again to force)\n';
      for (const c of ctrs.slice().reverse()) { stopCtr(eng, c, 'SIGTERM'); text += ` ✔ Container ${c.name}  Stopped\n`; }
      for (const c of ctrs) if (c.exitCode) text += `${svcLabel(c)} exited with code ${c.exitCode}\n`;
      text += `(This pretend terminal can't stay attached, so it pressed Ctrl+C and everything stopped. Use docker compose up -d to run in the background.)\n`;
    }
    return { out: text };
  }
  function dependsOn(proj, a, b) { const s = proj.services[a]; if (!s) return false; return s.deps.includes(b) || s.deps.some((d) => dependsOn(proj, d, b)); }
  const svcLabel = (c) => (c.compose ? `${c.compose.service}-${c.compose.number}` : c.name);
  function makeSvcCtr(eng, sh, proj, s, hash, out, extra) {
    extra = extra || {};
    const vols = s.volumes.map((v) => {
      const parts = v.split(':');
      if (parts.length === 1) return v;
      const src = parts[0];
      if (src.startsWith('.') || src.startsWith('/') || src.startsWith('~')) return [src.startsWith('.') ? join(proj.dir, src) : sh.abs(src)].concat(parts.slice(1)).join(':');
      if (!proj.volumes.includes(src)) fail(`service "${s.name}" refers to undefined volume ${src}: invalid compose project`);
      return [`${proj.name}_${src}`].concat(parts.slice(1)).join(':');
    });
    const nets = s.networks ? s.networks.map((n) => `${proj.name}_${n}`) : [`${proj.name}_default`];
    const num = extra.run ? 0 : 1;
    const o = {
      name: extra.name || s.containerName || `${proj.name}-${s.name}-${num || 'run-' + h8(String(eng.n)).slice(0, 12)}`, publish: extra.noPorts ? [] : s.ports, env: s.environment, 'env-file': s.envFile.map((f) => join(proj.dir, f)), volume: vols,
      network: nets[0], restart: extra.run ? undefined : s.restart, workdir: s.workdir, user: s.user, hostname: s.hostname, label: s.labels, memory: s.memory, cpus: s.cpus != null ? String(s.cpus) : undefined, tty: s.tty || extra.tty, interactive: s.stdin || extra.tty, expose: s.expose, rm: extra.rm
    };
    if (s.entrypoint) o.entrypoint = s.entrypoint.join(' ');
    const c = createContainer(eng, sh, o, svcImage(proj, s), extra.cmd || s.command || null, out, { compose: { project: proj.name, service: s.name, number: num || 1, hash, dir: proj.dir }, aliases: [s.name] });
    c.labels['com.docker.compose.project'] = proj.name; c.labels['com.docker.compose.service'] = s.name;
    for (const n of nets.slice(1)) { const net = eng.networks[n]; c.networks[n] = { ip: eng.ipFor(net), aliases: [s.name] }; }
    return c;
  }
  function createNetwork(eng, name, o) {
    eng.netSeq++;
    const idx = 17 + eng.netSeq;
    eng.networks[name] = { id: hex64('net:' + name + eng.n), name, driver: (o && o.driver) || 'bridge', builtin: false, subnet: (o && o.subnet) || `172.${idx}.0.0/16`, idx: o && o.subnet ? parseInt(o.subnet.split('.')[1], 10) : idx, created: eng.tick, labels: (o && o.labels) || {}, internal: !!(o && o.internal) };
    return eng.networks[name];
  }

  function compose(eng, sh, args) {
    const { o: g, rest } = getopts(args, 'f|file=* p|project-name= project-directory= env-file= profile=*', 'compose', true);
    const sub = rest[0]; const a = rest.slice(1);
    if (!sub || sub === 'help' || g.help) return { out: USAGE.compose };
    if (sub === 'version') return { out: 'Docker Compose version v2.31.0 (pretend)\n' };
    if (sub === 'ls') {
      const projs = {}; for (const c of eng.containers) if (c.compose) { const p = projs[c.compose.project] = projs[c.compose.project] || { n: 0, r: 0, dir: c.compose.dir }; p.n++; if (c.state === 'running') p.r++; }
      return { out: table(['NAME', 'STATUS', 'CONFIG FILES'], Object.entries(projs).map(([n, p]) => [n, p.r ? `running(${p.r})` : `exited(${p.n})`, sh.pretty(p.dir) + '/compose.yaml'])) };
    }
    const proj = loadProject(eng, sh, g);
    const svcCheck = (names) => { for (const n of names) if (!proj.services[n]) fail(`no such service: ${n}`); return names; };
    switch (sub) {
      case 'up': {
        const { o, rest: only } = getopts(a, 'd|detach build no-build force-recreate no-deps remove-orphans wait no-start V|renew-anon-volumes quiet-pull abort-on-container-exit', 'compose up');
        return composeUp(eng, sh, proj, { detach: o.detach || o.wait, build: o.build, 'force-recreate': o['force-recreate'], noStart: o['no-start'] }, svcCheck(only));
      }
      case 'create': return composeUp(eng, sh, proj, { detach: true, noStart: true }, svcCheck(a));
      case 'down': {
        const { o } = getopts(a, 'v|volumes rmi= remove-orphans t|timeout=', 'compose down');
        const res = [];
        const ctrs = projCtrs(eng, proj);
        for (const c of ctrs.slice().reverse()) { stopCtr(eng, c, 'SIGTERM'); res.push([`Container ${c.name}`, 'Removed']); removeCtr(eng, c, true); }
        for (const n of Object.keys(eng.networks)) if (eng.networks[n].labels['com.docker.compose.project'] === proj.name) { delete eng.networks[n]; res.push([`Network ${n}`, 'Removed']); }
        if (o.volumes) for (const v of proj.volumes) { const full = `${proj.name}_${v}`; if (eng.volumes[full]) { delete eng.volumes[full]; res.push([`Volume ${full}`, 'Removed']); } }
        if (o.rmi) for (const s of Object.values(proj.services)) { if (o.rmi === 'local' && s.image) continue; const img = eng.findImage(svcImage(proj, s), true); if (img && !eng.containers.some((c) => c.image === img.id)) { eng.images = eng.images.filter((i) => i !== img); res.push([`Image ${svcImage(proj, s)}`, 'Removed']); } }
        if (!res.length) return { out: '' };
        return { out: `[+] Running ${res.length}/${res.length}\n` + table(['x', 'y'], res.map(([x, y]) => [' ✔ ' + x, y])).split('\n').slice(1).join('\n') };
      }
      case 'ps': {
        const { o, rest: only } = getopts(a, 'a|all q|quiet services format= status=*', 'compose ps');
        let ctrs = projCtrs(eng, proj).filter((c) => (o.all || c.state === 'running' || c.state === 'paused') && (!only.length || only.includes(c.compose.service)));
        if (o.services) return { out: [...new Set(ctrs.map((c) => c.compose.service))].map((s) => s + '\n').join('') };
        if (o.quiet) return { out: ctrs.map((c) => c.id + '\n').join('') };
        ctrs = ctrs.sort((x, y) => x.name.localeCompare(y.name));
        return { out: table(['NAME', 'IMAGE', 'COMMAND', 'SERVICE', 'CREATED', 'STATUS', 'PORTS'], ctrs.map((c) => [c.name, imageName(eng, c), cmdText(c), c.compose.service, eng.age(c.created) + ' ago', status(eng, c), portsText(c)])) };
      }
      case 'logs': {
        const { o, rest: only } = getopts(a, 'f|follow t|timestamps n|tail= no-color no-log-prefix since=', 'compose logs');
        svcCheck(only);
        const ctrs = projCtrs(eng, proj).filter((c) => !only.length || only.includes(c.compose.service));
        const w = Math.max(0, ...ctrs.map((c) => svcLabel(c).length));
        let out = '';
        for (const c of ctrs) { let ls = c.logs; if (o.tail && o.tail !== 'all') ls = ls.slice(-parseInt(o.tail, 10)); for (const l of ls) out += (o['no-log-prefix'] ? '' : `${svcLabel(c).padEnd(w)}  | `) + l + '\n'; }
        return { out };
      }
      case 'stop': case 'start': case 'restart': case 'pause': case 'unpause': case 'kill': {
        const { rest: only } = getopts(a, 't|timeout= s|signal=', 'compose ' + sub);
        svcCheck(only);
        const ctrs = projCtrs(eng, proj).filter((c) => !only.length || only.includes(c.compose.service));
        if (!ctrs.length && sub === 'start') fail('service "' + (only[0] || Object.keys(proj.services)[0]) + '" has no container to start');
        const res = [];
        const ordered = sub === 'start' || sub === 'unpause' ? proj.order.flatMap((n) => ctrs.filter((c) => c.compose.service === n)) : proj.order.slice().reverse().flatMap((n) => ctrs.filter((c) => c.compose.service === n));
        for (const c of ordered) {
          if (sub === 'stop' || sub === 'kill') { stopCtr(eng, c, sub === 'kill' ? 'SIGKILL' : 'SIGTERM'); res.push([`Container ${c.name}`, sub === 'kill' ? 'Killed' : 'Stopped']); }
          if (sub === 'start') { start(eng, c, { attached: false }); res.push([`Container ${c.name}`, 'Started']); }
          if (sub === 'restart') { stopCtr(eng, c, 'SIGTERM'); start(eng, c, { attached: false }); res.push([`Container ${c.name}`, 'Started']); }
          if (sub === 'pause' && c.state === 'running') { c.state = 'paused'; res.push([`Container ${c.name}`, 'Paused']); }
          if (sub === 'unpause' && c.state === 'paused') { c.state = 'running'; res.push([`Container ${c.name}`, 'Unpaused']); }
        }
        return { out: `[+] ${sub === 'stop' ? 'Stopping' : sub === 'kill' ? 'Killing' : sub === 'pause' ? 'Pausing' : sub === 'unpause' ? 'Unpausing' : sub === 'restart' ? 'Restarting' : 'Running'} ${res.length}/${res.length}\n` + table(['x', 'y'], res.map(([x, y]) => [' ✔ ' + x, y])).split('\n').slice(1).join('\n') };
      }
      case 'rm': {
        const { rest: only } = getopts(a, 'f|force s|stop v|volumes', 'compose rm');
        const ctrs = projCtrs(eng, proj).filter((c) => c.state !== 'running' && (!only.length || only.includes(c.compose.service)));
        if (!ctrs.length) return { out: 'No stopped containers\n' };
        ctrs.forEach((c) => removeCtr(eng, c, false));
        return { out: `Going to remove ${ctrs.map((c) => c.name).join(', ')}\n[+] Removing ${ctrs.length}/${ctrs.length}\n` + ctrs.map((c) => ` ✔ Container ${c.name}  Removed\n`).join('') };
      }
      case 'build': {
        const { o, rest: only } = getopts(a, 'no-cache pull q|quiet build-arg=*', 'compose build');
        let out = '';
        for (const n of proj.order) { const s = proj.services[n]; if (!s.build || (only.length && !only.includes(n))) continue; out += build(eng, sh, { tag: [svcImage(proj, s)], 'no-cache': o['no-cache'], file: s.build.dockerfile ? join(join(proj.dir, s.build.context), s.build.dockerfile) : undefined }, join(proj.dir, s.build.context)).out; }
        return { out: out || '' };
      }
      case 'pull': {
        let out = ''; for (const n of proj.order) { const s = proj.services[n]; if (!s.image || (a.length && !a.includes(n))) continue; pull(eng, s.image, { quiet: true }); out += ` ✔ ${n} Pulled\n`; }
        return { out: `[+] Pulling ${out.split('\n').length - 1}/${out.split('\n').length - 1}\n` + out };
      }
      case 'exec': {
        const { o, rest: r2 } = getopts(a, 'd|detach T|no-TTY i|interactive t|tty e|env=* u|user= w|workdir= index= privileged', 'compose exec', true);
        const [svc, ...cmd] = r2; svcCheck([svc]);
        const c = projCtrs(eng, proj, svc).find((x) => x.state === 'running');
        if (!c) fail(`service "${svc}" is not running`);
        return execIn(eng, sh, c, cmd, { tty: !o['no-TTY'], interactive: !o['no-TTY'], env: o.env, user: o.user, workdir: o.workdir });
      }
      case 'run': {
        const { o, rest: r2 } = getopts(a, 'd|detach rm name= e|env=* T|no-TTY i|interactive t|tty u|user= w|workdir= no-deps p|publish=* service-ports entrypoint= v|volume=* build', 'compose run', true);
        const [svc, ...cmd] = r2; svcCheck([svc]);
        if (!o['no-deps']) { const deps = proj.order.filter((n) => dependsOn(proj, svc, n)); if (deps.length) composeUp(eng, sh, proj, { detach: true }, deps); }
        const s = proj.services[svc];
        if (s.build && !eng.findImage(svcImage(proj, s), true)) build(eng, sh, { tag: [svcImage(proj, s)] }, join(proj.dir, s.build.context));
        else if (!s.build && !eng.findImage(s.image, true)) pull(eng, s.image, { quiet: true });
        const out = [];
        const c = makeSvcCtr(eng, sh, proj, s, 'run', out, { run: true, cmd: cmd.length ? cmd : null, tty: !o['no-TTY'], rm: o.rm, noPorts: !o['service-ports'], name: o.name });
        const r = start(eng, c, { attached: !o.detach, interactive: !o['no-TTY'] });
        if (r.inside) { sh.inside = r.inside; return { out: out.join('') }; }
        afterExit(eng, c);
        return { out: out.join('') + (o.detach ? c.name + '\n' : r.out || ''), err: r.err };
      }
      case 'config': {
        const { o } = getopts(a, 'services volumes q|quiet format=', 'compose config');
        if (o.quiet) return { out: '' };
        if (o.services) return { out: Object.keys(proj.services).map((s) => s + '\n').join('') };
        if (o.volumes) return { out: proj.volumes.map((s) => s + '\n').join('') };
        const doc = Object.assign({ name: proj.name }, copy(proj.doc));
        return { out: root.OpenVim.Yaml.dump(doc) + (root.OpenVim.Yaml.dump(doc).endsWith('\n') ? '' : '\n') };
      }
      case 'images': {
        const rows = []; for (const c of projCtrs(eng, proj)) { const img = eng.images.find((i) => i.id === c.image); if (img) rows.push([c.name, (img.tags[0] || '<none>').split(':')[0], (img.tags[0] || ':<none>').split(':')[1], short(img.id), fmtSize(img.size)]); }
        return { out: table(['CONTAINER', 'REPOSITORY', 'TAG', 'IMAGE ID', 'SIZE'], rows) };
      }
      case 'top': {
        let out = ''; for (const c of projCtrs(eng, proj).filter((x) => x.state === 'running')) out += `${c.name}\n` + topText(c) + '\n';
        return { out };
      }
      case 'port': {
        const [svc, port] = a; svcCheck([svc]); const c = projCtrs(eng, proj, svc)[0];
        const p = c && c.ports.find((x) => String(x.ctr) === String(port).split('/')[0]);
        return p ? { out: `${p.ip}:${p.host}\n` } : { err: `no port ${port} for container ${c ? c.name : svc}\n` };
      }
      default: fail(`unknown docker command: "compose ${sub}"\nRun 'docker compose --help' for more information`);
    }
    return { out: '' };
  }

  /* ---------- docker exec ---------- */

  function execIn(eng, sh, c, cmd, o) {
    if (c.state === 'paused') fail(`Error response from daemon: container ${c.id} is paused, unpause the container first`);
    if (c.state !== 'running') fail(`Error response from daemon: container ${c.id} is not running`);
    if (!cmd.length) fail('"docker exec" requires at least 2 arguments.\nSee \'docker exec --help\'.');
    const env = o.env && o.env.length ? Object.fromEntries(o.env.map((e) => { const i = e.indexOf('='); return [e.slice(0, i), e.slice(i + 1)]; })) : null;
    const prog = base(cmd[0]);
    if (SHELLS.includes(prog) && !cmd.includes('-c') && cmd.length === 1) {
      if (!runnable(c, cmd[0])) fail(`OCI runtime exec failed: exec failed: unable to start container process: exec: "${cmd[0]}": executable file not found in $PATH: unknown`);
      if (o.interactive && o.tty) { c.sh.cwd = o.workdir ? join('/', o.workdir) : c.sh.isDir(c.workdir) ? c.workdir : '/'; sh.inside = { ctr: c, how: 'exec', env, user: o.user }; return { out: '' }; }
      return { out: '' };
    }
    if (!runnable(c, cmd[0])) fail(`OCI runtime exec failed: exec failed: unable to start container process: exec: "${cmd[0]}": executable file not found in $PATH: unknown`);
    let line;
    const ci = cmd.indexOf('-c');
    if (SHELLS.includes(prog) && ci > 0) line = cmd[ci + 1] || '';
    else line = cmd.map(quoteArg).join(' ');
    const savedCwd = c.sh.cwd;
    const r = runIn(c, line, { env, user: o.user, cwd: o.workdir ? join(c.workdir, o.workdir) : (c.sh.isDir(c.workdir) ? c.workdir : '/') });
    c.sh.cwd = savedCwd;
    return { out: r.out, err: r.err };
  }
  function topText(c) {
    const argv = program(c, argvOf(c));
    const rows = [['root', String(1000 + parseInt(c.id.slice(0, 3), 16) % 9000), '0', '0', '09:00', c.tty ? 'pts/0' : '?', '00:00:00', argv.join(' ')]];
    if (c.proc && c.proc.kind === 'web' && c.proc.server === 'nginx') rows.push(['101', String(+rows[0][1] + 40), rows[0][1], '0', '09:00', '?', '00:00:00', 'nginx: worker process']);
    return table(['UID', 'PID', 'PPID', 'C', 'STIME', 'TTY', 'TIME', 'CMD'], rows);
  }

  /* ---------- the docker command ---------- */

  const USAGE = {
    main: `Usage:  docker [OPTIONS] COMMAND

A self-sufficient runtime for containers (this one is pretend, for practice)

Common Commands:
  run         Create and run a new container from an image
  exec        Execute a command in a running container
  ps          List containers
  build       Build an image from a Dockerfile
  pull        Download an image from a registry
  push        Upload an image to a registry
  images      List images
  login       Log in to a registry
  logout      Log out from a registry
  search      Search Docker Hub for images
  version     Show the Docker version information
  info        Display system-wide information

Management Commands:
  compose     Docker Compose
  container   Manage containers
  image       Manage images
  network     Manage networks
  system      Manage Docker
  volume      Manage volumes
  builder     Manage builds

Commands:
  attach  commit  cp  create  diff  export  history  import  inspect  kill  load
  logs  pause  port  rename  restart  rm  rmi  save  start  stats  stop  tag  top
  unpause  update  wait

Run 'docker COMMAND --help' for more information on a command.
`,
    run: `Usage:  docker run [OPTIONS] IMAGE [COMMAND] [ARG...]

Create and run a new container from an image

Common options:
  -d, --detach              Run container in background and print container ID
  -i, --interactive         Keep STDIN open even if not attached
  -t, --tty                 Allocate a pseudo-TTY
      --name string         Assign a name to the container
  -p, --publish list        Publish a container's port(s) to the host (host:container)
  -P, --publish-all         Publish all exposed ports to random ports
  -e, --env list            Set environment variables
      --env-file list       Read in a file of environment variables
  -v, --volume list         Bind mount a volume (name:/path or ./folder:/path)
      --mount mount         Attach a filesystem mount to the container
      --network network     Connect a container to a network
  -w, --workdir string      Working directory inside the container
      --rm                  Automatically remove the container when it exits
      --restart string      Restart policy (no, always, unless-stopped, on-failure)
  -m, --memory bytes        Memory limit
      --cpus decimal        Number of CPUs
      --cap-add list        Add Linux capabilities
      --cap-drop list       Drop Linux capabilities
      --read-only           Mount the container's root filesystem as read only
  -u, --user string         Username or UID
      --entrypoint string   Overwrite the default ENTRYPOINT of the image
`,
    build: `Usage:  docker build [OPTIONS] PATH | URL | -

Build an image from a Dockerfile

Options:
  -t, --tag stringArray       Name and optionally a tag (format: "name:tag")
  -f, --file string           Name of the Dockerfile (default: "PATH/Dockerfile")
      --build-arg stringArray Set build-time variables
      --no-cache              Do not use cache when building the image
      --target string         Set the target build stage to build
      --pull                  Always attempt to pull a newer version of the image
`,
    ps: `Usage:  docker ps [OPTIONS]

List containers

Options:
  -a, --all             Show all containers (default shows just running)
  -f, --filter filter   Filter output based on conditions provided
      --format string   Format output using a custom template
  -n, --last int        Show n last created containers (includes all states)
  -l, --latest          Show the latest created container (includes all states)
  -q, --quiet           Only display container IDs
  -s, --size            Display total file sizes
`,
    exec: `Usage:  docker exec [OPTIONS] CONTAINER COMMAND [ARG...]

Execute a command in a running container

Options:
  -d, --detach         Detached mode: run command in the background
  -e, --env list       Set environment variables
  -i, --interactive    Keep STDIN open even if not attached
  -t, --tty            Allocate a pseudo-TTY
  -u, --user string    Username or UID
  -w, --workdir string Working directory inside the container
`,
    compose: `Usage:  docker compose [OPTIONS] COMMAND

Define and run multi-container applications with Docker

Options:
  -f, --file stringArray      Compose configuration files
  -p, --project-name string   Project name

Commands:
  build    Build or rebuild services
  config   Parse, resolve and render compose file in canonical format
  create   Creates containers for a service
  down     Stop and remove containers, networks
  exec     Execute a command in a running container
  images   List images used by the created containers
  logs     View output from containers
  ls       List running compose projects
  pause    Pause services
  port     Print the public port for a port binding
  ps       List containers
  pull     Pull service images
  restart  Restart service containers
  rm       Removes stopped service containers
  run      Run a one-off command on a service
  start    Start services
  stop     Stop services
  top      Display the running processes
  unpause  Unpause services
  up       Create and start containers
  version  Show the Docker Compose version information
`,
    network: 'Usage:  docker network COMMAND\n\nManage networks\n\nCommands:\n  connect     Connect a container to a network\n  create      Create a network\n  disconnect  Disconnect a container from a network\n  inspect     Display detailed information on one or more networks\n  ls          List networks\n  prune       Remove all unused networks\n  rm          Remove one or more networks\n',
    volume: 'Usage:  docker volume COMMAND\n\nManage volumes\n\nCommands:\n  create      Create a volume\n  inspect     Display detailed information on one or more volumes\n  ls          List volumes\n  prune       Remove unused local volumes\n  rm          Remove one or more volumes\n',
    image: 'Usage:  docker image COMMAND\n\nManage images\n\nCommands:\n  build       Build an image from a Dockerfile\n  history     Show the history of an image\n  import      Import the contents from a tarball to create a filesystem image\n  inspect     Display detailed information on one or more images\n  load        Load an image from a tar archive or STDIN\n  ls          List images\n  prune       Remove unused images\n  pull        Download an image from a registry\n  push        Upload an image to a registry\n  rm          Remove one or more images\n  save        Save one or more images to a tar archive\n  tag         Create a tag TARGET_IMAGE that refers to SOURCE_IMAGE\n',
    container: 'Usage:  docker container COMMAND\n\nManage containers\n\nCommands:\n  attach  commit  cp  create  diff  exec  export  inspect  kill  logs  ls  pause\n  port  prune  rename  restart  rm  run  start  stats  stop  top  unpause  update  wait\n',
    system: 'Usage:  docker system COMMAND\n\nManage Docker\n\nCommands:\n  df          Show docker disk usage\n  info        Display system-wide information\n  prune       Remove unused data\n'
  };
  const MGMT = {
    container: { ls: 'ps', list: 'ps', ps: 'ps', run: 'run', create: 'create', start: 'start', stop: 'stop', restart: 'restart', kill: 'kill', rm: 'rm', remove: 'rm', logs: 'logs', exec: 'exec', inspect: 'inspect', cp: 'cp', diff: 'diff', export: 'export', commit: 'commit', port: 'port', top: 'top', stats: 'stats', rename: 'rename', update: 'update', pause: 'pause', unpause: 'unpause', wait: 'wait', attach: 'attach', prune: 'container-prune' },
    image: { ls: 'images', list: 'images', rm: 'rmi', remove: 'rmi', pull: 'pull', push: 'push', build: 'build', tag: 'tag', history: 'history', save: 'save', load: 'load', import: 'import', inspect: 'inspect', prune: 'image-prune' },
    system: { df: 'df', prune: 'system-prune', info: 'info' },
    builder: { prune: 'builder-prune', build: 'build' },
    buildx: { build: 'build', prune: 'builder-prune' }
  };

  function dispatch(eng, sh, args, stdin) {
    let cmd = args[0]; let a = args.slice(1);
    if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') return { out: USAGE.main };
    if (cmd === '--version' || cmd === '-v') return { out: 'Docker version 27.4.0, build pretend\n' };
    if (MGMT[cmd]) {
      const sub = a[0];
      if (!sub || sub === '--help') return { out: USAGE[cmd] || USAGE.main };
      if (!MGMT[cmd][sub]) fail(`docker: unknown command: docker ${cmd} ${sub}\n\nRun 'docker ${cmd} --help' for more information`);
      const target = MGMT[cmd][sub];
      if (target === 'inspect') return inspect(eng, a.slice(1), cmd);
      cmd = target; a = a.slice(1);
    }
    if (a.includes('--help') && USAGE[cmd]) return { out: USAGE[cmd] };
    const out = [];
    switch (cmd) {
      case 'version': return { out: 'Client:\n Version:           27.4.0 (pretend)\n API version:       1.47\n OS/Arch:           linux/arm64\n\nServer:\n Engine:\n  Version:          27.4.0 (pretend)\n  API version:      1.47 (minimum version 1.24)\n  OS/Arch:          linux/arm64\n containerd:\n  Version:          1.7.24\n' };
      case 'info': {
        const run = eng.containers.filter((c) => c.state === 'running').length; const pa = eng.containers.filter((c) => c.state === 'paused').length;
        return { out: `Client:\n Version:    27.4.0 (pretend)\n Context:    default\n\nServer:\n Containers: ${eng.containers.length}\n  Running: ${run}\n  Paused: ${pa}\n  Stopped: ${eng.containers.length - run - pa}\n Images: ${eng.images.length}\n Server Version: 27.4.0\n Storage Driver: overlay2\n Cgroup Driver: cgroupfs\n Kernel Version: 6.10.14-linuxkit\n Operating System: Docker Desktop (pretend)\n OSType: linux\n Architecture: aarch64\n CPUs: 8\n Total Memory: 7.66GiB\n Docker Root Dir: /var/lib/docker\n${eng.login ? ` Username: ${eng.login}\n` : ''}` };
      }
      case 'search': {
        const { o, rest } = getopts(a, 'limit= f|filter=* no-trunc format=', 'search');
        const term = (rest[0] || '').toLowerCase(); if (!term) fail('"docker search" requires exactly 1 argument.\nSee \'docker search --help\'.');
        const rows = Object.entries(HUB).filter(([n, h]) => n.includes(term) || h.desc.toLowerCase().includes(term)).sort((x, y) => y[1].stars - x[1].stars).slice(0, parseInt(o.limit || '25', 10));
        return { out: table(['NAME', 'DESCRIPTION', 'STARS', 'OFFICIAL'], rows.map(([n, h]) => [n, h.desc.length > 45 && !o['no-trunc'] ? h.desc.slice(0, 44) + '…' : h.desc, h.stars, '[OK]'])) };
      }
      case 'login': {
        const { o, rest } = getopts(a, 'u|username= p|password= password-stdin', 'login');
        const server = rest[0];
        if (server && /^localhost|^127\./.test(server)) return { out: 'Login Succeeded\n' };
        eng.login = o.username || 'ada';
        return { out: `${o.password ? 'WARNING! Using --password via the CLI is insecure. Use --password-stdin.\n' : ''}Authenticating with existing credentials... [Username: ${eng.login}]\n\nLogin Succeeded\n` };
      }
      case 'logout': eng.login = null; return { out: 'Removing login credentials for https://index.docker.io/v1/\n' };
      case 'pull': {
        const { o, rest } = getopts(a, 'a|all-tags q|quiet platform=', 'pull');
        if (!rest[0]) fail('"docker pull" requires exactly 1 argument.\nSee \'docker pull --help\'.');
        return { out: pull(eng, rest[0], { quiet: false }).out.replace(o.quiet ? /[\s\S]*\n(?=[^\n]+\n$)/ : /^$/, '') };
      }
      case 'push': {
        const { rest } = getopts(a, 'a|all-tags q|quiet', 'push');
        if (!rest[0]) fail('"docker push" requires exactly 1 argument.\nSee \'docker push --help\'.');
        const r = parseRef(rest[0]);
        const img = eng.findImage(rest[0], true);
        if (!img) fail(`An image does not exist locally with the tag: ${r.registry !== 'docker.io' ? r.repo : r.repo}`);
        const reg = registryFor(eng, r);
        if (reg === null) fail(`Get "http://${r.registry}/v2/": dial tcp ${r.registry}: connect: connection refused`);
        const ns = r.registry === 'docker.io' ? (r.repo.includes('/') ? r.repo : 'library/' + r.repo) : r.repo;
        let out = `The push refers to repository [${r.registry === 'docker.io' ? 'docker.io/' + ns : r.repo}]\n`;
        if (r.registry === 'docker.io') {
          const owner = r.repo.split('/')[0];
          if (!r.repo.includes('/') || !eng.login || owner !== eng.login) {
            out += img.history.filter((h) => h.size).slice(0, 3).map((h, i) => `${h8(img.id + i).slice(0, 12)}: Preparing\n`).join('');
            return { out, err: `denied: requested access to the resource is denied\n${!eng.login ? '(Log in first with docker login.)\n' : `(You can only push to your own Docker Hub account: tag the image as ${eng.login}/name first.)\n`}` };
          }
        }
        const key = r.registry !== 'docker.io' ? `${r.repo}:${r.tag}` : r.full;
        const pushed = Object.assign(copy(img), { tags: [key], digest: 'sha256:' + hex64('pushed:' + img.id) });
        reg[key] = pushed;
        out += img.history.filter((h) => h.size).map((h, i) => `${h8(img.id + i).slice(0, 12)}: Pushed\n`).join('');
        out += `${r.tag}: digest: ${pushed.digest} size: ${1200 + img.history.length * 160}\n`;
        return { out };
      }
      case 'images': {
        const { o, rest } = getopts(a, 'a|all q|quiet f|filter=* format= digests no-trunc', 'images');
        let list = [];
        for (const img of eng.images) { if (img.tags.length) img.tags.forEach((t) => list.push({ img, repo: t.slice(0, t.lastIndexOf(':')), tag: t.slice(t.lastIndexOf(':') + 1) })); else list.push({ img, repo: '<none>', tag: '<none>' }); }
        if (rest[0]) { const r = rest[0].includes(':') ? parseRef(rest[0]) : null; list = list.filter((x) => (r ? x.repo === r.repo && x.tag === r.tag : x.repo === rest[0] || x.repo === parseRef(rest[0]).repo)); }
        for (const f of o.filter || []) { const [k, v] = f.split('='); if (k === 'dangling') list = list.filter((x) => (v === 'true') === !x.img.tags.length); if (k === 'reference') list = list.filter((x) => new RegExp('^' + v.replace(/\*/g, '.*') + '$').test(x.repo + ':' + x.tag) || new RegExp('^' + v.replace(/\*/g, '.*') + '$').test(x.repo)); }
        list.sort((x, y) => (y.img.built || y.img.pulledAt || 0) - (x.img.built || x.img.pulledAt || 0));
        if (o.quiet) return { out: [...new Set(list.map((x) => (o['no-trunc'] ? 'sha256:' + x.img.id : short(x.img.id))))].map((x) => x + '\n').join('') };
        const created = (img) => (img.built != null ? eng.age(img.built) + ' ago' : img.age || 'N/A');
        if (o.format) return { out: formatRows(o.format, list.map((x) => ({ ID: short(x.img.id), Repository: x.repo, Tag: x.tag, Size: fmtSize(x.img.size), CreatedSince: created(x.img), Digest: x.img.digest || '<none>' })), { ID: 'IMAGE ID', CreatedSince: 'CREATED', Repository: 'REPOSITORY', Tag: 'TAG', Size: 'SIZE', Digest: 'DIGEST' }) };
        return { out: table(['REPOSITORY', 'TAG', 'IMAGE ID', 'CREATED', 'SIZE'], list.map((x) => [x.repo, x.tag, o['no-trunc'] ? 'sha256:' + x.img.id : short(x.img.id), created(x.img), fmtSize(x.img.size)])) };
      }
      case 'rmi': {
        const { o, rest } = getopts(a, 'f|force no-prune', 'rmi');
        if (!rest.length) fail('"docker rmi" requires at least 1 argument.\nSee \'docker rmi --help\'.');
        let out = ''; let err = '';
        for (const ref of rest) {
          try { out += removeImage(eng, ref, o.force); } catch (e) { if (!(e instanceof DockerError)) throw e; err += e.message + '\n'; }
        }
        return { out, err };
      }
      case 'tag': {
        if (a.length !== 2) fail('"docker tag" requires exactly 2 arguments.\nSee \'docker tag --help\'.');
        const img = eng.findImage(a[0], true); if (!img) fail(`Error response from daemon: No such image: ${a[0].includes(':') ? a[0] : a[0] + ':latest'}`);
        const r = parseRef(a[1]); const t = r.registry !== 'docker.io' ? `${r.repo}:${r.tag}` : r.full;
        if (!img.tags.includes(t)) { img.tags.push(t); eng.addImage(img); }
        return { out: '' };
      }
      case 'history': {
        const { o, rest } = getopts(a, 'H|human no-trunc q|quiet format=', 'history');
        const img = eng.findImage(rest[0], true); if (!img) fail(`Error response from daemon: No such image: ${rest[0]}`);
        const rows = img.history.map((h, i) => [i === 0 ? short(img.id) : '<missing>', h.built != null ? eng.age(h.built) + ' ago' : h.age || img.age || 'N/A', o['no-trunc'] ? h.by : h.by.length > 45 ? h.by.slice(0, 44) + '…' : h.by, fmtSize(h.size), h.built != null ? 'buildkit.dockerfile.v0' : '']);
        if (o.quiet) return { out: rows.map((r) => r[0] + '\n').join('') };
        return { out: table(['IMAGE', 'CREATED', 'CREATED BY', 'SIZE', 'COMMENT'], rows) };
      }
      case 'build': {
        const { o, rest } = getopts(a, 't|tag=* f|file= build-arg=* no-cache target= pull q|quiet label=* platform= progress= network= rm force-rm load push', 'build');
        if (!rest.length) fail('ERROR: "docker buildx build" requires exactly 1 argument.\nSee \'docker buildx build --help\'.');
        if (rest[0] === '-') { o.stdinText = stdin; o.file = '-'; rest[0] = '.'; }
        const r = build(eng, sh, o, rest[0]);
        return { out: o.quiet ? 'sha256:' + r.img.id + '\n' : r.out };
      }
      case 'run': case 'create': {
        const { o, rest } = getopts(a, RUN_SPEC, cmd, true);
        if (!rest.length) fail(`"docker ${cmd}" requires at least 1 argument.\nSee 'docker ${cmd} --help'.\n\nUsage:  docker ${cmd} [OPTIONS] IMAGE [COMMAND] [ARG...]`);
        let c;
        try { c = createContainer(eng, sh, o, rest[0], rest.slice(1), out); } catch (e) { if (e instanceof DockerError && !/^docker: /.test(e.message) && cmd === 'run') throw new DockerError(out.join('') + 'docker: ' + e.message + "\n\nRun 'docker run --help' for more information"); if (e instanceof DockerError) throw new DockerError(out.join('') + e.message); throw e; }
        if (cmd === 'create') return { out: out.join('') + c.id + '\n' };
        let r;
        try { r = start(eng, c, { attached: !o.detach, interactive: o.interactive }); } catch (e) { if (e instanceof DockerError) { throw new DockerError(out.join('') + 'docker: ' + e.message + "\n\nRun 'docker run --help' for more information"); } throw e; }
        if (r.inside) { sh.inside = r.inside; return { out: out.join('') }; }
        afterExit(eng, c);
        const pre = out.join('');
        if (o.detach) return { out: pre + c.id + '\n' };
        const res = { out: pre + (r.out || ''), err: r.err || '' };
        if (!res.err && c.exitCode && c.exitCode !== 130 && c.exitCode !== 0 && !res.out.includes('Ctrl+C')) res.err = ' ';
        return res;
      }
      case 'start': {
        const { o, rest } = getopts(a, 'a|attach i|interactive', 'start');
        if (!rest.length) fail('"docker start" requires at least 1 argument.\nSee \'docker start --help\'.');
        let outText = ''; let err = '';
        for (const ref of rest) {
          const c = eng.findCtr(ref); if (!c) { err += `Error response from daemon: No such container: ${ref}\n`; continue; }
          if (c.state === 'paused') { err += `Error response from daemon: cannot start a paused container, try unpause instead\n`; continue; }
          const r = start(eng, c, { attached: !!o.attach, interactive: !!o.interactive });
          if (r.inside) { sh.inside = r.inside; return { out: outText }; }
          if (o.attach) outText += r.out || ''; else outText += ref + '\n';
          afterExit(eng, c);
        }
        if (err) err += 'Error: failed to start containers: ' + rest.filter((x) => !eng.findCtr(x)).join(', ') + '\n';
        return { out: outText, err };
      }
      case 'stop': case 'kill': case 'restart': {
        const { o, rest } = getopts(a, 't|time|timeout= s|signal=', cmd);
        if (!rest.length) fail(`"docker ${cmd}" requires at least 1 argument.\nSee 'docker ${cmd} --help'.`);
        let outText = ''; let err = '';
        for (const ref of rest) {
          const c = eng.findCtr(ref); if (!c) { err += `Error response from daemon: No such container: ${ref}\n`; continue; }
          if (cmd === 'kill' && c.state !== 'running' && c.state !== 'paused') { err += `Error response from daemon: cannot kill container: ${ref}: container ${c.id} is not running\n`; continue; }
          if (cmd === 'stop') stopCtr(eng, c, c.stopSignal === 'SIGQUIT' || c.stopSignal === 'SIGINT' ? 'SIGTERM' : 'SIGTERM');
          if (cmd === 'kill') stopCtr(eng, c, o.signal ? 'SIG' + String(o.signal).replace(/^SIG/i, '').toUpperCase() : 'SIGKILL');
          if (cmd === 'restart') { stopCtr(eng, c, 'SIGTERM'); start(eng, c, { attached: false }); }
          outText += ref + '\n';
          if (cmd !== 'restart') afterExit(eng, c);
        }
        return { out: outText, err };
      }
      case 'pause': case 'unpause': {
        let outText = ''; let err = '';
        for (const ref of a) {
          const c = eng.findCtr(ref); if (!c) { err += `Error response from daemon: No such container: ${ref}\n`; continue; }
          if (cmd === 'pause') { if (c.state !== 'running') { err += `Error response from daemon: container ${c.id} is not running\n`; continue; } c.state = 'paused'; }
          else { if (c.state !== 'paused') { err += `Error response from daemon: container ${c.id} is not paused\n`; continue; } c.state = 'running'; }
          outText += ref + '\n';
        }
        return { out: outText, err };
      }
      case 'rm': {
        const { o, rest } = getopts(a, 'f|force v|volumes l|link', 'rm');
        if (!rest.length) fail('"docker rm" requires at least 1 argument.\nSee \'docker rm --help\'.');
        let outText = ''; let err = '';
        for (const ref of rest) {
          const c = eng.findCtr(ref); if (!c) { err += `Error response from daemon: No such container: ${ref}\n`; continue; }
          if ((c.state === 'running' || c.state === 'paused') && !o.force) { err += `Error response from daemon: cannot remove container "/${c.name}": container is running: stop the container before removing or force remove\n`; continue; }
          stopCtr(eng, c, 'SIGKILL'); removeCtr(eng, c, o.volumes);
          outText += ref + '\n';
        }
        return { out: outText, err };
      }
      case 'ps': {
        const { o } = getopts(a, 'a|all q|quiet f|filter=* format= n|last= l|latest s|size no-trunc', 'ps');
        let list = eng.containers.slice().reverse();
        if (!o.all && !o.last && !o.latest) list = list.filter((c) => c.state === 'running' || c.state === 'paused');
        for (const f of o.filter || []) {
          const i = f.indexOf('='); const k = f.slice(0, i); const v = f.slice(i + 1);
          if (k === 'status') list = list.filter((c) => c.state === v);
          else if (k === 'name') list = list.filter((c) => new RegExp(v).test(c.name));
          else if (k === 'ancestor') list = list.filter((c) => c.imageRef === v || c.imageRef === v + ':latest' || c.imageRef.replace(/:latest$/, '') === v || (eng.findImage(v, true) || {}).id === c.image);
          else if (k === 'exited') list = list.filter((c) => c.state === 'exited' && String(c.exitCode) === v);
          else if (k === 'label') list = list.filter((c) => { const [lk, lv] = v.split('='); return lk in c.labels && (lv === undefined || c.labels[lk] === lv); });
          else if (k === 'id') list = list.filter((c) => c.id.startsWith(v));
          else if (k === 'network') list = list.filter((c) => v in c.networks);
          else if (k === 'volume') list = list.filter((c) => c.mounts.some((m) => m.source === v || m.target === v));
          else fail(`Error response from daemon: invalid filter '${k}'`);
        }
        if (o.latest) list = list.slice(0, 1);
        if (o.last) list = list.slice(0, parseInt(o.last, 10));
        if (o.quiet) return { out: list.map((c) => (o['no-trunc'] ? c.id : short(c.id)) + '\n').join('') };
        if (o.format) return { out: formatRows(o.format, list.map((c) => ({ ID: short(c.id), Names: c.name, Image: imageName(eng, c), Command: cmdText(c), RunningFor: eng.age(c.created) + ' ago', CreatedAt: '2026-12-10 09:00:00 +0000 UTC', Status: status(eng, c), State: c.state, Ports: portsText(c), Networks: Object.keys(c.networks).join(','), Mounts: c.mounts.map((m) => m.source).join(','), Labels: Object.entries(c.labels).map(([k, v]) => `${k}=${v}`).join(','), Size: '0B' })), { ID: 'CONTAINER ID', Names: 'NAMES', Image: 'IMAGE', Command: 'COMMAND', RunningFor: 'CREATED', Status: 'STATUS', Ports: 'PORTS', State: 'STATE', Networks: 'NETWORKS', Mounts: 'MOUNTS', Labels: 'LABELS', CreatedAt: 'CREATED AT', Size: 'SIZE' }) };
        const head = ['CONTAINER ID', 'IMAGE', 'COMMAND', 'CREATED', 'STATUS', 'PORTS', 'NAMES'].concat(o.size ? ['SIZE'] : []);
        return { out: table(head, list.map((c) => [o['no-trunc'] ? c.id : short(c.id), imageName(eng, c), o['no-trunc'] ? `"${argvOf(c).join(' ')}"` : cmdText(c), eng.age(c.created) + ' ago', status(eng, c), portsText(c), c.name].concat(o.size ? [`${fmtSize(Math.max(0, fsSnapshot(c).length - JSON.stringify((eng.images.find((i) => i.id === c.image) || { fs: {} }).fs).length))} (virtual ${fmtSize((eng.images.find((i) => i.id === c.image) || { size: 0 }).size)})`] : []))) };
      }
      case 'logs': {
        const { o, rest } = getopts(a, 'f|follow n|tail= t|timestamps since= until= details', 'logs');
        if (rest.length !== 1) fail('"docker logs" requires exactly 1 argument.\nSee \'docker logs --help\'.');
        const c = eng.ctr(rest[0]);
        let ls = c.logs.slice();
        if (o.tail && o.tail !== 'all') ls = ls.slice(-Math.max(0, parseInt(o.tail, 10)));
        if (o.timestamps) ls = ls.map((l, i) => `2026-12-10T09:00:${String(i % 60).padStart(2, '0')}.000000000Z ${l}`);
        return { out: ls.map((l) => l + '\n').join('') };
      }
      case 'exec': {
        const { o, rest } = getopts(a, 'd|detach i|interactive t|tty e|env=* env-file=* u|user= w|workdir= privileged detach-keys=', 'exec', true);
        if (rest.length < 2) fail('"docker exec" requires at least 2 arguments.\nSee \'docker exec --help\'.\n\nUsage:  docker exec [OPTIONS] CONTAINER COMMAND [ARG...]');
        const c = eng.ctr(rest[0]);
        const r = execIn(eng, sh, c, rest.slice(1), { interactive: o.interactive, tty: o.tty, env: o.env, user: o.user, workdir: o.workdir });
        if (o.detach) return { out: '' };
        return r;
      }
      case 'attach': {
        const c = eng.ctr(a.filter((x) => !x.startsWith('-'))[0]);
        if (c.state !== 'running') fail('You cannot attach to a stopped container, start it first');
        if (c.proc && c.proc.kind === 'shell') { sh.inside = { ctr: c, how: 'run' }; return { out: '' }; }
        return { out: `(Attached to ${c.name}. New output would appear here; the pretend terminal detaches straight away. Use docker logs to see what it printed.)\n` };
      }
      case 'inspect': return inspect(eng, a, null);
      case 'port': {
        const c = eng.ctr(a[0]);
        let ps = c.state === 'running' ? c.ports : [];
        if (a[1]) { ps = ps.filter((p) => String(p.ctr) === a[1].split('/')[0]); if (!ps.length) fail(`Error: No public port '${a[1].includes('/') ? a[1] : a[1] + '/tcp'}' published for ${c.name}`); return { out: ps.map((p) => `${p.ip}:${p.host}\n`).join('') }; }
        return { out: ps.map((p) => `${p.ctr}/${p.proto} -> ${p.ip}:${p.host}\n`).join('') };
      }
      case 'top': { const c = eng.ctr(a[0]); if (c.state !== 'running') fail(`Error response from daemon: container ${c.id} is not running`); return { out: topText(c) }; }
      case 'stats': {
        const { o, rest } = getopts(a, 'a|all no-stream format= no-trunc', 'stats');
        let list = rest.length ? rest.map((r) => eng.ctr(r)) : eng.containers.filter((c) => o.all || c.state === 'running' || c.state === 'paused');
        list = list.slice();
        const rows = list.map((c) => {
          const run = c.state === 'running' || c.state === 'paused';
          const used = run ? (c.proc && c.proc.mem) || 1.2e6 : 0; const lim = c.memory || 7.66 * 1024 ** 3;
          return [short(c.id), c.name, run ? ((c.proc && c.proc.kind === 'app' ? 0.21 : 0.0) + (parseInt(c.id.slice(0, 2), 16) % 5) / 100).toFixed(2) + '%' : '0.00%', `${fmtMiB(used)} / ${fmtMiB(lim)}`, (used / lim * 100).toFixed(2) + '%', run ? `${fmtSize(1086 + c.logs.length * 220)} / ${fmtSize(c.logs.length * 90)}` : '0B / 0B', run ? '0B / 0B' : '0B / 0B', run ? String(c.proc && c.proc.kind === 'web' ? 9 : 1) : '0'];
        });
        if (o.format) return { out: formatRows(o.format, rows.map((r) => ({ Container: r[0], ID: r[0], Name: r[1], CPUPerc: r[2], MemUsage: r[3], MemPerc: r[4], NetIO: r[5], BlockIO: r[6], PIDs: r[7] })), { Container: 'CONTAINER', ID: 'CONTAINER ID', Name: 'NAME', CPUPerc: 'CPU %', MemUsage: 'MEM USAGE / LIMIT', MemPerc: 'MEM %', NetIO: 'NET I/O', BlockIO: 'BLOCK I/O', PIDs: 'PIDS' }) };
        return { out: table(['CONTAINER ID', 'NAME', 'CPU %', 'MEM USAGE / LIMIT', 'MEM %', 'NET I/O', 'BLOCK I/O', 'PIDS'], rows) + (o['no-stream'] ? '' : '(Pretend: real docker stats keeps updating until you press Ctrl+C. Add --no-stream for one snapshot.)\n') };
      }
      case 'rename': { if (a.length !== 2) fail('"docker rename" requires exactly 2 arguments.'); const c = eng.ctr(a[0]); if (eng.findCtr(a[1]) && eng.findCtr(a[1]).name === a[1]) fail(`Error response from daemon: Error when allocating new name: Conflict. The container name "/${a[1]}" is already in use by container "${eng.findCtr(a[1]).id}". You have to remove (or rename) that container to be able to reuse that name.`); c.name = a[1]; return { out: '' }; }
      case 'update': {
        const { o, rest } = getopts(a, 'm|memory= cpus= restart= memory-swap= cpu-shares= pids-limit=', 'update');
        let outText = '';
        for (const ref of rest) { const c = eng.ctr(ref); if (o.memory) c.memory = parseMem(o.memory); if (o.cpus) c.cpus = parseFloat(o.cpus); if (o.restart) c.restart = o.restart; outText += ref + '\n'; }
        return { out: outText };
      }
      case 'wait': { let outText = ''; for (const ref of a) { const c = eng.ctr(ref); if (c.state === 'running') return { out: outText + `(Pretend: ${c.name} is still running, so docker wait would wait here until it stops.)\n` }; outText += c.exitCode + '\n'; } return { out: outText }; }
      case 'diff': {
        const c = eng.ctr(a[0]); const img = eng.images.find((i) => i.id === c.image) || { fs: {} };
        const now = JSON.parse(fsSnapshot(c)); const was = img.fs; const outL = [];
        const skipPaths = new Set(c.mounts.map((m) => m.target).concat(['/tmp', '/proc', '/dev', '/etc/hostname', '/etc/hosts']));
        const cmp = (x, y, p) => {
          const keys = new Set(Object.keys(x || {}).concat(Object.keys(y || {})));
          for (const k of [...keys].sort()) {
            const pp = (p === '/' ? '' : p) + '/' + k; if (skipPaths.has(pp)) continue;
            const a1 = x ? x[k] : undefined; const b1 = y ? y[k] : undefined;
            if (a1 === undefined) { outL.push('A ' + pp); if (typeof b1 === 'object') cmp({}, b1, pp); }
            else if (b1 === undefined) outL.push('D ' + pp);
            else if (typeof a1 === 'object' && typeof b1 === 'object') { const before = outL.length; cmp(a1, b1, pp); if (outL.length > before) outL.splice(before, 0, 'C ' + pp); }
            else if (a1 !== b1) outL.push('C ' + pp);
          }
        };
        cmp(was, now, '/');
        return { out: outL.map((l) => l + '\n').join('') };
      }
      case 'cp': {
        const { rest } = getopts(a, 'a|archive L|follow-link q|quiet', 'cp');
        if (rest.length !== 2) fail('"docker cp" requires exactly 2 arguments.\nSee \'docker cp --help\'.');
        const [src, dst] = rest; const sm = /^([^/:]+):(.*)$/.exec(src); const dm = /^([^/:]+):(.*)$/.exec(dst);
        if (sm && dm) fail('copying between containers is not supported');
        if (!sm && !dm) fail('must specify at least one container source');
        if (sm) {
          const c = eng.ctr(sm[1]); const p = join(c.workdir, sm[2] || '/'); const node = getNode(c.sh.root, p);
          if (!node) fail(`Error response from daemon: Could not find the file ${sm[2]} in container ${sm[1]}`);
          const target = sh.abs(dst); const tnode = sh.node(target);
          const final = tnode && tnode.type === 'dir' ? target + '/' + basename(p) : target;
          setNode(sh.root, final, fromObj({ x: toObj(node) }).children.x);
          return { out: `Successfully copied ${fmtSize(bytes(node))} to ${sh.pretty(final)}\n` };
        }
        const c = eng.ctr(dm[1]); const node = sh.node(src);
        if (!node) fail(`lstat ${sh.abs(src)}: no such file or directory`);
        const p = join(c.workdir, dm[2] || '/'); const tnode = getNode(c.sh.root, p);
        const final = tnode && tnode.type === 'dir' ? join(p, basename(sh.abs(src))) : p;
        if (!getNode(c.sh.root, dirname(final))) fail(`Error response from daemon: Could not find the file ${dirname(final)} in container ${dm[1]}`);
        setNode(c.sh.root, final, fromObj({ x: toObj(node) }).children.x);
        return { out: `Successfully copied ${fmtSize(bytes(node))} to ${dm[1]}:${final}\n` };
      }
      case 'commit': {
        const { o, rest } = getopts(a, 'a|author= m|message= c|change=* p|pause', 'commit');
        const c = eng.ctr(rest[0]); const img = eng.images.find((i) => i.id === c.image);
        const fs = JSON.parse(fsSnapshot(c));
        const config = Object.assign(copy(img ? img.config : {}), { env: Object.assign({}, c.env), cmd: c.cmd.slice(), entrypoint: c.entry.slice(), workdir: c.workdir });
        for (const ch of o.change || []) { const m = /^(\w+)\s+(.*)$/.exec(ch); if (!m) continue; const ins = m[1].toUpperCase(); if (ins === 'CMD') config.cmd = jsonOrShell(m[2]).list; if (ins === 'ENTRYPOINT') config.entrypoint = jsonOrShell(m[2]).list; if (ins === 'ENV') { const [k, v] = m[2].split('='); config.env[k] = v; } if (ins === 'EXPOSE') config.expose.push(m[2].includes('/') ? m[2] : m[2] + '/tcp'); if (ins === 'WORKDIR') config.workdir = m[2]; }
        const id = hex64('commit:' + c.id + eng.tick);
        const delta = Math.max(0, JSON.stringify(fs).length - JSON.stringify(img ? img.fs : {}).length);
        const tag = rest[1] ? (() => { const r = parseRef(rest[1]); return r.registry !== 'docker.io' ? `${r.repo}:${r.tag}` : r.full; })() : null;
        eng.addImage({ id, tags: tag ? [tag] : [], fs, config, os: c.os, size: (img ? img.size : 0) + delta, history: [{ by: o.message || argvOf(c).join(' '), size: delta, built: eng.tick }].concat(img ? img.history : []), built: eng.tick });
        return { out: 'sha256:' + id + '\n' };
      }
      case 'export': {
        const { o, rest } = getopts(a, 'o|output=', 'export');
        const c = eng.ctr(rest[0]);
        const body = TAR + JSON.stringify({ kind: 'container', fs: JSON.parse(fsSnapshot(c)), os: c.os });
        if (o.output) { writeHostFile(sh, o.output, body); return { out: '' }; }
        if (sh.tty) fail('cowardly refusing to save to a terminal. Use the -o flag or redirect');
        return { out: body };
      }
      case 'import': {
        const { o, rest } = getopts(a, 'c|change=* m|message= platform=', 'import');
        const data = readTar(sh, rest[0] === '-' ? null : rest[0], stdin);
        if (data.kind !== 'container') fail('Error response from daemon: that archive was made by docker save; use docker load for it');
        const id = hex64('import:' + eng.tick + rest.join());
        const config = { cmd: [], entrypoint: [], env: { PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' }, workdir: '/', expose: [], user: '', labels: {}, volumes: [], stop: 'SIGTERM' };
        for (const ch of o.change || []) { const m = /^CMD\s+(.*)$/i.exec(ch); if (m) config.cmd = jsonOrShell(m[1]).list; }
        const tag = rest[1] ? parseRef(rest[1]).full : null;
        eng.addImage({ id, tags: tag ? [tag] : [], fs: data.fs, config, os: data.os, size: JSON.stringify(data.fs).length * 1000, history: [{ by: o.message || '', size: JSON.stringify(data.fs).length * 1000, built: eng.tick, comment: 'Imported from -' }], built: eng.tick });
        return { out: 'sha256:' + id + '\n' };
      }
      case 'save': {
        const { o, rest } = getopts(a, 'o|output= platform=', 'save');
        if (!rest.length) fail('"docker save" requires at least 1 argument.\nSee \'docker save --help\'.');
        const imgs = rest.map((r) => { const i = eng.findImage(r, true); if (!i) fail(`Error response from daemon: No such image: ${r}`); return Object.assign(copy(i), { tags: i.tags.filter((t) => rest.some((x) => t === x || t === x + ':latest' || /^[0-9a-f]+$/.test(x))) }); });
        const body = TAR + JSON.stringify({ kind: 'images', images: imgs });
        if (o.output) { writeHostFile(sh, o.output, body); return { out: '' }; }
        if (sh.tty) fail('cowardly refusing to save to a terminal. Use the -o flag or redirect');
        return { out: body };
      }
      case 'load': {
        const { o } = getopts(a, 'i|input= q|quiet', 'load');
        const data = readTar(sh, o.input, stdin);
        if (data.kind !== 'images') fail('Error response from daemon: open /var/lib/docker/tmp/docker-import/repositories: no such file or directory\n(That archive came from docker export; use docker import for it.)');
        let outText = '';
        for (const img of data.images) { const have = eng.images.find((i) => i.id === img.id); if (have) img.tags.forEach((t) => { if (!have.tags.includes(t)) have.tags.push(t); }); else eng.addImage(img); outText += img.tags.length ? img.tags.map((t) => `Loaded image: ${t}\n`).join('') : `Loaded image ID: sha256:${img.id}\n`; }
        return { out: outText };
      }
      case 'network': return network(eng, a);
      case 'volume': return volume(eng, a);
      case 'df': {
        const { o } = getopts(a, 'v|verbose format=', 'system df');
        const used = new Set(eng.containers.map((c) => c.image));
        const imgSize = eng.images.reduce((x, i) => x + i.size, 0); const recl = eng.images.filter((i) => !used.has(i.id)).reduce((x, i) => x + i.size, 0);
        const live = eng.containers.filter((c) => c.state === 'running').length;
        const cSize = eng.containers.reduce((x, c) => x + Math.max(0, fsSnapshot(c).length - JSON.stringify((eng.images.find((i) => i.id === c.image) || { fs: {} }).fs).length), 0);
        const vols = Object.values(eng.volumes); const vUsed = new Set(eng.containers.flatMap((c) => c.mounts.filter((m) => m.type === 'volume').map((m) => m.source)));
        const vSize = vols.reduce((x, v) => x + bytes(v.node), 0);
        const cache = Object.keys(eng.cache).length;
        const pct = (a1, b1) => (b1 ? ` (${Math.round(a1 / b1 * 100)}%)` : '');
        void o;
        return { out: table(['TYPE', 'TOTAL', 'ACTIVE', 'SIZE', 'RECLAIMABLE'], [
          ['Images', eng.images.length, used.size, fmtSize(imgSize), fmtSize(recl) + pct(recl, imgSize)],
          ['Containers', eng.containers.length, live, fmtSize(cSize), fmtSize(cSize) + (cSize ? ' (100%)' : '')],
          ['Local Volumes', vols.length, vols.filter((v) => vUsed.has(v.name)).length, fmtSize(vSize), fmtSize(vols.filter((v) => !vUsed.has(v.name)).reduce((x, v) => x + bytes(v.node), 0))],
          ['Build Cache', cache, 0, fmtSize(cache * 2.1e6), fmtSize(cache * 2.1e6)]]) };
      }
      case 'container-prune': {
        getopts(a, 'f|force filter=*', 'container prune');
        const gone = eng.containers.filter((c) => c.state === 'exited' || c.state === 'created');
        gone.forEach((c) => removeCtr(eng, c, false));
        return { out: (a.includes('-f') || a.includes('--force') ? '' : 'WARNING! This will remove all stopped containers.\nAre you sure you want to continue? [y/N] y\n') + (gone.length ? 'Deleted Containers:\n' + gone.map((c) => c.id + '\n').join('') + '\n' : '') + `Total reclaimed space: ${fmtSize(gone.length * 1093)}\n` };
      }
      case 'image-prune': {
        const { o } = getopts(a, 'a|all f|force filter=*', 'image prune');
        const r = pruneImages(eng, o.all);
        return { out: (o.force ? '' : `WARNING! This will remove all ${o.all ? 'images without at least one container associated to them' : 'dangling images'}.\nAre you sure you want to continue? [y/N] y\n`) + r };
      }
      case 'builder-prune': { const n = Object.keys(eng.cache).length; eng.cache = {}; return { out: (a.includes('-f') ? '' : 'WARNING! This will remove all dangling build cache.\nAre you sure you want to continue? [y/N] y\n') + `Total:\t${fmtSize(n * 2.1e6)}\n` }; }
      case 'system-prune': {
        const { o } = getopts(a, 'a|all f|force volumes filter=*', 'system prune');
        let text = o.force ? '' : `WARNING! This will remove:\n  - all stopped containers\n  - all networks not used by at least one container\n${o.volumes ? '  - all anonymous volumes not used by at least one container\n' : ''}  - ${o.all ? 'all images without at least one container associated to them' : 'all dangling images'}\n  - ${o.all ? 'all build cache' : 'unused build cache'}\n\nAre you sure you want to continue? [y/N] y\n`;
        const gone = eng.containers.filter((c) => c.state === 'exited' || c.state === 'created'); gone.forEach((c) => removeCtr(eng, c, false));
        if (gone.length) text += 'Deleted Containers:\n' + gone.map((c) => c.id + '\n').join('') + '\n';
        const nets = Object.values(eng.networks).filter((n) => !n.builtin && !eng.containers.some((c) => c.networks[n.name]));
        nets.forEach((n) => delete eng.networks[n.name]);
        if (nets.length) text += 'Deleted Networks:\n' + nets.map((n) => n.name + '\n').join('') + '\n';
        if (o.volumes) { const inUse = new Set(eng.containers.flatMap((c) => c.mounts.map((m) => m.source))); const vs = Object.keys(eng.volumes).filter((v) => !inUse.has(v) && /^[0-9a-f]{64}$/.test(v)); vs.forEach((v) => delete eng.volumes[v]); if (vs.length) text += 'Deleted Volumes:\n' + vs.map((v) => v + '\n').join('') + '\n'; }
        const before = eng.images.reduce((x, i) => x + i.size, 0);
        text += pruneImages(eng, o.all, true);
        const freed = before - eng.images.reduce((x, i) => x + i.size, 0);
        const n = Object.keys(eng.cache).length; eng.cache = {};
        if (n) text += `Deleted build cache objects:\n${Array.from({ length: Math.min(n, 3) }, (_, i) => h8('cache' + i) + h8('c' + i).slice(0, 4)).join('\n')}\n\n`;
        return { out: text.replace(/Total reclaimed space: [^\n]*\n$/, '') + `Total reclaimed space: ${fmtSize(freed + n * 2.1e6 + gone.length * 1093)}\n` };
      }
      case 'compose': return compose(eng, sh, a);
      case 'context': return { out: 'NAME       DESCRIPTION                               DOCKER ENDPOINT\ndefault *  Current DOCKER_HOST based configuration   unix:///var/run/docker.sock\n' };
      default: fail(`docker: unknown command: docker ${cmd}\n\nRun 'docker --help' for more information`);
    }
    return { out: '' };
  }

  function pruneImages(eng, all, quietTotal) {
    const used = new Set(eng.containers.map((c) => c.image));
    const gone = eng.images.filter((i) => !used.has(i.id) && (all || !i.tags.length));
    eng.images = eng.images.filter((i) => !gone.includes(i));
    let out = '';
    if (gone.length) out += 'Deleted Images:\n' + gone.map((i) => i.tags.map((t) => `untagged: ${t}\n`).join('') + `deleted: sha256:${i.id}\n`).join('') + '\n';
    if (!quietTotal) out += `Total reclaimed space: ${fmtSize(gone.reduce((x, i) => x + i.size, 0))}\n`;
    return out;
  }
  function removeImage(eng, ref, force) {
    const img = eng.findImage(ref, true);
    if (!img) fail(`Error response from daemon: No such image: ${ref.includes(':') || /^[0-9a-f]{6,}$/.test(ref) ? ref : ref + ':latest'}`);
    const byId = /^(sha256:)?[0-9a-f]{4,64}$/.test(ref) && img.id.startsWith(ref.replace(/^sha256:/, ''));
    const users = eng.containers.filter((c) => c.image === img.id);
    const r = byId ? null : parseRef(ref); const tag = r ? (r.registry !== 'docker.io' ? `${r.repo}:${r.tag}` : r.full) : null;
    if (tag && img.tags.length > 1) { img.tags = img.tags.filter((t) => t !== tag); return `Untagged: ${tag}\n`; }
    if (byId && img.tags.length > 1 && !force) fail(`Error response from daemon: conflict: unable to delete ${short(img.id)} (must be forced) - image is referenced in multiple repositories`);
    const running = users.find((c) => c.state === 'running' || c.state === 'paused');
    if (running) fail(`Error response from daemon: conflict: unable to ${tag ? 'remove repository reference "' + ref + '"' : 'delete ' + short(img.id)} (${force ? 'cannot be forced' : 'must force'}) - container ${short(running.id)} is ${force ? 'running' : 'using its referenced image ' + short(img.id)}`);
    if (users.length && !force) fail(`Error response from daemon: conflict: unable to remove repository reference "${ref}" (must force) - container ${short(users[0].id)} is using its referenced image ${short(img.id)}`);
    let out = img.tags.map((t) => `Untagged: ${t}\n`).join('') + (img.digest && img.tags[0] ? `Untagged: ${img.tags[0].replace(/:[^:]*$/, '')}@${img.digest}\n` : '');
    if (users.length) { img.tags = []; return out; }
    eng.images = eng.images.filter((i) => i !== img);
    out += `Deleted: sha256:${img.id}\n`;
    return out;
  }

  function inspect(eng, a, kind) {
    const { o, rest } = getopts(a, 'f|format= s|size type=', 'inspect');
    if (!rest.length) fail('"docker inspect" requires at least 1 argument.\nSee \'docker inspect --help\'.');
    const objs = []; let err = '';
    for (const ref of rest) {
      const t = kind || o.type;
      let v = null;
      if (!t || t === 'container') { const c = eng.findCtr(ref); if (c) v = ctrInspect(eng, c); }
      if (!v && (!t || t === 'image')) { const i = eng.findImage(ref, true); if (i) v = imgInspect(eng, i); }
      if (!v && (!t || t === 'network')) { const n = eng.network(ref); if (n) v = netInspect(eng, n); }
      if (!v && (!t || t === 'volume')) { const vo = eng.volumes[ref]; if (vo) v = volInspect(eng, vo); }
      if (!v) { err += `Error: No such ${t === 'container' ? 'container' : t === 'image' ? 'image' : 'object'}: ${ref}\n`; continue; }
      objs.push(v);
    }
    if (o.format) return { out: objs.map((x) => goTemplate(o.format.replace(/\\n/g, '\n').replace(/\\t/g, '\t'), x) + '\n').join(''), err };
    return { out: objs.length ? JSON.stringify(objs, null, 4) + '\n' : '[]\n', err };
  }

  function network(eng, a) {
    const sub = a[0]; const r = a.slice(1);
    if (!sub || sub === '--help') return { out: USAGE.network };
    if (sub === 'ls' || sub === 'list') {
      const { o } = getopts(r, 'q|quiet f|filter=* format= no-trunc', 'network ls');
      const list = Object.values(eng.networks).sort((x, y) => x.name.localeCompare(y.name));
      if (o.quiet) return { out: list.map((n) => short(n.id) + '\n').join('') };
      return { out: table(['NETWORK ID', 'NAME', 'DRIVER', 'SCOPE'], list.map((n) => [short(n.id), n.name, n.driver, 'local'])) };
    }
    if (sub === 'create') {
      const { o, rest } = getopts(r, 'd|driver= subnet=* gateway=* internal attachable label=* ip-range=* ipv6 o|opt=*', 'network create');
      const name = rest[0]; if (!name) fail('"docker network create" requires exactly 1 argument.\nSee \'docker network create --help\'.');
      if (eng.networks[name]) fail(`Error response from daemon: network with name ${name} already exists`);
      if (o.driver && !['bridge', 'overlay', 'macvlan', 'ipvlan'].includes(o.driver)) fail(`Error response from daemon: could not find plugin ${o.driver} in v1 plugin registry: plugin not found`);
      const n = createNetwork(eng, name, { driver: o.driver, subnet: o.subnet && o.subnet[0], labels: labelsOf(o.label), internal: o.internal });
      return { out: n.id + '\n' };
    }
    if (sub === 'rm' || sub === 'remove') {
      let out = ''; let err = '';
      for (const ref of r.filter((x) => !x.startsWith('-'))) {
        const n = eng.network(ref); if (!n) { err += `Error response from daemon: network ${ref} not found\n`; continue; }
        if (n.builtin) { err += `Error response from daemon: ${n.name} is a pre-defined network and cannot be removed\n`; continue; }
        const users = eng.containers.filter((c) => c.networks[n.name] && (c.state === 'running' || c.state === 'paused'));
        if (users.length) { err += `Error response from daemon: error while removing network: network ${n.name} id ${n.id} has active endpoints\n`; continue; }
        for (const c of eng.containers) if (c.networks[n.name]) delete c.networks[n.name];
        delete eng.networks[n.name]; out += ref + '\n';
      }
      return { out, err };
    }
    if (sub === 'inspect') return inspect(eng, r, 'network');
    if (sub === 'connect' || sub === 'disconnect') {
      const { o, rest } = getopts(r, 'alias=* ip= f|force', 'network ' + sub);
      const n = eng.network(rest[0]); if (!n) fail(`Error response from daemon: network ${rest[0]} not found`);
      const c = eng.ctr(rest[1]);
      if (sub === 'connect') { if (c.networks[n.name]) fail(`Error response from daemon: endpoint with name ${c.name} already exists in network ${n.name}`); c.networks[n.name] = { ip: o.ip || eng.ipFor(n), aliases: o.alias || [] }; }
      else { if (!c.networks[n.name]) fail(`Error response from daemon: container ${c.id} is not connected to network ${n.name}`); delete c.networks[n.name]; }
      return { out: '' };
    }
    if (sub === 'prune') {
      const nets = Object.values(eng.networks).filter((n) => !n.builtin && !eng.containers.some((c) => c.networks[n.name]));
      nets.forEach((n) => delete eng.networks[n.name]);
      return { out: (r.includes('-f') ? '' : 'WARNING! This will remove all custom networks not used by at least one container.\nAre you sure you want to continue? [y/N] y\n') + (nets.length ? 'Deleted Networks:\n' + nets.map((n) => n.name + '\n').join('') : '') };
    }
    fail(`docker: unknown command: docker network ${sub}\n\nRun 'docker network --help' for more information`);
    return {};
  }

  function volume(eng, a) {
    const sub = a[0]; const r = a.slice(1);
    if (!sub || sub === '--help') return { out: USAGE.volume };
    const inUse = () => new Set(eng.containers.flatMap((c) => c.mounts.filter((m) => m.type === 'volume').map((m) => m.source)));
    if (sub === 'ls' || sub === 'list') {
      const { o } = getopts(r, 'q|quiet f|filter=* format=', 'volume ls');
      let list = Object.values(eng.volumes).sort((x, y) => x.name.localeCompare(y.name));
      for (const f of o.filter || []) if (f === 'dangling=true') { const u = inUse(); list = list.filter((v) => !u.has(v.name)); }
      if (o.quiet) return { out: list.map((v) => v.name + '\n').join('') };
      return { out: table(['DRIVER', 'VOLUME NAME'], list.map((v) => ['local', v.name])) };
    }
    if (sub === 'create') {
      const { o, rest } = getopts(r, 'd|driver= label=* o|opt=* name=', 'volume create');
      const name = rest[0] || o.name || hex64('vol:' + eng.n++);
      eng.volume(name, labelsOf(o.label));
      return { out: name + '\n' };
    }
    if (sub === 'rm' || sub === 'remove') {
      const { o, rest } = getopts(r, 'f|force', 'volume rm');
      let out = ''; let err = ''; const u = inUse();
      for (const n of rest) {
        if (!eng.volumes[n]) { err += `Error response from daemon: get ${n}: no such volume\n`; continue; }
        if (u.has(n)) { const c = eng.containers.find((x) => x.mounts.some((m) => m.source === n)); err += `Error response from daemon: remove ${n}: volume is in use - [${c.id}]\n`; continue; }
        delete eng.volumes[n]; out += n + '\n';
      }
      void o;
      return { out, err };
    }
    if (sub === 'inspect') return inspect(eng, r, 'volume');
    if (sub === 'prune') {
      const { o } = getopts(r, 'a|all f|force filter=*', 'volume prune');
      const u = inUse();
      const gone = Object.keys(eng.volumes).filter((n) => !u.has(n) && (o.all || /^[0-9a-f]{64}$/.test(n)));
      const size = gone.reduce((x, n) => x + bytes(eng.volumes[n].node), 0);
      gone.forEach((n) => delete eng.volumes[n]);
      return { out: (o.force ? '' : `WARNING! This will remove ${o.all ? 'all local volumes not used by at least one container' : 'anonymous local volumes not used by at least one container'}.\nAre you sure you want to continue? [y/N] y\n`) + (gone.length ? 'Deleted Volumes:\n' + gone.map((n) => n + '\n').join('') + '\n' : '') + `Total reclaimed space: ${fmtSize(size)}\n` };
    }
    fail(`docker: unknown command: docker volume ${sub}\n\nRun 'docker volume --help' for more information`);
    return {};
  }

  Shell.addCommand('docker', function (args, stdin) {
    const eng = engine(this);
    try {
      const r = dispatch(eng, this, args, stdin) || {};
      if (r.err === ' ') r.err = '';
      return r;
    } catch (e) {
      if (e instanceof DockerError) return { err: e.message.replace(/\n?$/, '\n') };
      throw e;
    }
  });
  Shell.addCommand('docker-compose', function (args, stdin) { return COMMANDS_DOCKER.call(this, ['compose'].concat(args), stdin); });
  const COMMANDS_DOCKER = function (args, stdin) { return Shell.prototype.exec.call(this, 'docker', args, stdin); };
  Shell.addCommand('curl', function (args) { return curl(this, args); });

  /** For the course UI: a plain summary of what Docker has. */
  function summary(sh) {
    const eng = sh.docker;
    if (!eng) return { containers: [], images: [], volumes: [], networks: [], inside: null };
    return {
      containers: eng.containers.slice().reverse().map((c) => ({ name: c.name, image: imageName(eng, c), state: c.state, status: status(eng, c), ports: c.state === 'running' ? c.ports.map((p) => `${p.host}→${p.ctr}`).join(', ') : '' })),
      images: eng.images.slice().sort((x, y) => (y.built || y.pulledAt || 0) - (x.built || x.pulledAt || 0)).map((i) => ({ name: i.tags.length ? i.tags.map((t) => t.replace(/:latest$/, '')).join(', ') : '<none> ' + short(i.id), size: fmtSize(i.size) })),
      volumes: Object.keys(eng.volumes).map((v) => (/^[0-9a-f]{64}$/.test(v) ? short(v) + '…' : v)),
      networks: Object.values(eng.networks).filter((n) => !n.builtin).map((n) => n.name),
      inside: sh.inside ? sh.inside.ctr.name : null
    };
  }

  root.OpenVim = Object.assign(root.OpenVim || {}, { Docker: { engine, summary, parseDockerfile, goTemplate, parseRef, HUB, fmtSize } });
})(typeof window !== 'undefined' ? window : globalThis);
