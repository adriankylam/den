/* Mahjong solitaire rules for Kibble: layouts, dealing, free tiles, shuffles.
 * Pure functions on plain data, so the page and the tests share them.
 *
 * Positions are in half-tile units: a tile at { x, y, z } covers x..x+2 and
 * y..y+2 on level z. A tile is free when nothing on the level above overlaps
 * it and its left or right side is open on its own level.
 *
 * Faces are numbers 0..41: 0-8 dots 1-9, 9-17 bamboo 1-9, 18-26 numbers 1-9,
 * 27-30 winds (east, south, west, north), 31-33 dragons (red, green, white),
 * 34-37 flowers, 38-41 seasons. A full set has four of each of 0-33 and one of
 * each flower and season (144 tiles). Any two flowers match, and any two
 * seasons match.
 *
 * Every deal is built backwards from an empty board (pairs are placed where
 * they could be the next pair taken off), so it can always be cleared.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Mahjong = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- Faces ---------- */

  var WINDS = ['East', 'South', 'West', 'North'];
  var DRAGONS = ['Red', 'Green', 'White'];
  var FLOWERS = ['Blossom', 'Tulip', 'Daisy', 'Lotus'];
  var SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];

  function group(f) { return f < 34 ? f : f < 38 ? 34 : 38; }
  function matches(a, b) { return group(a) === group(b); }
  function faceName(f) {
    if (f < 9) return (f + 1) + ' dots';
    if (f < 18) return (f - 8) + ' bamboo';
    if (f < 27) return 'Number ' + (f - 17);
    if (f < 31) return WINDS[f - 27] + ' wind';
    if (f < 34) return DRAGONS[f - 31] + ' dragon';
    if (f < 38) return FLOWERS[f - 34] + ' (flower)';
    return SEASONS[f - 38] + ' (season)';
  }

  /* ---------- Layouts (layouts.js) ---------- */

  var Layouts = typeof MahjongLayouts !== 'undefined' ? MahjongLayouts
    : typeof require === 'function' ? require('./layouts.js') : null;
  var LAYOUTS = Layouts.list();

  // Positions for a layout, sorted for drawing: lower levels first, then left
  // to right and top to bottom, so each tile's raised edge is covered by the
  // next one along. Each knows the tiles above, below and beside it.
  var cache = {};
  function positions(id) {
    id = layout(id).id;
    if (cache[id]) return cache[id];
    var list = Layouts.positionsOf(layout(id));
    list.sort(function (a, b) { return a.z - b.z || a.x - b.x || a.y - b.y; });
    var n = list.length;
    list.forEach(function (p, i) { p.i = i; p.above = []; p.below = []; p.left = []; p.right = []; });
    for (var a = 0; a < n; a++) for (var b = 0; b < n; b++) {
      if (a === b) continue;
      var p = list[a], q = list[b], dx = q.x - p.x, dy = Math.abs(q.y - p.y);
      if (dy >= 2) continue;
      if (q.z === p.z + 1 && Math.abs(dx) < 2) p.above.push(b);
      if (q.z === p.z - 1 && Math.abs(dx) < 2) p.below.push(b);
      if (q.z === p.z && dx === -2) p.left.push(b);
      if (q.z === p.z && dx === 2) p.right.push(b);
    }
    cache[id] = list;
    return list;
  }
  // A built-in layout by id, a generated one (g<seed>), or the Turtle.
  function layout(id) { return Layouts.find(id) || LAYOUTS[0]; }

  /* ---------- Random numbers ---------- */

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
  function shuffle(list, rand) {
    for (var i = list.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), t = list[i]; list[i] = list[j]; list[j] = t; }
    return list;
  }

  /* ---------- Free tiles ---------- */

  function none(list, present) { for (var i = 0; i < list.length; i++) if (present[list[i]]) return false; return true; }
  // present[i] is true for tiles still on the board.
  function isFree(pos, i, present) {
    var p = pos[i];
    return present[i] && none(p.above, present) && (none(p.left, present) || none(p.right, present));
  }

  /* ---------- Building a deal that can be cleared ---------- */

  // Places face pairs on the given positions, last pair taken off first.
  // A spot can take a tile once everything under it is placed and one of its
  // sides has nothing placed yet; both tiles of a pair must be free with each
  // other on the board. Each row grows outwards from its first tile, so no
  // gap is ever left that could only be filled between two placed tiles. Returns faces by position, or null if every try got
  // stuck (rare; the caller tries another seed).
  function build(pos, spots, pairs, rand) {
    var inSpots = {}, rowOf = rows(pos, spots, inSpots);
    for (var attempt = 0; attempt < 60; attempt++) {
      var placed = {}, faces = {}, order = [], left = spots.slice(), ok = true, rowCount = {};
      var can = function (i) {
        if (placed[i]) return false;
        var p = pos[i];
        for (var k = 0; k < p.below.length; k++) if (inSpots[p.below[k]] && !placed[p.below[k]]) return false;
        var l = none(p.left, placed), r = none(p.right, placed);
        if (!(l || r) || !none(p.above, placed)) return false;
        return !rowCount[rowOf[i]] || !l || !r;
      };
      var put = function (i) { placed[i] = true; rowCount[rowOf[i]] = (rowCount[rowOf[i]] || 0) + 1; };
      var plist = shuffle(pairs.slice(), rand);
      for (var n = 0; n < plist.length; n++) {
        var open = left.filter(can);
        if (open.length < 2) { ok = false; break; }
        var a = pick(open, pos, rand);
        put(a);
        var open2 = left.filter(function (i) { return can(i) && pos[i].below.indexOf(a) < 0; })
          .filter(function (i) { placed[i] = true; var fine = isFree(pos, a, placed); delete placed[i]; return fine; });
        if (!open2.length) { ok = false; break; }
        var b = pick(open2, pos, rand);
        put(b);
        faces[a] = plist[n][0]; faces[b] = plist[n][1];
        order.push([a, b]);
        left = left.filter(function (i) { return i !== a && i !== b; });
      }
      if (ok) return { faces: faces, order: order.reverse() };
    }
    return null;
  }
  // Rows among the given spots: tiles joined side by side on one level. A row
  // with a gap in it counts as two rows. Fills inSpots as it goes.
  function rows(pos, spots, inSpots) {
    var rowOf = {}, n = 0;
    spots.forEach(function (s) { inSpots[s] = true; });
    spots.forEach(function (s) {
      if (rowOf[s] != null) return;
      var stack = [s]; rowOf[s] = n;
      while (stack.length) {
        var t = pos[stack.pop()];
        t.left.concat(t.right).forEach(function (k) { if (inSpots[k] && rowOf[k] == null) { rowOf[k] = n; stack.push(k); } });
      }
      n++;
    });
    return rowOf;
  }
  function pick(open, pos, rand) {
    // Random, leaning a little towards higher levels: that gives fewer dead
    // ends on tall layouts.
    var total = 0, w = open.map(function (i) { var x = 1 + pos[i].z * 0.6; total += x; return x; });
    var r = rand() * total;
    for (var k = 0; k < open.length; k++) { r -= w[k]; if (r <= 0) return open[k]; }
    return open[open.length - 1];
  }

  // Face pairs for n tiles: two pairs of each ordinary face, and the flowers
  // and seasons in pairs, then the first n / 2 taken.
  function facePairs(n, rand) {
    // Faces go in as sets of four (two pairs), so on a small layout all four
    // of a face are on the board together.
    var sets = [];
    for (var f = 0; f < 34; f++) sets.push([[f, f], [f, f]]);
    sets.push([[34, 35], [36, 37]], [[38, 39], [40, 41]]);
    shuffle(sets, rand);
    return [].concat.apply([], sets).slice(0, n / 2);
  }

  // opts.fill: 'solvable' (default) builds the board backwards so it can be
  // cleared; 'random' just shuffles the tiles on, which may leave no way
  // through. With opts.withOrder the state also gets .order: the pairs in an
  // order that clears a solvable board (the tests use it).
  function deal(id, seed, opts) {
    if (opts === true) opts = { withOrder: true };
    opts = opts || {};
    var L = layout(id), pos = positions(L.id), spots = pos.map(function (p) { return p.i; });
    var st = { layout: L.id, seed: seed, fill: opts.fill === 'random' ? 'random' : 'solvable', faces: null, gone: spots.map(function () { return false; }), shuffles: 0, moves: 0 };
    if (st.fill === 'random') {
      var rand = seeded(seed), faces = [];
      facePairs(pos.length, rand).forEach(function (pr) { faces.push(pr[0], pr[1]); });
      st.faces = shuffle(faces, rand);
      return st;
    }
    for (var t = 0; t < 20; t++) {
      rand = seeded(seed + t * 7919);
      var b = build(pos, spots, facePairs(pos.length, rand), rand);
      if (b) {
        st.faces = spots.map(function (i) { return b.faces[i]; });
        if (opts.withOrder) st.order = b.order;
        return st;
      }
    }
    throw new Error('could not deal ' + id);
  }

  /* ---------- Playing ---------- */

  function present(st) { return st.gone.map(function (g) { return !g; }); }
  function free(st, i) { return isFree(positions(st.layout), i, present(st)); }
  function freeList(st) {
    var pos = positions(st.layout), pr = present(st), out = [];
    for (var i = 0; i < pos.length; i++) if (isFree(pos, i, pr)) out.push(i);
    return out;
  }
  function canPair(st, a, b) { return a !== b && !st.gone[a] && !st.gone[b] && matches(st.faces[a], st.faces[b]) && free(st, a) && free(st, b); }
  function remove(st, a, b) {
    if (!canPair(st, a, b)) return false;
    st.gone[a] = true; st.gone[b] = true; st.moves++;
    return true;
  }
  // Every free matching pair. Pairs on higher levels, and tiles that sit on
  // others, come first: taking those opens the most.
  function pairs(st) {
    var list = freeList(st), out = [], pos = positions(st.layout);
    for (var i = 0; i < list.length; i++) for (var j = i + 1; j < list.length; j++) {
      var a = list[i], b = list[j];
      if (matches(st.faces[a], st.faces[b])) out.push({ a: a, b: b, score: pos[a].below.length + pos[b].below.length + pos[a].z + pos[b].z });
    }
    out.sort(function (m, n) { return n.score - m.score; });
    return out;
  }
  function left(st) { return st.gone.filter(function (g) { return !g; }).length; }
  function won(st) { return left(st) === 0; }
  function stuck(st) { return !won(st) && pairs(st).length === 0; }

  // Deals the tiles still on the board again, onto the same spots, so the
  // rest can be cleared. Returns an order of pairs that clears them, or null
  // if it couldn't (only happens with a few tiles stacked on each other).
  function reshuffle(st, seed) {
    var pos = positions(st.layout), spots = [], byGroup = {}, pairsList = [];
    for (var i = 0; i < pos.length; i++) if (!st.gone[i]) {
      spots.push(i);
      var g = group(st.faces[i]);
      (byGroup[g] = byGroup[g] || []).push(st.faces[i]);
    }
    Object.keys(byGroup).forEach(function (g) { var l = byGroup[g]; for (var k = 0; k + 1 < l.length; k += 2) pairsList.push([l[k], l[k + 1]]); });
    for (var t = 0; t < 20; t++) {
      var rand = seeded(seed + t * 104729);
      var b = build(pos, spots, pairsList, rand);
      if (b) {
        spots.forEach(function (s) { st.faces[s] = b.faces[s]; });
        st.shuffles++;
        return b.order;
      }
    }
    return null;
  }

  function clone(st) { return JSON.parse(JSON.stringify(st)); }

  return {
    LAYOUTS: LAYOUTS, positions: positions, layout: layout,
    group: group, matches: matches, faceName: faceName,
    seeded: seeded, shuffle: shuffle, build: build, deal: deal,
    isFree: isFree, free: free, freeList: freeList, canPair: canPair, remove: remove,
    pairs: pairs, left: left, won: won, stuck: stuck, reshuffle: reshuffle, clone: clone,
  };
});
