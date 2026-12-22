// Run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../public/solitaire/assets/1.4.0/cards.js');

const count = (st) => st.stock.length + st.waste.length + st.cells.filter(Boolean).length +
  st.found.reduce((n, f) => n + f.length, 0) + st.tab.reduce((n, p) => n + p.length, 0);

test('deals are complete, repeatable and laid out by the rules', () => {
  const k = S.deal('klondike', 7, { draw: 1 });
  assert.deepEqual(k.tab.map((p) => p.length), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(k.stock.length, 24);
  assert.ok(k.tab.every((p) => p[p.length - 1].up && p.slice(0, -1).every((x) => !x.up)));
  assert.equal(new Set(S.deal('klondike', 7).tab.flat().map((x) => x.c).concat(k.stock.map((x) => x.c))).size, 52);
  assert.deepEqual(S.deal('klondike', 7, { draw: 1 }), k);

  const sp = S.deal('spider', 3, { suits: 2 });
  assert.deepEqual(sp.tab.map((p) => p.length), [6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
  assert.equal(sp.stock.length, 50);
  assert.equal(count(sp), 104);
  assert.ok(sp.tab.flat().concat(sp.stock).every((x) => S.suit(x.c) < 2), 'two suits only');

  const fc = S.deal('freecell', 11);
  assert.deepEqual(fc.tab.map((p) => p.length), [7, 7, 7, 7, 6, 6, 6, 6]);
  assert.ok(fc.tab.flat().every((x) => x.up));
});

test('Klondike builds down in alternating colours, kings to empty columns', () => {
  const st = S.deal('klondike', 1);
  // Hand-made position: 7♥ on 8♠ is fine, 7♠ on 8♠ is not.
  st.tab[0] = [{ c: 7, up: true, u: 7 }];          // 8♠
  st.tab[1] = [{ c: 13 + 6, up: true, u: 19 }];    // 7♥
  st.tab[2] = [{ c: 6, up: true, u: 6 }];          // 7♠
  st.tab[3] = [];
  st.tab[4] = [{ c: 12, up: true, u: 12 }];        // K♠
  assert.equal(S.canMove(st, 't1', 0, 't0'), true);
  assert.equal(S.canMove(st, 't2', 0, 't0'), false);
  assert.equal(S.canMove(st, 't2', 0, 't3'), false);
  assert.equal(S.canMove(st, 't4', 0, 't3'), true);
  S.move(st, 't1', 0, 't0');
  assert.equal(st.tab[0].length, 2);
});

test('moving a card turns up the one underneath', () => {
  const st = S.deal('klondike', 2);
  st.tab[1] = [{ c: 30, up: false, u: 30 }, { c: 0, up: true, u: 0 }]; // A♠ on a face-down card
  st.found[0] = [];
  assert.equal(S.canMove(st, 't1', 1, 'f0'), true);
  const ev = S.move(st, 't1', 1, 'f0');
  assert.ok(st.tab[1][0].up);
  assert.ok(ev.some((e) => e.type === 'flip'));
});

test('the Klondike stock turns one or three, then recycles', () => {
  const one = S.deal('klondike', 5, { draw: 1 }), three = S.deal('klondike', 5, { draw: 3 });
  S.draw(one); S.draw(three);
  assert.equal(one.waste.length, 1);
  assert.equal(three.waste.length, 3);
  while (three.stock.length) S.draw(three);
  assert.equal(three.waste.length, 24);
  S.draw(three);
  assert.equal(three.stock.length, 24);
  assert.equal(three.passes, 1);
});

test('Spider deals a row only with no empty column, and lifts full runs', () => {
  const st = S.deal('spider', 9, { suits: 1 });
  st.tab[0] = [];
  assert.equal(S.canDraw(st), false);
  // A full K..A run of spades in column 0 goes to a foundation.
  st.tab[0] = Array.from({ length: 13 }, (_, i) => ({ c: 12 - i, up: true, u: 1000 + i }));
  const ev = S.settle(st);
  assert.ok(ev.some((e) => e.type === 'run'));
  assert.equal(st.tab[0].length, 0);
  assert.equal(st.found.filter((f) => f.length === 13).length, 1);
});

test('FreeCell limits how many cards move at once', () => {
  const st = S.deal('freecell', 4);
  assert.equal(S.capacity(st, false), 5);   // 4 free cells, no empty column
  st.cells = [1, 2, 3].map((c) => ({ c, up: true, u: c })).concat([null]);
  assert.equal(S.capacity(st, false), 2);
  st.tab[7] = [];
  assert.equal(S.capacity(st, false), 4);
  assert.equal(S.capacity(st, true), 2);
});

test('a greedy player wins some Klondike and Spider deals (the rules hang together)', () => {
  for (const [game, opts, min] of [['klondike', { draw: 1 }, 5], ['spider', { suits: 1 }, 5]]) {
    let wins = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const st = S.deal(game, seed, opts), seen = new Set();
      for (let step = 0; step < 2500; step++) {
        let a; while ((a = S.safeAuto(st))) S.move(st, a.from, a.idx, a.to);
        if (S.won(st)) { wins++; break; }
        let moved = false;
        for (const m of S.moves(st).filter((x) => x.score > -50)) {
          const t = S.clone(st); S.move(t, m.from, m.idx, m.to);
          const key = JSON.stringify([t.tab, t.waste.length, t.stock.length]);
          if (!seen.has(key)) { seen.add(key); S.move(st, m.from, m.idx, m.to); moved = true; break; }
        }
        if (!moved) { if (S.canDraw(st) && st.passes < 30) S.draw(st); else break; }
        assert.equal(count(st), game === 'spider' ? 104 : 52);
      }
    }
    assert.ok(wins >= min, `${game}: only ${wins} wins`);
  }
});
