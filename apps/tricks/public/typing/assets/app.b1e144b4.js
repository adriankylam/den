/* Tricks Typing (was Typefall) shell: routing, shortcuts overlay, stats page, service worker. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var Store = window.TFStore;
  var views = { test: window.TFTest, learn: window.TFLearn, options: window.TFOptions, survival: window.TFSurvival, stats: { init: function () {}, show: renderStats, hide: function () {} } };
  var current = null;

  // ?solo: a direct link without the brand, section menu or app switcher (the
  // mini-apps convention); ?solo#/learn also hides the tabs, so the page shows that one view.
  if (/[?&]solo(=|&|$)/.test(location.search)) {
    document.documentElement.dataset.solo = location.hash.length > 2 ? 'tab' : '1';
  }

  function route() {
    var h = location.hash.replace(/^#\/?/, '');
    var name = h === 'survival' ? 'survival' : h === 'stats' ? 'stats' : h === 'learn' ? 'learn' : h === 'options' ? 'options' : 'test';
    if (current === name) return;
    if (current) views[current].hide();
    current = name;
    document.querySelectorAll('.view').forEach(function (v) { v.hidden = v.id !== 'view-' + name; });
    document.querySelectorAll('.nav a').forEach(function (a) {
      if (a.dataset.view === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = name === 'options' ? 'Options · Typing · Tricks' : name === 'learn' ? 'Learn to type · Typing · Tricks' : name === 'survival' ? 'Survival · Typing · Tricks' : name === 'stats' ? 'Your stats · Typing · Tricks' : 'Typing: speed test, lessons and survival game · Tricks';
    views[name].show();
  }

  // ---------- Shortcuts ----------
  // The dialog comes from the shared template (MiniHelp, filled from #mini-help).
  // Typefall's hidden input is a text field, which MiniHelp ignores, so Typefall
  // opens it here when "?" isn't a typed character.
  var help = { get open() { return !!document.querySelector('dialog[open]'); } };
  function openHelp() { if (window.TFSurvival.playing()) window.TFSurvival.pause(); if (window.MiniHelp) window.MiniHelp.open(); }
  document.addEventListener('click', function (e) { if (e.target.closest('[data-mini-help]') && window.TFSurvival.playing()) window.TFSurvival.pause(); }, true);
  document.addEventListener('close', function () { if (current === 'test') window.TFTest.focus(); if (current === 'learn') window.TFLearn.focus(); }, true);

  document.addEventListener('keydown', function (e) {
    if (help.open) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      var map = { Digit1: '#/', Digit2: '#/learn', Digit3: '#/survival', Digit4: '#/stats', Digit5: '#/options' };
      if (map[e.code]) { e.preventDefault(); location.hash = map[e.code]; return; }
      if (e.code === 'KeyT') { e.preventDefault(); window.MiniTheme && window.MiniTheme.cycle(); return; }
    }
    if (e.key === '?' && !e.ctrlKey && !e.metaKey) {
      var busy = window.TFTest.busy() || window.TFSurvival.playing() || window.TFLearn.busy();
      if (!busy) { e.preventDefault(); openHelp(); return; }
    }
    // a key pressed with the test unfocused goes to the test
    if (current === 'test' && document.activeElement !== $('tf-input') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      var onControl = /BUTTON|A|SELECT|SUMMARY|INPUT|TEXTAREA/.test(tag) && document.activeElement !== document.body;
      if (e.key === 'Tab' && !$('results').hidden) return;
      if (!$('results').hidden) return;
      if (e.key.length === 1 && !(onControl && e.key === ' ')) window.TFTest.focus();
      if (e.key === 'Tab') { e.preventDefault(); window.TFTest.focus(); $('restart').click(); }
    }
  });

  document.addEventListener('keydown', function (e) {
    if (current !== 'learn' || help.open || document.activeElement === $('tf-input') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!$('l-result').hidden) return;
    var t = document.activeElement && document.activeElement.tagName;
    if (e.key.length === 1 && !((t === 'BUTTON' || t === 'A') && (e.key === ' '))) window.TFLearn.focus();
  });

  // results screen: Enter and Tab are handled here because focus is on a button
  document.addEventListener('keydown', function (e) {
    if (current !== 'test' || $('results').hidden || help.open) return;
    if (e.key === 'Tab' || (e.key === 'Enter' && document.activeElement.id !== 'repeat' && document.activeElement.tagName !== 'A' && document.activeElement.tagName !== 'SUMMARY')) {
      e.preventDefault(); $('next').click();
    }
  });

  // ---------- Stats page ----------
  var KB = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

  function fmtDate(t) { return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ' + new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function renderStats() {
    var d = Store.load();
    var r = d.results;
    var best = r.reduce(function (m, x) { return Math.max(m, x.wpm); }, 0);
    var last10 = r.slice(-10);
    var avg = last10.length ? last10.reduce(function (a, x) { return a + x.wpm; }, 0) / last10.length : 0;
    var acc = last10.length ? last10.reduce(function (a, x) { return a + x.acc; }, 0) / last10.length : 0;
    var sb = d.survival.best, sv = Math.max((sb.words || {}).score || 0, (sb.glyphs || {}).score || 0);
    $('s-tiles').innerHTML = [
      ['Tests completed', r.length], ['Best wpm', Math.round(best)], ['Average wpm (last 10)', Math.round(avg)],
      ['Accuracy (last 10)', Math.round(acc) + '%'], ['Survival best', sv]
    ].map(function (t) { return '<div class="tile"><span>' + t[0] + '</span><b>' + t[1] + '</b></div>'; }).join('');

    var recent = r.slice(-30);
    window.TFChart.line($('s-chart'), $('s-tip'), {
      label: 'Words per minute over your recent tests',
      series: [{ key: 'wpm', cls: 'l-wpm', label: 'wpm', values: recent.map(function (x) { return x.wpm; }) }],
      xLabel: function (i) { return '#' + (r.length - recent.length + i + 1); },
      tip: function (i) { var x = recent[i]; return '<b>' + Math.round(x.wpm) + ' wpm</b> · ' + Math.round(x.acc) + '% · ' + esc(x.label) + '<br>' + fmtDate(x.date); }
    });

    var pbs = Object.keys(d.pbs).map(function (k) { return d.pbs[k]; }).sort(function (a, b) { return b.wpm - a.wpm; });
    var surv = ['words', 'glyphs'].filter(function (m) { return sb[m]; });
    $('s-pbs').innerHTML = (pbs.length || surv.length) ? '<table class="data"><thead><tr><th>Test</th><th class="num">wpm</th><th class="num">accuracy</th><th>When</th></tr></thead><tbody>' +
      pbs.map(function (p) { return '<tr><td>' + esc(p.label) + '</td><td class="num">' + Math.round(p.wpm) + '</td><td class="num">' + Math.round(p.acc) + '%</td><td>' + fmtDate(p.date) + '</td></tr>'; }).join('') +
      surv.map(function (m) { var s = sb[m]; return '<tr><td>Survival · ' + (m === 'glyphs' ? 'letters' : 'words') + ' (' + s.score + ' pts, wave ' + s.wave + ')</td><td class="num">' + s.wpm + '</td><td class="num">' + s.acc + '%</td><td>' + fmtDate(s.date) + '</td></tr>'; }).join('') +
      '</tbody></table>' : '<p class="empty">Finish a test to set your first personal best.</p>';

    // key accuracy: one hue, darker = more misses; the miss rate is printed on each key
    var html = '';
    KB.forEach(function (row) {
      html += '<div class="kb-row">';
      row.split('').forEach(function (c) {
        var s = d.chars[c] || { h: 0, m: 0 }, n = s.h + s.m;
        var rate = n ? s.m / n : 0;
        var k = n >= 5 ? Math.min(1, rate / 0.15) : 0;
        var bg = n >= 5 && s.m === 0 ? 'var(--surface)' : n >= 5 ? 'color-mix(in srgb, var(--error) ' + Math.round(8 + k * 62) + '%, var(--surface))' : 'var(--surface-2)';
        var fg = k > 0.55 ? '#fff' : 'var(--ink)';
        html += '<div class="key" data-bg="' + bg + '" data-fg="' + fg + '" title="' + c.toUpperCase() + ': ' + s.m + ' missed of ' + n + '">' + c.toUpperCase() + '<small>' + (n >= 5 ? Math.round(rate * 100) + '%' : '·') + '</small></div>';
      });
      html += '</div>';
    });
    $('s-keys').innerHTML = html;
    // colours go on through the DOM, not style attributes, so the CSP needs no 'unsafe-inline'
    $('s-keys').querySelectorAll('.key').forEach(function (k) { k.style.background = k.dataset.bg; k.style.color = k.dataset.fg; });

    $('s-recent').innerHTML = r.length ? '<div class="table-scroll"><table class="data"><thead><tr><th>When</th><th>Test</th><th class="num">wpm</th><th class="num">raw</th><th class="num">accuracy</th><th class="num">consistency</th></tr></thead><tbody>' +
      r.slice(-25).reverse().map(function (x) { return '<tr><td>' + fmtDate(x.date) + '</td><td>' + esc(x.label) + '</td><td class="num">' + Math.round(x.wpm) + '</td><td class="num">' + Math.round(x.raw) + '</td><td class="num">' + Math.round(x.acc) + '%</td><td class="num">' + x.cons + '%</td></tr>'; }).join('') +
      '</tbody></table></div>' : '<p class="empty">No tests yet.</p>';
  }

  // ---------- Boot ----------
  window.TFTest.init();
  window.TFLearn.init();
  window.TFOptions.init();
  window.TFSurvival.init();
  window.addEventListener('hashchange', route);
  route();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/typing/sw.js', { scope: '/typing/' }).catch(function () {}); });
  }
})();
