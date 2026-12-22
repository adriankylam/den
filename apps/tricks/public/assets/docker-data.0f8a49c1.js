/*!
 * Docker course content: lessons and the cheat sheet.
 *
 * Each task gets a fresh pretend computer (files from the lesson's `files`),
 * with the lesson's `images` already downloaded and its `setup` commands run
 * (or the task's own `setup`). A task is done when `check(eng, sh)` is true,
 * where eng is the pretend Docker engine. `answer` is one way to do it, one
 * command per line, played by tools/check-lessons.js. Lessons with `keep`
 * carry one computer through all their tasks.
 */
(function (root) {
  'use strict';

  /** Did the last line run `docker <words...>`? Management forms count too (docker container ls = docker ps). */
  const ALIASES = { ps: [['container', 'ls'], ['container', 'list'], ['container', 'ps']], images: [['image', 'ls'], ['image', 'list']], rmi: [['image', 'rm']], logs: [['container', 'logs']], history: [['image', 'history']], df: [['system', 'df']] };
  function ran(sh, sub, flag) {
    if (!sh.last) return false;
    return sh.last.cmds.some((c) => {
      if (c[0] !== 'docker') return false;
      const hit = c[1] === sub || (ALIASES[sub] || []).some((a) => c[1] === a[0] && c[2] === a[1]) || (sub.includes(' ') && c.slice(1, 1 + sub.split(' ').length).join(' ') === sub);
      return hit && (!flag || c.some((w) => flag.test(w)));
    });
  }
  const out = (sh) => (sh.last ? sh.last.out : '');
  const err = (sh) => (sh.last ? sh.last.err : '');
  const ctr = (eng, name) => eng.containers.find((c) => c.name === name);
  const up = (eng, name) => { const c = ctr(eng, name); return !!c && c.state === 'running'; };
  const img = (eng, ref) => eng.findImage(ref, true);
  const fileIn = (c, path) => (c ? c.sh.read(path) : null);

  const HELLO = () => ({
    hello: {
      'server.js': "const http = require('http');\nconst PORT = 3000;\n\nhttp.createServer((req, res) => {\n  res.end('Hello from a container!\\n');\n}).listen(PORT, () => console.log(`Listening on port ${PORT}`));\n",
      'package.json': '{\n  "name": "hello",\n  "version": "1.0.0",\n  "scripts": { "start": "node server.js" }\n}\n',
      Dockerfile: 'FROM node:22-alpine\nWORKDIR /app\nCOPY . .\nCMD ["node", "server.js"]\n',
      '.dockerignore': 'node_modules\n'
    }
  });
  const SHOP = () => ({
    shop: {
      'server.js': "const express = require('express');\nconst app = express();\n\napp.get('/', (req, res) => res.send('Welcome to the shop\\n'));\napp.listen(3000, () => console.log('Shop open on port 3000'));\n",
      'package.json': '{\n  "name": "shop",\n  "version": "1.0.0",\n  "dependencies": { "express": "^4.21.0" }\n}\n',
      Dockerfile: '# Copies everything, then installs: any change re-runs npm install.\nFROM node:22-alpine\nWORKDIR /app\nCOPY . .\nRUN npm install\nCMD ["node", "server.js"]\n',
      'Dockerfile.better': '# Installs first, then copies the code: code changes reuse the cached install.\nFROM node:22-alpine\nWORKDIR /app\nCOPY package.json .\nRUN npm install\nCOPY . .\nCMD ["node", "server.js"]\n',
      '.dockerignore': 'node_modules\nDockerfile*\n'
    }
  });
  const SITE = () => ({ site: { 'index.html': '<h1>My site</h1>\n' } });
  const STACK = () => ({
    stack: {
      'compose.yaml': '# A website and a cache, started together.\nservices:\n  web:\n    image: nginx\n    ports:\n      - "8080:80"\n    depends_on:\n      - cache\n  cache:\n    image: redis\n    volumes:\n      - cache-data:/data\n\nvolumes:\n  cache-data:\n'
    }
  });

  const lessons = [
    {
      id: 'docker-intro',
      title: 'Images and containers',
      syntax: ['docker run hello-world', 'docker images', 'docker ps -a'],
      body: `
        <p><strong>Docker</strong> runs programs in <strong>containers</strong>: small, sealed-off spaces with their own files, so a program brings everything it needs and runs the same on every computer.</p>
        <p>A container starts from an <strong>image</strong>, a read-only template holding a program and its files. You download images from a <strong>registry</strong> such as Docker Hub. One image can start many containers, the way one recipe makes many cakes.</p>
        <p>This is a pretend computer with a pretend Docker, so nothing is downloaded for real. The panel beside the terminal shows your containers and images as they change.</p>`,
      setup: [],
      tasks: [
        { prompt: 'Run the <code>hello-world</code> image. Docker downloads it first because you don\'t have it yet.', want: 'A hello-world container ran and printed "Hello from Docker!".', check: (eng) => eng.containers.some((c) => /^hello-world/.test(c.imageRef) && c.state === 'exited' && c.exitCode === 0), answer: 'docker run hello-world' },
        { prompt: 'List the images on this computer.', setup: ['docker pull hello-world'], want: 'A table of images with hello-world in it.', check: (eng, sh) => ran(sh, 'images'), answer: 'docker images' },
        { prompt: 'The container finished, so <code>docker ps</code> alone won\'t show it. List <em>all</em> containers, stopped ones too.', setup: ['docker run hello-world'], want: 'The hello-world container, with status Exited (0).', check: (eng, sh) => ran(sh, 'ps', /^(-a|--all|-\w*a\w*)$/), answer: 'docker ps -a' }
      ]
    },
    {
      id: 'docker-run',
      title: 'Running commands in containers',
      syntax: ['docker run image command', '--name', '--rm'],
      images: ['alpine', 'ubuntu'],
      body: `
        <p>Put a command after the image name and the container runs that instead of its usual program, then stops: <code>docker run alpine ls /</code>. <code>alpine</code> and <code>ubuntu</code> are small Linux systems that are handy for this.</p>
        <p>Docker gives every container a random name like <code>happy_curie</code>. Choose your own with <code>--name</code>. Stopped containers hang around until you remove them; add <code>--rm</code> to remove one as soon as it exits.</p>`,
      setup: [],
      tasks: [
        { prompt: 'Run <code>echo Hello from a container</code> in an <code>alpine</code> container.', want: 'Hello from a container', check: (eng, sh) => ran(sh, 'run') && /Hello from a container/.test(out(sh)), answer: 'docker run alpine echo Hello from a container' },
        { prompt: 'Which Linux is in the <code>ubuntu</code> image? Run <code>cat /etc/os-release</code> in it.', want: 'Lines describing Ubuntu 24.04.', check: (eng, sh) => ran(sh, 'run') && /Ubuntu/.test(out(sh)), answer: 'docker run ubuntu cat /etc/os-release' },
        { prompt: 'Run <code>hostname</code> in alpine, naming the container <code>greeter</code>.', want: 'A container called greeter in docker ps -a.', check: (eng) => { const c = ctr(eng, 'greeter'); return !!c && /alpine/.test(c.imageRef); }, answer: 'docker run --name greeter alpine hostname' },
        { prompt: 'Run <code>date</code> in alpine with <code>--rm</code>, so nothing is left behind.', want: 'The date is printed and no container is left.', check: (eng, sh) => ran(sh, 'run', /^--rm$/) && !!out(sh) && eng.containers.length === 0, answer: 'docker run --rm alpine date' }
      ]
    },
    {
      id: 'docker-detach',
      title: 'Background containers and ports',
      syntax: ['docker run -d', '-p 8080:80', 'docker ps', 'curl localhost:8080'],
      images: ['nginx'],
      keep: true,
      body: `
        <p>Servers keep running, so start them in the background with <code>-d</code> (detached). Docker prints the new container's ID and gives you the prompt back. <code>docker ps</code> lists running containers.</p>
        <p>A container has its own network, so a web server listening on port 80 inside it can't be reached from your computer yet. <strong>Publish</strong> the port with <code>-p host:container</code>: <code>-p 8080:80</code> sends your port 8080 to the container's port 80.</p>
        <p><code>nginx</code> is a popular web server. <code>curl</code> fetches a web page in the terminal.</p>`,
      setup: [],
      tasks: [
        { prompt: 'Start <code>nginx</code> in the background, named <code>web</code>.', want: 'web is Up in docker ps.', check: (eng) => up(eng, 'web'), answer: 'docker run -d --name web nginx' },
        { prompt: 'web isn\'t reachable from outside. Start a second nginx named <code>site</code> that publishes your port <code>8080</code> to its port <code>80</code>.', want: 'site shows 0.0.0.0:8080->80/tcp.', check: (eng) => { const c = ctr(eng, 'site'); return up(eng, 'site') && c.ports.some((p) => p.host === 8080 && p.ctr === 80); }, answer: 'docker run -d --name site -p 8080:80 nginx' },
        { prompt: 'Fetch the page: <code>curl localhost:8080</code>.', want: 'The "Welcome to nginx!" page.', check: (eng, sh) => /Welcome to nginx/.test(out(sh)), answer: 'curl localhost:8080' },
        { prompt: 'List the running containers and compare the PORTS column of web and site.', want: 'Two nginx containers; only site has a published port.', check: (eng, sh) => ran(sh, 'ps'), answer: 'docker ps' }
      ]
    },
    {
      id: 'docker-lifecycle',
      title: 'Stop, start and remove',
      syntax: ['docker stop', 'docker start', 'docker restart', 'docker rm -f'],
      images: ['nginx'],
      keep: true,
      body: `
        <p>A container is <strong>created</strong>, then <strong>running</strong>, then <strong>exited</strong> when its program ends or you stop it. A stopped container keeps its files, and you can start it again.</p>
        <p><code>docker stop</code> asks the program to finish (and forces it after 10 seconds). <code>docker start</code> starts it again, <code>docker restart</code> does both. <code>docker rm</code> deletes a stopped container; <code>docker rm -f</code> stops and deletes in one go.</p>
        <p>You can use a container's name or the first few characters of its ID.</p>`,
      setup: ['docker run -d --name web -p 8080:80 nginx'],
      tasks: [
        { prompt: 'Stop <code>web</code>.', want: 'web shows Exited.', check: (eng) => ctr(eng, 'web') && ctr(eng, 'web').state === 'exited', answer: 'docker stop web' },
        { prompt: 'List all containers to see web stopped.', want: 'web with status Exited (0).', check: (eng, sh) => ran(sh, 'ps', /^(-a|--all|-\w*a\w*)$/), answer: 'docker ps -a' },
        { prompt: 'Start web again.', want: 'web is Up.', check: (eng) => up(eng, 'web'), answer: 'docker start web' },
        { prompt: 'Restart web.', want: 'web is Up again.', check: (eng, sh) => ran(sh, 'restart') && up(eng, 'web'), answer: 'docker restart web' },
        { prompt: 'Delete web while it\'s still running.', want: 'web is gone from docker ps -a.', check: (eng) => !ctr(eng, 'web'), answer: 'docker rm -f web' }
      ]
    },
    {
      id: 'docker-exec',
      title: 'Logs and looking inside',
      syntax: ['docker logs', 'docker exec name command', 'docker exec -it name sh', 'exit'],
      images: ['nginx'],
      keep: true,
      body: `
        <p>Whatever a container prints goes to its <strong>logs</strong>: <code>docker logs web</code>. For nginx that includes a line for every page it serves.</p>
        <p><code>docker exec</code> runs another command in a running container: <code>docker exec web ls /</code>. With <code>-it</code> (interactive, with a terminal) and a shell, you step inside and type commands there. The prompt changes to show you're in the container. Type <code>exit</code> to come back.</p>`,
      setup: ['docker run -d --name web -p 8080:80 nginx', 'curl localhost:8080'],
      tasks: [
        { prompt: 'Read web\'s logs.', want: 'nginx start-up lines and one GET request.', check: (eng, sh) => ran(sh, 'logs'), answer: 'docker logs web' },
        { prompt: 'List the files in <code>/usr/share/nginx/html</code> inside web, with <code>docker exec</code>.', want: '50x.html  index.html', check: (eng, sh) => ran(sh, 'exec') && /index\.html/.test(out(sh)), answer: 'docker exec web ls /usr/share/nginx/html' },
        { prompt: 'Open a shell inside web: <code>docker exec -it web sh</code>.', want: 'The prompt changes to the container\'s.', check: (eng, sh) => !!sh.inside && sh.inside.ctr.name === 'web', answer: 'docker exec -it web sh' },
        { prompt: 'You\'re inside. Replace the home page: <code>echo \'&lt;h1&gt;Hello from inside&lt;/h1&gt;\' &gt; /usr/share/nginx/html/index.html</code>', want: 'The file inside web now says Hello from inside.', check: (eng) => /Hello from inside/.test(fileIn(ctr(eng, 'web'), '/usr/share/nginx/html/index.html') || ''), answer: "echo '<h1>Hello from inside</h1>' > /usr/share/nginx/html/index.html" },
        { prompt: 'Leave the container.', want: 'Your usual prompt is back.', check: (eng, sh) => !sh.inside && !!sh.last && sh.last.cmds.some((c) => c[0] === 'exit'), answer: 'exit' },
        { prompt: 'Fetch the page again from your computer.', want: '<h1>Hello from inside</h1>', check: (eng, sh) => /Hello from inside/.test(out(sh)), answer: 'curl localhost:8080' }
      ]
    },
    {
      id: 'docker-env',
      title: 'Environment variables',
      syntax: ['-e NAME=value', '--env-file file', 'docker exec name env'],
      images: ['postgres'],
      keep: true,
      body: `
        <p>Images are set up with <strong>environment variables</strong>: <code>-e NAME=value</code> on <code>docker run</code>. Many official images need some before they'll start. The PostgreSQL database, for example, refuses to run without a password.</p>
        <p>When a container stops straight away, <code>docker logs</code> usually says why. Fix it by removing the container and running it again with the right settings. (Settings like <code>-e</code> can't be changed on an existing container.)</p>`,
      setup: ['docker run -d --name db postgres'],
      tasks: [
        { prompt: 'A database container called <code>db</code> stopped as soon as it started. Read its logs to find out why.', want: 'An error saying POSTGRES_PASSWORD must be set.', check: (eng, sh) => ran(sh, 'logs') && /POSTGRES_PASSWORD/.test(out(sh)), answer: 'docker logs db' },
        { prompt: 'Remove the broken <code>db</code>.', want: 'db is gone.', check: (eng) => !ctr(eng, 'db'), answer: 'docker rm db' },
        { prompt: 'Start <code>postgres</code> again in the background as <code>db</code>, with <code>-e POSTGRES_PASSWORD=secret</code>.', want: 'db stays Up.', check: (eng) => up(eng, 'db') && ctr(eng, 'db').env.POSTGRES_PASSWORD === 'secret', answer: 'docker run -d --name db -e POSTGRES_PASSWORD=secret postgres' },
        { prompt: 'Print db\'s environment with <code>docker exec db env</code>.', want: 'A list including POSTGRES_PASSWORD=secret.', check: (eng, sh) => /POSTGRES_PASSWORD=secret/.test(out(sh)), answer: 'docker exec db env' }
      ]
    },
    {
      id: 'docker-images',
      title: 'Images and tags',
      syntax: ['docker pull image:tag', 'docker tag', 'docker rmi', 'docker history'],
      keep: true,
      body: `
        <p>An image name has a <strong>tag</strong> after a colon, usually a version: <code>node:22</code>, <code>node:22-alpine</code>. Leave it off and you get <code>:latest</code>. <code>-alpine</code> and <code>-slim</code> tags are much smaller builds of the same program.</p>
        <p><code>docker pull</code> downloads without running. <code>docker tag</code> gives an image another name; both names point at the same image ID. <code>docker rmi</code> removes a name, and the image itself once no names are left.</p>
        <p>Images are built in <strong>layers</strong>, one per build step. <code>docker history</code> lists them.</p>`,
      setup: [],
      tasks: [
        { prompt: 'Download <code>node:22-alpine</code> without running it.', want: 'node:22-alpine in docker images.', check: (eng) => !!img(eng, 'node:22-alpine'), answer: 'docker pull node:22-alpine' },
        { prompt: 'Tag it as <code>mynode:1.0</code>.', want: 'mynode:1.0 points at the same image.', check: (eng) => !!img(eng, 'mynode:1.0') && img(eng, 'mynode:1.0') === img(eng, 'node:22-alpine'), answer: 'docker tag node:22-alpine mynode:1.0' },
        { prompt: 'List your images. Both names have the same IMAGE ID.', want: 'Two rows with one IMAGE ID.', check: (eng, sh) => ran(sh, 'images'), answer: 'docker images' },
        { prompt: 'Remove the name <code>mynode:1.0</code>.', want: 'Untagged: mynode:1.0 (the image stays as node:22-alpine).', check: (eng) => !img(eng, 'mynode:1.0') && !!img(eng, 'node:22-alpine'), answer: 'docker rmi mynode:1.0' },
        { prompt: 'Show the layers of <code>node:22-alpine</code>.', want: 'A list of layers, newest first.', check: (eng, sh) => ran(sh, 'history'), answer: 'docker history node:22-alpine' }
      ]
    },
    {
      id: 'dockerfile',
      title: 'Building an image',
      syntax: ['FROM', 'WORKDIR', 'COPY', 'CMD', 'docker build -t name .'],
      images: ['node:22-alpine'],
      files: HELLO,
      cwd: '~/hello',
      keep: true,
      body: `
        <p>To package your own program, write a <strong>Dockerfile</strong>: a list of steps that builds an image. The common ones:</p>
        <ul>
          <li><code>FROM node:22-alpine</code>: start from an existing image.</li>
          <li><code>WORKDIR /app</code>: the folder the next steps (and the container) work in.</li>
          <li><code>COPY . .</code>: copy files from your folder into the image.</li>
          <li><code>RUN npm install</code>: run a command while building.</li>
          <li><code>CMD ["node", "server.js"]</code>: what a container runs when it starts.</li>
          <li><code>EXPOSE 3000</code>: notes which port the program listens on.</li>
        </ul>
        <p><code>docker build -t hello .</code> builds the Dockerfile in the current folder (the <code>.</code>) and names the image <code>hello</code>. <code>~/hello</code> has a tiny Node.js web server and a Dockerfile ready.</p>`,
      setup: [],
      tasks: [
        { prompt: 'Read the Dockerfile.', want: 'Four lines, starting with FROM.', check: (eng, sh) => !!sh.last && sh.last.cmds.some((c) => c[0] === 'cat' && c.includes('Dockerfile')), answer: 'cat Dockerfile' },
        { prompt: 'Build it into an image called <code>hello</code>.', want: 'The build finishes and hello is in docker images.', check: (eng) => !!img(eng, 'hello'), answer: 'docker build -t hello .' },
        { prompt: 'Run <code>hello</code> in the background, publishing port <code>3000</code> to <code>3000</code>.', want: 'A hello container is Up with 0.0.0.0:3000->3000/tcp.', check: (eng) => eng.containers.some((c) => c.state === 'running' && /^hello/.test(c.imageRef) && c.ports.some((p) => p.host === 3000 && p.ctr === 3000)), answer: 'docker run -d -p 3000:3000 hello' },
        { prompt: 'Fetch <code>localhost:3000</code>.', want: 'Hello from a container!', check: (eng, sh) => /Hello from a container/.test(out(sh)), answer: 'curl localhost:3000' },
        { prompt: 'Add <code>EXPOSE 3000</code> to the Dockerfile with <code>echo \'EXPOSE 3000\' &gt;&gt; Dockerfile</code>, then build <code>hello</code> again.', want: 'The new hello image lists 3000/tcp as exposed.', check: (eng) => !!img(eng, 'hello') && img(eng, 'hello').config.expose.includes('3000/tcp'), answer: "echo 'EXPOSE 3000' >> Dockerfile\ndocker build -t hello ." }
      ]
    },
    {
      id: 'docker-cache',
      title: 'Layers and the build cache',
      syntax: ['CACHED', 'COPY package.json .', 'docker build -f file', '.dockerignore'],
      images: ['node:22-alpine'],
      files: SHOP,
      cwd: '~/shop',
      keep: true,
      body: `
        <p>Each Dockerfile step makes a layer, and Docker <strong>caches</strong> layers. On the next build it reuses every step up to the first one whose inputs changed (shown as <code>CACHED</code>), then runs the rest again.</p>
        <p>So order matters. Copy the files that rarely change and install dependencies first, then copy the code you edit all the time. That way a code change doesn't repeat a slow <code>npm install</code>.</p>
        <p>A <code>.dockerignore</code> file lists files to keep out of <code>COPY</code>, like <code>node_modules</code>. <code>~/shop</code> has an Express app with two Dockerfiles; it's been built once already as <code>shop</code>.</p>`,
      setup: ['docker build -t shop .'],
      tasks: [
        { prompt: 'Change the code (<code>echo \'// tweak\' &gt;&gt; server.js</code>), then build <code>shop</code> again. Notice that <code>npm install</code> runs again.', want: 'A rebuilt shop image with the tweak; RUN npm install isn\'t CACHED.', check: (eng) => /tweak/.test(((img(eng, 'shop') || {}).fs || { app: {} }).app['server.js'] || ''), answer: "echo '// tweak' >> server.js\ndocker build -t shop ." },
        { prompt: 'Compare the two Dockerfiles: <code>cat Dockerfile.better</code>.', want: 'It copies package.json and installs before copying the rest.', check: (eng, sh) => !!sh.last && sh.last.cmds.some((c) => c[0] === 'cat' && c.includes('Dockerfile.better')), answer: 'cat Dockerfile.better' },
        { prompt: 'Build <code>shop</code> from it: <code>docker build -t shop -f Dockerfile.better .</code>', want: 'shop is built from the better Dockerfile.', check: (eng) => !!img(eng, 'shop') && img(eng, 'shop').history.some((h) => /COPY package\.json/.test(h.by)), answer: 'docker build -t shop -f Dockerfile.better .' },
        { prompt: 'Tweak the code again and rebuild with <code>-f Dockerfile.better</code>. This time <code>npm install</code> comes from the cache.', want: 'CACHED [4/5] RUN npm install', check: (eng, sh) => ran(sh, 'build') && /CACHED \[\d+\/\d+\] RUN npm install/.test(out(sh)) && /tweak[\s\S]*tweak/.test(((img(eng, 'shop') || {}).fs || { app: {} }).app['server.js'] || ''), answer: "echo '// tweak again' >> server.js\ndocker build -t shop -f Dockerfile.better ." },
        { prompt: 'Run the shop on port 3000 and fetch it.', want: 'Welcome to the shop', check: (eng, sh) => /Welcome to the shop/.test(out(sh)), answer: 'docker run -d -p 3000:3000 shop\ncurl localhost:3000' }
      ]
    },
    {
      id: 'docker-volumes',
      title: 'Volumes and bind mounts',
      syntax: ['docker volume create', '-v name:/path', '-v ./folder:/path', 'docker volume ls'],
      images: ['alpine', 'nginx'],
      files: SITE,
      keep: true,
      body: `
        <p>A container's own files disappear when you remove it. To keep data, <strong>mount</strong> storage into it with <code>-v</code>:</p>
        <ul>
          <li>A <strong>volume</strong> is storage Docker manages: <code>-v notes:/data</code> mounts the volume <code>notes</code> at <code>/data</code>. It outlives any container.</li>
          <li>A <strong>bind mount</strong> shares a folder from your computer: <code>-v ~/site:/usr/share/nginx/html</code>. Edits on either side show up on the other straight away, which is great while developing.</li>
        </ul>`,
      setup: [],
      tasks: [
        { prompt: 'Create a volume called <code>notes</code>.', want: 'notes in docker volume ls.', check: (eng) => !!eng.volumes.notes, answer: 'docker volume create notes' },
        { prompt: 'Write a file into it from a throwaway container: <code>docker run --rm -v notes:/data alpine sh -c "echo remember me &gt; /data/note.txt"</code>', want: 'notes holds note.txt.', check: (eng) => !!eng.volumes.notes && !!eng.volumes.notes.node.children['note.txt'], answer: 'docker run --rm -v notes:/data alpine sh -c "echo remember me > /data/note.txt"' },
        { prompt: 'That container is gone. Read the file back from a new one.', want: 'remember me', check: (eng, sh) => /remember me/.test(out(sh)), answer: 'docker run --rm -v notes:/data alpine cat /data/note.txt' },
        { prompt: 'Serve your <code>~/site</code> folder with nginx on port 8080, bind-mounting it at <code>/usr/share/nginx/html</code>.', want: 'An nginx container on 8080 with ~/site mounted.', check: (eng) => eng.containers.some((c) => c.state === 'running' && c.ports.some((p) => p.host === 8080) && c.mounts.some((m) => m.type === 'bind' && m.source === '/home/ada/site' && m.target === '/usr/share/nginx/html')), answer: 'docker run -d -p 8080:80 -v ~/site:/usr/share/nginx/html nginx' },
        { prompt: 'Edit the page on your side (<code>echo \'&lt;p&gt;Edited&lt;/p&gt;\' &gt;&gt; site/index.html</code>), then fetch it.', want: 'The page includes <p>Edited</p>, with no rebuild or restart.', check: (eng, sh) => /Edited/.test(out(sh)) && /curl|wget/.test(sh.last.line), answer: "echo '<p>Edited</p>' >> site/index.html\ncurl localhost:8080" }
      ]
    },
    {
      id: 'docker-networks',
      title: 'Networks',
      syntax: ['docker network create', '--network name', 'docker network ls'],
      images: ['alpine', 'nginx'],
      keep: true,
      body: `
        <p>Containers talk to each other over Docker <strong>networks</strong>. Make your own with <code>docker network create</code> and put containers on it with <code>--network</code>. On your own network, containers find each other <strong>by name</strong>: a container can reach <code>api</code> just by using that name.</p>
        <p>Containers on the default network (when you don't say <code>--network</code>) can't look each other up by name. Inside a network, ports don't need publishing: <code>-p</code> is only for reaching a container from your computer.</p>`,
      setup: [],
      tasks: [
        { prompt: 'Create a network called <code>app-net</code>.', want: 'app-net in docker network ls.', check: (eng) => !!eng.networks['app-net'], answer: 'docker network create app-net' },
        { prompt: 'Start nginx in the background as <code>api</code> on <code>app-net</code>.', want: 'api is Up on app-net.', check: (eng) => up(eng, 'api') && !!ctr(eng, 'api').networks['app-net'], answer: 'docker run -d --name api --network app-net nginx' },
        { prompt: 'From a throwaway alpine container on <code>app-net</code>, run <code>ping -c 2 api</code>.', want: '2 packets transmitted, 2 packets received', check: (eng, sh) => /2 packets received/.test(out(sh)), answer: 'docker run --rm --network app-net alpine ping -c 2 api' },
        { prompt: 'Try the same without <code>--network</code>.', want: 'ping: bad address \'api\'', expectErr: true, check: (eng, sh) => /bad address/.test(err(sh)), answer: 'docker run --rm alpine ping -c 2 api' },
        { prompt: 'Fetch api\'s page from another container on app-net: <code>wget -qO- api</code> in alpine.', want: 'The "Welcome to nginx!" page.', check: (eng, sh) => ran(sh, 'run') && /Welcome to nginx/.test(out(sh)), answer: 'docker run --rm --network app-net alpine wget -qO- api' }
      ]
    },
    {
      id: 'docker-compose',
      title: 'Docker Compose',
      syntax: ['compose.yaml', 'docker compose up -d', 'docker compose ps', 'docker compose down'],
      images: ['nginx', 'redis'],
      files: STACK,
      cwd: '~/stack',
      keep: true,
      body: `
        <p>Real apps are several containers: a website, a database, a cache. <strong>Docker Compose</strong> describes them all in a <code>compose.yaml</code> file, with their images, ports, volumes and settings, and starts them with one command.</p>
        <p><code>docker compose up -d</code> creates a network for the project and starts every <strong>service</strong> in the background, so they reach each other by service name. <code>docker compose down</code> stops and removes the lot (add <code>-v</code> to delete volumes too).</p>
        <p><code>~/stack</code> has a compose file for nginx and a Redis cache.</p>`,
      setup: [],
      tasks: [
        { prompt: 'Read <code>compose.yaml</code>.', want: 'Two services: web and cache.', check: (eng, sh) => !!sh.last && sh.last.cmds.some((c) => c[0] === 'cat' && c.includes('compose.yaml')), answer: 'cat compose.yaml' },
        { prompt: 'Start the whole project in the background.', want: 'stack-web-1 and stack-cache-1 are Started.', check: (eng) => up(eng, 'stack-web-1') && up(eng, 'stack-cache-1'), answer: 'docker compose up -d' },
        { prompt: 'List the project\'s containers.', want: 'Both services, Up.', check: (eng, sh) => ran(sh, 'compose ps'), answer: 'docker compose ps' },
        { prompt: 'Ask the cache for a reply: <code>docker compose exec cache redis-cli ping</code>.', want: 'PONG', check: (eng, sh) => /PONG/.test(out(sh)), answer: 'docker compose exec cache redis-cli ping' },
        { prompt: 'Read the <code>web</code> service\'s logs.', want: 'Lines starting with web-1  |', check: (eng, sh) => ran(sh, 'compose logs') && /web-1/.test(out(sh)), answer: 'docker compose logs web' },
        { prompt: 'Stop and remove everything.', want: 'Containers and network Removed.', check: (eng) => !eng.containers.some((c) => c.compose) && !eng.networks.stack_default, answer: 'docker compose down' }
      ]
    },
    {
      id: 'docker-registry',
      title: 'Sharing images',
      syntax: ['docker login', 'docker tag image user/name:tag', 'docker push', 'docker pull'],
      images: ['node:22-alpine'],
      files: HELLO,
      cwd: '~/hello',
      keep: true,
      body: `
        <p>To share an image, <strong>push</strong> it to a registry. On Docker Hub, an image you push must be named after your account: <code>ada/hello:1.0</code> for the user <code>ada</code>. Rename it with <code>docker tag</code> first.</p>
        <p>Then anyone (or any server) can <code>docker pull ada/hello:1.0</code> and run exactly what you built. In this pretend world you're logged in as <code>ada</code>.</p>`,
      setup: ['docker build -t hello .'],
      tasks: [
        { prompt: 'Log in to Docker Hub.', want: 'Login Succeeded', check: (eng) => eng.login === 'ada', answer: 'docker login' },
        { prompt: 'Tag <code>hello</code> as <code>ada/hello:1.0</code>.', want: 'ada/hello:1.0 in docker images.', check: (eng) => !!img(eng, 'ada/hello:1.0'), answer: 'docker tag hello ada/hello:1.0' },
        { prompt: 'Push it.', want: 'The layers are Pushed and a digest is printed.', check: (eng) => !!eng.registries['docker.io']['ada/hello:1.0'], answer: 'docker push ada/hello:1.0' },
        { prompt: 'Delete both local names (<code>docker rmi ada/hello:1.0 hello</code>), then pull it back from Docker Hub.', want: 'Status: Downloaded newer image for ada/hello:1.0', check: (eng, sh) => ran(sh, 'pull') && !!img(eng, 'ada/hello:1.0') && !img(eng, 'hello'), answer: 'docker rmi ada/hello:1.0 hello\ndocker pull ada/hello:1.0' }
      ]
    },
    {
      id: 'docker-cleanup',
      title: 'Limits and cleaning up',
      syntax: ['-m 256m', '--cpus 0.5', 'docker stats --no-stream', 'docker system df', 'docker system prune -a'],
      images: ['nginx', 'alpine', 'hello-world', 'ubuntu'],
      keep: true,
      body: `
        <p>A container can use as much memory and CPU as the computer has. Cap it with <code>-m</code> / <code>--memory</code> and <code>--cpus</code>. <code>docker stats</code> shows what each container is using.</p>
        <p>Stopped containers, old images and build cache pile up. <code>docker system df</code> shows the space used, and <code>docker system prune</code> clears out what's unused (add <code>-a</code> to remove every image no container uses, and <code>-f</code> to skip the question).</p>`,
      setup: ['docker run hello-world', 'docker run alpine echo hi', 'docker run --name old nginx true'],
      tasks: [
        { prompt: 'Start nginx in the background as <code>capped</code>, limited to <code>256m</code> of memory and half a CPU.', want: 'capped is Up with a 256MiB limit.', check: (eng) => up(eng, 'capped') && ctr(eng, 'capped').memory === 256 * 1024 * 1024 && ctr(eng, 'capped').cpus === 0.5, answer: 'docker run -d --name capped -m 256m --cpus 0.5 nginx' },
        { prompt: 'Check its usage once with <code>docker stats --no-stream</code>.', want: 'MEM USAGE / LIMIT shows / 256.00MiB.', check: (eng, sh) => ran(sh, 'stats') && /256\.00MiB/.test(out(sh)), answer: 'docker stats --no-stream' },
        { prompt: 'See how much space Docker is using.', want: 'A table of images, containers, volumes and build cache.', check: (eng, sh) => ran(sh, 'df') || ran(sh, 'system df'), answer: 'docker system df' },
        { prompt: 'Remove all stopped containers and every unused image in one go.', want: 'Only capped and the nginx image are left.', check: (eng) => eng.containers.every((c) => c.state === 'running') && eng.images.length === 1, answer: 'docker system prune -a -f' }
      ]
    },
    {
      id: 'docker-final',
      title: 'Cheat sheet',
      final: true,
      body: '<p>That\'s the Docker you\'ll use day to day. The sandbox has a few projects to try things on, and the reference page has the full docker-cheat-sheet in five languages.</p>'
    }
  ];

  const sheet = [
    ['Run', [['docker run image', 'Start a container (downloads the image if needed)'], ['docker run -d --name web -p 8080:80 nginx', 'In the background, named, with a port published'], ['docker run -it ubuntu bash', 'Step inside a new container'], ['docker run --rm image cmd', 'Run a command, then remove the container'], ['-e NAME=value  -v vol:/path  --network net', 'Settings, storage and network']]],
    ['Containers', [['docker ps  docker ps -a', 'Running containers, or all of them'], ['docker stop name  docker start name', 'Stop, start again'], ['docker rm name  docker rm -f name', 'Delete (-f if running)'], ['docker logs name', 'What it printed'], ['docker exec -it name sh', 'Open a shell inside'], ['docker inspect name', 'Every detail, as JSON']]],
    ['Images', [['docker images', 'List images'], ['docker pull image:tag', 'Download'], ['docker build -t name .', 'Build from ./Dockerfile'], ['docker tag image user/name:tag', 'Another name'], ['docker push user/name:tag', 'Upload to a registry'], ['docker rmi image', 'Remove']]],
    ['Dockerfile', [['FROM image', 'Start from an image'], ['WORKDIR /app', 'Working folder'], ['COPY src dest', 'Copy files in'], ['RUN command', 'Run while building'], ['ENV NAME=value  EXPOSE 3000', 'Settings and ports'], ['CMD ["program", "arg"]', 'What containers run']]],
    ['Storage and networks', [['docker volume create name', 'New volume'], ['-v name:/path  -v ./dir:/path', 'Volume or bind mount'], ['docker network create name', 'New network: containers find each other by name']]],
    ['Compose', [['docker compose up -d', 'Start every service'], ['docker compose ps  docker compose logs', 'Status and output'], ['docker compose exec service cmd', 'Run in a service'], ['docker compose down', 'Stop and remove']]],
    ['Clean up', [['docker system df', 'Space used'], ['docker system prune -a', 'Remove everything unused'], ['docker stop $(docker ps -q)', 'Stop all running containers']]]
  ];

  /** A fresh pretend computer for a task, with images downloaded and setup run. */
  function dockerFor(lesson, task) {
    const { Shell, Docker } = root.OpenVim;
    const files = lesson.files ? lesson.files() : {};
    const sh = new Shell({ files, extra: { tmp: {} }, cwd: lesson.cwd || '~' });
    Docker.engine(sh);
    for (const i of lesson.images || []) sh.run(`docker pull ${i}`);
    const steps = task && task.setup !== undefined ? task.setup : lesson.setup || [];
    for (const s of steps) sh.run(s);
    sh.history = []; sh.last = null;
    return sh;
  }

  root.OpenVim = Object.assign(root.OpenVim || {}, { dockerLessons: lessons, dockerSheet: sheet, dockerFor });
})(typeof window !== 'undefined' ? window : globalThis);
