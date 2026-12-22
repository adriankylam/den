// Minesweeper page: drawing, input, timer, stats and saving. Rules are in mines.js.
(function () {
  'use strict';

  var SAVE = 'mines:game', STATS = 'mines:stats', SETTINGS = 'mines:settings';
  var LONG_PRESS = 380;
  var $ = function (s) { return document.querySelector(s); };
  var boardEl = $('#board'), leftEl = $('#left'), timeEl = $('#time'), resultEl = $('#result');
  var modeBtn = $('#mode'), noGuessBox = $('#noguess');

  var store = (function () {
    try { localStorage.setItem('mines:test', '1'); localStorage.removeItem('mines:test'); return localStorage; }
    catch (e) { return null; }
  })();
  function read(key, fallback) {
    try { var v = JSON.parse(store.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function write(key, value) { if (store) try { store.setItem(key, JSON.stringify(value)); } catch (e) { /* full */ } }

  var settings = Object.assign({ level: 'easy', noGuess: true }, read(SETTINGS, {}));
  if (!Mines.LEVELS[settings.level]) settings.level = 'easy';

  // Options (common/options.*.js), kept in mines:settings with the level.
  var PRESS = { short: 250, normal: 380, long: 600 };
  var opts = window.KibbleOptions ? window.KibbleOptions.create({
    game: 'mines', name: 'Mines', prefs: settings, save: function () { write(SETTINGS, settings); },
    defaults: { noGuess: true, chord: true, tapFlag: false, press: 'normal', timer: true, counter: true, numbers: 'classic', cells: 'auto', vibrate: true, confirm: true },
    sections: [
      { title: 'Play', items: [
        { type: 'switch', key: 'noGuess', label: 'No guessing', hint: 'Every board can be cleared by logic, with no 50/50 guesses. Starts with the next board.' },
        { type: 'switch', key: 'chord', label: 'Tap a number to dig around it', hint: 'Once all its flags are placed. Off: only middle-click or F does it.' },
        { type: 'switch', key: 'tapFlag', label: 'Start in flag mode', hint: 'A tap flags and a long press digs, the other way round.' },
        { type: 'seg', key: 'press', label: 'Long press', hint: 'How long to hold a finger down to flag.', choices: [['short', 'Short'], ['normal', 'Normal'], ['long', 'Long']] },
        { type: 'switch', key: 'confirm', label: 'Ask before a new game', hint: 'Only when a game is under way.' },
      ] },
      { title: 'Look and feel', items: [
        { type: 'seg', key: 'cells', label: 'Cell size', hint: 'Big cells are easier to tap. A board too wide for the screen scrolls.', choices: [['auto', 'Fit'], ['large', 'Large'], ['huge', 'Huge']] },
        { type: 'seg', key: 'numbers', label: 'Number colours', hint: 'Contrast: colour-blind-friendly colours that also differ in lightness.', choices: [['classic', 'Classic'], ['contrast', 'Contrast'], ['mono', 'One colour']] },
        { type: 'switch', key: 'timer', label: 'Show timer', hint: 'Best times still count.' },
        { type: 'switch', key: 'counter', label: 'Show mines left', hint: 'The count of mines minus your flags.' },
        { type: 'switch', key: 'vibrate', label: 'Vibration', hint: 'A buzz when you flag, win or hit a mine, where the phone supports it.' },
      ] },
    ],
    onChange: function (key) { applyOptions(key); },
    data: { prefixes: ['mines'], stats: ['mines:stats'], statsHint: 'Clear your wins, streaks and best times.' }
  }) : null;
  function buzz(p) { if (settings.vibrate && navigator.vibrate) navigator.vibrate(p); }
  var stats = read(STATS, {});
  var saved = read(SAVE, null);
  var board = saved && Mines.validate(saved.board) && Mines.LEVELS[saved.level] ? saved.board : null;
  var level = board ? saved.level : settings.level;
  var elapsed = board ? (saved.elapsed || 0) : 0; // ms played before this page load
  var startedAt = 0;  // when the clock last started, 0 while stopped
  var flagMode = !!settings.tapFlag, cursor = 0, cells = [], tick = 0;

  // Hard is 30 wide; on a narrow screen it's turned on its side (16 wide, 30 tall).
  function dims(name) {
    var l = Mines.LEVELS[name];
    if (l.cols > l.rows && innerWidth < l.cols * 25 + 24) return { rows: l.cols, cols: l.rows, mines: l.mines };
    return l;
  }

  // Analytics event (shared mini-stats script; no-op when tracking is off).
  function track(name, label) { if (window.MiniStats) window.MiniStats.event(name, label); }

  function newGame(name) {
    if (settings.confirm && board && board.status === 'playing' && !confirm('Start a new game? This one will be lost.')) return;
    level = name || level;
    settings.level = level;
    write(SETTINGS, settings);
    var d = dims(level);
    board = Mines.create(d.rows, d.cols, d.mines, settings.noGuess);
    elapsed = 0; stopClock();
    cursor = Math.floor(d.rows / 2) * d.cols + Math.floor(d.cols / 2);
    build(); render(); save();
  }

  /* ---------- Drawing ---------- */

  function build() {
    boardEl.textContent = '';
    boardEl.style.setProperty('--cols', board.cols);
    boardEl.style.setProperty('--rows', board.rows);
    boardEl.dataset.level = level;
    cells = [];
    for (var r = 0; r < board.rows; r++) {
      var row = document.createElement('div');
      row.className = 'row'; row.setAttribute('role', 'row');
      for (var c = 0; c < board.cols; c++) {
        var el = document.createElement('div');
        el.className = 'cell'; el.setAttribute('role', 'gridcell');
        el.id = 'c' + (r * board.cols + c);
        el.dataset.i = r * board.cols + c;
        row.appendChild(el); cells.push(el);
      }
      boardEl.appendChild(row);
    }
    document.querySelectorAll('#levels [data-level]').forEach(function (b) {
      b.setAttribute('aria-checked', String(b.dataset.level === level));
    });
  }

  var FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-flag"/></svg>';
  var MINE = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-mine"/></svg>';

  function render() {
    var over = board.status === 'won' || board.status === 'lost';
    for (var i = 0; i < cells.length; i++) {
      var el = cells[i], cls = 'cell', html = '', label;
      var r = (i / board.cols | 0) + 1, c = i % board.cols + 1;
      if (board.open[i]) {
        if (board.mine[i]) { cls += ' open mine' + (i === board.boom ? ' boom' : ''); html = MINE; label = 'mine'; }
        else {
          var n = Mines.count(board, i);
          cls += ' open n' + n; html = n ? String(n) : '';
          label = n ? n + ' mine' + (n > 1 ? 's' : '') + ' around' : 'empty';
        }
      } else if (over && board.status === 'lost' && board.mine[i] && !board.flag[i]) {
        cls += ' open mine shown'; html = MINE; label = 'mine';
      } else if (board.flag[i]) {
        var wrong = board.status === 'lost' && !board.mine[i];
        cls += ' flag' + (wrong ? ' wrong' : ''); html = FLAG; label = wrong ? 'wrong flag' : 'flagged';
      } else { label = 'hidden'; }
      if (i === cursor) cls += ' cursor';
      if (el.className !== cls) el.className = cls;
      if (el.innerHTML !== html) el.innerHTML = html;
      el.setAttribute('aria-label', 'Row ' + r + ', column ' + c + ': ' + label);
    }
    boardEl.setAttribute('aria-activedescendant', 'c' + cursor);
    boardEl.classList.toggle('over', over);
    leftEl.textContent = String(Mines.flagsLeft(board));
    drawTime();
    if (board.status === 'won') {
      var s = stats[level] || {};
      resultEl.innerHTML = '<b>Cleared in ' + fmt(elapsed) + '.</b> ' + (s.best === elapsed ? 'A new best time!' : 'Best: ' + fmt(s.best));
      resultEl.className = 'ms-result win';
    } else if (board.status === 'lost') {
      resultEl.innerHTML = '<b>Boom.</b> Press New game to try again.';
      resultEl.className = 'ms-result lose';
    } else {
      resultEl.textContent = board.status === 'ready' && board.noGuess ? 'Every board can be cleared without guessing.' : '';
      resultEl.className = 'ms-result';
    }
    modeBtn.setAttribute('aria-pressed', String(flagMode));
    noGuessBox.checked = settings.noGuess;
  }

  function fmt(ms) {
    if (ms == null) return '–';
    var s = Math.floor(ms / 1000), m = Math.floor(s / 60);
    return m + ':' + String(s % 60).padStart(2, '0');
  }
  function now() { return elapsed + (startedAt ? Date.now() - startedAt : 0); }
  function drawTime() { timeEl.textContent = fmt(now()); }
  function startClock() {
    if (startedAt || board.status !== 'playing') return;
    startedAt = Date.now();
    tick = setInterval(drawTime, 250);
  }
  function stopClock() {
    if (startedAt) elapsed += Date.now() - startedAt;
    startedAt = 0; clearInterval(tick);
  }

  function save() {
    if (startedAt) { elapsed += Date.now() - startedAt; startedAt = Date.now(); }
    write(SAVE, { level: level, board: board, elapsed: elapsed });
  }

  /* ---------- Moves ---------- */

  function act(i, how) {
    var before = board.status;
    if (board.open[i] && !settings.chord && !how.force) { cursor = i; render(); return; }
    how = how.how || how;
    if (how === 'flag') {
      if (board.open[i]) Mines.chord(board, i);
      else if (board.status === 'playing') Mines.toggleFlag(board, i);
    } else if (board.open[i]) Mines.chord(board, i);
    else Mines.reveal(board, i);
    if (board.status === 'playing') startClock();
    if (board.status !== before && (board.status === 'won' || board.status === 'lost')) finish();
    cursor = i;
    render(); save();
  }

  function finish() {
    stopClock();
    track(board.status === 'won' ? 'game_won' : 'game_lost', 'minesweeper/' + level);
    var s = stats[level] = Object.assign({ played: 0, won: 0, streak: 0, bestStreak: 0, best: null }, stats[level]);
    s.played++;
    if (board.status === 'won') {
      s.won++; s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak);
      if (s.best == null || elapsed < s.best) s.best = elapsed;
      buzz([20, 40, 20]);
    } else {
      s.streak = 0;
      buzz(120);
    }
    write(STATS, stats);
  }

  /* ---------- Input ---------- */

  var press = null; // { i, timer, fired, type }
  boardEl.addEventListener('pointerdown', function (e) {
    var el = e.target.closest('.cell');
    if (!el || e.button > 0) return;
    var i = +el.dataset.i;
    press = { i: i, fired: false, type: e.pointerType, x: e.clientX, y: e.clientY };
    if (e.pointerType !== 'mouse') {
      press.timer = setTimeout(function () {
        if (!press) return;
        press.fired = true;
        buzz(15);
        act(i, flagMode ? 'dig' : 'flag');
      }, PRESS[settings.press] || LONG_PRESS);
    }
  });
  function cancelPress() { if (press) clearTimeout(press.timer); }
  boardEl.addEventListener('pointermove', function (e) {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) { cancelPress(); press = null; }
  });
  boardEl.addEventListener('pointercancel', function () { cancelPress(); press = null; });
  boardEl.addEventListener('pointerup', function (e) {
    if (!press) return;
    cancelPress();
    var p = press; press = null;
    var el = e.target.closest('.cell');
    if (p.fired || e.button > 0 || !el || +el.dataset.i !== p.i) return;
    act(p.i, flagMode ? 'flag' : 'dig');
  });
  boardEl.addEventListener('contextmenu', function (e) {
    e.preventDefault();
    var el = e.target.closest('.cell');
    // Touch long-presses are handled above; this is the mouse's right button.
    if (el && (!press || press.type === 'mouse')) act(+el.dataset.i, 'flag');
  });
  // Middle click digs around a number, like a two-button chord.
  boardEl.addEventListener('auxclick', function (e) {
    var el = e.target.closest('.cell');
    if (el && e.button === 1) { e.preventDefault(); act(+el.dataset.i, { how: 'dig', force: true }); }
  });

  boardEl.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var r = cursor / board.cols | 0, c = cursor % board.cols, k = e.key;
    var moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[k]) {
      r = Math.max(0, Math.min(board.rows - 1, r + moves[k][0]));
      c = Math.max(0, Math.min(board.cols - 1, c + moves[k][1]));
      cursor = r * board.cols + c;
    } else if (k === ' ' || k === 'Enter') act(cursor, 'dig');
    else if (k === 'f' || k === 'F') act(cursor, { how: 'flag', force: true });
    else return;
    e.preventDefault();
    render();
    cells[cursor].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (e.target.closest && e.target.closest('input, textarea, select')) return;
    var lv = { 1: 'easy', 2: 'medium', 3: 'hard' }[e.key];
    if (lv) newGame(lv);
    else if (e.key === 'n' || e.key === 'N') newGame();
    else return;
    e.preventDefault();
  });

  document.querySelectorAll('#levels [data-level]').forEach(function (b) {
    b.addEventListener('click', function () { newGame(b.dataset.level); });
  });
  $('#new').addEventListener('click', function () { newGame(); });
  modeBtn.addEventListener('click', function () { flagMode = !flagMode; render(); });
  noGuessBox.addEventListener('change', function () {
    settings.noGuess = noGuessBox.checked;
    write(SETTINGS, settings);
    applyOptions('noGuess');
  });

  function applyOptions(key) {
    var root = document.documentElement;
    root.dataset.msNumbers = settings.numbers;
    root.dataset.msCells = settings.cells;
    $('#time').parentNode.hidden = !settings.timer;
    $('#left').parentNode.hidden = !settings.counter;
    if (key === 'noGuess' && board && board.status === 'ready') { board.noGuess = settings.noGuess; save(); }
    if (key === 'tapFlag') flagMode = !!settings.tapFlag;
    if (board) render();
  }
  applyOptions();

  $('#btn-stats').addEventListener('click', function () {
    var rows = '';
    ['easy', 'medium', 'hard'].forEach(function (name) {
      var s = stats[name] || {};
      rows += '<tr><th>' + name[0].toUpperCase() + name.slice(1) + '</th><td>' + (s.played || 0) + '</td><td>' +
        (s.played ? Math.round(100 * s.won / s.played) + '%' : '–') + '</td><td>' + (s.streak || 0) +
        '</td><td>' + fmt(s.best) + '</td></tr>';
    });
    $('#stats-body').innerHTML = rows;
    $('#dlg-stats').showModal();
  });

  // Touch screens get a hint about long-press; the mouse hint stays otherwise.
  if (matchMedia('(pointer: coarse)').matches) {
    $('#help-text').textContent = 'Tap to dig, long-press to flag (or switch on Flag mode). Tap a number whose flags are all placed to dig around it.';
  }

  // Don't count time while the page is hidden.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { stopClock(); save(); }
    else if (board.status === 'playing' && board.placed) startClock();
  });
  addEventListener('pagehide', save);

  /* ---------- Start ---------- */
  if (board) {
    cursor = Math.min(cursor, board.rows * board.cols - 1);
    build(); render();
    if (board.status === 'playing') startClock();
  } else newGame(level);

  // For tests in the browser console.
  window.__mines = { get board() { return board; }, newGame: newGame, act: act };
})();

