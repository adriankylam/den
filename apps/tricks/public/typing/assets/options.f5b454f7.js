/* Typefall Options: display, game and data settings, applied as <html> attributes. */
(function () {
  'use strict';
  var Store = window.TFStore;
  var $ = function (id) { return document.getElementById(id); };
  var root = document.documentElement;

  function apply() {
    var s = Store.data.settings;
    root.dataset.text = s.textSize;
    root.dataset.caret = s.caret;
    root.dataset.smooth = s.smoothCaret ? '1' : '0';
    root.dataset.live = s.liveStats ? '1' : '0';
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
  }

  // ---------- Data ----------
  function exportData() {
    var blob = new Blob([JSON.stringify(Store.data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'tricks-typing-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    note('Saved a copy of your data.');
  }

  function importData(file) {
    var r = new FileReader();
    r.onload = function () {
      try {
        var d = JSON.parse(r.result);
        if (!d || typeof d !== 'object' || !Array.isArray(d.results) || typeof d.pbs !== 'object') throw new Error('not Typefall data');
        localStorage.setItem('typefall:v1', JSON.stringify(d));
        Store.load(); apply(); render();
        note('Imported ' + d.results.length + ' tests' + (d.learn ? ' and your lesson progress' : '') + '.');
      } catch (e) { note('That file isn\'t a Typing (or Typefall) export, so nothing changed.', true); }
    };
    r.readAsText(file);
  }

  var clearTimer = 0;
  function clearData() {
    var b = $('o-clear');
    if (b.dataset.armed) {
      delete b.dataset.armed;
      var keep = Store.data.settings;
      Store.clear();
      Store.data.settings = keep; Store.save();
      b.textContent = 'Clear saved stats and progress';
      note('Cleared your stats, bests and lesson progress. Your options were kept.');
      return;
    }
    b.dataset.armed = '1'; b.textContent = 'Click again to delete everything';
    clearTimeout(clearTimer);
    clearTimer = setTimeout(function () { delete b.dataset.armed; b.textContent = 'Clear saved stats and progress'; }, 4000);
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
    document.addEventListener('mini:theme', render);
  }

  apply(); // before first paint of the typing views
  window.TFOptions = { init: init, show: function () { Store.load(); apply(); render(); $('o-note').hidden = true; }, hide: function () {} };
})();
