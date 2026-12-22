/* Kibble 1.3.0: bits shared by the games (Fetch, Letters, Sudoku, Nonograms,
 * Mines, Solitaire, Mahjong, 2048). Loaded as a classic script in each page's
 * <head>.
 *
 * ?solo on any game's URL hides the site bar and the Kibble header (adds
 * .kb-solo to <html> before first paint), for linking to just one game.
 *
 * Options menu: every game head (.kg-head .kg-top) gets an Options button
 * (gear) at the right end of its icons, opening a small menu with a link to
 * the stand-alone game (this page with ?solo, in a new tab) and a button that
 * copies that link. In ?solo mode the menu links back to the full Kibble page
 * instead. A game with its own settings dialog marks its gear button
 * data-kg-options="own" and is skipped; it puts the links in its dialog as
 * <a data-kg-solo-link> and <a data-kg-full-link>, whose hrefs are set here.
 *
 * It also scrolls the game switch so the current game shows on narrow
 * screens, and registers the offline service worker. No network requests of
 * its own. */
(function () {
  'use strict';

  var root = document.documentElement;
  var solo = /[?&]solo(=|&|$)/.test(location.search);
  if (solo) root.classList.add('kb-solo');

  // This page's address with ?solo added (on) or removed (off), keeping any
  // other query and the hash (Nonograms keeps its view in the hash).
  function soloUrl(on) {
    var u = new URL(location.href);
    u.searchParams.delete('solo');
    var q = u.searchParams.toString();
    q = on ? (q ? q + '&solo' : 'solo') : q;
    return u.origin + u.pathname + (q ? '?' + q : '') + u.hash;
  }

  var GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
  var OPEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  var BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10.5 12 4l8 6.5V20h-5.5v-5.5h-5V20H4z"/></svg>';
  var COPY = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>';

  var openMenu = null;

  function close(focusButton) {
    if (!openMenu) return;
    var m = openMenu;
    openMenu = null;
    m.menu.hidden = true;
    m.button.setAttribute('aria-expanded', 'false');
    if (focusButton) m.button.focus();
  }

  function item(tag, icon, label, small) {
    var n = document.createElement(tag);
    n.className = 'kg-menu-item';
    n.setAttribute('role', 'menuitem');
    n.innerHTML = icon + '<span><b></b><small></small></span>';
    n.querySelector('b').textContent = label;
    n.querySelector('small').textContent = small;
    return n;
  }

  function addOptions(top) {
    if (top.querySelector('[data-kg-options]')) return;
    var icons = top.querySelector('.kg-icons');
    if (!icons) {
      icons = document.createElement('div');
      icons.className = 'kg-icons';
      top.appendChild(icons);
    }
    var wrap = document.createElement('div');
    wrap.className = 'kg-options';
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'kg-icon';
    button.setAttribute('data-kg-options', '');
    button.setAttribute('aria-label', 'Options');
    button.setAttribute('title', 'Options');
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    button.innerHTML = GEAR;

    var menu = document.createElement('div');
    menu.className = 'kg-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Options');
    menu.hidden = true;

    var link = solo
      ? item('a', BACK, 'Open in Kibble', 'With all the other games')
      : item('a', OPEN, 'Stand-alone game', 'Just this game, in a new tab');
    if (!solo) { link.target = '_blank'; link.rel = 'noopener'; }
    var copy = item('button', COPY, 'Copy stand-alone link', 'To share or bookmark');
    copy.type = 'button';
    menu.appendChild(link);
    menu.appendChild(copy);

    var m = { button: button, menu: menu };
    button.addEventListener('click', function () {
      if (openMenu === m) { close(false); return; }
      close(false);
      link.href = soloUrl(!solo);
      copy.querySelector('b').textContent = 'Copy stand-alone link';
      menu.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      openMenu = m;
    });
    link.addEventListener('click', function () { close(false); });
    copy.addEventListener('click', function () {
      var url = soloUrl(true), label = copy.querySelector('b');
      var done = function () { label.textContent = 'Copied'; setTimeout(function () { close(false); }, 700); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, function () { window.prompt('Stand-alone link', url); close(false); });
      } else { window.prompt('Stand-alone link', url); close(false); }
    });
    menu.addEventListener('keydown', function (e) {
      var items = Array.prototype.slice.call(menu.querySelectorAll('.kg-menu-item'));
      var i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
      }
    });

    wrap.appendChild(button);
    wrap.appendChild(menu);
    icons.appendChild(wrap);
  }

  document.addEventListener('keydown', function (e) {
    if (openMenu && e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(true); }
  }, true);
  document.addEventListener('pointerdown', function (e) {
    if (openMenu && !openMenu.button.parentNode.contains(e.target)) close(false);
  });
  window.addEventListener('hashchange', function () { close(false); });

  document.addEventListener('DOMContentLoaded', function () {
    var sw = document.querySelector('.kb-switch'), cur = sw && sw.querySelector('[aria-current="page"]');
    if (cur && sw.scrollWidth > sw.clientWidth) sw.scrollLeft = cur.offsetLeft - sw.offsetLeft - (sw.clientWidth - cur.offsetWidth) / 2;

    Array.prototype.forEach.call(document.querySelectorAll('.kg-head .kg-top'), addOptions);

    // Games with their own settings dialog (Fetch) link from inside it:
    // a[data-kg-solo-link] goes to the stand-alone game, a[data-kg-full-link]
    // back to Kibble (the page shows whichever fits, see .kb-solo).
    var update = function () {
      Array.prototype.forEach.call(document.querySelectorAll('a[data-kg-solo-link]'), function (a) { a.href = soloUrl(true); });
      Array.prototype.forEach.call(document.querySelectorAll('a[data-kg-full-link]'), function (a) { a.href = soloUrl(false); });
    };
    update();
    window.addEventListener('hashchange', update);
  });

  var secure = location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].indexOf(location.hostname) >= 0;
  if (secure && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(function () { /* offline use just isn't available */ });
  }
})();
