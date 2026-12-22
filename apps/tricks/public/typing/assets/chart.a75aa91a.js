/* Small SVG line chart with a crosshair tooltip. One y-axis, thin lines. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';

  function el(name, attrs, parent) {
    var n = document.createElementNS(NS, name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  function niceMax(v) {
    var steps = [5, 10, 20, 25, 50, 100, 150, 200, 250];
    for (var i = 0; i < steps.length; i++) if (steps[i] * 4 >= v) return steps[i] * 4;
    return Math.ceil(v / 400) * 400;
  }

  // opts: { series: [{ cls, label, values }], marks: [numbers|0] (optional errors),
  //         xLabel(i), tip(i) -> html, height }
  function line(host, tip, opts) {
    host.textContent = '';
    var n = opts.series[0].values.length;
    if (!n) { host.innerHTML = '<p class="empty">Not enough data yet.</p>'; return; }
    var W = Math.max(300, Math.round(host.clientWidth || 640)), H = opts.height || (W < 500 ? 180 : 220), L = 34, R = 64, T = 12, B = 24;
    var max = 0;
    opts.series.forEach(function (s) { s.values.forEach(function (v) { if (v > max) max = v; }); });
    max = niceMax(max * 1.08);
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': opts.label || 'Chart' });
    var x = function (i) { return n === 1 ? L + (W - L - R) / 2 : L + (i / (n - 1)) * (W - L - R); };
    var y = function (v) { return T + (1 - v / max) * (H - T - B); };

    for (var g = 0; g <= 4; g++) {
      var gv = (max / 4) * g;
      el('line', { class: 'grid', x1: L, x2: W - R, y1: y(gv), y2: y(gv) }, svg);
      el('text', { class: 'axis', x: L - 6, y: y(gv) + 4, 'text-anchor': 'end' }, svg).textContent = Math.round(gv);
    }
    var ticks = Math.min(n, 8);
    for (var t = 0; t < ticks; t++) {
      var i = ticks === 1 ? 0 : Math.round((t / (ticks - 1)) * (n - 1));
      el('text', { class: 'axis', x: x(i), y: H - 6, 'text-anchor': 'middle' }, svg).textContent = opts.xLabel ? opts.xLabel(i) : i + 1;
    }

    // end labels: nudge apart so they never overlap
    var ends = opts.series.map(function (s) { return { s: s, y: y(s.values[n - 1]) + 4 }; }).sort(function (a, b) { return a.y - b.y; });
    for (var e = 1; e < ends.length; e++) if (ends[e].y - ends[e - 1].y < 13) ends[e].y = ends[e - 1].y + 13;
    opts.series.forEach(function (s, si) {
      var d = s.values.map(function (v, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); }).join(' ');
      if (si === 0 && n > 1) el('path', { class: 'area', d: d + ' L' + x(n - 1) + ' ' + y(0) + ' L' + x(0) + ' ' + y(0) + 'Z' }, svg);
      if (n === 1) el('circle', { class: 'dot', cx: x(0), cy: y(s.values[0]), r: 4, fill: 'var(--series-' + s.key + ')' }, svg);
      else el('path', { class: s.cls, d: d }, svg);
      if (opts.endLabels) {
        var ey = ends.filter(function (o) { return o.s === s; })[0].y;
        el('text', { class: 'end-label', x: x(n - 1) + 6, y: ey }, svg).textContent = Math.round(s.values[n - 1]) + ' ' + s.label;
      }
    });

    if (opts.marks) {
      opts.marks.forEach(function (m, i) {
        if (!m) return;
        el('circle', { class: 'err', cx: x(i), cy: T + 4, r: Math.min(4 + m, 8) }, svg);
      });
    }

    var cross = el('line', { class: 'cross', y1: T, y2: H - B, x1: -10, x2: -10, visibility: 'hidden' }, svg);
    var dots = opts.series.map(function (s) { return el('circle', { class: 'dot', r: 4, fill: 'var(--series-' + s.key + ')', visibility: 'hidden' }, svg); });
    var hit = el('rect', { x: L - 10, y: 0, width: W - L - R + 20, height: H, fill: 'transparent' }, svg);

    function show(evt) {
      var r = svg.getBoundingClientRect();
      var px = ((evt.touches ? evt.touches[0].clientX : evt.clientX) - r.left) / r.width * W;
      var i = Math.max(0, Math.min(n - 1, Math.round(n === 1 ? 0 : (px - L) / (W - L - R) * (n - 1))));
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
      opts.series.forEach(function (s, si) {
        dots[si].setAttribute('cx', x(i)); dots[si].setAttribute('cy', y(s.values[i])); dots[si].setAttribute('visibility', 'visible');
      });
      tip.innerHTML = opts.tip(i);
      tip.hidden = false;
      var hostR = host.parentNode.getBoundingClientRect();
      var left = r.left - hostR.left + x(i) / W * r.width;
      tip.style.left = Math.max(70, Math.min(hostR.width - 70, left)) + 'px';
      tip.style.top = (r.top - hostR.top + y(Math.max.apply(null, opts.series.map(function (s) { return s.values[i]; }))) / H * r.height) + 'px';
    }
    function hide() {
      tip.hidden = true; cross.setAttribute('visibility', 'hidden');
      dots.forEach(function (d) { d.setAttribute('visibility', 'hidden'); });
    }
    hit.addEventListener('mousemove', show);
    hit.addEventListener('touchstart', show, { passive: true });
    hit.addEventListener('touchmove', show, { passive: true });
    hit.addEventListener('mouseleave', hide);
    hit.addEventListener('touchend', function () { setTimeout(hide, 1200); });
    host.appendChild(svg);
  }

  window.TFChart = { line: line };
})();
