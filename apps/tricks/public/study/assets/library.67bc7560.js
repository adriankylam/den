/* Decks: the list, importing, and the deck editor. */
(function () {
  'use strict';
  var Core = window.StudyCore, Store = window.StudyStore, UI = window.StudyUI;
  var $ = UI.$, esc = UI.esc;
  var editing = null, saveTimer = 0;

  // ---------- List ----------
  function renderList() {
    var t = Core.dayOf();
    var decks = Store.all();
    $('k-list').innerHTML = decks.length ? decks.map(function (d) {
      var c = Store.counts(d, t), pct = c.total ? Math.round((c.young + c.mature) / c.total * 100) : 0;
      return '<div class="deck-row c-' + esc(d.color || 'violet') + '" data-deck="' + esc(d.id) + '">' +
        '<span class="dc-icon">' + UI.icon(d.icon) + '</span>' +
        '<div class="dr-main"><a class="dr-name" href="#/' + (d.builtin ? 'study/' : 'edit/') + esc(d.id) + '">' + esc(d.name) + '</a>' +
        '<p>' + UI.plural(d.cards.length, d.cards.some(Core.isQ) ? 'question' : 'card') + ' · ' + pct + '% learned' + (d.builtin ? ' · built in' : '') + (d.desc ? ' · ' + esc(d.desc) : '') + '</p></div>' +
        '<div class="dr-actions">' +
        (d.builtin ? '<button type="button" class="ghost small" data-act="copy" title="Make your own editable copy">Copy to edit</button>'
          : '<a class="ghost small" href="#/edit/' + esc(d.id) + '">Edit</a>') +
        '<button type="button" class="ghost small" data-act="export" title="Download as JSON">Export</button>' +
        '<button type="button" class="ghost small danger" data-act="remove">' + (d.builtin ? 'Hide' : 'Delete') + '</button>' +
        '</div></div>';
    }).join('') : '<p class="empty">No decks yet. Make one or import a file.</p>';

    var hidden = window.StudyDecks.filter(function (d) { return Store.data.hidden[d.id]; });
    $('k-hidden').innerHTML = hidden.length ? '<p class="muted small-note">Hidden: ' + hidden.map(function (d) {
      return '<button type="button" class="linkish" data-unhide="' + esc(d.id) + '">' + esc(d.name) + '</button>';
    }).join(', ') + '</p>' : '';
  }

  function onListClick(e) {
    var un = e.target.closest('[data-unhide]');
    if (un) { delete Store.data.hidden[un.dataset.unhide]; Store.save(); renderList(); return; }
    var b = e.target.closest('[data-act]'); if (!b) return;
    var id = b.closest('[data-deck]').dataset.deck, d = Store.deck(id);
    if (b.dataset.act === 'copy') { var copy = Store.copyDeck(id); UI.toast('Made an editable copy of ' + d.name + '.'); location.hash = '#/edit/' + copy.id; }
    if (b.dataset.act === 'export') UI.download(UI.slug(d.name) + '.json', Core.toJSON([d]));
    if (b.dataset.act === 'remove') remove(id);
  }

  function remove(id) {
    var d = Store.deck(id);
    if (d.builtin) {
      Store.removeDeck(id); renderList();
      UI.toast('Hid ' + d.name + '. Your progress is kept.', { label: 'Undo', run: function () { delete Store.data.hidden[id]; Store.save(); renderList(); } });
      return;
    }
    var idx = Store.data.decks.indexOf(d), progress = {};
    Object.keys(Store.data.cards).forEach(function (k) { if (k.indexOf(id + '|') === 0) progress[k] = Store.data.cards[k]; });
    var quiz = Store.data.quiz[id];
    Store.removeDeck(id);
    if (location.hash !== '#/decks') location.hash = '#/decks'; else renderList();
    UI.toast('Deleted ' + d.name + '.', { label: 'Undo', run: function () {
      Store.data.decks.splice(idx, 0, d);
      Object.assign(Store.data.cards, progress);
      if (quiz) Store.data.quiz[id] = quiz;
      Store.save();
      if (location.hash === '#/decks') renderList();
    } });
  }

  // ---------- Import ----------
  function note(text, bad) { var n = $('k-note'); n.textContent = text; n.classList.toggle('bad', !!bad); n.hidden = false; }

  function importText(text, name) {
    var decks = Core.parseImport(text, name);
    decks.forEach(function (d) { Store.data.decks.push(d); });
    Store.save();
    return decks;
  }

  function importFiles(files) {
    var done = [], errors = [], left = files.length;
    Array.prototype.forEach.call(files, function (f) {
      if (f.size > 5e6) { errors.push(f.name + ' is over 5 MB'); if (!--left) report(); return; }
      var r = new FileReader();
      r.onload = function () {
        try { done = done.concat(importText(r.result, f.name)); } catch (err) { errors.push(f.name + ': ' + err.message); }
        if (!--left) report();
      };
      r.readAsText(f);
    });
    function report() {
      renderList();
      var msg = done.length ? 'Imported ' + done.map(function (d) { return '“' + d.name + '” (' + UI.plural(d.cards.length, 'card') + ')'; }).join(', ') + '.' : '';
      note([msg].concat(errors).filter(Boolean).join(' '), !done.length);
    }
  }

  // ---------- Editor ----------
  function openEditor(id) {
    var d = Store.deck(id);
    if (!d) { location.hash = '#/decks'; return false; }
    if (d.builtin) { location.hash = '#/study/' + id; return false; }
    editing = d;
    $('e-name').value = d.name;
    $('e-desc').value = d.desc || '';
    $('e-search').value = '';
    $('e-study').href = '#/study/' + d.id;
    $('e-colors').innerHTML = UI.COLORS.map(function (c) {
      return '<button type="button" role="radio" class="sw c-' + c + '" data-color="' + c + '" aria-checked="' + (d.color === c) + '" aria-label="' + c + '"></button>';
    }).join('');
    var e = d.exam || {};
    $('ee-count').value = e.count || ''; $('ee-minutes').value = e.minutes || ''; $('ee-pass').value = e.pass || '';
    $('ee-domains').value = (d.domains || []).map(function (x) { return x.name + (x.weight ? ' | ' + x.weight : ''); }).join('\n');
    $('e-exam').open = !!(d.exam || d.domains);
    setType(d.cards.some(Core.isQ) ? 'q' : 'card');
    resetQ();
    renderCards();
    return true;
  }

  // ---------- Exam questions in the editor ----------
  var editingQ = null;
  function setType(t) {
    $('e-type').querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.val === t)); });
    $('e-add').hidden = t !== 'card';
    $('e-addq').hidden = t !== 'q';
    document.querySelector('.e-bulk').hidden = t !== 'card';
  }
  function optRow(i, text, right) {
    return '<div class="opt-row"><b>' + Core.LETTERS[i] + '</b><input type="text" class="text" data-opt value="' + esc(text || '') + '" aria-label="Option ' + Core.LETTERS[i] + '"><label><input type="checkbox" data-right' + (right ? ' checked' : '') + '> right</label></div>';
  }
  function resetQ(card) {
    editingQ = card ? card.id : null;
    $('eq-stem').value = card ? card.front : '';
    $('eq-explain').value = card ? card.explain || '' : '';
    $('eq-domain').value = card ? card.domain || '' : '';
    var opts = card ? card.options : ['', '', '', ''];
    $('eq-opts').innerHTML = opts.map(function (o, i) { return optRow(i, o, card && card.answer.indexOf(i) >= 0); }).join('');
    $('eq-save').textContent = card ? 'Save question' : 'Add question';
    $('eq-cancel').hidden = !card;
    $('eq-domains').innerHTML = editing ? Store.domains(editing).map(function (x) { return '<option value="' + esc(x.name) + '">'; }).join('') : '';
  }
  function saveQ() {
    var rows = [].slice.call($('eq-opts').querySelectorAll('.opt-row'));
    var options = [], answer = [];
    rows.forEach(function (r) {
      var v = r.querySelector('[data-opt]').value.trim();
      if (!v) return;
      if (r.querySelector('[data-right]').checked) answer.push(options.length);
      options.push(v);
    });
    var stem = $('eq-stem').value.trim();
    if (!stem) { $('eq-stem').focus(); return; }
    if (options.length < 2) { UI.toast('Add at least two options.'); return; }
    if (!answer.length) { UI.toast('Tick the right answer.'); return; }
    var card = Core.cleanCard({ id: editingQ || undefined, question: stem, options: options, answer: answer, explanation: $('eq-explain').value, domain: $('eq-domain').value });
    var at = editing.cards.findIndex(function (x) { return x.id === editingQ; });
    if (at >= 0) editing.cards[at] = card; else editing.cards.push(card);
    Store.save();
    UI.toast(at >= 0 ? 'Saved the question.' : 'Added a question.');
    resetQ(); renderCards(); $('eq-stem').focus();
  }
  function saveExam() {
    var num = function (id) { var v = +$(id).value; return v > 0 ? Math.round(v) : undefined; };
    var e = { count: num('ee-count'), minutes: num('ee-minutes'), pass: num('ee-pass') };
    editing.exam = e.count || e.minutes || e.pass ? e : undefined;
    var doms = $('ee-domains').value.split('\n').map(function (l) {
      var m = /^\s*(.+?)\s*(?:[|:,]\s*(\d+(?:\.\d+)?)\s*%?)?\s*$/.exec(l);
      return m && m[1] ? { name: m[1].slice(0, 80), weight: m[2] ? +m[2] : undefined } : null;
    }).filter(Boolean);
    editing.domains = doms.length ? doms : undefined;
    saveSoon();
  }

  function renderCards() {
    var d = editing, q = Core.normalize($('e-search').value);
    var list = d.cards.filter(function (c) { return !q || Core.normalize(c.front + ' ' + c.back).indexOf(q) >= 0; });
    $('e-count').textContent = q ? list.length + ' of ' + d.cards.length : UI.plural(d.cards.length, 'card');
    $('e-cards').innerHTML = list.length ? list.slice().reverse().map(function (c) {
      if (Core.isQ(c)) {
        return '<li class="q-row" data-card="' + esc(c.id) + '"><div class="q-sum"><p>' + esc(c.front.length > 160 ? c.front.slice(0, 160) + '\u2026' : c.front) + '</p>' +
          '<small>' + c.options.length + ' options \u00b7 <span class="ok">' + esc(Core.letters(c)) + '</span>' + (c.domain ? ' \u00b7 ' + esc(c.domain) : '') + (c.explain ? ' \u00b7 explained' : '') + '</small></div>' +
          '<button type="button" class="ghost small" data-editq>Edit</button>' +
          '<button type="button" class="icon-x" data-del title="Delete question" aria-label="Delete question"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></li>';
      }
      return '<li data-card="' + esc(c.id) + '">' +
        '<textarea data-f="front" rows="1" aria-label="Front">' + esc(c.front) + '</textarea>' +
        '<textarea data-f="back" rows="1" aria-label="Back">' + esc(c.back) + '</textarea>' +
        '<button type="button" class="icon-x" data-del title="Delete card" aria-label="Delete card"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></li>';
    }).join('') : '<li class="empty">' + (q ? 'No cards match.' : 'No cards yet. Add your first one above.') + '</li>';
    $('e-cards').querySelectorAll('textarea').forEach(autosize);
  }

  function autosize(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; }

  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(function () { Store.save(); }, 300); }

  function addCard() {
    var f = $('e-front').value.trim(), b = $('e-back').value.trim();
    if (!f || !b) { (f ? $('e-back') : $('e-front')).focus(); return; }
    editing.cards.push({ id: Core.uid(), front: f, back: b });
    Store.save();
    $('e-front').value = ''; $('e-back').value = '';
    $('e-search').value = '';
    renderCards();
    $('e-front').focus();
  }

  function init() {
    $('k-list').addEventListener('click', onListClick);
    $('k-hidden').addEventListener('click', onListClick);
    $('k-new').addEventListener('click', function () { location.hash = '#/decks/new'; });
    $('k-import').addEventListener('click', function () { var box = $('k-import-box'); box.hidden = !box.hidden; $('k-note').hidden = true; renderAI(); });
    $('k-ai-topic').addEventListener('input', renderAI);
    $('k-ai-n').addEventListener('change', renderAI);
    $('k-ai-kind').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      aiKind = b.dataset.val;
      this.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); });
      renderAI();
    });
    $('k-ai-copy').addEventListener('click', function () {
      renderAI();
      var text = $('k-ai-prompt').value;
      var done = function () { UI.toast('Prompt copied. Paste the AI\u2019s reply into the box above.'); $('k-paste').focus(); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, function () { $('k-ai-prompt').select(); document.execCommand('copy'); done(); });
      else { $('k-ai-prompt').select(); document.execCommand('copy'); done(); }
    });
    $('k-import-close').addEventListener('click', function () { $('k-import-box').hidden = true; });
    $('k-file').addEventListener('change', function () { if (this.files.length) importFiles(this.files); this.value = ''; });
    var drop = $('k-drop');
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function () { drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { e.preventDefault(); if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files); });
    $('k-paste-go').addEventListener('click', function () {
      var text = $('k-paste').value;
      if (!text.trim()) { $('k-paste').focus(); return; }
      try {
        var decks = importText(text, $('k-paste-name').value.trim() || 'Pasted cards');
        $('k-paste').value = ''; $('k-paste-name').value = '';
        renderList();
        note('Made “' + decks[0].name + '” with ' + UI.plural(decks[0].cards.length, 'card') + '.');
      } catch (err) { note(err.message, true); }
    });

    $('e-name').addEventListener('input', function () { editing.name = this.value.trim() || 'Untitled deck'; saveSoon(); });
    $('e-desc').addEventListener('input', function () { editing.desc = this.value; saveSoon(); });
    $('e-colors').addEventListener('click', function (e) {
      var b = e.target.closest('[data-color]'); if (!b) return;
      editing.color = b.dataset.color; Store.save();
      this.querySelectorAll('[data-color]').forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); });
    });
    $('e-search').addEventListener('input', renderCards);
    $('e-type').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setType(b.dataset.val); });
    $('e-addq').addEventListener('submit', function (e) { e.preventDefault(); saveQ(); });
    $('e-addq').addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveQ(); } });
    $('eq-more').addEventListener('click', function () {
      var n = $('eq-opts').querySelectorAll('.opt-row').length;
      if (n >= 8) return;
      $('eq-opts').insertAdjacentHTML('beforeend', optRow(n, '', false));
      $('eq-opts').lastElementChild.querySelector('input').focus();
    });
    $('eq-cancel').addEventListener('click', function () { resetQ(); });
    ['ee-count', 'ee-minutes', 'ee-pass', 'ee-domains'].forEach(function (id) { $(id).addEventListener('input', saveExam); });
    $('e-add').addEventListener('submit', function (e) { e.preventDefault(); addCard(); });
    $('e-add').addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); addCard(); } });
    $('e-bulk-go').addEventListener('click', function () {
      var cards = Core.parseText($('e-bulk').value);
      if (!cards.length) { UI.toast('No cards found. Put one per line: front, a tab or " - ", then back.'); return; }
      cards.forEach(function (c) { editing.cards.push({ id: Core.uid(), front: c.front, back: c.back, hint: c.hint }); });
      Store.save(); $('e-bulk').value = ''; renderCards();
      UI.toast('Added ' + UI.plural(cards.length, 'card') + '.');
    });
    $('e-cards').addEventListener('input', function (e) {
      var t = e.target.closest('textarea'); if (!t) return;
      autosize(t);
      var id = t.closest('[data-card]').dataset.card;
      var c = editing.cards.filter(function (x) { return x.id === id; })[0];
      if (c && t.value.trim()) { c[t.dataset.f] = t.value.trim(); saveSoon(); }
    });
    $('e-cards').addEventListener('click', function (e) {
      var ed = e.target.closest('[data-editq]');
      if (ed) {
        var cid = ed.closest('[data-card]').dataset.card;
        setType('q'); resetQ(editing.cards.filter(function (x) { return x.id === cid; })[0]);
        $('e-addq').scrollIntoView({ behavior: UI.reduced() ? 'auto' : 'smooth', block: 'center' }); $('eq-stem').focus({ preventScroll: true });
        return;
      }
      var b = e.target.closest('[data-del]'); if (!b) return;
      var id = b.closest('[data-card]').dataset.card;
      var i = editing.cards.findIndex(function (x) { return x.id === id; });
      var gone = editing.cards.splice(i, 1)[0], deck = editing;
      Store.save(); renderCards();
      UI.toast('Deleted a card.', { label: 'Undo', run: function () { deck.cards.splice(i, 0, gone); Store.save(); if (editing === deck) renderCards(); } });
    });
    $('e-export-json').addEventListener('click', function () { UI.download(UI.slug(editing.name) + '.json', Core.toJSON([editing])); });
    $('e-export-csv').addEventListener('click', function () { UI.download(UI.slug(editing.name) + '.csv', Core.toCSV(editing), 'text/csv'); });
    $('e-export-tsv').addEventListener('click', function () { UI.download(UI.slug(editing.name) + '.txt', Core.toTSV(editing), 'text/plain'); });
    $('e-delete').addEventListener('click', function () { remove(editing.id); });
  }

  // ---------- AI prompt ----------
  var aiKind = 'q';
  function aiPrompt() {
    var topic = $('k-ai-topic').value.trim() || 'TOPIC (for example: AWS Solutions Architect Associate, SAA-C03)';
    var n = $('k-ai-n').value;
    if (aiKind === 'q') {
      return 'Write ' + n + ' original practice questions for ' + topic + ', in the style of the real exam: realistic scenarios, four options (five for "choose two" questions), one right answer (or two for "choose two"), and plausible wrong options. Spread the questions across the exam\u2019s official topic areas by their weighting. Base every answer on current official documentation. Give each question a short explanation of why the right answer is right and why the others are wrong. Do not copy real exam questions.\n\n' +
        'Reply with only JSON, in exactly this shape:\n' +
        '{"name": "short deck name", "desc": "one line", "exam": {"count": REAL_EXAM_QUESTION_COUNT, "minutes": REAL_EXAM_MINUTES, "pass": PASS_MARK_PERCENT}, "domains": [{"name": "topic area", "weight": PERCENT}], ' +
        '"cards": [{"question": "...", "options": ["...", "...", "...", "..."], "answer": ["B"], "explanation": "...", "domain": "one of the topic area names"}]}\n\n' +
        'Use letters A to E in "answer" (two letters for choose-two questions). Use Markdown backticks for code, commands, API names and field names.';
    }
    return 'Write ' + n + ' flashcards for studying ' + topic + '. Each card has a short question or term on the front and a precise answer on the back; add a one-line explanation where it helps. Group them into a few topic areas. Base them on current official documentation.\n\n' +
      'Reply with only JSON, in exactly this shape:\n' +
      '{"name": "short deck name", "desc": "one line", "cards": [{"front": "...", "back": "...", "explanation": "...", "domain": "topic area"}]}\n\n' +
      'Keep backs short enough to type from memory. Use Markdown backticks for code and commands.';
  }
  function renderAI() { $('k-ai-prompt').value = aiPrompt(); }

  function newDeck() {
    var d = Store.addDeck(Core.cleanDeck({ name: 'Untitled deck', color: UI.COLORS[Store.data.decks.length % UI.COLORS.length], cards: [] }));
    history.replaceState(null, '', '#/edit/' + d.id);
    return d.id;
  }

  window.StudyLibrary = {
    init: init,
    show: function () { renderList(); renderAI(); },
    hide: function () {},
    newDeck: newDeck
  };
  window.StudyEditor = {
    show: function (id) {
      var fresh = id === 'new';
      if (fresh) id = newDeck();
      if (openEditor(id) && fresh) { $('e-name').select(); $('e-name').focus(); }
    },
    hide: function () { if (editing) Store.save(); editing = null; clearTimeout(saveTimer); }
  };
})();
