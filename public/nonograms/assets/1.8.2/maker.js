// Nonograms puzzle maker: draw a picture (or turn a photo into one), check
// that it has exactly one answer, then play it or share it as a link.
//
// A shared puzzle travels in the address: #x/<code>, where code is
// base64url of [width, height, colour, ...cells as bits], then optionally
// "." and the name as base64url UTF-8. Nothing is sent anywhere.
// Made puzzles are kept in nonograms:made (newest first).
(function (root) {
  'use strict';

  var MIN = 5, MAX = 30, MADE = 'nonograms:made';
  var COLORS = ['#27303d', '#e04b3c', '#f39a2b', '#d9a521', '#45a84f', '#3b7dd8', '#8d5bd1', '#f28cb1', '#9a6334'];

  function b64url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64url(str) {
    var s = atob(str.replace(/-/g, '+').replace(/_/g, '/')), out = [];
    for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    return out;
  }
  function utf8(str) { return Array.prototype.map.call(unescape(encodeURIComponent(str)), function (c) { return c.charCodeAt(0); }); }
  function fromUtf8(bytes) { return decodeURIComponent(escape(String.fromCharCode.apply(null, bytes))); }

  // { w, h, cells: [0/1...], color: index, name } <-> code
  function encode(p) {
    var bytes = [p.w, p.h, p.color || 0], n = p.w * p.h;
    for (var i = 0; i < n; i += 8) {
      var b = 0;
      for (var k = 0; k < 8; k++) if (i + k < n && p.cells[i + k]) b |= 128 >> k;
      bytes.push(b);
    }
    var name = (p.name || '').trim().slice(0, 40);
    return b64url(bytes) + (name ? '.' + b64url(utf8(name)) : '');
  }
  function decode(code) {
    try {
      var parts = String(code).split('.'), bytes = unb64url(parts[0]), w = bytes[0], h = bytes[1];
      if (!(w >= MIN && w <= MAX && h >= MIN && h <= MAX) || bytes.length < 3 + Math.ceil(w * h / 8)) return null;
      var cells = [];
      for (var i = 0; i < w * h; i++) cells.push(bytes[3 + (i >> 3)] & (128 >> (i & 7)) ? 1 : 0);
      var name = parts[1] ? fromUtf8(unb64url(parts[1])).slice(0, 40) : '';
      return { w: w, h: h, cells: cells, color: Math.min(bytes[2] || 0, COLORS.length - 1), name: name };
    } catch (e) { return null; }
  }
  function rowsOf(p) {
    var rows = [];
    for (var r = 0; r < p.h; r++) {
      var s = '';
      for (var c = 0; c < p.w; c++) s += p.cells[r * p.w + c] ? '#' : '.';
      rows.push(s);
    }
    return rows;
  }
  // A short, stable id for saved progress: FNV-1a of the picture.
  function idOf(p) {
    var h = 2166136261, s = p.w + 'x' + p.h + ':' + p.cells.join('');
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return 'x-' + (h >>> 0).toString(36);
  }
  function toPuzzle(code) {
    var p = decode(code);
    if (!p || p.cells.indexOf(1) < 0) return null;
    return { id: idOf(p), name: p.name || 'Shared puzzle', custom: true, code: code, rows: rowsOf(p), colors: COLORS[p.color] === COLORS[0] ? null : COLORS[p.color] };
  }

  // Is there exactly one answer, and can line logic reach it?
  function verdict(p) {
    var N = typeof Nonogram !== "undefined" ? Nonogram : root.Nonogram;
    if (p.cells.indexOf(1) < 0) return { kind: 'empty', text: 'Draw a picture: tap or drag on the grid.' };
    var parsed = { w: p.w, h: p.h, cells: p.cells }, res = N.countSolutions(p.w, p.h, N.clues(parsed));
    if (res.count !== 1) return { kind: 'many', text: 'More than one picture fits these numbers. Add or move a few cells until there’s only one.' };
    if (res.lineOnly) return { kind: 'ok', text: 'One answer, solvable line by line. ' + (p.w * p.h <= 100 ? 'Easy.' : 'Medium.') };
    return { kind: 'ok', text: 'One answer, but it needs lookahead to solve. Hard.' };
  }

  function create(api) {
    var $ = function (s) { return document.querySelector(s); };
    var view = $('#make'), board = $('#mk-board'), made = api.read(MADE, []);
    var p = null, tool = 1, history = [], stroke = null, photo = null, checkTimer = 0;

    function fresh(w, h) { return { w: w, h: h, cells: new Array(w * h).fill(0), color: 0, name: '' }; }

    function show(code) {
      var loaded = code ? decode(code) : null;
      p = loaded || p || fresh(10, 10);
      history = []; photo = null;
      $('#mk-photo-row').hidden = true;
      $('#mk-w').value = p.w; $('#mk-h').value = p.h; $('#mk-name').value = p.name;
      draw(); renderMade();
    }

    function save(code) {
      var q = decode(code), id = idOf(q);
      made = made.filter(function (m) { var d = decode(m.code); return d && idOf(d) !== id; });
      made.unshift({ code: code, at: Date.now() });
      if (made.length > 60) made.length = 60;
      api.write(MADE, made);
    }

    // The grid reuses the play board's look: clues on top and left.
    function draw() {
      var cl = root.Nonogram.clues({ w: p.w, h: p.h, cells: p.cells });
      var maxRow = Math.max.apply(null, cl.rows.map(function (c) { return Math.max(1, c.length); }));
      var maxCol = Math.max.apply(null, cl.cols.map(function (c) { return Math.max(1, c.length); }));
      var availW = Math.min(innerWidth - 36, 720), availH = Math.max(300, innerHeight - 330);
      var cell = Math.floor(Math.min((availW - 8) / (p.w + maxRow * 0.62), (availH - 8) / (p.h + maxCol * 0.62)));
      cell = Math.max(11, Math.min(34, cell));
      board.style.setProperty('--cell', cell + 'px');
      board.style.setProperty('--w', p.w); board.style.setProperty('--h', p.h);
      board.style.setProperty('--row-clues', maxRow); board.style.setProperty('--col-clues', maxCol);
      board.style.setProperty('--fill', COLORS[p.color]);
      var html = '<div class="corner"></div><div class="col-clues">';
      cl.cols.forEach(function (c) { html += '<div class="clue col">' + (c.length ? c : [0]).map(function (n) { return '<span>' + n + '</span>'; }).join('') + '</div>'; });
      html += '</div><div class="row-clues">';
      cl.rows.forEach(function (c) { html += '<div class="clue row">' + (c.length ? c : [0]).map(function (n) { return '<span>' + n + '</span>'; }).join('') + '</div>'; });
      html += '</div><div class="cells">';
      for (var r = 0; r < p.h; r++) {
        html += '<div class="grow">';
        for (var c = 0; c < p.w; c++) {
          var i = r * p.w + c, cls = 'cell' + (p.cells[i] ? ' on' : '') + (c % 5 === 4 && c < p.w - 1 ? ' vr' : '') + (r % 5 === 4 && r < p.h - 1 ? ' hr' : '');
          html += '<div class="' + cls + '" data-i="' + i + '"></div>';
        }
        html += '</div>';
      }
      board.innerHTML = html + '</div>';
      document.querySelectorAll('#mk-colors [data-c]').forEach(function (b) { b.setAttribute('aria-checked', String(+b.dataset.c === p.color)); });
      document.querySelectorAll('#mk-tools [data-mk-tool]').forEach(function (b) { b.setAttribute('aria-checked', String(+b.dataset.mkTool === tool)); });
      $('#mk-undo').disabled = !history.length;
      $('#mk-status').textContent = 'Checking…';
      $('#mk-status').className = 'mk-status';
      clearTimeout(checkTimer);
      checkTimer = setTimeout(check, 250);
    }
    function check() {
      var v = verdict(p);
      $('#mk-status').textContent = v.text;
      $('#mk-status').className = 'mk-status ' + v.kind;
      $('#mk-play').disabled = $('#mk-share').disabled = v.kind !== 'ok';
    }
    function remember() { history.push(p.cells.slice()); if (history.length > 100) history.shift(); }

    // Drawing: tap or drag; a drag paints what the first cell became.
    function cellAt(x, y) {
      var el = document.elementFromPoint(x, y);
      el = el && el.closest && el.closest('.cell');
      return el && board.contains(el) ? +el.dataset.i : -1;
    }
    function paint(i) {
      if (i < 0 || p.cells[i] === stroke.v) return;
      p.cells[i] = stroke.v;
      board.querySelector('[data-i="' + i + '"]').classList.toggle('on', !!stroke.v);
    }
    board.addEventListener('pointerdown', function (e) {
      var i = cellAt(e.clientX, e.clientY);
      if (i < 0) return;
      e.preventDefault();
      remember();
      var v = e.button === 2 ? 0 : tool === 0 ? 0 : p.cells[i] ? 0 : 1;
      stroke = { v: v };
      board.setPointerCapture(e.pointerId);
      paint(i);
    });
    board.addEventListener('pointermove', function (e) { if (stroke) paint(cellAt(e.clientX, e.clientY)); });
    function end() { if (!stroke) return; stroke = null; draw(); }
    board.addEventListener('pointerup', end);
    board.addEventListener('pointercancel', end);
    board.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    function resize(w, h) {
      w = Math.max(MIN, Math.min(MAX, w | 0 || 10)); h = Math.max(MIN, Math.min(MAX, h | 0 || 10));
      if (w === p.w && h === p.h) return;
      var next = fresh(w, h);
      next.color = p.color; next.name = p.name;
      for (var r = 0; r < Math.min(h, p.h); r++) for (var c = 0; c < Math.min(w, p.w); c++) next.cells[r * w + c] = p.cells[r * p.w + c];
      p = next; history = [];
      $('#mk-w').value = w; $('#mk-h').value = h;
      if (photo) threshold(); else draw();
    }

    // Photo to puzzle: crop to the grid's shape, shrink, then cells darker
    // than the slider are filled.
    function loadPhoto(file) {
      if (!file || !/^image\//.test(file.type)) return;
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { remember(); photo = img; $('#mk-photo-row').hidden = false; $('#mk-threshold').value = 50; threshold(true); URL.revokeObjectURL(url); };
      img.onerror = function () { api.toast('That picture couldn’t be opened'); URL.revokeObjectURL(url); };
      img.src = url;
    }
    function threshold(auto) {
      if (!photo) return;
      var cv = document.createElement('canvas'), cx = cv.getContext('2d'), w = p.w, h = p.h;
      cv.width = w; cv.height = h;
      var scale = Math.max(w / photo.width, h / photo.height), sw = w / scale, sh = h / scale;
      cx.imageSmoothingQuality = 'high';
      cx.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) / 2, sw, sh, 0, 0, w, h);
      var data = cx.getImageData(0, 0, w, h).data, lum = [], k;
      for (k = 0; k < w * h; k++) lum.push(0.299 * data[k * 4] + 0.587 * data[k * 4 + 1] + 0.114 * data[k * 4 + 2] + (255 - data[k * 4 + 3]));
      if (auto) { // start at the median, so about half the cells are filled
        var sorted = lum.slice().sort(function (a, b) { return a - b; });
        $('#mk-threshold').value = Math.round(sorted[Math.floor(sorted.length * 0.45)] / 2.55);
      }
      var t = +$('#mk-threshold').value * 2.55, inv = $('#mk-invert').checked;
      for (k = 0; k < w * h; k++) p.cells[k] = (lum[k] < t) !== inv ? 1 : 0;
      draw();
    }

    function current() {
      p.name = $('#mk-name').value;
      return encode(p);
    }

    function renderMade() {
      var list = made.map(function (m) { var pz = toPuzzle(m.code); return pz ? { m: m, pz: pz } : null; }).filter(Boolean);
      $('#mk-made').innerHTML = list.length ? list.map(function (x) {
        var solved = api.solved(x.pz.id);
        return '<div class="tile mk-tile' + (solved ? ' is-done' : '') + '"><a class="mk-open" href="#x/' + x.m.code + '"><span class="thumb">' + api.thumb(x.pz.rows, null, true, x.pz) + '</span>' +
          '<span class="name">' + api.esc(x.pz.name) + '</span><span class="time">' + x.pz.rows[0].length + '×' + x.pz.rows.length + (solved ? ' · solved' : '') + '</span></a>' +
          '<span class="mk-acts"><a href="#make/' + x.m.code + '" title="Edit">Edit</a><button type="button" data-copy="' + x.m.code + '" title="Copy link">Link</button><button type="button" data-del="' + x.m.code + '" title="Remove from this list">Remove</button></span></div>';
      }).join('') : '<p class="muted">Puzzles you play or share from here are kept in this list, on this device.</p>';
    }
    function link(code) { return location.origin + location.pathname + '#x/' + code; }
    function copy(code) {
      var url = link(code);
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { navigator.share({ title: 'A Kibble nonogram', url: url }).catch(function () {}); return; }
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { api.toast('Link copied'); }, function () { prompt('Copy this link', url); });
      else prompt('Copy this link', url);
    }

    // Controls
    $('#mk-size').addEventListener('click', function () { resize(+$('#mk-w').value, +$('#mk-h').value); });
    ['#mk-w', '#mk-h'].forEach(function (s) { $(s).addEventListener('change', function () { resize(+$('#mk-w').value, +$('#mk-h').value); }); });
    document.querySelectorAll('#mk-tools [data-mk-tool]').forEach(function (b) { b.addEventListener('click', function () { tool = +b.dataset.mkTool; draw(); }); });
    document.querySelectorAll('#mk-colors [data-c]').forEach(function (b) { b.addEventListener('click', function () { p.color = +b.dataset.c; draw(); }); });
    $('#mk-undo').addEventListener('click', function () { var c = history.pop(); if (c && c.length === p.cells.length) { p.cells = c; draw(); } });
    $('#mk-clear').addEventListener('click', function () { remember(); p.cells = p.cells.map(function () { return 0; }); photo = null; $('#mk-photo-row').hidden = true; draw(); });
    $('#mk-invert-all').addEventListener('click', function () { remember(); p.cells = p.cells.map(function (v) { return v ? 0 : 1; }); draw(); });
    $('#mk-file').addEventListener('change', function () { loadPhoto(this.files[0]); this.value = ''; });
    $('#mk-threshold').addEventListener('input', function () { threshold(); });
    $('#mk-invert').addEventListener('change', function () { threshold(); });
    $('#mk-photo-done').addEventListener('click', function () { photo = null; $('#mk-photo-row').hidden = true; });
    $('#mk-play').addEventListener('click', function () { var code = current(); save(code); location.hash = 'x/' + code; });
    $('#mk-share').addEventListener('click', function () { var code = current(); save(code); renderMade(); copy(code); });
    $('#mk-made').addEventListener('click', function (e) {
      var c = e.target.closest('[data-copy]'), d = e.target.closest('[data-del]');
      if (c) copy(c.dataset.copy);
      if (d) { made = made.filter(function (m) { return m.code !== d.dataset.del; }); api.write(MADE, made); renderMade(); }
    });
    addEventListener('resize', function () { if (!view.hidden) draw(); });

    return {
      show: show,
      remember: function (code) { save(code); },
      edit: function () { return p; },
    };
  }

  root.NonogramMaker = { create: create, encode: encode, decode: decode, toPuzzle: toPuzzle, verdict: verdict, COLORS: COLORS };
  if (typeof module === 'object' && module.exports) module.exports = root.NonogramMaker;
})(typeof self !== 'undefined' ? self : this);
