/* Kibble sync 1.0.0: "Sync across devices", so your games, stats and
 * settings follow you between phone and computer. Loaded as a classic script
 * in each page's <head>, right after kibble.*.js and before the games, so it
 * sees every save.
 *
 * No accounts. Turning sync on makes a random 16-character code (80 bits,
 * shown as XXXX-XXXX-XXXX-XXXX); you type it, or open its link
 * (https://kibble.adrianlam.com/#sync=CODE, the code after the # never goes
 * to the server), on your other devices. The code is turned with HKDF into
 *   - an id, the only thing the server (src/routes/progress.js, /api/v1/progress/:id) sees;
 *   - an AES-256-GCM key that never leaves the browser.
 * Every save is compressed and encrypted here, so the server only stores
 * ciphertext it can't read.
 *
 * What syncs: every localStorage key of the games (fiveletters:*, 2048:*,
 * sudoku*, letters:*, nonograms:*, mines:*, solitaire:*, mahjong:*), not the
 * theme (mini:theme, a per-device choice), test keys or kibble:* (this
 * script's own state). Each key is merged on its own: the most recently
 * changed copy wins, using change times recorded here (localStorage.setItem
 * and removeItem are wrapped to note when a game key actually changes;
 * removals are kept as "deleted at" so a reset carries over too). The first
 * time a device joins a code, if both sides already have different saves for
 * the same key, you pick which side wins.
 *
 * When it syncs: on page load, when you come back to the tab, a few seconds
 * after a game saves, and when you leave the page. If a sync brings in new
 * saves for this page before you've touched it, the page reloads so the game
 * shows them; otherwise a small notice offers a reload.
 *
 * Nothing is sent anywhere unless sync is turned on. Public API:
 * window.KibbleSync = { linked(), summary(), open(), syncNow() } plus
 * _core (the pure parts, for the unit tests). */
