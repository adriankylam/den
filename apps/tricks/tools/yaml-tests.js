// Tests for the YAML reader and writer: node tools/yaml-tests.js
const path = require('path'), fs = require('fs');
const dir = path.join(__dirname, '..', 'public', 'assets');
require(path.join(dir, fs.readdirSync(dir).find((f) => /^yaml\.([0-9a-f]{8}\.)?js$/.test(f))));
const Y = globalThis.OpenVim.Yaml;
let pass = 0, fail = 0;
const ok = (name, cond, info) => { if (cond) pass++; else { fail++; console.log('FAIL', name, info || ''); } };

const reads = [
  ['a: 1\nb: hi\nc: true\nd: ~', { a: 1, b: 'hi', c: true, d: null }],
  ['- 1\n- two\n- [3, 4]', [1, 'two', [3, 4]]],
  ['people:\n  - name: Ada\n    age: 36\n  - name: Grace\n    age: 45', { people: [{ name: 'Ada', age: 36 }, { name: 'Grace', age: 45 }] }],
  ['list:\n- a\n- b\nnext: 1', { list: ['a', 'b'], next: 1 }],
  ['text: |\n  line 1\n  line 2\nnext: 1', { text: 'line 1\nline 2\n', next: 1 }],
  ['text: |-\n  a\n\n  b', { text: 'a\n\nb' }],
  ['text: >-\n  one\n  two\n\n  three', { text: 'one two\nthree' }],
  ['q: "a\\tb"\ns: \'it\'\'s\'', { q: 'a\tb', s: "it's" }],
  ['x: {a: 1, b: [x, y]}  # c', { x: { a: 1, b: ['x', 'y'] } }],
  ['x: [1,\n  2]', { x: [1, 2] }],
  ['base: &b\n  a: 1\n  b: 2\nother:\n  <<: *b\n  b: 3', { base: { a: 1, b: 2 }, other: { a: 1, b: 3 } }],
  ['a: &x 5\nb: *x', { a: 5, b: 5 }],
  ['ver: "1.10"\nn: 1.10\nhex: 0x1F\ninf: -.inf', { ver: '1.10', n: 1.1, hex: 31, inf: -Infinity }],
  ['on: push\nyes: no', { on: 'push', yes: 'no' }],
  ['url: http://x.com/a#b', { url: 'http://x.com/a#b' }],
  ['- - a\n  - b\n- c', [['a', 'b'], 'c']],
  ['a:\n  b:\n    c: 1\n  d: 2', { a: { b: { c: 1 }, d: 2 } }],
  ['empty:\nafter: 1', { empty: null, after: 1 }],
  ['long: this is\n  continued', { long: 'this is continued' }],
  ['"key with: colon": 1', { 'key with: colon': 1 }],
  ['---\n# only a comment\nk: v', { k: 'v' }],
  ['tag: !!str 123', { tag: '123' }],
  ['', null]
];
for (const [src, want] of reads) { const r = Y.parse(src); ok(`read ${JSON.stringify(src)}`, r.ok && Y.equal(r.value, want), JSON.stringify(r)); }

const errors = [['a: 1\n  b: 2', 2], ['a: b: c', 1], ['a: 1\na: 2', 2], ['\ta: 1', 1], ['a: [1, 2', 1], ['- a\nb: 1', 2], ['steps:\n  - a: 1\n  b: 2', 3], ['x: *nope', 1], ['a: "open', 1]];
for (const [src, line] of errors) { const r = Y.parse(src); ok(`error ${JSON.stringify(src)}`, !r.ok && r.line === line && r.error, JSON.stringify(r)); }

const json = [['{"a": 1,}', /trailing comma/], ["{'a': 1}", /double quotes/], ['{a: 1}', /double quotes/], ['{"a": 1 // x\n}', /comments/], ['', /Empty/]];
for (const [src, re] of json) { const r = Y.parseJson(src); ok(`json ${JSON.stringify(src)}`, !r.ok && re.test(r.error), JSON.stringify(r)); }
ok('json ok', Y.equal(Y.parseJson('{"a": [1, true, null]}').value, { a: [1, true, null] }));

const values = [{ a: 1, b: 'x: y', c: [1, { d: 2, e: [3] }, []], f: {}, g: 'line1\nline2\n', h: 'yes', i: '1.10', j: null, k: true, 'key x': { z: [{ p: 1 }] }, l: '#tag', m: '', n: ' pad' }, [[1, 2], { a: [] }], 'plain', 'multi\nline'];
for (const v of values) { const y = Y.dump(v); const r = Y.parse(y); ok(`round trip ${JSON.stringify(v)}`, r.ok && Y.equal(r.value, v), y + '\n' + JSON.stringify(r)); }

ok('highlight keeps text', Y.highlight('a: 1 # c\n- "x"', 'yaml').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"') === 'a: 1 # c\n- "x"');
console.log(`${pass}/${pass + fail} YAML tests passed`);
process.exit(fail ? 1 : 0);
