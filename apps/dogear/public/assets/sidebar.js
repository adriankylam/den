// The sidebar: the screens, tasks, spaces and the page tree (with dragging), and the New menu.
import { esc } from '/share/render.js';
import { store, api, posBetween } from './store.js';
import { $, $$, h, menu, ICONS } from './ui.js';
import { STARTERS } from './templates.js';
import { quickAddDialog } from './taskdetail.js';
import { taskNav, newProject } from './tasks.js';
import { HUB_ICONS } from './hubparts.js';
import { side, current, openSet, saveOpen, closeSide } from './shell.js';
import { titleOf, iconOf, isRow, newPage, useStarter, fromTemplate } from './pages.js';
import { spaceSwitch, spaceMenu } from './spaces.js';
import { pageMenu } from './pagemenu.js';
import { quickFind } from './find.js';

export function renderSide() {
  const favs = [...store.pages.values()].filter((p) => p.fav && !p.trashed_at).sort((a, b) => titleOf(a).localeCompare(titleOf(b)));
  const templates = [...store.pages.values()].filter((p) => p.template && !p.trashed_at && !isRow(p));
  const trashCount = [...store.pages.values()].filter((p) => p.trashed_at && p.trash_root).length;
  const roots = store.children(null).filter((p) => !p.template);
  const scroll = $('.de-tree-wrap', side)?.scrollTop || 0;
  side.querySelector('.de-side-body').innerHTML = `
    ${hubNav()}
    ${taskNav()}
    ${spaceSwitch()}
    ${favs.length ? `<section class="de-sec"><h2 class="de-sec-title">Favourites</h2><ul class="de-tree" role="tree">${favs.map((p) => treeItem(p, 0, true)).join('')}</ul></section>` : ''}
    <section class="de-sec"><h2 class="de-sec-title">Pages <button type="button" class="icon-btn tiny" data-act="newroot" aria-label="New page" title="New page">${ICONS.plus}</button></h2>
      <ul class="de-tree" role="tree" data-root="1">${roots.map((p) => treeItem(p, 0)).join('') || '<li class="de-tree-empty muted">No pages yet</li>'}</ul></section>
    ${templates.length ? `<section class="de-sec"><h2 class="de-sec-title">Templates</h2><ul class="de-tree">${templates.map((p) => treeItem(p, 0, true)).join('')}</ul></section>` : ''}
    <ul class="de-side-links">
      <li><a href="#/trash" data-nav="trash">${ICONS.trash}<span>Trash</span>${trashCount ? `<small>${trashCount}</small>` : ''}</a></li>
      <li><a href="#/settings" data-nav="settings">${ICONS.settings}<span>Settings, import, export</span></a></li>
    </ul>`;
  const wrap = $('.de-tree-wrap', side);
  if (wrap) wrap.scrollTop = scroll;
  markActive();
}

function treeItem(p, depth, flat = false) {
  const kids = flat || p.kind === 'db' ? [] : store.children(p.id).filter((c) => !c.template);
  const open = openSet.has(p.id);
  return `<li role="treeitem" aria-expanded="${kids.length ? open : 'false'}" data-id="${p.id}">
    <div class="de-ti" style="--depth:${depth}" draggable="false">
      <button type="button" class="de-ti-arrow${kids.length ? '' : ' none'}${open ? ' open' : ''}" data-act="toggle" aria-label="${open ? 'Close' : 'Open'}" tabindex="-1">${ICONS.chevron}</button>
      <a href="#/p/${p.id}" class="de-ti-link"><span class="de-ti-icon">${esc(iconOf(p))}</span><span class="de-ti-title">${esc(titleOf(p))}</span></a>
      <span class="de-ti-tools"><button type="button" class="icon-btn tiny" data-act="more" aria-label="More" tabindex="-1">${ICONS.dots}</button>${p.kind !== 'db' && !flat ? `<button type="button" class="icon-btn tiny" data-act="add" aria-label="Add a page inside" title="Add a page inside" tabindex="-1">${ICONS.plus}</button>` : ''}</span>
    </div>
    ${kids.length && open ? `<ul role="group">${kids.map((c) => treeItem(c, depth + 1)).join('')}</ul>` : ''}</li>`;
}

