/* Options: display, flashcard and quiz settings, plus backup, restore and clear. */
(function () {
  'use strict';
  var Store = window.StudyStore, UI = window.StudyUI;
  var $ = UI.$;
  var root = document.documentElement;

  function apply() {
    var s = Store.data.settings;
    root.dataset.text = s.textSize;
    root.dataset.motion = s.motion;
  }

  function current(key) {
    if (key === 'theme') return window.MiniTheme ? window.MiniTheme.get() : 'system';
    var v = Store.data.settings[key];
    return typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v);
  }

  function render() {
    document.querySelectorAll('#view-options [data-opt]').forEach(function (g) {
      var v = current(g.dataset.opt);
      g.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.val === v)); });
    });
    $('o-restore').hidden = !Object.keys(Store.data.hidden).length;
  }

  function onClick(e) {
    var b = e.target.closest('[data-opt] button'); if (!b) return;
    var key = b.closest('[data-opt]').dataset.opt, val = b.dataset.val;
    if (key === 'theme') { window.MiniTheme && window.MiniTheme.set(val); render(); return; }
    var s = Store.data.settings;
    if (typeof s[key] === 'boolean') s[key] = val === 'on';
    else if (typeof s[key] === 'number') s[key] = +val;
    else s[key] = val;
    Store.save();
    apply();
    render();
    if (key === 'sound' && s.sound) UI.tone(true);
  }

  function exportData() {
    UI.download('tricks-study-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(Store.data, null, 2));
    note('Saved a backup of your decks, progress and options.');
  }

  function importData(file) {
    var r = new FileReader();
    r.onload = function () {
      try {
        var d = JSON.parse(r.result);
        if (!d || typeof d !== 'object' || typeof d.cards !== 'object' || !Array.isArray(d.decks) || !d.settings) throw new Error('not a backup');
        Store.replace(d); apply(); render();
        note('Restored ' + UI.plural(d.decks.length, 'deck') + ' of your own and your progress.');
      } catch (e) {
        note('That file isn’t a Study backup (or Cramble backup), so nothing changed. To add a deck from a file, use Import on the Decks page.', true);
      }
    };
    r.readAsText(file);
  }

  var clearTimer = 0;
  function clearData() {
    var b = $('o-clear');
    if (b.dataset.armed) {
      delete b.dataset.armed;
      Store.data.cards = {}; Store.data.days = {}; Store.data.quiz = {};
      Store.save();
      b.textContent = 'Clear progress';
      note('Cleared your progress, streak and quiz scores. Your decks and options were kept.');
      return;
    }
    b.dataset.armed = '1'; b.textContent = 'Click again to clear all progress';
    clearTimeout(clearTimer);
    clearTimer = setTimeout(function () { delete b.dataset.armed; b.textContent = 'Clear progress'; }, 4000);
  }

  function note(text, bad) {
    var n = $('o-note');
    n.textContent = text; n.classList.toggle('bad', !!bad); n.hidden = false;
  }

  function init() {
    apply();
    $('view-options').addEventListener('click', onClick);
    $('o-export').addEventListener('click', exportData);
    $('o-import').addEventListener('click', function () { $('o-file').click(); });
    $('o-file').addEventListener('change', function () { if (this.files[0]) importData(this.files[0]); this.value = ''; });
    $('o-clear').addEventListener('click', clearData);
    $('o-restore').addEventListener('click', function () { Store.data.hidden = {}; Store.save(); render(); note('The built-in decks are back.'); });
    document.addEventListener('mini:theme', render);
  }

  apply();
  window.StudyOptions = { init: init, show: function () { Store.load(); apply(); render(); $('o-note').hidden = true; }, hide: function () {} };
})();
