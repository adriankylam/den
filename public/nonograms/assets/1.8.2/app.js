// Nonograms page: puzzle list, board drawing, input, undo, saving and stats.
// Rules and the solver are in nonogram.js; the picture pack is in puzzles.js.
(function () {
  'use strict';

  var PROGRESS = 'nonograms:progress', SOLVED = 'nonograms:solved', DAILY = 'nonograms:daily', PREFS = 'nonograms:prefs';
  var STARS = 'nonograms:stars', AWARDS = 'nonograms:awards';
  var EPOCH = new Date(2026, 0, 1); // Daily #1, same start as Fetch
  var $ = function (s) { return document.querySelector(s); };
  var listEl = $('#list'), playEl = $('#play'), chapterEl = $('#chapter'), galleryEl = $('#gallery'), makeEl = $('#make'), boardEl = $('#board'), timerEl = $('#timer');

  var store = (function () {
    try { localStorage.setItem('nonograms:test', '1'); localStorage.removeItem('nonograms:test'); return localStorage; }
    catch (e) { return null; }
  })();
  function read(key, fallback) {
    if (!store) return fallback;
    try { var v = JSON.parse(store.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function write(key, value) { if (store) try { store.setItem(key, JSON.stringify(value)); } catch (e) { /* full */ } }

  var progress = read(PROGRESS, {}), solvedTimes = read(SOLVED, {}), daily = read(DAILY, {}), prefs = read(PREFS, {});
  var stars = read(STARS, {}), awards = read(AWARDS, {});

  // Settings live in nonograms:prefs next to zoom, tool and the random seeds.
  // Unset keys use these defaults; the old "show mistakes" box (assist) maps
  // onto the Mistakes setting.
  var DEFAULTS = {
    mistakes: prefs.assist ? 'show' : 'off', autoX: true, greyParts: true, highlight: true, lockLine: true,
    timer: true, fill: 'ink', lefty: false, sound: false, haptics: true,
    hintBtn: true, helpText: true, bigClues: false,
  };
  var LIVES = 3;
  // The tutorial always flags mistakes and leaves crossing to the player.
  var TUT_OPTS = { mistakes: 'show', autoX: false, greyParts: true, highlight: true, lockLine: true };
  function opt(k) {
    if (cur && cur.pz.tutorial && k in TUT_OPTS) return TUT_OPTS[k];
    return prefs[k] === undefined ? DEFAULTS[k] : prefs[k];
  }
  function setOpt(k, v) { prefs[k] = v; if (k === 'mistakes') delete prefs.assist; write(PREFS, prefs); }
  function checking() { return opt('mistakes') !== 'off'; }
  function overNow() { return !!cur && !cur.done && !cur.unlimited && opt('mistakes') === 'lives' && cur.mistakes >= LIVES; }
  function buzz(p) { if (opt('haptics') && navigator.vibrate) try { navigator.vibrate(p); } catch (e) { /* not allowed */ } }

  // Soft synth clicks, made on the fly (no sound files).
  var audio = null;
  function sfx(kind) {
    if (!opt('sound')) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      var notes = { fill: [[660, 0]], cross: [[440, 0]], erase: [[330, 0]], bad: [[170, 0], [150, .06]], win: [[523, 0], [659, .09], [784, .18], [1047, .27]] }[kind] || [];
      notes.forEach(function (n) {
        var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + n[1];
        o.type = kind === 'bad' ? 'square' : 'triangle'; o.frequency.value = n[0];
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(kind === 'bad' ? 0.05 : 0.08, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + (kind === 'win' ? 0.3 : 0.07));
        o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + 0.32);
      });
    } catch (e) { /* no audio */ }
  }

  // Chapters: the first hand-drawn pack, the colour chapters from
  // chapters.js, then the big pictures from big.js. Every puzzle becomes
  // { id, name, rows ('#'/'.'), colors (a colour per cell, or one colour) }.
  var BIG = typeof NonogramBig !== 'undefined' ? NonogramBig : { pictures: [], pools: {} };
  var COLOR_CHAPTERS = typeof NonogramChapters !== 'undefined' ? NonogramChapters : [];
  var KEY = '123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  // One colour for each single-colour picture, shown once it's solved.
  var MONO = {
    's-heart': '#e04b3c', 's-paw': '#9a6334', 's-bell': '#d9a521', 's-tree': '#45a84f', 's-smile': '#e0a321', 's-note': '#8d5bd1',
    's-arrow': '#3b7dd8', 's-house': '#c4651d', 'm-pup': '#9a6334', 'm-fish': '#f39a2b', 'm-ghost': '#8d5bd1', 'm-sail': '#3b7dd8',
    'm-mushroom': '#e04b3c', 'm-apple': '#e04b3c', 'm-star': '#d9a521', 'm-coffee': '#5b3a1e', 'm-tree': '#2a6e3a', 'm-umbrella': '#f28cb1',
    'm-rocket': '#3b7dd8', 'm-cat': '#5a6069', 'l-cactus': '#45a84f', 'l-bowl': '#c4651d', 'l-lighthouse': '#a8322a', 'l-owl': '#9a6334',
    'l-teapot': '#3b7dd8', 'l-whale': '#24427a', 'x-dog': '#5a6069', 'x-teacup': '#e04b3c', 'x-butterfly': '#8d5bd1', 'x-anchor': '#24427a',
    'x-crown': '#d9a521', 'x-snail': '#c4651d', 'x-penguin': '#2b2d31', 'x-cat': '#5a6069', 'x-key': '#d9a521', 'x-guitar': '#9a6334',
    'x-elephant': '#5a6069', 'x-castle': '#8d5bd1', 'x-tortoise': '#2a6e3a', 'x-ship': '#5b3a1e', 'x-balloon': '#e04b3c', 'x-rabbit': '#9a6334',
    'x-lighthouse': '#a8322a', 'x-bicycle': '#3b7dd8',
  };
  var CHAPTERS = [];
  CHAPTERS.push({ id: 'warmup', name: 'Warm-up', blurb: 'Small grids to learn the ropes', puzzles: NonogramPack[0].puzzles.concat(NonogramPack[1].puzzles) });
  COLOR_CHAPTERS.forEach(function (ch) {
    CHAPTERS.push({ id: ch.id, name: ch.name, blurb: ch.blurb, credit: ch.credit, puzzles: ch.puzzles.map(function (p) {
      var colors = [];
      p.art.forEach(function (row) { for (var i = 0; i < row.length; i++) colors.push(row[i] === '.' ? null : p.palette[KEY.indexOf(row[i])]); });
      return { id: p.id, name: p.name, level: p.level, rows: p.art.map(function (r) { return r.replace(/[^.]/g, '#'); }), colors: colors };
    }) });
  });
  CHAPTERS.push({ id: 'large', name: 'Bigger and bolder', blurb: '15×15 up to 30×30', puzzles: NonogramPack[2].puzzles.concat(BIG.pictures) });
  var PACK = [], byId = {}, chapterOf = {};
  CHAPTERS.forEach(function (ch) {
    ch.puzzles = ch.puzzles.map(function (p) {
      var pz = Object.assign({ chapter: ch.id }, p);
      if (!pz.colors) pz.colors = MONO[pz.id] || null;
      PACK.push(pz); byId[pz.id] = pz;
      return pz;
    });
    chapterOf[ch.id] = ch;
  });

  /* ---------- Days and generated puzzles ---------- */

  function dayNumber(d) {
    var a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()), b = Date.UTC(EPOCH.getFullYear(), EPOCH.getMonth(), EPOCH.getDate());
    return Math.floor((a - b) / 864e5) + 1;
  }
  function isoDate(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  // Hard grids (15×15 and up) come from pools that tools/build-nonograms.mjs
  // checked: one answer, reachable by logic, but only with lookahead.
  function unpack(b64, size) {
    var bin = atob(b64), rows = [];
    for (var r = 0; r < size; r++) {
      var s = '';
      for (var c = 0; c < size; c++) { var i = r * size + c; s += bin.charCodeAt(i >> 3) & (128 >> (i & 7)) ? '#' : '.'; }
      rows.push(s);
    }
    return rows;
  }
  function pool(size) { return BIG.pools[size] || []; }
  var LEVEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' };

  // Weekdays get a hard 15×15, weekends a hard 20×20.
  function dailyPuzzle(d) {
    var n = dayNumber(d), size = d.getDay() === 0 || d.getDay() === 6 ? 20 : 15, list = pool(size), pz;
    pz = { id: 'd-' + isoDate(d), name: 'Daily #' + n, daily: n, date: isoDate(d) };
    if (list.length) {
      var e = list[(n * 37) % list.length];
      pz.rows = unpack(e.g, size); pz.level = e.d;
    } else pz.rows = Nonogram.generate(size, size, Nonogram.seeded(n * 2654435761));
    return pz;
  }
  // 5×5 and 10×10 are made on the spot (line logic is enough); bigger sizes
  // pick from the hard pools. The seed is the pool position plus one.
  // size is a number (square) or 'WxH' for a custom size, made on the spot.
  function randomPuzzle(size, seed) {
    var m = /^(\d+)x(\d+)$/.exec(size);
    if (m) {
      var w = +m[1], h = +m[2];
      return { id: 'r-' + size + '-' + seed, name: w + '×' + h + ' random', random: size, seed: seed, level: w * h <= 100 ? 'easy' : 'medium', rows: Nonogram.generate(w, h, Nonogram.seeded(seed)) };
    }
    var pz = { id: 'r-' + size + '-' + seed, name: size + '×' + size + ' random', random: size, seed: seed }, list = pool(size);
    if (size >= 15 && list.length) {
      var e = list[(seed - 1) % list.length];
      pz.rows = unpack(e.g, size); pz.level = e.d;
    } else { pz.rows = Nonogram.generate(size, size, Nonogram.seeded(seed)); pz.level = size <= 5 ? 'easy' : 'medium'; }
    return pz;
  }
  function newSeed(size) {
    var list = typeof size === 'number' ? pool(size) : [];
    return size >= 15 && list.length ? Math.floor(Math.random() * list.length) + 1 : Math.floor(Math.random() * 2147483647) + 1;
  }

  // The tutorial: a 5×5 heart, solved in guided steps. Each step is done when
  // its cells hold the right marks; the banner always shows the first step
  // that isn't done yet.
  var TUTORIAL = { id: 'tutorial', name: 'How to play', tutorial: true, colors: '#e04b3c', rows: ['.#.#.', '#####', '#####', '.###.', '..#..'] };
  function cellsAre(g, list, v) { return list.every(function (i) { return g[i] === v; }); }
  var TUT_STEPS = [
    { text: 'Row 2 says 5, so all five of its cells are filled. Drag across row 2 to fill it.', ok: function (g) { return cellsAre(g, [5, 6, 7, 8, 9], 1); } },
    { text: 'Row 3 is a 5 too. Fill it the same way.', ok: function (g) { return cellsAre(g, [10, 11, 12, 13, 14], 1); } },
    { text: 'Column 1 says 2, and it has its two. The rest of it must be empty: switch to Cross (or right-click) and cross out its other three cells.', ok: function (g) { return cellsAre(g, [0, 15, 20], 2); } },
    { text: 'Column 5 says 2 as well. Cross out its other three cells.', ok: function (g) { return cellsAre(g, [4, 19, 24], 2); } },
    { text: 'Row 4 says 3, and both of its ends are crossed out. That leaves exactly three cells: fill them.', ok: function (g) { return cellsAre(g, [16, 17, 18], 1); } },
    { text: 'Finish the picture. Columns 2 and 4 say 4, which tells you about rows 1 and 5. Numbers turn grey once they’re done.', ok: function () { return false; } },
  ];
  function tutUpdate() {
    var el = $('#tut');
    el.hidden = !cur.pz.tutorial || cur.done;
    if (el.hidden) return;
    var k = 0;
    while (k < TUT_STEPS.length - 1 && TUT_STEPS[k].ok(cur.grid)) k++;
    $('#tut-step').textContent = 'Step ' + (k + 1) + ' of ' + TUT_STEPS.length;
    if ($('#tut-text').textContent !== TUT_STEPS[k].text) $('#tut-text').textContent = TUT_STEPS[k].text;
  }

  /* ---------- State of the open puzzle ---------- */

  var cur = null; // { pz, w, h, sol, cl, grid, undo, redo, elapsed, startedAt, done, bad, mistakes, hints }
  var tool = 1, cursor = 0, tick = 0, cells = [], rowClueEls = [], colClueEls = [];

  function open(pz) {
    var p = Nonogram.parse(pz.rows), saved = progress[pz.id], grid;
    grid = saved && saved.g && saved.g.length === p.w * p.h ? saved.g.split('').map(Number) : new Array(p.w * p.h).fill(0);
    cur = {
      pz: pz, w: p.w, h: p.h, sol: p.cells, cl: Nonogram.clues(p), grid: grid,
      undo: [], redo: [], elapsed: saved ? saved.t || 0 : 0, startedAt: 0,
      done: !!solvedTimes[pz.id] && grid.join('').replace(/2/g, '0') === p.cells.join(''),
      bad: {}, mistakes: saved ? saved.m || 0 : 0, hints: saved ? saved.h || 0 : 0, unlimited: !!(saved && saved.u),
    };
    cur.over = overNow();
    if (saved && saved.b) saved.b.forEach(function (i) { cur.bad[i] = 1; });
    cursor = 0;
    var t = $('#toast'); if (t) t.classList.remove('show');
    listEl.hidden = true; chapterEl.hidden = true; galleryEl.hidden = true; makeEl.hidden = true; playEl.hidden = false;
    var back = pz.chapter ? '#c/' + pz.chapter : pz.custom ? '#make' : '#';
    if (pz.tutorial) tool = 1;
    $('#play-back').setAttribute('href', back); $('#solved-back').setAttribute('href', back);
    $('#play-back-label').textContent = pz.chapter ? chapterOf[pz.chapter].name : pz.custom ? 'Maker' : 'Puzzles';
    $('#solved-back').textContent = pz.chapter ? 'Back to ' + chapterOf[pz.chapter].name : pz.custom ? 'All puzzles' : 'All puzzles';
    if (pz.custom) $('#solved-back').setAttribute('href', '#');
    build(); render();
    if (!cur.done && !cur.over) startClock();
    showSolved(cur.done);
    scrollTo(0, 0);
    boardEl.focus({ preventScroll: true });
  }

  function close() {
    if (cur) { stopClock(); saveProgress(); }
    cur = null;
    playEl.hidden = true; chapterEl.hidden = true; galleryEl.hidden = true; makeEl.hidden = true; listEl.hidden = false;
    renderList();
  }

  function openChapter(ch) {
    if (cur) { stopClock(); saveProgress(); }
    cur = null;
    playEl.hidden = true; listEl.hidden = true; galleryEl.hidden = true; makeEl.hidden = true; chapterEl.hidden = false;
    var done = 0, html = '';
    ch.puzzles.forEach(function (p, k) {
      var s = solvedTimes[p.id], pr = progress[p.id], w = p.rows[0].length, h = p.rows.length;
      if (s) done++;
      var inner = s ? thumb(p.rows, null, true, p) : pr && /1/.test(pr.g) ? thumb(p.rows, pr.g, false) : '<span class="q">' + (k + 1) + '</span>';
      var label = s ? p.name + ', solved in ' + fmt(s) : ch.name + ' ' + (k + 1) + ', ' + w + ' by ' + h + (pr ? ', in progress' : '');
      html += '<a class="tile' + (s ? ' is-done' : pr ? ' is-started' : '') + '" href="#p/' + p.id + '" aria-label="' + label + '">' +
        '<span class="thumb">' + inner + '</span><span class="name">' + (s ? p.name : w + '×' + h) + '</span>' +
        (s ? '<span class="tile-stars" aria-label="' + starsFor(p.id) + ' of 3 stars">' + starsHtml(starsFor(p.id), true) + '</span><span class="time">' + fmt(s) + '</span>' : '') + '</a>';
    });
    $('#chapter-title').textContent = ch.name;
    $('#chapter-blurb').textContent = ch.blurb;
    $('#chapter-credit').textContent = ch.credit ? 'Our own pictures, inspired by ' + ch.credit + '.' : '';
    $('#chapter-credit').hidden = !ch.credit;
    $('#chapter-count').textContent = done + ' / ' + ch.puzzles.length;
    $('#chapter-bar').style.width = Math.round(done / ch.puzzles.length * 100) + '%';
    $('#chapter-tiles').innerHTML = html;
    scrollTo(0, 0);
  }

  function saveProgress() {
    if (!cur) return;
    if (cur.startedAt) { cur.elapsed += Date.now() - cur.startedAt; cur.startedAt = cur.done ? 0 : Date.now(); }
    var g = cur.grid.join('');
    if (/^0*$/.test(g) && !cur.elapsed) delete progress[cur.pz.id];
    else {
      var entry = { g: g, t: cur.elapsed }, bad = Object.keys(cur.bad).map(Number);
      if (cur.mistakes) entry.m = cur.mistakes;
      if (cur.hints) entry.h = cur.hints;
      if (cur.unlimited) entry.u = 1;
      if (bad.length) entry.b = bad;
      progress[cur.pz.id] = entry;
    }
    write(PROGRESS, progress);
  }

  function fmt(ms) {
    var s = Math.floor(ms / 1000), m = Math.floor(s / 60), h = Math.floor(m / 60);
    return (h ? h + ':' + String(m % 60).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0');
  }
  // Stars: one for solving, one for no hints, one for no mistakes. Pictures
  // solved before stars existed get theirs from the saved hint and mistake
  // counts. The best result is kept.
  function starsFor(id) {
    if (!solvedTimes[id]) return 0;
    if (stars[id]) return stars[id];
    var p = progress[id];
    return p ? 1 + (p.h ? 0 : 1) + (p.m ? 0 : 1) : 1;
  }
  var STAR = '<path d="M12 3.2l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.6l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/>';
  function starsHtml(n, labels) {
    var out = '';
    for (var k = 0; k < 3; k++) out += '<svg viewBox="0 0 24 24" class="' + (k < n ? 'on' : 'off') + '" style="--k:' + k + '"' + (labels ? ' aria-hidden="true"' : '') + '>' + STAR + '</svg>';
    return out;
  }
  function elapsed() { return cur.elapsed + (cur.startedAt ? Date.now() - cur.startedAt : 0); }
  function startClock() {
    if (!cur || cur.startedAt || cur.done || cur.over) return;
    cur.startedAt = Date.now();
    clearInterval(tick);
    tick = setInterval(function () { timerEl.textContent = fmt(elapsed()); }, 500);
  }
  function stopClock() {
    if (cur && cur.startedAt) { cur.elapsed += Date.now() - cur.startedAt; cur.startedAt = 0; }
    clearInterval(tick);
  }

  /* ---------- Board ---------- */

  // The board fits the screen at zoom 1. Big boards on phones would get tiny
  // cells, so they start at a finger-sized minimum and scroll, with the clues
  // pinned to the top and left edges. Zoom (+/−) is saved per board size.
  var COARSE = matchMedia('(pointer: coarse)').matches;
  function wrapHeight() { return Math.max(300, innerHeight - (innerWidth <= 640 ? 200 : 250)); }
  function cellSize() {
    var maxRow = Math.max.apply(null, cur.cl.rows.map(function (c) { return Math.max(1, c.length); }));
    var maxCol = Math.max.apply(null, cur.cl.cols.map(function (c) { return Math.max(1, c.length); }));
    var availW = Math.min(innerWidth - 36, 736), availH = wrapHeight();
    var fit = Math.floor(Math.min((availW - 8) / (cur.w + maxRow * 0.62), (availH - 8) / (cur.h + maxCol * 0.62)));
    fit = Math.max(COARSE ? 17 : 12, Math.min(38, fit));
    var zoom = (prefs.zoom || {})[cur.w] || 1;
    return { cell: Math.max(10, Math.min(60, Math.round(fit * zoom))), maxRow: maxRow, maxCol: maxCol };
  }
  function zoomBy(f) {
    var z = prefs.zoom || (prefs.zoom = {}), now = z[cur.w] || 1, next = Math.max(0.5, Math.min(3, now * f));
    if (Math.abs(next - 1) < 0.05) next = 1;
    if (next === now) return;
    var wrap = boardEl.parentNode, cx = (wrap.scrollLeft + wrap.clientWidth / 2) / wrap.scrollWidth, cy = (wrap.scrollTop + wrap.clientHeight / 2) / wrap.scrollHeight;
    if (next === 1) delete z[cur.w]; else z[cur.w] = +next.toFixed(3);
    write(PREFS, prefs);
    build(); render();
    wrap.scrollLeft = cx * wrap.scrollWidth - wrap.clientWidth / 2;
    wrap.scrollTop = cy * wrap.scrollHeight - wrap.clientHeight / 2;
  }

  function build() {
    var s = cellSize();
    boardEl.style.setProperty('--cell', s.cell + 'px');
    boardEl.parentNode.style.maxHeight = wrapHeight() + 'px';
    boardEl.style.setProperty('--w', cur.w);
    boardEl.style.setProperty('--h', cur.h);
    boardEl.style.setProperty('--row-clues', s.maxRow);
    boardEl.style.setProperty('--col-clues', s.maxCol);
    boardEl.textContent = '';
    cells = []; rowClueEls = []; colClueEls = [];

    var corner = document.createElement('div');
    corner.className = 'corner';
    corner.setAttribute('aria-hidden', 'true');
    boardEl.appendChild(corner);

    var colsEl = document.createElement('div');
    colsEl.className = 'col-clues';
    colsEl.setAttribute('aria-hidden', 'true');
    cur.cl.cols.forEach(function (clue, c) {
      var el = document.createElement('div');
      el.className = 'clue col' + (c % 5 === 4 && c < cur.w - 1 ? ' edge' : '');
      el.innerHTML = (clue.length ? clue : [0]).map(function (n) { return '<span>' + n + '</span>'; }).join('');
      colsEl.appendChild(el); colClueEls.push(el);
    });
    boardEl.appendChild(colsEl);

    var rowsEl = document.createElement('div');
    rowsEl.className = 'row-clues';
    rowsEl.setAttribute('aria-hidden', 'true');
    cur.cl.rows.forEach(function (clue, r) {
      var el = document.createElement('div');
      el.className = 'clue row' + (r % 5 === 4 && r < cur.h - 1 ? ' edge' : '');
      el.innerHTML = (clue.length ? clue : [0]).map(function (n) { return '<span>' + n + '</span>'; }).join('');
      rowsEl.appendChild(el); rowClueEls.push(el);
    });
    boardEl.appendChild(rowsEl);

    var grid = document.createElement('div');
    grid.className = 'cells';
    for (var r = 0; r < cur.h; r++) {
      var rowEl = document.createElement('div');
      rowEl.className = 'grow'; rowEl.setAttribute('role', 'row');
      for (var c = 0; c < cur.w; c++) {
        var el = document.createElement('div'), i = r * cur.w + c;
        el.className = 'cell';
        el.id = 'g' + i;
        el.dataset.i = i;
        el.setAttribute('role', 'gridcell');
        if (c % 5 === 4 && c < cur.w - 1) el.classList.add('vr');
        if (r % 5 === 4 && r < cur.h - 1) el.classList.add('hr');
        rowEl.appendChild(el); cells.push(el);
      }
      grid.appendChild(rowEl);
    }
    boardEl.appendChild(grid);
    $('#play-title').textContent = title();
  }

  function subline() {
    var bits = [cur.w + '×' + cur.h];
    if (cur.pz.level) bits.push(LEVEL[cur.pz.level]);
    if (cur.mistakes) bits.push(cur.mistakes + ' mistake' + (cur.mistakes > 1 ? 's' : ''));
    if (cur.hints) bits.push(cur.hints + ' hint' + (cur.hints > 1 ? 's' : ''));
    return bits.join(' · ');
  }

  function title() {
    var pz = cur.pz;
    if (pz.daily || pz.tutorial) return pz.name;
    if (pz.random) return pz.name;
    if (pz.custom) return cur.done ? pz.name : 'Shared puzzle, ' + cur.w + '×' + cur.h;
    var ch = chapterOf[pz.chapter], n = ch.puzzles.indexOf(pz) + 1;
    return cur.done ? pz.name : ch.name + ' ' + n;
  }

  function render() {
    var g = cur.grid, w = cur.w, h = cur.h, r, c, hl = opt('highlight'), hr = cursor / w | 0, hc = cursor % w;
    for (var i = 0; i < cells.length; i++) {
      var cls = 'cell' + (g[i] === 1 ? ' on' : g[i] === 2 ? ' x' : '') + (g[i] && cur.bad[i] ? ' bad' : '');
      if ((i % w) % 5 === 4 && i % w < w - 1) cls += ' vr';
      if (((i / w) | 0) % 5 === 4 && ((i / w) | 0) < h - 1) cls += ' hr';
      if (i === cursor && !cur.done) cls += ' cursor';
      if (hl && !cur.done && i !== cursor && ((i / w | 0) === hr || i % w === hc)) cls += ' hl';
      if (cells[i].className !== cls && !cells[i].classList.contains('flash')) cells[i].className = cls;
      cells[i].setAttribute('aria-label', 'Row ' + ((i / w | 0) + 1) + ', column ' + (i % w + 1) + ': ' + (g[i] === 1 ? 'filled' : g[i] === 2 ? 'crossed' : 'empty'));
    }
    var parts = opt('greyParts') && !cur.done;
    for (r = 0; r < h; r++) clueState(rowClueEls[r], Nonogram.row(g, w, r), cur.cl.rows[r], parts);
    for (c = 0; c < w; c++) clueState(colClueEls[c], Nonogram.col(g, w, h, c), cur.cl.cols[c], parts);
    var cr = cursor / w | 0, cc = cursor % w;
    rowClueEls.forEach(function (el, k) { el.classList.toggle('hot', k === cr); });
    colClueEls.forEach(function (el, k) { el.classList.toggle('hot', k === cc); });
    boardEl.setAttribute('aria-activedescendant', 'g' + cursor);
    boardEl.classList.toggle('done', cur.done);
    paint();
    timerEl.textContent = fmt(elapsed());
    $('#play-sub').textContent = subline();
    $('#undo').disabled = !cur.undo.length || cur.done || cur.over;
    $('#redo').disabled = !cur.redo.length || cur.done || cur.over;
    renderLives();
    tutUpdate();
    document.querySelectorAll('[data-tool]').forEach(function (b) { b.setAttribute('aria-checked', String(+b.dataset.tool === tool)); });
  }

  // A clue goes grey when its line matches; with "grey finished numbers" on,
  // each number greys as soon as its run is closed off from either end.
  function clueState(el, line, clue, parts) {
    var done = Nonogram.lineDone(line, clue);
    el.classList.toggle('done', done);
    if (!clue.length) return;
    var p = parts && !done ? Nonogram.clueParts(line, clue) : null, spans = el.children;
    for (var k = 0; k < spans.length; k++) spans[k].classList.toggle('ok', !!(p && p[k]));
  }
  function renderLives() {
    var el = $('#lives'), on = opt('mistakes') === 'lives' && !cur.unlimited && !cur.done && !cur.pz.tutorial;
    el.hidden = !on;
    if (!on) return;
    var left = Math.max(0, LIVES - cur.mistakes), html = '';
    for (var k = 0; k < LIVES; k++) html += '<svg viewBox="0 0 24 24" class="' + (k < left ? 'full' : 'lost') + '" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>';
    el.innerHTML = html;
    el.setAttribute('aria-label', left + ' of ' + LIVES + ' lives left');
  }

  // A solved picture shows in its colours.
  function colorOf(pz, i) { return !pz.colors ? null : typeof pz.colors === 'string' ? pz.colors : pz.colors[i]; }
  function paint() {
    for (var i = 0; i < cells.length; i++) {
      var c = cur.done && cur.sol[i] ? colorOf(cur.pz, i) : null;
      if (c) cells[i].style.setProperty('--c', c); else cells[i].style.removeProperty('--c');
    }
  }

  /* ---------- Changes, undo and winning ---------- */

  // With "show mistakes straight away" on, a wrong fill becomes a red cross
  // (and a wrong cross a red fill), and the mistake is counted.
  function wrong(i, v) { return (v === 1 && !cur.sol[i]) || (v === 2 && cur.sol[i]); }
  // quiet: a hint or a restart, which never counts as a mistake.
  function apply(changes, quiet) {
    if (!changes.length || cur.done || cur.over) return;
    var hit = false;
    if (!quiet && checking()) changes.forEach(function (ch) {
      if (wrong(ch[0], ch[2])) { ch[2] = ch[2] === 1 ? 2 : 1; cur.bad[ch[0]] = 1; cur.mistakes++; hit = true; }
    });
    changes.forEach(function (ch) { cur.grid[ch[0]] = ch[2]; });
    if (opt('autoX')) autoCross(changes);
    if (hit) { toast(cur.mistakes >= LIVES && opt('mistakes') === 'lives' && !cur.unlimited ? 'Out of lives' : 'Mistake'); buzz(40); sfx('bad'); }
    else if (!quiet) sfx(changes[0][2] === 1 ? 'fill' : changes[0][2] === 2 ? 'cross' : 'erase');
    cur.undo.push(changes); cur.redo = [];
    if (cur.undo.length > 500) cur.undo.shift();
    startClock();
    if (overNow()) { cur.over = true; stopClock(); track('game_lost'); }
    afterChange();
    if (cur.over) showSolved(false);
  }
  // Auto-cross: once a line touched by a fill matches its numbers, its empty
  // cells are crossed out, in the same undo step.
  function autoCross(changes) {
    var w = cur.w, h = cur.h, rows = {}, cols = {}, k, i;
    changes.forEach(function (ch) { if (ch[2] === 1) { rows[ch[0] / w | 0] = 1; cols[ch[0] % w] = 1; } });
    Object.keys(rows).forEach(function (r) {
      r = +r;
      if (!Nonogram.lineDone(Nonogram.row(cur.grid, w, r), cur.cl.rows[r])) return;
      for (k = 0; k < w; k++) { i = r * w + k; if (cur.grid[i] === 0) { changes.push([i, 0, 2]); cur.grid[i] = 2; } }
    });
    Object.keys(cols).forEach(function (c) {
      c = +c;
      if (!Nonogram.lineDone(Nonogram.col(cur.grid, w, h, c), cur.cl.cols[c])) return;
      for (k = 0; k < h; k++) { i = k * w + c; if (cur.grid[i] === 0) { changes.push([i, 0, 2]); cur.grid[i] = 2; } }
    });
  }
  function afterChange() {
    var filled = cur.grid.map(function (v) { return v === 1 ? 1 : 0; }).join('');
    if (filled === cur.sol.join('')) win();
    render(); saveProgress();
  }
  function undo() {
    if (!cur || cur.done || cur.over) return;
    var ch = cur.undo.pop(); if (!ch) return;
    for (var k = ch.length - 1; k >= 0; k--) cur.grid[ch[k][0]] = ch[k][1];
    cur.redo.push(ch); afterChange();
  }
  function redo() {
    if (!cur || cur.done || cur.over) return;
    var ch = cur.redo.pop(); if (!ch) return;
    ch.forEach(function (x) { cur.grid[x[0]] = x[2]; });
    cur.undo.push(ch); afterChange();
  }

  // Anonymous win/loss counts for the stats dashboard (no-op when tracking is off).
  // Label is the kind of puzzle: daily, random, custom or the chapter id. Never the picture.
  function track(name) {
    var pz = cur && cur.pz;
    if (!pz || pz.tutorial || !window.MiniStats) return;
    window.MiniStats.event(name, 'nonograms/' + (pz.daily ? 'daily' : pz.random ? 'random' : pz.custom ? 'custom' : pz.chapter || 'other'));
  }
  function win() {
    stopClock();
    cur.done = true;
    for (var i = 0; i < cur.grid.length; i++) if (cur.grid[i] === 2) cur.grid[i] = 0;
    cur.bad = {};
    var best = solvedTimes[cur.pz.id];
    if (cur.pz.tutorial) { prefs.learned = 1; write(PREFS, prefs); delete progress.tutorial; write(PROGRESS, progress); }
    else {
      var before = starsFor(cur.pz.id);
      if (!best || cur.elapsed < best) solvedTimes[cur.pz.id] = cur.elapsed;
      write(SOLVED, solvedTimes);
      cur.stars = 1 + (cur.hints ? 0 : 1) + (cur.mistakes ? 0 : 1);
      if (!cur.pz.random) { stars[cur.pz.id] = Math.max(before, cur.stars); write(STARS, stars); }
    }
    if (cur.pz.daily) {
      var last = daily.last;
      if (last !== cur.pz.daily) {
        var today = dayNumber(new Date());
        if (cur.pz.daily === today) {
          daily.streak = last === today - 1 ? (daily.streak || 0) + 1 : 1;
          daily.best = Math.max(daily.best || 0, daily.streak);
          daily.last = today;
        }
        daily.count = (daily.count || 0) + 1;
        write(DAILY, daily);
      }
    }
    buzz([15, 30, 15]); sfx('win');
    track('game_won');
    // Reveal: cells pop in a sweep from the top-left.
    boardEl.classList.add('reveal');
    cells.forEach(function (el, k) { el.style.setProperty('--d', ((k / cur.w | 0) + (k % cur.w)) * 18 + 'ms'); });
    setTimeout(function () { boardEl.classList.remove('reveal'); }, 1400);
    $('#play-title').textContent = title();
    showSolved(true, true);
    var facts = { w: cur.w, h: cur.h, time: cur.elapsed, hints: cur.hints, mistakes: cur.mistakes };
    setTimeout(function () { checkAwards(facts); }, 900);
    announce('Solved' + (cur.pz.daily || cur.pz.random ? '' : ': ' + cur.pz.name) + ', in ' + fmt(cur.elapsed));
  }

  function showSolved(on, fresh) {
    $('#solved').hidden = !on;
    $('#over').hidden = on || !cur.over;
    $('#tools').hidden = on || cur.over;
    $('#hint').hidden = on || cur.over || !!cur.pz.tutorial;
    if (!on) return;
    var pz = cur.pz, t = solvedTimes[pz.id];
    $('#solved-title').textContent = pz.custom ? pz.name : pz.tutorial ? 'Nicely done' : pz.daily ? 'Daily #' + pz.daily + ' solved' : pz.random ? 'Solved' : pz.name;
    var sub = pz.tutorial ? 'That’s all there is to it. Auto-cross (in Settings) crosses out finished lines for you.' : 'Time ' + fmt(cur.elapsed || t || 0);
    var st = pz.tutorial ? 0 : pz.random ? cur.stars || 1 : fresh ? cur.stars : starsFor(pz.id);
    $('#solved-stars').innerHTML = st ? starsHtml(st) : '';
    $('#solved-stars').classList.toggle('pop', !!fresh);
    $('#solved-stars').setAttribute('aria-label', st ? st + ' of 3 stars' + (st < 3 ? ': stars for no hints and no mistakes' : '') : '');
    $('#solved-stars').setAttribute('role', 'img');
    $('#solved-stars').hidden = !st;
    if (pz.tutorial) { $('#solved-sub').textContent = sub; $('#next').textContent = 'Start the Warm-up'; return; }
    if (cur.mistakes) sub += ' · ' + cur.mistakes + ' mistake' + (cur.mistakes > 1 ? 's' : '');
    if (cur.hints) sub += ' · ' + cur.hints + ' hint' + (cur.hints > 1 ? 's' : '');
    if (t && cur.elapsed > t) sub += ' · best ' + fmt(t);
    if (pz.daily && daily.streak && daily.last === dayNumber(new Date())) sub += ' · ' + daily.streak + '-day streak';
    $('#solved-sub').textContent = sub;
    var next = nextPuzzle();
    $('#next').textContent = pz.custom ? 'Make your own' : pz.random ? 'Another one' : next ? 'Next picture' : 'All chapters';
  }
  // Next unsolved picture in the same chapter, then in the chapters after it.
  function nextPuzzle() {
    if (cur.pz.random || cur.pz.daily || cur.pz.custom) return null;
    if (cur.pz.tutorial) return PACK.filter(function (p) { return !solvedTimes[p.id]; })[0] || PACK[0];
    var list = chapterOf[cur.pz.chapter].puzzles, start = list.indexOf(cur.pz), k;
    for (k = start + 1; k < list.length; k++) if (!solvedTimes[list[k].id]) return list[k];
    for (k = 0; k < start; k++) if (!solvedTimes[list[k].id]) return list[k];
    var at = PACK.indexOf(cur.pz);
    for (k = at + 1; k < PACK.length; k++) if (!solvedTimes[PACK[k].id]) return PACK[k];
    return null;
  }

  function check() {
    var wrong = [];
    for (var i = 0; i < cur.grid.length; i++) {
      if ((cur.grid[i] === 1 && !cur.sol[i]) || (cur.grid[i] === 2 && cur.sol[i])) wrong.push(i);
    }
    wrong.forEach(function (i) {
      cells[i].classList.add('flash');
      setTimeout(function () { cells[i].classList.remove('flash'); render(); }, 1600);
    });
    // With mistakes off, wrong cells that Check finds count as mistakes (once each).
    if (!checking()) {
      cur.checked = cur.checked || {};
      wrong.forEach(function (i) { if (!cur.checked[i]) { cur.checked[i] = 1; cur.mistakes++; } });
      if (wrong.length) { saveProgress(); $('#play-sub').textContent = subline(); }
    }
    var msg = wrong.length ? wrong.length + ' mistake' + (wrong.length > 1 ? 's' : '') + ' (marked in red)' : 'No mistakes so far';
    toast(msg);
    announce(msg);
  }

  // Hint: point out a wrong cell if there is one; otherwise find a cell that
  // one row or column settles from what's already marked, and mark it.
  function hint() {
    if (!cur || cur.done || cur.over) return;
    var i, w = cur.w, h = cur.h;
    for (i = 0; i < cur.grid.length; i++) if (cur.grid[i] && wrong(i, cur.grid[i])) {
      cursor = i; render();
      cells[i].classList.add('flash');
      (function (k) { setTimeout(function () { cells[k].classList.remove('flash'); render(); }, 1600); })(i);
      toast('This cell is wrong'); announce('Row ' + ((i / w | 0) + 1) + ', column ' + (i % w + 1) + ' is wrong');
      return;
    }
    var know = cur.grid.map(function (v) { return v === 1 ? 1 : v === 2 ? 0 : -1; });
    var found = null, k, r, c, line, res;
    for (r = 0; r < h && !found; r++) {
      line = know.slice(r * w, r * w + w); res = Nonogram.solveLine(line, cur.cl.rows[r]);
      if (res) for (k = 0; k < w; k++) if (line[k] === -1 && res[k] !== -1) { found = { i: r * w + k, v: res[k], el: rowClueEls[r], what: 'Row ' + (r + 1) }; break; }
    }
    for (c = 0; c < w && !found; c++) {
      line = []; for (r = 0; r < h; r++) line.push(know[r * w + c]);
      res = Nonogram.solveLine(line, cur.cl.cols[c]);
      if (res) for (k = 0; k < h; k++) if (line[k] === -1 && res[k] !== -1) { found = { i: k * w + c, v: res[k], el: colClueEls[c], what: 'Column ' + (c + 1) }; break; }
    }
    if (!found) { // Needs lookahead: reveal a filled cell next to what's known.
      var options = [];
      for (i = 0; i < know.length; i++) if (know[i] === -1 && cur.sol[i]) options.push(i);
      if (!options.length) return;
      i = options[Math.floor(Math.random() * options.length)];
      found = { i: i, v: 1, el: null, what: 'No single line settles a cell now, so here is one' };
    }
    cur.hints++;
    cursor = found.i;
    apply([[found.i, cur.grid[found.i], found.v ? 1 : 2]], true); // a hint is never a mistake
    if (found.el) { found.el.classList.add('tip'); setTimeout(function () { found.el.classList.remove('tip'); }, 2200); }
    var msg = found.el ? found.what + ' settles this cell' : found.what;
    toast(msg); announce(msg + ': ' + (found.v ? 'filled' : 'empty'));
    var el = cells[found.i]; if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  var toastTimer = 0;
  function toast(text, long) {
    var el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = text; el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, long ? 2000 : 1800);
  }
  function announce(t) { $('#announce').textContent = t; }

  /* ---------- Pointer input: tap, drag in a straight line ---------- */

  var stroke = null; // { start, paint, target, axis, last, changes:{i:[i,old,new]} }
  function cellAt(x, y) {
    var el = document.elementFromPoint(x, y);
    el = el && el.closest && el.closest('.cell');
    return el && boardEl.contains(el) ? +el.dataset.i : -1;
  }
  function paintCell(i) {
    if (i < 0 || stroke.changes[i] || stroke.stopped) return;
    var v = cur.grid[i], next;
    if (stroke.erase) { if (v === 0) return; next = 0; }                  // the eraser clears anything
    else if (stroke.paint === 0) { if (v !== stroke.target) return; next = 0; }  // erasing only clears that kind
    else { if (v !== 0) return; next = stroke.paint; }                      // painting only fills empties
    stroke.changes[i] = [i, v, next];
    cur.grid[i] = next;
    if (checking() && next && wrong(i, next)) stroke.stopped = true; // stop at a mistake
  }
  function paintTo(i) {
    if (i < 0) return;
    if (!opt('lockLine')) { paintCell(i); cursor = i; render(); return; }
    var w = cur.w, sr = stroke.start / w | 0, sc = stroke.start % w, r = i / w | 0, c = i % w;
    if (!stroke.axis && i !== stroke.start) stroke.axis = Math.abs(r - sr) > Math.abs(c - sc) ? 'v' : 'h';
    if (stroke.axis === 'h') r = sr; else if (stroke.axis === 'v') c = sc;
    var a, k;
    // Walk out from the starting cell so a mistake stops the stroke where it is.
    if (stroke.axis === 'h') { a = c < sc ? -1 : 1; for (k = sc; k !== c + a; k += a) paintCell(sr * w + k); }
    else if (stroke.axis === 'v') { a = r < sr ? -1 : 1; for (k = sr; k !== r + a; k += a) paintCell(k * w + sc); }
    cursor = r * w + c;
    render();
  }
  boardEl.addEventListener('pointerdown', function (e) {
    if (!cur || cur.done || cur.over) return;
    var i = cellAt(e.clientX, e.clientY);
    if (i < 0 || (e.button !== 0 && e.button !== 2)) return;
    e.preventDefault();
    var target = e.button === 2 || e.ctrlKey ? 2 : tool;
    stroke = { start: i, target: target, erase: target === 0, paint: cur.grid[i] === target ? 0 : target, axis: null, changes: {} };
    boardEl.setPointerCapture(e.pointerId);
    paintCell(i);
    cursor = i;
    render();
  });
  boardEl.addEventListener('pointermove', function (e) {
    if (stroke) paintTo(cellAt(e.clientX, e.clientY));
    else if (cur && !cur.done && e.pointerType === 'mouse' && opt('highlight')) { // the highlight follows the mouse
      var i = cellAt(e.clientX, e.clientY);
      if (i >= 0 && i !== cursor) { cursor = i; render(); }
    }
  });
  function endStroke() {
    if (!stroke) return;
    var list = Object.keys(stroke.changes).map(function (k) { return stroke.changes[k]; });
    // The cells already hold their new values; restore and apply as one undo step.
    list.forEach(function (ch) { cur.grid[ch[0]] = ch[1]; });
    stroke = null;
    apply(list);
    render();
  }
  boardEl.addEventListener('pointerup', endStroke);
  boardEl.addEventListener('pointercancel', endStroke);
  boardEl.addEventListener('lostpointercapture', endStroke);
  boardEl.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* ---------- Keyboard ---------- */

  boardEl.addEventListener('keydown', function (e) {
    if (!cur || cur.over || e.altKey || e.metaKey || e.ctrlKey) return;
    var w = cur.w, r = cursor / w | 0, c = cursor % w, k = e.key;
    var moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[k]) {
      r = (r + moves[k][0] + cur.h) % cur.h; c = (c + moves[k][1] + w) % w;
      cursor = r * w + c;
      render();
    } else if (k === ' ' || k === 'Enter') setCell(cursor, cur.grid[cursor] === 1 ? 0 : 1);
    else if (k === 'x' || k === 'X') setCell(cursor, cur.grid[cursor] === 2 ? 0 : 2);
    else if (k === 'Backspace' || k === 'Delete') setCell(cursor, 0);
    else return;
    e.preventDefault();
  });
  function setCell(i, v) { if (cur.grid[i] !== v) apply([[i, cur.grid[i], v]]); }

  document.addEventListener('keydown', function (e) {
    if (!cur || e.altKey || document.querySelector('dialog[open]')) return;
    if (e.target.closest && e.target.closest('input, textarea, select')) return;
    var k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (k === 'z' && !e.shiftKey) undo();
    else if (k === 'y' || (k === 'z' && e.shiftKey)) redo();
    else if (!mod && k === 'c' && !cur.done && !cur.over) check();
    else if (!mod && k === 'h' && !cur.done) hint();
    else if (!mod && (k === '+' || k === '=')) zoomBy(1.25);
    else if (!mod && (k === '-' || k === '_')) zoomBy(0.8);
    else if (k === 'escape') { location.hash = cur.pz.chapter ? 'c/' + cur.pz.chapter : ''; }
    else return;
    e.preventDefault();
  });

  /* ---------- Buttons ---------- */

  document.querySelectorAll('[data-tool]').forEach(function (b) {
    b.addEventListener('click', function () { tool = +b.dataset.tool; prefs.tool = tool; write(PREFS, prefs); render(); });
  });
  $('#undo').addEventListener('click', undo);
  $('#redo').addEventListener('click', redo);
  $('#check').addEventListener('click', check);
  $('#hint-btn').addEventListener('click', hint);
  $('#zoom-in').addEventListener('click', function () { zoomBy(1.25); });
  $('#zoom-out').addEventListener('click', function () { zoomBy(0.8); });
  $('#restart').addEventListener('click', function () {
    var ch = [];
    cur.grid.forEach(function (v, i) { if (v) ch.push([i, v, 0]); });
    if (ch.length) { apply(ch, true); toast('Cleared. Undo brings it back.'); }
  });
  // Out of lives: start the picture again (time kept), or play on without lives.
  $('#over-restart').addEventListener('click', function () {
    cur.grid = cur.grid.map(function () { return 0; }); cur.bad = {}; cur.mistakes = 0; cur.undo = []; cur.redo = []; cur.over = false;
    saveProgress(); startClock(); showSolved(false); render(); boardEl.focus({ preventScroll: true });
  });
  $('#over-continue').addEventListener('click', function () {
    cur.unlimited = true; cur.over = false;
    saveProgress(); startClock(); showSolved(false); render(); boardEl.focus({ preventScroll: true });
  });
  $('#next').addEventListener('click', function () {
    if (cur.pz.random) { location.hash = 'random/' + cur.pz.random; route(true); return; }
    if (cur.pz.custom) { location.hash = 'make'; return; }
    var n = nextPuzzle();
    location.hash = n ? 'p/' + n.id : '';
  });
  if (prefs.tool === 2 || prefs.tool === 0) tool = prefs.tool;
  if (matchMedia('(pointer: coarse)').matches) {
    $('#hint').textContent = 'Drag to fill several cells at once. Switch to Cross to mark cells you know are empty. On a zoomed-in board, drag the numbers to scroll.';
  }

  /* ---------- Dialogs: How to play, Progress, Settings ---------- */

  function openDialog(name) {
    var d = $('#dlg-' + name);
    if (!d || d.open) return;
    if (name === 'stats') { calMonth = null; renderStats(); }
    if (name === 'settings') renderSettings();
    if (cur) stopClock();
    d.showModal();
    d.focus();
  }
  document.querySelectorAll('[data-open]').forEach(function (b) {
    b.addEventListener('click', function () { openDialog(b.dataset.open); });
  });
  document.querySelectorAll('dialog').forEach(function (d) {
    d.addEventListener('click', function (e) {
      if (e.target === d) d.close(); // a click on the backdrop
      var a = e.target.closest && e.target.closest('a[href^="#"]');
      if (a) d.close();
    });
    d.addEventListener('close', function () {
      if (cur && !document.hidden) { startClock(); boardEl.focus({ preventScroll: true }); }
    });
  });

  // Settings
  var MISTAKE_HELP = {
    off: 'Check your work yourself with the Check button.',
    show: 'Wrong moves are flipped, marked in red and counted.',
    lives: 'Like Show, but the third mistake ends the try.',
  };
  function renderSettings() {
    document.querySelectorAll('[data-pref]').forEach(function (el) { el.checked = !!opt(el.dataset.pref); });
    var m = prefs.mistakes || DEFAULTS.mistakes, f = opt('fill');
    document.querySelectorAll('#set-mistakes [data-value]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.value === m)); });
    document.querySelectorAll('#set-fill [data-value]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.value === f)); });
    $('#mistakes-help').textContent = MISTAKE_HELP[m];
    $('#vibrate-row').hidden = !navigator.vibrate;
    // Stand-alone links (common/kibble.*.js fills these too, where it can).
    var solo = /[?&]solo\b/.test(location.search);
    document.querySelectorAll('.kg-solo-row').forEach(function (r) { r.hidden = solo; });
    document.querySelectorAll('.kg-full-row').forEach(function (r) { r.hidden = !solo; });
    var soloLink = document.querySelector('[data-kg-solo-link]'), fullLink = document.querySelector('[data-kg-full-link]');
    if (soloLink) soloLink.href = location.pathname + '?solo' + location.hash;
    if (fullLink) fullLink.href = location.pathname + location.hash;
  }
  function settingsChanged() {
    applyLook();
    renderSettings();
    if (!cur) return;
    var was = cur.over;
    cur.over = overNow() || (was && opt('mistakes') === 'lives' && !cur.unlimited && cur.mistakes >= LIVES);
    showSolved(cur.done);
    render();
  }
  document.querySelectorAll('[data-pref]').forEach(function (el) {
    el.addEventListener('change', function () { setOpt(el.dataset.pref, el.checked); settingsChanged(); });
  });
  document.querySelectorAll('#set-mistakes [data-value], #set-fill [data-value]').forEach(function (b) {
    b.addEventListener('click', function () { setOpt(b.parentNode.id === 'set-fill' ? 'fill' : 'mistakes', b.dataset.value); settingsChanged(); });
  });
  function applyLook() {
    var f = opt('fill'), root = document.documentElement;
    if (f && f !== 'ink') root.dataset.ngFill = f; else delete root.dataset.ngFill;
    timerEl.hidden = !opt('timer');
    $('#tools').classList.toggle('lefty', !!opt('lefty'));
    $('#hint-btn').hidden = !opt('hintBtn');
    $('#hint').classList.toggle('off', !opt('helpText'));
    root.classList.toggle('ng-big', !!opt('bigClues'));
  }

  // Progress: totals, a calendar of daily puzzles, and each chapter.
  var calMonth = null, MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function renderStats() {
    var today = new Date(), solvedPics = PACK.filter(function (p) { return solvedTimes[p.id]; }).length;
    var dailyDone = Object.keys(solvedTimes).filter(function (k) { return /^d-/.test(k); });
    var streak = daily.last >= dayNumber(today) - 1 ? daily.streak || 0 : 0;
    var times = dailyDone.map(function (k) { return solvedTimes[k]; }).sort(function (a, b) { return a - b; });
    var allStars = 0; PACK.forEach(function (p) { allStars += starsFor(p.id); });
    var tiles = [
      [solvedPics, 'of ' + PACK.length + ' pictures'],
      [allStars, 'of ' + PACK.length * 3 + ' stars'],
      [Math.max(daily.count || 0, dailyDone.length), 'dailies' + (times.length ? ', best ' + fmt(times[0]) : '')],
      [streak, 'day streak'],
    ];
    $('#stat-row').innerHTML = tiles.map(function (t) { return '<div class="stat"><b>' + t[0] + '</b><span>' + t[1] + '</span></div>'; }).join('');
    renderCalendar();
    renderAwards();
    $('#ch-stats').innerHTML = CHAPTERS.map(function (ch) {
      var done = ch.puzzles.filter(function (p) { return solvedTimes[p.id]; }), total = 0;
      done.forEach(function (p) { total += solvedTimes[p.id]; });
      return '<a class="ch-row' + (done.length === ch.puzzles.length ? ' is-done' : '') + '" href="#c/' + ch.id + '"><span class="ch-name">' + ch.name + '</span>' +
        '<span class="progress"><span style="width:' + Math.round(done.length / ch.puzzles.length * 100) + '%"></span></span>' +
        '<span class="ch-num">' + done.length + '/' + ch.puzzles.length + '</span>' +
        '<span class="ch-time">' + (done.length ? fmt(total) : '') + '</span></a>';
    }).join('');
  }
  function renderCalendar() {
    var today = new Date();
    if (!calMonth) calMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    var y = calMonth.getFullYear(), m = calMonth.getMonth(), first = new Date(y, m, 1), days = new Date(y, m + 1, 0).getDate();
    var lead = (first.getDay() + 6) % 7, html = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(function (d) { return '<span class="dow">' + d + '</span>'; }).join('');
    for (var k = 0; k < lead; k++) html += '<span></span>';
    var todayN = dayNumber(today);
    for (var d = 1; d <= days; d++) {
      var date = new Date(y, m, d), n = dayNumber(date), iso = isoDate(date), id = 'd-' + iso;
      var cls = solvedTimes[id] ? 'solved' : progress[id] ? 'started' : '';
      if (n === todayN) cls += ' today';
      var big = date.getDay() === 0 || date.getDay() === 6 ? '20×20' : '15×15';
      if (n < 1 || n > todayN) html += '<span class="day off">' + d + '</span>';
      else html += '<a class="day ' + cls + '" href="#daily/' + iso + '" aria-label="Daily #' + n + ', ' + d + ' ' + MONTHS[m] + ', ' + big +
        (solvedTimes[id] ? ', solved in ' + fmt(solvedTimes[id]) : progress[id] ? ', started' : '') + '">' + d + '</a>';
    }
    $('#cal-grid').innerHTML = html;
    $('#cal-month').textContent = MONTHS[m] + ' ' + y;
    $('#cal-prev').disabled = y === EPOCH.getFullYear() && m <= EPOCH.getMonth();
    $('#cal-next').disabled = y === today.getFullYear() && m >= today.getMonth();
  }
  $('#cal-prev').addEventListener('click', function () { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1); renderCalendar(); });
  $('#cal-next').addEventListener('click', function () { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1); renderCalendar(); });
  applyLook();

  /* ---------- Maker and custom sizes ---------- */

  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  var maker = null;
  function openMaker(code) {
    if (cur) { stopClock(); saveProgress(); }
    cur = null;
    playEl.hidden = true; listEl.hidden = true; chapterEl.hidden = true; galleryEl.hidden = true; makeEl.hidden = false;
    maker = maker || NonogramMaker.create({ read: read, write: write, toast: toast, thumb: thumb, esc: esc, solved: function (id) { return !!solvedTimes[id]; } });
    maker.show(code);
    scrollTo(0, 0);
  }
  $('#custom-size').addEventListener('click', function () {
    var last = prefs.customSize || [15, 10];
    $('#size-w').value = last[0]; $('#size-h').value = last[1];
    var d = $('#dlg-size'); d.showModal(); $('#size-w').focus();
  });
  $('#size-form').addEventListener('submit', function (e) {
    if (e.submitter && e.submitter.value !== 'go') return;
    var w = Math.max(5, Math.min(30, +$('#size-w').value || 15)), h = Math.max(5, Math.min(30, +$('#size-h').value || 10));
    prefs.customSize = [w, h]; write(PREFS, prefs);
    setTimeout(function () { location.hash = 'random/' + w + 'x' + h; }, 0);
  });

  /* ---------- Gallery, achievements ---------- */

  function chapterStars(ch) { var n = 0; ch.puzzles.forEach(function (p) { n += starsFor(p.id); }); return n; }

  function openGallery() {
    if (cur) { stopClock(); saveProgress(); }
    cur = null;
    playEl.hidden = true; listEl.hidden = true; chapterEl.hidden = true; makeEl.hidden = true; galleryEl.hidden = false;
    var html = '', count = 0;
    CHAPTERS.forEach(function (ch) {
      var done = ch.puzzles.filter(function (p) { return solvedTimes[p.id]; });
      if (!done.length) return;
      count += done.length;
      html += '<h2 class="ng-h2">' + ch.name + ' <small>' + done.length + ' / ' + ch.puzzles.length + '</small></h2><div class="tiles big gallery-tiles">' +
        done.map(function (p) {
          return '<button type="button" class="tile is-done" data-pic="' + p.id + '" aria-label="' + p.name + '"><span class="thumb">' + thumb(p.rows, null, true, p) + '</span>' +
            '<span class="name">' + p.name + '</span><span class="tile-stars">' + starsHtml(starsFor(p.id), true) + '</span></button>';
        }).join('') + '</div>';
    });
    $('#gallery-sub').textContent = count ? count + ' of ' + PACK.length + ' pictures. Tap one to watch it again.' : 'Pictures you solve are hung here, in colour.';
    $('#gallery-body').innerHTML = html || '<p class="empty">Nothing here yet. <a href="#p/' + PACK[0].id + '">Solve your first picture</a>.</p>';
    scrollTo(0, 0);
  }
  $('#gallery-body').addEventListener('click', function (e) {
    var b = e.target.closest('[data-pic]');
    if (b) showPicture(byId[b.dataset.pic]);
  });

  // The picture viewer replays the reveal: cells pop in, in a sweep.
  var picShown = null;
  function showPicture(pz) {
    picShown = pz;
    var w = pz.rows[0].length, h = pz.rows.length, el = $('#picture'), html = '', step = Math.max(6, 400 / (w + h));
    for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) {
      var on = pz.rows[r][c] === '#', col = on ? colorOf(pz, r * w + c) || 'var(--fill)' : '';
      html += '<i' + (on ? ' class="on" style="--c:' + col + ';--d:' + Math.round((r + c) * step) + 'ms"' : '') + '></i>';
    }
    el.style.setProperty('--w', w); el.style.setProperty('--h', h);
    el.innerHTML = html;
    $('#picture-title').textContent = pz.name;
    $('#picture-stars').innerHTML = starsHtml(starsFor(pz.id), true);
    $('#picture-meta').textContent = chapterOf[pz.chapter].name + ' · ' + w + '×' + h + ' · best ' + fmt(solvedTimes[pz.id]);
    $('#picture-play').setAttribute('href', '#again/' + pz.id);
    var d = $('#dlg-picture');
    if (!d.open) { d.showModal(); d.focus(); }
    replayPicture();
  }
  function replayPicture() {
    var el = $('#picture');
    el.classList.remove('play'); void el.offsetWidth; el.classList.add('play');
  }
  $('#picture-replay').addEventListener('click', replayPicture);

  // Achievements are worked out from what's saved; the date each one was
  // first earned goes in nonograms:awards. A few depend on the solve that
  // just happened (win), so those are only earned then.
  var GAME_CHAPTERS = ['openttd', 'freeciv', 'freedoom', 'luanti', 'warzone', 'themepark'];
  var AWARD_LIST = [
    ['learn', 'Quick study', 'Finish the tutorial', function (x) { return [x.learned, 1]; }],
    ['first', 'First picture', 'Solve a picture', function (x) { return [x.pics, 1]; }],
    ['ten', 'Ten in the frame', 'Solve 10 pictures', function (x) { return [x.pics, 10]; }],
    ['fifty', 'Gallery opening', 'Solve 50 pictures', function (x) { return [x.pics, 50]; }],
    ['hundred', 'Century', 'Solve 100 pictures', function (x) { return [x.pics, 100]; }],
    ['all', 'Every last pixel', 'Solve every picture', function (x) { return [x.pics, PACK.length]; }],
    ['chapter', 'Chapter closed', 'Finish a chapter', function (x) { return [x.chapters, 1]; }],
    ['games', 'Player two', 'Finish all six video game chapters', function (x) { return [x.games, GAME_CHAPTERS.length]; }],
    ['spotless', 'Spotless', 'Get 3 stars on 25 pictures', function (x) { return [x.three, 25]; }],
    ['gold', 'Gold leaf', 'Get 3 stars on every picture in a chapter', function (x) { return [x.goldCh, 1]; }],
    ['daily', 'Daily habit', 'Solve a daily puzzle', function (x) { return [x.dailies, 1]; }],
    ['regular', 'Regular', 'Solve 25 daily puzzles', function (x) { return [x.dailies, 25]; }],
    ['week', 'Week of grids', 'Reach a 7-day daily streak', function (x) { return [x.streak, 7]; }],
    ['month', 'Month of grids', 'Reach a 30-day daily streak', function (x) { return [x.streak, 30]; }],
    ['quick', 'Quick draw', 'Solve a 10×10 in under a minute', function (x) { return [x.quick, 1]; }],
    ['unaided', 'No help needed', 'Solve a 20×20 or bigger with no hints', function (x) { return [x.unaided, 1]; }],
    ['big', 'Big picture', 'Solve a 25×25 or bigger', function (x) { return [x.big, 1]; }],
  ];
  function awardFacts(win) {
    var x = { pics: 0, chapters: 0, games: 0, three: 0, goldCh: 0, learned: prefs.learned ? 1 : 0, quick: 0, unaided: 0, big: 0 };
    PACK.forEach(function (p) {
      if (!solvedTimes[p.id]) return;
      x.pics++;
      if (starsFor(p.id) === 3) x.three++;
      var w = p.rows[0].length;
      if (w === 10 && solvedTimes[p.id] < 60000) x.quick = 1;
      if (w >= 25) x.big = 1;
    });
    CHAPTERS.forEach(function (ch) {
      var all = ch.puzzles.every(function (p) { return solvedTimes[p.id]; });
      if (all) { x.chapters++; if (GAME_CHAPTERS.indexOf(ch.id) >= 0) x.games++; }
      if (all && ch.puzzles.every(function (p) { return starsFor(p.id) === 3; })) x.goldCh = 1;
    });
    x.dailies = Math.max(daily.count || 0, Object.keys(solvedTimes).filter(function (k) { return /^d-/.test(k); }).length);
    x.streak = daily.best || daily.streak || 0;
    if (win) {
      if (win.w === 10 && win.time < 60000) x.quick = 1;
      if (win.w >= 20 && !win.hints) x.unaided = 1;
      if (win.w >= 25) x.big = 1;
    }
    return x;
  }
  function checkAwards(win, quiet) {
    var x = awardFacts(win), fresh = [];
    AWARD_LIST.forEach(function (a) {
      var got = a[3](x);
      if (!awards[a[0]] && got[0] >= got[1]) { awards[a[0]] = isoDate(new Date()); fresh.push(a[1]); }
    });
    if (!fresh.length) return;
    write(AWARDS, awards);
    if (quiet) return;
    fresh.forEach(function (name, k) { setTimeout(function () { toast('Achievement: ' + name, true); }, k * 2200); });
  }
  var TROPHY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v3.5M8.5 20h7M10 16.5h4"/></svg>';
  function renderAwards() {
    var x = awardFacts(null), n = 0;
    $('#awards').innerHTML = AWARD_LIST.map(function (a) {
      var got = a[3](x), done = !!awards[a[0]];
      if (done) n++;
      var bar = !done && a[3](x)[1] > 1 ? '<span class="aw-prog">' + Math.min(got[0], got[1]) + ' / ' + got[1] + '</span>' : '';
      return '<div class="award' + (done ? ' is-done' : '') + '" title="' + a[2] + (done ? ' (earned ' + awards[a[0]] + ')' : '') + '">' + TROPHY +
        '<span><b>' + a[1] + '</b><small>' + a[2] + '</small></span>' + bar + '</div>';
    }).join('');
    $('#awards-count').textContent = n + ' / ' + AWARD_LIST.length;
  }

  /* ---------- Puzzle list ---------- */

  function thumb(rows, grid, solved, pz) {
    var h = rows.length, w = rows[0].length, rects = '';
    for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) {
      var on = solved ? rows[r][c] === '#' : grid && grid[r * w + c] === '1';
      if (!on) continue;
      var col = solved && pz ? colorOf(pz, r * w + c) : null;
      rects += '<rect x="' + c + '" y="' + r + '" width="1.04" height="1.04"' + (col ? ' fill="' + col + '"' : '') + '/>';
    }
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" class="' + (solved ? 'solved' : 'partial') + '">' + rects + '</svg>';
  }

  function renderList() {
    var today = new Date(), d = dailyPuzzle(today), dSolved = solvedTimes[d.id], dProg = progress[d.id];
    $('#daily-sub').textContent = d.name + ' · ' + d.rows.length + '×' + d.rows.length + (d.level ? ' · ' + LEVEL[d.level] : '') + (dSolved ? ' · solved in ' + fmt(dSolved) : dProg ? ' · in progress' : '');
    $('#daily-thumb').innerHTML = dSolved ? thumb(d.rows, null, true) : dProg ? thumb(d.rows, dProg.g, false) : '<span class="q">' + d.rows.length + '</span>';
    var streak = daily.last >= dayNumber(today) - 1 ? daily.streak || 0 : 0;
    $('#daily-badge').textContent = streak > 1 ? streak + '-day streak' : dSolved ? 'Done' : 'New';
    $('#daily-card').classList.toggle('is-done', !!dSolved);

    var html = '', solvedCount = 0;
    CHAPTERS.forEach(function (ch) {
      var done = ch.puzzles.filter(function (p) { return solvedTimes[p.id]; }).length;
      solvedCount += done;
      // A mosaic of the first few pictures: solved ones in colour.
      var mosaic = ch.puzzles.slice(0, 6).map(function (p) {
        return '<span class="m' + (solvedTimes[p.id] ? ' on' : '') + '">' + (solvedTimes[p.id] ? thumb(p.rows, null, true, p) : '') + '</span>';
      }).join('');
      html += '<a class="chapter-card' + (done === ch.puzzles.length ? ' is-done' : '') + '" href="#c/' + ch.id + '">' +
        '<span class="mosaic">' + mosaic + '</span>' +
        '<span class="cc-text"><b>' + ch.name + '</b><small>' + ch.blurb + '</small></span>' +
        '<span class="cc-count">' + done + ' / ' + ch.puzzles.length + (done ? ' <span class="cc-stars" title="Stars">★ ' + chapterStars(ch) + '</span>' : '') + '</span>' +
        '<span class="progress"><span style="width:' + Math.round(done / ch.puzzles.length * 100) + '%"></span></span></a>';
    });
    $('#chapters').innerHTML = html;
    $('#learn-link').hidden = solvedCount > 0 || !!prefs.learned;
    $('#list-stats').textContent = solvedCount + ' of ' + PACK.length + ' pictures solved' + (daily.count ? ' · ' + daily.count + ' daily puzzle' + (daily.count > 1 ? 's' : '') : '') + (daily.best > 1 ? ' · best streak ' + daily.best + ' days' : '');
  }

  /* ---------- Routing: #p/<id>, #daily, #daily/<yyyy-mm-dd>, #random/<size> ---------- */

  function route(fresh) {
    var h = decodeURIComponent(location.hash.slice(1)), m;
    if (cur) { stopClock(); saveProgress(); }
    if ((m = /^p\/(.+)$/.exec(h)) && byId[m[1]]) return open(byId[m[1]]);
    if ((m = /^c\/(.+)$/.exec(h)) && chapterOf[m[1]]) return openChapter(chapterOf[m[1]]);
    if (h === 'daily') return open(dailyPuzzle(new Date()));
    if (h === 'learn') { delete progress.tutorial; return open(TUTORIAL); }
    if (h === 'gallery') return openGallery();
    if (h === 'make' || (m = /^make\/(.+)$/.exec(h))) return openMaker(h === 'make' ? null : m[1]);
    if ((m = /^x\/(.+)$/.exec(h))) {
      var shared = NonogramMaker.toPuzzle(m[1]);
      if (shared) return open(shared);
      toast('That puzzle link is broken');
    }
    if ((m = /^again\/(.+)$/.exec(h)) && byId[m[1]]) { // play a solved picture again (best time and stars stay)
      delete progress[m[1]]; write(PROGRESS, progress);
      history.replaceState(null, '', '#p/' + m[1]);
      return open(byId[m[1]]);
    }
    if ((m = /^daily\/(\d{4})-(\d{2})-(\d{2})$/.exec(h))) {
      var d = new Date(+m[1], +m[2] - 1, +m[3]);
      if (d <= new Date() && dayNumber(d) >= 1) return open(dailyPuzzle(d));
    }
    var custom = /^random\/(\d+)x(\d+)$/.exec(h);
    if (custom && (+custom[1] < 5 || +custom[1] > 30 || +custom[2] < 5 || +custom[2] > 30)) custom = null;
    if ((m = /^random\/(5|10|15|20|25)$/.exec(h)) || custom) {
      var size = custom ? custom[1] + 'x' + custom[2] : +m[1], last = prefs['random' + size];
      // Keep the unfinished random grid; make a new one once it's solved (or on "Another one").
      if (fresh === true || !last || solvedTimes['r-' + size + '-' + last]) {
        if (last) { delete progress['r-' + size + '-' + last]; delete solvedTimes['r-' + size + '-' + last]; }
        last = prefs['random' + size] = newSeed(size);
        write(PREFS, prefs); write(SOLVED, solvedTimes); write(PROGRESS, progress);
      }
      return open(randomPuzzle(size, last));
    }
    if (h) history.replaceState(null, '', location.pathname + location.search);
    close();
  }
  addEventListener('hashchange', function () { route(false); });

  var resizeTimer = 0;
  addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { if (cur) { build(); render(); } }, 150);
  });
  document.addEventListener('visibilitychange', function () {
    if (!cur) return;
    if (document.hidden) { stopClock(); saveProgress(); } else startClock();
  });
  addEventListener('pagehide', function () { if (cur) saveProgress(); });

  checkAwards(null, true); // earn, quietly, what earlier play already deserves
  route(false);

  // For tests in the browser console.
  window.__nonograms = {
    get current() { return cur; },
    solveAllButOne: function () { // fills every solution cell but the last
      var last = cur.sol.lastIndexOf(1), ch = [];
      cur.sol.forEach(function (v, i) { if (v && i !== last && cur.grid[i] !== 1) ch.push([i, cur.grid[i], 1]); });
      apply(ch); return last;
    },
    dailyPuzzle: dailyPuzzle,
    chapters: CHAPTERS,
    randomPuzzle: randomPuzzle,
    hint: hint,
    zoomBy: zoomBy,
    opt: opt,
    showPicture: function (id) { showPicture(byId[id]); },
    maker: function () { return maker; },
    awards: function () { return awards; },
    openDialog: openDialog,
  };
})();

// The shared Options panel: a popover on desktop, a bottom sheet on phones,
// plus backup and reset rows (common/options.*.js).
if (window.KibbleOptions) window.KibbleOptions.enhance(document.getElementById('dlg-settings'), {
  game: 'nonograms', name: 'Nonograms',
  data: {
    prefixes: ['nonograms'], stats: ['nonograms:progress', 'nonograms:solved', 'nonograms:daily', 'nonograms:stars', 'nonograms:awards'],
    statsLabel: 'Reset progress', statsHint: 'Clear solved pictures, stars, awards and daily streaks. Pictures you made stay.',
    statsConfirm: 'Clear all your Nonograms progress?'
  }
});
