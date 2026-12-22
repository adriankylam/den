/* Tricks Study (was Cramble) shell: routing, keyboard shortcuts and the service worker. */
(function () {
  'use strict';
  var UI = window.StudyUI;
  var $ = UI.$;
  var current = null, currentArg = null;

  // ?solo: a direct link without the site bar or brand (the mini-apps convention);
  // ?solo#/quiz also hides the tabs, so the page shows that one view.
  if (/[?&]solo(=|&|$)/.test(location.search)) {
    document.documentElement.dataset.solo = location.hash.length > 2 ? 'tab' : '1';
  }

  var views = {
    home: { view: window.StudyHome, nav: 'home', title: 'Study: flashcards and quizzes · Tricks' },
    session: { view: window.StudySession, nav: 'home', title: 'Studying · Study · Tricks' },
    quiz: { view: window.StudyQuiz, nav: 'quiz', title: 'Quiz · Study · Tricks' },
    exam: { view: window.StudyExam, nav: 'quiz', title: 'Timed exam · Study · Tricks' },
    decks: { view: window.StudyLibrary, nav: 'decks', title: 'Decks · Study · Tricks' },
    editor: { view: window.StudyEditor, nav: 'decks', title: 'Edit deck · Study · Tricks' },
    stats: { view: window.StudyStats, nav: 'stats', title: 'Your stats · Study · Tricks' },
    options: { view: window.StudyOptions, nav: 'options', title: 'Options · Study · Tricks' }
  };

  function parse() {
    var parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    switch (parts[0]) {
      case 'study': return ['session', parts[1] || 'all'];
      case 'quiz': return ['quiz', parts[1] || null];
      case 'exam': return ['exam', parts[1] || null];
      case 'decks': return parts[1] === 'new' ? ['editor', 'new'] : ['decks', null];
      case 'edit': return ['editor', parts[1]];
      case 'stats': return ['stats', null];
      case 'options': return ['options', null];
      default: return ['home', null];
    }
  }

  function route() {
    var r = parse(), name = r[0], arg = r[1];
    if (current === name && currentArg === arg) return;
    if (current) views[current].view.hide();
    current = name; currentArg = arg;
    document.querySelectorAll('.view').forEach(function (v) { v.hidden = v.id !== 'view-' + name; });
    document.querySelectorAll('.nav a').forEach(function (a) {
      if (a.dataset.view === views[name].nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.body.dataset.view = name;
    document.title = views[name].title;
    if (name === 'session') window.StudySession.start(arg);
    else views[name].view.show(arg);
    if (name !== 'session' && name !== 'quiz' && name !== 'exam') window.scrollTo(0, 0);
    if (name === 'session') $('flash').focus({ preventScroll: true });
  }

  function typing(el) {
    if (!el) return false;
    var t = el.tagName;
    return t === 'TEXTAREA' || t === 'SELECT' || (t === 'INPUT' && !/^(button|checkbox|radio|file)$/.test(el.type)) || el.isContentEditable;
  }

  document.addEventListener('keydown', function (e) {
    if (document.querySelector('dialog[open]')) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      var map = { Digit1: '#/', Digit2: '#/quiz', Digit3: '#/decks', Digit4: '#/stats', Digit5: '#/options' };
      if (map[e.code]) { e.preventDefault(); location.hash = map[e.code]; return; }
      if (e.code === 'KeyT') { e.preventDefault(); window.MiniTheme && window.MiniTheme.cycle(); return; }
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var handled = false;
    if (current === 'quiz') handled = window.StudyQuiz.onKey(e);
    else if (current === 'exam') { if (typing(document.activeElement)) return; handled = window.StudyExam.onKey(e); }
    else if (typing(document.activeElement)) return;
    else if (current === 'session' || current === 'home') handled = window.StudySession.onKey(e, current);
    if (handled) e.preventDefault();
  });

  // Phones: the visible height, so the card fits above the on-screen keyboard and browser bars.
  function vvh() { document.documentElement.style.setProperty('--vvh', (window.visualViewport ? visualViewport.height : innerHeight) + 'px'); }
  vvh();
  (window.visualViewport || window).addEventListener('resize', vvh);

  // ---------- Boot ----------
  window.StudySession.init();
  window.StudyQuiz.init();
  window.StudyExam.init();
  window.StudyLibrary.init();
  window.StudyOptions.init();
  window.addEventListener('hashchange', route);
  route();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/study/sw.js', { scope: '/study/' }).catch(function () {}); });
  }
})();
