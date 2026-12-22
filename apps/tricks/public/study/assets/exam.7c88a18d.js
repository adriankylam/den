/* Timed exams: a mock exam with a timer, flags, a question map, a pass mark and a score by topic. */
(function () {
  'use strict';
  var Core = window.StudyCore, Store = window.StudyStore, UI = window.StudyUI;
  var $ = UI.$, esc = UI.esc;
  var X = null, tick = 0, opt = { len: 'real', time: 'real' }, filter = 'wrong';

  function panel(which) {
    $('x-setup').hidden = which !== 'setup';
    $('x-play').hidden = which !== 'play';
    $('x-result').hidden = which !== 'result';
  }

  function examDecks() { return Store.all().filter(function (d) { return d.cards.some(Core.isQ) || d.cards.length >= 4; }); }

  // Real exam format, or sensible defaults for a deck without one.
  function format(d) {
    var e = d.exam || {};
    return { count: e.count || Math.min(40, d.cards.length), minutes: e.minutes || 0, pass: e.pass || 70 };
  }

  function plan(d) {
    var f = format(d), n;
    if (opt.len === 'real') n = f.count; else if (opt.len === 'all') n = d.cards.length; else n = +opt.len;
    n = Math.min(n, d.cards.length);
    var pace = f.minutes ? f.minutes / f.count : 1.5;
    var minutes = opt.time === 'off' ? 0 : Math.max(1, Math.ceil(pace * n));
    return { n: n, minutes: minutes, pass: f.pass, real: f };
  }

  // ---------- Setup ----------
  function setup(deckId) {
    stop();
    var decks = examDecks();
    var pick = deckId && Store.deck(deckId) ? deckId : (Store.data.settings.examDeck && Store.deck(Store.data.settings.examDeck) ? Store.data.settings.examDeck : (decks.filter(function (d) { return d.group === 'cert'; })[0] || decks[0] || {}).id);
    $('x-deck').innerHTML = decks.map(function (d) { return '<option value="' + esc(d.id) + '"' + (d.id === pick ? ' selected' : '') + '>' + esc(d.name) + ' (' + d.cards.length + ')</option>'; }).join('');
    $('x-start').disabled = !decks.length;
    renderSetup();
    panel('setup');
  }

  function renderSetup() {
    var d = Store.deck($('x-deck').value);
    document.querySelectorAll('#x-setup [data-x]').forEach(function (g) {
      g.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.val === opt[g.dataset.x])); });
    });
    if (!d) return;
    var p = plan(d), f = p.real;
    $('x-len-hint').textContent = d.exam ? 'The real exam has ' + f.count + ' questions; this bank has ' + d.cards.length + '.' : 'This deck has ' + UI.plural(d.cards.length, 'card') + '.';
    $('x-time-hint').textContent = f.minutes ? 'The real exam allows ' + f.minutes + ' minutes for ' + f.count + ' questions.' : 'About 90 seconds a question.';
    $('x-pass').textContent = p.pass + '%' + (d.exam ? '' : ' (default)');
    $('x-summary').textContent = UI.plural(p.n, 'question') + (p.minutes ? ' in ' + p.minutes + ' min' : ', untimed') + (d.domains && d.domains.some(function (x) { return x.weight; }) ? ', spread by topic weight' : '');
    var hist = (Store.data.exams[d.id] || []).slice(-8).reverse();
    $('x-history').innerHTML = hist.length ? '<h2>Past exams</h2><div class="table-scroll"><table class="data"><thead><tr><th>When</th><th class="num">Score</th><th>Result</th><th class="num">Questions</th><th class="num">Time</th></tr></thead><tbody>' +
      hist.map(function (h) { return '<tr><td>' + new Date(h.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + '</td><td class="num">' + h.pct + '%</td><td><span class="chip ' + (h.pass ? 'ok' : 'bad') + '">' + (h.pass ? 'Pass' : 'Below pass') + '</span></td><td class="num">' + h.n + '</td><td class="num">' + Math.round(h.secs / 60) + ' min</td></tr>'; }).join('') +
      '</tbody></table></div>' : '';
  }

  // ---------- Building ----------
  function item(d, card) {
    if (Core.isQ(card)) return { card: card, options: card.options, answer: card.answer.slice(), picked: [], flag: false };
    var opts = [card.back].concat(Core.distractors(d.cards, card, 'back', 3));
    if (opts.length < 2) return null;
    opts = Core.shuffle(opts);
    var right = opts.indexOf(card.back);
    return { card: card, options: opts, answer: [right], picked: [], flag: false };
  }

  function start() {
    var d = Store.deck($('x-deck').value); if (!d) return;
    Store.data.settings.examDeck = d.id; Store.save();
    var p = plan(d);
    var items = Core.pickExam(d.cards, d.domains, p.n).map(function (c) { return item(d, c); }).filter(Boolean);
    if (!items.length) { UI.toast('This deck needs at least four cards with different answers.'); return; }
    X = { deck: d, items: items, i: 0, pass: p.pass, started: Date.now(), ends: p.minutes ? Date.now() + p.minutes * 60000 : 0, minutes: p.minutes };
    panel('play');
    $('x-confirm').hidden = true;
    buildGrid();
    show();
    clearInterval(tick);
    timer();
    tick = setInterval(timer, 1000);
  }

  function stop() { clearInterval(tick); tick = 0; X = null; }

  function timer() {
    if (!X) return;
    var el = $('x-timer');
    if (!X.ends) { var up = Math.floor((Date.now() - X.started) / 1000); el.textContent = fmt(up); el.className = 'x-timer'; return; }
    var left = Math.max(0, Math.round((X.ends - Date.now()) / 1000));
    el.textContent = fmt(left);
    el.className = 'x-timer' + (left <= 60 ? ' urgent' : left <= 300 ? ' low' : '');
    if (left === 300) UI.toast('Five minutes left.');
    if (left === 0) { UI.toast('Time’s up. Your exam was submitted.'); finish(); }
  }
  function fmt(s) { var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); }

  // ---------- Playing ----------
  function buildGrid() {
    $('x-grid').innerHTML = X.items.map(function (_, i) { return '<button type="button" data-go="' + i + '" aria-label="Question ' + (i + 1) + '">' + (i + 1) + '</button>'; }).join('');
  }

  function paintGrid() {
    var answered = 0;
    $('x-grid').querySelectorAll('button').forEach(function (b, i) {
      var it = X.items[i];
      if (it.picked.length) answered++;
      b.classList.toggle('a', it.picked.length > 0);
      b.classList.toggle('f', it.flag);
      b.classList.toggle('cur', i === X.i);
      if (i === X.i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    $('x-answered').textContent = answered + ' of ' + X.items.length + ' answered';
  }

  function show() {
    var it = X.items[X.i], multi = it.answer.length > 1;
    $('x-num').textContent = 'Question ' + (X.i + 1) + ' of ' + X.items.length;
    $('x-dom').textContent = it.card.domain || '';
    $('x-text').innerHTML = Core.md(it.card.front);
    $('x-choose').hidden = !multi;
    $('x-choose').textContent = 'Choose ' + it.answer.length;
    $('x-flag').setAttribute('aria-pressed', String(it.flag));
    $('x-options').innerHTML = it.options.map(function (o, i) {
      return '<button type="button" class="opt qopt' + (multi ? ' multi' : '') + '" data-x="' + i + '" aria-pressed="' + (it.picked.indexOf(i) >= 0) + '"><kbd>' + Core.LETTERS[i] + '</kbd><span>' + Core.md(o) + '</span></button>';
    }).join('');
    $('x-prev').disabled = X.i === 0;
    $('x-next').textContent = X.i === X.items.length - 1 ? 'Review and submit' : 'Next →';
    $('x-text').closest('.x-card').classList.remove('enter'); void $('x-text').offsetWidth;
    $('x-text').closest('.x-card').classList.add('enter');
    paintGrid();
  }

  function pick(i) {
    var it = X.items[X.i];
    if (i < 0 || i >= it.options.length) return;
    if (it.answer.length > 1) {
      var at = it.picked.indexOf(i);
      if (at >= 0) it.picked.splice(at, 1);
      else { it.picked.push(i); if (it.picked.length > it.answer.length) it.picked.shift(); }
    } else it.picked = it.picked[0] === i ? [] : [i];
    $('x-options').querySelectorAll('.opt').forEach(function (b, j) { b.setAttribute('aria-pressed', String(it.picked.indexOf(j) >= 0)); });
    paintGrid();
  }

  function go(i) { if (!X) return; X.i = Math.max(0, Math.min(X.items.length - 1, i)); show(); window.scrollTo({ top: 0, behavior: 'smooth' }); closeMap(); }
  function next() { if (X.i === X.items.length - 1) confirmSubmit(); else go(X.i + 1); }

  function confirmSubmit() {
    var open = X.items.filter(function (it) { return !it.picked.length; }).length;
    var flagged = X.items.filter(function (it) { return it.flag; }).length;
    $('x-confirm-text').textContent = open || flagged
      ? [open ? UI.plural(open, 'question') + ' unanswered' : '', flagged ? UI.plural(flagged, 'question') + ' flagged' : ''].filter(Boolean).join(' and ') + '. Submit anyway?'
      : 'Every question is answered. Submit your exam?';
    $('x-confirm').hidden = false;
    $('x-confirm-yes').focus();
  }

  function toggleMap() { var m = $('x-map'); m.classList.toggle('open'); $('x-map-toggle').setAttribute('aria-expanded', String(m.classList.contains('open'))); }
  function closeMap() { $('x-map').classList.remove('open'); $('x-map-toggle').setAttribute('aria-expanded', 'false'); }

  // ---------- Results ----------
  function finish() {
    if (!X) return;
    clearInterval(tick);
    var d = X.deck, t = Core.dayOf(), right = 0, byDom = {};
    if (window.MiniStats) window.MiniStats.event('exam_done', d.builtin ? d.id : 'own deck');
    X.items.forEach(function (it) {
      it.ok = Core.sameSet(it.picked, it.answer);
      if (it.ok) right++;
      Store.tally(d.id, it.card, it.ok);
      var k = it.card.domain || 'Other';
      var x = byDom[k] || (byDom[k] = { r: 0, n: 0 }); x.n++; if (it.ok) x.r++;
    });
    var n = X.items.length, pct = Math.round(right / n * 100), pass = pct >= X.pass;
    var secs = Math.round((Date.now() - X.started) / 1000);
    Store.logExam(d.id, { date: Date.now(), pct: pct, pass: pass, n: n, secs: secs });
    Store.day(t).q++;
    Store.addTime(secs * 1000, t);
    Store.save();

    panel('result');
    $('x-confirm').hidden = true;
    $('x-verdict').textContent = pass ? 'Pass' : 'Below the pass mark';
    $('x-verdict').className = 'verdict ' + (pass ? 'ok' : 'bad');
    $('x-pct').textContent = pct + '%';
    var arc = $('x-arc'), len = 2 * Math.PI * 52;
    arc.style.strokeDasharray = len; arc.style.strokeDashoffset = len;
    requestAnimationFrame(function () { requestAnimationFrame(function () { arc.style.strokeDashoffset = len * (1 - pct / 100); }); });
    $('x-ring').className = 'score-ring ' + (pass ? 'hi' : pct >= 50 ? 'mid' : 'lo');
    $('x-text-result').textContent = right + ' of ' + n + ' right on ' + d.name + '. The pass mark is ' + X.pass + '%.';
    var flagged = X.items.filter(function (it) { return it.flag; }).length;
    $('x-tiles').innerHTML = [
      ['Time', fmt(secs) + (X.minutes ? ' of ' + X.minutes + ' min' : '')], ['Per question', Math.round(secs / n) + 's'], ['Unanswered', X.items.filter(function (it) { return !it.picked.length; }).length], ['Flagged', flagged]
    ].map(function (x) { return '<div class="tile"><span>' + x[0] + '</span><b>' + x[1] + '</b></div>'; }).join('');
    var doms = Object.keys(byDom).map(function (k) {
      var w = (d.domains || []).filter(function (x) { return x.name === k; })[0];
      return { name: k, weight: w && w.weight, r: byDom[k].r, n: byDom[k].n, pct: Math.round(byDom[k].r / byDom[k].n * 100), cards: byDom[k].n };
    }).sort(function (a, b) { return a.pct - b.pct; });
    $('x-doms').innerHTML = window.StudyQuiz.domainBars(doms, X.pass);
    $('x-doms').querySelectorAll('[data-w]').forEach(function (i) { i.style.width = i.dataset.w + '%'; });
    $('x-practise').href = '#/quiz/' + d.id;
    filter = right === n ? 'all' : 'wrong';
    review();
    if (pass) UI.confetti(document.querySelector('#x-result .burst'));
    window.scrollTo(0, 0);
    X.done = true;
  }

  function review() {
    document.querySelectorAll('#x-filter button').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.val === filter)); });
    var list = X.items.map(function (it, i) { it.n = i + 1; return it; }).filter(function (it) { return filter === 'all' || (filter === 'flag' ? it.flag : !it.ok); });
    $('x-review').innerHTML = list.length ? list.map(function (it) {
      return '<li class="' + (it.ok ? 'ok' : 'bad') + '"><div class="xr-head"><span class="xr-n">' + it.n + '</span><span class="chip ' + (it.ok ? 'ok' : 'bad') + '">' + (it.ok ? 'Right' : it.picked.length ? 'Wrong' : 'Unanswered') + '</span>' + (it.flag ? '<span class="chip new">Flagged</span>' : '') + (it.card.domain ? '<span class="muted small-note">' + esc(it.card.domain) + '</span>' : '') + '</div>' +
        '<div class="xr-q">' + Core.md(it.card.front) + '</div><ol class="f-opts">' + it.options.map(function (o, j) {
          var right = it.answer.indexOf(j) >= 0, mine = it.picked.indexOf(j) >= 0;
          return '<li class="' + (right ? 'right' : mine ? 'wrong' : 'dim') + '"><b>' + Core.LETTERS[j] + '</b><span>' + Core.md(o) + (mine ? ' <em class="mine">your answer</em>' : '') + '</span></li>';
        }).join('') + '</ol>' + (it.card.explain ? '<div class="explain">' + Core.md(it.card.explain) + '</div>' : '') + '</li>';
    }).join('') : '<li class="empty">' + (filter === 'flag' ? 'You didn’t flag any questions.' : 'Nothing to review: every answer was right.') + '</li>';
  }

  // ---------- Wiring ----------
  function init() {
    $('x-setup').addEventListener('click', function (e) {
      var b = e.target.closest('[data-x] button'); if (!b) return;
      opt[b.closest('[data-x]').dataset.x] = b.dataset.val;
      renderSetup();
    });
    $('x-deck').addEventListener('change', renderSetup);
    $('x-start').addEventListener('click', start);
    $('x-options').addEventListener('click', function (e) { var b = e.target.closest('[data-x]'); if (b) pick(+b.dataset.x); });
    $('x-grid').addEventListener('click', function (e) { var b = e.target.closest('[data-go]'); if (b) go(+b.dataset.go); });
    $('x-prev').addEventListener('click', function () { go(X.i - 1); });
    $('x-next').addEventListener('click', next);
    $('x-flag').addEventListener('click', function () { var it = X.items[X.i]; it.flag = !it.flag; this.setAttribute('aria-pressed', String(it.flag)); paintGrid(); });
    $('x-map-toggle').addEventListener('click', toggleMap);
    $('x-submit').addEventListener('click', confirmSubmit);
    $('x-confirm-yes').addEventListener('click', finish);
    $('x-confirm-no').addEventListener('click', function () { $('x-confirm').hidden = true; });
    $('x-filter').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { filter = b.dataset.val; review(); } });
    $('x-again').addEventListener('click', function () { setup(X && X.deck.id); });
    window.addEventListener('beforeunload', function (e) { if (X && !X.done && !$('x-play').hidden) { e.preventDefault(); e.returnValue = ''; } });
  }

  function onKey(e) {
    if (!$('x-setup').hidden) {
      if (e.key === 'Enter' && !/SELECT|BUTTON|A/.test(document.activeElement.tagName)) { start(); return true; }
      return false;
    }
    if ($('x-play').hidden || !X) return false;
    if (!$('x-confirm').hidden) { if (e.key === 'Escape') { $('x-confirm').hidden = true; return true; } return false; }
    if (/^[1-8]$/.test(e.key)) { pick(+e.key - 1); return true; }
    if (/^[a-eg-h]$/i.test(e.key)) { pick(Core.LETTERS.indexOf(e.key.toUpperCase())); return true; }
    if (e.key === 'f' || e.key === 'F') { $('x-flag').click(); return true; }
    if (e.key === 'ArrowRight' || (e.key === 'Enter' && /BODY|MAIN/.test(document.activeElement.tagName))) { next(); return true; }
    if (e.key === 'ArrowLeft') { if (X.i > 0) go(X.i - 1); return true; }
    return false;
  }

  window.StudyExam = {
    init: init, onKey: onKey,
    show: function (deckId) { if (X && !X.done && !$('x-play').hidden) return; setup(deckId); },
    hide: function () { if (X && !X.done) UI.toast('Exam stopped.'); stop(); },
    busy: function () { return !!X && !X.done; }
  };
})();
