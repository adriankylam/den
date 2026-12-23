// Quick find (Ctrl+K): page titles on this device, then the text of pages, then the other apps.
import { esc } from '/share/render.js';
import { store, api } from './store.js';
import { $, h, ICONS, debounce } from './ui.js';
import { recent, openPage } from './shell.js';
import { titleOf, iconOf, pathOf, findPages, newPage } from './pages.js';

export function quickFind() {
  if ($('.de-find')) return;
  const d = h(`<dialog class="de-dialog de-find" aria-label="Find a page"><div class="de-find-top">${ICONS.search}<input type="text" placeholder="${store.isOwner ? 'Search pages and your other apps…' : 'Find a page, or search inside pages…'}" aria-label="Search"></div><div class="de-find-list" role="listbox"></div><div class="de-find-foot muted small">↑↓ to move · Enter to open · Ctrl+Enter for a new page with this title</div></dialog>`);
  document.body.append(d);
  const input = d.querySelector('input');
  const list = d.querySelector('.de-find-list');
  let items = [];
  let idx = 0;
  let full = [];
  let apps = []; // the owner's other apps: [{ name, results, failed }]
  let seq = 0;
  const draw = () => {
    const q = input.value.trim();
    const titles = q ? findPages(q, 12) : recent.map((id) => store.get(id)).filter((p) => p && !p.trashed_at).slice(0, 10).map((p) => ({ ...p, path: pathOf(p) }));
    const seen = new Set(titles.map((p) => p.id));
    items = [...titles.map((p) => ({ p })), ...full.filter((r) => !seen.has(r.id) && store.get(r.id)).map((r) => ({ p: { ...store.get(r.id), path: pathOf(store.get(r.id)) }, snippet: r.snippet }))];
    if (q) items.push({ create: q });
    const own = items.length;
    if (q) for (const g of apps) for (const r of g.results) items.push({ ext: r, app: g.name });
    idx = Math.min(idx, Math.max(0, items.length - 1));
    list.innerHTML = (q ? '' : '<div class="de-menu-head">Recent</div>') + items.map((it, i) => it.ext
      ? `${i === own ? '<div class="de-menu-head">In your other apps</div>' : ''}<button type="button" class="de-mi${i === idx ? ' active' : ''}" data-i="${i}"><span class="de-mi-icon">${ICONS.open}</span><span class="de-mi-label">${esc(it.ext.title)}${it.ext.text ? `<small class="de-snip">${esc(it.ext.text)}</small>` : ''}</span><span class="de-mi-hint">${esc(it.app)} · ${esc(it.ext.kind)}</span></button>`
      : it.create
      ? `<button type="button" class="de-mi${i === idx ? ' active' : ''}" data-i="${i}"><span class="de-mi-icon">${ICONS.plus}</span><span class="de-mi-label">New page "${esc(it.create)}"</span></button>`
      : `<button type="button" class="de-mi${i === idx ? ' active' : ''}" data-i="${i}"><span class="de-mi-icon">${esc(iconOf(it.p))}</span><span class="de-mi-label">${esc(titleOf(it.p))}${it.snippet ? `<small class="de-snip">${esc(it.snippet).replace(/\[\[/g, '<mark>').replace(/\]\]/g, '</mark>')}</small>` : ''}</span><span class="de-mi-hint">${esc(it.p.path || '')}</span></button>`).join('')
      + (q && apps.some((g) => g.failed) ? `<p class="muted small de-find-note">${esc(apps.filter((g) => g.failed).map((g) => g.name).join(', '))} didn't answer.</p>` : '');
    list.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  };
  const searchServer = debounce(async () => {
    const q = input.value.trim();
    const my = ++seq;
    if (q.length < 2) { full = []; draw(); return; }
    try { const out = await api('GET', `/api/v1/search?q=${encodeURIComponent(q)}`); if (my === seq) { full = out.results; draw(); } } catch { /* offline: titles only */ }
  }, 250);
  // The other apps are asked once typing stops, from three characters, to keep database reads low.
  let appSeq = 0;
  const searchApps = debounce(async () => {
    if (!d.isConnected) return; // closed while waiting
    const q = input.value.trim();
    const my = ++appSeq;
    if (q.length < 3) { if (apps.length) { apps = []; draw(); } return; }
    try { const out = await api('GET', `/api/v1/find?q=${encodeURIComponent(q)}`); if (my === appSeq && d.isConnected) { apps = out.groups; draw(); } } catch { /* offline: only pages */ }
  }, 600);
  const pick = (i, newTab) => {
    const it = items[i];
    if (!it) return;
    d.close();
    if (it.create) newPage({ title: it.create });
    else if (it.ext) { if (it.ext.url.startsWith('#')) location.hash = it.ext.url; else window.open(it.ext.url, '_blank', 'noopener'); }
    else if (newTab) window.open(`#/p/${it.p.id}`, '_blank');
    else openPage(it.p.id);
  };
  input.addEventListener('input', () => { idx = 0; apps = []; draw(); searchServer(); if (store.isOwner) searchApps(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
    if (e.key === 'Enter') { e.preventDefault(); if ((e.ctrlKey || e.metaKey) && input.value.trim()) { d.close(); newPage({ title: input.value.trim() }); } else pick(idx, e.shiftKey); }
  });
  list.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) pick(Number(b.dataset.i)); });
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.showModal();
  draw();
}
