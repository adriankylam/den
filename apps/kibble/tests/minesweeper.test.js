// Run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const Mines = require('../public/minesweeper/assets/1.3.0/mines.js');

const fromRows = (rows) => {
  const b = Mines.create(rows.length, rows[0].length, 0);
  rows.join('').split('').forEach((ch, i) => { b.mine[i] = ch === '*' ? 1 : 0; });
  b.mines = b.mine.reduce((a, x) => a + x, 0);
  b.placed = true; b.status = 'playing';
  return b;
};

test('the first reveal is never a mine and opens an area', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { rows, cols, mines } = Mines.LEVELS.hard;
    const b = Mines.create(rows, cols, mines);
    const i = seed % (rows * cols);
    const opened = Mines.reveal(b, i, Mines.seeded(seed));
    assert.equal(b.mine.reduce((a, x) => a + x, 0), mines);
    assert.equal(b.mine[i], 0);
    for (const j of Mines.neighbours(b, i)) assert.equal(b.mine[j], 0);
    assert.ok(opened.length > 1);
    assert.equal(b.status, 'playing');
  }
});

test('blank areas spread and stop at numbers', () => {
  const b = fromRows(['....', '....', '...*', '....']);
  const opened = Mines.reveal(b, 0);
  assert.equal(opened.length, 14); // all but the mine and the corner behind it
  assert.equal(b.open[15], 0);
});

test('revealing a mine loses; opening every safe cell wins and flags the mines', () => {
  let b = fromRows(['*.', '..']);
  Mines.reveal(b, 0);
  assert.equal(b.status, 'lost');
  assert.equal(b.boom, 0);
  b = fromRows(['*.', '..']);
  [1, 2, 3].forEach((i) => Mines.reveal(b, i));
  assert.equal(b.status, 'won');
  assert.equal(b.flag[0], 1);
});

test('flags block reveals; chording opens the rest only when the flags match', () => {
  const b = fromRows(['*..', '...', '...']);
  Mines.reveal(b, 4);
  assert.deepEqual(Mines.chord(b, 4), []);
  Mines.toggleFlag(b, 0);
  assert.deepEqual(Mines.reveal(b, 0), []);
  assert.equal(Mines.flagsLeft(b), 0);
  Mines.chord(b, 4);
  assert.equal(b.status, 'won');
});

test('a wrong flag makes chording lose', () => {
  const b = fromRows(['*..', '...', '...']);
  Mines.reveal(b, 4);
  Mines.toggleFlag(b, 1);
  Mines.chord(b, 4);
  assert.equal(b.status, 'lost');
});

test('the solver needs a guess for a 50/50 and not for a simple board', () => {
  // Two cells in a corner, one mine, nothing to tell them apart.
  assert.equal(Mines.solvable(fromRows(['*.....', '......', '......']), 17) , true);
  assert.equal(Mines.solvable(fromRows(['*.', '..', '..', '..']), 7), false);
});

test('no-guess boards are solvable from the first click at every level', () => {
  for (const [name, { rows, cols, mines }] of Object.entries(Mines.LEVELS)) {
    for (let seed = 1; seed <= 5; seed++) {
      const b = Mines.create(rows, cols, mines, true);
      const start = Math.floor(rows / 2) * cols + Math.floor(cols / 2);
      Mines.place(b, start, Mines.seeded(seed * 7919), 10000);
      assert.ok(Mines.solvable(b, start), `${name} seed ${seed}`);
    }
  }
});

test('saved boards are checked before use', () => {
  const b = Mines.create(9, 9, 10);
  assert.equal(Mines.validate(JSON.parse(JSON.stringify(b))).rows, 9);
  assert.equal(Mines.validate({ rows: 9, cols: 9 }), null);
  assert.equal(Mines.validate(null), null);
});