export function markActive() {
  $$('.de-ti.active', side).forEach((x) => x.classList.remove('active'));
  if (current && current.id) $$(`li[data-id="${current.id}"] > .de-ti`, side).forEach((x) => x.classList.add('active'));
  $$('[data-nav]', side).forEach((a) => a.classList.toggle('active', location.hash === `#/${a.dataset.nav}`));
  // Today and Upcoming are part of the main task list now.
  if (/^#\/tasks\/(today|upcoming)$/.test(location.hash)) $$('[data-nav="tasks"]', side).forEach((a) => a.classList.add('active'));
  const hub = /^#\/(feeds|shop|alerts|books|calendar)\//.exec(location.hash);
  if (hub) $$(`[data-nav="${hub[1]}"]`, side).forEach((a) => a.classList.add('active'));
}

side.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  const li = e.target.closest('li[data-id]');
  const id = li && li.dataset.id;
  if (act === 'quickadd') { quickAddDialog(); return; }
  if (act === 'newproject') { e.preventDefault(); newProject(); return; }
  if (act === 'toggle' && id) { if (openSet.has(id)) openSet.delete(id); else openSet.add(id); saveOpen(); renderSide(); return; }
  if (act === 'add' && id) { newPage({ parent: id }); return; }
  if (act === 'more' && id) { pageMenu(e.target.closest('button'), store.get(id)); return; }
  if (act === 'newroot') { newMenu(e.target.closest('button')); return; }
  if (act === 'new') { newMenu(e.target.closest('button')); return; }
  if (act === 'space') { spaceMenu(e.target.closest('button')); return; }
  if (act === 'find') { quickFind(); return; }
  if (e.target.closest('a') && window.matchMedia('(max-width: 800px)').matches) closeSide();
});
side.addEventListener('contextmenu', (e) => {
  const li = e.target.closest('li[data-id]');
  if (!li) return;
  e.preventDefault();
  pageMenu({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY, width: 0, height: 0 }, store.get(li.dataset.id));
});

// Drag pages in the sidebar: above, below or inside another page.
side.addEventListener('pointerdown', (e) => {
  const ti = e.target.closest('.de-ti');
  if (!ti || e.button > 0 || e.target.closest('button') || e.pointerType === 'touch') return;
  const li = ti.parentElement;
  const id = li.dataset.id;
  const start = { x: e.clientX, y: e.clientY };
  let dragging = false;
  let target = null;
  const line = h('<div class="de-tree-drop" hidden></div>');
  const move = (ev) => {
    if (!dragging && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 6) { dragging = true; document.body.append(line); ti.classList.add('dragging'); ti.setPointerCapture(ev.pointerId); }
    if (!dragging) return;
    const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.de-ti');
    $$('.de-ti.drop-in', side).forEach((x) => x.classList.remove('drop-in'));
    line.hidden = true;
    target = null;
    if (!over || over === ti || li.contains(over)) return;
    const overId = over.parentElement.dataset.id;
    const r = over.getBoundingClientRect();
    const y = (ev.clientY - r.top) / r.height;
    const op = store.get(overId);
    if (y > 0.3 && y < 0.7 && op && op.kind !== 'db') { over.classList.add('drop-in'); target = { mode: 'in', id: overId }; return; }
    target = { mode: y <= 0.3 ? 'before' : 'after', id: overId };
    line.hidden = false;
    line.style.top = `${(y <= 0.3 ? r.top : r.bottom) - 1}px`;
    line.style.left = `${r.left + parseFloat(getComputedStyle(over).paddingLeft)}px`;
    line.style.width = `${r.width - parseFloat(getComputedStyle(over).paddingLeft)}px`;
  };
  const up = () => {
    ti.removeEventListener('pointermove', move); ti.removeEventListener('pointerup', up); ti.removeEventListener('pointercancel', up);
    line.remove();
    ti.classList.remove('dragging');
    $$('.de-ti.drop-in', side).forEach((x) => x.classList.remove('drop-in'));
    if (!dragging || !target) return;
    li.dataset.dragged = '1';
    const o = store.get(target.id);
    if (target.mode === 'in') {
      const kids = store.children(o.id);
      store.update(id, { parent_id: o.id, pos: posBetween(kids.length ? kids[kids.length - 1].pos : '', '') });
      openSet.add(o.id); saveOpen();
    } else {
      const sibs = store.children(o.parent_id || null).filter((x) => x.id !== id);
      const i = sibs.findIndex((x) => x.id === o.id);
      const pos = target.mode === 'before' ? posBetween(i > 0 ? sibs[i - 1].pos : '', o.pos) : posBetween(o.pos, sibs[i + 1] ? sibs[i + 1].pos : '');
      store.update(id, { parent_id: o.parent_id || null, pos });
    }
  };
  ti.addEventListener('pointermove', move); ti.addEventListener('pointerup', up); ti.addEventListener('pointercancel', up);
});
side.addEventListener('click', (e) => { const li = e.target.closest('li[data-dragged]'); if (li) { e.preventDefault(); delete li.dataset.dragged; } }, true);

