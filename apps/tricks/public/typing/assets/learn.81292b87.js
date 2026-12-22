/* Typefall Learn: step-by-step touch-typing lessons with a finger guide. */
(function () {
  'use strict';

  var Store = window.TFStore, W = window.TF_WORDS;
  var $ = function (id) { return document.getElementById(id); };

  // ---------- Lessons ----------
  // keys: the keys this lesson introduces. Each lesson can use every key taught so far.
  var LESSONS = [
    { id: 'fj', title: 'F and J', keys: 'fj', goal: 8, tip: 'Rest your index fingers on F and J. Feel the small bumps: they let you find home without looking.' },
    { id: 'dk', title: 'D and K', keys: 'dk', goal: 8, tip: 'Middle fingers sit on D and K. Keep all four fingers of each hand resting lightly on the home row.' },
    { id: 'sl', title: 'S and L', keys: 'sl', goal: 9, tip: 'Ring fingers on S and L. Press each key with the finger shown, then return to home.' },
    { id: 'a;', title: 'A and ;', keys: 'a;', goal: 9, tip: 'Little fingers on A and ;. Your thumbs rest on the space bar.' },
    { id: 'gh', title: 'G and H', keys: 'gh', goal: 10, tip: 'Reach sideways with your index fingers for G and H, then slide back to F and J.' },
    { id: 'home', title: 'Home row words', keys: '', goal: 12, words: true, tip: 'Real words now. Keep your eyes on the screen, not on your hands.' },
    { id: 'ei', title: 'E and I', keys: 'ei', goal: 12, tip: 'Middle fingers reach up for E and I. Only the finger moves; the hand stays put.' },
    { id: 'ru', title: 'R and U', keys: 'ru', goal: 12, tip: 'Index fingers reach up and slightly left for R and U.' },
    { id: 'ty', title: 'T and Y', keys: 'ty', goal: 13, tip: 'T and Y are the long index-finger reaches. Y belongs to the right hand.' },
    { id: 'wo', title: 'W and O', keys: 'wo', goal: 13, tip: 'Ring fingers reach up for W and O.' },
    { id: 'qp', title: 'Q and P', keys: 'qp', goal: 13, tip: 'Little fingers reach up for Q and P. Keep the other fingers anchored.' },
    { id: 'top', title: 'Top row words', keys: '', goal: 16, words: true, tip: 'Smooth beats fast. An even rhythm builds speed on its own.' },
    { id: 'nm', title: 'N and M', keys: 'nm', goal: 15, tip: 'Index fingers curl down for N and M. Both belong to the right hand.' },
    { id: 'cv', title: 'C and V', keys: 'cv', goal: 15, tip: 'C is the left middle finger, V the left index. Curl down, then back home.' },
    { id: 'b,', title: 'B and comma', keys: 'b,', goal: 15, tip: 'B is a long reach for the left index finger. The comma is the right middle finger.' },
    { id: 'xz', title: 'X, Z and full stop', keys: 'xz.', goal: 15, tip: 'X is the left ring finger, Z the left little finger, and the full stop the right ring finger.' },
    { id: 'all', title: 'Every letter', keys: '', goal: 20, words: true, tip: 'All 26 letters. If you make a mistake, keep your rhythm and just fix the key.' },
    { id: 'caps', title: 'Capitals', keys: '', goal: 18, caps: true, tip: 'Hold Shift with the little finger of the opposite hand: right Shift for left-hand letters, and the other way round.' },
    { id: 'punct', title: 'Punctuation', keys: "?!'\"", goal: 18, sentences: true, tip: '? and ! need Shift too. The apostrophe and quote sit under your right little finger.' },
    { id: 'nums', title: 'Numbers', keys: '1234567890', goal: 16, numbers: true, tip: 'Each number is a reach up from the top-row key below it: 4 is above R, 7 is above U.' },
    { id: 'review', title: 'Review your weak keys', keys: '', goal: 15, review: true, tip: '' }
  ];
  var COURSE = LESSONS.length - 1; // the review lesson sits outside the course

  // QWERTY finger for each key (0-3 left pinky..index, 4-7 right index..pinky, 8 thumbs)
  var FINGERS = ['Left little', 'Left ring', 'Left middle', 'Left index', 'Right index', 'Right middle', 'Right ring', 'Right little', 'Thumb'];
  var ROWS = [
    ['`1234567890-=', [0, 0, 1, 2, 3, 3, 4, 4, 5, 6, 7, 7, 7]],
    ['qwertyuiop[]', [0, 1, 2, 3, 3, 4, 4, 5, 6, 7, 7, 7]],
    ["asdfghjkl;'", [0, 1, 2, 3, 3, 4, 4, 5, 6, 7, 7]],
    ['zxcvbnm,./', [0, 1, 2, 3, 3, 4, 4, 5, 6, 7]]
  ];
  var SHIFTED = { '~': '`', '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0', '_': '-', '+': '=', '{': '[', '}': ']', ':': ';', '"': "'", '<': ',', '>': '.', '?': '/' };
  var FINGER_OF = { ' ': 8 };
  ROWS.forEach(function (r) { r[0].split('').forEach(function (k, i) { FINGER_OF[k] = r[1][i]; }); });

  function baseKey(ch) {
    if (SHIFTED[ch]) return SHIFTED[ch];
    return ch.toLowerCase();
  }
  function needsShift(ch) { return !!SHIFTED[ch] || (ch !== ch.toLowerCase()); }

  function learnedUpTo(i) {
    var s = '';
    for (var j = 0; j <= i; j++) s += LESSONS[j].keys;
    return s;
  }

  // ---------- Text generation ----------
  function pick(a) { return a[(Math.random() * a.length) | 0]; }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = (Math.random() * (i + 1)) | 0; var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  function wordsFrom(letters) {
    var ok = {}; letters.split('').forEach(function (c) { ok[c] = 1; });
    return W.COMMON.concat(W.LONG).filter(function (w) {
      for (var i = 0; i < w.length; i++) if (!ok[w[i]]) return false;
      return w.length > 1;
    });
  }

  function drill(newKeys, known) {
    // letter groups that stress the new keys, mixed with keys already learned
    var out = [], nk = newKeys.replace(/[^a-z;,.]/g, '').split(''), kn = known.split('');
    for (var i = 0; i < 4; i++) out.push(nk.map(function (k) { return k + k + k; }).join(' '));
    for (var g = 0; g < 10; g++) {
      var len = 2 + ((Math.random() * 3) | 0), grp = '';
      for (var c = 0; c < len; c++) grp += Math.random() < 0.6 ? pick(nk) : pick(kn);
      out.push(grp);
    }
    var real = wordsFrom(known).filter(function (w) { return nk.some(function (k) { return w.indexOf(k) >= 0; }); });
    shuffle(real).slice(0, 6).forEach(function (w) { out.splice(4 + ((Math.random() * (out.length - 4)) | 0), 0, w); });
    return out.join(' ');
  }

  function wordLine(letters, n) {
    var pool = wordsFrom(letters);
    var out = [], prev = '';
    while (out.length < n) { var w = pick(pool); if (w !== prev) out.push(w); prev = w; }
    return out.join(' ');
  }

  function weakKeys() {
    var chars = Store.data.chars;
    return 'abcdefghijklmnopqrstuvwxyz'.split('').map(function (c) {
      var s = chars[c] || { h: 0, m: 0 }, n = s.h + s.m;
      return { c: c, n: n, rate: n >= 5 ? (s.m + 0.5) / (n + 4) : 0 };
    }).filter(function (o) { return o.n >= 5 && o.rate > 0.04; }).sort(function (a, b) { return b.rate - a.rate; }).slice(0, 5).map(function (o) { return o.c; });
  }

  function reviewText(weak) {
    if (!weak.length) return wordLine('abcdefghijklmnopqrstuvwxyz', 16);
    var pool = W.COMMON.filter(function (w) { return weak.some(function (k) { return w.indexOf(k) >= 0; }); });
    var out = [];
    for (var j = 0; j < 16; j++) out.push(pick(pool));
    weak.forEach(function (k, n) { out.splice(n * 4, 0, k + k + k); });
    return out.join(' ');
  }

  function makeText(i) {
    var L = LESSONS[i], known = learnedUpTo(i).replace(/[^a-z;,.]/g, '');
    if (L.review) return reviewText(S_weak = weakKeys());
    if (L.numbers) {
      var parts = [];
      for (var k = 0; k < 14; k++) parts.push(Math.random() < 0.5 ? String((Math.random() * 1000) | 0) : pick(W.COMMON.slice(0, 200)));
      return parts.join(' ');
    }
    if (L.sentences) {
      var q = shuffle(W.QUOTES.slice()).slice(0, 1)[0];
      var extra = ['Is it ready?', 'Yes, it\'s done!', 'She said "hello" twice.', 'Don\'t stop now!', 'What time is it?'];
      return (q + ' ' + pick(extra)).replace(/\s+/g, ' ');
    }
    if (L.caps) {
      return wordLine('abcdefghijklmnopqrstuvwxyz', 14).split(' ').map(function (w, j) {
        return j % 2 === 0 ? w[0].toUpperCase() + w.slice(1) : w;
      }).join(' ');
    }
    if (L.words) return wordLine(known.replace(/[;,.]/g, ''), L.id === 'home' ? 14 : 16);
    return drill(L.keys, known);
  }

  // ---------- State ----------
  function data() {
    var d = Store.data;
    d.learn = d.learn || { passed: {}, unlockAll: false };
    return d.learn;
  }
  function passAcc() { return Store.data.settings.passAcc || 95; }
  function goalOf(L) { var g = Store.data.settings.speedGoal; return g === 'off' ? 0 : g === 'relaxed' ? Math.ceil(L.goal / 2) : L.goal; }
  function unlocked(i) { var d = data(); return d.unlockAll || i === 0 || LESSONS[i].review || !!d.passed[LESSONS[i - 1].id]; }

  var active = false, input, cur = -1, S = null, S_weak = [];

  // ---------- Rendering ----------
  function renderList() {
    var d = data();
    var done = LESSONS.filter(function (l) { return !l.review && d.passed[l.id]; }).length;
    $('l-progress').textContent = done + ' of ' + COURSE + ' lessons passed';
    $('l-bar').style.width = (done / COURSE * 100) + '%';
    $('l-list').innerHTML = LESSONS.map(function (l, i) {
      var p = d.passed[l.id], open = unlocked(i);
      return '<li><button type="button" data-lesson="' + i + '"' + (open ? '' : ' disabled') + (i === cur ? ' aria-current="true"' : '') + '>' +
        '<span class="l-num">' + (l.review ? '↻' : p ? '✓' : open ? i + 1 : '🔒') + '</span>' +
        '<span class="l-name">' + l.title + (p ? '<small>' + Math.round(p.wpm) + ' wpm · ' + Math.round(p.acc) + '%</small>' : '') + '</span></button></li>';
    }).join('');
    $('l-unlock').hidden = d.unlockAll;
  }

  function renderKeyboard() {
    var html = '';
    ROWS.forEach(function (r, ri) {
      html += '<div class="lk-row lk-r' + ri + '">';
      if (ri === 3) html += '<span class="lk lk-wide f0" data-k="shiftL">Shift</span>';
      r[0].split('').forEach(function (k, i) {
        html += '<span class="lk f' + r[1][i] + '" data-k="' + (k === '"' ? '&quot;' : k) + '">' + (k === '`' ? '`' : k.toUpperCase()) + '</span>';
      });
      if (ri === 3) html += '<span class="lk lk-wide f7" data-k="shiftR">Shift</span>';
      html += '</div>';
    });
    html += '<div class="lk-row"><span class="lk lk-space f8" data-k=" ">space</span></div>';
    $('l-kb').innerHTML = html;
  }

  function highlight() {
    var kb = $('l-kb');
    kb.querySelectorAll('.lk.next').forEach(function (e) { e.classList.remove('next'); });
    if (!S || S.done) { $('l-finger').textContent = ''; return; }
    var ch = S.text[S.pos], bk = baseKey(ch);
    var el = kb.querySelector('[data-k="' + (bk === '"' ? '\\"' : bk === '\\' ? '\\\\' : bk) + '"]');
    if (el) el.classList.add('next');
    var f = FINGER_OF[bk];
    var label = FINGERS[f == null ? 8 : f] + (f === 8 ? '' : ' finger');
    if (needsShift(ch)) {
      var shiftSide = f != null && f <= 3 ? 'shiftR' : 'shiftL';
      kb.querySelector('[data-k="' + shiftSide + '"]').classList.add('next');
      label += ' + ' + (shiftSide === 'shiftR' ? 'right' : 'left') + ' Shift';
    }
    $('l-finger').textContent = (ch === ' ' ? 'Space' : ch.toUpperCase()) + ': ' + label;
  }

  function renderText() {
    var html = '';
    for (var i = 0; i < S.text.length; i++) {
      var c = S.text[i], cls = i < S.pos ? (S.errAt[i] ? 'fixed' : 'ok') : i === S.pos ? 'cur' + (S.wrong ? ' wrong' : '') : '';
      var shown = c === ' ' ? (i === S.pos ? '␣' : ' ') : c === '<' ? '&lt;' : c === '&' ? '&amp;' : c;
      html += '<span' + (cls ? ' class="' + cls + '"' : '') + '>' + shown + '</span>';
    }
    $('l-text').innerHTML = html;
    var curEl = $('l-text').querySelector('.cur');
    if (curEl) {
      var box = $('l-text-box');
      var top = curEl.offsetTop - box.clientHeight / 2 + curEl.offsetHeight / 2;
      $('l-text').style.transform = 'translateY(' + (-Math.max(0, top)) + 'px)';
    }
  }

  function renderStats() {
    var t = S.t0 ? (performance.now() - S.t0) / 60000 : 0;
    $('l-wpm').textContent = t > 0.005 ? Math.round(S.pos / 5 / t) : 0;
    $('l-acc').textContent = S.keys ? Math.round(S.good / S.keys * 100) : 100;
    $('l-left').textContent = Math.round(S.pos / S.text.length * 100) + '%';
  }

  // ---------- Lesson flow ----------
  function open(i) {
    if (!unlocked(i)) return;
    cur = i;
    var L = LESSONS[i];
    S = { text: makeText(i), pos: 0, keys: 0, good: 0, errAt: {}, t0: 0, done: false, wrong: false };
    $('l-title').textContent = L.review ? L.title : 'Lesson ' + (i + 1) + ': ' + L.title;
    $('l-tip').textContent = L.review ? (S_weak.length ? 'Built from the keys you miss most in tests, lessons and survival. A new set each time.' : 'Not enough typing data yet, so this is a mix of every letter. Take a few tests or lessons and it will target your weak keys.') : L.tip;
    $('l-goal').textContent = 'Pass: ' + passAcc() + '% accuracy' + (goalOf(L) ? ' and ' + goalOf(L) + ' wpm' : '');
    var nk = L.review ? S_weak.join('') : L.keys.replace(/[^\S]/g, '');
    $('l-new').innerHTML = nk ? (L.review ? 'Your weak keys: ' : 'New keys: ') + nk.split('').map(function (k) { return '<kbd>' + (k === '"' ? '&quot;' : k.toUpperCase()) + '</kbd>'; }).join(' ') : '';
    $('l-result').hidden = true;
    $('l-player').hidden = false;
    $('l-player').classList.remove('running');
    renderList();
    renderText();
    renderStats();
    highlight();
    focus();
  }

  function finish() {
    S.done = true;
    var mins = (performance.now() - S.t0) / 60000;
    var wpm = S.text.length / 5 / Math.max(mins, 0.01);
    var acc = S.keys ? S.good / S.keys * 100 : 0;
    var L = LESSONS[cur], d = data();
    var pass = acc >= passAcc() && wpm >= goalOf(L);
    if (window.MiniStats) window.MiniStats.event(pass ? 'lesson_passed' : 'lesson_tried', L.review ? 'review' : String(cur + 1));
    if (pass) {
      var prev = d.passed[L.id];
      if (!prev || wpm > prev.wpm) d.passed[L.id] = { wpm: wpm, acc: acc, date: Date.now() };
    }
    // feed the key accuracy map and weak-keys mode
    var chars = Store.data.chars;
    Object.keys(S.log).forEach(function (c) { var s = chars[c] || (chars[c] = { h: 0, m: 0 }); s.h += S.log[c].h; s.m += S.log[c].m; });
    Store.save();
    highlight();
    $('l-player').hidden = true;
    var r = $('l-result');
    r.hidden = false;
    var last = cur === COURSE - 1, review = !!L.review;
    $('l-r-title').textContent = pass ? (review ? 'Nice work' : last ? 'Course complete!' : 'Lesson passed') : 'Almost there';
    $('l-r-wpm').textContent = Math.round(wpm);
    $('l-r-acc').textContent = Math.round(acc) + '%';
    var msgs = [];
    if (acc < passAcc()) msgs.push('Aim for ' + passAcc() + '% accuracy: slow down a little and let your fingers find the keys.');
    if (wpm < goalOf(L)) msgs.push('Aim for ' + goalOf(L) + ' wpm. It comes with repetition, so try it again.');
    $('l-r-text').textContent = pass ? (review ? 'Run it again for a fresh set of words from your weak keys.' : !last ? 'Next up: ' + LESSONS[cur + 1].title + '.' : 'You have learned the whole keyboard. Take a speed test to see how far you have come.') : msgs.join(' ');
    r.classList.toggle('pass', pass);
    $('l-next').hidden = !pass || last || review;
    $('l-totest').hidden = !(pass && last);
    renderList();
    (!$('l-next').hidden ? $('l-next') : $('l-retry')).focus({ preventScroll: true });
  }

  function onInput() {
    if (!active || !S || S.done) return;
    var v = input.value;
    input.value = '';
    for (var i = 0; i < v.length && !S.done; i++) press(v[i]);
  }

  function press(ch) {
    if (!S.t0) { S.t0 = performance.now(); $('l-player').classList.add('running'); }
    S.log = S.log || {};
    var want = S.text[S.pos];
    S.keys++;
    var lc = want.toLowerCase();
    var l = /[a-z]/.test(lc) ? (S.log[lc] || (S.log[lc] = { h: 0, m: 0 })) : null;
    if (ch === want) {
      S.good++; S.pos++; S.wrong = false;
      if (l) l.h++;
      if (S.pos >= S.text.length) { renderText(); finish(); return; }
    } else {
      S.errAt[S.pos] = true; S.wrong = true;
      if (l) l.m++;
      var box = $('l-text-box');
      box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake');
    }
    renderText(); renderStats(); highlight();
  }

  function onKeyDown(e) {
    if (!active) return;
    if (e.key === 'Tab') { e.preventDefault(); if (cur >= 0) open(cur); return; }
    if (e.key === 'Enter' && S && S.done) { e.preventDefault(); if (!$('l-next').hidden) open(cur + 1); else open(cur); }
  }

  function focus() {
    if (!active) return;
    input.focus({ preventScroll: true });
    $('l-player').classList.remove('blurred');
  }

  function init() {
    input = $('tf-input');
    renderKeyboard();
    input.addEventListener('input', onInput);
    input.addEventListener('keydown', onKeyDown);
    input.addEventListener('blur', function () { if (active) $('l-player').classList.add('blurred'); });
    $('l-list').addEventListener('click', function (e) { var b = e.target.closest('[data-lesson]'); if (b) open(+b.dataset.lesson); });
    $('l-text-box').addEventListener('click', focus);
    $('l-restart').addEventListener('click', function () { open(cur); });
    $('l-retry').addEventListener('click', function () { open(cur); });
    $('l-next').addEventListener('click', function () { open(cur + 1); });
    $('l-unlock').addEventListener('click', function () { data().unlockAll = true; Store.save(); renderList(); });
  }

  function firstOpen() {
    var d = data();
    for (var i = 0; i < COURSE; i++) if (!d.passed[LESSONS[i].id]) return unlocked(i) ? i : 0;
    return COURSE;
  }

  window.TFLearn = {
    init: init,
    show: function () {
      active = true;
      Store.load();
      if (cur < 0 || (S && S.done && $('l-result').hidden)) open(firstOpen());
      else { renderList(); if (!S.done) focus(); }
    },
    hide: function () { active = false; },
    busy: function () { return active && S && S.t0 && !S.done; },
    focus: focus,
    _lessons: LESSONS,
    _state: function () { return S; }
  };
})();
