// The trash: pages deleted in the last 30 days.
import { esc } from '/share/render.js';
import { store } from './store.js';
import { $, $$, ICONS, toast, confirmDialog, relTime } from './ui.js';
import { main, closeCurrent } from './shell.js';
import { titleOf, iconOf } from './pages.js';
import { markActive } from './sidebar.js';

export function showTrash() {
  closeCurrent();
  document.title = 'Trash · Dogear';
  const roots = [...store.pages.values()].filter((p) => p.trashed_at && p.trash_root).sort((a, b) => b.trashed_at - a.trashed_at);
  main.innerHTML = `<div class="de-pagebar"><button type="button" class="icon-btn de-menu-btn" data-act="side" aria-label="Show the sidebar">${ICONS.menu}</button><nav class="de-crumbs"><span class="de-crumb current">${ICONS.trash} Trash</span></nav></div>
    <div class="de-panel"><h1>Trash</h1><p class="muted">Pages here are deleted for good after 30 days.</p>
    <div class="de-panel-tools"><input type="search" placeholder="Filter" aria-label="Filter the trash" class="de-input">${roots.length ? '<button type="button" class="btn danger" data-act="empty">Empty the trash</button>' : ''}</div>
    <ul class="de-trash">${roots.map((p) => `<li data-id="${p.id}"><span class="de-trash-title">${esc(iconOf(p))} ${esc(titleOf(p))}</span><span class="muted small">${esc(relTime(p.trashed_at))}${p.parent_id && store.get(p.parent_id) ? ` · from ${esc(titleOf(store.get(p.parent_id)))}` : ''}</span><span class="de-trash-actions"><button type="button" class="btn small" data-restore>Restore</button><button type="button" class="btn small danger" data-kill>Delete for good</button></span></li>`).join('') || '<li class="muted">The trash is empty.</li>'}</ul></div>`;
  const filter = $('.de-panel-tools input', main);
  filter.addEventListener('input', () => { const q = filter.value.toLowerCase(); $$('.de-trash li[data-id]', main).forEach((li) => { li.hidden = !li.textContent.toLowerCase().includes(q); }); });
  main.onclick = null;
  $('.de-trash', main).addEventListener('click', async (e) => {
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    const p = store.get(li.dataset.id);
    if (e.target.closest('[data-restore]')) { store.restore(p.id); toast(`Restored "${titleOf(p)}"`); showTrash(); }
    if (e.target.closest('[data-kill]') && await confirmDialog('Delete for good?', `"${titleOf(p)}" and every page inside it will be gone. This can't be undone.`, { ok: 'Delete', danger: true })) { store.destroy(p.id); showTrash(); }
  });
  const empty = $('[data-act="empty"]', main);
  if (empty) empty.addEventListener('click', async (e) => { e.stopPropagation(); if (await confirmDialog('Empty the trash?', `${roots.length} pages and everything inside them will be gone for good.`, { ok: 'Empty', danger: true })) { store.emptyTrash(); showTrash(); } });
  markActive();
}
