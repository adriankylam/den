// A page's ••• menu: duplicate, move, trash, and picking a page.
import { esc } from '/share/render.js';
import { store, newId, posBetween } from './store.js';
import { h, menu, popover, closeMenus, ICONS, toast, promptDialog } from './ui.js';
import { downloadCsv } from './dbview.js';
import { exportPageMd } from './transfer.js';
import { main, current, go, openPage } from './shell.js';
import { lookup, titleOf, iconOf, isRow, findPages, newPage, fileUrl } from './pages.js';
import { moveToSpaceMenu } from './spaces.js';
import { shareDialog, historyDialog } from './share.js';

export function pageMenu(anchor, p) {
  if (!p) return;
  const row = isRow(p);
  menu(anchor, [
    { heading: titleOf(p) },
    { label: p.fav ? 'Remove from favourites' : 'Add to favourites', icon: ICONS.star, onClick: () => store.update(p.id, { fav: !p.fav }) },
    { label: 'Rename', icon: '✎', onClick: async () => { const t = await promptDialog('Rename page', { value: p.title }); if (t != null) store.update(p.id, { title: t.slice(0, 500) }); } },
    { label: 'Open in a new tab', icon: ICONS.open, onClick: () => window.open(`#/p/${p.id}`, '_blank') },
    { label: 'Copy link', icon: ICONS.link, onClick: () => navigator.clipboard.writeText(`${location.origin}/#/p/${p.id}`).then(() => toast('Link copied')) },
    { label: 'Duplicate', icon: ICONS.copy, onClick: () => duplicatePage(p) },
    { label: 'Move to…', icon: '↪', onClick: () => moveDialog(p) },
    !row && store.spaces.length ? { label: 'Move to space…', icon: '⇄', onClick: () => moveToSpaceMenu(anchor, p) } : null,
    p.kind !== 'db' ? { label: 'Add a page inside', icon: ICONS.plus, onClick: () => newPage({ parent: p.id }) } : null,
    !row ? { label: p.template ? 'Stop using as a template' : 'Use as a template', icon: ICONS.template, onClick: () => { store.update(p.id, { template: !p.template }); toast(p.template ? 'Saved as a template. Find it under New.' : 'No longer a template'); } } : null,
    '-',
    { label: 'Share…', icon: ICONS.share, onClick: () => shareDialog(p) },
    p.kind !== 'db' ? { label: 'Page history', icon: ICONS.history, onClick: () => historyDialog(p) } : null,
    p.kind === 'db' ? { label: 'Download as CSV', icon: ICONS.export, onClick: () => downloadCsv(p) } : { label: 'Download as Markdown', icon: ICONS.export, onClick: () => exportPageMd(p, { lookup, fileUrl }) },
    '-',
    { label: 'Move to trash', icon: ICONS.trash, danger: true, kbd: '', onClick: () => trashPage(p) },
  ]);
}

function trashPage(p) {
  store.trash(p.id);
  toast(`Moved "${titleOf(p)}" to the trash`, { action: 'Undo', onAction: () => store.restore(p.id) });
  if (current && store.subtree(p.id).includes(current.id)) go(p.parent_id ? `/p/${p.parent_id}` : '/');
}

async function duplicatePage(p) {
  const ids = store.subtree(p.id).filter((id) => !store.get(id)?.trashed_at);
  if (ids.length > 200) { toast('That page has over 200 pages inside. Duplicate a smaller part.'); return; }
  const map = new Map(ids.map((id) => [id, newId()]));
  const list = [];
  for (const id of ids) {
    const src = store.get(id);
    let content = [];
    try { content = (await store.content(id)).content; } catch { toast('Duplicating needs a connection'); return; }
    let text = JSON.stringify(content);
    for (const [a, b] of map) text = text.split(a).join(b);
    list.push({
      id: map.get(id), parent_id: id === p.id ? p.parent_id : map.get(src.parent_id), kind: src.kind,
      title: id === p.id ? `${titleOf(src)} (copy)` : src.title, icon: src.icon, cover: src.cover,
      pos: id === p.id ? posBetween(src.pos, store.children(src.parent_id || null).find((x) => x.pos > src.pos)?.pos || '') : src.pos,
      props: src.props, schema: src.schema, content: JSON.parse(text),
    });
  }
  store.createMany(list);
  openPage(map.get(p.id));
}

function moveDialog(p) {
  pagePicker(document.querySelector('.de-crumbs') || main, (target) => {
    if (target === undefined) return;
    const parent = target ? target.id : null;
    if (parent && store.subtree(p.id).includes(parent)) { toast("A page can't go inside itself"); return; }
    if (target && store.spaceOf(target) !== store.spaceOf(p)) { toast('That page is in another space. Use "Move to space" first.'); return; }
    if (target && target.kind === 'db' && p.kind === 'db') { toast("A database can't go inside a database"); return; }
    const kids = store.children(parent);
    store.update(p.id, { parent_id: parent, pos: posBetween(kids.length ? kids[kids.length - 1].pos : '', '') });
    toast(`Moved to ${target ? titleOf(target) : 'the top level'}`);
  }, { top: true, exclude: p.id, title: 'Move to' });
}

export function pagePicker(anchor, cb, { top = false, exclude = null, title = 'Link to page', dbs = true } = {}) {
  const el = h(`<div class="de-picker"><input type="text" placeholder="Search pages" aria-label="${esc(title)}"><div class="de-picker-list" role="listbox"></div></div>`);
  const input = el.querySelector('input');
  const list = el.querySelector('.de-picker-list');
  let items = [];
  let idx = 0;
  const draw = () => {
    items = findPages(input.value, 12, { rows: true }).filter((p) => !exclude || !store.subtree(exclude).includes(p.id)).filter((p) => dbs || p.kind !== 'db');
    if (top) items.unshift({ id: null, title: 'Top level (no parent)', icon: '⌂', path: '' });
    idx = Math.min(idx, items.length - 1);
    list.innerHTML = items.map((p, i) => `<button type="button" class="de-mi${i === idx ? ' active' : ''}" data-i="${i}"><span class="de-mi-icon">${esc(p.id ? iconOf(p) : p.icon)}</span><span class="de-mi-label">${esc(p.id ? titleOf(p) : p.title)}</span><span class="de-mi-hint">${esc(p.path || '')}</span></button>`).join('') || '<div class="de-menu-empty">No pages found</div>';
  };
  let picked = false;
  const pick = (i) => { picked = true; closeMenus(); const p = items[i]; cb(p && p.id ? store.get(p.id) : p ? null : undefined); };
  list.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) pick(Number(b.dataset.i)); });
  input.addEventListener('input', () => { idx = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
    if (e.key === 'Enter') { e.preventDefault(); pick(idx); }
  });
  draw();
  popover(anchor, el, { className: 'de-pop-picker', onClose: () => { if (!picked) cb(undefined); } });
}
