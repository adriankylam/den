// Run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const N = require('../public/nonograms/assets/1.8.2/nonogram.js');
const pack = require('../public/nonograms/assets/1.8.2/puzzles.js');

test('clues are the runs of filled cells', () => {
  const p = N.parse(['##.#.', '.....', '#####']);
  assert.deepEqual(N.clues(p).rows, [[2, 1], [], [5]]);
  assert.deepEqual(N.clues(p).cols, [[1, 1], [1, 1], [1], [1, 1], [1]]);
});

test('the line solver finds the cells every arrangement agrees on', () => {
  // A 4 in 6 cells: the middle two are certain.
  assert.deepEqual(N.solveLine([-1, -1, -1, -1, -1, -1], [4]), [-1, -1, 1, 1, -1, -1]);
  // 3 1 in 5 cells: fully determined.
  assert.deepEqual(N.solveLine([-1, -1, -1, -1, -1], [3, 1]), [1, 1, 1, 0, 1]);
  // Blank line.
  assert.deepEqual(N.solveLine([-1, -1, -1], []), [0, 0, 0]);
  // Contradiction.
  assert.equal(N.solveLine([1, 1, 1], [2]), null);
});

test('a line in play matches its clue, with crosses counting as empty', () => {
  assert.equal(N.lineDone([1, 1, 2, 1, 0], [2, 1]), true);
  assert.equal(N.lineDone([1, 1, 1, 0, 0], [2, 1]), false);
});

