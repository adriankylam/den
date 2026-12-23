// Dogear: starts the app, shows the page the address asks for, and handles sync news and keys.
// shell.js holds what every screen shares; each screen is its own file.
import { esc } from '/share/render.js';
import { store, newId } from './store.js';
import { $, h, closeMenus, ICONS, toast } from './ui.js';
import { renderRowProps, configure as configureDb } from './dbview.js';
import { STARTERS, starterBlocks } from './templates.js';
import { tasks } from './taskstore.js';
import { quickAddDialog } from './taskdetail.js';
import { mountTasks, homeTasks } from './tasks.js';
import { mountHome } from './home.js';
import { mountFeeds } from './feeds.js';
import { mountShop } from './shop.js';
import { mountBooks } from './books.js';
import { mountCalendar, calendarCard } from './calendar.js';
import { initSwipeBack, noteRoute } from './swipeback.js';
import { IN_APP, app, main, status, current, onRoute, go, openPage, closeCurrent, onLeave, closeSide } from './shell.js';
import { titleOf, isRow, newPage, useStarter } from './pages.js';
import { renderSide, markActive, refreshAlertBadge, renderSideSoon } from './sidebar.js';
import { showPage, renderInside, setSaving } from './pageview.js';
import { renderCrumbs, renderHead } from './pagehead.js';
import { quickFind } from './find.js';
import { showTrash } from './trash.js';
import { showSettings } from './settings.js';
import { showAlerts, alertsCard } from './alertsview.js';

// ---------- Home ----------
function showHome() {
  // In the iPhone app the task list is home; the app itself picks any other first screen.
  if (IN_APP) { go('/tasks'); return; }
  const last = localStorage.getItem('dogear:last');
  const lastPage = last && store.get(last);
  if (lastPage && !lastPage.trashed_at && store.spaceOf(lastPage) === store.space) { go(`/p/${last}`); return; }
  const first = store.children(null).find((p) => !p.template);
  if (first) { go(`/p/${first.id}`); return; }
  closeCurrent();
  document.title = 'Dogear';
  const sp = store.spaceInfo(store.space);
  if (sp && sp.kind !== 'personal') {
    main.innerHTML = `<div class="de-pagebar"><button type="button" class="icon-btn de-menu-btn" data-act="side" aria-label="Show the sidebar">${ICONS.menu}</button></div>
      <div class="de-panel de-welcome"><div class="de-welcome-icon" aria-hidden="true">${esc(sp.icon || '👥')}</div><h1>${esc(sp.name)}</h1>
      <p class="muted">A shared space. Pages and task projects you add here stay in this space, apart from your private pages. To bring a page in, open it and choose Move to space.</p>
      <p><button type="button" class="btn primary" data-blank>New page</button></p></div>`;
    $('[data-blank]', main).onclick = () => newPage();
    return;
  }
  main.innerHTML = `<div class="de-pagebar"><button type="button" class="icon-btn de-menu-btn" data-act="side" aria-label="Show the sidebar">${ICONS.menu}</button></div>
    <div class="de-panel de-welcome"><img src="/icons/icon.v3.svg" alt="" width="72" height="72"><h1>Welcome to Dogear</h1>
    <p class="muted">Your notes, in pages inside pages. Write with blocks, keep lists in databases, and find anything with <kbd>Ctrl</kbd>+<kbd>K</kbd>.</p>
    <p><button type="button" class="btn primary" data-start>Start with a few example pages</button> <button type="button" class="btn" data-blank>Blank page</button></p></div>`;
  $('[data-start]', main).onclick = () => {
    const home = newPage({ title: 'Getting started', icon: '🐾', content: starterBlocks(STARTERS.find((s) => s.id === 'welcome')), open: false });
    useStarter(STARTERS.find((s) => s.id === 'tasks'), home.id);
    useStarter(STARTERS.find((s) => s.id === 'journal'), home.id);
    openPage(home.id);
  };
  $('[data-blank]', main).onclick = () => newPage();
}

// ---------- Tasks ----------
function showTasks(hash) {
  closeCurrent();
  const m = /^\/tasks(?:\/(today|upcoming|inbox|p|l|f|filters|done|progress|archived))?(?:\/(.+))?$/.exec(hash) || [];
  const view = m[1] || 'main';
  const param = m[2] ? decodeURIComponent(m[2]) : null;
  if (view === 'p' && param && !tasks.projects.get(param) && tasks.projects.size) { location.hash = '#/tasks/inbox'; return; }
  main.innerHTML = `<div class="de-pagebar tk-pagebar"><button type="button" class="icon-btn de-menu-btn" data-act="side" aria-label="Show the sidebar">${ICONS.menu}</button><nav class="de-crumbs"><a class="de-crumb" href="#/tasks">✅ Tasks</a></nav></div><div class="tk-host"></div>`;
  onLeave(mountTasks($('.tk-host', main), view, param));
  markActive();
}
tasks.addEventListener('change', () => { renderSideSoon(); });

