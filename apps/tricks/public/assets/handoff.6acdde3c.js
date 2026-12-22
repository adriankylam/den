/* Move saved data from the old Cramble and Typefall sites into Tricks.

   Browsers keep each site's localStorage apart, so the old sites (cram.* and
   type.adrianlam.com) open /study/#/import or /typing/#/import in a new tab
   and hand the data over with postMessage. Nothing goes through a server.

     this page  -> opener   { type: 'tricks-handoff-ready', key }
     opener     -> this page { type: 'tricks-handoff', key, data }   (data: the raw localStorage string)
     this page  -> opener   { type: 'tricks-handoff-done' or 'tricks-handoff-kept', key }

   Messages are only accepted from the old site's exact origin, from the window
   that opened this tab, for this part's own storage key. If this browser
   already has Study or Typing data here, it asks before replacing it. */
(function () {
  'use strict';
  var PARTS = {
    study: {
      path: '/study/', name: 'Study', from: 'Cramble', origin: 'https://cram.adrianlam.com', key: 'cramble:v1',
      has: function (d) { return !!d && (Object.keys(d.cards || {}).length > 0 || (d.decks || []).length > 0 || Object.keys(d.days || {}).length > 0); },
      ok: function (d) { return !!d && typeof d === 'object' && typeof d.cards === 'object' && typeof d.settings === 'object'; }
    },
    typing: {
      path: '/typing/', name: 'Typing', from: 'Typefall', origin: 'https://type.adrianlam.com', key: 'typefall:v1',
      has: function (d) { return !!d && ((d.results || []).length > 0 || ((d.survival || {}).games || 0) > 0 || Object.keys(d.learn || {}).length > 0); },
      ok: function (d) { return !!d && typeof d === 'object' && (Array.isArray(d.results) || typeof d.settings === 'object'); }
    }
  };
  var id = location.pathname.indexOf('/typing/') === 0 ? 'typing' : location.pathname.indexOf('/study/') === 0 ? 'study' : null;
  if (!id) return;
  var part = PARTS[id];
  // After a move the page reloads (so the app can't save its old copy over the
  // new data) and says so once.
  var DONE = 'tricks-handoff:' + id;
  var done = null;
  try { done = sessionStorage.getItem(DONE); sessionStorage.removeItem(DONE); } catch (e) { /* no session storage */ }
  if (!done && location.hash !== '#/import') return;
  var MAX = 4.5 * 1024 * 1024; // localStorage holds about 5 MB per site

  function parse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }

  var dialog = el('dialog', 'handoff');
  dialog.setAttribute('aria-labelledby', 'handoff-title');
  var title = el('h2', null, 'Moving your ' + part.from + ' data');
  title.id = 'handoff-title';
  var text = el('p', null, 'Waiting for ' + part.origin.replace('https://', '') + '…');
  var actions = el('div', 'handoff-actions');
  dialog.append(title, text, actions);

  function button(label, cls, fn) { var b = el('button', cls, label); b.type = 'button'; b.addEventListener('click', fn); actions.append(b); return b; }
  function finish(msg) {
    title.textContent = 'Done';
    text.textContent = msg;
    actions.replaceChildren();
    button(done ? 'Start' : 'Close', 'handoff-go', leave).focus();
  }
  function leave() { history.replaceState(null, '', part.path); dialog.close(); }
  dialog.addEventListener('cancel', function () { history.replaceState(null, '', part.path); });

  function show() {
    document.body.append(dialog);
    dialog.showModal();
    if (done) { finish('Your ' + part.from + ' data is in Tricks ' + part.name + ' now. Use this page from now on.'); return; }
    if (!window.opener) {
      text.textContent = 'Open this from the "Move my data" button on ' + part.origin.replace('https://', '') + ', in the same browser.';
      button('Close', null, leave);
      return;
    }
    window.opener.postMessage({ type: 'tricks-handoff-ready', key: part.key }, part.origin);
  }

  window.addEventListener('message', function (e) {
    if (e.origin !== part.origin || e.source !== window.opener) return;
    var m = e.data;
    if (!m || m.type !== 'tricks-handoff' || m.key !== part.key) return;
    var reply = function (type) { e.source.postMessage({ type: type, key: part.key }, part.origin); };
    if (typeof m.data !== 'string' || !m.data || m.data.length > MAX) {
      text.textContent = 'There was nothing to move, so nothing changed.';
      actions.replaceChildren(); button('Close', null, leave); return;
    }
    var incoming = parse(m.data);
    if (!part.ok(incoming)) {
      text.textContent = 'That data didn’t look like ' + part.from + ' data, so nothing changed.';
      actions.replaceChildren(); button('Close', null, leave); return;
    }
    var save = function () {
      try { localStorage.setItem(part.key, m.data); } catch (err) {
        text.textContent = 'This browser wouldn’t save it (storage full?), so nothing changed. Use Export on ' + part.from + ' and Import in ' + part.name + ' instead.';
        actions.replaceChildren(); button('Close', null, leave); return;
      }
      reply('tricks-handoff-done');
      try { sessionStorage.setItem(DONE, '1'); } catch (err) { /* the reload just won't say so */ }
      // reload so the app reads the new data (and can't save its old copy over it)
      setTimeout(function () { location.replace(part.path); }, 150);
    };
    if (!part.has(parse(localStorage.getItem(part.key)))) { save(); return; }
    title.textContent = 'Replace what’s here?';
    text.textContent = 'This browser already has ' + part.name + ' data in Tricks. Moving your ' + part.from + ' data replaces it.';
    actions.replaceChildren();
    button('Replace with my ' + part.from + ' data', 'handoff-go', save);
    button('Keep what’s here', null, function () { reply('tricks-handoff-kept'); finish('Nothing changed. Your ' + part.from + ' data is still on the old site.'); });
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
})();