test('every picture in the pack has one solution, reachable without guessing', () => {
  const ids = new Set();
  for (const g of pack) for (const pz of g.puzzles) {
    assert.ok(!ids.has(pz.id), `duplicate id ${pz.id}`);
    ids.add(pz.id);
    assert.ok(pz.rows.every((r) => /^[#.]+$/.test(r)), `${pz.id} has stray characters`);
    const p = N.parse(pz.rows);
    const res = N.countSolutions(p.w, p.h, N.clues(p));
    assert.equal(res.count, 1, `${pz.id} has ${res.count} solutions`);
    assert.ok(res.lineOnly, `${pz.id} needs a guess`);
  }
});

test('random puzzles are repeatable, unique and need no guessing', () => {
  for (const size of [5, 10, 15]) for (let seed = 1; seed <= 15; seed++) {
    const rows = N.generate(size, size, N.seeded(seed * 2654435761));
    assert.ok(rows, `size ${size} seed ${seed}`);
    assert.deepEqual(rows, N.generate(size, size, N.seeded(seed * 2654435761)));
    const p = N.parse(rows);
    const res = N.countSolutions(p.w, p.h, N.clues(p));
    assert.equal(res.count, 1);
    assert.ok(res.lineOnly);
  }
});

test('a solved grid is recognised from the clues', () => {
  const p = N.parse(['.#.', '###', '.#.']);
  assert.equal(N.solved([0, 1, 2, 1, 1, 1, 2, 1, 0], 3, 3, N.clues(p)), true);
  assert.equal(N.solved([0, 1, 0, 1, 1, 1, 0, 0, 0], 3, 3, N.clues(p)), false);
});

test('lookahead solves what line logic alone cannot, and rates it', () => {
  // Two crossing 1s in a 2×2 have two answers: no logic can settle them.
  const two = N.clues(N.parse(['#.', '.#']));
  assert.equal(N.solve(2, 2, two).solved, false);
  assert.equal(N.rate(2, 2, two), null);
  // The pack's pictures need no lookahead.
  const heart = N.parse(pack[0].puzzles[0].rows);
  assert.equal(N.rate(heart.w, heart.h, N.clues(heart)), 'easy');
});

const big = require('../public/nonograms/assets/1.8.2/big.js');
function unpack(b64, size) {
  const bytes = Buffer.from(b64, 'base64'), rows = [];
  for (let r = 0; r < size; r++) {
    let s = '';
    for (let c = 0; c < size; c++) { const i = r * size + c; s += bytes[i >> 3] & (128 >> (i & 7)) ? '#' : '.'; }
    rows.push(s);
  }
  return rows;
}

test('every big picture is square, unique by id and solvable by logic', () => {
  const ids = new Set(pack.flatMap((g) => g.puzzles.map((p) => p.id)));
  assert.ok(big.pictures.length >= 15);
  for (const pz of big.pictures) {
    assert.ok(!ids.has(pz.id), `duplicate id ${pz.id}`);
    ids.add(pz.id);
    assert.equal(pz.rows.length, pz.size);
    assert.ok(pz.rows.every((r) => r.length === pz.size && /^[#.]+$/.test(r)), pz.id);
    const p = N.parse(pz.rows), cl = N.clues(p);
    const s = N.solve(p.w, p.h, cl);
    assert.ok(s.solved, `${pz.id} can't be solved without guessing`);
    assert.equal(s.grid.join(''), p.cells.join(''), `${pz.id} solves to a different picture`);
  }
});

test('the hard pools hold hard grids with one logical answer', () => {
  for (const size of [15, 20, 25]) {
    const list = big.pools[size] || [];
    assert.ok(list.length >= 30, `pool ${size} has ${list.length}`);
    // Check a sample of each pool (all of them takes a while).
    for (const e of list.slice(0, 6)) {
      const rows = unpack(e.g, size), p = N.parse(rows), cl = N.clues(p);
      const s = N.solve(size, size, cl);
      assert.ok(s.solved && s.probes > 0, `a ${size}×${size} grid is not hard`);
      assert.equal(s.grid.join(''), p.cells.join(''));
      assert.ok(['hard', 'expert'].includes(e.d));
    }
  }
});

const chapters = require('../public/nonograms/assets/1.8.2/chapters.js');
const KEY = '123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

test('every colour chapter picture has one logical answer and a colour for each cell', () => {
  const ids = new Set(pack.flatMap((g) => g.puzzles.map((p) => p.id)).concat(big.pictures.map((p) => p.id)));
  let n = 0;
  for (const ch of chapters) {
    assert.ok(ch.id && ch.name && ch.puzzles.length >= 8, ch.id);
    for (const pz of ch.puzzles) {
      assert.ok(!ids.has(pz.id), `duplicate id ${pz.id}`);
      ids.add(pz.id); n++;
      assert.equal(pz.art.length, pz.h);
      for (const row of pz.art) {
        assert.equal(row.length, pz.w, pz.id);
        for (const c of row) if (c !== '.') assert.ok(pz.palette[KEY.indexOf(c)], `${pz.id}: no colour for ${c}`);
      }
      const rows = pz.art.map((r) => r.replace(/[^.]/g, '#')), p = N.parse(rows);
      const s = N.solve(p.w, p.h, N.clues(p));
      assert.ok(s.solved, `${pz.id} can't be solved without guessing`);
      assert.equal(s.grid.join(''), p.cells.join(''), pz.id);
    }
  }
  assert.ok(n >= 100, `only ${n} colour pictures`);
});

test('clue numbers grey once their run is closed off from either end', () => {
  // 0 unknown, 1 filled, 2 crossed
  assert.deepEqual(N.clueParts([1, 1, 2, 0, 0, 2, 1], [2, 1, 1]), [true, false, true]);
  assert.deepEqual(N.clueParts([1, 1, 2, 0, 0, 0, 1], [2, 1, 1]), [true, false, false]); // the last 1 could still grow
  assert.deepEqual(N.clueParts([1, 1, 0, 0, 0], [2, 1]), [false, false]); // the 2 isn't closed yet
  assert.deepEqual(N.clueParts([2, 1, 1, 2, 0], [2, 1]), [true, false]);
  assert.deepEqual(N.clueParts([1, 2, 1, 1, 0], [2, 1]), [false, false]); // a 1 where the 2 should be
  assert.deepEqual(N.clueParts([1, 1, 2, 1, 2], [2, 1]), [true, true]);
  assert.deepEqual(N.clueParts([0, 0, 0], []), []);
});

test('made puzzles round-trip through a share code', () => {
  global.Nonogram = N;
  const M = require('../public/nonograms/assets/1.8.2/maker.js');
  const p = { w: 7, h: 5, color: 3, name: 'Café ☕', cells: Array.from({ length: 35 }, (_, i) => (i * 7) % 3 === 0 ? 1 : 0) };
  const code = M.encode(p);
  assert.match(code, /^[A-Za-z0-9_\-.]+$/);
  assert.deepEqual(M.decode(code), p);
  assert.equal(M.decode('nonsense!'), null);
  assert.equal(M.decode(M.encode({ ...p, w: 40 })), null); // too wide
  const pz = M.toPuzzle(code);
  assert.equal(pz.rows.length, 5);
  assert.equal(pz.name, 'Café ☕');
  assert.equal(pz.id, M.toPuzzle(M.encode({ ...p, name: 'other' })).id); // the id is the picture, not the name
  // The checker: a heart has one answer; a 2×2 checkerboard patch has two.
  const heart = ['.#.#.', '#####', '#####', '.###.', '..#..'].join('').split('').map((c) => (c === '#' ? 1 : 0));
  assert.equal(M.verdict({ w: 5, h: 5, cells: heart }).kind, 'ok');
  const twoWays = new Array(25).fill(0); twoWays[0] = twoWays[6] = 1;
  assert.equal(M.verdict({ w: 5, h: 5, cells: twoWays }).kind, 'many');
  assert.equal(M.verdict({ w: 5, h: 5, cells: new Array(25).fill(0) }).kind, 'empty');
});
