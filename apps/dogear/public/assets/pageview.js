// A page: title, icon, cover, properties, then the editor (editor.js) or database (dbview.js).
import { esc, renderReadOnly } from '/share/render.js';
import { store } from './store.js';
import { $, menu, ICONS, emojiPicker, debounce } from './ui.js';
import { createEditor } from './editor.js';
import { mountDatabase, renderRowProps } from './dbview.js';
import { main, current, setCurrent, addRecent, openPage, pendingFocusTitle, titleFocused, closeCurrent, openSide } from './shell.js';
import { lookup, titleOf, iconOf, isRow, findPages, newPage, uploadFile, fileUrl } from './pages.js';
import { renderSide, markActive, renderSideSoon } from './sidebar.js';
import { pageMenu, pagePicker } from './pagemenu.js';
import { renderCrumbs, renderHead } from './pagehead.js';
import { shareDialog } from './share.js';

const COVERS = ['sky', 'dusk', 'meadow', 'sand', 'rose', 'slate', 'ocean', 'paper'];

export async function showPage(id) {
  const p = store.get(id);
  if (current && current.id === id) return;
  closeCurrent();
  if (!p) {
    if (!store.lastSync) { main.innerHTML = '<div class="de-loading muted">Loading…</div>'; await store.sync(); if (store.get(id)) return showPage(id); }
    main.innerHTML = `<div class="de-empty-state"><h1>Page not found</h1><p class="muted">It may have been deleted for good.</p><p><a class="btn" href="#/">Go home</a></p></div>`;
    return;
  }
  addRecent(id);
  localStorage.setItem('dogear:last', id);
  // Opening a page from another space (a link, search) shows that space in the sidebar.
  if (store.spaceOf(p) && store.spaceOf(p) !== store.space) { store.space = store.spaceOf(p); localStorage.setItem('dogear:space', store.space); renderSideSoon(); }
  setCurrent({ id });
  const row = isRow(p);
  main.innerHTML = `
    <div class="de-pagebar">
      <button type="button" class="icon-btn de-menu-btn" data-act="side" aria-label="Show the sidebar">${ICONS.menu}</button>
      <nav class="de-crumbs" aria-label="Breadcrumbs"></nav>
      <span class="de-saving" id="saving" aria-live="polite"></span>
      <button type="button" class="btn small de-sharebtn" data-act="share">${ICONS.share}<span>Share</span></button>
      <button type="button" class="icon-btn" data-act="fav" aria-pressed="${!!p.fav}" aria-label="Favourite" title="Favourite">${ICONS.star}</button>
      <button type="button" class="icon-btn" data-act="pagemenu" aria-label="Page options" title="Page options">${ICONS.dots}</button>
    </div>
    <div class="de-conflict" id="conflict" hidden></div>
    <article class="de-page${p.kind === 'db' ? ' is-db' : ''}" data-page="${p.id}">
      <div class="de-cover" hidden></div>
      <div class="de-head">
        <div class="de-head-tools">
          <button type="button" class="btn ghost small" data-act="icon">😀 <span>Add icon</span></button>
          <button type="button" class="btn ghost small" data-act="cover">🖼 <span>Add cover</span></button>
          ${p.template ? '<span class="de-badge">Template</span>' : ''}
        </div>
        <button type="button" class="de-icon" data-act="icon" aria-label="Change the icon" hidden></button>
        <h1 class="de-title" contenteditable="true" spellcheck="true" data-ph="${p.kind === 'db' ? 'Untitled database' : 'Untitled'}" role="textbox" aria-label="Page title"></h1>
      </div>
      <div class="de-props" hidden></div>
      <div class="de-body"></div>
      <section class="de-inside" hidden></section>
      <section class="de-backlinks" hidden></section>
    </article>`;
  renderCrumbs(p);
  renderHead(p);
  const titleEl = $('.de-title', main);
  titleEl.textContent = p.title || '';
  if (row) renderRowProps($('.de-props', main), p);
  const body = $('.de-body', main);
  if (p.kind === 'db') {
    current.db = mountDatabase(body, p.id);
    if (pendingFocusTitle || !p.title) { titleFocused(); titleEl.focus(); }
    markActive();
    renderSide();
    return;
  }
  body.innerHTML = '<div class="de-loading muted">Loading…</div>';
  let entry;
  try {
    entry = await store.content(id);
  } catch (err) {
    if (!current || current.id !== id) return;
    body.innerHTML = `<div class="de-empty-state"><p>${err.status === 404 ? 'This page was deleted.' : "This page isn't saved on this device yet, and there's no connection."}</p></div>`;
    return;
  }
  if (!current || current.id !== id) return;
  body.innerHTML = '';
  // Viewers of a shared space read the page; nothing they type could be saved.
  if (!store.canEdit(store.spaceOf(p))) {
    titleEl.contentEditable = 'false';
    body.innerHTML = `<p class="muted small">You can view this space, not change it.</p><div class="rb-doc">${renderReadOnly(entry.content, { lookup, fileUrl })}</div>`;
    markActive();
    renderSide();
    return;
  }
  const editor = createEditor(body, {
    lookup,
    owner: store.isOwner,
    findPage: (q, n) => findPages(q, n),
    onChange: (blocks) => { store.update(id, { content: blocks }); },
    openPage: (pid, o) => openPage(pid, o),
    createChild: async (f) => newPage({ parent: id, title: f.title || '', open: false }),
    createDb: async () => { const d = newPage({ parent: id, kind: 'db', title: 'Untitled database', open: false }); return d; },
    pickPage: (anchor, cb) => pagePicker(anchor, (pg) => cb(pg || null)),
    upload: (file) => uploadFile(file, id),
    fileUrl,
    mountDb: (el, dbId) => mountDatabase(el, dbId, { inline: true }),
  });
  current.editor = editor;
  editor.setBlocks(entry.content);
  renderInside(p, entry.content);
  renderBacklinks(entry.backlinks || []);
  if (entry.offline) setSaving('Offline copy');
  if (pendingFocusTitle || (!p.title && !entry.content.length)) { titleFocused(); titleEl.focus(); }
  markActive();
}

