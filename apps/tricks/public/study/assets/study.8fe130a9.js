/* Study home (today's summary and the deck grid) and the flashcard session. */
(function () {
  'use strict';
  var Core = window.StudyCore, Store = window.StudyStore, UI = window.StudyUI;
  var $ = UI.$, esc = UI.esc;

  function today() { return Core.dayOf(); }

  // Card text: escaped, line breaks kept, sized by length.
  function cardHTML(text) { return Core.md(text); }
  function optionsHTML(card, mark) {
    return '<ol class="f-opts">' + card.options.map(function (o, i) {
      var right = card.answer.indexOf(i) >= 0;
      return '<li class="' + (mark ? (right ? 'right' : 'dim') : '') + '"><b>' + Core.LETTERS[i] + '</b><span>' + Core.md(o) + '</span></li>';
    }).join('') + '</ol>' + (card.answer.length > 1 ? '<p class="f-choose">Choose ' + card.answer.length + '</p>' : '');
  }
  function sizeClass(text) { var n = String(text).length; return n > 220 ? 'len-xl' : n > 110 ? 'len-l' : n > 40 ? 'len-m' : ''; }

  // ---------- Home ----------
  function renderHome() {
    var t = today(), decks = Store.all();
    var due = 0, fresh = 0;
    decks.forEach(function (d) { var c = Store.counts(d, t); due += c.due; fresh += c.fresh; });
    var newNow = Math.min(fresh, Store.newLeft(t));
    var queued = Math.min(due, Store.data.settings.maxReviews || 1e9) + newNow;
    var day = Store.peekDay(t);

    $('h-date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    if (queued) {
      $('h-title').textContent = queued === 1 ? '1 card to study' : queued + ' cards to study';
      $('h-lede').textContent = [due ? UI.plural(due, 'review') + ' due' : '', newNow ? UI.plural(newNow, 'new card') : ''].filter(Boolean).join(' and ') + ' across your decks.';
    } else {
      $('h-title').textContent = day.r ? 'All done for today' : 'All caught up';
      $('h-lede').textContent = nextDueText(decks, t) || 'Add a deck to get started.';
    }
    $('h-go').disabled = !queued;
    $('h-go').innerHTML = queued ? 'Study now <kbd>Enter</kbd>' : 'Nothing due';
    $('h-streak-n').textContent = Store.streak(t);
    $('h-streak').classList.toggle('lit', !!day.r || !!day.q);

    var acc = day.r ? Math.round(day.c / day.r * 100) + '%' : '–';
    var mins = Math.round(day.t / 60000);
    $('h-today').innerHTML = [
      ['Reviewed today', day.r], ['Right first time', acc], ['Minutes', day.t ? Math.max(1, mins) : 0], ['New cards left', Store.newLeft(t)]
    ].map(function (x) { return '<div class="pill"><b>' + x[1] + '</b><span>' + x[0] + '</span></div>'; }).join('');

    var mine = decks.filter(function (d) { return d.group !== 'cert'; });
    var certs = decks.filter(function (d) { return d.group === 'cert'; });
    $('h-decks').innerHTML = mine.map(function (d) { return deckCard(d, t); }).join('') +
      '<button type="button" class="deck-card add-card" id="h-new"><span>' + UI.icon('cards') + '</span><b>New deck</b><small>Type cards in, import a file, or have an AI write one</small></button>';
    $('h-cert-wrap').hidden = !certs.length;
    $('h-certs').innerHTML = certs.map(function (d) { return certCard(d, t); }).join('');
    // widths set through the CSSOM so the page needs no inline styles
    document.querySelectorAll('#view-home [data-w]').forEach(function (i) { i.style.width = i.dataset.w + '%'; });
    $('h-new').onclick = function () { location.hash = '#/decks/new'; };
  }

  function deckCard(d, t) {
    var c = Store.counts(d, t), known = c.young + c.mature;
    var pct = c.total ? Math.round(known / c.total * 100) : 0;
    var newShown = Math.min(c.fresh, Store.newLeft(t));
    return '<article class="deck-card c-' + esc(d.color || 'violet') + '" data-deck="' + esc(d.id) + '">' +
      '<div class="dc-top"><span class="dc-icon">' + UI.icon(d.icon) + '</span>' +
      '<span class="dc-chips">' + (c.due ? '<span class="chip due">' + c.due + ' due</span>' : '') + (newShown ? '<span class="chip new">' + newShown + ' new</span>' : '') + (!c.due && !newShown ? '<span class="chip ok">Done</span>' : '') + '</span></div>' +
      '<h3>' + esc(d.name) + '</h3><p>' + UI.plural(d.cards.length, 'card') + (d.builtin ? '' : ' \u00b7 yours') + '</p>' +
      '<div class="dc-bar" title="' + pct + '% learned"><i data-w="' + pct + '"></i></div>' +
      '<div class="dc-actions"><a class="primary small" href="#/study/' + esc(d.id) + '">Study</a><a class="ghost small" href="#/quiz/' + esc(d.id) + '">Quiz</a>' +
      (d.cards.some(Core.isQ) ? '<a class="ghost small" href="#/exam/' + esc(d.id) + '">Exam</a>' : '') + '</div>' +
      '</article>';
  }

  // A certification bank: questions, exam format, readiness by topic area and the last exam.
  function certCard(d, t) {
    var c = Store.counts(d, t), doms = Store.domains(d);
    var tried = doms.filter(function (x) { return x.n; });
    var ready = tried.length ? Math.round(tried.reduce(function (a, x) { return a + x.pct; }, 0) / tried.length) : null;
    var exams = Store.data.exams[d.id] || [], last = exams[exams.length - 1];
    var e = d.exam || {};
    var bars = doms.map(function (x) {
      return '<i class="' + (x.pct === null ? 'none' : x.pct >= (e.pass || 70) ? 'hi' : x.pct >= 50 ? 'mid' : 'lo') + '" title="' + esc(x.name) + ': ' + (x.pct === null ? 'not tried yet' : x.pct + '%') + '"></i>';
    }).join('');
    return '<article class="deck-card cert-card c-' + esc(d.color || 'violet') + '" data-deck="' + esc(d.id) + '">' +
      '<div class="dc-top"><span class="dc-icon">' + UI.icon(d.icon) + '</span>' +
      '<span class="dc-chips">' + (c.due ? '<span class="chip due">' + c.due + ' due</span>' : '') +
      (last ? '<span class="chip ' + (last.pass ? 'ok' : 'new') + '">Last exam ' + last.pct + '%</span>' : '') + '</span></div>' +
      '<h3>' + esc(d.name) + '</h3>' +
      '<p>' + UI.plural(d.cards.length, 'question') + (e.minutes ? ' \u00b7 real exam ' + (e.count ? e.count + ' Q, ' : '') + e.minutes + ' min' : '') + '</p>' +
      '<div class="readiness" title="Score by topic area">' + bars + '</div>' +
      '<p class="ready-text">' + (ready === null ? 'Take a quiz to see your score by topic' : 'Average ' + ready + '% across ' + UI.plural(tried.length, 'topic') + (e.pass ? ', pass mark ' + e.pass + '%' : '')) + '</p>' +
      '<div class="dc-actions"><a class="primary small" href="#/quiz/' + esc(d.id) + '">Practise</a><a class="ghost small" href="#/exam/' + esc(d.id) + '">Exam</a><a class="ghost small" href="#/study/' + esc(d.id) + '">Cards</a></div>' +
      '</article>';
  }

  function nextDueText(decks, t) {
    var next = Infinity, n = 0;
    decks.forEach(function (d) {
      d.cards.forEach(function (c) {
        Store.dirs(c).forEach(function (dir) {
          var s = Store.state(d.id, c.id, dir);
          if (!s || !s.seen || s.due <= t) return;
          if (s.due < next) { next = s.due; n = 1; } else if (s.due === next) n++;
        });
      });
    });
    if (next === Infinity) return '';
    var days = next - t;
    return 'Next up: ' + UI.plural(n, 'card') + ' ' + (days === 1 ? 'tomorrow' : 'in ' + days + ' days') + '.';
  }

  // ---------- Session ----------
  var S = null; // { decks, queue, done, total, flipped, practice, undo: [], right, started, shownAt, newSeen }

  function start(deckId, opts) {
    opts = opts || {};
    var t = today();
    var decks = deckId === 'all' ? Store.all() : [Store.deck(deckId)].filter(Boolean);
    if (!decks.length) { location.hash = '#/'; return; }
    var queue;
    if (opts.practice) queue = Core.shuffle(decks[0].cards.map(function (c) { return { deck: decks[0], card: c, dir: 'f' }; })).slice(0, 50);
    else queue = Store.queue(decks, t, opts.extra || 0);
    S = { id: deckId, decks: decks, queue: queue, done: 0, total: queue.length, flipped: false, practice: !!opts.practice, undo: [], right: 0, reviews: 0, fresh: 0, started: Date.now(), shownAt: 0 };
    $('s-done').hidden = true;
    if (!queue.length) { finish(); return; }
    $('s-stage').hidden = false;
    show();
  }

  function cur() { return S && S.queue[0]; }

  function show() {
    var item = cur();
    if (!item) { finish(); return; }
    var sides = Store.sides(item), d = item.deck;
    var inner = $('flash-inner');
    inner.classList.remove('flipped', 'out-left', 'out-right', 'out-up');
    inner.style.transform = '';
    $('flash').classList.toggle('mono-a', !!d.mono && item.dir === 'f');
    $('flash').classList.toggle('mono-q', !!d.mono && item.dir === 'r');
    $('f-deck').textContent = $('f-deck-b').textContent = d.name;
    $('f-ask').textContent = Store.prompt(d, item.dir);
    var q = Core.isQ(item.card);
    $('flash').classList.toggle('is-q', q);
    if (q) {
      $('f-q').innerHTML = cardHTML(item.card.front) + optionsHTML(item.card, false);
      $('f-q').className = 'f-text f-question';
      $('f-a').innerHTML = optionsHTML(item.card, true);
      $('f-a').className = 'f-text f-question';
      $('f-q-b').innerHTML = cardHTML(item.card.front);
    } else {
      $('f-q').innerHTML = cardHTML(sides.q); $('f-q').className = 'f-text ' + sizeClass(sides.q);
      $('f-a').innerHTML = cardHTML(sides.a); $('f-a').className = 'f-text ' + sizeClass(sides.a);
      $('f-q-b').innerHTML = cardHTML(sides.q);
    }
    $('f-hint').textContent = item.card.hint || '';
    $('f-explain').innerHTML = item.card.explain ? Core.md(item.card.explain) : '';
    $('f-deck').textContent = $('f-deck-b').textContent = d.name + (item.card.domain ? ' \u00b7 ' + item.card.domain : '');
    var s = Store.state(d.id, item.card.id, item.dir);
    var tag = S.practice ? 'Practice' : !s || !s.seen ? 'New' : s.reps === 0 ? 'Relearning' : '';
    $('f-tag').textContent = tag; $('f-tag').hidden = !tag;
    inner.classList.add('enter'); setTimeout(function () { inner.classList.remove('enter'); }, 350);
    S.flipped = false;
    $('grades').classList.remove('show');
    $('reveal-row').hidden = false;
    $('flash').setAttribute('aria-label', 'Question: ' + sides.q + '. Press Space to show the answer.');
    progress();
    S.shownAt = Date.now();
  }

  function progress() {
    var left = S.queue.length;
    $('s-count').textContent = left;
    $('s-count').title = UI.plural(left, 'card') + ' left';
    var p = S.done / Math.max(1, S.done + left);
    $('s-bar').style.width = Math.round(p * 100) + '%';
    $('s-undo').disabled = !S.undo.length;
  }

  function flip() {
    if (!S || S.flipped || !cur()) return;
    S.flipped = true;
    $('flash-inner').classList.add('flipped');
    var item = cur(), s = Store.state(item.deck.id, item.card.id, item.dir) || Core.fresh();
    for (var g = 0; g < 4; g++) $('gi-' + g).textContent = S.practice ? '' : Core.intervalLabel(Core.nextInterval(s, g));
    $('grades').classList.add('show');
    $('reveal-row').hidden = true;
    $('flash').setAttribute('aria-label', 'Answer: ' + Store.sides(item).a + '. Press 1 to 4 to grade.');
  }

  function grade(g) {
    if (!S || !S.flipped) return;
    var item = S.queue.shift(), t = today();
    Store.addTime(Date.now() - S.shownAt, t);
    var rec = S.practice ? { grade: g } : Store.grade(item, g, t);
    rec.item = item; rec.requeued = false;
    if (g === 0) {
      var pos = Math.min(S.queue.length, 3 + Math.floor(Math.random() * 3));
      S.queue.splice(pos, 0, item); rec.requeued = true;
    } else S.done++;
    if (!S.practice && rec.wasNew) S.fresh++;
    S.reviews++; if (g > 0) S.right++;
    S.undo.push(rec);
    UI.tone(g > 0);
    var inner = $('flash-inner');
    inner.classList.add(g === 0 ? 'out-left' : g === 3 ? 'out-up' : 'out-right');
    $('grades').classList.remove('show');
    setTimeout(show, UI.reduced() ? 0 : 220);
  }

  function undo() {
    if (!S || !S.undo.length) return;
    var rec = S.undo.pop();
    if (!S.practice) Store.ungrade(rec, today());
    if (rec.requeued) { var i = S.queue.indexOf(rec.item); if (i >= 0) S.queue.splice(i, 1); }
    else S.done--;
    if (rec.wasNew) S.fresh--;
    S.reviews--; if (rec.grade > 0) S.right--;
    S.queue.unshift(rec.item);
    $('s-done').hidden = true; $('s-stage').hidden = false;
    show();
    UI.toast('Undone');
  }

  function finish() {
    var t = today();
    if (window.MiniStats) {
      var sd = S.id === 'all' ? null : (S.decks || []).filter(function (x) { return x.id === S.id; })[0];
      window.MiniStats.event('study_done', S.id === 'all' ? 'all decks' : sd && sd.builtin ? sd.id : 'own deck');
    }
    $('s-stage').hidden = true;
    $('grades').classList.remove('show');
    $('reveal-row').hidden = true;
    $('s-done').hidden = false;
    $('s-count').textContent = '0'; $('s-bar').style.width = S.total ? '100%' : '0';
    $('s-undo').disabled = !S.undo.length;
    var single = S.id !== 'all' ? S.decks[0] : null;
    var fresh = single ? Store.counts(single, t).fresh : 0;
    $('d-more').hidden = S.practice || !single || !fresh;
    $('d-practice').hidden = S.practice || !single || !single.cards.length;
    $('d-quiz').href = single ? '#/quiz/' + single.id : '#/quiz';
    if (!S.reviews) {
      $('d-title').textContent = 'Nothing due right now';
      $('d-text').textContent = (single ? nextDueText([single], t) : nextDueText(Store.all(), t)) ||
        (Store.newLeft(t) ? 'This deck has no cards yet.' : 'You’ve met today’s new-card limit. Come back tomorrow, learn a few more, or practise without changing the schedule.');
      $('d-tiles').innerHTML = '';
      return;
    }
    var mins = Math.max(1, Math.round((Date.now() - S.started) / 60000));
    $('d-title').textContent = S.practice ? 'Practice done' : ['Session complete', 'Nicely done', 'That’s the lot', 'Brain: watered'][Math.floor(Math.random() * 4)];
    $('d-text').textContent = S.practice ? 'Practice doesn’t change when cards come back.' : (nextDueText(S.decks, t) || 'Everything here is scheduled.');
    $('d-tiles').innerHTML = [
      ['Cards', S.done], ['Right first time', Math.round(S.right / S.reviews * 100) + '%'], ['New learned', S.fresh], ['Minutes', mins]
    ].map(function (x) { return '<div class="tile"><span>' + x[0] + '</span><b>' + x[1] + '</b></div>'; }).join('');
    UI.confetti(document.querySelector('#s-done .burst'));
  }

  // ---------- Swipe on touch screens ----------
  function wireSwipe() {
    var el = $('flash'), inner = $('flash-inner'), x0 = 0, y0 = 0, active = false, moved = false;
    el.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse') return;
      active = true; moved = false; x0 = e.clientX; y0 = e.clientY;
    });
    el.addEventListener('pointermove', function (e) {
      if (!active || !S || !S.flipped) return;
      var dx = e.clientX - x0, dy = e.clientY - y0;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) moved = true;
      inner.style.transition = 'none';
      inner.style.transform = 'translate(' + dx + 'px,' + Math.min(0, dy) + 'px) rotate(' + dx / 18 + 'deg) rotateY(180deg)';
      var h = $('swipe-hint');
      h.className = 'swipe-hint ' + (dy < -70 && Math.abs(dy) > Math.abs(dx) ? 'easy' : dx > 60 ? 'good' : dx < -60 ? 'again' : '');
      h.textContent = h.classList.contains('easy') ? 'Easy' : h.classList.contains('good') ? 'Good' : h.classList.contains('again') ? 'Again' : '';
    });
    function end(e) {
      if (!active) return;
      active = false;
      inner.style.transition = '';
      $('swipe-hint').className = 'swipe-hint';
      if (!S || !S.flipped) return;
      var dx = e.clientX - x0, dy = e.clientY - y0;
      inner.style.transform = '';
      if (dy < -90 && Math.abs(dy) > Math.abs(dx)) grade(3);
      else if (dx > 90) grade(2);
      else if (dx < -90) grade(0);
    }
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('click', function () { if (moved) { moved = false; return; } if (S && !S.flipped) flip(); });
  }

  function init() {
    $('h-go').addEventListener('click', function () { location.hash = '#/study/all'; });
    $('s-flip').addEventListener('click', flip);
    $('grades').addEventListener('click', function (e) { var b = e.target.closest('[data-grade]'); if (b) grade(+b.dataset.grade); });
    $('s-undo').addEventListener('click', undo);
    $('d-more').addEventListener('click', function () { start(S.id, { extra: 10 }); });
    $('d-practice').addEventListener('click', function () { start(S.id, { practice: true }); });
    wireSwipe();
  }

  function onKey(e, view) {
    if (view === 'home') {
      if (e.key === 'Enter' && !$('h-go').disabled && document.activeElement === document.body) { $('h-go').click(); return true; }
      if (e.key === 'n' || e.key === 'N') { location.hash = '#/decks/new'; return true; }
      return false;
    }
    if (view !== 'session' || !S) return false;
    if (!$('s-done').hidden) {
      if (e.key === 'Enter' && document.activeElement.tagName !== 'BUTTON' && document.activeElement.tagName !== 'A') { location.hash = '#/'; return true; }
      if (e.key === 'Escape') { location.hash = '#/'; return true; }
      if ((e.key === 'u' || e.key === 'U') && S.undo.length) { undo(); return true; }
      return false;
    }
    if (e.key === ' ' || e.key === 'Enter') {
      if (!S.flipped) { flip(); return true; }
      if (e.key === ' ' || document.activeElement === document.body || document.activeElement === $('flash')) { grade(2); return true; }
      return false;
    }
    if (/^[1-4]$/.test(e.key) && S.flipped) { grade(+e.key - 1); return true; }
    if (e.key === 'u' || e.key === 'U') { undo(); return true; }
    if (e.key === 'Escape') { location.hash = S.id === 'all' ? '#/' : '#/'; return true; }
    return false;
  }

  window.StudyHome = { init: function () {}, show: renderHome, hide: function () {} };
  window.StudySession = {
    init: init, start: start, onKey: onKey,
    show: function () {}, hide: function () { S = null; },
    busy: function () { return !!S && $('s-done').hidden; }
  };
  window.StudyHomeKeys = onKey;
})();
