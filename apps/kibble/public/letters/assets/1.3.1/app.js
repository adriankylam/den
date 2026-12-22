// Letters page: the wheel, typing, found words, ranks and saving. Rules are in letters.js.
(function () {
  'use strict';

  var FOUND = 'letters:found', PREFS = 'letters:prefs';
  var $ = function (s) { return document.querySelector(s); };

  var store = (function () {
    try { localStorage.setItem('letters:test', '1'); localStorage.removeItem('letters:test'); return localStorage; }
    catch (e) { return null; }
  })();
  function read(key, fallback) {
    if (!store) return fallback;
    try { var v = JSON.parse(store.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function write(key, value) { if (store) try { store.setItem(key, JSON.stringify(value)); } catch (e) { /* full */ } }

  var foundAll = read(FOUND, {}), prefs = read(PREFS, {});

  // Options (common/options.*.js), kept in letters:prefs with the practice wheel.
  var opts = window.KibbleOptions ? window.KibbleOptions.create({
    game: 'letters', name: 'Letters', prefs: prefs, save: function () { write(PREFS, prefs); },
    defaults: { sort: 'az', counts: false, bonus: true, clear: true, praise: true, big: false, vibrate: true, rank: true },
    sections: [
      { title: 'Play', items: [
        { type: 'switch', key: 'clear', label: 'Clear a word that isn\u2019t accepted', hint: 'Off: keep it so you can fix a letter.' },
        { type: 'switch', key: 'counts', label: 'Word counts by length', hint: 'A hint: how many 4, 5, 6 and 7 letter words there are, and how many you have.' },
        { type: 'switch', key: 'rank', label: 'Show rank and points', hint: 'Hide the progress bar for a calmer game.' },
      ] },
      { title: 'Words found', items: [
        { type: 'seg', key: 'sort', label: 'Order', choices: [['az', 'A–Z'], ['length', 'Longest'], ['found', 'Newest']] },
        { type: 'switch', key: 'bonus', label: 'Show bonus words', hint: 'Rarer words that score no points.' },
      ] },
      { title: 'Look and feel', items: [
        { type: 'switch', key: 'big', label: 'Large letters', hint: 'Bigger wheel tiles and word list.' },
        { type: 'switch', key: 'praise', label: 'Praise messages', hint: 'Nice!, Great! and points after each word.' },
        { type: 'switch', key: 'vibrate', label: 'Vibration', hint: 'A buzz when a word isn\u2019t accepted, where the phone supports it.' },
      ] },
    ],
    onChange: function () { applyOptions(); },
    data: { prefixes: ['letters'] }
  }) : null;
  function applyOptions() {
    document.documentElement.classList.toggle('lt-big', !!prefs.big);
    $('#rank').hidden = !prefs.rank;
    if (w) renderFound();
  }

  var mode = 'daily', today = Letters.dayNumber(new Date());
  // Anonymous win/loss counts for the stats dashboard (no-op when tracking is off).
  // Won = every word found. Lost = answers revealed on an unfinished practice wheel.
  function track(name) { if (window.MiniStats) window.MiniStats.event(name, 'letters/' + mode); }
  var gaveUp = {};
  var w = null, key = '', found = [], typed = [], order = [];

  /* ---------- Loading a wheel ---------- */

  function load(newMode, fresh) {
    mode = newMode;
    today = Letters.dayNumber(new Date());
    if (mode === 'daily') {
      w = Letters.daily(today);
      key = 'd' + today;
    } else {
      if (fresh || prefs.practice == null) {
        // Any wheel except today's, picked at random.
        do { prefs.practice = Math.floor(Math.random() * Letters.WHEELS.length); } while ((prefs.practice % Letters.WHEELS.length) === (today - 1) % Letters.WHEELS.length);
        write(PREFS, prefs);
      }
      w = Letters.wheel(Letters.WHEELS[prefs.practice], prefs.practice + 1);
      key = 'p' + prefs.practice;
    }
    found = (foundAll[key] || []).filter(function (x) { return w.answers.indexOf(x) >= 0 || w.bonus.indexOf(x) >= 0; });
    order = w.outer.slice();
    typed = [];
    document.querySelectorAll('[data-mode]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.mode === mode)); });
    $('#sub').textContent = mode === 'daily' ? 'Daily #' + today + ' · ' + new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'Practice wheel';
    $('#btn-yesterday').hidden = mode !== 'daily' || today < 2;
    $('#btn-reveal').hidden = mode !== 'practice';
    buildWheel(); renderEntry(); renderFound(); renderRank(false);
  }

  /* ---------- Wheel ---------- */

  function buildWheel() {
    var el = $('#wheel');
    el.textContent = '';
    order.forEach(function (ch, k) {
      el.appendChild(tile(ch, 'outer', k));
    });
    el.appendChild(tile(w.hub, 'hub', -1));
  }
  function tile(ch, kind, k) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'tile ' + kind;
    b.textContent = ch.toUpperCase();
    b.dataset.slot = k;
    b.setAttribute('aria-label', ch.toUpperCase() + (kind === 'hub' ? ', middle letter' : ''));
    if (kind === 'outer') b.style.setProperty('--a', (k * 60 - 90) + 'deg');
    b.addEventListener('pointerdown', function (e) { e.preventDefault(); press(+b.dataset.slot); });
    b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(+b.dataset.slot); } });
    return b;
  }
  // Slots: -1 is the middle, 0–5 the outer tiles. A typed letter remembers its slot.
  function press(slot) {
    if (used(slot)) return;
    typed.push({ ch: slot < 0 ? w.hub : order[slot], slot: slot });
    renderEntry();
  }
  function used(slot) { return typed.some(function (t) { return t.slot === slot; }); }
  function typeLetter(ch) {
    // Prefer the middle tile, then the first free outer tile with that letter.
    if (ch === w.hub && !used(-1)) return press(-1);
    for (var k = 0; k < order.length; k++) if (order[k] === ch && !used(k)) return press(k);
    shake('No ' + ch.toUpperCase() + ' left to use');
  }
  function shuffle() {
    var rand = Math.random;
    for (var i = order.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)); var t = order[i]; order[i] = order[j]; order[j] = t; }
    typed = typed.filter(function (t) { return t.slot < 0; });
    var el = $('#wheel');
    el.classList.remove('spin'); void el.offsetWidth; el.classList.add('spin');
    buildWheel(); renderEntry();
  }

  function renderEntry() {
    var el = $('#entry');
    el.innerHTML = typed.map(function (t) { return '<span class="' + (t.slot < 0 ? 'h' : '') + '">' + t.ch.toUpperCase() + '</span>'; }).join('') + '<span class="caret"></span>';
    el.setAttribute('aria-label', typed.length ? 'Your word: ' + typed.map(function (t) { return t.ch; }).join('') : 'Your word: empty');
    document.querySelectorAll('#wheel .tile').forEach(function (b) { b.classList.toggle('used', used(+b.dataset.slot)); });
  }

  /* ---------- Guessing ---------- */

  var MESSAGES = {
    short: 'Too short: 4 letters at least', long: 'Too long', letters: 'Use the letters on the wheel',
    middle: 'Use the middle letter', unknown: 'Not in the word list', found: 'Already found',
  };
  var PRAISE = ['Nice', 'Good', 'Great', 'Lovely', 'Excellent'];

  function enter() {
    if (!typed.length) return;
    var word = typed.map(function (t) { return t.ch; }).join('');
    var res = Letters.check(w, word, found);
    if (!res.ok) {
      shake(MESSAGES[res.code]);
      if (prefs.vibrate && navigator.vibrate) navigator.vibrate(40);
      if (res.code !== 'short' && res.code !== 'found' && prefs.clear) { typed = []; setTimeout(renderEntry, 380); }
      else if (res.code === 'found') { typed = []; setTimeout(renderEntry, 380); }
      return;
    }
    var before = Letters.rank(w, found).index;
    found.push(word);
    foundAll[key] = found.slice();
    write(FOUND, foundAll);
    typed = [];
    renderEntry(); renderFound(word);
    var after = Letters.rank(w, found);
    if (res.code === 'wheel') toast('Full wheel! +' + res.points, 'big');
    else if (res.bonus) toast('Bonus word');
    else if (prefs.praise) toast(PRAISE[Math.min(word.length - 4, PRAISE.length - 1)] + '! +' + res.points);
    renderRank(after.index > before);
    if (after.index > before && after.index === Letters.RANKS.length - 1) track('game_won');
    if (after.index > before) setTimeout(function () { toast(after.index === Letters.RANKS.length - 1 ? 'Top dog! You found every word.' : 'New rank: ' + after.name, 'big'); }, 900);
  }

  function shake(msg) {
    var el = $('#entry');
    el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
    if (msg) toast(msg);
  }

  var toastTimer = 0;
  function toast(text, kind) {
    var box = $('#toast');
    box.innerHTML = '<div class="toast ' + (kind || '') + '">' + text + '</div>';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.textContent = ''; }, kind === 'big' ? 2200 : 1300);
  }

  /* ---------- Found words and rank ---------- */

  function sorted(list) {
    if (prefs.sort === 'found') return list.slice().reverse();
    if (prefs.sort === 'length') return list.slice().sort(function (a, b) { return b.length - a.length || (a < b ? -1 : 1); });
    return list.slice().sort();
  }
  function renderFound(fresh) {
    var main = sorted(found.filter(function (x) { return w.answers.indexOf(x) >= 0; }));
    var bonus = sorted(found.filter(function (x) { return w.bonus.indexOf(x) >= 0; }));
    $('#found-count').textContent = main.length + ' of ' + w.answers.length;
    var counts = $('#counts');
    counts.hidden = !prefs.counts;
    if (prefs.counts) {
      var by = {};
      w.answers.forEach(function (x) { var n = Math.min(x.length, 7); by[n] = by[n] || [0, 0]; by[n][1]++; if (found.indexOf(x) >= 0) by[n][0]++; });
      counts.innerHTML = Object.keys(by).map(function (n) {
        return '<span class="' + (by[n][0] === by[n][1] ? 'done' : '') + '"><b>' + (n === '7' ? '7+' : n) + '</b> ' + by[n][0] + '/' + by[n][1] + '</span>';
      }).join('');
    }
    if (!prefs.bonus) bonus = [];
    $('#words').innerHTML = main.map(function (x) { return li(x, x === fresh); }).join('');
    $('#words-empty').hidden = main.length > 0;
    $('#bonus-wrap').hidden = !bonus.length;
    $('#bonus').innerHTML = bonus.map(function (x) { return li(x, x === fresh); }).join('');
  }
  function li(x, fresh) {
    return '<li class="' + (x.length === 7 ? 'full ' : '') + (fresh ? 'fresh' : '') + '">' + x + '</li>';
  }

  function renderRank(bump) {
    var r = Letters.rank(w, found);
    $('#rank-name').textContent = r.name;
    $('#rank-score').textContent = r.score + ' of ' + r.total + ' points';
    $('#bar').style.width = (r.total ? Math.min(100, 100 * r.score / r.total) : 0) + '%';
    $('#stops').innerHTML = Letters.RANKS.map(function (x, i) {
      return '<span class="stop' + (i <= r.index ? ' on' : '') + '" style="left:' + (x[0] * 100) + '%" title="' + x[1] + '"></span>';
    }).join('');
    $('#rank-next').textContent = r.next ? r.next.need + ' more point' + (r.next.need === 1 ? '' : 's') + ' to ' + r.next.name : 'Every word found. Well done.';
    var el = $('#rank');
    if (bump) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  }

  function showList(title, sub, wheelObj, have) {
    $('#list-title').textContent = title;
    $('#list-sub').textContent = sub;
    $('#list-words').innerHTML = wheelObj.answers.map(function (x) {
      return '<li class="' + (have.indexOf(x) >= 0 ? 'got' : 'miss') + (x.length === 7 ? ' full' : '') + '">' + x + '</li>';
    }).join('');
    $('#dlg-list').showModal();
  }

  /* ---------- Input ---------- */

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    var t = e.target;
    if (t.closest && t.closest('input, textarea, select')) return;
    var k = e.key;
    if (/^[a-zA-Z]$/.test(k)) typeLetter(k.toLowerCase());
    else if (k === 'Enter') { if (t.closest && t.closest('button') && !typed.length) return; enter(); }
    else if (k === 'Backspace') { typed.pop(); renderEntry(); }
    else if (k === ' ' && !(t.closest && t.closest('button'))) shuffle();
    else return;
    e.preventDefault();
  });

  $('#btn-enter').addEventListener('click', enter);
  $('#btn-delete').addEventListener('click', function () { typed.pop(); renderEntry(); });
  $('#btn-shuffle').addEventListener('click', shuffle);
  document.querySelectorAll('[data-mode]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.mode === 'practice' && mode === 'practice') {
        if (found.length && !confirmNew()) return;
        load('practice', true);
      } else load(b.dataset.mode, false);
    });
  });
  // A second tap on Practice gives a new wheel; ask only via a toast hint, no browser dialog.
  var armed = 0;
  function confirmNew() {
    if (Date.now() - armed < 2500) return true;
    armed = Date.now();
    toast('Tap Practice again for a new wheel');
    return false;
  }
  $('#btn-how').addEventListener('click', function () { $('#dlg-how').showModal(); });
  $('#btn-yesterday').addEventListener('click', function () {
    var y = Letters.daily(today - 1);
    var have = foundAll['d' + (today - 1)] || [];
    var got = y.answers.filter(function (x) { return have.indexOf(x) >= 0; }).length;
    showList('Yesterday’s words', 'Middle letter ' + y.hub.toUpperCase() + '. You found ' + got + ' of ' + y.answers.length + '.', y, have);
  });
  $('#btn-reveal').addEventListener('click', function () {
    if (!gaveUp[key] && Letters.rank(w, found).index < Letters.RANKS.length - 1) { gaveUp[key] = 1; track('game_lost'); }
    showList('All words', 'Middle letter ' + w.hub.toUpperCase() + '. You found ' + found.filter(function (x) { return w.answers.indexOf(x) >= 0; }).length + ' of ' + w.answers.length + '.', w, found);
  });

  // A new daily wheel arrives at local midnight, even if the page stays open.
  setInterval(function () {
    if (mode === 'daily' && Letters.dayNumber(new Date()) !== today) { load('daily'); toast("It's a new day. Here's a new wheel.", 'big'); }
  }, 15000);

  // First visit: explain the rules once.
  if (!prefs.seenHelp) { prefs.seenHelp = 1; write(PREFS, prefs); setTimeout(function () { $('#dlg-how').showModal(); }, 300); }

  applyOptions();
  load(location.hash === '#practice' ? 'practice' : 'daily');

  // For tests in the browser console.
  window.__letters = { get wheel() { return w; }, get found() { return found; }, typeWord: function (s) { s.split('').forEach(typeLetter); enter(); } };
})();

