/* Kibble options panel 1.1.0: the Options/Settings panel every game shares.
 *
 * One responsive pattern for all the games:
 *   - desktop and tablet: a popover anchored under the gear, at most 420px
 *     wide, as tall as the window allows, scrolling inside;
 *   - phone (640px wide or less): a bottom sheet that can be swiped down.
 * It is a modal <dialog>, so the page behind is inert and Tab stays inside;
 * Esc or a click outside closes it, and focus goes back to the gear.
 *
 * Two ways in:
 *
 *   KibbleOptions.create({ game, name, prefsKey, defaults, sections,
 *                          onChange, data })
 *     builds the panel from a list of sections and rows, adds the Options
 *     gear to the game head (last of the icons, marked data-kg-options="own"
 *     so kibble.*.js leaves it alone) and keeps the values in localStorage
 *     under prefsKey. Returns { prefs, open, close, set, refresh, dialog }.
 *
 *     Row types: { type: 'switch' | 'seg' | 'select' | 'swatch' | 'button',
 *     key, label, hint, choices: [[value, label, colour?]], text, onClick,
 *     when: (prefs) => bool to show the row only sometimes }.
 *
 *   KibbleOptions.enhance(dialog, { name, data })
 *     turns a game's own settings dialog (Fetch, Nonograms, Mahjong) into the
 *     same panel. The game still opens it with showModal().
 *
 * Both add a "This game" section: the stand-alone link (and a button that
 * copies it), then Export, Import and, if the game has any, Reset
 * statistics. data = { prefixes: ['sudoku'], stats: ['sudoku:stats'],
 * onReset }: a key belongs to the game if it equals a prefix or starts with
 * prefix + ':'. Export saves those keys as a .json file; Import reads one
 * back (only keys of this game) and reloads.
 *
 * Markup is the dialog pattern the games already used: form.dlg, .dlg-head,
 * h3 section titles, .setting rows, .seg radio groups, .btn buttons, styled
 * by options.*.css under dialog.kgo.
 *
 * 1.1.0: an "All games" section at the end with "Sync across devices", which
 * opens the sync panel from sync.*.js (if the page loads it). No network
 * requests of its own. */