function newMenu(anchor) {
  const own = [...store.pages.values()].filter((p) => p.template && !p.trashed_at && !isRow(p));
  menu(anchor, [
    { heading: 'New' },
    { label: 'Page', icon: ICONS.page, kbd: 'Alt+N', onClick: () => newPage() },
    { label: 'Database', icon: ICONS.db, onClick: () => newPage({ kind: 'db', title: '' }) },
    { heading: 'From a template' },
    ...STARTERS.map((s) => ({ label: s.title, icon: esc(s.icon), hint: s.hint, onClick: () => useStarter(s) })),
    ...own.map((t) => ({ label: titleOf(t), icon: esc(iconOf(t)), hint: 'Your template', onClick: () => fromTemplate(t) })),
  ]);
}

// The owner always has Alerts. Someone else has them once Adrian adds them to Howl's People
// (howlKnown turns true when Howl answers for them).
let howlKnown = false;
export const howlRequest = (method, path, body) => api(method, `/api/v1/alerts${path}`, body);

let badgeAt = 0;
export function refreshAlertBadge() {
  if (Date.now() - badgeAt < 120000) return;
  badgeAt = Date.now();
  howlRequest('GET', '/pending').then((r) => {
    const n = r.unread || 0;
    if (!store.isOwner && !howlKnown) { howlKnown = true; renderSideSoon(); setTimeout(() => setAlertBadge(n), 250); }
    setAlertBadge(n);
  }).catch(() => {});
}
export function setAlertBadge(n) {
  $$('[data-nav="alerts"] .hw-badge', side).forEach((b) => { b.textContent = n > 99 ? '99+' : String(n); b.hidden = !n; });
}

function hubNav() {
  if (!store.isOwner) {
    return `<section class="de-sec"><ul class="de-side-links de-hub-nav">
      <li><a href="#/calendar" data-nav="calendar"><span class="hb-nav-ic" aria-hidden="true">📅</span><span>Calendar</span></a></li>
      ${howlKnown ? `<li><a href="#/alerts" data-nav="alerts"><span class="hb-nav-ic">${HUB_ICONS.bell}</span><span>Alerts</span><span class="hw-badge" hidden></span></a></li>` : ''}
    </ul></section>`;
  }
  return `<section class="de-sec"><ul class="de-side-links de-hub-nav">
      <li><a href="#/home" data-nav="home">${ICONS.home}<span>Home</span></a></li>
      <li><a href="#/feeds" data-nav="feeds"><span class="hb-nav-ic">${HUB_ICONS.feeds}</span><span>Feeds</span></a></li>
      <li><a href="#/shop" data-nav="shop"><span class="hb-nav-ic">${HUB_ICONS.cart}</span><span>Shopping</span></a></li>
      <li><a href="#/calendar" data-nav="calendar"><span class="hb-nav-ic" aria-hidden="true">📅</span><span>Calendar</span></a></li>
      <li><a href="#/books" data-nav="books"><span class="hb-nav-ic" aria-hidden="true">📚</span><span>Bookshelf</span></a></li>
      <li><a href="#/alerts" data-nav="alerts"><span class="hb-nav-ic">${HUB_ICONS.bell}</span><span>Alerts</span><span class="hw-badge" hidden></span></a></li>
    </ul></section>`;
}
let sideT = 0;
export function renderSideSoon() { clearTimeout(sideT); sideT = setTimeout(renderSide, 100); }
