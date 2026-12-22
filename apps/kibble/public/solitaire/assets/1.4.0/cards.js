/* Card solitaire rules for Kibble: Klondike, Spider and FreeCell.
 * Pure functions on a plain state object, so the page and the tests share them.
 *
 * A card is a number: suit * 13 + (rank - 1), with suits ♠ ♥ ♦ ♣ (0..3).
 * Spider uses two decks, so ids repeat; piles hold { c, up } objects.
 *
 * State: { game, opts, stock, waste, found[], tab[][], cells[], moves, seed }
 * A pile address is a string: 'stock', 'waste', 'f0'..'f7', 't0'..'t9', 'c0'..'c3'.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Solitaire = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SUITS = ['♠', '♥', '♦', '♣'];
  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  function suit(c) { return Math.floor(c / 13) % 4; }
  function rank(c) { return c % 13 + 1; }
  function red(c) { var s = suit(c); return s === 1 || s === 2; }
  function name(c) { return RANKS[rank(c) - 1] + SUITS[suit(c)]; }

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

  /* ---------- Dealing ---------- */

  function deal(game, seed, opts) {
    opts = opts || {};
    var rand = seeded(seed), deck = [], i, s;
    var st = { game: game, opts: opts, seed: seed, stock: [], waste: [], found: [], tab: [], cells: [], moves: 0, passes: 0 };
    if (game === 'spider') {
      var suits = opts.suits === 1 ? [0] : opts.suits === 2 ? [0, 1] : [0, 1, 2, 3];
      for (i = 0; i < 104; i++) { s = suits[Math.floor(i / 13) % suits.length]; deck.push(s * 13 + i % 13); }
      shuffle(deck, rand);
      for (i = 0; i < 10; i++) st.tab.push([]);
      deck = deck.map(function (c, k) { return { c: c, up: false, u: k }; });
      for (i = 0; i < 54; i++) st.tab[i % 10].push(deck.pop());
      st.stock = deck;
      st.tab.forEach(function (p) { p[p.length - 1].up = true; });
      for (i = 0; i < 8; i++) st.found.push([]);
    } else {
      for (i = 0; i < 52; i++) deck.push(i);
      shuffle(deck, rand);
      for (i = 0; i < 4; i++) st.found.push([]);
      if (game === 'freecell') {
        for (i = 0; i < 8; i++) st.tab.push([]);
        for (i = 0; i < 52; i++) st.tab[i % 8].push({ c: deck[i], up: true, u: deck[i] });
        st.cells = [null, null, null, null];
      } else {
        for (i = 0; i < 7; i++) st.tab.push([]);
        deck = deck.map(function (c) { return { c: c, up: false, u: c }; });
        for (var r = 0; r < 7; r++) for (i = r; i < 7; i++) { var d = deck.pop(); d.up = i === r; st.tab[i].push(d); }
        st.stock = deck;
      }
    }
    return st;
  }

  function clone(st) { return JSON.parse(JSON.stringify(st)); }

  /* ---------- Reading piles ---------- */

  function pile(st, at) {
    if (at === 'stock') return st.stock;
    if (at === 'waste') return st.waste;
    var k = +at.slice(1);
    if (at[0] === 'f') return st.found[k];
    if (at[0] === 't') return st.tab[k];
    if (at[0] === 'c') return st.cells[k] ? [st.cells[k]] : [];
    return null;
  }
  function top(p) { return p.length ? p[p.length - 1] : null; }

  // Is p[from..] a run that can be picked up and moved together?
  function movableRun(st, p, from) {
    if (from < 0 || from >= p.length || !p[from].up) return false;
    for (var i = from + 1; i < p.length; i++) {
      var a = p[i - 1].c, b = p[i].c;
      if (rank(a) !== rank(b) + 1) return false;
      if (st.game === 'spider' ? suit(a) !== suit(b) : red(a) === red(b)) return false;
    }
    return true;
  }

  // FreeCell: how many cards a move may carry, given free cells and empty
  // columns (moving into an empty column doesn't count that column).
  function capacity(st, toEmpty) {
    var free = st.cells.filter(function (c) { return !c; }).length;
    var empty = st.tab.filter(function (p) { return !p.length; }).length - (toEmpty ? 1 : 0);
    return (free + 1) * Math.pow(2, Math.max(0, empty));
  }

  /* ---------- Moves ---------- */

  // Can the cards from index `idx` of pile `from` go onto pile `to`?
  function canMove(st, from, idx, to) {
    if (from === to || to === 'stock' || to === 'waste') return false;
    var src = pile(st, from), dst = pile(st, to);
    if (!src || !dst || idx < 0 || idx >= src.length) return false;
    var n = src.length - idx, card = src[idx];
    if (!card.up) return false;
    if (from[0] === 'f' && st.game === 'spider') return false;
    if (from[0] !== 't' && n !== 1) return false;
    if (from[0] === 't' && !movableRun(st, src, idx)) return false;
    var t = top(dst);
    if (to[0] === 'f') {
      if (st.game === 'spider' || n !== 1) return false;
      return t ? suit(t.c) === suit(card.c) && rank(card.c) === rank(t.c) + 1 : rank(card.c) === 1;
    }
    if (to[0] === 'c') return n === 1 && !st.cells[+to.slice(1)];
    // Tableau.
    if (st.game === 'freecell' && n > capacity(st, !t)) return false;
    if (!t) return st.game === 'klondike' ? rank(card.c) === 13 : true;
    if (rank(t.c) !== rank(card.c) + 1) return false;
    return st.game === 'spider' ? true : red(t.c) !== red(card.c);
  }

  // Applies a move (assumed legal). Returns a list of things that happened,
  // for animation and scoring: 'flip', 'run' (spider run completed).
  function move(st, from, idx, to) {
    var src = pile(st, from), cards;
    if (from[0] === 'c') { cards = [st.cells[+from.slice(1)]]; st.cells[+from.slice(1)] = null; }
    else cards = src.splice(idx, src.length - idx);
    if (to[0] === 'c') st.cells[+to.slice(1)] = cards[0];
    else Array.prototype.push.apply(pile(st, to), cards);
    st.moves++;
    return settle(st);
  }

  // After a move: turn up exposed cards and lift completed Spider runs.
  function settle(st) {
    var events = [];
    st.tab.forEach(function (p, k) {
      if (st.game === 'spider' && p.length >= 13) {
        var i = p.length - 13;
        if (rank(p[i].c) === 13 && movableRun(st, p, i)) {
          var run = p.splice(i, 13), f = st.found.findIndex(function (x) { return !x.length; });
          st.found[f] = run;
          events.push({ type: 'run', from: 't' + k, to: 'f' + f });
        }
      }
      var t = top(p);
      if (t && !t.up) { t.up = true; events.push({ type: 'flip', at: 't' + k }); }
    });
    return events;
  }

  // Stock: Klondike turns 1 or 3 to the waste (or recycles it); Spider deals a
  // card to every column, and only when none is empty.
  function canDraw(st) {
    if (st.game === 'klondike') return st.stock.length > 0 || st.waste.length > 0;
    if (st.game === 'spider') return st.stock.length > 0 && st.tab.every(function (p) { return p.length > 0; });
    return false;
  }
  function draw(st) {
    if (!canDraw(st)) return [];
    st.moves++;
    if (st.game === 'spider') {
      st.tab.forEach(function (p) { var c = st.stock.pop(); c.up = true; p.push(c); });
      return settle(st);
    }
    if (!st.stock.length) {
      st.stock = st.waste.reverse().map(function (x) { x.up = false; return x; });
      st.waste = []; st.passes++;
      return [{ type: 'recycle' }];
    }
    var n = Math.min(st.opts.draw === 3 ? 3 : 1, st.stock.length);
    for (var i = 0; i < n; i++) { var c = st.stock.pop(); c.up = true; st.waste.push(c); }
    return [];
  }

  function won(st) {
    if (st.game === 'spider') return st.found.every(function (f) { return f.length === 13; });
    return st.found.every(function (f) { return f.length === 13; });
  }

  /* ---------- Helpers for the page ---------- */

  // Every legal move, best first: to a foundation, then ones that turn up a
  // card or empty a column, then the rest. Used for hints and tap-to-move.
  function moves(st) {
    var out = [], sources = [];
    if (st.waste.length) sources.push(['waste', st.waste.length - 1]);
    st.cells.forEach(function (c, k) { if (c) sources.push(['c' + k, 0]); });
    st.tab.forEach(function (p, k) { for (var i = 0; i < p.length; i++) if (movableRun(st, p, i)) sources.push(['t' + k, i]); });
    if (st.game === 'klondike') st.found.forEach(function (f, k) { if (f.length) sources.push(['f' + k, f.length - 1]); });
    var targets = [];
    st.found.forEach(function (f, k) { targets.push('f' + k); });
    st.tab.forEach(function (p, k) { targets.push('t' + k); });
    st.cells.forEach(function (c, k) { targets.push('c' + k); });
    sources.forEach(function (s) {
      targets.forEach(function (to) {
        if (!canMove(st, s[0], s[1], to)) return;
        var src = pile(st, s[0]), dst = pile(st, to), score = 0;
        if (to[0] === 'f') score = 100;
        else if (s[0][0] === 'f') score = -50;
        else if (to[0] === 'c') score = -20;
        else {
          if (s[0][0] === 't' && s[1] > 0 && !src[s[1] - 1].up) score += 60;     // turns a card up
          if (s[0][0] === 't' && s[1] === 0 && dst.length) score += 40;          // empties a column
          if (s[0][0] === 't' && s[1] === 0 && !dst.length) score -= 200;        // pointless shuffle
          if (s[0][0] === 't' && s[1] > 0 && src[s[1] - 1].up && !dst.length) score -= 30;
          if (st.game === 'spider' && dst.length && suit(top(dst).c) === suit(src[s[1]].c)) score += 25;
          if (s[0][0] === 't' && s[1] > 0 && src[s[1] - 1].up && st.game !== 'freecell') {
            // Moving within a run that is already built only helps if it frees something.
            var under = src[s[1] - 1].c, card = src[s[1]].c;
            if (rank(under) === rank(card) + 1 && (st.game === 'spider' ? suit(under) === suit(card) : red(under) !== red(card))) score -= 80;
          }
          if (s[0] === 'waste') score += 10;
        }
        out.push({ from: s[0], idx: s[1], to: to, score: score });
      });
    });
    out.sort(function (a, b) { return b.score - a.score; });
    return out;
  }

  // Where should a tapped card go? The best legal move for that card.
  function bestMoveFor(st, from, idx) {
    var list = moves(st).filter(function (m) { return m.from === from && m.idx === idx; });
    return list.length ? list[0] : null;
  }

  // Cards that can safely go up to the foundations now (no lower card of the
  // other colour still needs them to build on).
  function safeAuto(st) {
    if (st.game === 'spider') return null;
    var h = [0, 0, 0, 0];
    st.found.forEach(function (f) { if (f.length) h[suit(f[0].c)] = f.length; });
    var low = [Math.min(h[0], h[3]), Math.min(h[1], h[2])]; // black, red
    var sources = [];
    if (st.waste.length) sources.push(['waste', st.waste.length - 1]);
    st.cells.forEach(function (c, k) { if (c) sources.push(['c' + k, 0]); });
    st.tab.forEach(function (p, k) { if (p.length) sources.push(['t' + k, p.length - 1]); });
    for (var i = 0; i < sources.length; i++) {
      var p = pile(st, sources[i][0]), card = p[sources[i][1]];
      if (!card || !card.up) continue;
      var r = rank(card.c), other = red(card.c) ? low[0] : low[1];
      if (r > 2 && r > other + 1) continue;
      for (var f = 0; f < st.found.length; f++) if (canMove(st, sources[i][0], sources[i][1], 'f' + f)) return { from: sources[i][0], idx: sources[i][1], to: 'f' + f };
    }
    return null;
  }

  // Nothing left can block: Klondike with every card face up and the stock
  // used, or FreeCell with every column running high to low. The rest can be
  // played up automatically.
  function canFinish(st) {
    if (st.game === 'spider') return false;
    if (st.stock.length || st.waste.length > 1) return false;
    if (st.game === 'freecell') // each column already runs high to low
      return st.tab.every(function (p) { for (var i = 1; i < p.length; i++) if (rank(p[i].c) > rank(p[i - 1].c)) return false; return true; });
    return st.tab.every(function (p) { return p.every(function (x) { return x.up; }); });
  }

  return {
    SUITS: SUITS, RANKS: RANKS, suit: suit, rank: rank, red: red, name: name, seeded: seeded,
    deal: deal, clone: clone, pile: pile, top: top, movableRun: movableRun, capacity: capacity,
    canMove: canMove, move: move, settle: settle, canDraw: canDraw, draw: draw, won: won, moves: moves,
    bestMoveFor: bestMoveFor, safeAuto: safeAuto, canFinish: canFinish,
  };
});
