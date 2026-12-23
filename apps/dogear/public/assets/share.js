// Sharing a page by link or to Park, and its earlier versions.
import { esc, renderReadOnly } from '/share/render.js';
import { store, api } from './store.js';
import { $, $$, h, popover, closeMenus, toast, dateTime } from './ui.js';
import { blocksToMd } from './md.js';
import { main, current } from './shell.js';
import { lookup, titleOf, fileUrl } from './pages.js';
import { renderHead } from './pagehead.js';

export function shareDialog(p, anchor) {
  const isDb = p.kind === 'db';
  const el = h(`<div class="de-share"><h3>Share "${esc(titleOf(p))}"</h3>
    <div data-mode="share">
      <label class="de-switch"><input type="checkbox" ${p.share_key ? 'checked' : ''} ${isDb ? 'disabled' : ''}><span>Anyone with the link can <b>read</b> this page</span></label>
      <div class="de-share-link" hidden><input readonly aria-label="Read-only link"><button type="button" class="btn small" data-copy>Copy</button><a class="btn small" target="_blank" rel="noopener" data-view>View</a></div>
    </div>
    <div data-mode="edit">
      <label class="de-switch"><input type="checkbox" ${p.edit_key ? 'checked' : ''} ${isDb ? 'disabled' : ''}><span>Anyone with the link can <b>edit the list</b> (add, tick and remove to-do items)</span></label>
      <div class="de-share-link" hidden><input readonly aria-label="List link"><button type="button" class="btn small" data-copy>Copy</button><a class="btn small" target="_blank" rel="noopener" data-view>Open</a></div>
    </div>
    <p class="muted small">Good for shopping lists: people open the list link on their phone with no sign-in. Only this page is shared, not the pages inside it. Turning a link off stops it at once.</p>
    ${isDb ? '<p class="muted small">Databases can\'t be shared yet. Share a row instead.</p>' : ''}
    ${store.isOwner ? '<hr><button type="button" class="btn small" data-yap>Copy to a Park Yap pad</button> <span class="muted small">to write it with others live</span>' : ''}</div>`);
  const modes = { share: { key: 'share_key', path: '/share/#' }, edit: { key: 'edit_key', path: '/list/#' } };
  const fill = () => {
    const cur = store.get(p.id);
    for (const [mode, m] of Object.entries(modes)) {
      const box = el.querySelector(`[data-mode="${mode}"]`);
      const url = cur[m.key] ? `${location.origin}${m.path}${cur[m.key]}` : '';
      const link = box.querySelector('.de-share-link');
      link.hidden = !url;
      link.querySelector('input').value = url;
      link.querySelector('[data-view]').href = url || '#';
    }
  };
  el.addEventListener('change', async (e) => {
    const wrap = e.target.closest('[data-mode]');
    if (!wrap) return;
    const box = e.target;
    const mode = wrap.dataset.mode;
    box.disabled = true;
    try {
      // Send any unsaved edits first, so they aren't caught up in a change from a visitor.
      if (current && current.editor) current.editor.flush();
      await store.flush().catch(() => {});
      const out = await api('PATCH', `/api/v1/pages/${p.id}`, { [mode]: box.checked });
      const cur = store.get(p.id);
      cur.share_key = out.share_key; cur.edit_key = out.edit_key; cur.rev = out.rev;
      const c = store.contents.get(p.id); if (c) c.rev = out.rev;
      store.saveTree();
      fill();
      renderHead(cur);
    } catch (err) { box.checked = !box.checked; toast(err.status ? err.message : 'Sharing needs a connection'); }
    box.disabled = false;
  });
  el.addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-copy]');
    if (copy) navigator.clipboard.writeText(copy.parentElement.querySelector('input').value).then(() => toast('Link copied'));
    if (e.target.closest('[data-yap]')) copyToYap(p);
  });
  fill();
  popover(anchor || $('[data-act="share"]', main) || main, el, { align: 'end', className: 'de-pop-share' });
}

async function copyToYap(p) {
  let content = [];
  try { content = p.kind === 'db' ? [] : (await store.content(p.id)).content; } catch { toast('This needs a connection'); return; }
  const md = `# ${titleOf(p)}\n\n${blocksToMd(content, { lookup })}`;
  try {
    const out = await api('POST', '/api/v1/park/yap', { title: titleOf(p), text: md });
    closeMenus();
    toast('Yap pad made', { action: 'Open', onAction: () => window.open(out.url, '_blank', 'noopener'), ms: 10000 });
  } catch (err) {
    toast(err.code === 'not_set_up' ? 'Park is not connected yet (see the README)' : err.message || 'Park could not be reached');
  }
}

export async function historyDialog(p) {
  const d = h(`<dialog class="de-dialog de-history"><div class="de-history-wrap"><aside><h2>Page history</h2><ul class="de-hlist"><li class="muted">Loading…</li></ul></aside>
    <section class="de-hpreview"><p class="muted">Pick a version to see it.</p></section></div>
    <div class="de-dialog-actions"><button type="button" class="btn" data-close>Close</button><button type="button" class="btn primary" data-restore disabled>Restore this version</button></div></dialog>`);
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.showModal();
  let chosen = null;
  d.querySelector('[data-close]').onclick = () => d.close();
  try {
    const { versions } = await api('GET', `/api/v1/pages/${p.id}/history`);
    const ul = d.querySelector('.de-hlist');
    ul.innerHTML = versions.length ? versions.map((v) => `<li><button type="button" class="de-hitem" data-h="${v.id}"><strong>${esc(dateTime(v.at))}</strong><span class="muted small">${esc(v.title || 'Untitled')}</span></button></li>`).join('') : '<li class="muted">No earlier versions yet. Dogear keeps one every 10 minutes while you edit, up to 50.</li>';
    ul.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-h]');
      if (!b) return;
      $$('.de-hitem', ul).forEach((x) => x.classList.toggle('active', x === b));
      const { version } = await api('GET', `/api/v1/history/${b.dataset.h}`);
      chosen = version;
      d.querySelector('.de-hpreview').innerHTML = `<h1>${esc(version.title || 'Untitled')}</h1><div class="rb-doc">${renderReadOnly(version.content, { lookup, fileUrl })}</div>`;
      d.querySelector('[data-restore]').disabled = false;
    });
  } catch (err) {
    d.querySelector('.de-hlist').innerHTML = `<li class="muted">${esc(err.status ? err.message : 'History needs a connection')}</li>`;
  }
  d.querySelector('[data-restore]').onclick = () => {
    if (!chosen) return;
    store.update(p.id, { title: chosen.title, content: chosen.content });
    d.close();
    store.dispatchEvent(new CustomEvent('reload', { detail: { id: p.id } })); // app.js shows it again if it's open
    toast('Restored. The version before it is in the history too.');
  };
}
