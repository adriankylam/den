/* Letters rules, with no DOM. Used by app.js in the browser and by
 * tests/letters.test.js in Node. Word lists and wheels are in words.js.
 *
 * A wheel has seven letter tiles: one in the middle and six around it. A word
 * is 4 to 7 letters, uses the middle letter, and uses each tile at most once
 * (a letter on two tiles can be used twice). Points: 4 letters 1, 5 letters 2,
 * 6 letters 3, 7 letters 5, and every tile used (the full wheel) 3 more. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./words.js'));
  else root.Letters = factory(root.LettersData);
})(typeof self !== 'undefined' ? self : this, function (DATA) {
  'use strict';

  function unpack(packed) {
    var set = new Set();
    Object.keys(packed).forEach(function (n) {
      var s = packed[n], len = +n;
      for (var i = 0; i < s.length; i += len) set.add(s.slice(i, i + len));
    });
    return set;
  }
  var ANSWERS = unpack(DATA.ANSWERS), BONUS = unpack(DATA.BONUS);
  var WHEELS = DATA.WHEELS.split(' ');
  var EPOCH = new Date(2026, 0, 1); // Letters #1, same start as Fetch

  var RANKS = [
    [0, 'Pup'], [0.08, 'Sniffer'], [0.2, 'Fetcher'], [0.35, 'Good dog'], [0.55, 'Clever dog'], [0.75, 'Best in show'], [1, 'Top dog'],
  ];

  function counts(w) { var c = {}; for (var i = 0; i < w.length; i++) c[w[i]] = (c[w[i]] || 0) + 1; return c; }
  function fits(word, pool) {
    var c = counts(word);
    for (var k in c) if ((pool[k] || 0) < c[k]) return false;
    return true;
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

  // Builds a wheel from "seed:middle". The outer letters are shuffled with a
  // fixed seed so everyone sees the same layout on the same day.
  function wheel(code, n) {
    var parts = code.split(':'), seed = parts[0], hub = parts[1];
    var outer = seed.split(''), at = outer.indexOf(hub);
    outer.splice(at, 1);
    var rand = seeded(n * 7919 + 17);
    for (var i = outer.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)); var t = outer[i]; outer[i] = outer[j]; outer[j] = t; }
    var pool = counts(seed), answers = [], bonus = [];
    ANSWERS.forEach(function (w) { if (w.indexOf(hub) >= 0 && fits(w, pool)) answers.push(w); });
    BONUS.forEach(function (w) { if (w.indexOf(hub) >= 0 && fits(w, pool)) bonus.push(w); });
    answers.sort(); bonus.sort();
    var total = 0;
    answers.forEach(function (w) { total += points(w); });
    return { code: code, n: n, hub: hub, outer: outer, pool: pool, answers: answers, bonus: bonus, total: total, seed: seed };
  }

  function points(w) { return (w.length === 7 ? 5 : w.length - 3) + (w.length === 7 ? 3 : 0); }

  function dayNumber(d) {
    var a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()), b = Date.UTC(EPOCH.getFullYear(), EPOCH.getMonth(), EPOCH.getDate());
    return Math.floor((a - b) / 864e5) + 1;
  }
  function daily(n) { return wheel(WHEELS[(n - 1) % WHEELS.length], n); }

  // Checks a guess. Returns { ok, code, points?, bonus? } where code is one of
  // short, long, letters, middle, unknown, found, good, bonus, wheel (full wheel).
  function check(w, word, found) {
    word = String(word).toLowerCase();
    if (word.length < 4) return { ok: false, code: 'short' };
    if (word.length > 7) return { ok: false, code: 'long' };
    if (!/^[a-z]+$/.test(word) || !fits(word, w.pool)) return { ok: false, code: 'letters' };
    if (word.indexOf(w.hub) < 0) return { ok: false, code: 'middle' };
    if (found && found.indexOf(word) >= 0) return { ok: false, code: 'found' };
    if (w.answers.indexOf(word) >= 0) return { ok: true, code: word.length === 7 ? 'wheel' : 'good', points: points(word) };
    if (w.bonus.indexOf(word) >= 0) return { ok: true, code: 'bonus', bonus: true, points: 0 };
    return { ok: false, code: 'unknown' };
  }

  function score(w, found) {
    var s = 0;
    found.forEach(function (x) { if (w.answers.indexOf(x) >= 0) s += points(x); });
    return s;
  }
  function rank(w, found) {
    var s = score(w, found), frac = w.total ? s / w.total : 0, r = 0;
    for (var i = 0; i < RANKS.length; i++) if (frac >= RANKS[i][0]) r = i;
    var next = RANKS[r + 1];
    return { index: r, name: RANKS[r][1], score: s, total: w.total, next: next ? { name: next[1], need: Math.ceil(next[0] * w.total) - s } : null };
  }

  return {
    RANKS: RANKS, WHEELS: WHEELS, wheel: wheel, daily: daily, dayNumber: dayNumber, check: check,
    points: points, score: score, rank: rank, seeded: seeded, isWord: function (x) { return ANSWERS.has(x) || BONUS.has(x); },
  };
});
