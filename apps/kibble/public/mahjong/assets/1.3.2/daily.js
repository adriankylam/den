/* Mahjong daily challenge for Kibble: one board and one rule set a day, the
 * same for everyone. Pure functions, shared by the page and the tests.
 *
 * A day is a local date key 'YYYY-MM-DD'. Challenge #1 is 1 January 2026.
 * The seven challenges take turns, and the board comes from a seeded pick of
 * the built-in layouts with 100 or more tiles.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./mahjong.js'));
  else root.MahjongDaily = factory(root.Mahjong);
})(typeof self !== 'undefined' ? self : this, function (M) {
  'use strict';

  var EPOCH = Date.UTC(2026, 0, 1);

  // limit: seconds on the clock (0 = untimed). undo: whether undo is allowed.
  var CHALLENGES = [
    { id: 'golden', name: 'Golden tile', goal: 'Free the golden tile and match it.', undo: true },
    { id: 'spark', name: 'Spark tile', goal: 'Clear the board before time runs out. Matching the spark tile adds 20 seconds and lights a new one.', undo: true },
    { id: 'rush', name: 'Match rush', goal: 'Make the target number of matches before time runs out. The board doesn\'t have to be cleared.', undo: true },
    { id: 'fortune', name: 'Score chase', goal: 'Reach the target score before time runs out. Quick matches in a row raise the multiplier.', undo: false },
    { id: 'sand', name: 'Sand timer', goal: 'You start with 40 seconds. Every match adds 5, up to a minute. Clear the board in time.', undo: false },
    { id: 'sweep', name: 'Suit sweep', goal: 'Take off every tile of the marked suit before time runs out.', undo: true },
    { id: 'blackout', name: 'Blackout', goal: 'Only free tiles show their faces. Clear the board. Hints are allowed, undo is not.', undo: false },
  ];
  var BY_ID = {};
  CHALLENGES.forEach(function (c) { BY_ID[c.id] = c; });

  function key(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function dayNumber(k) {
    var p = k.split('-').map(Number);
    return Math.round((Date.UTC(p[0], p[1] - 1, p[2]) - EPOCH) / 86400000) + 1;
  }
  function fromNumber(n) {
    var d = new Date(EPOCH + (n - 1) * 86400000);
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }
  function hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0) || 1;
  }

  var SUITS = [{ name: 'dots', from: 0 }, { name: 'bamboo', from: 9 }, { name: 'numbers', from: 18 }];

  // Everything about one day's challenge.
  function forDay(k) {
    var n = dayNumber(k), seed = hash('kibble-mahjong-' + k), rand = M.seeded(seed);
    var big = M.LAYOUTS.filter(function (L) { return M.positions(L.id).length >= 100; });
    var L = big[Math.floor(rand() * big.length)];
    var c = CHALLENGES[((n - 1) % CHALLENGES.length + CHALLENGES.length) % CHALLENGES.length];
    var tiles = M.positions(L.id).length, pairs = tiles / 2;
    var rules = { limit: 0, target: 0, suit: null, start: 0, cap: 0 };
    if (c.id === 'spark') rules.limit = Math.round(tiles * 1.6);
    if (c.id === 'rush') { rules.target = Math.round(pairs * 0.45); rules.limit = rules.target * 6; }
    if (c.id === 'fortune') { rules.target = Math.round(pairs * 14 / 10) * 10; rules.limit = 150; }
    if (c.id === 'sand') { rules.limit = 40; rules.cap = 60; }
    if (c.id === 'sweep') { rules.suit = SUITS[Math.floor(rand() * 3)]; rules.limit = 150; }
    return { key: k, number: n, seed: seed, layout: L.id, challenge: c, rules: rules };
  }

  function suitOf(face) { return face < 9 ? 0 : face < 18 ? 1 : face < 27 ? 2 : -1; }

  /* ---------- Running a challenge ----------
   * run = { left (ms), score, mult, lastAt, matches, marks: { gold, spark },
   *         over: '' | 'won' | 'lost' }
   * Marks are tile indices. */

  // The hardest tile to reach: low down and covered the most.
  function deepest(st, rand) {
    var pos = M.positions(st.layout), best = [], bestScore = -1;
    pos.forEach(function (p, i) {
      if (st.gone[i]) return;
      var s = p.above.length * 3 + (p.left.length && p.right.length ? 2 : 0) - p.z;
      if (s > bestScore) { bestScore = s; best = [i]; } else if (s === bestScore) best.push(i);
    });
    return best[Math.floor(rand() * best.length)];
  }
  function randomTile(st, rand, not) {
    var list = [];
    st.gone.forEach(function (g, i) { if (!g && i !== not) list.push(i); });
    return list.length ? list[Math.floor(rand() * list.length)] : -1;
  }

  function start(day, st) {
    var rand = M.seeded(day.seed ^ 0x5bd1e995);
    var run = { left: day.rules.limit * 1000, score: 0, mult: 1, lastAt: 0, matches: 0, sparks: 0, marks: {}, over: '' };
    if (day.challenge.id === 'golden') run.marks.gold = deepest(st, rand);
    if (day.challenge.id === 'spark') run.marks.spark = randomTile(st, rand, -1);
    if (day.challenge.id === 'sand') run.left = day.rules.limit * 1000;
    return run;
  }

  // Called after a pair (a, b) comes off at time `now` (ms since the start).
  function matched(day, st, run, a, b, now) {
    var c = day.challenge.id, rand = M.seeded(day.seed + run.matches * 31 + 7);
    run.matches++;
    run.mult = run.lastAt && now - run.lastAt < 4000 ? Math.min(5, run.mult + 1) : 1;
    run.lastAt = now;
    run.score += 10 * run.mult;
    if (c === 'spark' && (a === run.marks.spark || b === run.marks.spark)) {
      run.left += 20000; run.sparks++; run.score += 50;
      run.marks.spark = randomTile(st, rand, -1);
    }
    if (c === 'sand') run.left = Math.min(day.rules.cap * 1000, run.left + 5000);
    return check(day, st, run);
  }

  function remainingSuit(day, st) {
    var s = day.rules.suit ? SUITS.indexOf(day.rules.suit) : -1, n = 0;
    st.faces.forEach(function (f, i) { if (!st.gone[i] && suitOf(f) === s) n++; });
    return n;
  }

  function check(day, st, run) {
    var c = day.challenge.id;
    if (run.over) return run.over;
    var done = c === 'golden' ? st.gone[run.marks.gold]
      : c === 'rush' ? run.matches >= day.rules.target
      : c === 'fortune' ? run.score >= day.rules.target
      : c === 'sweep' ? remainingSuit(day, st) === 0
      : M.won(st);
    if (done) run.over = 'won';
    else if (day.rules.limit && run.left <= 0) run.over = 'lost';
    return run.over;
  }

  // The day's score once it's won: points from matches plus a time bonus.
  function finalScore(day, run, elapsedMs) {
    var timeBonus = day.rules.limit ? Math.round(Math.max(0, run.left) / 100) : Math.max(0, 3000 - Math.round(elapsedMs / 100));
    return run.score + timeBonus + run.sparks * 100;
  }

  // Streaks from a results map { key: { won } }: the current run of won days
  // ending today (or yesterday, if today isn't won yet) and the best ever.
  function streaks(results, today) {
    var keys = Object.keys(results).filter(function (k) { return results[k].won; }).map(dayNumber).sort(function (a, b) { return a - b; });
    var best = 0, run = 0, prev = null;
    keys.forEach(function (n) { run = prev !== null && n === prev + 1 ? run + 1 : 1; best = Math.max(best, run); prev = n; });
    var t = dayNumber(today), cur = 0, set = {};
    keys.forEach(function (n) { set[n] = true; });
    var from = set[t] ? t : t - 1;
    while (set[from - cur]) cur++;
    return { current: cur, best: best };
  }

  return {
    CHALLENGES: CHALLENGES, BY_ID: BY_ID, SUITS: SUITS,
    key: key, dayNumber: dayNumber, fromNumber: fromNumber, forDay: forDay, suitOf: suitOf,
    start: start, matched: matched, check: check, remainingSuit: remainingSuit, finalScore: finalScore, streaks: streaks,
  };
});
