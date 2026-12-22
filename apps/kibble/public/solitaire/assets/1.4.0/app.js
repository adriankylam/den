// Solitaire page: Klondike, Spider and FreeCell on one table.
// Rules live in cards.js; this file draws the table, handles taps and drags,
// undo, hints, saving and stats.
(function () {
  'use strict';

  var S = Solitaire;
  var PREFS = 'solitaire:prefs', STATS = 'solitaire:stats', GAME = 'solitaire:game:';
  var GAMES = { klondike: 'Klondike', spider: 'Spider', freecell: 'FreeCell' };
  var $ = function (q) { return document.querySelector(q); };
  var table = $('#table');

  var store = (function () {
    try { localStorage.setItem('solitaire:test', '1'); localStorage.removeItem('solitaire:test'); return localStorage; }
    catch (e) { return null; }
  })();
  function read(k, d) { if (!store) return d; try { var v = JSON.parse(store.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function write(k, v) { if (store) try { store.setItem(k, JSON.stringify(v)); } catch (e) { /* full */ } }

  var prefs = Object.assign({ game: 'klondike', draw: 1, suits: 1, auto: true }, read(PREFS, {}));
  var stats = read(STATS, {});

  // Options (common/options.*.js), kept in solitaire:prefs with the game.
  var opts = window.KibbleOptions ? window.KibbleOptions.create({
    game: 'solitaire', name: 'Solitaire', prefs: prefs, save: function () { write(PREFS, prefs); },
    defaults: { draw: 1, suits: 1, auto: true, tapMove: true, hints: true, timer: true, confirm: true, felt: 'theme', back: 'blue', four: false, anim: 'normal', vibrate: true },
    sections: [
      { title: 'Rules', items: [
        { type: 'seg', key: 'draw', label: 'Klondike: cards to turn', hint: 'Draw 3 is harder. Starts a new Klondike deal.', choices: [[1, 'Draw 1'], [3, 'Draw 3']] },
        { type: 'seg', key: 'suits', label: 'Spider: suits', hint: 'More suits is harder. Starts a new Spider deal.', choices: [[1, '1 suit'], [2, '2 suits'], [4, '4 suits']] },
      ] },
      { title: 'Play', items: [
        { type: 'switch', key: 'auto', label: 'Move safe cards up automatically', hint: 'Cards no longer needed on the table go to the foundations.' },
        { type: 'switch', key: 'tapMove', label: 'Tap to move', hint: 'A tap sends a card to its best place. Off: drag cards yourself.' },
        { type: 'switch', key: 'hints', label: 'Hint button', hint: 'Shows a move you could make (H).' },
        { type: 'switch', key: 'timer', label: 'Show moves and time', hint: 'Best times still count.' },
        { type: 'switch', key: 'confirm', label: 'Ask before a new deal', hint: 'Only when a game is under way.' },
      ] },
      { title: 'Look and feel', items: [
        { type: 'seg', key: 'felt', label: 'Table', choices: [['theme', 'Plain'], ['green', 'Green'], ['blue', 'Blue'], ['red', 'Red']] },
        { type: 'swatch', key: 'back', label: 'Card backs', choices: [['blue', 'Blue', '#3b6fd8'], ['red', 'Red', '#c8372d'], ['green', 'Green', '#2f8f5b'], ['purple', 'Purple', '#7a4fc9'], ['black', 'Black', '#2b2f36']] },
        { type: 'switch', key: 'four', label: 'Four-colour suits', hint: 'Clubs green and diamonds blue, so every suit looks different.' },
        { type: 'seg', key: 'anim', label: 'Card movement', choices: [['normal', 'Normal'], ['fast', 'Fast'], ['off', 'Instant']] },
        { type: 'switch', key: 'vibrate', label: 'Vibration', hint: 'A buzz when you win, where the phone supports it.' },
      ] },
    ],
    onChange: function (key) { onOption(key); },
    data: { prefixes: ['solitaire'], stats: ['solitaire:stats'], statsHint: 'Clear your wins, streaks and best times.' }
  }) : null;
  function inProgress() { return st && !done && counted; }
  function askNew() { return !prefs.confirm || !inProgress() || confirm('Start a new deal? This game will count as a loss.'); }
  function applyLook() {
    var root = document.documentElement;
    root.dataset.solFelt = prefs.felt;
    root.dataset.solBack = prefs.back;
    root.dataset.solAnim = prefs.anim;
    root.classList.toggle('sol-four', !!prefs.four);
    $('#hint').hidden = !prefs.hints;
    document.querySelector('.bar .stat').hidden = !prefs.timer;
  }
  function onOption(key) {
    if (key === 'draw') { $('#draw').value = String(prefs.draw); if (st.game === 'klondike' && askNew()) newGame('klondike'); }
    if (key === 'suits') { $('#suits').value = String(prefs.suits); if (st.game === 'spider' && askNew()) newGame('spider'); }
    if (key === 'auto') { $('#auto').checked = prefs.auto; if (prefs.auto) autoStep(); }
    applyLook();
  }

  var st = null, history = [], elapsed = 0, startedAt = 0, tick = 0, done = false, counted = false;
  var els = {};     // card uid -> element
  var slots = {};   // pile address -> placeholder element
  var geo = null;   // layout numbers
  var busy = false; // during auto-play animations

  /* ---------- Games, saving, stats ---------- */

  function optsFor(game) { return game === 'klondike' ? { draw: prefs.draw } : game === 'spider' ? { suits: prefs.suits } : {}; }
  function statFor(game) { return stats[game] || (stats[game] = { played: 0, won: 0, streak: 0, bestStreak: 0, best: 0 }); }

  // Analytics event (shared mini-stats script; no-op when tracking is off).
  function track(name, label) { if (window.MiniStats) window.MiniStats.event(name, label); }

  function newGame(game, seed) {
    if (st && !done && counted) { statFor(st.game).streak = 0; write(STATS, stats); } // abandoning a started game ends the streak
    game = game || prefs.game;
    st = S.deal(game, seed || Math.floor(Math.random() * 1e9) + 1, optsFor(game));
    history = []; elapsed = 0; startedAt = 0; done = false; counted = false;
    prefs.game = game; write(PREFS, prefs);
    buildTable(); layout(true); status(); save();
    $('#won').hidden = true;
  }

  function save() {
    if (!st) return;
    write(GAME + st.game, { st: st, history: history.slice(-150), elapsed: currentTime(), done: done, counted: counted });
  }
  function load(game) {
    var g = read(GAME + game, null);
    if (!g || !g.st || g.st.game !== game) return false;
    st = g.st; history = g.history || []; elapsed = g.elapsed || 0; startedAt = 0; done = !!g.done; counted = !!g.counted;
    prefs.game = game; write(PREFS, prefs);
    buildTable(); layout(true); status();
    $('#won').hidden = !done;
    if (done) showWon(false);
    return true;
  }
  function switchGame(game) {
    if (!GAMES[game]) return;
    if (st) { stopClock(); save(); }
    if (!load(game)) newGame(game);
    document.querySelectorAll('[data-game]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.game === game)); });
    $('#draw').hidden = game !== 'klondike';
    $('#suits').hidden = game !== 'spider';
    if (location.hash.slice(1) !== game) history_replace(game);
  }
  function history_replace(game) { window.history.replaceState(null, '', location.pathname + location.search + '#' + game); }

  /* ---------- Clock ---------- */

  function currentTime() { return elapsed + (startedAt ? Date.now() - startedAt : 0); }
  function startClock() {
    if (startedAt || done) return;
    startedAt = Date.now();
    clearInterval(tick);
    tick = setInterval(function () { $('#time').textContent = fmt(currentTime()); }, 500);
  }
  function stopClock() { if (startedAt) { elapsed += Date.now() - startedAt; startedAt = 0; } clearInterval(tick); }
  function fmt(ms) { var s = Math.floor(ms / 1000), m = Math.floor(s / 60); return m + ':' + String(s % 60).padStart(2, '0'); }

  function status() {
    $('#moves').textContent = st.moves;
    $('#time').textContent = fmt(currentTime());
    $('#undo').disabled = !history.length || done;
    var finish = !done && S.canFinish(st) && !S.won(st);
    $('#finish').hidden = !finish;
    var s = statFor(st.game);
    $('#record').textContent = GAMES[st.game] + (s.played ? ' · ' + s.won + ' of ' + s.played + ' won' + (s.streak > 1 ? ' · ' + s.streak + ' in a row' : '') : '');
  }

  /* ---------- Table and cards ---------- */

  function slotList() {
    var list = [];
    if (st.game !== 'freecell') list.push('stock');
    if (st.game === 'klondike') list.push('waste');
    st.cells.forEach(function (c, k) { list.push('c' + k); });
    st.found.forEach(function (f, k) { list.push('f' + k); });
    st.tab.forEach(function (p, k) { list.push('t' + k); });
    return list;
  }
  function allCards() {
    var out = [];
    st.stock.forEach(function (x) { out.push(x); });
    st.waste.forEach(function (x) { out.push(x); });
    st.cells.forEach(function (x) { if (x) out.push(x); });
    st.found.forEach(function (f) { f.forEach(function (x) { out.push(x); }); });
    st.tab.forEach(function (p) { p.forEach(function (x) { out.push(x); }); });
    return out;
  }

  /* Card faces: one small SVG per card, drawn in a 100 x 140 box so it scales
     with the card. Suits are our own paths (not font glyphs, which some phones
     draw as colour emoji). Rank top left and suit top right, so both still show
     when cards overlap in a column. Two bodies: pips and framed court cards for
     big cards, one large suit for small cards (.table.small). */
  var SUIT_PATHS = [
    // spade
    '<path d="M10 1C6 5 1.5 8 1.5 11.6c0 2.5 2 4.2 4.2 4.2 1.4 0 2.6-.6 3.3-1.7-.2 2-.9 3.6-2.3 4.9h6.6c-1.4-1.3-2.1-2.9-2.3-4.9.7 1.1 1.9 1.7 3.3 1.7 2.2 0 4.2-1.7 4.2-4.2C18.5 8 14 5 10 1z"/>',
    // heart
    '<path d="M10 18.6C4.6 14.4 1.2 11 1.2 7c0-2.8 2.1-4.8 4.6-4.8 1.8 0 3.3 1 4.2 2.6.9-1.6 2.4-2.6 4.2-2.6 2.5 0 4.6 2 4.6 4.8 0 4-3.4 7.4-8.8 11.6z"/>',
    // diamond
    '<path d="M10 1.2 17 10l-7 8.8L3 10z"/>',
    // club
    '<circle cx="10" cy="5.6" r="4.3"/><circle cx="5.1" cy="11.2" r="4.3"/><circle cx="14.9" cy="11.2" r="4.3"/><path d="M8.6 9h2.8l.1 3c.3 2.8 1.2 4.9 2.6 6.4H6.9c1.4-1.5 2.3-3.6 2.6-6.4z"/>',
  ];
  (function addSuitSymbols() {
    var defs = '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>';
    SUIT_PATHS.forEach(function (p, i) { defs += '<symbol id="kb-suit' + i + '" viewBox="0 0 20 20">' + p + '</symbol>'; });
    document.body.insertAdjacentHTML('afterbegin', defs + '</defs></svg>');
  })();

  function pip(s, cx, cy, size, flip) {
    var h = size / 2;
    return '<use href="#kb-suit' + s + '" x="' + (cx - h) + '" y="' + (cy - h) + '" width="' + size + '" height="' + size + '"' +
      (flip ? ' transform="rotate(180 ' + cx + ' ' + cy + ')"' : '') + '/>';
  }
  // Pip centres for 2..10 in the 100 x 140 box (body runs y 44..126).
  var L = 31, C = 50, R = 69, T = 46, B = 124, M = 85;
  var R4 = [T, T + 26, B - 26, B];
  var PIPS = {
    2: [[C, T], [C, B]],
    3: [[C, T], [C, M], [C, B]],
    4: [[L, T], [R, T], [L, B], [R, B]],
    5: [[L, T], [R, T], [C, M], [L, B], [R, B]],
    6: [[L, T], [R, T], [L, M], [R, M], [L, B], [R, B]],
    7: [[L, T], [R, T], [C, (T + M) / 2], [L, M], [R, M], [L, B], [R, B]],
    8: [[L, T], [R, T], [C, (T + M) / 2], [L, M], [R, M], [C, (M + B) / 2], [L, B], [R, B]],
    9: [[L, R4[0]], [R, R4[0]], [L, R4[1]], [R, R4[1]], [C, M], [L, R4[2]], [R, R4[2]], [L, R4[3]], [R, R4[3]]],
    10: [[L, R4[0]], [R, R4[0]], [C, T + 13], [L, R4[1]], [R, R4[1]], [L, R4[2]], [R, R4[2]], [C, B - 13], [L, R4[3]], [R, R4[3]]],
  };

  function rankText(r, x, y, size, wide) {
    return '<text x="' + x + '" y="' + y + '" font-size="' + size + '"' + (r === '10' ? ' textLength="' + wide + '" lengthAdjust="spacingAndGlyphs"' : '') + '>' + r + '</text>';
  }

  function cardHTML(c) {
    var n = S.rank(c), r = S.RANKS[n - 1], s = S.suit(c), body = '';
    if (n === 1) body = pip(s, 50, 86, 46);
    else if (n <= 10) PIPS[n].forEach(function (p) { body += pip(s, p[0], p[1], 19, p[1] > M + 1); });
    else body = '<rect class="court" x="17" y="40" width="66" height="91" rx="7"/>' +
      '<text class="court-r" x="50" y="94" font-size="44" text-anchor="middle">' + r + '</text>' + pip(s, 50, 112, 18);
    return '<svg viewBox="0 0 100 140" aria-hidden="true">' +
      '<g class="lg">' + rankText(r, 8, 29, 27, 30) + pip(s, 83, 19, 17) + body + '</g>' +
      '<g class="sm">' + rankText(r, 7, 40, 40, 42) + pip(s, 83, 20, 24) + pip(s, 50, 95, 52) + '</g>' +
      '</svg>';
  }

  function buildTable() {
    table.textContent = '';
    els = {}; slots = {};
    table.className = 'table ' + st.game;
    slotList().forEach(function (at) {
      var el = document.createElement('div');
      el.className = 'slot ' + at[0] + (at === 'stock' ? ' stock' : at === 'waste' ? ' waste' : '');
      el.dataset.at = at;
      if (at[0] === 'f') el.innerHTML = st.game === 'spider' ? '' : '<span>A</span>';
      if (at === 'stock') el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/></svg>';
      table.appendChild(el); slots[at] = el;
    });
    allCards().forEach(function (x) {
      var el = document.createElement('div');
      el.className = 'card';
      el.dataset.u = x.u;
      el.innerHTML = cardHTML(x.c);
      el.classList.add(S.red(x.c) ? 'red' : 'black', 's' + S.suit(x.c));
      table.appendChild(el); els[x.u] = el;
    });
  }

  // Card size from the table width; fans squeeze to fit the screen height.
  function measure() {
    var cols = st.tab.length, felt = table.parentNode, cs = getComputedStyle(felt);
    var W = Math.min(felt.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), cols >= 10 ? 980 : 840);
    var gap = Math.max(3, Math.min(14, W * 0.014));
    var cw = Math.floor((W - gap * (cols - 1)) / cols), ch = Math.round(cw * 1.4);
    var top = ch + gap * 2;
    var availH = Math.max(ch * 4, innerHeight - (table.getBoundingClientRect().top + window.scrollY) - 16);
    return { cols: cols, W: W, gap: gap, cw: cw, ch: ch, top: top, availH: availH };
  }
  function slotPos(at) {
    var g = geo, k = +at.slice(1), x = 0, y = 0;
    var col = function (i) { return i * (g.cw + g.gap); };
    if (at === 'stock') x = col(0);
    else if (at === 'waste') x = col(1);
    else if (at[0] === 'c') x = col(k);
    else if (at[0] === 'f') x = st.game === 'klondike' ? col(3 + k) : st.game === 'spider' ? col(2 + k) : col(4 + k);
    else if (at[0] === 't') { x = col(k); y = g.top; }
    return { x: x, y: y };
  }

  function layout(instant) {
    geo = measure();
    var g = geo;
    table.style.setProperty('--cw', g.cw + 'px');
    table.style.setProperty('--ch', g.ch + 'px');
    table.style.width = g.W + 'px';
    table.classList.toggle('small', g.cw < 64);
    if (instant) table.classList.add('instant');
    var maxBottom = g.top + g.ch;
    var z = 1;
    var place = function (x, left, topY, zi, extra) {
      var el = els[x.u];
      el.classList.toggle('down', !x.up);
      el.style.transform = 'translate(' + left + 'px,' + topY + 'px)';
      el.style.zIndex = zi;
      el.dataset.at = extra.at; el.dataset.i = extra.i;
    };
    slotList().forEach(function (at) {
      var p = slotPos(at);
      slots[at].style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)';
    });
    // Stock: a slightly stepped pile so its size shows.
    var sp = slotPos('stock');
    st.stock.forEach(function (x, i) {
      var step = Math.min(3, Math.floor(i / 8)) * 1.5;
      place(x, sp.x + step, sp.y - step, z++, { at: 'stock', i: i });
    });
    if (slots.stock) slots.stock.classList.toggle('empty', !st.stock.length);
    if (slots.stock) slots.stock.classList.toggle('can-recycle', !st.stock.length && st.waste.length > 0);
    // Waste: Klondike draw 3 fans the top three sideways.
    var wp = st.game === 'klondike' ? slotPos('waste') : null, fanN = prefs.draw === 3 ? 3 : 1;
    st.waste.forEach(function (x, i) {
      var fromTop = st.waste.length - 1 - i, shift = fromTop < fanN ? (fanN - 1 - fromTop) * g.cw * 0.22 : 0;
      place(x, wp.x + shift, wp.y, z++, { at: 'waste', i: i });
    });
    st.cells.forEach(function (x, k) { if (x) { var p = slotPos('c' + k); place(x, p.x, p.y, 200 + k, { at: 'c' + k, i: 0 }); } });
    st.found.forEach(function (f, k) { var p = slotPos('f' + k); f.forEach(function (x, i) { place(x, p.x, p.y, 300 + i, { at: 'f' + k, i: i }); }); });
    st.tab.forEach(function (pl, k) {
      var p = slotPos('t' + k), downs = pl.filter(function (x) { return !x.up; }).length, ups = pl.length - downs;
      var dGap = g.ch * 0.11, uGap = g.ch * (g.cw < 50 ? 0.3 : 0.26);
      var need = downs * dGap + Math.max(0, ups - 1) * uGap + g.ch, room = g.availH - g.top;
      if (need > room && pl.length > 1) {
        var f = Math.max(0.35, (room - g.ch) / (need - g.ch)); dGap *= f; uGap *= f;
      }
      var y = p.y;
      pl.forEach(function (x, i) { place(x, p.x, y, 500 + i, { at: 't' + k, i: i }); y += x.up ? uGap : dGap; });
      maxBottom = Math.max(maxBottom, y - (pl.length ? (pl[pl.length - 1].up ? uGap : dGap) : 0) + g.ch);
    });
    table.style.height = Math.ceil(maxBottom + 4) + 'px';
    if (instant) { void table.offsetWidth; table.classList.remove('instant'); }
  }

  /* ---------- Acting ---------- */

  function remember() { history.push(S.clone(st)); if (history.length > 300) history.shift(); }
  function began() {
    startClock();
    if (!counted) { counted = true; var s = statFor(st.game); s.played++; write(STATS, stats); }
  }

  function doMove(from, idx, to) {
    if (!S.canMove(st, from, idx, to)) return false;
    remember(); began();
    S.move(st, from, idx, to);
    after();
    return true;
  }
  function doDraw() {
    if (!S.canDraw(st)) {
      if (st.game === 'spider' && st.stock.length) toast('Fill every empty column before dealing');
      return;
    }
    remember(); began();
    S.draw(st);
    after();
  }
  function after() {
    layout(false); status(); save();
    if (S.won(st)) return win();
    if (prefs.auto) setTimeout(autoStep, 170);
  }
  // Plays safe cards up to the foundations, one at a time so it can be seen.
  function autoStep() {
    if (done || dragging) return;
    var m = S.safeAuto(st);
    if (!m) return;
    S.move(st, m.from, m.idx, m.to);
    st.moves--; // automatic moves don't count
    layout(false); status(); save();
    if (S.won(st)) return win();
    setTimeout(autoStep, 110);
  }
  function finish() {
    if (!S.canFinish(st)) return;
    remember();
    busy = true;
    (function step() {
      var list = S.moves(st).filter(function (m) { return m.to[0] === 'f'; });
      if (!list.length) { busy = false; status(); return; }
      S.move(st, list[0].from, list[0].idx, list[0].to);
      layout(false); status();
      if (S.won(st)) { busy = false; return win(); }
      setTimeout(step, 70);
    })();
  }
  function undo() {
    if (!history.length || done || busy) return;
    st = history.pop();
    layout(false); status(); save();
  }

  function win() {
    stopClock();
    done = true;
    track('game_won', 'solitaire/' + st.game);
    var s = statFor(st.game), t = currentTime();
    s.won++; s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak);
    if (!s.best || t < s.best) s.best = t;
    write(STATS, stats);
    save(); status();
    table.classList.add('cheer');
    setTimeout(function () { table.classList.remove('cheer'); }, 1600);
    if (prefs.vibrate && navigator.vibrate) navigator.vibrate([20, 40, 20]);
    showWon(true);
  }
  function showWon(fresh) {
    var s = statFor(st.game), t = currentTime();
    $('#won-title').textContent = GAMES[st.game] + ' solved!';
    $('#won-sub').textContent = st.moves + ' moves · ' + fmt(t) + (s.best && s.best < t ? ' · best ' + fmt(s.best) : fresh && s.best === t && s.won > 1 ? ' · new best' : '') + (s.streak > 1 ? ' · ' + s.streak + ' wins in a row' : '');
    $('#won').hidden = false;
  }

  function hint() {
    if (done || busy) return;
    var list = S.moves(st).filter(function (m) { return m.score > -60; });
    clearHint();
    if (list.length) {
      var m = list[0], p = S.pile(st, m.from), card = p[m.idx] || p[p.length - 1];
      var dst = S.pile(st, m.to), target = dst.length ? els[S.top(dst).u] : slots[m.to];
      for (var i = m.idx; i < p.length; i++) els[p[i].u] && els[p[i].u].classList.add('tip');
      if (m.from[0] === 'c') els[card.u].classList.add('tip');
      target.classList.add('tip-to');
    } else if (S.canDraw(st)) {
      (st.stock.length ? els[S.top(st.stock).u] : slots.stock).classList.add('tip');
      toast(st.game === 'spider' ? 'Deal more cards' : st.stock.length ? 'Turn over a card' : 'Turn the pile over');
    } else toast('No moves left. Undo or start a new game.');
    setTimeout(clearHint, 1500);
  }
  function clearHint() { table.querySelectorAll('.tip, .tip-to').forEach(function (el) { el.classList.remove('tip', 'tip-to'); }); }

  var toastTimer = 0;
  function toast(text) {
    var el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = text; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }

  /* ---------- Pointer: tap to move, drag to place ---------- */

  var press = null, dragging = null;
  table.addEventListener('pointerdown', function (e) {
    if (done || busy || (e.button !== 0 && e.pointerType === 'mouse')) return;
    var el = e.target.closest('.card, .slot');
    if (!el) return;
    var at = el.dataset.at, i = +el.dataset.i;
    if (at === 'stock') { e.preventDefault(); doDraw(); return; }
    if (!el.classList.contains('card')) return;
    var p = S.pile(st, at);
    if (!p || !p[i] || !p[i].up) return;
    // Only the top card moves from the waste or a foundation; runs from the tableau.
    if ((at === 'waste' || at[0] === 'f') && i !== p.length - 1) return;
    if (at[0] === 't' && !S.movableRun(st, p, i)) { shake(el); return; }
    e.preventDefault();
    press = { at: at, i: i, x: e.clientX, y: e.clientY, id: e.pointerId, els: [] };
    for (var k = i; k < (at[0] === 'c' ? i + 1 : p.length); k++) press.els.push(els[(at[0] === 'c' ? st.cells[+at.slice(1)] : p[k]).u]);
    table.setPointerCapture(e.pointerId);
  });
  table.addEventListener('pointermove', function (e) {
    if (!press || e.pointerId !== press.id) return;
    var dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (!dragging && Math.hypot(dx, dy) < 6) return;
    if (!dragging) {
      dragging = press;
      dragging.base = dragging.els.map(function (el) { return { el: el, t: el.style.transform, z: el.style.zIndex }; });
      dragging.els.forEach(function (el, n) { el.classList.add('lift'); el.style.zIndex = 2000 + n; });
    }
    dragging.base.forEach(function (b) {
      var m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(b.t);
      b.el.style.transform = 'translate(' + (+m[1] + dx) + 'px,' + (+m[2] + dy) + 'px)';
    });
    highlightDrop(dropTarget(e));
  });
  function endPress(e) {
    if (!press || (e && e.pointerId !== press.id)) return;
    var p = press; press = null;
    if (dragging) {
      var to = e && e.type === 'pointerup' ? dropTarget(e) : null;
      var d = dragging; dragging = null;
      d.els.forEach(function (el) { el.classList.remove('lift'); });
      highlightDrop(null);
      if (!(to && doMove(d.at, d.i, to))) {
        d.base.forEach(function (b) { b.el.style.zIndex = b.z; });
        layout(false);
      }
      return;
    }
    if (e && e.type === 'pointerup') tap(p.at, p.i);
  }
  table.addEventListener('pointerup', endPress);
  table.addEventListener('pointercancel', endPress);
  table.addEventListener('lostpointercapture', function (e) { if (press) endPress(e); });

  function tap(at, i) {
    if (!prefs.tapMove) return;
    var m = S.bestMoveFor(st, at, i);
    if (m && m.from[0] === 'f' && m.to[0] === 't') m = null; // a tap never pulls a card off a foundation
    if (m) doMove(m.from, m.idx, m.to);
    else shake(els[(at[0] === 'c' ? st.cells[+at.slice(1)] : S.pile(st, at)[i]).u]);
  }
  function shake(el) { if (!el) return; el.classList.remove('nope'); void el.offsetWidth; el.classList.add('nope'); }

  // The pile whose column the dragged cards' centre is over, if the move is legal.
  function dropTarget(e) {
    if (!dragging) return null;
    var tr = table.getBoundingClientRect(), first = dragging.els[0].getBoundingClientRect();
    var cx = first.left + first.width / 2 - tr.left, cy = first.top + geo.ch * 0.3 - tr.top, best = null, bestD = Infinity;
    slotList().forEach(function (at) {
      if (at === 'stock' || at === 'waste' || at === dragging.at) return;
      var pos = slotPos(at), pl = S.pile(st, at), cyTarget = pos.y;
      if (at[0] === 't') { var last = pl.length ? els[pl[pl.length - 1].u] : null; if (last) cyTarget = +/,\s*([-\d.]+)px/.exec(last.style.transform)[1]; }
      var dx = Math.abs(cx - (pos.x + geo.cw / 2));
      if (dx > geo.cw * 0.75) return;
      if (at[0] !== 't' && Math.abs(cy - pos.y - geo.ch * 0.3) > geo.ch) return;
      if (at[0] === 't' && cy < geo.top - geo.ch * 0.4) return;
      var d = dx + Math.abs(cy - cyTarget) * 0.2;
      if (d < bestD && S.canMove(st, dragging.at, dragging.i, at)) { bestD = d; best = at; }
    });
    return best;
  }
  var dropEl = null;
  function highlightDrop(at) {
    if (dropEl) dropEl.classList.remove('drop');
    dropEl = null;
    if (!at) return;
    var pl = S.pile(st, at);
    dropEl = pl.length ? els[S.top(pl).u] : slots[at];
    dropEl.classList.add('drop');
  }

  /* ---------- Controls ---------- */

  document.querySelectorAll('[data-game]').forEach(function (b) {
    b.addEventListener('click', function () { switchGame(b.dataset.game); });
  });
  $('#new').addEventListener('click', function () { if (askNew()) newGame(st.game); });
  $('#again').addEventListener('click', function () { newGame(st.game); });
  $('#undo').addEventListener('click', undo);
  $('#hint').addEventListener('click', hint);
  $('#finish').addEventListener('click', finish);
  $('#restart').addEventListener('click', function () {
    if (!history.length) return;
    remember();
    var seed = st.seed, moves = st.moves;
    st = S.deal(st.game, seed, st.opts); st.moves = moves;
    buildTable(); layout(true); status(); save();
    toast('Back to the start of this deal. Undo brings it back.');
  });
  $('#draw').value = String(prefs.draw);
  $('#draw').addEventListener('change', function () { prefs.draw = +this.value; write(PREFS, prefs); if (opts) opts.refresh(); newGame('klondike'); });
  $('#suits').value = String(prefs.suits);
  $('#suits').addEventListener('change', function () { prefs.suits = +this.value; write(PREFS, prefs); if (opts) opts.refresh(); newGame('spider'); });
  $('#auto').checked = prefs.auto;
  $('#auto').addEventListener('change', function () { prefs.auto = this.checked; write(PREFS, prefs); if (opts) opts.refresh(); if (prefs.auto) autoStep(); });
  applyLook();

  document.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return;
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    var k = e.key.toLowerCase();
    if (k === 'z' || k === 'u') undo();
    else if (k === 'h' && prefs.hints) hint();
    else if (k === 'n') { if (askNew()) newGame(st.game); }
    else if (k === 'd' || k === ' ') doDraw();
    else if (k === 'f') finish();
    else if (k === '1') switchGame('klondike');
    else if (k === '2') switchGame('spider');
    else if (k === '3') switchGame('freecell');
    else return;
    e.preventDefault();
  });

  var rz = 0;
  addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { if (st) layout(true); }, 120); });
  document.addEventListener('visibilitychange', function () {
    if (!st) return;
    if (document.hidden) { stopClock(); save(); } else if (history.length && !done) startClock();
  });
  addEventListener('pagehide', function () { if (st) { stopClock(); save(); } });
  addEventListener('hashchange', function () { var g = location.hash.slice(1); if (GAMES[g] && (!st || g !== st.game)) switchGame(g); });

  switchGame(GAMES[location.hash.slice(1)] ? location.hash.slice(1) : prefs.game);

  // For tests.
  window.__solitaire = {
    get state() { return st; },
    deal: function (game, seed) { newGame(game, seed); },
    move: doMove, draw: doDraw, hint: hint, S: S,
  };
})();

