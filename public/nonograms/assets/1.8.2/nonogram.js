/* Nonogram rules and solver, with no DOM. Used by app.js in the browser, by
 * tests/nonograms.test.js and by tools/check-nonograms.js in Node.
 *
 * A picture is an array of row strings, '#' filled and '.' empty.
 * A grid in play is an array of numbers, row by row: 0 empty, 1 filled, 2 crossed.
 * Clues are arrays of run lengths per row and per column ([] for a blank line). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Nonogram = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function runs(line) {
    var out = [], n = 0;
    for (var i = 0; i < line.length; i++) {
      if (line[i] === 1) n++;
      else if (n) { out.push(n); n = 0; }
    }
    if (n) out.push(n);
    return out;
  }

  function parse(rows) {
    var h = rows.length, w = rows[0].length, cells = [];
    for (var r = 0; r < h; r++) {
      if (rows[r].length !== w) throw new Error('row ' + r + ' is ' + rows[r].length + ' wide, expected ' + w);
      for (var c = 0; c < w; c++) cells.push(rows[r][c] === '#' ? 1 : 0);
    }
    return { w: w, h: h, cells: cells };
  }

  function row(cells, w, r) { return cells.slice(r * w, r * w + w); }
  function col(cells, w, h, c) { var out = []; for (var r = 0; r < h; r++) out.push(cells[r * w + c]); return out; }

  function clues(p) {
    var rowsOut = [], colsOut = [], r, c;
    for (r = 0; r < p.h; r++) rowsOut.push(runs(row(p.cells, p.w, r)));
    for (c = 0; c < p.w; c++) colsOut.push(runs(col(p.cells, p.w, p.h, c)));
    return { rows: rowsOut, cols: colsOut };
  }

  // Does a line in play (crosses count as empty) match its clue?
  function lineDone(line, clue) {
    var got = runs(line.map(function (v) { return v === 1 ? 1 : 0; }));
    if (got.length !== clue.length) return false;
    for (var i = 0; i < got.length; i++) if (got[i] !== clue[i]) return false;
    return true;
  }

  // Which clue numbers are already accounted for? Walks in from each end of
  // a line in play (0 unknown, 1 filled, 2 crossed) while every cell is
  // decided, matching closed runs to the clue in order. A run counts once a
  // cross or the edge closes it. A finished line (lineDone) greys them all.
  function clueParts(line, clue) {
    var done = clue.map(function () { return false; });
    if (!clue.length) return done;
    if (lineDone(line, clue) && line.indexOf(0) === -1) return done.map(function () { return true; });
    function walk(cells, order) {
      var k = 0, n = 0, i;
      for (i = 0; i < cells.length && k < order.length; i++) {
        if (cells[i] === 0) return;
        if (cells[i] === 1) n++;
        else if (n) { if (n !== clue[order[k]]) return; done[order[k]] = true; k++; n = 0; }
      }
      if (i === cells.length && n && k < order.length && n === clue[order[k]]) done[order[k]] = true;
    }
    var fwd = clue.map(function (_, i) { return i; });
    walk(line, fwd);
    walk(line.slice().reverse(), fwd.slice().reverse());
    return done;
  }

  // Solved when every row and column matches its clue. (Any grid that matches
  // all clues counts, though the puzzles here have exactly one.)
  function solved(grid, w, h, cl) {
    var r, c;
    for (r = 0; r < h; r++) if (!lineDone(row(grid, w, r), cl.rows[r])) return false;
    for (c = 0; c < w; c++) if (!lineDone(col(grid, w, h, c), cl.cols[c])) return false;
    return true;
  }

  /* ---------- Line solver ----------
   * Given a line of known cells (-1 unknown, 0 empty, 1 filled) and its clue,
   * returns the cells that every valid arrangement agrees on, or null if no
   * arrangement fits. Dynamic programming over (cell, block) positions. */
  function solveLine(line, clue) {
    var n = line.length, k = clue.length, i, j;
    // canFrom[i][j]: blocks j.. fit into cells i.. (memoised).
    var memo = {};
    function fits(i, j) {
      var key = i * 64 + j;
      if (key in memo) return memo[key];
      var ok;
      if (j === k) {
        ok = true;
        for (var t = i; t < n; t++) if (line[t] === 1) { ok = false; break; }
      } else {
        ok = false;
        var len = clue[j];
        // Option 1: cell i empty.
        if (i < n && line[i] !== 1 && fits(i + 1, j)) ok = true;
        // Option 2: block j starts at i.
        if (!ok && placeAt(i, len) && fits(i + len + (j + 1 < k ? 1 : 0), j + 1)) ok = true;
      }
      memo[key] = ok;
      return ok;
    }
    function placeAt(i, len) {
      if (i + len > n) return false;
      for (var t = i; t < i + len; t++) if (line[t] === 0) return false;
      if (i + len < n && line[i + len] === 1) return false;
      return true;
    }
    if (!fits(0, 0)) return null;
    // Walk all reachable states and mark which cells can be empty / filled.
    var canEmpty = new Array(n).fill(false), canFill = new Array(n).fill(false);
    var seen = {};
    var stack = [[0, 0]];
    while (stack.length) {
      var s = stack.pop(); i = s[0]; j = s[1];
      var key = i * 64 + j;
      if (seen[key]) continue;
      seen[key] = 1;
      if (j === k) { for (var t = i; t < n; t++) canEmpty[t] = true; continue; }
      if (i < n && line[i] !== 1 && fits(i + 1, j)) { canEmpty[i] = true; stack.push([i + 1, j]); }
      var len = clue[j], gap = j + 1 < k ? 1 : 0;
      if (placeAt(i, len) && fits(i + len + gap, j + 1)) {
        for (t = i; t < i + len; t++) canFill[t] = true;
        if (gap && i + len < n) canEmpty[i + len] = true;
        stack.push([i + len + gap, j + 1]);
      }
    }
    var out = [];
    for (i = 0; i < n; i++) out.push(canFill[i] && canEmpty[i] ? -1 : canFill[i] ? 1 : 0);
    return out;
  }

  // Repeated line solving. Returns { grid, contradiction, stuck }.
  function propagate(w, h, cl, grid) {
    grid = grid.slice();
    var dirtyR = new Array(h).fill(true), dirtyC = new Array(w).fill(true), changed = true;
    while (changed) {
      changed = false;
      for (var r = 0; r < h; r++) {
        if (!dirtyR[r]) continue;
        dirtyR[r] = false;
        var res = solveLine(row(grid, w, r), cl.rows[r]);
        if (!res) return { grid: grid, contradiction: true };
        for (var c = 0; c < w; c++) if (res[c] !== -1 && grid[r * w + c] === -1) { grid[r * w + c] = res[c]; dirtyC[c] = true; changed = true; }
      }
      for (c = 0; c < w; c++) {
        if (!dirtyC[c]) continue;
        dirtyC[c] = false;
        res = solveLine(col(grid, w, h, c), cl.cols[c]);
        if (!res) return { grid: grid, contradiction: true };
        for (r = 0; r < h; r++) if (res[r] !== -1 && grid[r * w + c] === -1) { grid[r * w + c] = res[r]; dirtyR[r] = true; changed = true; }
      }
    }
    return { grid: grid, contradiction: false, stuck: grid.indexOf(-1) >= 0 };
  }

  // Counts solutions, stopping at `limit` (default 2). Also reports whether
  // line logic alone was enough (no guessing), which is how hard it feels.
  function countSolutions(w, h, cl, limit) {
    limit = limit || 2;
    var found = 0, first = null, lineOnly = false;
    function go(grid, depth) {
      var p = propagate(w, h, cl, grid);
      if (p.contradiction) return;
      if (!p.stuck) {
        if (depth === 0) lineOnly = true;
        found++; if (!first) first = p.grid; return;
      }
      var i = p.grid.indexOf(-1);
      for (var v = 1; v >= 0 && found < limit; v--) {
        var g = p.grid.slice(); g[i] = v;
        go(g, depth + 1);
      }
    }
    go(new Array(w * h).fill(-1), 0);
    return { count: found, solution: first, lineOnly: lineOnly };
  }

  /* ---------- Lookahead and difficulty ----------
   * solve() is how a strong player works: line logic first; when stuck, try a
   * cell both ways and keep whatever follows from both (or the one way that
   * doesn't end in a contradiction). It never guesses. Returns the grid it
   * reached and how much lookahead it needed, which sets the difficulty:
   *   easy   line logic only, up to 10×10
   *   medium line logic only, bigger
   *   hard   needs lookahead a few times
   *   expert needs lookahead often (12+ times) */
  function solve(w, h, cl, maxMs) {
    var until = Date.now() + (maxMs || 20000);
    var p = propagate(w, h, cl, new Array(w * h).fill(-1));
    if (p.contradiction) return { solved: false, probes: 0 };
    var grid = p.grid, probes = 0;
    while (grid.indexOf(-1) >= 0) {
      if (Date.now() > until) return { solved: false, grid: grid, probes: probes, timeout: true };
      var progress = false;
      for (var i = 0; i < grid.length && !progress; i++) {
        if (grid[i] !== -1) continue;
        var a = grid.slice(); a[i] = 1; var ra = propagate(w, h, cl, a);
        var b = grid.slice(); b[i] = 0; var rb = propagate(w, h, cl, b);
        if (ra.contradiction && rb.contradiction) return { solved: false, probes: probes };
        var next = null;
        if (ra.contradiction) next = rb.grid;
        else if (rb.contradiction) next = ra.grid;
        else {
          // Cells both branches agree on are certain.
          var agree = grid.slice(), any = false;
          for (var k = 0; k < grid.length; k++) {
            if (grid[k] === -1 && ra.grid[k] !== -1 && ra.grid[k] === rb.grid[k]) { agree[k] = ra.grid[k]; any = true; }
          }
          if (any) { var rc = propagate(w, h, cl, agree); if (!rc.contradiction) next = rc.grid; }
        }
        if (next) { grid = next; probes++; progress = true; }
      }
      if (!progress) return { solved: false, grid: grid, probes: probes };
    }
    return { solved: true, grid: grid, probes: probes };
  }

  function rate(w, h, cl) {
    var s = solve(w, h, cl);
    if (!s.solved) return null;
    if (!s.probes) return w * h <= 100 ? 'easy' : 'medium';
    return s.probes >= 12 ? 'expert' : 'hard';
  }

  /* ---------- Random puzzles ----------
   * Makes a w×h picture with a unique solution that line logic alone can
   * solve (so it never needs a guess). To read as a design rather than noise,
   * the left half is random, mirrored onto the right, then smoothed once;
   * pictures that come out too full or too empty are skipped. */
  function generate(w, h, rand, maxTries) {
    rand = rand || Math.random;
    for (var t = 0; t < (maxTries || 500); t++) {
      var cells = [], r, c, i;
      for (r = 0; r < h; r++) for (c = 0; c < w; c++) {
        var m = Math.min(c, w - 1 - c);
        cells.push(c === m ? (rand() < 0.5 ? 1 : 0) : cells[r * w + m]);
      }
      var smooth = cells.slice();
      for (r = 0; r < h; r++) for (c = 0; c < w; c++) {
        var n = 0, tot = 0;
        for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
          var rr = r + dr, cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= h || cc >= w) continue;
          tot++; n += cells[rr * w + cc];
        }
        smooth[r * w + c] = n * 2 > tot ? 1 : n * 2 < tot ? 0 : cells[r * w + c];
      }
      var filled = 0;
      for (i = 0; i < smooth.length; i++) filled += smooth[i];
      if (filled < 0.42 * w * h || filled > 0.66 * w * h) continue;
      var p = { w: w, h: h, cells: smooth };
      var res = propagate(w, h, clues(p), new Array(w * h).fill(-1));
      if (!res.contradiction && !res.stuck) {
        var rowsOut = [];
        for (r = 0; r < h; r++) rowsOut.push(row(smooth, w, r).map(function (v) { return v ? '#' : '.'; }).join(''));
        return rowsOut;
      }
    }
    return null;
  }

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
    runs: runs, parse: parse, clues: clues, lineDone: lineDone, clueParts: clueParts, solved: solved,
    solveLine: solveLine, propagate: propagate, countSolutions: countSolutions, solve: solve, rate: rate,
    generate: generate, seeded: seeded, row: row, col: col,
  };
});
