/* Quizzes: multiple choice, typed answers and true or false, on any deck. */
(function () {
  'use strict';
  var Core = window.StudyCore, Store = window.StudyStore, UI = window.StudyUI;
  var $ = UI.$, esc = UI.esc;
  var Q = null, timer = 0;

  var MODE_HINT = {
    mc: 'Pick the right answer from four.',
    type: 'Type the answer. Small typos are fine unless you turn that off in Options.',
    tf: 'Decide whether the pairing is right.',
    mix: 'A mix of all three.'
  };

  function setPanel(which) {
    $('q-setup').hidden = which !== 'setup';
    $('q-play').hidden = which !== 'play';
    $('q-result').hidden = which !== 'result';
  }

  // ---------- Setup ----------
  function renderSetup(deckId) {
    clearTimeout(timer);
    Q = null;
    var s = Store.data.settings, decks = Store.all();
    var pick = deckId && Store.deck(deckId) ? deckId : (s.quizDeck && Store.deck(s.quizDeck) ? s.quizDeck : decks[0] && decks[0].id);
    $('q-deck').innerHTML = decks.map(function (d) { return '<option value="' + esc(d.id) + '"' + (d.id === pick ? ' selected' : '') + '>' + esc(d.name) + ' (' + d.cards.length + ')</option>'; }).join('');
    document.querySelectorAll('#q-setup [data-q]').forEach(function (g) {
      var v = String(s[g.dataset.q]);
      g.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.val === v)); });
    });
    $('q-mode-hint').textContent = MODE_HINT[s.quizMode] || '';
    $('q-start').disabled = !decks.length;
    deckChanged();
    setPanel('setup');
  }

  function best() {
    var r = Store.data.quiz[$('q-deck').value];
    $('q-best').textContent = r ? 'Best ' + r.best + '% · last ' + r.last + '% · ' + UI.plural(r.n, 'quiz', 'quizzes') : '';
  }

  // Topic areas: a focus picker and a score bar for each.
  function deckChanged() {
    best();
    var d = Store.deck($('q-deck').value);
    var doms = d ? Store.domains(d) : [];
    var hasQ = d && d.cards.some(Core.isQ);
    $('q-exam-link').hidden = !hasQ;
    if (d) $('q-exam-link').href = '#/exam/' + d.id;
    $('q-mode-note').hidden = !hasQ;
    $('q-focus-row').hidden = doms.length < 2;
    var keep = $('q-focus').value;
    $('q-focus').innerHTML = '<option value="">All topics</option><option value="*weak">Weakest topics</option>' +
      doms.map(function (x) { return '<option value="' + esc(x.name) + '">' + esc(x.name) + (x.pct === null ? '' : ' (' + x.pct + '%)') + '</option>'; }).join('');
    if ([].some.call($('q-focus').options, function (o) { return o.value === keep; })) $('q-focus').value = keep;
    $('q-domains').innerHTML = doms.length >= 2 ? '<h2>Score by topic</h2>' + domainBars(doms, d.exam && d.exam.pass) : '';
    $('q-domains').querySelectorAll('[data-w]').forEach(function (i) { i.style.width = i.dataset.w + '%'; });
  }

  function domainBars(doms, pass) {
    pass = pass || 70;
    return '<div class="dom-list">' + doms.map(function (x) {
      var cls = x.pct === null ? 'none' : x.pct >= pass ? 'hi' : x.pct >= 50 ? 'mid' : 'lo';
      return '<div class="dom-row"><span class="dom-name">' + esc(x.name) + (x.weight ? ' <small>' + x.weight + '% of exam</small>' : '') + '</span>' +
        '<span class="dom-bar ' + cls + '"><i data-w="' + (x.pct || 0) + '"></i></span>' +
        '<span class="dom-pct">' + (x.pct === null ? '–' : x.pct + '%') + '</span>' +
        '<span class="dom-n muted">' + (x.n ? x.r + '/' + x.n : UI.plural(x.cards, 'card')) + '</span></div>';
    }).join('') + '</div>';
  }

  function focusCards(d, focus) {
    if (!focus) return d.cards;
    if (focus === '*weak') {
      var doms = Store.domains(d).filter(function (x) { return x.cards; });
      doms.sort(function (a, b) { return (a.pct === null ? -1 : a.pct) - (b.pct === null ? -1 : b.pct); });
      var names = doms.slice(0, Math.max(1, Math.ceil(doms.length / 3))).map(function (x) { return x.name; });
      return d.cards.filter(function (c) { return names.indexOf(c.domain) >= 0; });
    }
    return d.cards.filter(function (c) { return c.domain === focus; });
  }

  // ---------- Building a quiz ----------
  function build(deck, cards) {
    var s = Store.data.settings;
    var list = Core.shuffle(cards.slice());
    if (s.quizLen) list = list.slice(0, s.quizLen);
    var distinct = function (field) { var seen = {}; deck.cards.forEach(function (c) { seen[Core.normalize(c[field])] = 1; }); return Object.keys(seen).length; };
    var canMC = { f: distinct('back') >= 4, r: distinct('front') >= 4 };
    var canTF = { f: distinct('back') >= 2, r: distinct('front') >= 2 };
    return list.map(function (card) {
      if (Core.isQ(card)) return { card: card, dir: 'f', mode: 'q' };
      var dir = s.quizDir === 'b' ? (Math.random() < 0.5 ? 'f' : 'r') : s.quizDir;
      var mode = s.quizMode === 'mix' ? ['mc', 'type', 'tf'][Math.floor(Math.random() * 3)] : s.quizMode;
      if (mode === 'mc' && !canMC[dir]) mode = canTF[dir] ? 'tf' : 'type';
      if (mode === 'tf' && !canTF[dir]) mode = 'type';
      return { card: card, dir: dir, mode: mode };
    });
  }

  function begin(deck, cards) {
    if (!deck || !cards.length) { UI.toast('This deck has no cards yet.'); return; }
    Store.data.settings.quizDeck = deck.id; Store.save();
    Q = { deck: deck, items: build(deck, cards), i: -1, right: 0, streak: 0, bestStreak: 0, missed: [], started: Date.now(), answered: false };
    setPanel('play');
    next();
  }

  function field(dir) { return dir === 'f' ? 'back' : 'front'; }

  function next() {
    clearTimeout(timer);
    Q.i++;
    if (Q.i >= Q.items.length) { finish(); return; }
    var it = Q.items[Q.i], d = Q.deck;
    var sides = Store.sides({ card: it.card, dir: it.dir });
    Q.answered = false;
    it.answer = sides.a;
    $('q-count').textContent = (Q.i + 1) + '/' + Q.items.length;
    $('q-bar').style.width = Math.round(Q.i / Q.items.length * 100) + '%';
    $('q-deckname').textContent = d.name;
    $('q-ask').textContent = Store.prompt(d, it.dir);
    $('q-text').innerHTML = Core.md(sides.q);
    $('q-text').classList.toggle('long', it.mode === 'q' || String(sides.q).length > 120);
    $('q-deckname').textContent = d.name + (it.card.domain ? ' \u00b7 ' + it.card.domain : '');
    $('q-text').classList.toggle('mono', !!d.mono && it.dir === 'r');
    $('q-card').className = 'q-card enter';
    $('q-feedback').innerHTML = ''; $('q-feedback').className = 'q-feedback';
    $('q-next').hidden = true; $('q-check').hidden = true; $('q-skip').hidden = it.mode === 'tf';
    it.picked = [];
    $('q-claim').hidden = true; $('q-type').hidden = true; $('q-options').innerHTML = ''; $('q-options').classList.remove('stack');
    var mono = d.mono && it.dir === 'f' ? ' mono' : '';

    if (it.mode === 'q') {
      var multi = it.card.answer.length > 1;
      $('q-ask').textContent = multi ? 'Choose ' + it.card.answer.length : '';
      $('q-options').innerHTML = it.card.options.map(function (o, i) {
        return '<button type="button" class="opt qopt' + (multi ? ' multi' : '') + '" data-q="' + i + '"' + (multi ? ' aria-pressed="false"' : '') + '><kbd>' + Core.LETTERS[i] + '</kbd><span>' + Core.md(o) + '</span></button>';
      }).join('');
      $('q-options').classList.add('stack');
      if (multi) { $('q-check').hidden = false; $('q-check').disabled = true; }
    } else if (it.mode === 'mc') {
      var opts = Core.shuffle([sides.a].concat(Core.distractors(d.cards, it.card, field(it.dir), 3)));
      it.options = opts;
      $('q-options').innerHTML = opts.map(function (o, i) {
        return '<button type="button" class="opt' + mono + '" data-i="' + i + '"><kbd>' + (i + 1) + '</kbd><span>' + esc(o) + '</span></button>';
      }).join('');
    } else if (it.mode === 'tf') {
      it.truth = Math.random() < 0.5;
      it.claim = it.truth ? sides.a : Core.distractors(d.cards, it.card, field(it.dir), 1)[0];
      $('q-claim').hidden = false;
      $('q-claim').innerHTML = '<span class="arrow" aria-hidden="true">→</span><span class="' + mono + '">' + esc(it.claim) + '</span>';
      $('q-options').innerHTML = '<button type="button" class="opt tf" data-tf="1"><kbd>T</kbd><span>True</span></button><button type="button" class="opt tf" data-tf="0"><kbd>F</kbd><span>False</span></button>';
    } else {
      $('q-type').hidden = false;
      $('q-input').value = '';
      $('q-input').disabled = false;
      $('q-input').classList.toggle('mono', !!mono);
      setTimeout(function () { $('q-input').focus(); }, 30);
    }
  }

  function answer(ok, given, note) {
    if (Q.answered) return;
    Q.answered = true;
    var it = Q.items[Q.i];
    it.given = given; it.ok = ok;
    Store.tally(Q.deck.id, it.card, ok);
    Store.save();
    if (ok) { Q.right++; Q.streak++; Q.bestStreak = Math.max(Q.bestStreak, Q.streak); }
    else { Q.streak = 0; Q.missed.push(it); }
    UI.tone(ok);
    var combo = $('q-combo');
    combo.hidden = Q.streak < 3;
    if (Q.streak >= 3) { combo.textContent = Q.streak + ' in a row'; combo.classList.remove('bump'); void combo.offsetWidth; combo.classList.add('bump'); }
    var fb = $('q-feedback');
    fb.className = 'q-feedback ' + (ok ? 'ok' : 'bad');
    fb.innerHTML = ok ? '<b>' + (note || ['Correct', 'Right', 'Yes', 'Nice'][Math.floor(Math.random() * 4)]) + '</b>' :
      '<b>Not quite.</b> ' + (it.mode === 'tf' ? 'It’s ' + (it.truth ? 'true' : 'false') + ': the answer is ' : 'The answer is ') + '<span class="ans">' + esc(it.answer) + '</span>';
    if (it.mode === 'q' && !ok) fb.innerHTML = '<b>Not quite.</b> The answer is <span class="ans">' + esc(Core.letters(it.card)) + '</span>.';
    if (it.card.hint && !ok) fb.innerHTML += '<small>' + esc(it.card.hint) + '</small>';
    if (it.card.explain) fb.innerHTML += '<div class="explain">' + Core.md(it.card.explain) + '</div>';
    $('q-check').hidden = true;
    $('q-card').classList.add(ok ? 'right' : 'wrong');
    $('q-skip').hidden = true;
    $('q-input').disabled = true;
    $('q-next').hidden = false;
    $('q-next').focus({ preventScroll: true });
    $('q-bar').style.width = Math.round((Q.i + 1) / Q.items.length * 100) + '%';
    if (ok && Store.data.settings.autoAdvance && !it.card.explain) timer = setTimeout(next, note ? 1500 : 750);
  }

  function pickOption(i) {
    var it = Q.items[Q.i];
    if (Q.answered || it.mode !== 'mc' || !it.options[i]) return;
    var ok = Core.normalize(it.options[i]) === Core.normalize(it.answer);
    var btns = $('q-options').querySelectorAll('.opt');
    btns.forEach(function (b, j) {
      b.disabled = true;
      if (Core.normalize(it.options[j]) === Core.normalize(it.answer)) b.classList.add('right');
      else if (j === i) b.classList.add('wrong');
    });
    answer(ok, it.options[i]);
  }

  // Exam-style questions: one click answers; with several right answers, toggle then Check.
  function pickQ(i) {
    var it = Q.items[Q.i];
    if (Q.answered || it.mode !== 'q' || i >= it.card.options.length) return;
    if (it.card.answer.length > 1) {
      var at = it.picked.indexOf(i);
      if (at >= 0) it.picked.splice(at, 1); else it.picked.push(i);
      $('q-options').querySelectorAll('.opt').forEach(function (b, j) { b.setAttribute('aria-pressed', String(it.picked.indexOf(j) >= 0)); });
      $('q-check').disabled = it.picked.length !== it.card.answer.length;
      return;
    }
    it.picked = [i];
    checkQ();
  }
  function checkQ() {
    var it = Q.items[Q.i];
    if (Q.answered || it.mode !== 'q' || !it.picked.length) return;
    $('q-options').querySelectorAll('.opt').forEach(function (b, j) {
      b.disabled = true;
      if (it.card.answer.indexOf(j) >= 0) b.classList.add('right');
      else if (it.picked.indexOf(j) >= 0) b.classList.add('wrong');
    });
    answer(Core.sameSet(it.picked, it.card.answer), it.picked.map(function (j) { return Core.LETTERS[j]; }).join(', '));
  }

  function pickTF(v) {
    var it = Q.items[Q.i];
    if (Q.answered || it.mode !== 'tf') return;
    var ok = v === it.truth;
    $('q-options').querySelectorAll('.opt').forEach(function (b) {
      b.disabled = true;
      var bv = b.dataset.tf === '1';
      if (bv === it.truth) b.classList.add('right'); else if (bv === v) b.classList.add('wrong');
    });
    answer(ok, v ? 'True' : 'False');
  }

  function submitTyped() {
    var it = Q.items[Q.i];
    if (Q.answered || it.mode !== 'type') return;
    var given = $('q-input').value;
    if (!given.trim()) { $('q-input').focus(); return; }
    var r = Core.check(given, it.answer, Store.data.settings.strict);
    answer(r !== 'wrong', given, r === 'close' ? 'Close enough: it’s spelt “' + it.answer + '”' : '');
  }

  function skip() { if (Q && !Q.answered) answer(false, ''); }

  // ---------- Results ----------
  function finish() {
    clearTimeout(timer);
    var n = Q.items.length, pct = Math.round(Q.right / n * 100), t = Core.dayOf();
    // Analytics: built-in decks by id, people's own decks only as "own deck".
    if (window.MiniStats) window.MiniStats.event('quiz_done', Q.deck.builtin ? Q.deck.id : 'own deck');
    var rec = Store.data.quiz[Q.deck.id] || { best: 0, last: 0, n: 0 };
    var isBest = pct > rec.best && rec.n > 0;
    rec.best = Math.max(rec.best, pct); rec.last = pct; rec.n++;
    Store.data.quiz[Q.deck.id] = rec;
    var day = Store.day(t); day.q++;
    var secs = Math.round((Date.now() - Q.started) / 1000);
    Store.addTime(secs * 1000, t);
    Store.save();

    setPanel('result');
    $('q-combo').hidden = true;
    $('r-pct').textContent = pct + '%';
    var arc = $('r-arc'), len = 2 * Math.PI * 52;
    arc.style.strokeDasharray = len;
    arc.style.strokeDashoffset = len;
    requestAnimationFrame(function () { requestAnimationFrame(function () { arc.style.strokeDashoffset = len * (1 - pct / 100); }); });
    $('r-ring').className = 'score-ring ' + (pct >= 80 ? 'hi' : pct >= 50 ? 'mid' : 'lo');
    $('r-title').textContent = pct === 100 ? 'Flawless' : pct >= 80 ? 'Great work' : pct >= 50 ? 'Getting there' : 'Keep at it';
    $('r-text').textContent = Q.right + ' of ' + n + ' right on ' + Q.deck.name + '.' + (isBest ? ' A new best!' : '');
    $('r-tiles').innerHTML = [
      ['Time', secs >= 60 ? Math.floor(secs / 60) + 'm ' + (secs % 60) + 's' : secs + 's'], ['Per question', (secs / n).toFixed(1) + 's'], ['Best streak', Q.bestStreak], ['Best on this deck', rec.best + '%']
    ].map(function (x) { return '<div class="tile"><span>' + x[0] + '</span><b>' + x[1] + '</b></div>'; }).join('');
    $('r-missed').innerHTML = Q.missed.length ? '<h2>To go over</h2><div class="table-scroll"><table class="data"><thead><tr><th>Question</th><th>Answer</th><th>You said</th></tr></thead><tbody>' +
      Q.missed.map(function (it) {
        var s = Store.sides(it);
        var right = it.mode === 'q' ? Core.letters(it.card) + ': ' + it.card.back : it.answer;
        return '<tr><td>' + Core.md(s.q) + '</td><td><b>' + esc(right) + '</b>' + (it.card.explain ? '<div class="muted small-note">' + Core.md(it.card.explain) + '</div>' : '') + '</td><td class="muted">' + (esc(it.given) || '–') + '</td></tr>';
      }).join('') +
      '</tbody></table></div>' : '';
    $('r-retry').hidden = !Q.missed.length;
    if (pct >= 80) UI.confetti(document.querySelector('#view-quiz .burst') || mkBurst());
    $('r-again').focus({ preventScroll: true });
  }
  function mkBurst() { var b = document.createElement('div'); b.className = 'burst'; $('q-result').prepend(b); return b; }

  // ---------- Wiring ----------
  function init() {
    $('q-setup').addEventListener('click', function (e) {
      var b = e.target.closest('[data-q] button'); if (!b) return;
      var key = b.closest('[data-q]').dataset.q, v = b.dataset.val;
      Store.data.settings[key] = key === 'quizLen' ? +v : v;
      Store.save();
      renderSetup($('q-deck').value);
    });
    $('q-deck').addEventListener('change', function () { $('q-focus').value = ''; deckChanged(); });
    $('q-check').addEventListener('click', checkQ);
    $('q-start').addEventListener('click', function () {
      var d = Store.deck($('q-deck').value);
      var cards = d ? focusCards(d, $('q-focus').value) : [];
      begin(d, cards);
    });
    $('q-options').addEventListener('click', function (e) {
      var b = e.target.closest('.opt'); if (!b) return;
      if (b.dataset.q) pickQ(+b.dataset.q);
      else if (b.dataset.tf) pickTF(b.dataset.tf === '1'); else pickOption(+b.dataset.i);
    });
    $('q-type').addEventListener('submit', function (e) { e.preventDefault(); if (Q && Q.answered) next(); else submitTyped(); });
    $('q-next').addEventListener('click', next);
    $('q-skip').addEventListener('click', skip);
    $('q-quit').addEventListener('click', function () { if (Q && Q.i > 0) finishEarly(); else renderSetup(Q && Q.deck.id); });
    $('r-again').addEventListener('click', function () { var d = Q.deck; begin(d, d.cards); });
    $('r-retry').addEventListener('click', function () {
      var d = Q.deck, cards = Q.missed.map(function (it) { return it.card; });
      var len = Store.data.settings.quizLen; Store.data.settings.quizLen = 0;
      begin(d, cards);
      Store.data.settings.quizLen = len; Store.save();
    });
    $('r-setup').addEventListener('click', function () { renderSetup(Q && Q.deck.id); });
  }

  // Stopping part-way scores the questions answered so far.
  function finishEarly() {
    var done = Q.answered ? Q.i + 1 : Q.i;
    if (!done) { renderSetup(Q.deck.id); return; }
    Q.items = Q.items.slice(0, done);
    finish();
  }

  function onKey(e) {
    var typing = document.activeElement === $('q-input');
    if (!$('q-setup').hidden) {
      if (e.key === 'Enter' && !/SELECT|BUTTON|A/.test(document.activeElement.tagName)) { $('q-start').click(); return true; }
      return false;
    }
    if (!$('q-result').hidden) {
      if (e.key === 'Enter' && (document.activeElement === document.body || document.activeElement === $('r-again'))) { e.preventDefault(); $('r-again').click(); return true; }
      if (e.key === 'Escape') { renderSetup(Q.deck.id); return true; }
      return false;
    }
    if (!Q) return false;
    var it = Q.items[Q.i];
    if (e.key === 'Escape') { $('q-quit').click(); return true; }
    if (Q.answered) {
      if (e.key === 'Enter' || (e.key === ' ' && !typing)) { e.preventDefault(); next(); return true; }
      return false;
    }
    if (typing) return false;
    if (it.mode === 'mc' && /^[1-4]$/.test(e.key)) { pickOption(+e.key - 1); return true; }
    if (it.mode === 'q') {
      if (/^[1-8]$/.test(e.key)) { pickQ(+e.key - 1); return true; }
      if (/^[a-h]$/i.test(e.key)) { pickQ(Core.LETTERS.indexOf(e.key.toUpperCase())); return true; }
      if (e.key === 'Enter' && !$('q-check').hidden && !$('q-check').disabled) { checkQ(); return true; }
    }
    if (it.mode === 'tf' && /^[tf1-2]$/i.test(e.key)) { pickTF(/^[t1]$/i.test(e.key)); return true; }
    return false;
  }

  window.StudyQuiz = {
    domainBars: domainBars,
    init: init, onKey: onKey,
    show: function (deckId) { renderSetup(deckId); },
    hide: function () { clearTimeout(timer); Q = null; },
    busy: function () { return !!Q && !$('q-play').hidden; }
  };
})();
