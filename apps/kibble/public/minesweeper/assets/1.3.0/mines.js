/* Minesweeper rules, with no DOM. Used by app.js in the browser and by
 * tests/minesweeper.test.js in Node.
 *
 * A board is a plain object (so it can be saved as JSON):
 *   { rows, cols, mines, mine: [0|1], open: [0|1], flag: [0|1],
 *     status: 'ready' | 'playing' | 'won' | 'lost', placed, boom, noGuess }
 * Cells are numbered row by row: i = r * cols + c.
 * Mines are placed on the first reveal, never on or next to that cell, so the
 * first click always opens an area. With noGuess, boards are regenerated until
 * the solver below can clear them from that first click by logic alone. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Mines = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LEVELS = {
    easy: { rows: 9, cols: 9, mines: 10 },
    medium: { rows: 16, cols: 16, mines: 40 },
    hard: { rows: 16, cols: 30, mines: 99 },
  };

  function create(rows, cols, mines, noGuess) {
    var n = rows * cols;
    return {
      rows: rows, cols: cols, mines: Math.min(mines, n - 1),
      mine: zeros(n), open: zeros(n), flag: zeros(n),
      status: 'ready', placed: false, boom: -1, noGuess: !!noGuess,
    };
  }
  function zeros(n) { var a = new Array(n); for (var i = 0; i < n; i++) a[i] = 0; return a; }

  function neighbours(b, i) {
    var r = (i / b.cols) | 0, c = i % b.cols, out = [];
    for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      var rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < b.rows && cc >= 0 && cc < b.cols) out.push(rr * b.cols + cc);
    }
    return out;
  }

  function count(b, i) {
    var nb = neighbours(b, i), k = 0;
    for (var j = 0; j < nb.length; j++) k += b.mine[nb[j]];
    return k;
  }

  // Puts the mines at random, keeping `safe` (and its neighbours, when there
  // is room) clear.
  function scatter(b, safe, rand) {
    var n = b.rows * b.cols, keep = {}, i;
    keep[safe] = 1;
    var nb = neighbours(b, safe);
    if (n - nb.length - 1 >= b.mines) for (i = 0; i < nb.length; i++) keep[nb[i]] = 1;
    var spots = [];
    for (i = 0; i < n; i++) if (!keep[i]) spots.push(i);
    for (i = 0; i < n; i++) b.mine[i] = 0;
    for (i = 0; i < b.mines; i++) {
      var j = i + Math.floor(rand() * (spots.length - i));
      var t = spots[i]; spots[i] = spots[j]; spots[j] = t;
      b.mine[spots[i]] = 1;
    }
  }

  // Places the mines for a first reveal at `safe`. Returns how many boards it
  // tried. With noGuess it keeps trying until one is solvable or the time
  // budget runs out (then it plays the last board, which may need a guess).
  function place(b, safe, rand, budgetMs) {
    rand = rand || Math.random;
    var tries = 0, until = Date.now() + (budgetMs == null ? 1500 : budgetMs);
    do {
      scatter(b, safe, rand);
      tries++;
    } while (b.noGuess && !solvable(b, safe) && Date.now() < until);
    b.placed = true;
    b.status = 'playing';
    return tries;
  }

  // Opens cell i (and spreads through blank areas). Returns the cells opened.
  function reveal(b, i, rand) {
    if (b.status === 'won' || b.status === 'lost' || b.open[i] || b.flag[i]) return [];
    if (!b.placed) place(b, i, rand);
    if (b.mine[i]) {
      b.open[i] = 1; b.boom = i; b.status = 'lost';
      return [i];
    }
    var opened = [], stack = [i];
    while (stack.length) {
      var j = stack.pop();
      if (b.open[j] || b.flag[j]) continue;
      b.open[j] = 1; opened.push(j);
      if (count(b, j) === 0) {
        var nb = neighbours(b, j);
        for (var k = 0; k < nb.length; k++) if (!b.open[nb[k]] && !b.mine[nb[k]]) stack.push(nb[k]);
      }
    }
    checkWin(b);
    return opened;
  }

  // On an open number whose flags all sit around it, opens the other
  // neighbours. Returns the cells opened.
  function chord(b, i) {
    if (b.status !== 'playing' || !b.open[i]) return [];
    var nb = neighbours(b, i), flags = 0, k;
    for (k = 0; k < nb.length; k++) flags += b.flag[nb[k]];
    if (flags !== count(b, i) || flags === 0) return [];
    var opened = [];
    for (k = 0; k < nb.length && b.status === 'playing'; k++) {
      if (!b.open[nb[k]] && !b.flag[nb[k]]) opened = opened.concat(reveal(b, nb[k]));
    }
    return opened;
  }

  function toggleFlag(b, i) {
    if (b.status === 'won' || b.status === 'lost' || b.open[i]) return false;
    b.flag[i] = b.flag[i] ? 0 : 1;
    return true;
  }

  function flagsLeft(b) {
    var f = 0;
    for (var i = 0; i < b.flag.length; i++) f += b.flag[i];
    return b.mines - f;
  }

  function checkWin(b) {
    if (b.status !== 'playing') return;
    for (var i = 0; i < b.mine.length; i++) if (!b.mine[i] && !b.open[i]) return;
    b.status = 'won';
    for (i = 0; i < b.mine.length; i++) if (b.mine[i]) b.flag[i] = 1;
  }

  /* ---------- Solver ----------
   * Plays the board from `start` the way a careful person would, using only
   * what's visible: single-cell rules, subset rules between pairs of numbers,
   * and the total mine count at the end. Returns true if it can open every
   * safe cell without guessing. Used to make no-guess boards and in tests. */
  function solvable(b, start) {
    var n = b.rows * b.cols, open = zeros(n), known = zeros(n); // known: 1 = mine found
    var nbs = new Array(n), num = new Array(n), i;
    for (i = 0; i < n; i++) { nbs[i] = neighbours(b, i); num[i] = b.mine[i] ? -1 : count(b, i); }
    var safeLeft = n - b.mines;

    function openCell(i) {
      var stack = [i];
      while (stack.length) {
        var j = stack.pop();
        if (open[j]) continue;
        if (b.mine[j]) return false; // the solver never does this; guards a bug
        open[j] = 1; safeLeft--;
        if (num[j] === 0) for (var k = 0; k < nbs[j].length; k++) if (!open[nbs[j][k]]) stack.push(nbs[j][k]);
      }
      return true;
    }
    if (!openCell(start)) return false;

    // For an open number: the unknown neighbours and how many mines remain among them.
    function constraint(i) {
      var cells = [], need = num[i];
      for (var k = 0; k < nbs[i].length; k++) {
        var j = nbs[i][k];
        if (known[j]) need--;
        else if (!open[j]) cells.push(j);
      }
      return { cells: cells, need: need };
    }

    var progress = true;
    while (safeLeft > 0 && progress) {
      progress = false;
      var cons = [];
      for (i = 0; i < n; i++) {
        if (!open[i] || num[i] === 0) continue;
        var c = constraint(i);
        if (!c.cells.length) continue;
        if (c.need === 0) { c.cells.forEach(function (j) { if (!open[j]) openCell(j); }); progress = true; }
        else if (c.need === c.cells.length) { c.cells.forEach(function (j) { known[j] = 1; }); progress = true; }
        else cons.push(c);
      }
      if (progress) continue;

      // Subset rule: if A's cells are all in B's, B minus A holds need(B) - need(A) mines.
      for (var x = 0; x < cons.length && !progress; x++) {
        var A = cons[x], setA = {};
        A.cells.forEach(function (j) { setA[j] = 1; });
        for (var y = 0; y < cons.length && !progress; y++) {
          if (x === y) continue;
          var B = cons[y];
          if (B.cells.length <= A.cells.length) continue;
          var inside = 0, rest = [];
          B.cells.forEach(function (j) { if (setA[j]) inside++; else rest.push(j); });
          if (inside !== A.cells.length) continue;
          var d = B.need - A.need;
          if (d === 0) { rest.forEach(function (j) { if (!open[j]) openCell(j); }); progress = true; }
          else if (d === rest.length) { rest.forEach(function (j) { known[j] = 1; }); progress = true; }
        }
      }
      if (progress) continue;

      // Overlap rule: when A and B share cells S, S holds between
      // need(A) - |A only| and min(|S|, need(A)) mines, so B's own cells hold
      // between need(B) - max and need(B) - min. If that pins them, act.
      for (x = 0; x < cons.length && !progress; x++) {
        A = cons[x]; setA = {};
        A.cells.forEach(function (j) { setA[j] = 1; });
        for (y = 0; y < cons.length && !progress; y++) {
          if (x === y) continue;
          B = cons[y];
          var shared = 0, bOnly = [];
          B.cells.forEach(function (j) { if (setA[j]) shared++; else bOnly.push(j); });
          if (!shared || !bOnly.length) continue;
          var minShared = Math.max(0, A.need - (A.cells.length - shared));
          var maxShared = Math.min(shared, A.need);
          if (B.need - maxShared === bOnly.length) { bOnly.forEach(function (j) { known[j] = 1; }); progress = true; }
          else if (B.need - minShared === 0) { bOnly.forEach(function (j) { if (!open[j]) openCell(j); }); progress = true; }
        }
      }
      if (progress) continue;

      // Mine count: if every remaining mine is already found, open the rest;
      // if the unknown cells are exactly the remaining mines, mark them.
      var found = 0, unknown = [];
      for (i = 0; i < n; i++) { if (known[i]) found++; else if (!open[i]) unknown.push(i); }
      if (found === b.mines && unknown.length) { unknown.forEach(function (j) { if (!open[j]) openCell(j); }); progress = true; }
      else if (unknown.length && unknown.length === b.mines - found) { unknown.forEach(function (j) { known[j] = 1; }); progress = true; }
    }
    return safeLeft === 0;
  }

  // Checks a saved board before using it. Returns it, or null.
  function validate(b) {
    if (!b || typeof b !== 'object') return null;
    var n = b.rows * b.cols;
    if (!(b.rows >= 2 && b.rows <= 40 && b.cols >= 2 && b.cols <= 40)) return null;
    if (!['mine', 'open', 'flag'].every(function (k) { return Array.isArray(b[k]) && b[k].length === n; })) return null;
    if (['ready', 'playing', 'won', 'lost'].indexOf(b.status) < 0) return null;
    return b;
  }

  // Seeded random numbers (mulberry32), for tests and repeatable boards.
  function seeded(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  return {
    LEVELS: LEVELS, create: create, neighbours: neighbours, count: count, place: place,
    reveal: reveal, chord: chord, toggleFlag: toggleFlag, flagsLeft: flagsLeft,
    solvable: solvable, validate: validate, seeded: seeded,
  };
});
