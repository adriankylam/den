/* Typefall speed test, plus the local store shared by every view. */
(function () {
  'use strict';

  // ---------- Store (localStorage only) ----------
  var KEY = 'typefall:v1';
  var Store = {
    data: null,
    load: function () {
      try { this.data = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { this.data = null; }
      var d = this.data || {};
      d.results = d.results || [];
      d.pbs = d.pbs || {};
      d.chars = d.chars || {};
      d.survival = d.survival || { best: {}, games: 0 };
      d.settings = Object.assign({ mode: 'time', time: 30, words: 25, punct: false, nums: false, gmode: 'words', textSize: 'm', caret: 'line', smoothCaret: true, liveStats: true, difficulty: 'normal', motion: 'system', passAcc: 95, speedGoal: 'normal' }, d.settings || {});
      this.data = d;
      return d;
    },
    save: function () { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (e) {} },
    clear: function () { localStorage.removeItem(KEY); this.load(); }
  };
  Store.load();
  window.TFStore = Store;

  var W = window.TF_WORDS;
  var $ = function (id) { return document.getElementById(id); };
  var AMOUNTS = { time: [15, 30, 60, 120], words: [10, 25, 50, 100], weak: [15, 30, 60, 120], quote: [] };

  var view, typing, wordsEl, caret, box, input, liveProg, liveWpm, liveAcc;
  var S = null;           // current test state
  var lastText = null;    // for "repeat this text"
  var active = false;     // test view is showing

  function settings() { return Store.data.settings; }
  function isTimed() { return settings().mode === 'time' || settings().mode === 'weak'; }

  // ---------- Word generation ----------
  var BASE = W.COMMON.slice(0, 450);
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }

  function weakWeights() {
    var chars = Store.data.chars, w = {}, any = false;
    'abcdefghijklmnopqrstuvwxyz'.split('').forEach(function (c) {
      var s = chars[c] || { h: 0, m: 0 };
      if (s.h + s.m >= 8) any = true;
      w[c] = (s.m + 0.5) / (s.h + s.m + 8);
    });
    return any ? w : null;
  }

  function weakPicker() {
    var w = weakWeights();
    if (!w) return null;
    var scored = W.COMMON.map(function (word) {
      var s = 0; for (var i = 0; i < word.length; i++) s += (w[word[i]] || 0);
      return { word: word, s: s / Math.sqrt(word.length) };
    }).sort(function (a, b) { return b.s - a.s; }).slice(0, 140);
    var worst = Object.keys(w).sort(function (a, b) { return w[b] - w[a]; }).slice(0, 5);
    return { words: scored.map(function (o) { return o.word; }), worst: worst };
  }

  function decorate(list) {
    var st = settings();
    var cap = true;
    return list.map(function (word, i) {
      if (st.nums && Math.random() < 0.1) word = String(Math.random() < 0.5 ? (Math.random() * 100) | 0 : (Math.random() * 10000) | 0);
      if (st.punct) {
        if (cap) word = word[0].toUpperCase() + word.slice(1);
        cap = false;
        var r = Math.random();
        if (i === list.length - 1 || r < 0.09) { word += '.'; cap = true; }
        else if (r < 0.16) word += ',';
        else if (r < 0.18) { word += '?'; cap = true; }
        else if (r < 0.2) { word += '!'; cap = true; }
        else if (r < 0.22) word = '"' + word + '"';
        else if (r < 0.235) word += ';';
        else if (r < 0.25) word = '(' + word + ')';
      }
      return word;
    });
  }

  var weakInfo = null;
  function generate(count) {
    var st = settings(), src = BASE, out = [], prev = '';
    if (st.mode === 'weak') { weakInfo = weakInfo || weakPicker(); if (weakInfo) src = weakInfo.words; }
    while (out.length < count) {
      var w = pick(src);
      if (w === prev) continue;
      out.push(w); prev = w;
    }
    return decorate(out);
  }

  function makeText() {
    var st = settings();
    if (st.mode === 'quote') return pick(W.QUOTES).split(' ');
    if (st.mode === 'words') return generate(st.words);
    return generate(80);
  }

  // ---------- Rendering ----------
  function renderWord(i) {
    var el = wordsEl.children[i]; if (!el) return;
    var target = S.words[i], typed = S.typed[i] || '', html = '';
    for (var j = 0; j < target.length; j++) {
      var cls = j < typed.length ? (typed[j] === target[j] ? 'c' : 'x') : '';
      html += '<span' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(target[j]) + '</span>';
    }
    for (var k = target.length; k < typed.length; k++) html += '<span class="e">' + esc(typed[k]) + '</span>';
    el.innerHTML = html;
    el.classList.toggle('bad', i < S.cur && typed !== target);
  }
  function esc(c) { return c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c === '"' ? '&quot;' : c; }

  function renderAll() {
    var frag = document.createDocumentFragment();
    S.words.forEach(function () { var d = document.createElement('div'); d.className = 'word'; frag.appendChild(d); });
    wordsEl.textContent = '';
    wordsEl.appendChild(frag);
    for (var i = 0; i < S.words.length; i++) renderWord(i);
    wordsEl.style.transform = 'translateY(0)';
    S.offset = 0;
    placeCaret();
  }

  function appendWords(list) {
    list.forEach(function (w) {
      S.words.push(w);
      var d = document.createElement('div'); d.className = 'word'; wordsEl.appendChild(d);
      renderWord(S.words.length - 1);
    });
  }

  function placeCaret() {
    var wEl = wordsEl.children[S.cur]; if (!wEl) return;
    var typed = S.typed[S.cur] || '';
    var spans = wEl.children, x, y = wEl.offsetTop;
    if (typed.length === 0) x = wEl.offsetLeft;
    else if (spans[typed.length - 1]) { var sp = spans[typed.length - 1]; x = wEl.offsetLeft + sp.offsetLeft + sp.offsetWidth; }
    else x = wEl.offsetLeft + wEl.offsetWidth;
    // keep the current line as the second visible line
    var lh = wEl.offsetHeight || 40;
    var want = Math.max(0, y - lh);
    if (Math.abs(want - S.offset) > 2) { S.offset = want; wordsEl.style.transform = 'translateY(' + (-want) + 'px)'; }
    caret.style.transform = 'translate(' + x + 'px,' + (y - S.offset) + 'px)';
  }

  // ---------- Test lifecycle ----------
  function newTest(text) {
    clearInterval(S && S.timer);
    weakInfo = null;
    var words = text ? text.slice() : makeText();
    lastText = words.slice();
    S = {
      words: words, typed: [''], cur: 0, started: false, done: false, offset: 0,
      t0: 0, keys: 0, good: 0, bad: 0, secRaw: [], secErr: [], secWpm: [], timer: 0,
      lastKeysAtSec: 0, errsThisSec: 0, charLog: {}
    };
    input.value = '';
    typing.classList.remove('running');
    $('results').hidden = true;
    typing.hidden = false;
    renderAll();
    updateLive();
    var note = $('weak-note');
    if (settings().mode === 'weak') {
      if (weakInfo) { note.textContent = 'Built from the keys you miss most: ' + weakInfo.worst.join(' ').toUpperCase() + '.'; }
      else note.textContent = 'Not enough typing data yet, so these are ordinary words. Take a few tests and this mode will target your weak keys.';
      note.hidden = false;
    } else note.hidden = true;
    focus();
  }

  function start() {
    S.started = true;
    S.t0 = performance.now();
    typing.classList.add('running');
    S.timer = setInterval(tick, 100);
  }

  function elapsed() { return S.started ? (performance.now() - S.t0) / 1000 : 0; }

  function correctChars(includePartial) {
    var c = 0;
    for (var i = 0; i < S.cur; i++) if (S.typed[i] === S.words[i]) c += S.words[i].length + 1;
    if (includePartial) {
      var t = S.typed[S.cur] || '', w = S.words[S.cur] || '';
      for (var j = 0; j < t.length && j < w.length; j++) if (t[j] === w[j]) c++; else break;
    }
    return c;
  }

  function tick() {
    if (!S.started || S.done) return;
    var t = elapsed();
    var sec = Math.floor(t);
    while (S.secRaw.length < sec) {
      var k = S.keys - S.lastKeysAtSec;
      S.lastKeysAtSec = S.keys;
      S.secRaw.push(k * 12);
      S.secErr.push(S.errsThisSec); S.errsThisSec = 0;
      S.secWpm.push(correctChars(true) / 5 / ((S.secRaw.length) / 60));
    }
    updateLive();
    if (isTimed() && t >= settings().time) finish();
  }

  function updateLive() {
    var t = elapsed();
    var st = settings();
    if (isTimed()) $('live-progress').textContent = Math.max(0, Math.ceil(st.time - t));
    else $('live-progress').textContent = S.cur + '/' + S.words.length;
    liveWpm.textContent = t > 0.5 ? Math.round(correctChars(true) / 5 / (t / 60)) : 0;
    liveAcc.textContent = S.keys ? Math.round(S.good / S.keys * 100) : 100;
  }

  function logChar(expected, ok) {
    if (!expected) return;
    var c = expected.toLowerCase();
    if (!/[a-z]/.test(c)) return;
    var l = S.charLog[c] || (S.charLog[c] = { h: 0, m: 0 });
    if (ok) l.h++; else l.m++;
  }

  function onInput() {
    if (!active || S.done) return;
    var v = input.value;
    var prev = S.typed[S.cur] || '';
    var sp = v.indexOf(' ');
    var word = sp >= 0 ? v.slice(0, sp) : v;
    if (word.length > S.words[S.cur].length + 20) word = word.slice(0, S.words[S.cur].length + 20);
    if (!S.started && (word.length || sp >= 0)) { if (!word.length && !prev.length) { input.value = ''; return; } start(); }

    // count new keystrokes typed at the end of the word
    if (word.length > prev.length && word.indexOf(prev) === 0) {
      for (var i = prev.length; i < word.length; i++) {
        var exp = S.words[S.cur][i];
        var ok = word[i] === exp;
        S.keys++; if (ok) S.good++; else { S.bad++; S.errsThisSec++; }
        logChar(exp, ok);
      }
    }
    S.typed[S.cur] = word;
    renderWord(S.cur);

    if (sp >= 0) {
      if (word.length === 0) { input.value = v.slice(sp + 1); }
      else {
        var right = word === S.words[S.cur];
        S.keys++; if (right) S.good++; else { S.bad++; S.errsThisSec++; }
        if (word.length < S.words[S.cur].length) logChar(S.words[S.cur][word.length], false);
        commit();
        input.value = '';
        return;
      }
    }
    if (!isTimed() && S.cur === S.words.length - 1 && word === S.words[S.cur]) { S.cur++; finish(); return; }
    placeCaret();
    updateLive();
  }

  function commit() {
    S.cur++;
    renderWord(S.cur - 1);
    if (S.cur >= S.words.length) {
      if (isTimed()) appendWords(generate(40));
      else { finish(); return; }
    }
    S.typed[S.cur] = S.typed[S.cur] || '';
    if (isTimed() && S.words.length - S.cur < 30) appendWords(generate(40));
    placeCaret();
    updateLive();
  }

  function onKeyDown(e) {
    if (!active) return;
    if (e.key === 'Tab') { e.preventDefault(); newTest(); return; }
    if (S.done) { if (e.key === 'Enter') { e.preventDefault(); newTest(); } return; }
    if (e.key === 'Backspace' && input.value === '' && S.cur > 0 && S.typed[S.cur - 1] !== S.words[S.cur - 1]) {
      e.preventDefault();
      S.typed[S.cur] = ''; renderWord(S.cur);
      S.cur--;
      var back = S.typed[S.cur];
      if (e.ctrlKey || e.altKey || e.metaKey) back = '';
      S.typed[S.cur] = back; input.value = back;
      renderWord(S.cur); placeCaret();
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') e.preventDefault();
  }

  // ---------- Results ----------
  function finish() {
    if (S.done || S.finishing) return;
    S.finishing = true;
    tick();
    S.done = true;
    clearInterval(S.timer);
    // Analytics: the test settings only, never the text typed.
    if (window.MiniStats) { var ms = settings(); window.MiniStats.event('test_done', ms.mode + (ms.mode === 'words' ? '/' + ms.words : isTimed() ? '/' + ms.time + 's' : '')); }
    var t = isTimed() ? Math.min(elapsed(), settings().time) : elapsed();
    if (t < 1) t = Math.max(t, 0.5);
    // a final partial second
    var restKeys = S.keys - S.lastKeysAtSec;
    var frac = t - S.secRaw.length;
    if (frac > 0.2 && (restKeys || S.errsThisSec)) {
      S.secRaw.push(restKeys * 60 / 5 / frac);
      S.secErr.push(S.errsThisSec);
      S.secWpm.push(correctChars(!isTimed() ? false : true) / 5 / (t / 60));
    }
    var cc = correctChars(isTimed());
    if (!isTimed()) cc -= 1; // no space after the last word
    var wpm = Math.max(0, cc / 5 / (t / 60));
    var raw = S.keys / 5 / (t / 60);
    var acc = S.keys ? S.good / S.keys * 100 : 0;
    var mean = S.secRaw.reduce(function (a, b) { return a + b; }, 0) / (S.secRaw.length || 1);
    var sd = Math.sqrt(S.secRaw.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / (S.secRaw.length || 1));
    var cons = mean ? Math.max(0, 100 * (1 - sd / mean)) : 0;

    // character breakdown
    var c = 0, x = 0, ex = 0, miss = 0, lastIdx = Math.min(S.cur, S.words.length - 1);
    for (var i = 0; i <= lastIdx; i++) {
      var w = S.words[i], ty = S.typed[i] || '';
      if (i === S.cur && isTimed()) { for (var j = 0; j < ty.length; j++) { if (j >= w.length) ex++; else if (ty[j] === w[j]) c++; else x++; } continue; }
      for (var k = 0; k < Math.max(w.length, ty.length); k++) {
        if (k >= w.length) ex++; else if (k >= ty.length) miss++; else if (ty[k] === w[k]) c++; else x++;
      }
    }

    // save key stats
    var chars = Store.data.chars;
    Object.keys(S.charLog).forEach(function (ch) {
      var s = chars[ch] || (chars[ch] = { h: 0, m: 0 });
      s.h += S.charLog[ch].h; s.m += S.charLog[ch].m;
    });

    var st = settings();
    var type = st.mode === 'quote' ? 'quote' : st.mode + ' ' + (isTimed() ? st.time : st.words);
    var key = st.mode + ':' + (st.mode === 'quote' ? '' : isTimed() ? st.time : st.words) + (st.punct ? ':p' : '') + (st.nums ? ':n' : '');
    var label = type + (st.punct ? ' · punctuation' : '') + (st.nums ? ' · numbers' : '');
    var res = { wpm: round1(wpm), raw: round1(raw), acc: round1(acc), cons: Math.round(cons), t: round1(t), key: key, label: label, date: Date.now() };
    var valid = S.keys >= 5 && acc >= 50;
    var isPb = false;
    if (valid) {
      Store.data.results.push(res);
      if (Store.data.results.length > 200) Store.data.results.shift();
      var pb = Store.data.pbs[key];
      if (!pb || res.wpm > pb.wpm) { isPb = !!pb || Store.data.results.length > 1; Store.data.pbs[key] = { wpm: res.wpm, acc: res.acc, date: res.date, label: label }; }
    }
    Store.save();

    $('r-wpm').textContent = Math.round(wpm);
    $('r-acc').textContent = Math.round(acc) + '%';
    $('r-raw').textContent = Math.round(raw);
    $('r-cons').textContent = Math.round(cons) + '%';
    $('r-chars').textContent = c + '/' + x + '/' + ex + '/' + miss;
    $('r-time').textContent = round1(t) + 's';
    $('r-type').textContent = valid ? label : label + ' (not saved)';
    $('r-pb').hidden = !isPb;

    var smoothRaw = S.secRaw.map(function (v, i, a) { var p = a[i - 1] == null ? v : a[i - 1]; return (p + v) / 2; });
    typing.hidden = true;
    $('results').hidden = false;
    window.TFChart.line($('r-chart'), $('r-tip'), {
      label: 'Words per minute for each second of the test',
      series: [
        { key: 'wpm', cls: 'l-wpm', label: 'wpm', values: S.secWpm.map(round1) },
        { key: 'raw', cls: 'l-raw', label: 'raw', values: smoothRaw.map(round1) }
      ],
      marks: S.secErr,
      endLabels: true,
      xLabel: function (i) { return (i + 1) + 's'; },
      tip: function (i) {
        return '<b>' + (i + 1) + 's</b> · ' + Math.round(S.secWpm[i]) + ' wpm · ' + Math.round(smoothRaw[i]) + ' raw' + (S.secErr[i] ? ' · ' + S.secErr[i] + ' error' + (S.secErr[i] > 1 ? 's' : '') : '');
      }
    });
    var rows = S.secWpm.map(function (v, i) { return '<tr><td>' + (i + 1) + 's</td><td class="num">' + Math.round(v) + '</td><td class="num">' + Math.round(S.secRaw[i]) + '</td><td class="num">' + S.secErr[i] + '</td></tr>'; }).join('');
    $('r-table').innerHTML = '<div class="table-scroll"><table class="data"><thead><tr><th>second</th><th class="num">wpm</th><th class="num">raw</th><th class="num">errors</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    $('next').focus({ preventScroll: true });
  }
  function round1(v) { return Math.round(v * 10) / 10; }

  // ---------- Config bar ----------
  function renderConfig() {
    var st = settings();
    document.querySelectorAll('[data-mode]').forEach(function (b) { if (b.closest('.config')) b.setAttribute('aria-pressed', String(b.dataset.mode === st.mode)); });
    document.querySelectorAll('[data-toggle]').forEach(function (b) { b.setAttribute('aria-pressed', String(!!st[b.dataset.toggle])); });
    var amt = $('amount');
    var list = AMOUNTS[st.mode];
    amt.hidden = !list.length;
    var field = isTimed() ? 'time' : 'words';
    amt.innerHTML = list.map(function (n) { return '<button type="button" data-amount="' + n + '" aria-pressed="' + (st[field] === n) + '">' + n + '</button>'; }).join('');
    var extras = document.querySelector('[data-group="extras"]');
    extras.style.opacity = st.mode === 'quote' ? .4 : 1;
    extras.querySelectorAll('button').forEach(function (b) { b.disabled = st.mode === 'quote'; });
  }

  function onConfigClick(e) {
    var b = e.target.closest('button'); if (!b) return;
    var st = settings();
    if (b.dataset.mode) st.mode = b.dataset.mode;
    else if (b.dataset.toggle) st[b.dataset.toggle] = !st[b.dataset.toggle];
    else if (b.dataset.amount) st[isTimed() ? 'time' : 'words'] = +b.dataset.amount;
    else return;
    Store.save();
    renderConfig();
    newTest();
  }

  // ---------- Focus ----------
  function focus() {
    if (!active) return;
    input.focus({ preventScroll: true });
    typing.classList.remove('blurred');
  }

  function init() {
    view = $('view-test'); typing = $('typing'); wordsEl = $('words'); caret = $('caret'); box = $('words-box');
    input = $('tf-input'); liveProg = $('live-progress'); liveWpm = $('live-wpm'); liveAcc = $('live-acc');
    document.querySelector('.config').addEventListener('click', onConfigClick);
    box.addEventListener('click', focus);
    input.addEventListener('input', onInput);
    input.addEventListener('keydown', onKeyDown);
    input.addEventListener('blur', function () { if (active) typing.classList.add('blurred'); });
    input.addEventListener('focus', function () { typing.classList.remove('blurred'); });
    $('restart').addEventListener('click', function () { newTest(); });
    $('next').addEventListener('click', function () { newTest(); });
    $('repeat').addEventListener('click', function () { newTest(lastText); });
    window.addEventListener('resize', function () { if (S && !S.done) placeCaret(); });
    renderConfig();
  }

  window.TFTest = {
    init: init,
    show: function () {
      active = true;
      input.setAttribute('enterkeyhint', 'next');
      if (!S || S.done && $('results').hidden) newTest();
      else if (!S.done) { renderConfig(); focus(); requestAnimationFrame(placeCaret); }
    },
    hide: function () { active = false; },
    // used by app.js: typing has begun, so "?" is a real character
    busy: function () { return active && S && S.started && !S.done; },
    focus: focus
  };
})();