(function () {
  'use strict';

  var W = typeof window !== 'undefined' ? window : globalThis;
  var cryptoApi = W.crypto;
  var STATE = 'kibble:sync', TIMES = 'kibble:sync:times';
  var API = '/api/v1/progress/';
  var ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: no I, L, O, U
  var TOMBSTONE_DAYS = 120;

  var ls = null;
  try { ls = W.localStorage; ls.getItem(STATE); } catch (e) { ls = null; }
  var proto = W.Storage && W.Storage.prototype;
  var rawSet = proto ? proto.setItem : null, rawRemove = proto ? proto.removeItem : null, rawClear = proto ? proto.clear : null;
  var rawGet = function (k) { return W.Storage.prototype.getItem.call(ls, k); };
  function put(k, v) { try { rawSet.call(ls, k, v); return true; } catch (e) { return false; } }
  function drop(k) { try { rawRemove.call(ls, k); } catch (e) { /* ignore */ } }

  // ---- The pure parts (unit-tested in tests/sync.test.js) ----

  function tracked(k) {
    return typeof k === 'string' && k.indexOf('kibble:') !== 0 && k !== 'mini:theme' && !/:test$/.test(k);
  }

  function newCode() {
    var b = cryptoApi.getRandomValues(new Uint8Array(16)), s = '';
    for (var i = 0; i < 16; i++) s += ALPHA[b[i] & 31];
    return s;
  }
  // Takes what someone typed or pasted (a code with or without dashes, lower
  // case, O for 0, I or L for 1, or a whole sync link) and gives the code, or
  // null.
  function cleanCode(s) {
    s = String(s == null ? '' : s);
    var m = /sync=([0-9A-Za-z-]+)/.exec(s);
    if (m) s = m[1];
    s = s.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    return /^[0-9A-HJKMNP-TV-Z]{16}$/.test(s) ? s : null;
  }
  function showCode(c) { return c.match(/.{4}/g).join('-'); }

  function enc(s) { return new TextEncoder().encode(s); }
  function b64url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64url(s) {
    var bin = atob(s.replace(/-/g, '+').replace(/_/g, '/')), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  var SALT = 'kibble-sync-v1';
  function derive(code) {
    var subtle = cryptoApi.subtle, salt = enc(SALT);
    return subtle.importKey('raw', enc(code), 'HKDF', false, ['deriveBits', 'deriveKey']).then(function (base) {
      return Promise.all([
        subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt, info: enc('id') }, base, 256),
        subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: salt, info: enc('key') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
      ]);
    }).then(function (r) { return { id: b64url(new Uint8Array(r[0])), key: r[1] }; });
  }

  function through(bytes, stream) {
    return new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  // {v, data, times} -> {iv, ct}. The first byte of the plaintext says
  // whether the JSON after it is deflated (1) or not (0).
  function pack(obj, key) {
    var raw = enc(JSON.stringify(obj));
    var squeezed = W.CompressionStream ? through(raw, new W.CompressionStream('deflate-raw')) : Promise.resolve(null);
    return squeezed.then(function (z) {
      var body = z || raw, pt = new Uint8Array(body.length + 1);
      pt[0] = z ? 1 : 0; pt.set(body, 1);
      var iv = cryptoApi.getRandomValues(new Uint8Array(12));
      return cryptoApi.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: enc(SALT) }, key, pt).then(function (ct) {
        return { iv: b64url(iv), ct: b64url(new Uint8Array(ct)) };
      });
    });
  }
  function unpack(box, key) {
    return cryptoApi.subtle.decrypt({ name: 'AES-GCM', iv: unb64url(box.iv), additionalData: enc(SALT) }, key, unb64url(box.ct)).then(function (pt) {
      pt = new Uint8Array(pt);
      var body = pt.subarray(1);
      if (pt[0] === 1) {
        if (!W.DecompressionStream) throw new Error('old-browser');
        return through(body, new W.DecompressionStream('deflate-raw'));
      }
      return body;
    }).then(function (bytes) {
      var o = JSON.parse(new TextDecoder().decode(bytes));
      if (!o || o.v !== 1 || typeof o.data !== 'object' || typeof o.times !== 'object') throw new Error('bad-save');
      return o;
    });
  }

  // Merges two {data, times} snapshots key by key. times[k] is when k last
  // changed (ms); a key in times but not in data was deleted then. prefer
  // ('local' or 'remote') settles keys both sides have with different values,
  // whatever their times say (used once, when a device joins); keys only one
  // side has are always kept. Returns the merged snapshot,
  // the keys this device must change, and whether the server copy is behind.
  function merge(local, remote, prefer, now) {
    var keys = {}, data = {}, times = {}, changed = [], push = false;
    var cutoff = (now || Date.now()) - TOMBSTONE_DAYS * 864e5;
    [local.data, local.times, remote.data, remote.times].forEach(function (o) { Object.keys(o || {}).forEach(function (k) { if (tracked(k)) keys[k] = 1; }); });
    Object.keys(keys).sort().forEach(function (k) {
      var has = Object.prototype.hasOwnProperty;
      var lv = has.call(local.data, k) ? local.data[k] : undefined, rv = has.call(remote.data, k) ? remote.data[k] : undefined;
      var lt = +(local.times[k]) || 0, rt = +(remote.times[k]) || 0;
      var v, t;
      if (lv === rv) { v = lv; t = Math.max(lt, rt); }
      else {
        var clash = lv !== undefined && rv !== undefined;
        var remoteWins = clash && prefer === 'remote' ? true : clash && prefer === 'local' ? false : rt > lt;
        if (remoteWins) { v = rv; t = rt; changed.push(k); }
        else { v = lv; t = clash && prefer === 'local' ? Math.max(lt, rt + 1) : lt; push = true; }
      }
      if (v === undefined) {
        if (t > cutoff) times[k] = t; // remember the deletion for a while
      } else { data[k] = v; times[k] = t; }
    });
    return { data: data, times: times, changed: changed, push: push };
  }

  // Keys whose values differ on both sides: the join question is only asked
  // when there are some.
  function clashes(local, remote) {
    return Object.keys(local.data).filter(function (k) {
      return tracked(k) && Object.prototype.hasOwnProperty.call(remote.data, k) && remote.data[k] !== local.data[k];
    });
  }

  var core = { tracked: tracked, newCode: newCode, cleanCode: cleanCode, showCode: showCode, derive: derive, pack: pack, unpack: unpack, merge: merge, clashes: clashes };

  if (!ls || !rawSet || !cryptoApi || !cryptoApi.subtle || typeof document === 'undefined') {
    W.KibbleSync = { linked: function () { return false; }, summary: function () { return 'Not available in this browser.'; }, open: function () {}, syncNow: function () {}, available: false, _core: core };
    return;
  }

  // ---- This device's state ----

  function readJson(k, fallback) {
    try { var v = JSON.parse(ls.getItem(k)); return v && typeof v === 'object' ? v : fallback; } catch (e) { return fallback; }
  }
  // {code, rev, changed (ms of the last local change), pushed (ms the last
  // pushed snapshot was taken), at (ms of the last good sync), error}
  function state() { return readJson(STATE, null); }
  function saveState(s) { if (s) put(STATE, JSON.stringify(s)); else drop(STATE); }
  function times() { return readJson(TIMES, {}); }

  var lastInput = 0, firstSyncDone = false;
  ['pointerdown', 'keydown'].forEach(function (t) { W.addEventListener(t, function () { lastInput = Date.now(); }, true); });

  // Note a change to a game key. Before the first sync of this page load has
  // finished, and before any tap or key press, changes are the games setting
  // themselves up (a fresh board on a device that never played), so they
  // keep their old date (or 1, as old as can be, for a new key) and lose to a
  // real save from another device.
  function stamp(keys) {
    var t = times(), now = Date.now(), s = state();
    var setup = s && !firstSyncDone && !lastInput;
    keys.forEach(function (k) { t[k] = setup ? (+t[k] || 1) : now; });
    put(TIMES, JSON.stringify(t));
    if (s) { s.changed = now; saveState(s); schedule(); }
  }

  proto.setItem = function (k, v) {
    if (this !== ls || !tracked(String(k))) return rawSet.apply(this, arguments);
    k = String(k);
    var before = rawGet(k);
    var r = rawSet.apply(this, arguments);
    if (before !== String(v)) stamp([k]);
    return r;
  };
  proto.removeItem = function (k) {
    if (this !== ls || !tracked(String(k))) return rawRemove.apply(this, arguments);
    var had = rawGet(String(k)) !== null;
    var r = rawRemove.apply(this, arguments);
    if (had) stamp([String(k)]);
    return r;
  };
  proto.clear = function () {
    if (this !== ls) return rawClear.apply(this, arguments);
    var keys = allKeys();
    var r = rawClear.apply(this, arguments);
    if (keys.length) stamp(keys);
    return r;
  };
  function allKeys() {
    var out = [];
    for (var i = 0; i < ls.length; i++) { var k = ls.key(i); if (tracked(k)) out.push(k); }
    return out;
  }
  function snapshot() {
    var data = {}, t = times(), tt = {};
    allKeys().forEach(function (k) { data[k] = rawGet(k); });
    Object.keys(t).forEach(function (k) { if (tracked(k)) tt[k] = t[k]; });
    return { v: 1, data: data, times: tt };
  }
  function apply(m) {
    m.changed.forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(m.data, k)) put(k, m.data[k]); else drop(k);
    });
    put(TIMES, JSON.stringify(m.times));
  }

  // ---- Talking to the server ----

  var keyCache = {};
  function keysFor(code) { return keyCache[code] || (keyCache[code] = derive(code)); }

  function call(method, id, body, extra) {
    var opts = { method: method, credentials: 'same-origin', cache: 'no-store', headers: {} };
    if (body) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
    if (extra && extra.keepalive && opts.body && opts.body.length < 60000) opts.keepalive = true;
    var q = extra && extra.rev != null ? '?rev=' + extra.rev : '';
    return fetch(API + id + q, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (j) { j.status = res.status; return j; });
    });
  }
  function problem(r) {
    if (r.status === 503) return 'not-configured';
    if (r.status === 429) return 'slow-down';
    if (r.status === 413) return 'too-large';
    if (r.status === 404) return 'gone';
    if (r.status === 507) return 'full';
    return 'server';
  }

  var running = null, again = false, timer = null, notify = null;

  // One full round: pull, merge, push if the server is behind. Resolves to
  // the keys changed on this device.
  function syncOnce(opts) {
    var s = state();
    if (!s) return Promise.resolve([]);
    var code = s.code, rev = s.rev || 0;
    return keysFor(code).then(function (k) {
      return call('GET', k.id, null, { rev: rev }).then(function (r) {
        if (r.status !== 200) throw new Error(problem(r));
        var dirty = (s.changed || 0) > (s.pushed || 0);
        if (r.same && !dirty) return { changed: [], k: k, rev: r.rev };
        var t0 = Date.now(), mine = snapshot();
        var step = r.same ? Promise.resolve({ data: mine.data, times: mine.times, changed: [], push: true })
          : unpack(r, k.key).catch(function (e) { throw new Error(e && e.message === 'old-browser' ? 'old-browser' : 'bad-save'); })
            .then(function (theirs) { return merge(mine, theirs, opts && opts.prefer, Date.now()); });
        return step.then(function (m) {
          apply(m);
          if (!m.push && !dirty) return { changed: m.changed, k: k, rev: r.rev };
          return pack({ v: 1, data: m.data, times: m.times }, k.key).then(function (box) {
            return call('PUT', k.id, { rev: r.rev, iv: box.iv, ct: box.ct });
          }).then(function (p) {
            if (p.status === 409) return { conflict: true, changed: m.changed };
            if (p.status !== 200 && p.status !== 201) throw new Error(problem(p));
            return { changed: m.changed, k: k, rev: p.rev, pushedAt: t0 };
          });
        });
      });
    }).then(function (res) {
      var cur = state();
      if (!cur || cur.code !== code) return res.changed;
      if (res.conflict) {
        // Another device saved first: pull its copy, merge and try again.
        var depth = (opts && opts.depth) || 0;
        if (depth >= 3) throw new Error('server');
        cur.rev = -1; saveState(cur);
        return syncOnce({ prefer: opts && opts.prefer, depth: depth + 1 }).then(function (more) { return res.changed.concat(more); }); }
      cur.rev = res.rev; cur.at = Date.now(); cur.error = null;
      if (res.pushedAt) cur.pushed = res.pushedAt;
      saveState(cur);
      return res.changed;
    });
  }

  function syncNow(opts) {
    if (!state()) return Promise.resolve([]);
    if (running) { again = true; return running; }
    clearTimeout(timer); timer = null;
    var from = Date.now();
    running = syncOnce(opts).then(function (changed) {
      afterChange(changed, from, opts && opts.auto);
      return changed;
    }, function (e) {
      var cur = state(), why = e && e.message;
      if (!MESSAGES[why]) why = 'offline'; // fetch itself failed
      if (why === 'gone') { saveState(null); toast(MESSAGES.gone); }
      else if (cur) { cur.error = why; saveState(cur); }
      throw new Error(why);
    }).finally(function () {
      running = null; firstSyncDone = true;
      if (notify) notify();
      if (again) { again = false; schedule(); }
    });
    return running;
  }

  function schedule() {
    if (timer || !state()) return;
    var s = state(), wait = Math.max(4000, (s.at || 0) + 10000 - Date.now());
    timer = setTimeout(function () { timer = null; syncNow().catch(function () {}); }, wait);
  }

  // Leaving the page: send what changed straight away (no pull; a clash is
  // sorted out on the next sync).
  var flushing = false;
  function flush() {
    var s = state();
    if (!s || running || flushing || !s.rev || (s.changed || 0) <= (s.pushed || 0)) return;
    clearTimeout(timer); timer = null;
    flushing = true;
    var t0 = Date.now();
    keysFor(s.code).then(function (k) {
      return pack(snapshot(), k.key).then(function (box) {
        return call('PUT', k.id, { rev: s.rev, iv: box.iv, ct: box.ct }, { keepalive: true });
      });
    }).then(function (p) {
      var cur = state();
      if (p.status === 200 && cur && cur.code === s.code) { cur.rev = p.rev; cur.pushed = t0; cur.at = Date.now(); saveState(cur); }
    }).catch(function () {}).finally(function () { flushing = false; });
  }

  // ---- New saves from another device ----

  function afterChange(changed, from, auto) {
    if (!changed.length) return;
    // A sync on page load or on coming back to the tab, and nobody has
    // touched the page since: show the new saves by reloading (at most once
    // every 30 seconds, in case something keeps changing). Syncs after a move
    // never reload mid-game; they offer a reload instead.
    if (auto && lastInput < from) {
      var n = 0;
      try { n = +sessionStorage.getItem('kibble:sync:reloads') || 0; } catch (e) { /* ignore */ }
      var recent = n && Date.now() - n < 30000;
      if (!recent) {
        try { sessionStorage.setItem('kibble:sync:reloads', String(Date.now())); } catch (e) { /* ignore */ }
        location.reload();
        return;
      }
    }
    toast('Updated with saves from your other device.', 'Reload', function () { location.reload(); });
  }

  function toast(text, action, onAction) {
    var show = function () {
      var old = document.querySelector('.kbs-toast');
      if (old) old.remove();
      var t = el('div', 'kbs-toast');
      t.setAttribute('role', 'status');
      t.appendChild(el('span', null, text));
      if (action) { var b = el('button', 'btn', action); b.type = 'button'; b.addEventListener('click', onAction); t.appendChild(b); }
      var x = el('button', 'kbs-toast-x');
      x.type = 'button'; x.setAttribute('aria-label', 'Dismiss'); x.innerHTML = CLOSE;
      x.addEventListener('click', function () { t.remove(); });
      t.appendChild(x);
      document.body.appendChild(t);
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  }

  // ---- The dialog ----

  var CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function btn(text, onClick, cls) {
    var b = el('button', 'btn' + (cls ? ' ' + cls : ''), text);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function row(label, hint, controls) {
    var r = el('div', 'setting');
    var t = el('span');
    t.appendChild(el('b', null, label));
    if (hint) t.appendChild(el('small', null, hint));
    r.appendChild(t);
    if (controls) {
      var c = el('span', 'kgo-ctl');
      [].concat(controls).forEach(function (n) { c.appendChild(n); });
      r.appendChild(c);
    }
    return r;
  }
  function copy(text, b, label) {
    var done = function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = label; }, 1200); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { prompt(label, text); });
    else prompt(label, text);
  }
  function linkFor(code) { return location.origin + '/#sync=' + showCode(code); }

  var MESSAGES = {
    'not-configured': "Sync isn't switched on for Kibble yet. Try again later.",
    'slow-down': 'Too many syncs in a row. It will try again in a minute.',
    'too-large': 'Your saves are too big to sync.',
    gone: 'That sync code was deleted, so sync is off on this device.',
    full: "Kibble can't take any more new sync codes right now. Try again later.",
    server: "Kibble's sync server had a problem. It will try again.",
    offline: "Couldn't reach Kibble. It will try again when you're online.",
    'old-browser': 'This browser is too old to read your synced saves.',
    'bad-save': "That code didn't open the synced saves. Check it and try again."
  };

  function ago(ms) {
    var s = Math.round((Date.now() - ms) / 1000);
    if (s < 45) return 'just now';
    var m = Math.round(s / 60);
    if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago');
    var h = Math.round(m / 60);
    if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago');
    var d = Math.round(h / 24);
    return d + (d === 1 ? ' day ago' : ' days ago');
  }
  function summary() {
    var s = state();
    if (!s) return 'Keep your games, stats and settings the same on all your devices.';
    if (s.error) return MESSAGES[s.error] || MESSAGES.server;
    return s.at ? 'On. Last synced ' + ago(s.at) + '.' : 'On.';
  }

  var dlg = null, body = null, view = { join: null, busy: false, msg: null };

  function build() {
    dlg = el('dialog', 'kbs');
    dlg.id = 'dlg-sync';
    dlg.setAttribute('aria-labelledby', 'dlg-sync-title');
    var form = el('form', 'dlg');
    form.method = 'dialog';
    form.addEventListener('submit', function (e) { if (e.submitter && e.submitter.value === 'close') return; e.preventDefault(); });
    var head = el('div', 'dlg-head');
    var h = el('h2', null, 'Sync across devices'); h.id = 'dlg-sync-title';
    var x = el('button', 'icon-btn kgo-x');
    x.type = 'submit'; x.value = 'close'; x.setAttribute('aria-label', 'Close'); x.innerHTML = CLOSE;
    head.appendChild(h); head.appendChild(x);
    form.appendChild(head);
    body = el('div', 'kbs-body');
    form.appendChild(body);
    dlg.appendChild(form);
    document.body.appendChild(dlg);
    if (W.KibbleOptions && W.KibbleOptions.panel) W.KibbleOptions.panel(dlg);
    else dlg.classList.add('kbs-plain');
    dlg.addEventListener('close', function () { view.join = null; view.msg = null; });
  }

  function section(title) {
    var s = el('div', 'kgo-section');
    if (title) s.appendChild(el('h3', null, title));
    body.appendChild(s);
    return s;
  }
  function note(parent, text, cls) { var p = el('p', 'kbs-note' + (cls ? ' ' + cls : ''), text); parent.appendChild(p); return p; }

  function render() {
    if (!dlg) return;
    body.textContent = '';
    var s = state();
    if (view.msg) note(section(), view.msg.text, view.msg.bad ? 'kbs-bad' : 'kbs-good');

    if (view.join && view.join.clash) {
      var q = section('Both have saves');
      note(q, 'This device and your synced saves both have progress in some of the same games (' + view.join.clash + '). Which should Kibble keep for those?');
      var choice = el('div', 'kbs-choices');
      choice.appendChild(btn('Use the synced saves', function () { join(view.join.code, 'remote'); }, 'kbs-primary'));
      choice.appendChild(btn("Keep this device's", function () { join(view.join.code, 'local'); }));
      q.appendChild(choice);
      note(q, 'Games only one side has are kept either way.', 'kbs-small');
      return;
    }

    if (!s) {
      var a = section();
      note(a, 'Keep your games, stats and settings the same on your phone, tablet and computer. No account needed: turn it on here, then enter the code on your other devices.');
      var start = btn('Turn on sync', function () { create(); }, 'kbs-primary');
      start.disabled = view.busy;
      a.appendChild(row('New sync code', 'Start here on the device with the progress you want to keep.', start));

      var j = section('Have a code?');
      var wrap = el('div', 'kbs-join');
      var input = el('input', 'kbs-input');
      input.type = 'text'; input.autocomplete = 'off'; input.spellcheck = false; input.setAttribute('autocapitalize', 'characters');
      input.placeholder = 'XXXX-XXXX-XXXX-XXXX'; input.setAttribute('aria-label', 'Sync code');
      input.maxLength = 120;
      if (view.join && view.join.prefill) input.value = showCode(view.join.prefill);
      var go = btn('Join', function () {
        var c = cleanCode(input.value);
        if (!c) { view.msg = { text: "That doesn't look like a sync code. It has 16 letters and numbers.", bad: true }; render(); return; }
        join(c, null);
      }, 'kbs-primary');
      go.disabled = view.busy;
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
      wrap.appendChild(input); wrap.appendChild(go);
      j.appendChild(wrap);
      note(j, 'From the Sync across devices panel on your other device.', 'kbs-small');
      return;
    }

    var c = section('Your sync code');
    var code = el('div', 'kbs-code', showCode(s.code));
    c.appendChild(code);
    var copies = el('div', 'kbs-choices');
    var cc = btn('Copy code', function () { copy(showCode(s.code), cc, 'Copy code'); });
    var cl = btn('Copy link', function () { copy(linkFor(s.code), cl, 'Copy link'); });
    copies.appendChild(cc); copies.appendChild(cl);
    c.appendChild(copies);
    note(c, 'Enter this code, or open the link, on your other devices. Keep it private: anyone with it can see and change your saves.', 'kbs-small');

    var st = section('This device');
    var now = btn(running ? 'Syncing…' : 'Sync now', function () {
      view.msg = null;
      syncNow().then(function () { render(); }, function (e) { failed(e); });
      render();
    });
    now.disabled = !!running;
    st.appendChild(row('Status', summary(), now));
    st.appendChild(row('Stop syncing here', 'Keeps this device\'s saves as they are. Your other devices keep syncing.', btn('Stop', function () {
      if (!confirm('Stop syncing on this device? You can join again with the code.')) return;
      saveState(null); view.msg = { text: 'Sync is off on this device.' }; render();
    })));
    st.appendChild(row('Delete synced copy', 'Removes your saves from Kibble\'s server and turns sync off everywhere. Saves on each device stay.', btn('Delete', function () {
      if (!confirm('Delete your synced saves from the server? Every device stops syncing. Saves on each device stay.')) return;
      var code0 = s.code;
      keysFor(code0).then(function (k) { return call('DELETE', k.id); }).then(function (r) {
        if (r.status !== 200) throw new Error(problem(r));
        saveState(null); view.msg = { text: 'Deleted. Sync is off.' }; render();
      }).catch(failed);
    }, 'kgo-danger')));
  }

  function failed(e) {
    var why = (e && e.message) || 'server';
    if (why === 'gone') saveState(null);
    view.busy = false;
    view.msg = { text: MESSAGES[why] || MESSAGES.server, bad: true };
    render();
  }

  function create() {
    view.busy = true; view.msg = null; render();
    var code = newCode(), t = times(), now = Date.now();
    // Date the saves this device already has, so they count as real progress.
    allKeys().forEach(function (k) { if (!(+t[k] > 1)) t[k] = now; });
    put(TIMES, JSON.stringify(t));
    keysFor(code).then(function (k) {
      return pack(snapshot(), k.key).then(function (box) { return call('PUT', k.id, { rev: 0, iv: box.iv, ct: box.ct }); });
    }).then(function (r) {
      if (r.status !== 201) throw new Error(r.status === 409 ? 'server' : problem(r));
      saveState({ code: code, rev: r.rev, at: Date.now(), pushed: now, changed: now, error: null });
      firstSyncDone = true;
      view.busy = false; view.msg = { text: 'Sync is on. Now enter the code below on your other device.' };
      render();
    }).catch(failed);
  }

  function join(code, prefer) {
    view.busy = true; view.msg = null; render();
    keysFor(code).then(function (k) {
      return call('GET', k.id).then(function (r) {
        if (r.status === 404) throw new Error('bad-code');
        if (r.status !== 200) throw new Error(problem(r));
        return unpack(r, k.key).catch(function () { throw new Error('bad-save'); });
      });
    }).then(function (theirs) {
      var mine = snapshot(), clash = clashes(mine, theirs);
      if (clash.length && !prefer) {
        var games = {};
        clash.forEach(function (k) { games[gameName(k)] = 1; });
        view.busy = false; view.join = { code: code, clash: Object.keys(games).join(', ') };
        render();
        return null;
      }
      saveState({ code: code, rev: 0, at: 0, pushed: 0, changed: Date.now(), error: null });
      return syncNow({ prefer: prefer }).then(function () {
        view.busy = false; view.join = null;
        view.msg = { text: 'Sync is on. Your saves are up to date.' };
        render();
        setTimeout(function () { location.reload(); }, 900);
      });
    }).catch(function (e) {
      if (e && e.message === 'bad-code') { view.busy = false; view.msg = { text: "There's no synced saves for that code. Check it and try again.", bad: true }; render(); return; }
      if (state() && state().code === code && !state().at) saveState(null);
      failed(e);
    });
  }

  function gameName(k) {
    var p = k.split(':')[0];
    return { fiveletters: 'Fetch', letters: 'Letters', sudoku: 'Sudoku', nonograms: 'Nonograms', mines: 'Mines', solitaire: 'Solitaire', mahjong: 'Mahjong', '2048': '2048' }[p] || p;
  }

  function open(opts) {
    if (!dlg) build();
    if (opts && opts.prefill && !state()) view.join = { prefill: opts.prefill };
    render();
    if (!dlg.open) dlg.showModal();
    dlg.focus({ preventScroll: true });
  }
  notify = function () { if (dlg && dlg.open) render(); };

  // ---- Starting up ----

  // A sync link (#sync=CODE): take the code out of the address before any
  // game reads the hash, then offer to join once the page is ready.
  var linkCode = null;
  var hm = /(^#|&)sync=([0-9A-Za-z-]+)/.exec(location.hash);
  if (hm) {
    linkCode = cleanCode(hm[2]);
    var rest = location.hash.replace(/(^#|&)sync=[0-9A-Za-z-]+/, '$1').replace(/^#&/, '#');
    try { history.replaceState(history.state, '', location.pathname + location.search + (rest === '#' ? '' : rest)); } catch (e) { /* ignore */ }
  }

  W.KibbleSync = {
    available: true,
    linked: function () { return !!state(); },
    summary: summary,
    open: open,
    syncNow: function () { return syncNow().catch(function () {}); },
    _core: core
  };

  document.addEventListener('DOMContentLoaded', function () {
    if (linkCode) {
      var s = state();
      if (s && s.code === linkCode) toast('This device is already syncing with that code.');
      else open({ prefill: linkCode });
    }
  });

  if (state()) syncNow({ auto: true }).catch(function () {});
  else firstSyncDone = true;

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { flush(); return; }
    var s = state();
    if (s && Date.now() - (s.at || 0) > 20000) syncNow({ auto: true }).catch(function () {});
  });
  W.addEventListener('pagehide', flush);
  // Another tab turned sync on or off: show it if the panel is open.
  W.addEventListener('storage', function (e) { if (e.key === STATE && notify) notify(); });
})();