// ---------- Home, Feeds and Shopping (owner only; src/hub.js) ----------
function showHub(hash) {
  closeCurrent();
  if (!store.isOwner) { location.hash = '#/tasks'; return; }
  const m = /^\/(home|feeds|shop)(?:\/(.*))?$/.exec(hash) || [];
  main.innerHTML = '<div class="hb-host"></div>';
  const host = $('.hb-host', main);
  onLeave(m[1] === 'home' ? mountHome(host, { tasksCard: homeTasks, alertsCard, calendarCard }) : m[1] === 'feeds' ? mountFeeds(host, m[2] || '') : mountShop(host, m[2] || ''));
  markActive();
}

// ---------- Bookshelf (owner only; src/books.js) ----------
function showBooks() {
  closeCurrent();
  if (!store.isOwner) { location.hash = '#/tasks'; return; }
  main.innerHTML = '<div class="hb-host"></div>';
  onLeave(mountBooks($('.hb-host', main)));
  document.title = 'Bookshelf · Dogear';
  markActive();
}

// ---------- Calendar (owner and members; src/calendar.js, page in calendar.js) ----------
function showCalendar() {
  closeCurrent();
  main.innerHTML = '<div class="hb-host"></div>';
  onLeave(mountCalendar($('.hb-host', main)));
  document.title = 'Calendar · Dogear';
  markActive();
}

// ---------- Routing ----------
function route() {
  const hash = location.hash.replace(/^#/, '') || '/';
  closeMenus();
  const m = /^\/p\/([A-Za-z0-9_-]+)/.exec(hash);
  if (m) showPage(m[1]);
  else if (hash === '/tasks' || hash.startsWith('/tasks/')) showTasks(hash);
  else if (/^\/(home|feeds|shop)(\/|$)/.test(hash)) showHub(hash);
  else if (/^\/alerts(\/|$)/.test(hash)) showAlerts(hash);
  else if (hash === '/books') showBooks();
  else if (hash === '/calendar' || hash.startsWith('/calendar/')) showCalendar();
  else if (hash === '/trash') showTrash();
  else if (hash === '/settings') showSettings();
  else if (hash === '/new') { history.replaceState(null, '', '#/'); newPage(); return; }
  else if (hash === '/find') { history.replaceState(null, '', '#/'); showHome(); quickFind(); }
  else showHome();
  markActive();
  refreshAlertBadge();
  if (window.matchMedia('(max-width: 800px)').matches) closeSide();
  noteRoute();
  placeHome(hash);
}
window.addEventListener('hashchange', route);
onRoute(route);

// iPhone app (owner): one Home circle at the top right of My tasks, Alerts and Shopping, the same
// size and spot as the one in Feeds' header (Adrian, 18 Dec: "consistent across the app").
// Only app builds that set data-home-inline drop the floating native button.
function placeHome(hash) {
  if (document.documentElement.dataset.homeInline !== '1') return;
  let b = document.getElementById('de-home');
  if (!b) {
    b = h('<button type="button" id="de-home" class="de-home" aria-label="Home"><svg viewBox="0 0 24 24"><path d="M4 11.5 12 5l8 6.5M6.5 10v9h11v-9"/></svg></button>');
    b.addEventListener('click', () => { try { window.webkit.messageHandlers.dogear.postMessage({ type: 'home' }); } catch { location.hash = '#/home'; } });
    document.body.append(b);
  }
  b.hidden = !/^\/(tasks|alerts|shop|calendar)(\/|$)/.test(hash);
}

// Swipe back (swipeback.js). On the website, with nowhere to go back to, it goes up a level:
// a page to its parent page (or Home), a task list to My tasks, an Alerts tab to Alerts.
function parentRoute(hash) {
  const h = hash.replace(/^#/, '');
  const m = /^\/p\/([A-Za-z0-9_-]+)/.exec(h);
  if (m) { const p = store.get(m[1]); return p && p.parent_id && store.get(p.parent_id) ? `#/p/${p.parent_id}` : '#/'; }
  if (h.startsWith('/tasks/')) return '#/tasks';
  if (h.startsWith('/alerts/')) return '#/alerts';
  if (h === '/trash' || h === '/settings') return '#/';
  return null;
}
initSwipeBack({ parent: parentRoute });

// ---------- Store events ----------
store.addEventListener('tree', (e) => {
  renderSide();
  if (!current) { if (location.hash === '#/trash') showTrash(); else if (location.hash === '#/settings' && store.totals && !$('.de-meter', main)) showSettings(); return; }
  const p = store.get(current.id);
  if (!p) { if (store.lastSync) main.innerHTML = '<div class="de-empty-state"><h1>This page was deleted</h1><p><a class="btn" href="#/">Go home</a></p></div>'; return; }
  renderCrumbs(p);
  renderHead(p);
  const title = $('.de-title', main);
  if (title && document.activeElement !== title && title.textContent !== (p.title || '')) title.textContent = p.title || '';
  if (isRow(p)) renderRowProps($('.de-props', main), p);
  if (current.editor) { current.editor.refreshLinks(); renderInside(p); }
  if (e.detail && e.detail.changed && e.detail.changed.includes(current.id) && !current.editor && p.kind !== 'db') { /* content arrives on reload */ }
  // Edited on another device while open here: reload if nothing is waiting from this one.
  const c = store.contents.get(current.id);
  if (current.editor && !c && !store.outbox.some((o) => o.id === current.id)) { const id = current.id; closeCurrent(); showPage(id); }
});
store.addEventListener('reload', (e) => { if (current && current.id === e.detail.id) { const id = current.id; closeCurrent(); showPage(id); } });
store.addEventListener('conflict', (e) => {
  if (!current || current.id !== e.detail.id) { toast(`"${titleOf(store.get(e.detail.id))}" was changed on another device. Your edit was kept there as history.`); return; }
  current.conflict = e.detail.page;
  const el = $('#conflict');
  el.hidden = false;
  el.innerHTML = `<span>This page was changed on another device while you were editing.</span><button type="button" class="btn small" data-act="conflict-theirs">Show theirs</button><button type="button" class="btn small primary" data-act="conflict-mine">Keep mine</button>`;
});
store.addEventListener('signin', (e) => showSignin(e.detail));
store.addEventListener('problem', (e) => { if (e.detail && e.detail.error) toast(e.detail.error, { ms: 6000 }); });
store.addEventListener('status', () => {
  const n = store.pendingCount();
  const text = !store.online ? (n ? `Offline · ${n} to sync` : 'Offline') : store.flushing ? 'Saving…' : n ? `${n} to sync` : store.lastError ? 'Not saved yet' : 'Saved';
  status.textContent = text;
  status.dataset.state = !store.online ? 'offline' : n ? 'pending' : 'ok';
  setSaving(text === 'Saved' ? '' : text);
});

function showSignin(detail) {
  const el = $('#signin');
  if (!el) return;
  const code = detail && detail.code;
  el.hidden = false;
  el.querySelector('p').textContent = code === 'not_set_up' ? 'Dogear is not set up yet: the Worker is missing its Access settings (see the README).'
    : code === 'token_rejected' ? `Cloudflare Access signed you in, but Dogear refused the token. ${detail.error || ''}`
      : 'Your sign-in ran out. Sign in again to keep syncing. Edits made meanwhile are kept on this device.';
}
$('#signin')?.querySelector('button')?.addEventListener('click', () => location.reload());

// ---------- Keys ----------
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'p') && !e.target.closest?.('.blk-text, .blk-cell')) { e.preventDefault(); quickFind(); return; }
  if (mod && e.key.toLowerCase() === 'p') { e.preventDefault(); quickFind(); return; }
  if (e.altKey && !mod && e.code === 'KeyT') { e.preventDefault(); quickAddDialog(); return; }
  if (e.altKey && !mod && e.code === 'KeyN') { e.preventDefault(); newPage({ parent: e.shiftKey && current ? current.id : null }); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); document.querySelector('.mini-theme')?.click(); return; }
  if (mod && e.key === '\\') { e.preventDefault(); app.classList.toggle('side-hidden'); return; }
  if (e.key === 'Escape' && app.classList.contains('side-open')) closeSide();
});