// Pages inside this one that the content doesn't already show as page blocks.
export function renderInside(p, content) {
  const el = $('.de-inside', main);
  if (!el || p.kind === 'db') return;
  const shown = new Set((content || (current && current.editor ? current.editor.getBlocks() : [])).filter((b) => b.type === 'page' || b.type === 'db').map((b) => b.page));
  const kids = store.children(p.id).filter((c) => !shown.has(c.id) && !c.template);
  el.hidden = !kids.length;
  el.innerHTML = kids.length ? `<h2>Pages inside</h2><ul>${kids.map((c) => `<li><a href="#/p/${c.id}"><span>${esc(iconOf(c))}</span> ${esc(titleOf(c))}</a></li>`).join('')}</ul>` : '';
}

function renderBacklinks(list) {
  const el = $('.de-backlinks', main);
  if (!el) return;
  const live = list.filter((b) => store.get(b.id) && !store.get(b.id).trashed_at);
  el.hidden = !live.length;
  el.innerHTML = live.length ? `<h2>Linked from</h2><ul>${live.map((b) => `<li><a href="#/p/${b.id}"><span>${esc(iconOf(store.get(b.id)))}</span> ${esc(titleOf(store.get(b.id)))}</a></li>`).join('')}</ul>` : '';
}

main.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  const p = current && store.get(current.id);
  if (act === 'side') { openSide(); return; }
  if (!p) return;
  const btn = e.target.closest('[data-act]');
  if (act === 'fav') store.update(p.id, { fav: !p.fav });
  if (act === 'pagemenu') pageMenu(btn, p);
  if (act === 'share') shareDialog(p, btn);
  if (act === 'icon') emojiPicker(btn, (em) => store.update(p.id, { icon: em }));
  if (act === 'cover') {
    menu(btn, [{ heading: 'Cover' }, ...COVERS.map((c) => ({ label: c[0].toUpperCase() + c.slice(1), icon: `<span class="de-swatch" data-cover="${c}"></span>`, checked: p.cover === c, onClick: () => store.update(p.id, { cover: c }) })), p.cover ? '-' : null, p.cover ? { label: 'Remove cover', danger: true, onClick: () => store.update(p.id, { cover: null }) } : null]);
  }
  if (act === 'conflict-mine') { store.forceMine(p.id, current.editor.getBlocks()); $('#conflict').hidden = true; }
  if (act === 'conflict-theirs') { store.takeTheirs(p.id, current.conflict); $('#conflict').hidden = true; }
});

// The title: plain text, Enter goes to the first block.
main.addEventListener('input', (e) => {
  if (!e.target.classList.contains('de-title') || !current) return;
  const t = e.target.textContent.replace(/\n/g, ' ');
  if (!t && e.target.innerHTML) e.target.innerHTML = '';
  saveTitle(current.id, t);
});
const saveTitle = debounce((id, t) => store.update(id, { title: t.slice(0, 500) }), 400);
main.addEventListener('keydown', (e) => {
  if (!e.target.classList.contains('de-title')) return;
  if (e.key === 'Enter' || (e.key === 'ArrowDown')) {
    e.preventDefault();
    saveTitle.flush(current.id, e.target.textContent);
    if (current.editor) { if (e.key === 'Enter') current.editor.newFirst(); else current.editor.focusStart(); }
  }
});
main.addEventListener('paste', (e) => {
  if (!e.target.classList.contains('de-title')) return;
  e.preventDefault();
  document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s+/g, ' '));
});

export function setSaving(text) { const el = $('#saving'); if (el) el.textContent = text; }
