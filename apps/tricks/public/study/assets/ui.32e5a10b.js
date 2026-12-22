/* Small shared UI helpers: escaping, deck icons and colours, toasts, sounds, confetti, downloads. */
(function () {
  'use strict';
  var Store = window.StudyStore;

  var ICONS = {
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
    flask: '<path d="M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3"/><path d="M7.5 15h9"/>',
    grid: '<path d="M6 6l4 4M10 6l-4 4M14 8h4M6 16h4M8 14v4M14 15h4M14 18h4"/>',
    chat: '<path d="M4 5h16v10H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
    key: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h1M10 10h1M14 10h1M18 10h0M7 14h10"/>',
    wave: '<path d="M3 12h2M8 12h6M17 12h4"/><circle cx="6.5" cy="12" r=".6"/><circle cx="15.5" cy="12" r=".6"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
    cloud: '<path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4 4 0 0 1-.5 8.5z"/>',
    cards: '<rect x="3" y="6" width="13" height="15" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v12"/>'
  };
  var COLORS = ['violet', 'blue', 'teal', 'green', 'amber', 'coral', 'pink', 'slate'];

  function icon(name) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || ICONS.cards) + '</svg>'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  var toastTimer = 0;
  function toast(text, action) {
    var t = $('toast');
    t.innerHTML = '<span>' + esc(text) + '</span>' + (action ? '<button type="button">' + esc(action.label) + '</button>' : '');
    if (action) t.querySelector('button').onclick = function () { t.hidden = true; action.run(); };
    t.hidden = false;
    t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, action ? 6000 : 2600);
  }
  document.addEventListener('study:savefail', function () { toast('Your browser’s storage is full, so this wasn’t saved. Export a backup from Options.'); });

  var actx = null;
  function tone(good) {
    if (!Store.data.settings.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      var now = actx.currentTime;
      (good ? [660, 880] : [220, 180]).forEach(function (f, i) {
        var o = actx.createOscillator(), g = actx.createGain();
        o.type = good ? 'sine' : 'triangle'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, now + i * 0.09);
        g.gain.exponentialRampToValueAtTime(0.12, now + i * 0.09 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.22);
        o.connect(g).connect(actx.destination); o.start(now + i * 0.09); o.stop(now + i * 0.09 + 0.25);
      });
    } catch (e) { /* no audio */ }
  }

  function reduced() {
    return Store.data.settings.motion === 'reduce' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  // A burst of confetti from an element, made of plain divs (no canvas, no inline script).
  function confetti(host) {
    if (reduced() || !host) return;
    host.innerHTML = '';
    var cols = ['var(--accent)', 'var(--gold)', 'var(--good)', 'var(--easy)', 'var(--again)'];
    for (var i = 0; i < 36; i++) {
      var p = document.createElement('i');
      var a = Math.random() * Math.PI * 2, d = 80 + Math.random() * 140;
      p.style.setProperty('--x', Math.cos(a) * d + 'px');
      p.style.setProperty('--y', (Math.sin(a) * d - 60) + 'px');
      p.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
      p.style.background = cols[i % cols.length];
      p.style.animationDelay = (Math.random() * 0.08) + 's';
      host.appendChild(p);
    }
  }

  function download(name, text, type) {
    var blob = new Blob([text], { type: type || 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'deck'; }

  window.StudyUI = { icon: icon, esc: esc, $: $, plural: plural, toast: toast, tone: tone, confetti: confetti, reduced: reduced, download: download, slug: slug, COLORS: COLORS };
})();
