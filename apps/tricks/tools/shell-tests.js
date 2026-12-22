// Tests for the pretend shell: node tools/shell-tests.js
const path = require('path'), fs = require('fs');
const dir = path.join(__dirname, '..', 'public', 'assets');
require(path.join(dir, fs.readdirSync(dir).find((f) => /^shell\.([0-9a-f]{8}\.)?js$/.test(f))));
const { Shell } = globalThis.OpenVim;
const files = { 'notes.txt': 'apple\nbanana\napple\ncherry\n', '.secret': 'x', docs: { 'a.md': '# A\nTODO fix\n', 'b.md': 'done\n' }, src: { 'app.js': 'let x;\n// TODO\n' } };
const cases = [
  ['pwd', [], '/home/ada\n'],
  ['ls', [], 'docs  notes.txt  src\n'],
  ['ls -a', [], '.  ..  .secret  docs  notes.txt  src\n', 'ls -a'],
  ['cd docs then pwd', ['cd docs'], '/home/ada/docs\n', 'pwd'],
  ['cd .. from docs', ['cd docs', 'cd ..'], '/home/ada\n', 'pwd'],
  ['cd missing', [], '', 'cd nope', 'cd: nope: No such file or directory\n'],
  ['cat', [], 'apple\nbanana\napple\ncherry\n', 'cat notes.txt'],
  ['head -n 2', [], 'apple\nbanana\n', 'head -n 2 notes.txt'],
  ['tail -1', [], 'cherry\n', 'tail -1 notes.txt'],
  ['wc -l', [], '4 notes.txt\n', 'wc -l notes.txt'],
  ['pipe sort uniq', [], 'apple\nbanana\ncherry\n', 'sort notes.txt | uniq'],
  ['uniq -c', [], '      2 apple\n      1 banana\n      1 cherry\n', 'sort notes.txt | uniq -c'],
  ['echo redirect', ['echo hello > hi.txt', 'echo again >> hi.txt'], 'hello\nagain\n', 'cat hi.txt'],
  ['mkdir -p and tree', ['mkdir -p a/b/c', 'touch a/b/c/x'], 'a\n└── b\n    └── c\n        └── x\n\n2 directories, 1 file\n', 'tree a'],
  ['glob', [], 'docs/a.md\ndocs/b.md\n', 'ls -1 docs/*.md', '', (o) => o.replace(/  /g, '\n')],
  ['grep -rn', [], 'docs/a.md:2:TODO fix\nsrc/app.js:2:// TODO\n', 'grep -rn TODO'],
  ['grep -i count', [], '2\n', 'grep -ic APPLE notes.txt'],
  ['mv rename', ['mv notes.txt list.txt'], 'docs  list.txt  src\n', 'ls'],
  ['cp -r', ['cp -r docs backup'], 'a.md  b.md\n', 'ls backup'],
  ['cp dir needs -r', [], '', 'cp docs x', "cp: -r not specified; omitting directory 'docs'\n"],
  ['rm -r', ['rm -r docs'], 'notes.txt  src\n', 'ls'],
  ['rm dir needs -r', [], '', 'rm docs', "rm: cannot remove 'docs': Is a directory\n"],
  ['find -name', [], './docs/a.md\n./docs/b.md\n', 'find . -name "*.md"'],
  ['&& stops on error', [], '', 'cd nope && echo hi', 'cd: nope: No such file or directory\n'],
  ['; keeps going', [], 'hi\n', 'cd nope; echo hi', 'cd: nope: No such file or directory\n'],
  ['quotes', [], 'a  b\n', 'echo "a  b"'],
  ['unknown', [], '', 'sl', 'sl: command not found\n'],
  ['~', ['cd docs'], 'docs  notes.txt  src\n', 'ls ~'],
];
let failed = 0;
for (const [name, setup, want, cmd = 'ls', wantErr = '', map] of cases) {
  const sh = new Shell({ files: JSON.parse(JSON.stringify(files)) });
  setup.forEach((l) => sh.run(l));
  const r = sh.run(name === 'pwd' ? 'pwd' : cmd);
  const out = map ? map(r.out) : r.out;
  if (out !== want || r.err !== wantErr) { failed++; console.log(`FAIL ${name}\n  out ${JSON.stringify(out)} want ${JSON.stringify(want)}\n  err ${JSON.stringify(r.err)} want ${JSON.stringify(wantErr)}`); }
}
console.log(`${cases.length - failed}/${cases.length} shell tests passed`);
process.exit(failed ? 1 : 0);