(function () {
  'use strict';

  var solo = /[?&]solo(=|&|$)/.test(location.search);
  var NARROW = '(max-width: 640px)';
  var uid = 0;

  var GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
  var CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  function store() {
    try { localStorage.setItem('kibble:test', '1'); localStorage.removeItem('kibble:test'); return localStorage; } catch (e) { return null; }
  }
  var ls = store();

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function soloUrl(on) {
    var u = new URL(location.href);
    u.searchParams.delete('solo');
    var q = u.searchParams.toString();
    q = on ? (q ? q + '&solo' : 'solo') : q;
    return u.origin + u.pathname + (q ? '?' + q : '') + u.hash;
  }

  // ---- The panel: placement, sheet gestures, focus ----

  // The last thing focused outside any dialog, to go back to on close.
  var lastOutside = null;
  document.addEventListener('focusin', function (e) {
    if (e.target && e.target.closest && !e.target.closest('dialog')) lastOutside = e.target;
  });

  function visible(n) { return n && n.getClientRects().length > 0; }

  // The gear the panel hangs from: the button that opened it if it is in a
  // game head, else the first visible Options/Settings gear.
  function anchorFor(dialog) {
    if (dialog._kgoAnchor && visible(dialog._kgoAnchor)) return dialog._kgoAnchor;
    if (lastOutside && lastOutside.closest && lastOutside.closest('.kg-icons') && visible(lastOutside)) return lastOutside;
    var all = document.querySelectorAll('.kg-head [data-kg-options]');
    for (var i = 0; i < all.length; i++) if (visible(all[i])) return all[i];
    return null;
  }

  function place(dialog) {
    if (!dialog.open) return;
    var s = dialog.style;
    if (matchMedia(NARROW).matches) { s.removeProperty('--kgo-top'); s.removeProperty('--kgo-right'); s.removeProperty('--kgo-max'); return; }
    var a = anchorFor(dialog), vw = document.documentElement.clientWidth, vh = innerHeight;
    var r = a ? a.getBoundingClientRect() : { bottom: 56, right: vw - 12 };
    var top = Math.max(12, Math.min(r.bottom + 8, vh - 12));
    // Line the panel's right edge up with the gear, inside the window.
    var right = Math.max(12, Math.round(vw - r.right - 4));
    var room = vh - top - 12;
    if (room < 380) { top = 12; room = vh - 24; }
    s.setProperty('--kgo-top', Math.round(top) + 'px');
    s.setProperty('--kgo-right', right + 'px');
    s.setProperty('--kgo-max', Math.round(room) + 'px');
  }

  var openPanels = [];
  function onMove() { openPanels.forEach(place); }
  addEventListener('resize', onMove);
  addEventListener('scroll', onMove, true);

  function sheetDrag(dialog) {
    var head = dialog.querySelector('.dlg-head'), grip = dialog.querySelector('.kgo-grip');
    var start = null, dy = 0;
    function down(e) {
      if (!matchMedia(NARROW).matches || e.button > 0 || (e.target.closest && e.target.closest('button, a, input, select'))) return;
      start = e.clientY; dy = 0;
      dialog.classList.add('kgo-dragging');
      e.currentTarget.setPointerCapture && e.currentTarget.setPointerCapture(e.pointerId);
    }
    function move(e) {
      if (start == null) return;
      dy = Math.max(0, e.clientY - start);
      dialog.style.transform = dy ? 'translateY(' + dy + 'px)' : '';
    }
    function up() {
      if (start == null) return;
      start = null;
      dialog.classList.remove('kgo-dragging');
      dialog.style.transform = '';
      if (dy > 70) dialog.close();
    }
    [head, grip].forEach(function (n) {
      if (!n) return;
      n.addEventListener('pointerdown', down);
      n.addEventListener('pointermove', move);
      n.addEventListener('pointerup', up);
      n.addEventListener('pointercancel', up);
    });
    if (grip) grip.addEventListener('click', function () { if (dy < 4) dialog.close(); });
  }

  // Make a <dialog> the shared panel. Works whoever calls showModal().
  function panel(dialog) {
    if (dialog._kgo) return;
    dialog._kgo = true;
    dialog.classList.add('kgo');
    if (!dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1');
    var form = dialog.querySelector('.dlg') || dialog.firstElementChild;
    if (form && !dialog.querySelector('.kgo-grip')) {
      var grip = el('button', 'kgo-grip');
      grip.type = 'button';
      grip.setAttribute('aria-label', 'Close');
      grip.tabIndex = -1;
      form.insertBefore(grip, form.firstChild);
    }
    var opener = null;
    new MutationObserver(function () {
      if (dialog.open) {
        opener = dialog._kgoAnchor || lastOutside || anchorFor(dialog);
        if (openPanels.indexOf(dialog) < 0) openPanels.push(dialog);
        place(dialog);
        dialog.scrollTop = 0;
      }
    }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
    dialog.addEventListener('close', function () {
      openPanels = openPanels.filter(function (d) { return d !== dialog; });
      dialog._kgoAnchor = null;
      var back = opener;
      opener = null;
      // Go back to the gear (or whatever opened it), unless something else
      // already took focus.
      setTimeout(function () {
        var a = document.activeElement;
        if (back && back.isConnected && visible(back) && (!a || a === document.body || a === dialog)) back.focus({ preventScroll: true });
      }, 0);
    });
    // A click on the backdrop (the dialog box itself, outside its content).
    dialog.addEventListener('click', function (e) {
      if (e.target !== dialog) return;
      var r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
    });
    // Keep Tab inside the panel: from the last control back to the first.
    dialog.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var f = Array.prototype.filter.call(dialog.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled])'), function (n) {
        return n.tabIndex >= 0 && visible(n) && !n.closest('[hidden]') && !(n.type === 'radio' && !n.checked);
      });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1], a = document.activeElement;
      if (e.shiftKey && (a === first || a === dialog)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
    });
    sheetDrag(dialog);
  }

  // ---- Saved data and the stand-alone link: the "This game" section ----

  function ownKey(k, prefixes) {
    return prefixes.some(function (p) { return k === p || k.indexOf(p + ':') === 0; });
  }
  function gameKeys(prefixes) {
    var out = [];
    if (!ls) return out;
    for (var i = 0; i < ls.length; i++) { var k = ls.key(i); if (k && k !== 'kibble:test' && ownKey(k, prefixes)) out.push(k); }
    return out.sort();
  }

  function exportData(game, prefixes) {
    var data = {};
    gameKeys(prefixes).forEach(function (k) { data[k] = ls.getItem(k); });
    var file = { kibble: 1, game: game, exported: new Date().toISOString(), data: data };
    var blob = new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' });
    var a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'kibble-' + game + '-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // Checks a file from Export and returns the keys to write, or an error.
  function readImport(text, game, prefixes) {
    var f;
    try { f = JSON.parse(text); } catch (e) { return { error: "That file isn't a Kibble save." }; }
    if (!f || f.kibble !== 1 || !f.data || typeof f.data !== 'object') return { error: "That file isn't a Kibble save." };
    if (f.game !== game) return { error: 'That file is from ' + (f.game || 'another game') + ', not this game.' };
    var data = {}, n = 0;
    Object.keys(f.data).forEach(function (k) {
      if (ownKey(k, prefixes) && typeof f.data[k] === 'string') { data[k] = f.data[k]; n++; }
    });
    if (!n) return { error: 'That file has no saved data for this game.' };
    return { data: data, count: n };
  }

  function importData(game, prefixes, name) {
    var input = el('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        var r = readImport(String(reader.result), game, prefixes);
        if (r.error) { alert(r.error); return; }
        if (!confirm('Replace your saved ' + name + ' games, stats and settings with the ones in this file?')) return;
        gameKeys(prefixes).forEach(function (k) { ls.removeItem(k); });
        Object.keys(r.data).forEach(function (k) { ls.setItem(k, r.data[k]); });
        location.reload();
      };
      reader.readAsText(file);
    });
    input.click();
  }

  function row(label, hint, control, cls) {
    var r = el('div', 'setting' + (cls ? ' ' + cls : ''));
    var t = el('span');
    t.appendChild(el('b', null, label));
    if (hint) t.appendChild(el('small', null, hint));
    r.appendChild(t);
    if (control) {
      var c = el('span', 'kgo-ctl');
      [].concat(control).forEach(function (n) { c.appendChild(n); });
      r.appendChild(c);
    }
    return r;
  }
  function btn(text, onClick, cls) {
    var b = el('button', 'btn' + (cls ? ' ' + cls : ''), text);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }

  function gameSection(form, opts) {
    var name = opts.name || 'this game', data = opts.data || {};
    var hasSolo = form.querySelector('[data-kg-solo-link]');
    var wrap = el('div', 'kgo-section kgo-game');
    wrap.appendChild(el('h3', null, 'This game'));
    function copyBtn() {
      var copy = btn('Copy link', function () {
        var url = soloUrl(true);
        var done = function () { copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy link'; }, 1200); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { prompt('Stand-alone link', url); });
        else prompt('Stand-alone link', url);
      });
      return copy;
    }
    if (hasSolo && !hasSolo.parentNode.querySelector('.kgo-copy')) {
      var c = copyBtn(); c.classList.add('kgo-copy');
      hasSolo.parentNode.insertBefore(c, hasSolo);
    }
    if (!hasSolo) {
      var open = el('a', 'btn', 'Open');
      open.setAttribute('data-kg-solo-link', '');
      open.href = soloUrl(true); open.target = '_blank'; open.rel = 'noopener';
      var copy = copyBtn();
      wrap.appendChild(row('Stand-alone game', 'Just ' + name + ', without the rest of Kibble.', [copy, open], 'kg-solo-row'));
      var full = el('a', 'btn', 'Open');
      full.setAttribute('data-kg-full-link', '');
      full.href = soloUrl(false);
      wrap.appendChild(row('Open in Kibble', 'With all the other games.', full, 'kg-full-row'));
    }
    if (data.prefixes && ls) {
      var game = opts.game;
      wrap.appendChild(row('Back up', 'Save your games, stats and settings to a file, or load them on another device.', [
        btn('Import', function () { importData(game, data.prefixes, name); }),
        btn('Export', function () { exportData(game, data.prefixes); })
      ]));
      if (data.stats && data.stats.length) {
        wrap.appendChild(row(data.statsLabel || 'Reset statistics', data.statsHint || 'Clear your wins, streaks and best times.', btn('Reset', function () {
          if (!confirm((data.statsConfirm || 'Reset your ' + name + ' statistics?') + ' This can\'t be undone.')) return;
          data.stats.forEach(function (k) {
            if (k.slice(-1) === '*') gameKeys([k.slice(0, -1).replace(/:$/, '')]).forEach(function (x) { ls.removeItem(x); });
            else ls.removeItem(k);
          });
          if (data.onReset) data.onReset(); else location.reload();
        }, 'kgo-danger')));
      }
    }
    // Rows the game's own dialog already had for the stand-alone link go in
    // this section too, so every game ends the same way.
    form.appendChild(wrap);
    var own = form.querySelectorAll('.kg-solo-row, .kg-full-row');
    Array.prototype.forEach.call(own, function (r) { if (!wrap.contains(r)) wrap.insertBefore(r, wrap.children[1]); });
    syncSection(form);
  }

  // "All games": sync across devices (sync.*.js). The hint and button follow
  // whether this device is syncing each time the panel opens.
  function syncSection(form) {
    var S = window.KibbleSync;
    if (!S || !S.available || form.querySelector('.kgo-sync')) return;
    var wrap = el('div', 'kgo-section kgo-sync');
    wrap.appendChild(el('h3', null, 'All games'));
    var go = btn('Set up', function () {
      var d = form.closest('dialog');
      if (d && d.open) d.close();
      S.open();
    });
    var r = row('Sync across devices', S.summary(), go);
    wrap.appendChild(r);
    form.appendChild(wrap);
    var refresh = function () {
      r.querySelector('small').textContent = S.summary();
      go.textContent = S.linked() ? 'Manage' : 'Set up';
    };
    refresh();
    // create() puts the form in its dialog just after this runs.
    setTimeout(function () {
      var dialog = form.closest('dialog');
      if (dialog) new MutationObserver(function () { if (dialog.open) refresh(); }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
    }, 0);
  }

  // ---- Building a panel from a list of rows ----

  function control(item, get, set) {
    var id = 'kgo' + (++uid);
    if (item.type === 'switch') {
      var c = el('input');
      c.type = 'checkbox'; c.setAttribute('role', 'switch'); c.id = id;
      c.addEventListener('change', function () { set(item.key, c.checked); });
      return { node: c, label: id, sync: function () { c.checked = !!get(item.key); } };
    }
    if (item.type === 'select') {
      var s = el('select', 'btn');
      s.id = id;
      item.choices.forEach(function (ch) { var o = el('option', null, ch[1]); o.value = String(ch[0]); s.appendChild(o); });
      s.addEventListener('change', function () {
        var ch = item.choices.filter(function (x) { return String(x[0]) === s.value; })[0];
        set(item.key, ch ? ch[0] : s.value);
      });
      return { node: s, label: id, sync: function () { s.value = String(get(item.key)); } };
    }
    if (item.type === 'seg' || item.type === 'swatch') {
      var g = el('div', item.type === 'seg' ? 'seg' : 'seg kgo-swatches');
      g.setAttribute('role', 'radiogroup');
      g.setAttribute('aria-label', item.label);
      var name = id;
      var radios = item.choices.map(function (ch) {
        var l = el('label'), r = el('input'), sp = el('span');
        r.type = 'radio'; r.name = name; r.value = String(ch[0]);
        if (item.type === 'swatch') { sp.style.background = ch[2]; sp.title = ch[1]; r.setAttribute('aria-label', ch[1]); }
        else sp.textContent = ch[1];
        r.addEventListener('change', function () { if (r.checked) set(item.key, ch[0]); });
        l.appendChild(r); l.appendChild(sp); g.appendChild(l);
        return r;
      });
      return { node: g, sync: function () { var v = String(get(item.key)); radios.forEach(function (r) { r.checked = r.value === v; }); } };
    }
    if (item.type === 'button') {
      var b = btn(item.text || item.label, function () { item.onClick && item.onClick(b); }, item.danger ? 'kgo-danger' : '');
      return { node: b, sync: function () {} };
    }
    return { node: null, sync: function () {} };
  }

  function addGear(head, title) {
    var top = head.querySelector('.kg-top');
    var icons = top.querySelector('.kg-icons');
    if (!icons) { icons = el('div', 'kg-icons'); top.appendChild(icons); }
    var b = el('button', 'kg-icon');
    b.type = 'button';
    b.setAttribute('data-kg-options', 'own');
    b.setAttribute('aria-label', title);
    b.setAttribute('title', title);
    b.setAttribute('aria-haspopup', 'dialog');
    b.innerHTML = GEAR;
    icons.appendChild(b);
    return b;
  }

  function create(o) {
    var defaults = o.defaults || {};
    // The game can hand over its own settings object and save function
    // (o.prefs, o.save), or let the panel keep them under o.prefsKey.
    var prefs = o.prefs;
    if (!prefs) {
      try { prefs = JSON.parse(ls && o.prefsKey && ls.getItem(o.prefsKey)) || {}; } catch (e) { prefs = {}; }
    }
    Object.keys(defaults).forEach(function (k) { if (!(k in prefs) || typeof prefs[k] !== typeof defaults[k]) prefs[k] = defaults[k]; });
    function save() {
      if (o.save) { o.save(prefs); return; }
      if (ls && o.prefsKey) try { ls.setItem(o.prefsKey, JSON.stringify(prefs)); } catch (e) { /* full */ }
    }
    var rows = [];
    function get(k) { return prefs[k]; }
    function set(k, v) {
      prefs[k] = v; save();
      if (o.onChange) o.onChange(k, v, prefs);
      refresh();
    }
    function refresh() {
      rows.forEach(function (r) {
        r.sync();
        if (r.item.when) r.row.hidden = !r.item.when(prefs);
      });
    }

    var title = o.title || 'Options';
    var d = el('dialog');
    d.id = o.id || 'dlg-options';
    var hid = d.id + '-title';
    d.setAttribute('aria-labelledby', hid);
    var form = el('form', 'dlg');
    form.method = 'dialog';
    var head = el('div', 'dlg-head');
    var h = el('h2', null, title); h.id = hid;
    var x = el('button', 'icon-btn kgo-x');
    x.type = 'submit'; x.value = 'close'; x.setAttribute('aria-label', 'Close'); x.innerHTML = CLOSE;
    head.appendChild(h); head.appendChild(x);
    form.appendChild(head);
    (o.sections || []).forEach(function (sec) {
      var wrap = el('div', 'kgo-section');
      if (sec.title) wrap.appendChild(el('h3', null, sec.title));
      sec.items.forEach(function (item) {
        var c = control(item, get, set);
        var r = row(item.label, item.hint, c.node);
        if (c.label) {
          // A whole switch row is its label, like the games' own dialogs.
          var l = el('label', r.className);
          while (r.firstChild) l.appendChild(r.firstChild);
          l.htmlFor = c.label; r = l;
        }
        if (item.key) r.setAttribute('data-key', item.key);
        wrap.appendChild(r);
        rows.push({ item: item, row: r, sync: c.sync });
      });
      form.appendChild(wrap);
    });
    gameSection(form, o);
    d.appendChild(form);
    document.body.appendChild(d);
    panel(d);

    var heads = document.querySelectorAll('.kg-head');
    var gears = Array.prototype.map.call(heads, function (hd) { return addGear(hd, title); });
    function open(from) {
      refresh();
      d._kgoAnchor = from || null;
      if (!d.open) d.showModal();
      d.focus({ preventScroll: true });
    }
    gears.forEach(function (g) { g.addEventListener('click', function () { if (d.open) d.close(); else open(g); }); });
    refresh();
    return { prefs: prefs, open: open, close: function () { if (d.open) d.close(); }, set: set, refresh: refresh, dialog: d, gears: gears, save: save };
  }

  function enhance(dialog, o) {
    if (!dialog) return;
    var form = dialog.querySelector('.dlg') || dialog;
    gameSection(form, o || {});
    panel(dialog);
  }

  window.KibbleOptions = { create: create, enhance: enhance, panel: panel, readImport: readImport, solo: solo };
})();
