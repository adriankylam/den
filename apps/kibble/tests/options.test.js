// The shared options panel's import check (public/common/options.*.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dir = path.join(__dirname, '../public/common');
const file = fs.readdirSync(dir).filter((f) => /^options\.[\d.]+\.js$/.test(f)).sort().pop();
const noop = () => {};
const ctx = { location: { search: '', href: 'https://kibble.adrianlam.com/sudoku/' }, document: { addEventListener: noop }, addEventListener: noop, localStorage: { setItem: noop, removeItem: noop } };
ctx.window = ctx;
vm.runInNewContext(fs.readFileSync(path.join(dir, file), 'utf8'), ctx);
const { readImport } = ctx.KibbleOptions;
const save = (game, data) => JSON.stringify({ kibble: 1, game, exported: '2026-12-10T00:00:00Z', data });

test('import takes only the keys of its own game', () => {
  const r = readImport(save('sudoku', { sudoku: '{"a":1}', 'sudoku:prefs': '{}', sudokux: 'no', '2048:best': '9' }), 'sudoku', ['sudoku']);
  assert.deepStrictEqual(Object.keys(r.data).sort(), ['sudoku', 'sudoku:prefs']);
  assert.strictEqual(r.count, 2);
});

test('import refuses other games and broken files', () => {
  assert.ok(readImport(save('2048', { '2048:best': '9' }), 'sudoku', ['sudoku']).error);
  assert.ok(readImport('not json', 'sudoku', ['sudoku']).error);
  assert.ok(readImport('{"kibble":2,"game":"sudoku","data":{}}', 'sudoku', ['sudoku']).error);
  assert.ok(readImport(save('sudoku', { other: '1' }), 'sudoku', ['sudoku']).error);
  assert.ok(readImport(save('sudoku', { sudoku: 5 }), 'sudoku', ['sudoku']).error);
});
