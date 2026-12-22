// Tests for the pretend Docker: node tools/docker-tests.js
const path = require('path'), fs = require('fs');
const dir = path.join(__dirname, '..', 'public', 'assets');
const load = (name) => require(path.join(dir, fs.readdirSync(dir).find((f) => new RegExp(`^${name}\\.([0-9a-f]{8}\\.)?js$`).test(f))));
load('shell'); load('yaml'); load('docker');
const { Shell, Docker } = globalThis.OpenVim;
const files = () => ({
  site: { 'index.html': '<h1>Mine</h1>\n' },
  app: {
    'server.js': "const http = require('http');\nhttp.createServer((req, res) => res.end('hi from app')).listen(3000, () => console.log('ready'));\n",
    Dockerfile: 'FROM node:22-alpine\nWORKDIR /app\nCOPY server.js .\nENV MODE=prod\nEXPOSE 3000\nCMD ["node", "server.js"]\n',
    'compose.yaml': 'services:\n  web:\n    build: .\n    ports:\n      - "${PORT:-3000}:3000"\n  cache:\n    image: redis\n'
  }
});
let pass = 0, fail = 0;
const t = (name, setup, line, test) => {
  const sh = new Shell({ files: files() }); setup.forEach((l) => sh.run(l)); const r = sh.run(line);
  let ok = false; try { ok = test(r, Docker.engine(sh), sh); } catch (e) { ok = false; console.log(e); }
  if (ok) pass++; else { fail++; console.log('FAIL', name, JSON.stringify({ out: r.out.slice(0, 600), err: r.err })); }
};
const ctr = (eng, n) => eng.containers.find((c) => c.name === n);

