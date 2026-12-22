/*!
 * YAML & JSON course: lessons, cheat sheet and the checker. No DOM code.
 *
 * Every task gives the learner an editor holding `start` (YAML, or JSON when
 * lang is 'json') and is done when the text parses and either
 *   want:  equals this value, or
 *   check: (value, src) returns true (described by `goal`).
 * `answer` is one finished text, checked by tools/check-lessons.js.
 */
(function (root) {
  'use strict';

  const Y = () => root.OpenVim.Yaml;

  function check(task, src) {
    const r = task.lang === 'json' ? Y().parseJson(src) : Y().parse(src);
    if (!r.ok) return { ok: false, parsed: r };
    const ok = task.check ? !!task.check(r.value, src) : Y().equal(r.value, task.want);
    return { ok, parsed: r };
  }

  const lessons = [
    {
      id: 'y-what',
      title: 'Keys and values',
      syntax: ['key: value'],
      body: `
        <p><strong>YAML</strong> and <strong>JSON</strong> are two ways to write structured data as plain text. You'll find them in config files (GitHub Actions, Docker Compose, Kubernetes, package.json), API responses and settings everywhere.</p>
        <p>The heart of YAML is the <strong>key: value</strong> pair, one per line. The colon needs a space after it. On the right you can see what your YAML means, written out as JSON. It updates as you type.</p>`,
      tasks: [
        { prompt: 'Change the name to <em>Ada</em>.', start: 'name: Grace\ncity: Sydney', want: { name: 'Ada', city: 'Sydney' }, answer: 'name: Ada\ncity: Sydney' },
        { prompt: 'Add a third key, <em>language</em>, with the value <em>Python</em>.', start: 'name: Ada\ncity: Sydney', want: { name: 'Ada', city: 'Sydney', language: 'Python' }, answer: 'name: Ada\ncity: Sydney\nlanguage: Python' },
        { prompt: 'This line is missing something, so YAML reads it all as one piece of text. Fix it so <em>theme</em> is a key.', start: 'theme:dark', want: { theme: 'dark' }, answer: 'theme: dark' }
      ]
    },
    {
      id: 'y-types',
      title: 'Strings, numbers, true, false and null',
      syntax: ['42', 'true', 'null', '"text"'],
      body: `
        <p>YAML guesses each value's <strong>type</strong> from how it looks:</p>
        <table class="keys"><tr><td><code>port: 8080</code></td><td>a number</td></tr><tr><td><code>price: 4.5</code></td><td>a number with a decimal point</td></tr><tr><td><code>debug: true</code></td><td>a boolean (<code>true</code> or <code>false</code>)</td></tr><tr><td><code>owner: null</code></td><td>nothing (<code>~</code> or an empty value mean the same)</td></tr><tr><td><code>name: Ada</code></td><td>anything else is a string</td></tr></table>
        <p>Quotes force a <strong>string</strong>: <code>"8080"</code> is text, not a number. Watch the JSON pane: numbers and booleans have no quotes there.</p>`,
      tasks: [
        { prompt: 'The port is a string by mistake. Make it the <em>number</em> 8080.', start: 'host: localhost\nport: "8080"', want: { host: 'localhost', port: 8080 }, answer: 'host: localhost\nport: 8080' },
        { prompt: 'Turn debugging off: make <em>debug</em> the boolean <em>false</em>.', start: 'debug: "off"', want: { debug: false }, answer: 'debug: false' },
        { prompt: 'Version 1.10 isn\'t the number 1.1. Keep it exactly as written by making it a string.', start: 'version: 1.10', want: { version: '1.10' }, answer: 'version: "1.10"' },
        { prompt: 'Nobody owns this yet. Set <em>owner</em> to <em>null</em>.', start: 'owner: Ada', want: { owner: null }, answer: 'owner: null' }
      ]
    },
    {
      id: 'y-quotes',
      title: 'When to use quotes',
      syntax: ['"..."', "'...'"],
      body: `
        <p>Most strings don't need quotes in YAML. Use them when the text would otherwise mean something else:</p>
        <ul><li>it contains <code>: </code> (colon space) or <code> #</code> (space hash, which starts a comment)</li><li>it starts with a special character like <code>#</code> <code>&amp;</code> <code>*</code> <code>[</code> <code>{</code> <code>@</code> <code>-</code></li><li>it looks like a number, boolean or null but should be text, like <code>"true"</code> or a zip code <code>"02134"</code></li></ul>
        <p><strong>Double quotes</strong> understand escapes like <code>\\n</code> (new line) and <code>\\"</code>. <strong>Single quotes</strong> keep everything as typed, and you write a single quote inside as two: <code>'it''s'</code>.</p>`,
      tasks: [
        { prompt: 'The title contains a colon and a space, which YAML can\'t read. Quote it so the title is <em>Note: read me</em>.', start: 'title: Note: read me', want: { title: 'Note: read me' }, answer: 'title: "Note: read me"' },
        { prompt: 'The hashtag disappears because <em>#</em> starts a comment. Make <em>tag</em> the string <em>#launch</em>.', start: 'tag: #launch', want: { tag: '#launch' }, answer: 'tag: "#launch"' },
        { prompt: 'Make the greeting two lines, <em>Hello</em> and <em>World</em>, using an escape inside double quotes.', start: 'greeting: Hello World', want: { greeting: 'Hello\nWorld' }, answer: 'greeting: "Hello\\nWorld"' },
        { prompt: 'Set <em>quote</em> to <em>it\'s fine</em> using single quotes.', start: "quote: 'its fine'", check: (v, src) => v && v.quote === "it's fine" && /''/.test(src), goal: "quote is it's fine, written in single quotes", answer: "quote: 'it''s fine'" }
      ]
    },
    {
      id: 'y-lists',
      title: 'Lists',
      syntax: ['- item'],
      body: `
        <p>A <strong>list</strong> (an array in JSON) is a run of lines that start with a dash and a space. Order matters.</p>
        <pre class="md-sample">fruit:\n  - apple\n  - pear</pre>
        <p>The items go under their key, usually indented by two spaces. (Lining the dashes up with the key works too.)</p>`,
      tasks: [
        { prompt: 'Add <em>plum</em> to the end of the list.', start: 'fruit:\n  - apple\n  - pear', want: { fruit: ['apple', 'pear', 'plum'] }, answer: 'fruit:\n  - apple\n  - pear\n  - plum' },
        { prompt: 'Turn the comma-separated text into a real list of three tags: <em>news</em>, <em>tech</em> and <em>ai</em>.', start: 'tags: news, tech, ai', want: { tags: ['news', 'tech', 'ai'] }, answer: 'tags:\n  - news\n  - tech\n  - ai' },
        { prompt: 'Make the whole document a list (no key) of the numbers 1, 2 and 3.', start: '', want: [1, 2, 3], answer: '- 1\n- 2\n- 3' }
      ]
    },
    {
      id: 'y-nesting',
      title: 'Nesting with indentation',
      syntax: ['parent:', '  child: value'],
      body: `
        <p>Indentation shows what belongs to what. A key with nothing after its colon holds whatever is indented below it:</p>
        <pre class="md-sample">server:\n  host: localhost\n  port: 8080</pre>
        <p>Use <strong>spaces, never tabs</strong>, and keep siblings lined up exactly. Two spaces per level is the usual style. Most YAML mistakes are indentation mistakes, so the JSON pane is a good way to check what you meant.</p>`,
      tasks: [
        { prompt: 'Move <em>host</em> and <em>port</em> inside <em>server</em>.', start: 'server:\nhost: localhost\nport: 8080', want: { server: { host: 'localhost', port: 8080 } }, answer: 'server:\n  host: localhost\n  port: 8080' },
        { prompt: '<em>debug</em> belongs to the top level, not to <em>database</em>. Fix its indentation.', start: 'database:\n  name: shop\n  user: admin\n  debug: true', want: { database: { name: 'shop', user: 'admin' }, debug: true }, answer: 'database:\n  name: shop\n  user: admin\ndebug: true' },
        { prompt: 'Build this from scratch: <em>app</em> holds <em>name: notes</em> and a <em>colors</em> mapping with <em>bg: white</em> and <em>fg: black</em>.', start: 'app:\n', want: { app: { name: 'notes', colors: { bg: 'white', fg: 'black' } } }, answer: 'app:\n  name: notes\n  colors:\n    bg: white\n    fg: black' }
      ]
    },
    {
      id: 'y-list-maps',
      title: 'Lists of mappings',
      syntax: ['- name: Ada', '  age: 36'],
      body: `
        <p>A very common shape is a list where each item has several keys, such as users, steps or services. Start each item with a dash, and line up its other keys with the first one:</p>
        <pre class="md-sample">people:\n  - name: Ada\n    age: 36\n  - name: Grace\n    age: 45</pre>
        <p>Each dash starts a new item. A key indented under the item belongs to it.</p>`,
      tasks: [
        { prompt: 'Add a third person: <em>Alan</em>, age <em>41</em>.', start: 'people:\n  - name: Ada\n    age: 36\n  - name: Grace\n    age: 45', want: { people: [{ name: 'Ada', age: 36 }, { name: 'Grace', age: 45 }, { name: 'Alan', age: 41 }] }, answer: 'people:\n  - name: Ada\n    age: 36\n  - name: Grace\n    age: 45\n  - name: Alan\n    age: 41' },
        { prompt: 'There should be two steps, each with a <em>name</em> and a <em>run</em>. One line is out of place. Fix it.', start: 'steps:\n  - name: Install\n  run: npm ci\n  - name: Test\n    run: npm test', want: { steps: [{ name: 'Install', run: 'npm ci' }, { name: 'Test', run: 'npm test' }] }, answer: 'steps:\n  - name: Install\n    run: npm ci\n  - name: Test\n    run: npm test' },
        { prompt: 'Give the first person a list of <em>skills</em>: <em>math</em> and <em>code</em>.', start: 'people:\n  - name: Ada', want: { people: [{ name: 'Ada', skills: ['math', 'code'] }] }, answer: 'people:\n  - name: Ada\n    skills:\n      - math\n      - code' }
      ]
    },
    {
      id: 'y-flow',
      title: 'One-line lists and mappings',
      syntax: ['[a, b]', '{a: 1}'],
      body: `
        <p>Short lists and mappings can go on one line with brackets, just like JSON: <code>[a, b, c]</code> is a list and <code>{x: 1, y: 2}</code> is a mapping. This is called <strong>flow style</strong>.</p>
        <pre class="md-sample">sizes: [S, M, L]\npoint: {x: 3, y: 4}</pre>
        <p>It means exactly the same as the indented version, so pick whichever is easier to read.</p>`,
      tasks: [
        { prompt: 'Rewrite <em>sizes</em> on one line with square brackets. The data must stay the same.', start: 'sizes:\n  - S\n  - M\n  - L', check: (v, src) => Y().equal(v, { sizes: ['S', 'M', 'L'] }) && src.trim().split('\n').length === 1, goal: 'The same list, written on one line', answer: 'sizes: [S, M, L]' },
        { prompt: 'Rewrite <em>point</em> as a one-line mapping in curly braces.', start: 'point:\n  x: 3\n  y: 4', check: (v, src) => Y().equal(v, { point: { x: 3, y: 4 } }) && src.trim().split('\n').length === 1, goal: 'The same mapping, written on one line', answer: 'point: {x: 3, y: 4}' },
        { prompt: 'Expand <em>ports</em> into an indented list with one port per line.', start: 'ports: [80, 443]', check: (v, src) => Y().equal(v, { ports: [80, 443] }) && !/\[/.test(src), goal: 'The same list, one item per line, with no brackets', answer: 'ports:\n  - 80\n  - 443' }
      ]
    },
    {
      id: 'y-multiline',
      title: 'Multi-line text',
      syntax: ['|', '>'],
      body: `
        <p>For longer text, put a marker after the colon and write the text indented on the lines below:</p>
        <table class="keys"><tr><td><code>|</code></td><td><strong>literal</strong>: keeps every line break. Good for scripts, poems and addresses.</td></tr><tr><td><code>&gt;</code></td><td><strong>folded</strong>: joins lines with spaces, and a blank line makes a new paragraph. Good for long sentences.</td></tr></table>
        <p>Both end the text with one line break. Add a minus, <code>|-</code> or <code>&gt;-</code>, to drop it.</p>`,
      tasks: [
        { prompt: 'Make <em>script</em> keep its two lines exactly by using a literal block.', start: 'script:\n  npm ci\n  npm test', want: { script: 'npm ci\nnpm test\n' }, answer: 'script: |\n  npm ci\n  npm test' },
        { prompt: 'Fold the description into one line of text, with no line break at the end.', start: 'description: |\n  A small app\n  for taking notes.', want: { description: 'A small app for taking notes.' }, answer: 'description: >-\n  A small app\n  for taking notes.' }
      ]
    },
    {
      id: 'y-comments',
      title: 'Comments',
      syntax: ['# comment'],
      body: `
        <p>A <code>#</code> starts a <strong>comment</strong>, which runs to the end of the line. Comments are for people: they're not part of the data. A comment can have a line to itself or sit after a value, with a space before the <code>#</code>.</p>
        <p>Commenting out a line is a quick way to switch a setting off without deleting it. (JSON has no comments at all, which is one reason people write config in YAML.)</p>`,
      tasks: [
        { prompt: 'Switch off the <em>cache</em> setting by commenting out its line, without deleting it.', start: 'name: site\ncache: true', check: (v, src) => Y().equal(v, { name: 'site' }) && /#\s*cache: true/.test(src), goal: 'cache is gone from the data, but its line is still there as a comment', answer: 'name: site\n# cache: true' },
        { prompt: 'Add a comment after the port value saying <em># dev only</em>. The data must not change.', start: 'port: 3000', check: (v, src) => Y().equal(v, { port: 3000 }) && /3000\s+#\s*dev only/.test(src), goal: 'port is still 3000, with a comment after it', answer: 'port: 3000 # dev only' }
      ]
    },
    {
      id: 'y-anchors',
      title: 'Reusing values: anchors and aliases',
      syntax: ['&name', '*name', '<<: *name'],
      body: `
        <p>To avoid repeating yourself, mark a value with an <strong>anchor</strong> <code>&amp;name</code> and use it again elsewhere with an <strong>alias</strong> <code>*name</code>.</p>
        <p>For mappings, <code>&lt;&lt;: *name</code> <strong>merges</strong> the anchored keys in, and keys you write next to it win:</p>
        <pre class="md-sample">defaults: &amp;defaults\n  retries: 3\n  timeout: 30\nslow:\n  &lt;&lt;: *defaults\n  timeout: 120</pre>
        <p>Docker Compose and CI files use this a lot. (Some tools, like GitHub Actions, don't support it, so check first.)</p>`,
      tasks: [
        { prompt: 'Give <em>staging</em> the same settings as <em>production</em> by using an alias, not by copying.', start: 'production: &prod\n  replicas: 3\n  region: syd\nstaging:', check: (v, src) => Y().equal(v, { production: { replicas: 3, region: 'syd' }, staging: { replicas: 3, region: 'syd' } }) && /\*prod/.test(src), goal: 'staging equals production, using *prod', answer: 'production: &prod\n  replicas: 3\n  region: syd\nstaging: *prod' },
        { prompt: 'Make <em>slow</em> use the defaults but with a <em>timeout</em> of 120, using a merge.', start: 'defaults: &defaults\n  retries: 3\n  timeout: 30\nslow:\n  timeout: 120', check: (v, src) => Y().equal(v, { defaults: { retries: 3, timeout: 30 }, slow: { retries: 3, timeout: 120 } }) && /<<:\s*\*defaults/.test(src), goal: 'slow has retries 3 and timeout 120, via <<: *defaults', answer: 'defaults: &defaults\n  retries: 3\n  timeout: 30\nslow:\n  <<: *defaults\n  timeout: 120' }
      ]
    },
    {
      id: 'j-json',
      title: 'JSON',
      syntax: ['{"key": "value"}', '[1, 2]'],
      body: `
        <p><strong>JSON</strong> holds the same kinds of data as YAML, with stricter punctuation:</p>
        <ul><li>mappings (called <strong>objects</strong>) go in <code>{ }</code>, lists (<strong>arrays</strong>) in <code>[ ]</code></li><li>every key and every string needs <strong>"double quotes"</strong></li><li>items are separated by commas, but there's <strong>no comma after the last one</strong></li><li>no comments, and only <code>true</code>, <code>false</code> and <code>null</code> as bare words</li></ul>
        <p>Indentation doesn't matter in JSON. It's only there to help people read it.</p>`,
      tasks: [
        { lang: 'json', prompt: 'This JSON has a trailing comma. Fix it.', start: '{\n  "name": "Ada",\n  "age": 36,\n}', want: { name: 'Ada', age: 36 }, answer: '{\n  "name": "Ada",\n  "age": 36\n}' },
        { lang: 'json', prompt: 'JSON needs double quotes. Fix the keys and strings.', start: "{\n  name: 'Ada',\n  'city': 'Sydney'\n}", want: { name: 'Ada', city: 'Sydney' }, answer: '{\n  "name": "Ada",\n  "city": "Sydney"\n}' },
        { lang: 'json', prompt: 'Add a <em>languages</em> array holding <em>"en"</em> and <em>"fr"</em>.', start: '{\n  "name": "Ada"\n}', want: { name: 'Ada', languages: ['en', 'fr'] }, answer: '{\n  "name": "Ada",\n  "languages": ["en", "fr"]\n}' }
      ]
    },
    {
      id: 'j-convert',
      title: 'From YAML to JSON and back',
      syntax: [],
      body: `
        <p>Every JSON document is also valid YAML: YAML 1.2 was designed that way. So the two convert cleanly. A YAML mapping becomes a JSON object, a list becomes an array, and the values keep their types.</p>
        <p>The things that don't carry over are the YAML-only conveniences: comments disappear, and anchors are written out in full.</p>`,
      tasks: [
        { lang: 'json', prompt: 'Write this YAML as JSON:<pre class="md-sample">name: notes\nversion: 2\nprivate: true</pre>', start: '', want: { name: 'notes', version: 2, private: true }, answer: '{"name": "notes", "version": 2, "private": true}' },
        { lang: 'json', prompt: 'Write this YAML as JSON:<pre class="md-sample">users:\n  - name: Ada\n    admin: true\n  - name: Grace\n    admin: false</pre>', start: '{\n  "users": [\n  ]\n}', want: { users: [{ name: 'Ada', admin: true }, { name: 'Grace', admin: false }] }, answer: '{\n  "users": [\n    {"name": "Ada", "admin": true},\n    {"name": "Grace", "admin": false}\n  ]\n}' },
        { prompt: 'And the other way: write this JSON as YAML, with no brackets or braces:<pre class="md-sample">{"server": {"port": 80, "hosts": ["a", "b"]}}</pre>', start: '', check: (v, src) => Y().equal(v, { server: { port: 80, hosts: ['a', 'b'] } }) && !/[[\]{}]/.test(src), goal: 'The same data, in block-style YAML', answer: 'server:\n  port: 80\n  hosts:\n    - a\n    - b' }
      ]
    },
    {
      id: 'y-real',
      title: 'Real config files',
      syntax: [],
      body: `
        <p>Here are the shapes you'll meet in real projects. A <strong>GitHub Actions</strong> workflow is a mapping of jobs, each with a list of steps. A <strong>Docker Compose</strong> file is a mapping of services with their image, ports and environment.</p>
        <p>When a tool rejects your file, read the line number in the error, then check the indentation of that line and the one above it. That's where the problem almost always is.</p>`,
      tasks: [
        { prompt: 'This workflow should run on <em>push</em>, and its one job, <em>test</em>, should run on <em>ubuntu-latest</em> with two steps. Fix the two indentation mistakes.', start: 'on: push\njobs:\n  test:\n  runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm test', want: { on: 'push', jobs: { test: { 'runs-on': 'ubuntu-latest', steps: [{ uses: 'actions/checkout@v4' }, { run: 'npm test' }] } } }, answer: 'on: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm test' },
        { prompt: 'Add a <em>ports</em> list to the <em>web</em> service holding the string <em>"8080:80"</em>. Quote it, since some YAML readers misread numbers with colons.', start: 'services:\n  web:\n    image: nginx', check: (v, src) => Y().equal(v, { services: { web: { image: 'nginx', ports: ['8080:80'] } } }) && /["']8080:80["']/.test(src), goal: 'web has ports: ["8080:80"]', answer: 'services:\n  web:\n    image: nginx\n    ports:\n      - "8080:80"' },
        { prompt: 'Give <em>db</em> an <em>environment</em> mapping with <em>POSTGRES_USER: app</em> and <em>POSTGRES_PASSWORD: secret</em>.', start: 'services:\n  db:\n    image: postgres:16', want: { services: { db: { image: 'postgres:16', environment: { POSTGRES_USER: 'app', POSTGRES_PASSWORD: 'secret' } } } }, answer: 'services:\n  db:\n    image: postgres:16\n    environment:\n      POSTGRES_USER: app\n      POSTGRES_PASSWORD: secret' }
      ]
    },
    {
      id: 'y-done',
      title: 'Cheat sheet',
      syntax: [],
      final: true,
      body: '<p>That\'s the YAML and JSON you\'ll use day to day. Here it all is on one page. The converter turns either one into the other.</p>'
    }
  ];

  const sheet = [
    ['Mappings and lists', [['key: value', 'A key and its value (space after the colon)'], ['parent:\n  child: 1', 'Nesting: indent with spaces, never tabs'], ['- a\n- b', 'A list'], ['- name: Ada\n  age: 36', 'A list of mappings'], ['[a, b]  {x: 1}', 'One-line list and mapping']]],
    ['Values', [['42  4.5  1e3', 'Numbers'], ['true  false', 'Booleans'], ['null  ~', 'Nothing'], ['Ada', 'A string (no quotes needed)'], ['"8080"  "true"', 'Quotes force a string'], ['"a\\nb"', 'Escapes work in double quotes'], ["'it''s'", 'Single quotes: no escapes, \'\' is one quote']]],
    ['Text', [['text: |\n  line 1\n  line 2', 'Literal: keeps line breaks'], ['text: >\n  joined\n  together', 'Folded: lines joined with spaces'], ['|-  >-', 'Drop the final line break']]],
    ['Extras', [['# comment', 'Ignored, to the end of the line'], ['&name', 'Anchor a value'], ['*name', 'Reuse an anchored value'], ['<<: *name', 'Merge an anchored mapping'], ['---', 'Start of a document']]],
    ['JSON', [['{"key": "value"}', 'Object: keys always in double quotes'], ['[1, "two", true, null]', 'Array'], ['{"a": 1, "b": 2}', 'Commas between items, none after the last'], ['(no comments)', 'JSON has no comment syntax']]]
  ];

  const playground = `# Edit this YAML and see it as JSON, or switch to JSON.
name: notes
version: 1.2.0
private: true
scripts:
  start: node server.js
  test: node --test
dependencies: [express, marked]
authors:
  - name: Ada
    email: ada@example.com
description: >
  A small app
  for taking notes.
`;

  root.OpenVim = Object.assign(root.OpenVim || {}, { yamlLessons: lessons, yamlSheet: sheet, yamlPlayground: playground, yamlCheck: check });
})(typeof window !== 'undefined' ? window : globalThis);
