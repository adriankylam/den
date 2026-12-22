// Run the engine tests in Node: node tools/run-tests.js
const path = require('path');
const dir = path.join(__dirname, '..', 'public', 'assets');
const fs = require('fs');
const find = (prefix) => fs.readdirSync(dir).find(f => f.startsWith(prefix) && f.endsWith('.js'));
require(path.join(dir, find('engine')));
require(path.join(dir, find('tests')));
const { Vim, parseMarked, formatMarked, keysFrom, runTests } = globalThis.OpenVim;
const results = runTests(Vim, parseMarked, formatMarked, keysFrom);
let failed = 0;
for (const r of results) {
  if (r.pass) continue;
  failed++;
  console.log('FAIL', r.name, '| start', r.start);
  for (const l of r.log) console.log('   keys', JSON.stringify(l.keys), 'want', JSON.stringify(l.expect), 'got', JSON.stringify(l.got), l.mode, l.pass ? 'ok' : 'X');
  if (r.error) console.log('   ', r.error.split('\n').slice(0, 4).join('\n    '));
}
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
