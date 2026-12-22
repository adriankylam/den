// Mahjong page for Kibble. Rules in mahjong.js, layouts in layouts.js, the
// daily challenge in daily.js, tile faces in tiles.js, sounds in sound.js.
// This file draws the board and runs everything on the page: games in three
// modes, the daily challenge, the layout picker and generator, settings,
// stats, the tutorial, zen mode, zoom, keyboard play and saving.
(function () {
  'use strict';

  var M = Mahjong, D = MahjongDaily, Ls = MahjongLayouts, T = MahjongTiles, Snd = MahjongSound;
  var PREFS = 'mahjong:prefs', STATS = 'mahjong:stats', GAME = 'mahjong:game:', DAILY = 'mahjong:daily', DAILY_GAME = 'mahjong:daily:game';
  var MODES = { easy: 'Easy', standard: 'Standard', expert: 'Expert' };
  var FELTS = [['', 'Kibble (follows the theme)'], ['sage', 'Sage'], ['forest', 'Forest'], ['sky', 'Sky'], ['navy', 'Navy'], ['ocean', 'Ocean'], ['plum', 'Plum'], ['sand', 'Sand'], ['rose', 'Rose'], ['mahogany', 'Mahogany'], ['slate', 'Slate'], ['pearl', 'Pearl'], ['onyx', 'Onyx']];
  var PATTERNS = [['', 'None'], ['dots', 'Dots'], ['grid', 'Grid'], ['lines', 'Stripes'], ['weave', 'Weave'], ['waves', 'Waves'], ['scales', 'Scales']];
  var ZOOMS = [1, 1.5, 2];
  var $ = function (q) { return document.querySelector(q); };
  var $$ = function (q) { return Array.prototype.slice.call(document.querySelectorAll(q)); };
  var html = document.documentElement, board = $('#board'), felt = $('#felt');

  /* ---------- Storage ---------- */

  var store = (function () {
    try { localStorage.setItem('mahjong:test', '1'); localStorage.removeItem('mahjong:test'); return localStorage; }
    catch (e) { return null; }
  })();
  function read(k, d) { if (!store) return d; try { var v = JSON.parse(store.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function write(k, v) { if (store) try { store.setItem(k, JSON.stringify(v)); } catch (e) { /* full */ } }

  var prefs = Object.assign({
    layout: 'turtle', mode: 'easy', kind: 'play', random: false, dim: true, clock: true,
    set: 'classic', tone: 'ivory', felt: '', pattern: '', d3: true, shadows: true, contrast: false,
    anim: true, hintanim: true, confetti: true, sound: false, music: false, rotate: true,
    zoom: 1, genSize: 'medium', tutorialSeen: false,
    pairsCount: true, confirmNew: true, vibrate: true,
  }, read(PREFS, {}));
  if (!MODES[prefs.mode]) prefs.mode = 'easy';
  function savePrefs() { write(PREFS, prefs); }
  var stats = read(STATS, {});
  var daily = Object.assign({ results: {}, best: {} }, read(DAILY, {}));

  /* ---------- The current game ----------
   * g = { kind: 'play' | 'daily' | 'tutorial', st, mode, history, elapsed,
   *       done, lost, counted, day, run, step } */
  var g = null, pos = null, els = [], sel = -1, cursor = -1;
  var startedAt = 0, ticker = 0, paused = false;

  function can(f) {
    if (!g) return false;
    if (g.kind === 'tutorial') return f === 'hint' || f === 'undo';
    if (g.kind === 'daily') return f === 'hint' || f === 'rescue' || (f === 'undo' && g.day.challenge.undo);
    if (g.mode === 'easy') return true;
    if (g.mode === 'standard') return f === 'hint' || f === 'undo';
    return false;
  }

  function statFor(id) { return stats[id] || (stats[id] = { played: 0, won: 0, best: 0, total: 0 }); }
  function layoutName(id) { var L = M.layout(id); return L.name; }

  /* ---------- Starting, saving and loading ---------- */

  function newPlay(id, seed) {
    abandon();
    id = M.layout(id || prefs.layout).id;
    g = { kind: 'play', mode: prefs.mode, st: M.deal(id, seed || rnd(), { fill: prefs.random ? 'random' : 'solvable' }), history: [], elapsed: 0, done: false, lost: false, counted: false };
    prefs.layout = id; prefs.kind = 'play'; savePrefs();
    begin();
  }
  function loadPlay(id) {
    var s = read(GAME + id, null);
    if (!s || !s.st || s.st.layout !== id || !s.st.faces || s.st.faces.length !== M.positions(id).length) return false;
    g = { kind: 'play', mode: MODES[s.mode] ? s.mode : prefs.mode, st: s.st, history: s.history || [], elapsed: s.elapsed || 0, done: !!s.done, lost: !!s.lost, counted: !!s.counted };
    prefs.layout = id; prefs.kind = 'play'; prefs.mode = g.mode; savePrefs();
    begin();
    return true;
  }
  function startDaily(fresh) {
    abandon();
    var day = D.forDay(D.key()), s = read(DAILY_GAME, null);
    if (!fresh && s && s.key === day.key && s.st && s.st.faces) {
      g = { kind: 'daily', day: day, st: s.st, run: s.run, history: s.history || [], elapsed: s.elapsed || 0, done: !!s.done, lost: !!s.lost, counted: !!s.counted };
    } else {
      var st = M.deal(day.layout, day.seed);
      g = { kind: 'daily', day: day, st: st, run: D.start(day, st), history: [], elapsed: 0, done: false, lost: false, counted: false };
    }
    prefs.kind = 'daily'; savePrefs();
    begin();
  }
  // Leaving a started, unfinished game counts it as played and not won.
  function abandon() { if (g && g.kind !== 'tutorial') { stopClock(); save(); } }

  function save() {
    if (!g || g.kind === 'tutorial') return;
    var s = { st: g.st, history: g.history.slice(-200), elapsed: currentTime(), done: g.done, lost: g.lost, counted: g.counted };
    if (g.kind === 'play') { s.mode = g.mode; write(GAME + g.st.layout, s); }
    else { s.key = g.day.key; s.run = g.run; write(DAILY_GAME, s); }
  }

  function begin() {
    sel = -1; cursor = -1; paused = false; startedAt = 0;
    felt.classList.remove('is-paused'); $('#paused').hidden = true;
    buildBoard(); layoutBoard(true); syncControls(); status();
    $('#won').hidden = true;
    if (g.done) showWon(false);
    if (g.lost) showLost();
    var h = g.kind === 'daily' ? 'daily' : g.kind === 'play' ? g.st.layout : '';
    if (h && location.hash.slice(1) !== h) window.history.replaceState(null, '', location.pathname + location.search + '#' + h);
    if (g.kind === 'daily' && !g.done && !g.lost && g.counted) startClock();
  }

  function rnd() { return Math.floor(Math.random() * 1e9) + 1; }

  /* ---------- Clock ---------- */

  function currentTime() { return g ? g.elapsed + (startedAt ? Date.now() - startedAt : 0) : 0; }
  function startClock() {
    if (startedAt || !g || g.done || g.lost || paused || document.hidden) return;
    startedAt = Date.now();
    clearInterval(ticker);
    ticker = setInterval(tick, 250);
  }
  function stopClock() {
    if (startedAt) {
      var d = Date.now() - startedAt;
      g.elapsed += d;
      if (g.kind === 'daily' && g.day.rules.limit) g.run.left -= d;
      startedAt = 0;
    }
    clearInterval(ticker);
  }
  var lastTick = 0;
  function tick() {
    if (!startedAt) return;
    if (g.kind === 'daily' && g.day.rules.limit) {
      var now = Date.now(), d = now - startedAt;
      g.elapsed += d; g.run.left -= d; startedAt = now;
      if (g.run.left <= 10000 && Math.floor(g.run.left / 1000) !== lastTick) { lastTick = Math.floor(g.run.left / 1000); if (prefs.sound && g.run.left > 0) Snd.play('tick'); }
      if (D.check(g.day, g.st, g.run) === 'lost') { loseDaily(); return; }
      hud();
    }
    $('#time').textContent = fmt(currentTime());
    $('#zen-stat').textContent = zenText();
  }
  function fmt(ms) { var s = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(s / 60); return m + ':' + String(s % 60).padStart(2, '0'); }

  /* ---------- Board ---------- */

  function buildBoard() {
    pos = M.positions(g.st.layout);
    board.textContent = '';
    els = pos.map(function (p, i) {
      var el = document.createElement('div');
      el.className = 'tile';
      el.setAttribute('role', 'button');
      el.id = 't' + i;
      el.dataset.i = i;
      el.style.zIndex = i + 1;
      el.innerHTML = '<svg aria-hidden="true"><use href="#mj-' + g.st.faces[i] + '"/></svg>';
      board.appendChild(el);
      return el;
    });
  }
  function paintFaces() {
    els.forEach(function (el, i) { el.firstChild.firstChild.setAttribute('href', '#mj-' + g.st.faces[i]); });
  }

  // Tile size: the board fits the felt's width and the screen height, times
  // the zoom. On a narrow upright screen a wide board can turn sideways.
  var geo = null;
  function layoutBoard(instant) {
    var cols = 0, rows = 0, levels = 0;
    pos.forEach(function (p) { cols = Math.max(cols, p.x + 2); rows = Math.max(rows, p.y + 2); levels = Math.max(levels, p.z); });
    var cs = getComputedStyle(felt);
    var W = felt.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    var top = felt.getBoundingClientRect().top + window.scrollY;
    var zen = html.classList.contains('mj-zen');
    var H = Math.max(240, innerHeight - (zen ? 40 : top + 70));
    var depth = prefs.d3 ? 0.24 : 0.08;
    var fitU = function (w, h) { return Math.min(w / (cols + depth * (levels + 1)), h / (rows * 1.3 + depth * (levels + 1))); };
    var u = fitU(W, H), turned = false;
    if (prefs.rotate && innerWidth < 700 && innerHeight > innerWidth && g.kind !== 'tutorial') {
      var ut = fitU(H, W);
      if (ut > u * 1.2) { u = ut; turned = true; }
    }
    u = Math.min(u, 36) * (prefs.zoom || 1);
    var d = Math.max(prefs.d3 ? 2 : 1, u * depth);
    var bw = Math.ceil(cols * u + d * (levels + 1)), bh = Math.ceil(rows * 1.3 * u + d * (levels + 1));
    board.style.setProperty('--tw', (2 * u - 1).toFixed(1) + 'px');
    board.style.setProperty('--th', (2.6 * u - 1).toFixed(1) + 'px');
    board.style.setProperty('--d', (prefs.d3 ? Math.max(2, d * 0.8) : 0).toFixed(1) + 'px');
    board.style.width = bw + 'px';
    board.style.height = bh + 'px';
    board.classList.toggle('turned', turned);
    if (turned) {
      board.style.transform = 'translateX(' + bh + 'px) rotate(90deg)';
      board.style.marginLeft = Math.max(0, (W - bh) / 2) + 'px';
      board.parentNode.style.height = bw + 24 + 'px';
    } else {
      board.style.transform = ''; board.style.marginLeft = ''; board.parentNode.style.height = '';
    }
    felt.classList.toggle('zoomed', prefs.zoom > 1);
    $('#zoom-label').textContent = prefs.zoom > 1 ? (Math.round(prefs.zoom * 10) / 10) + '×' : 'Zoom';
    if (instant) board.classList.add('instant');
    geo = { u: u, d: d, levels: levels };
    pos.forEach(function (p, i) {
      var x = p.x * u + (levels - p.z) * d, y = p.y * 1.3 * u + (levels - p.z) * d;
      els[i].style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    });
    if (instant) { void board.offsetWidth; board.classList.remove('instant'); }
  }

  /* ---------- Showing the state ---------- */

  function syncControls() {
    $$('[data-kind]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.kind === (g.kind === 'daily' ? 'daily' : 'play'))); });
    $('#play-row').hidden = g.kind !== 'play';
    $('#daily-card').hidden = g.kind !== 'daily';
    $('#layout-name').textContent = layoutName(prefs.layout);
    $$('input[name="mode"]').forEach(function (r) { r.checked = r.value === (g.kind === 'play' ? g.mode : prefs.mode); });
    $('#undo').hidden = !can('undo'); $('#hint').hidden = !can('hint'); $('#shuffle').hidden = !can('shuffle');
    $('[data-zen="undo"]').hidden = !can('undo'); $('[data-zen="hint"]').hidden = !can('hint'); $('[data-zen="shuffle"]').hidden = !can('shuffle');
    $('#restart').hidden = g.kind === 'tutorial';
    $('#new').textContent = g.kind === 'daily' ? 'Restart' : 'New game';
    if (g.kind === 'daily') {
      $('#daily-title').textContent = 'Daily #' + g.day.number + ': ' + g.day.challenge.name;
      $('#daily-date').textContent = new Date(g.day.key + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
      var goal = g.day.challenge.goal;
      if (g.day.rules.target) goal += ' Target: ' + g.day.rules.target + (g.day.challenge.id === 'rush' ? ' matches.' : ' points.');
      if (g.day.rules.suit) goal += ' Suit: ' + g.day.rules.suit.name + '.';
      $('#daily-goal').textContent = goal;
    }
  }

  function status() {
    var st = g.st, pr = st.gone.map(function (x) { return !x; });
    var over = g.done || g.lost, open = over ? 0 : M.pairs(st).length;
    $('#pairs').textContent = open;
    $('#left').textContent = M.left(st);
    $('#time').textContent = fmt(currentTime());
    $('#time-wrap').hidden = !prefs.clock;
    $('#pairs-wrap').hidden = !prefs.pairsCount;
    $('#undo').disabled = !g.history.length || over;
    $('#hint').disabled = over;
    $('#shuffle').disabled = over || M.left(st) < 4;
    $('#pause').disabled = over || g.kind === 'tutorial';
    var matchFace = sel >= 0 && can('match') ? st.faces[sel] : null;
    var blackout = g.kind === 'daily' && g.day.challenge.id === 'blackout';
    var marks = g.kind === 'daily' ? g.run.marks : {}, suit = g.kind === 'daily' && g.day.rules.suit ? g.day.rules.suit.from / 9 : -1;
    for (var i = 0; i < els.length; i++) {
      var gone = st.gone[i], free = !gone && M.isFree(pos, i, pr), el = els[i];
      el.classList.toggle('gone', gone);
      el.classList.toggle('blocked', !gone && !free);
      el.classList.toggle('sel', i === sel);
      el.classList.toggle('match', matchFace !== null && i !== sel && free && M.matches(st.faces[i], matchFace));
      el.classList.toggle('gold', !gone && i === marks.gold);
      el.classList.toggle('spark', !gone && i === marks.spark);
      el.classList.toggle('suit', !gone && suit >= 0 && D.suitOf(st.faces[i]) === suit);
      el.classList.toggle('blank', blackout && !gone && !free);
      el.classList.toggle('cursor', i === cursor);
      el.setAttribute('aria-label', gone ? '' : (blackout && !free ? 'Hidden tile' : M.faceName(st.faces[i])) + ', level ' + (pos[i].z + 1) + (free ? ', free' : ', blocked') + (i === sel ? ', picked' : ''));
    }
    if (cursor >= 0) board.setAttribute('aria-activedescendant', 't' + cursor); else board.removeAttribute('aria-activedescendant');
    record();
    hud();
    stuckPanel(open);
    $('#zen-stat').textContent = zenText();
  }

  function zenText() { return M.left(g.st) + ' left' + (prefs.clock ? ' · ' + fmt(g.kind === 'daily' && g.day.rules.limit ? g.run.left : currentTime()) : ''); }

  function record() {
    var t;
    if (g.kind === 'daily') {
      var r = daily.results[g.day.key], s = D.streaks(daily.results, D.key());
      t = layoutName(g.day.layout) + (r ? (r.won ? ' · won, ' + r.score + ' points' : ' · lost') : '') + (s.current ? ' · ' + s.current + ' day streak' : '');
    } else if (g.kind === 'tutorial') t = 'Tutorial';
    else {
      var st = statFor(g.st.layout);
      t = layoutName(g.st.layout) + ' · ' + pos.length + ' tiles · ' + MODES[g.mode] + (g.st.fill === 'random' ? ' · random fill' : '') +
        (st.played ? ' · ' + st.won + ' of ' + st.played + ' cleared' + (st.best ? ' · best ' + fmt(st.best) : '') : '');
    }
    $('#record').textContent = t;
    $('#foot-note').textContent = g.kind === 'play' && M.parseGenerated ? '' : '';
  }

  function hud() {
    if (!g || g.kind !== 'daily') return;
    var r = g.run, rules = g.day.rules, c = g.day.challenge.id, parts = [];
    if (rules.limit) {
      var low = r.left < 15000, max = c === 'sand' ? rules.cap : c === 'spark' ? Math.max(rules.limit, r.left / 1000) : rules.limit;
      parts.push('<span class="' + (low ? 'low' : '') + '">Time <b>' + fmt(r.left) + '</b></span>');
      parts.push('<span class="timebar' + (low ? ' low' : '') + '"><i style="width:' + Math.max(0, Math.min(100, r.left / 10 / max)).toFixed(1) + '%"></i></span>');
    } else parts.push('<span>Time <b>' + fmt(currentTime()) + '</b></span>');
    if (c === 'rush') parts.unshift('<span>Matches <b>' + r.matches + ' / ' + rules.target + '</b></span>');
    else if (c === 'fortune') parts.unshift('<span>Score <b>' + r.score + ' / ' + rules.target + '</b></span><span>×<b>' + r.mult + '</b></span>');
    else if (c === 'sweep') parts.unshift('<span>' + rules.suit.name.charAt(0).toUpperCase() + rules.suit.name.slice(1) + ' left <b>' + D.remainingSuit(g.day, g.st) + '</b></span>');
    else parts.unshift('<span>Score <b>' + r.score + '</b>' + (r.mult > 1 ? ' ×' + r.mult : '') + '</span>');
    $('#hud').innerHTML = parts.join('');
  }

  function stuckPanel(open) {
    var stuck = !g.done && !g.lost && open === 0 && M.left(g.st) > 0 && g.kind !== 'tutorial';
    if (stuck && !can('rescue') && !can('undo')) { stuck = false; if (!g.lost) loseGame('No moves left'); return; }
    $('#stuck').hidden = !stuck;
    $('#shuffle').classList.toggle('nudge', stuck && can('shuffle'));
    if (!stuck) return;
    $('#stuck-shuffle').hidden = !can('rescue');
    $('#stuck-undo').hidden = !can('undo') || !g.history.length;
    $('#stuck-sub').textContent = can('rescue')
      ? 'Shuffle the tiles that are left' + (g.kind === 'daily' && g.day.rules.limit ? ' (costs 10 seconds)' : '') + ', or undo a few moves.'
      : 'Undo a few moves, or start a new game.';
  }

  /* ---------- Playing ---------- */

  function began() {
    startClock();
    if (!g.counted && g.kind !== 'tutorial') {
      g.counted = true;
      if (g.kind === 'play') { statFor(g.st.layout).played++; write(STATS, stats); }
    }
  }

  function tap(i) {
    if (!g || g.done || g.lost || paused || g.st.gone[i]) return;
    clearHint();
    cursor = i;
    if (!M.free(g.st, i)) {
      shake(els[i]); if (prefs.sound) Snd.play('nope');
      if (prefs.vibrate && navigator.vibrate) navigator.vibrate(30);
      if (g.kind === 'tutorial') coachOops(pos[i].above.some(function (k) { return !g.st.gone[k]; }) ? 'That tile has another on top of it. Take the top one first.' : 'That tile has neighbours on both sides. Free one side first.');
      status(); return;
    }
    if (sel === i) { sel = -1; status(); return; }
    if (sel >= 0 && M.canPair(g.st, sel, i)) {
      var a = sel, b = i;
      g.history.push({ p: [a, b], run: g.kind === 'daily' ? JSON.stringify(g.run) : null });
      began();
      M.remove(g.st, a, b);
      sel = -1;
      if (prefs.sound) Snd.play('match');
      announce('Matched ' + M.faceName(g.st.faces[a]) + '. ' + M.left(g.st) + ' tiles left.');
      if (g.kind === 'daily') { D.matched(g.day, g.st, g.run, a, b, currentTime()); }
      moveCursorAfterMatch();
      after();
      return;
    }
    sel = i;
    if (prefs.sound) Snd.play('pick');
    announce('Picked ' + M.faceName(g.st.faces[i]) + '.');
    if (g.kind === 'tutorial') began();
    status();
  }
  function after() {
    status(); save();
    if (g.kind === 'tutorial') { if (M.won(g.st)) coachNext(); return; }
    if (g.kind === 'daily') {
      var v = D.check(g.day, g.st, g.run);
      if (v === 'won') return winDaily();
      if (v === 'lost') return loseDaily();
      return;
    }
    if (M.won(g.st)) win();
  }

  function undo() {
    if (!g || !g.history.length || g.done || g.lost || !can('undo') || paused) return;
    var h = g.history.pop();
    if (h.p) { g.st.gone[h.p[0]] = false; g.st.gone[h.p[1]] = false; g.st.moves--; }
    if (h.f) { g.st.faces = h.f; g.st.shuffles = Math.max(0, g.st.shuffles - 1); paintFaces(); }
    if (h.run) { var keepLeft = g.run.left; g.run = JSON.parse(h.run); g.run.left = keepLeft; }
    sel = -1; clearHint();
    announce('Last move undone.');
    status(); save();
  }

  function shuffle(rescue) {
    if (!g || g.done || g.lost || paused || M.left(g.st) < 4) return;
    if (!(can('shuffle') || (rescue && can('rescue') && M.pairs(g.st).length === 0))) return;
    var before = g.st.faces.slice();
    if (!M.reshuffle(g.st, rnd())) { toast('These tiles can\'t be shuffled. Undo a few moves instead.'); return; }
    g.history.push({ f: before, run: g.kind === 'daily' ? JSON.stringify(g.run) : null });
    began();
    if (g.kind === 'daily' && g.day.rules.limit) g.run.left -= 10000;
    sel = -1; clearHint();
    paintFaces(); status(); save();
    if (prefs.sound) Snd.play('shuffle');
    announce('Tiles shuffled.');
    if (prefs.anim) { els.forEach(function (el) { el.animate && !el.classList.contains('gone') && el.animate([{ opacity: 0.2 }, { opacity: 1 }], 300); }); }
  }

  // Anonymous win/loss counts for the stats dashboard (no-op when tracking is off).
  // Label is mahjong/daily or the difficulty (easy, standard, expert).
  function track(name) { if (window.MiniStats && g && g.kind !== 'tutorial') window.MiniStats.event(name, 'mahjong/' + (g.kind === 'daily' ? 'daily' : g.mode)); }
  function win() {
    stopClock();
    g.done = true; sel = -1;
    var s = statFor(g.st.layout), t = currentTime();
    s.won++; s.total += t;
    var fresh = !s.best || t < s.best;
    if (fresh) s.best = t;
    write(STATS, stats);
    save(); status();
    celebrate();
    showWon(true, fresh && s.won > 1);
    track('game_won');
  }
  function loseGame(why) {
    stopClock();
    g.lost = true; sel = -1;
    save();
    if (prefs.sound) Snd.play('lose');
    showLost(why);
    status();
    track('game_lost');
  }
  function winDaily() {
    stopClock();
    g.done = true; sel = -1;
    var score = D.finalScore(g.day, g.run, currentTime()), k = g.day.key, c = g.day.challenge.id;
    if (!daily.results[k]) daily.results[k] = { won: true, score: score, type: c };
    else if (!daily.results[k].won) daily.results[k] = { won: true, score: score, type: c, retry: true };
    var fresh = !daily.best[c] || score > daily.best[c];
    if (fresh) daily.best[c] = score;
    g.run.final = score;
    write(DAILY, daily);
    save(); status();
    celebrate();
    showWon(true, fresh);
    track('game_won');
  }
  function loseDaily() {
    stopClock();
    g.lost = true; sel = -1;
    if (!daily.results[g.day.key]) { daily.results[g.day.key] = { won: false, type: g.day.challenge.id }; write(DAILY, daily); }
    save();
    if (prefs.sound) Snd.play('lose');
    showLost(g.run.left <= 0 ? 'Out of time' : 'No moves left');
    status();
    track('game_lost');
  }
  function celebrate() {
    board.classList.add('cheer');
    setTimeout(function () { board.classList.remove('cheer'); }, 1400);
    if (prefs.sound) Snd.play('win');
    if (prefs.vibrate && navigator.vibrate) navigator.vibrate([20, 40, 20]);
    if (prefs.confetti) confetti();
    announce('Board cleared!');
  }

  function showWon(fresh, best) {
    var t = currentTime();
    if (g.kind === 'daily') {
      $('#won-title').textContent = 'Daily #' + g.day.number + ' won!';
      var s = D.streaks(daily.results, D.key());
      $('#won-sub').textContent = (g.run.final || D.finalScore(g.day, g.run, t)) + ' points · ' + fmt(t) + (best ? ' · new best for ' + g.day.challenge.name : '') + (s.current > 1 ? ' · ' + s.current + ' day streak' : '') + '. A new challenge arrives at midnight.';
      $('#again').textContent = 'Play it again';
    } else {
      var st = statFor(g.st.layout);
      $('#won-title').textContent = layoutName(g.st.layout) + ' cleared!';
      $('#won-sub').textContent = fmt(t) + (g.st.shuffles ? ' · ' + g.st.shuffles + (g.st.shuffles === 1 ? ' shuffle' : ' shuffles') : '') +
        (best ? ' · new best' : st.best && st.best < t ? ' · best ' + fmt(st.best) : '');
      $('#again').textContent = 'Play again';
    }
    $('#won').hidden = false;
  }
  function showLost(why) {
    $('#won-title').textContent = why || (g.kind === 'daily' ? 'Challenge lost' : 'No moves left');
    $('#won-sub').textContent = g.kind === 'daily' ? 'Today counts as lost. You can still play it again for practice.' : 'Expert mode has no undo or shuffles. Try again?';
    $('#again').textContent = 'Try again';
    $('#won').hidden = false;
    $('#stuck').hidden = true;
  }

  /* ---------- Hints ---------- */

  var hintTimer = 0;
  function hint() {
    if (!g || g.done || g.lost || paused || !can('hint')) return;
    clearHint();
    var list = M.pairs(g.st);
    if (!list.length) { toast('No pairs left.' + (can('rescue') ? ' Shuffle to carry on.' : '')); announce('No matching pairs available.'); return; }
    var m = list.filter(function (x) { return x.a === sel || x.b === sel; })[0] || list[0];
    els[m.a].classList.add('tip'); els[m.b].classList.add('tip');
    announce('Hint: ' + M.faceName(g.st.faces[m.a]) + ' and ' + M.faceName(g.st.faces[m.b]) + '.');
    hintTimer = setTimeout(clearHint, 1800);
  }
  function clearHint() { clearTimeout(hintTimer); els.forEach(function (el) { el.classList.remove('tip'); }); }

  /* ---------- Pause ---------- */

  function pause(on) {
    if (!g || g.kind === 'tutorial' || g.done || g.lost) on = false;
    paused = !!on;
    if (paused) stopClock(); else if (g && g.counted) startClock();
    felt.classList.toggle('is-paused', paused);
    $('#paused').hidden = !paused;
    $('#pause span').textContent = paused ? 'Carry on' : 'Pause';
    save();
  }

  /* ---------- Small helpers ---------- */

  function shake(el) { el.classList.remove('nope'); void el.offsetWidth; el.classList.add('nope'); }
  var toastTimer = 0;
  function toast(text) {
    var el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = text; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }
  var announceTimer = 0;
  function announce(text) {
    var el = $('#announce');
    clearTimeout(announceTimer);
    el.textContent = '';
    announceTimer = setTimeout(function () { el.textContent = text; }, 60);
  }

  /* ---------- Keyboard play ---------- */

  // Tiles you can see the faces of: still there and not covered.
  function visible(i) { return !g.st.gone[i] && pos[i].above.every(function (k) { return g.st.gone[k]; }); }
  function centre(i) { var p = pos[i]; return { x: p.x + 1 - p.z * 0.24, y: (p.y + 1) * 1.3 - p.z * 0.24 }; }
  function moveCursor(dx, dy) {
    if (cursor < 0 || g.st.gone[cursor]) { firstCursor(); return; }
    var c = centre(cursor), best = -1, bestScore = Infinity;
    for (var i = 0; i < pos.length; i++) {
      if (i === cursor || !visible(i)) continue;
      var q = centre(i), along = (q.x - c.x) * dx + (q.y - c.y) * dy, across = Math.abs((q.x - c.x) * dy) + Math.abs((q.y - c.y) * dx);
      if (along <= 0.3) continue;
      var score = along + across * 2.2;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    if (best >= 0) setCursor(best);
  }
  function firstCursor() {
    var best = -1;
    for (var i = 0; i < pos.length; i++) if (visible(i) && (best < 0 || centre(i).y < centre(best).y - 0.5 || (Math.abs(centre(i).y - centre(best).y) <= 0.5 && centre(i).x < centre(best).x))) best = i;
    setCursor(best);
  }
  function setCursor(i) {
    cursor = i;
    status();
    if (i >= 0) {
      announce(els[i].getAttribute('aria-label'));
      if (felt.classList.contains('zoomed')) els[i].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
  function moveCursorAfterMatch() {
    if (cursor >= 0 && !g.st.gone[cursor]) return;
    var c = cursor >= 0 ? centre(cursor) : { x: 0, y: 0 }, best = -1, bestD = Infinity;
    for (var i = 0; i < pos.length; i++) {
      if (!visible(i)) continue;
      var q = centre(i), d = Math.hypot(q.x - c.x, q.y - c.y);
      if (d < bestD) { bestD = d; best = i; }
    }
    cursor = best;
  }

  /* ---------- Zoom: buttons, keys and pinch ---------- */

  function setZoom(z, keepCentre) {
    z = Math.max(1, Math.min(3, z));
    if (Math.abs(z - prefs.zoom) < 0.01) return;
    var ratio = function (at, size, view) { return size > view ? at / (size - view) : 0.5; };
    var fx = ratio(felt.scrollLeft, felt.scrollWidth, felt.clientWidth), fy = ratio(felt.scrollTop, felt.scrollHeight, felt.clientHeight);
    prefs.zoom = z; savePrefs();
    layoutBoard(true);
    if (keepCentre !== false) {
      felt.scrollLeft = fx * (felt.scrollWidth - felt.clientWidth);
      felt.scrollTop = fy * (felt.scrollHeight - felt.clientHeight);
    }
  }
  function zoomStep(step) {
    if (step === 0) { var k = ZOOMS.indexOf(prefs.zoom); setZoom(ZOOMS[(k + 1) % ZOOMS.length] || 1); return; }
    setZoom(Math.round((prefs.zoom + step * 0.5) * 2) / 2);
  }
  var touches = {}, pinch = null, pinchFrame = 0;
  felt.addEventListener('pointerdown', function (e) {
    if (e.pointerType !== 'touch') return;
    touches[e.pointerId] = { x: e.clientX, y: e.clientY };
    var ids = Object.keys(touches);
    if (ids.length === 2) {
      var a = touches[ids[0]], b = touches[ids[1]];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: prefs.zoom };
      down = null; // a pinch is never a tap
    }
  });
  felt.addEventListener('pointermove', function (e) {
    if (!touches[e.pointerId]) return;
    touches[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (!pinch) return;
    var ids = Object.keys(touches);
    if (ids.length < 2) return;
    var a = touches[ids[0]], b = touches[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y);
    var z = pinch.z * d / pinch.d;
    cancelAnimationFrame(pinchFrame);
    pinchFrame = requestAnimationFrame(function () { setZoom(z); });
    e.preventDefault();
  }, { passive: false });
  function endTouch(e) { delete touches[e.pointerId]; if (Object.keys(touches).length < 2) pinch = null; }
  felt.addEventListener('pointerup', endTouch);
  felt.addEventListener('pointercancel', endTouch);
  felt.addEventListener('wheel', function (e) {
    if (!e.ctrlKey) return; // trackpad pinch arrives as ctrl + wheel
    e.preventDefault();
    setZoom(prefs.zoom * (e.deltaY < 0 ? 1.1 : 0.9));
  }, { passive: false });

  /* ---------- Zen mode ---------- */

  function zen(on) {
    html.classList.toggle('mj-zen', !!on);
    $('#zen-tools').hidden = !on;
    layoutBoard(true);
    status();
  }

  /* ---------- Looks ---------- */

  function applyLooks() {
    var old = $('#mj-defs');
    if (old) old.remove();
    document.body.insertAdjacentHTML('afterbegin', T.defs(prefs.set));
    html.dataset.tone = prefs.tone;
    if (prefs.felt) html.dataset.felt = prefs.felt; else delete html.dataset.felt;
    if (prefs.pattern) html.dataset.pattern = prefs.pattern; else delete html.dataset.pattern;
    html.classList.toggle('contrast', prefs.contrast);
    board.classList.toggle('dim', prefs.dim);
    board.classList.toggle('flat', !prefs.d3);
    board.classList.toggle('noshadow', !prefs.shadows);
    board.classList.toggle('noanim', !prefs.anim);
    board.classList.toggle('hintanim', prefs.hintanim);
  }

  /* ---------- Confetti ---------- */

  function confetti() {
    var cv = $('#confetti'), cx = cv.getContext && cv.getContext('2d');
    if (!cx || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var W = cv.width = innerWidth, H = cv.height = innerHeight, colours = ['#e0a419', '#c8372d', '#2a5fc4', '#1f7d52', '#e0698f', '#8a55c4'];
    var bits = [];
    for (var i = 0; i < 140; i++) bits.push({ x: W / 2 + (Math.random() - 0.5) * W * 0.3, y: H * 0.35, vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 14 - 4, r: Math.random() * 6 + 4, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.4, c: colours[i % colours.length] });
    var t0 = performance.now();
    (function frame(now) {
      cx.clearRect(0, 0, W, H);
      bits.forEach(function (b) { b.vy += 0.35; b.vx *= 0.99; b.x += b.vx; b.y += b.vy; b.a += b.va; cx.save(); cx.translate(b.x, b.y); cx.rotate(b.a); cx.fillStyle = b.c; cx.fillRect(-b.r / 2, -b.r / 4, b.r, b.r / 2); cx.restore(); });
      if (now - t0 < 2600) requestAnimationFrame(frame); else cx.clearRect(0, 0, W, H);
    })(t0);
  }

  /* ---------- Layout picker ---------- */

  var tab = null;
  function preview(list) {
    var maxX = 0, maxY = 0;
    list.forEach(function (p) { maxX = Math.max(maxX, p.x + 2); maxY = Math.max(maxY, p.y + 2); });
    var w = maxX + 2, h = maxY * 1.3 + 2;
    var s = '<svg viewBox="-0.5 -0.5 ' + w + ' ' + h + '" preserveAspectRatio="xMidYMid meet" aria-hidden="true">';
    list.slice().sort(function (a, b) { return a.z - b.z || a.x - b.x || a.y - b.y; }).forEach(function (p) {
      s += '<rect x="' + (p.x + 1 - p.z * 0.3).toFixed(2) + '" y="' + (p.y * 1.3 + 1 - p.z * 0.3).toFixed(2) + '" width="1.9" height="2.5" rx=".3"/>';
    });
    return s + '</svg>';
  }
  function openLayouts() {
    var cats = Ls.CATS.concat(['Random']);
    if (!tab) { var cur = M.layout(prefs.layout); tab = cur.cat || 'Classic'; }
    $('#layout-tabs').innerHTML = cats.map(function (c) { return '<button type="button" role="tab" aria-selected="' + (c === tab) + '" data-tab="' + c + '">' + c + '</button>'; }).join('');
    $('#gen').hidden = tab !== 'Random';
    var grid = $('#layout-grid');
    if (tab === 'Random') { grid.innerHTML = ''; genPreview(); }
    else {
      grid.innerHTML = M.LAYOUTS.filter(function (L) { return L.cat === tab; }).map(function (L) {
        var s = stats[L.id], list = Ls.positionsOf(L);
        return '<button type="button" class="lay" data-id="' + L.id + '" aria-current="' + (L.id === prefs.layout) + '">' + preview(list) +
          '<b>' + L.name + '</b><small>' + list.length + ' tiles' + (s && s.best ? ' · best ' + fmt(s.best) : s && s.played ? ' · played ' + s.played : '') + '</small></button>';
      }).join('');
    }
    var dlg = $('#dlg-layouts');
    if (!dlg.open) dlg.showModal();
  }
  function genSeed() { var v = parseInt($('#gen-seed').value, 10); return v > 0 && v < 1e9 ? v : 0; }
  function genId() { var s = genSeed(); return s ? 'g' + s + (prefs.genSize !== 'medium' ? '-' + prefs.genSize : '') : ''; }
  function genPreview() {
    if (!$('#gen-seed').value) { var cur = Ls.parseGenerated(prefs.layout); $('#gen-seed').value = cur ? cur.seed : Math.floor(Math.random() * 99999) + 1; }
    $$('input[name="gen-size"]').forEach(function (r) { r.checked = r.value === prefs.genSize; });
    var id = genId();
    $('#gen-play').disabled = !id;
    if (!id) { $('#gen-preview').textContent = ''; return; }
    var L = Ls.find(id);
    $('#gen-preview').innerHTML = preview(L.pos) + '<p class="muted" style="text-align:center;margin:4px 0 0">' + L.pos.length + ' tiles</p>';
  }

  /* ---------- Stats dialog ---------- */

  var calMonth = null;
  function openStats() {
    var res = daily.results, keys = Object.keys(res), won = keys.filter(function (k) { return res[k].won; }).length, s = D.streaks(res, D.key());
    $('#daily-stats').innerHTML = [[keys.length, 'Played'], [won, 'Won'], [s.current, 'Streak'], [s.best, 'Best streak']].map(function (x) { return '<div class="st"><b>' + x[0] + '</b><span>' + x[1] + '</span></div>'; }).join('');
    if (!calMonth) { var d = new Date(); calMonth = { y: d.getFullYear(), m: d.getMonth() }; }
    drawCal();
    $('#daily-best').innerHTML = '<div class="best-list">' + D.CHALLENGES.map(function (c) { return '<span>' + c.name + '</span><b>' + (daily.best[c.id] || '–') + '</b>'; }).join('') + '</div>';
    var rows = Object.keys(stats).filter(function (id) { return stats[id].played; }).sort(function (a, b) { return stats[b].played - stats[a].played; });
    $('#stats-table').innerHTML = '<thead><tr><th>Layout</th><th>Played</th><th>Won</th><th>Lost</th><th>Best</th><th>Average</th></tr></thead><tbody>' +
      (rows.length ? rows.map(function (id) {
        var s = stats[id], lost = Math.max(0, s.played - s.won - (g && g.kind === 'play' && g.st.layout === id && !g.done && !g.lost && g.counted ? 1 : 0));
        return '<tr><td>' + layoutName(id) + '</td><td>' + s.played + '</td><td>' + s.won + '</td><td>' + lost + '</td><td>' + (s.best ? fmt(s.best) : '–') + '</td><td>' + (s.won && s.total ? fmt(s.total / s.won) : '–') + '</td></tr>';
      }).join('') : '<tr><td colspan="6">No games yet.</td></tr>') + '</tbody>';
    $('#clear-best').textContent = 'Clear best times';
    $('#clear-best').dataset.sure = '';
    var dlg = $('#dlg-stats');
    if (!dlg.open) dlg.showModal();
  }
  function drawCal() {
    var y = calMonth.y, m = calMonth.m, first = new Date(y, m, 1), days = new Date(y, m + 1, 0).getDate(), today = D.key();
    $('#cal-title').textContent = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    var out = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(function (d) { return '<span class="dow">' + d + '</span>'; });
    var lead = (first.getDay() + 6) % 7;
    for (var i = 0; i < lead; i++) out.push('<span class="day out"></span>');
    for (var d = 1; d <= days; d++) {
      var k = D.key(new Date(y, m, d)), r = daily.results[k];
      out.push('<span class="day' + (r ? (r.won ? ' won' : ' lost') : '') + (k === today ? ' today' : '') + '" title="' + (r ? (r.won ? 'Won, ' + r.score + ' points' : 'Lost') : '') + '">' + d + '</span>');
    }
    $('#cal').innerHTML = out.join('');
  }

  /* ---------- Settings dialog ---------- */

  var SWITCHES = { 'set-random': 'random', 'set-dim': 'dim', 'set-clock': 'clock', 'set-3d': 'd3', 'set-shadows': 'shadows', 'set-contrast': 'contrast', 'set-anim': 'anim', 'set-hintanim': 'hintanim', 'set-confetti': 'confetti', 'set-sound': 'sound', 'set-music': 'music', 'set-rotate': 'rotate', 'set-pairs': 'pairsCount', 'set-confirm': 'confirmNew', 'set-vibrate': 'vibrate' };
  function openSettings() {
    Object.keys(SWITCHES).forEach(function (id) { $('#' + id).checked = !!prefs[SWITCHES[id]]; });
    $$('input[name="set"]').forEach(function (r) { r.checked = r.value === prefs.set; });
    $$('input[name="tone"]').forEach(function (r) { r.checked = r.value === prefs.tone; });
    $('#set-felt').value = prefs.felt; $('#set-pattern').value = prefs.pattern;
    $('#dlg-settings').showModal();
  }
  $('#set-felt').innerHTML = FELTS.map(function (f) { return '<option value="' + f[0] + '">' + f[1] + '</option>'; }).join('');
  $('#set-pattern').innerHTML = PATTERNS.map(function (f) { return '<option value="' + f[0] + '">' + f[1] + '</option>'; }).join('');
  Object.keys(SWITCHES).forEach(function (id) {
    $('#' + id).addEventListener('change', function () {
      prefs[SWITCHES[id]] = this.checked; savePrefs();
      if (id === 'set-music') Snd.music(prefs.music);
      if (id === 'set-sound' && prefs.sound) Snd.play('pick');
      if (id === 'set-random') toast(prefs.random ? 'New games fill at random. Some can\'t be cleared.' : 'New games can always be cleared.');
      applyLooks();
      if (g) { layoutBoard(true); status(); }
    });
  });
  $$('input[name="set"], input[name="tone"]').forEach(function (r) {
    r.addEventListener('change', function () { prefs[r.name] = r.value; savePrefs(); applyLooks(); if (g) status(); });
  });
  $('#set-felt').addEventListener('change', function () { prefs.felt = this.value; savePrefs(); applyLooks(); });
  $('#set-pattern').addEventListener('change', function () { prefs.pattern = this.value; savePrefs(); applyLooks(); });

  /* ---------- Tutorial ---------- */

  var STEPS = [
    { title: 'Your first match', text: 'Tap a tile to pick it, then tap the tile that matches it. Clear all four.',
      pos: [[0, 0, 0], [6, 0, 0], [0, 6, 0], [6, 6, 0]], faces: [2, 10, 10, 2] },
    { title: 'Covered tiles', text: 'A tile with another on top of it can\'t move. Match the top tile first, then the one it was covering.',
      pos: [[0, 0, 0], [0, 0, 1], [6, 0, 0], [12, 0, 0]], faces: [22, 28, 28, 22] },
    { title: 'Squeezed tiles', text: 'A tile with neighbours on both its left and right can\'t move either. Match the two ends to free the middle.',
      pos: [[0, 0, 0], [2, 0, 0], [4, 0, 0], [10, 0, 0]], faces: [5, 31, 5, 31] },
    { title: 'Flowers and seasons', text: 'Any two flowers match each other, and so do any two seasons, even though the pictures differ.',
      pos: [[0, 0, 0], [6, 0, 0], [0, 6, 0], [6, 6, 0]], faces: [34, 38, 36, 41] },
    { title: 'A little board', text: 'Now clear this small board on your own. Tap Hint if you get stuck.', rows: [[0, 0, 0, 6], [0, 1, 0, 6], [0, 2, 0, 6], [1, 1, 1, 4]] },
  ];
  function startTutorial(step) {
    abandon();
    step = step || 0;
    var S = STEPS[step], id = 'tut' + step, st;
    if (S.rows) { Ls.register({ id: id, name: 'Tutorial', rows: S.rows }); st = M.deal(id, 42); }
    else {
      Ls.register({ id: id, name: 'Tutorial', pos: S.pos.map(function (p) { return { x: p[0], y: p[1], z: p[2] }; }) });
      var P = M.positions(id), order = S.pos.map(function (p) { return P.findIndex(function (q) { return q.x === p[0] && q.y === p[1] && q.z === p[2]; }); });
      var faces = []; order.forEach(function (k, j) { faces[k] = S.faces[j]; });
      st = { layout: id, seed: 1, fill: 'solvable', faces: faces, gone: faces.map(function () { return false; }), shuffles: 0, moves: 0 };
    }
    g = { kind: 'tutorial', step: step, st: st, history: [], elapsed: 0, done: false, lost: false, counted: false };
    prefs.tutorialSeen = true; savePrefs();
    begin();
    coach('<h2>' + S.title + '</h2><p>' + S.text + '</p><div class="coach-row"><button type="button" class="btn" data-coach="skip">Skip the tutorial</button><span class="step">Step ' + (step + 1) + ' of ' + STEPS.length + '</span></div>');
  }
  function coach(inner) { var c = $('#coach'); c.innerHTML = inner; c.hidden = false; }
  function coachOops(text) {
    var c = $('#coach'), p = c.querySelector('.oops');
    if (!p) { p = document.createElement('p'); p.className = 'oops'; c.insertBefore(p, c.querySelector('.coach-row')); }
    p.textContent = text;
  }
  function coachNext() {
    var step = g.step;
    if (step + 1 < STEPS.length) {
      coach('<h2>Nice!</h2><p>' + ['That\'s a match.', 'Top tile first, then the one under it.', 'Free one side, and the tile can move.', 'Flowers with flowers, seasons with seasons.'][step] + '</p><div class="coach-row"><button type="button" class="btn primary" data-coach="next">Next step</button><button type="button" class="btn" data-coach="skip">Skip</button><span class="step">Step ' + (step + 1) + ' of ' + STEPS.length + '</span></div>');
    } else {
      celebrate();
      coach('<h2>You\'ve got it!</h2><p>That\'s everything you need. Pick a layout and a mode, or try today\'s challenge.</p><div class="coach-row"><button type="button" class="btn primary" data-coach="done">Start playing</button><button type="button" class="btn" data-coach="daily">Daily challenge</button></div>');
    }
  }
  function welcome() {
    coach('<h2>New to mahjong solitaire?</h2><p>A short tutorial shows you how it works in about a minute.</p><div class="coach-row"><button type="button" class="btn primary" data-coach="start">Play the tutorial</button><button type="button" class="btn" data-coach="close">No thanks</button></div>');
    prefs.tutorialSeen = true; savePrefs();
  }
  $('#coach').addEventListener('click', function (e) {
    var b = e.target.closest('[data-coach]');
    if (!b) return;
    var a = b.dataset.coach;
    if (a === 'next') startTutorial(g.step + 1);
    else if (a === 'start') startTutorial(0);
    else { $('#coach').hidden = true; if (a === 'daily') startDaily(); else if (a !== 'close' || (g && g.kind === 'tutorial')) switchLayout(prefs.layout); }
  });

  /* ---------- Switching ---------- */

  function switchLayout(id) {
    $('#coach').hidden = true;
    if (!Ls.find(id)) id = 'turtle';
    abandon();
    if (!loadPlay(id)) newPlay(id);
  }

  /* ---------- Events ---------- */

  // pointerup, not click, so a scroll or pinch on a zoomed board doesn't pick a tile.
  var down = null;
  board.addEventListener('pointerdown', function (e) { board.classList.remove('kbd'); if (!pinch) down = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
  board.addEventListener('pointerup', function (e) {
    if (!down || down.id !== e.pointerId || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) { down = null; return; }
    down = null;
    var el = e.target.closest('.tile');
    if (el) tap(+el.dataset.i);
  });
  board.addEventListener('pointercancel', function () { down = null; });
  board.tabIndex = 0;
  board.addEventListener('focus', function () { if (cursor < 0 && g) firstCursor(); });

  $$('[data-kind]').forEach(function (b) {
    b.addEventListener('click', function () { if (b.dataset.kind === 'daily') startDaily(); else switchLayout(prefs.layout); });
  });
  $$('input[name="mode"]').forEach(function (r) {
    r.addEventListener('change', function () {
      prefs.mode = r.value; savePrefs();
      if (g && g.kind === 'play') {
        if (!g.counted || g.done || g.lost) { g.mode = r.value; syncControls(); status(); save(); }
        else { newPlay(g.st.layout); toast(MODES[r.value] + ' mode: new game started.'); }
      }
    });
  });
  $('#new').addEventListener('click', function () {
    var going = g && g.kind === 'play' && !g.done && !g.lost && g.history.length > 0;
    if (prefs.confirmNew && going && !confirm('Start a new game? This board will be lost.')) return;
    newGame();
  });
  function newGame() {
    $('#coach').hidden = true;
    if (!g || g.kind === 'tutorial') return switchLayout(prefs.layout);
    if (g.kind === 'daily') return startDaily(true);
    newPlay(g.st.layout);
  }
  $('#again').addEventListener('click', newGame);
  $('#stuck-new').addEventListener('click', function () { if (g.kind === 'daily') { loseDaily(); } else newPlay(g.st.layout); });
  $('#undo').addEventListener('click', undo);
  $('#stuck-undo').addEventListener('click', undo);
  $('#hint').addEventListener('click', hint);
  $('#shuffle').addEventListener('click', function () { shuffle(false); });
  $('#stuck-shuffle').addEventListener('click', function () { shuffle(true); });
  $('#pause').addEventListener('click', function () { pause(!paused); });
  $('#resume').addEventListener('click', function () { pause(false); });
  $('#zoom').addEventListener('click', function () { zoomStep(0); });
  $('#zen').addEventListener('click', function () { zen(true); });
  $('#zen-tools').addEventListener('click', function (e) {
    var b = e.target.closest('[data-zen]');
    if (!b) return;
    var a = b.dataset.zen;
    if (a === 'exit') zen(false); else if (a === 'undo') undo(); else if (a === 'hint') hint(); else shuffle(false);
  });
  $('#restart').addEventListener('click', function () {
    if (!g || g.kind === 'tutorial') return;
    if (g.kind === 'daily') return startDaily(true);
    if (!g.history.length || g.done || g.lost) return;
    var st = M.deal(g.st.layout, g.st.seed, { fill: g.st.fill });
    g.st = st; g.history = []; sel = -1;
    paintFaces(); status(); save();
    toast('Back to the start of this board.');
  });
  $('#layout-btn').addEventListener('click', openLayouts);
  $('#layout-tabs').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; openLayouts(); } });
  $('#layout-grid').addEventListener('click', function (e) {
    var b = e.target.closest('[data-id]');
    if (!b) return;
    $('#dlg-layouts').close();
    switchLayout(b.dataset.id);
  });
  $('#gen-seed').addEventListener('input', function () { this.value = this.value.replace(/\D/g, ''); genPreview(); });
  $('#gen-dice').addEventListener('click', function () { $('#gen-seed').value = Math.floor(Math.random() * 999999) + 1; genPreview(); });
  $$('input[name="gen-size"]').forEach(function (r) { r.addEventListener('change', function () { prefs.genSize = r.value; savePrefs(); genPreview(); }); });
  $('#gen-play').addEventListener('click', function () { var id = genId(); if (!id) return; $('#dlg-layouts').close(); switchLayout(id); });
  $('#gen-copy').addEventListener('click', function () {
    var id = genId(), url = location.origin + location.pathname + location.search + '#' + id;
    if (!id) return;
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { toast('Link copied'); }, function () { toast(url); });
  });
  $('#btn-help').addEventListener('click', function () {
    $('#help-challenges').innerHTML = D.CHALLENGES.map(function (c) { return '<li><b>' + c.name + '</b>: ' + c.goal + '</li>'; }).join('');
    $('#dlg-help').showModal();
  });
  $('#btn-tutorial').addEventListener('click', function () { $('#dlg-help').close(); startTutorial(0); });
  $('#btn-stats').addEventListener('click', openStats);
  $('#btn-settings').addEventListener('click', openSettings);
  $('#cal-prev').addEventListener('click', function () { calMonth.m--; if (calMonth.m < 0) { calMonth.m = 11; calMonth.y--; } drawCal(); });
  $('#cal-next').addEventListener('click', function () { calMonth.m++; if (calMonth.m > 11) { calMonth.m = 0; calMonth.y++; } drawCal(); });
  $('#clear-best').addEventListener('click', function () {
    var b = this;
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to clear every best time'; return; }
    Object.keys(stats).forEach(function (id) { stats[id].best = 0; stats[id].total = 0; });
    write(STATS, stats);
    openStats();
    if (g) status();
    toast('Best times cleared');
  });
  // Dialogs: keep the game clock still while one is open.
  $$('dialog').forEach(function (d) {
    d.addEventListener('close', function () { if (g && g.counted && !paused) startClock(); if (d.id !== 'dlg-settings') board.focus({ preventScroll: true }); });
  });

  document.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return;
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    var k = e.key;
    if (/^Arrow|^Enter$|^ $/.test(k)) board.classList.add('kbd');
    if (k === 'ArrowLeft') moveCursor(-1, 0);
    else if (k === 'ArrowRight') moveCursor(1, 0);
    else if (k === 'ArrowUp') moveCursor(0, -1);
    else if (k === 'ArrowDown') moveCursor(0, 1);
    else if ((k === 'Enter' || k === ' ') && (document.activeElement === board || cursor >= 0) && !(e.target.closest && e.target.closest('button, a'))) { if (cursor < 0) firstCursor(); else tap(cursor); }
    else if (k === 'Escape') { if (html.classList.contains('mj-zen')) zen(false); else if (sel >= 0) { sel = -1; status(); announce('Put back.'); } else if (paused) pause(false); else return; }
    else if (k === 'Z' && e.shiftKey) zen(!html.classList.contains('mj-zen'));
    else if (k === 'z' || k === 'u') undo();
    else if (k === 'h') hint();
    else if (k === 's') shuffle(M.pairs(g.st).length === 0);
    else if (k === 'p') pause(!paused);
    else if (k === 'n') newGame();
    else if (k === 'l') openLayouts();
    else if (k === 'd') startDaily();
    else if (k === '+' || k === '=') zoomStep(1);
    else if (k === '-') zoomStep(-1);
    else return;
    e.preventDefault();
  });

  // Music and sound need a first tap or key press.
  function firstGesture() {
    document.removeEventListener('pointerdown', firstGesture, true);
    document.removeEventListener('keydown', firstGesture, true);
    if (prefs.music) Snd.music(true);
  }
  document.addEventListener('pointerdown', firstGesture, true);
  document.addEventListener('keydown', firstGesture, true);

  var rz = 0;
  addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { if (g) layoutBoard(true); }, 120); });
  document.addEventListener('visibilitychange', function () {
    if (!g) return;
    if (document.hidden) { stopClock(); save(); if (prefs.music) Snd.music(false); }
    else { if (g.counted && !paused) startClock(); if (prefs.music) Snd.music(true); }
  });
  addEventListener('pagehide', function () { if (g) { stopClock(); save(); } });
  addEventListener('hashchange', function () { route(location.hash.slice(1)); });

  function route(h) {
    if (h === 'daily') { if (!g || g.kind !== 'daily') startDaily(); return; }
    if (h === 'tutorial') { startTutorial(0); return; }
    if (h && Ls.find(h)) { if (!g || g.kind !== 'play' || g.st.layout !== h) switchLayout(h); return; }
    if (!g) { if (prefs.kind === 'daily') startDaily(); else switchLayout(prefs.layout); }
  }

  applyLooks();
  var firstHash = location.hash.slice(1);
  route(firstHash);
  if (!prefs.tutorialSeen && !firstHash) welcome();

  // For tests.
  window.__mahjong = {
    get state() { return g.st; },
    get game() { return g; },
    deal: function (id, seed) { abandon(); g = { kind: 'play', mode: prefs.mode, st: M.deal(id, seed), history: [], elapsed: 0, done: false, lost: false, counted: false }; prefs.layout = id; begin(); },
    daily: startDaily, tutorial: startTutorial,
    tap: tap, undo: undo, shuffle: shuffle, hint: hint, M: M, D: D,
  };
})();

// The shared Options panel: a popover on desktop, a bottom sheet on phones,
// plus backup and reset rows (common/options.*.js).
if (window.KibbleOptions) window.KibbleOptions.enhance(document.getElementById('dlg-settings'), {
  game: 'mahjong', name: 'Mahjong',
  data: { prefixes: ['mahjong'], stats: ['mahjong:stats'], statsHint: 'Clear your wins, best times and streaks.' }
});