// ---------- Start ----------
configureDb({ openPage });
const firstPaint = (async () => {
  await store.init();
  renderSide();
  route();
  await store.sync();
  store.flush();
  if (!current && location.hash.replace(/^#/, '') === '' && !$('.de-welcome')) route();
  if ($('.de-welcome') && store.children(null).length) route();
})();
firstPaint.catch((err) => { console.error(err); toast('Dogear could not start. Reload the page.'); });

// Share sheet (phones): a shared link or text lands in an Inbox page.
(() => {
  const q = new URLSearchParams(location.search);
  const text = [q.get('share_title'), q.get('share_text'), q.get('share_url')].filter(Boolean).join('\n');
  if (!text) return;
  history.replaceState(null, '', '/');
  firstPaint.then(async () => {
    let inbox = [...store.pages.values()].find((p) => !p.trashed_at && p.title === 'Inbox' && !p.parent_id);
    if (!inbox) inbox = newPage({ title: 'Inbox', icon: '📥', open: false });
    let entry = { content: [] };
    try { entry = await store.content(inbox.id); } catch { /* new or offline */ }
    const url = q.get('share_url') || (text.match(/https?:\/\/\S+/) || [])[0];
    const label = esc(q.get('share_title') || url || text.slice(0, 120));
    const block = { id: newId().slice(0, 10), type: 'todo', checked: false, indent: 0, text: url ? `<a href="${esc(url)}">${label}</a>` : esc(text) };
    store.update(inbox.id, { content: [...entry.content, block] });
    store.contents.delete(inbox.id);
    toast('Added to Inbox');
    openPage(inbox.id);
  });
})();