t('run pulls and prints hello', [], 'docker run hello-world', (r, eng) => /Unable to find image 'hello-world:latest' locally/.test(r.out) && /Hello from Docker!/.test(r.out) && eng.containers[0].state === 'exited');
t('run a command', [], 'docker run alpine echo hi', (r) => r.out.endsWith('hi\n'));
t('unknown image', [], 'docker run nosuch', (r) => /pull access denied for nosuch/.test(r.err));
t('unknown tag', [], 'docker pull nginx:0.1', (r) => /manifest for nginx:0.1 not found/.test(r.err));
t('unknown flag', [], 'docker run --nope alpine', (r) => r.err.startsWith('unknown flag: --nope'));
t('-d prints the id', [], 'docker run -d nginx', (r) => /^[0-9a-f]{64}\n$/.test(r.out.split('\n').slice(-2).join('\n')));
t('ps shows ports', ['docker run -d --name web -p 8080:80 nginx'], 'docker ps', (r) => /0\.0\.0\.0:8080->80\/tcp\s+web/.test(r.out));
t('ps hides stopped', ['docker run alpine true'], 'docker ps -q', (r) => r.out === '');
t('ps -a filter', ['docker run alpine true', 'docker run -d --name w nginx'], 'docker ps -a -f status=exited --format "{{.Image}}"', (r) => r.out === 'alpine\n');
t('name clash', ['docker run -d --name w nginx'], 'docker run -d --name w nginx', (r) => /Conflict. The container name "\/w" is already in use/.test(r.err));
t('port clash', ['docker run -d -p 8080:80 nginx'], 'docker run -d -p 8080:80 nginx', (r) => /port is already allocated/.test(r.err));
t('curl published port', ['docker run -d -p 8080:80 nginx'], 'curl localhost:8080', (r) => /Welcome to nginx!/.test(r.out));
t('curl unpublished fails', ['docker run -d nginx'], 'curl localhost:80', (r) => /Failed to connect/.test(r.err));
t('attached server stops', [], 'docker run -p 8080:80 nginx', (r, eng) => /Ctrl\+C/.test(r.out) && eng.containers[0].state === 'exited');
t('bind mount is live', ['docker run -d -p 8080:80 -v ~/site:/usr/share/nginx/html nginx', 'echo more >> site/index.html'], 'curl localhost:8080', (r) => r.out === '<h1>Mine</h1>\nmore\n');
t('volume outlives container', ['docker run --rm -v v1:/d alpine sh -c "echo kept > /d/f"'], 'docker run --rm -v v1:/d alpine cat /d/f', (r) => r.out === 'kept\n');
t('new volume copies image files', ['docker run -d --name w -v html:/usr/share/nginx/html nginx'], 'docker run --rm -v html:/x alpine ls /x', (r) => r.out.includes('index.html'));
t('stop, start, rm', ['docker run -d --name w nginx', 'docker stop w', 'docker start w'], 'docker rm w', (r) => /container is running/.test(r.err));
t('rm -f', ['docker run -d --name w nginx'], 'docker rm -f w', (r, eng) => r.out === 'w\n' && !eng.containers.length);
t('stop exit code for node is 137', ['docker build -t app app', 'docker run -d --name a app', 'docker stop a'], 'docker ps -a', (r) => /Exited \(137\)/.test(r.out));
t('logs', ['docker run -d --name w -p 8080:80 nginx', 'curl localhost:8080'], 'docker logs --tail 1 w', (r) => /"GET \/ HTTP\/1.1" 200/.test(r.out) && r.out.split('\n').length === 2);
t('exec ls', ['docker run -d --name w nginx'], 'docker exec w ls /usr/share/nginx/html', (r) => r.out === '50x.html  index.html\n');
t('exec on stopped', ['docker run --name a alpine true'], 'docker exec a ls', (r) => /is not running/.test(r.err));
t('exec -it enters, exit leaves', ['docker run -d --name w nginx', 'docker exec -it w bash', 'cd /etc'], 'exit', (r, eng, sh) => !sh.inside && ctr(eng, 'w').state === 'running');
t('inside runs in the container', ['docker run -d --name w nginx', 'docker exec -it w sh'], 'cat /etc/os-release', (r, eng, sh) => /Debian/.test(r.out) && !!sh.inside);
t('run -it then exit stops it', ['docker run -it --name box alpine'], 'exit 2', (r, eng) => ctr(eng, 'box').state === 'exited' && ctr(eng, 'box').exitCode === 2);
t('alpine has no bash', [], 'docker run --rm alpine bash', (r) => /executable file not found/.test(r.err));
t('env from -e', [], 'docker run --rm -e A=1 alpine env', (r) => /\nA=1\n/.test(r.out));
t('postgres needs a password', ['docker run -d --name db postgres'], 'docker logs db', (r, eng) => /POSTGRES_PASSWORD/.test(r.out) && ctr(eng, 'db').exitCode === 1);
t('workdir', [], 'docker run --rm -w /srv alpine pwd', (r) => r.out.endsWith('\n/srv\n'));
t('read-only', [], 'docker run --rm --read-only alpine touch /x', (r) => /Read-only file system/.test(r.err));
t('cap-drop NET_RAW blocks ping', [], 'docker run --rm --cap-drop NET_RAW alpine ping -c 1 localhost', (r) => /permission denied/.test(r.err));
t('names resolve on user networks', ['docker network create n', 'docker run -d --name api --network n nginx'], 'docker run --rm --network n alpine ping -c 1 api', (r) => /1 packets received/.test(r.out));
t('not on the default bridge', ['docker run -d --name api nginx'], 'docker run --rm alpine ping -c 1 api', (r) => /bad address 'api'/.test(r.err));
t('network rm with users', ['docker network create n', 'docker run -d --network n nginx'], 'docker network rm n', (r) => /active endpoints/.test(r.err));
t('build', [], 'docker build -t app app', (r, eng) => /naming to docker.io\/library\/app:latest/.test(r.out) && eng.findImage('app').config.env.MODE === 'prod');
t('build cache', ['docker build -t app app'], 'docker build -t app app', (r) => /CACHED \[3\/3\] COPY server.js \./.test(r.out));
t('build cache busts on change', ['docker build -t app app', 'echo "//x" >> app/server.js'], 'docker build -t app app', (r) => /=> \[3\/3\] COPY/.test(r.out) && !/CACHED \[3/.test(r.out));
t('old image becomes dangling', ['docker build -t app app', 'echo "//x" >> app/server.js', 'docker build -t app app'], 'docker images', (r) => /<none>\s+<none>/.test(r.out));
t('failing RUN', ['echo "RUN false" >> app/Dockerfile'], 'docker build -t app app', (r) => /did not complete successfully: exit code: 1/.test(r.err));
t('built app serves', ['docker build -t app app', 'docker run -d -p 3000:3000 app'], 'curl localhost:3000', (r) => r.out === 'hi from app');
t('app logs', ['docker build -t app app', 'docker run -d --name a app'], 'docker logs a', (r) => r.out === 'ready\n');
t('missing module', ['echo "require(\'express\')" >> app/server.js', 'docker build -t app app'], 'docker run app', (r) => /Cannot find module 'express'/.test(r.err));
t('tag and rmi', ['docker pull alpine', 'docker tag alpine mine:1'], 'docker rmi mine:1', (r, eng) => r.out === 'Untagged: mine:1\n' && !!eng.findImage('alpine'));
t('rmi in use', ['docker run alpine true'], 'docker rmi alpine', (r) => /must force/.test(r.err));
t('push needs login', ['docker pull alpine', 'docker tag alpine ada/a'], 'docker push ada/a', (r) => /denied/.test(r.err));
t('push and pull back', ['docker login', 'docker pull alpine', 'docker tag alpine ada/a:1', 'docker push ada/a:1', 'docker rmi ada/a:1 alpine'], 'docker pull ada/a:1', (r, eng) => !!eng.findImage('ada/a:1'));
t('inspect format range', ['docker network create n', 'docker run -d --name w --network n nginx'], 'docker inspect -f "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}" w', (r) => /^172\.\d+\.0\.2\n$/.test(r.out));
t('inspect json', ['docker run -d --name w nginx'], 'docker inspect w', (r) => JSON.parse(r.out)[0].State.Running === true);
t('$(...) substitution', ['docker run -d nginx', 'docker run -d nginx'], 'docker stop $(docker ps -q)', (r, eng) => eng.containers.every((c) => c.state === 'exited'));
t('diff', ['docker run --name b alpine touch /root/x'], 'docker diff b', (r) => r.out === 'C /root\nA /root/x\n');
t('cp out', ['docker run --name b alpine sh -c "echo hi > /f"'], 'docker cp b:/f got.txt', (r, eng, sh) => sh.read('got.txt') === 'hi\n');
t('commit', ['docker run --name b alpine sh -c "echo hi > /f"', 'docker commit b snap'], 'docker run --rm snap cat /f', (r) => r.out === 'hi\n');
t('save and load', ['docker pull alpine', 'docker save -o a.tar alpine', 'docker rmi alpine'], 'docker load -i a.tar', (r) => r.out === 'Loaded image: alpine:latest\n');
t('export refuses a terminal', ['docker run --name b alpine true'], 'docker export b', (r) => /cowardly refusing/.test(r.err));
t('stats limit', ['docker run -d --name w -m 256m nginx'], 'docker stats --no-stream', (r) => /256\.00MiB/.test(r.out));
t('system prune', ['docker run alpine true', 'docker pull nginx'], 'docker system prune -a -f', (r, eng) => !eng.containers.length && !eng.images.length);
t('compose up', ['cd app'], 'docker compose up -d', (r, eng) => /Container app-web-1\s+Started/.test(r.out) && eng.containers.every((c) => c.state === 'running') && !!eng.networks.app_default);
t('compose .env', ['cd app', 'echo PORT=4000 > .env', 'docker compose up -d'], 'curl localhost:4000', (r) => r.out === 'hi from app');
t('compose service names', ['cd app', 'docker compose up -d'], 'docker compose exec web ping -c 1 cache', (r) => /1 packets received/.test(r.out));
t('compose up again is a no-op', ['cd app', 'docker compose up -d'], 'docker compose up -d', (r) => /app-web-1\s+Running/.test(r.out));
t('compose down', ['cd app', 'docker compose up -d'], 'docker compose down', (r, eng) => !eng.containers.length && !eng.networks.app_default);
t('compose without a file', [], 'docker compose up -d', (r) => /no configuration file provided/.test(r.err));
t('help', [], 'docker', (r) => /Common Commands:/.test(r.out));
t('no docker inside', ['docker run -d --name w nginx'], 'docker exec w docker ps', (r) => /exec: "docker": executable file not found/.test(r.err));
console.log(`${pass}/${pass + fail} Docker tests passed`);
process.exit(fail ? 1 : 0);
