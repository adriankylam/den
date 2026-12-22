// Run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../public/mahjong/assets/1.3.2/mahjong.js');

test('layouts have an even number of tiles, no overlaps, and nothing floating', () => {
  for (const L of M.LAYOUTS) {
    const pos = M.positions(L.id);
    assert.equal(pos.length % 2, 0, `${L.id} has an odd number of tiles`);
    assert.ok(pos.length <= 144, `${L.id} needs more than one set`);
    for (const p of pos) {
      for (const q of pos) if (p !== q && p.z === q.z) assert.ok(Math.abs(p.x - q.x) >= 2 || Math.abs(p.y - q.y) >= 2, `${L.id}: tiles overlap`);
      if (p.z > 0) assert.ok(p.below.length > 0, `${L.id}: a tile floats`);
    }
  }
  assert.equal(M.positions('turtle').length, 144);
});

test('faces match by kind, and any flower or season matches its own group', () => {
  assert.ok(M.matches(4, 4));
  assert.ok(!M.matches(4, 5));
  assert.ok(M.matches(34, 37) && M.matches(38, 41));
  assert.ok(!M.matches(37, 38));
  assert.equal(M.faceName(0), '1 dots');
  assert.equal(M.faceName(27), 'East wind');
});

test('deals use a full set, repeat for a seed, and can always be cleared', () => {
  for (const L of M.LAYOUTS) {
    for (let seed = 1; seed <= 12; seed++) {
      const st = M.deal(L.id, seed, true);
      assert.deepEqual(M.deal(L.id, seed, true), st);
      const counts = {};
      st.faces.forEach((f) => { counts[M.group(f)] = (counts[M.group(f)] || 0) + 1; });
      assert.ok(Object.values(counts).every((n) => n % 2 === 0), 'every face comes in pairs');
      if (L.id === 'turtle') assert.ok(Object.values(counts).every((n) => n === 4) && Object.keys(counts).length === 36);
      assert.ok(replay(st, st.order), `${L.id} seed ${seed} could not be cleared`);
    }
  }
});

test('free tiles follow the rules: open on top, and open on the left or right', () => {
  const st = M.deal('pup', 5);
  const pos = M.positions('pup');
  const free = M.freeList(st);
  // Pup: 8 x 6 with a 6 x 4 level on top. Free at the start: the 4 top-row ends
  // of the upper level, plus the bottom level's row ends (12), = 20.
  assert.equal(free.length, 20);
  for (const i of free) assert.ok(pos[i].z === 1 ? pos[i].x === 2 || pos[i].x === 12 : true);
  const middle = pos.findIndex((p) => p.z === 0 && p.x === 6 && p.y === 0);
  assert.ok(!M.free(st, middle), 'a tile with neighbours on both sides is stuck');
});

test('taking pairs, getting stuck and shuffling', () => {
  const st = M.deal('turtle', 99);
  const m = M.pairs(st)[0];
  assert.ok(M.remove(st, m.a, m.b));
  assert.equal(M.left(st), 142);
  assert.ok(!M.remove(st, m.a, m.b), 'a pair can only go once');
  // Play greedily until stuck or done; a reshuffle always leaves a board that can be cleared.
  while (!M.won(st) && M.pairs(st).length) { const p = M.pairs(st).pop(); M.remove(st, p.a, p.b); }
  if (!M.won(st)) {
    const before = M.left(st);
    const order = M.reshuffle(st, 7);
    if (order) {
      assert.equal(M.left(st), before);
      assert.ok(replay(st, order), 'a shuffled board can be cleared');
    }
  }
});

// Takes the pairs off in the given order; true if every one was a legal move
// and the board ends up clear.
function replay(start, order) {
  const st = M.clone(start);
  for (const [a, b] of order) if (!M.remove(st, a, b)) return false;
  return M.won(st);
}

const Ls = require('../public/mahjong/assets/1.3.2/layouts.js');
const D = require('../public/mahjong/assets/1.3.2/daily.js');

test('built-in layouts come in groups and have unique ids', () => {
  const ids = new Set();
  for (const L of M.LAYOUTS) {
    assert.ok(!ids.has(L.id), `duplicate ${L.id}`); ids.add(L.id);
    assert.ok(Ls.CATS.includes(L.cat), `${L.id} has no group`);
    assert.ok(M.positions(L.id).length >= 60, `${L.id} is too small`);
  }
  assert.ok(M.LAYOUTS.length >= 30);
});

test('generated layouts repeat for a seed, fit one set and can be cleared', () => {
  for (const size of Ls.SIZES) {
    for (let seed = 1; seed <= 25; seed++) {
      const id = 'g' + seed + (size === 'medium' ? '' : '-' + size);
      assert.deepEqual(Ls.parseGenerated(id), { seed, size });
      const L = Ls.find(id);
      assert.deepEqual(Ls.find(id).pos, L.pos);
      const n = M.positions(id).length;
      assert.ok(n % 2 === 0 && n <= 144 && n >= 20, `${id} has ${n} tiles`);
      const st = M.deal(id, seed, true);
      assert.ok(replay(st, st.order), `${id} could not be cleared`);
    }
  }
  assert.ok(!Ls.find('g0'));
});

test('random fill uses whole pairs', () => {
  const st = M.deal('turtle', 3, { fill: 'random' });
  assert.equal(st.fill, 'random');
  const counts = {};
  st.faces.forEach((f) => { assert.ok(f >= 0 && f < 42); counts[M.group(f)] = (counts[M.group(f)] || 0) + 1; });
  assert.ok(Object.values(counts).every((n) => n % 2 === 0));
});

test('daily challenge: same board all day, numbered, and scored', () => {
  const day = D.forDay('2026-03-05');
  assert.deepEqual(D.forDay('2026-03-05'), day);
  assert.equal(D.dayNumber('2026-01-01'), 1);
  assert.equal(day.number, D.dayNumber('2026-03-05'));
  assert.notEqual(D.forDay('2026-03-06').seed, day.seed);
  const types = new Set();
  for (let i = 0; i < 14; i++) types.add(D.forDay(D.key(new Date(2026, 4, 1 + i))).challenge.id);
  assert.equal(types.size, D.CHALLENGES.length, 'every challenge comes round within two weeks');
  for (const c of D.CHALLENGES) {
    let k = '2026-05-01', d = D.forDay(k), n = 0;
    while (d.challenge.id !== c.id && n++ < 20) { k = D.key(new Date(new Date(k + 'T12:00').getTime() + 864e5)); d = D.forDay(k); }
    const st = M.deal(d.layout, d.seed, true), run = D.start(d, st);
    let t = 0;
    for (const [a, b] of st.order) {
      if (D.check(d, st, run)) break;
      M.remove(st, a, b); t += 1000; D.matched(d, st, run, a, b, t);
    }
    assert.equal(D.check(d, st, run), 'won', `${c.id} should be won by clearing quickly`);
    assert.ok(D.finalScore(d, run, t) > 0);
  }
});

test('daily streaks count back from today', () => {
  const r = { '2026-05-01': { won: true }, '2026-05-02': { won: true }, '2026-05-03': { won: false }, '2026-05-04': { won: true }, '2026-05-05': { won: true }, '2026-05-06': { won: true } };
  assert.deepEqual(D.streaks(r, '2026-05-06'), { current: 3, best: 3 });
  assert.deepEqual(D.streaks(r, '2026-05-07'), { current: 3, best: 3 });
  assert.equal(D.streaks(r, '2026-05-09').current, 0);
});
