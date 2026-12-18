// Scout's page script: search, the book menu on phones, "on this page", keyboard keys,
// reading settings, checklists, favourites, delete/restore buttons and saving a book for
// offline reading. Pages work without it; this only adds to them.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const owner = document.documentElement.hasAttribute('data-owner');

export async function api(method, url, data) {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-scout': '1' }, body: data === undefined ? undefined : JSON.stringify(data) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
  return out;
}
export function toast(text, bad = false) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = text; t.classList.toggle('bad', bad); t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), bad ? 6000 : 2600);
}

// ---------- times: "3 h ago" ----------
function ago(d) {
  const s = (Date.now() - d) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 2) return 'yesterday';
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} days ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
for (const t of $$('time[datetime]')) {
  const d = new Date(t.getAttribute('datetime'));
  if (isNaN(d)) continue;
  t.title = d.toLocaleString();
  if (!t.hasAttribute('data-abs')) t.textContent = ago(d);
}

// ---------- search dialog ----------
const dlg = $('#search-dialog');
const input = $('[data-search-input]');
const box = $('[data-results]');
let sel = -1; let timer; let last = '';
function openSearch() { if (!dlg.open) dlg.showModal(); input.focus(); input.select(); }
function pick(i) { const items = $$('a', box); sel = Math.max(-1, Math.min(items.length - 1, i)); items.forEach((a, k) => a.setAttribute('aria-selected', k === sel)); if (items[sel]) items[sel].scrollIntoView({ block: 'nearest' }); }
async function run(q) {
  if (q === last) return; last = q;
  if (!q.trim()) { box.innerHTML = ''; return; }
  try {
    const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`).then((x) => x.json());
    if (q !== last) return;
    box.replaceChildren(...(r.results || []).map((x) => {
      const a = document.createElement('a'); a.href = x.url; a.setAttribute('role', 'option');
      const s = document.createElement('strong'); s.textContent = x.name;
      const w = document.createElement('small'); w.textContent = x.where;
      const p = document.createElement('span'); p.textContent = x.snip ? x.snip.slice(0, 140) : '';
      a.append(s, w, p); return a;
    }));
    if (!r.results?.length) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = navigator.onLine ? 'Nothing found. Press Enter for the full search.' : "Search needs a connection; you're offline."; box.append(p); }
    sel = -1; pick(0);
  } catch { box.innerHTML = '<p class="empty">Search needs a connection.</p>'; }
}
if (dlg) {
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => run(input.value), 140); });
  input.addEventListener('keydown', (e) => {
    const items = $$('a', box);
    if (e.key === 'ArrowDown') { e.preventDefault(); pick(sel + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); pick(sel - 1); }
    else if (e.key === 'Enter' && sel >= 0 && items[sel] && !e.shiftKey) { e.preventDefault(); location.href = items[sel].href; }
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  $$('[data-search-open]').forEach((b) => b.addEventListener('click', openSearch));
}

// ---------- reading settings ----------
const prefsDlg = $('#prefs-dialog');
const loadPrefs = () => { try { return JSON.parse(localStorage.getItem('scout-prefs') || '{}'); } catch { return {}; } };
function applyPrefs(p) {
  const d = document.documentElement;
  for (const k of ['size', 'width', 'font', 'leading']) { if (p[k]) d.setAttribute(`data-${k}`, p[k]); else d.removeAttribute(`data-${k}`); }
  d.toggleAttribute('data-focus', !!p.focus);
  for (const seg of $$('[data-pref]', prefsDlg)) for (const b of $$('button', seg)) b.setAttribute('aria-pressed', (p[seg.dataset.pref] || { size: 'm', width: 'normal', font: 'sans', leading: 'normal' }[seg.dataset.pref]) === b.value);
  const f = $('[data-pref-focus]', prefsDlg); if (f) f.checked = !!p.focus;
}
function savePrefs(p) { try { localStorage.setItem('scout-prefs', JSON.stringify(p)); } catch { /* ignore */ } applyPrefs(p); }
if (prefsDlg) {
  applyPrefs(loadPrefs());
  $$('[data-prefs]').forEach((b) => b.addEventListener('click', () => prefsDlg.showModal()));
  for (const seg of $$('[data-pref]', prefsDlg)) seg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) savePrefs({ ...loadPrefs(), [seg.dataset.pref]: b.value }); });
  $('[data-pref-focus]', prefsDlg).addEventListener('change', (e) => savePrefs({ ...loadPrefs(), focus: e.target.checked }));
  $('[data-prefs-reset]', prefsDlg).addEventListener('click', () => savePrefs({}));
  $('[data-close]', prefsDlg).addEventListener('click', () => prefsDlg.close());
  prefsDlg.addEventListener('click', (e) => { if (e.target === prefsDlg) prefsDlg.close(); });
}

// ---------- the book menu (phone) and the side tree ----------
const side = $('#side');
const menuBtn = $('[data-menu]');
if (side && menuBtn) {
  menuBtn.hidden = false;
  const set = (open) => { document.body.classList.toggle('side-open', open); menuBtn.setAttribute('aria-expanded', open); };
  menuBtn.addEventListener('click', () => set(!document.body.classList.contains('side-open')));
  document.addEventListener('click', (e) => { if (document.body.classList.contains('side-open') && !side.contains(e.target) && !menuBtn.contains(e.target)) set(false); });
  const cur = $('[aria-current="page"]', side); if (cur) cur.scrollIntoView({ block: 'center' });
}
for (const t of $$('.twist')) t.addEventListener('click', () => { const li = t.closest('.branch'); const open = !li.classList.contains('open'); li.classList.toggle('open', open); t.setAttribute('aria-expanded', open); });
const filter = $('[data-side-filter]');
if (filter) filter.addEventListener('input', () => {
  const q = filter.value.trim().toLowerCase();
  for (const li of $$('.tree > li', side)) {
    if (li.classList.contains('branch')) {
      let any = false;
      for (const x of $$('ul li', li)) { const hit = !q || x.textContent.toLowerCase().includes(q); x.hidden = !hit; any ||= hit; }
      const head = $('.group', li).textContent.toLowerCase().includes(q);
      li.hidden = !(any || head); if (q) li.classList.add('open');
      if (head) for (const x of $$('ul li', li)) x.hidden = false;
    } else li.hidden = !!q && !li.textContent.toLowerCase().includes(q);
  }
});

// ---------- "on this page" follows the reading ----------
const tocLinks = $$('.toc a[href^="#"]');
if (tocLinks.length && 'IntersectionObserver' in window) {
  const map = new Map(tocLinks.map((a) => [decodeURIComponent(a.getAttribute('href').slice(1)), a]));
  const seen = new Set();
  const io = new IntersectionObserver((es) => {
    for (const e of es) { if (e.isIntersecting) seen.add(e.target.id); else seen.delete(e.target.id); }
    const first = [...map.keys()].find((id) => seen.has(id));
    if (first) tocLinks.forEach((a) => a.classList.toggle('on', a === map.get(first)));
  }, { rootMargin: '-60px 0px -60% 0px' });
  for (const id of map.keys()) { const h = document.getElementById(id); if (h) io.observe(h); }
}

// ---------- keys ----------
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target; if (t.closest('input, textarea, select, [contenteditable="true"], dialog[open]')) return;
  const go = (sel) => { const a = $(sel); if (a) { e.preventDefault(); location.href = a.href; } };
  if (e.key === '/') { e.preventDefault(); openSearch(); }
  else if (e.key === '[') go('.pager a.prev');
  else if (e.key === ']') go('.pager a.next');
  else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); savePrefs({ ...loadPrefs(), focus: !loadPrefs().focus }); toast(loadPrefs().focus ? 'Focus mode on (F to leave)' : 'Focus mode off'); }
  else if (e.key === 'a' || e.key === 'A') { if (prefsDlg) { e.preventDefault(); prefsDlg.showModal(); } }
  else if (owner && (e.key === 'e' || e.key === 'E')) go('[data-edit]');
  else if (owner && (e.key === 'n' || e.key === 'N')) go('[data-new-page]');
});

// ---------- small buttons ----------
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button, a'); if (!b) return;
  if (b.matches('[data-print]')) { e.preventDefault(); window.print(); }
  else if (b.matches('[data-copy-link]')) { try { await navigator.clipboard.writeText(location.href.split('?')[0]); toast('Link copied'); } catch { toast('Copy the address from the address bar', true); } }
  else if (b.matches('[data-fav]')) {
    const [kind, id] = b.dataset.fav.split(':'); const on = b.getAttribute('aria-pressed') !== 'true';
    try { await api('POST', '/api/edit/favourites', { kind, id: +id, on }); b.setAttribute('aria-pressed', on); b.classList.toggle('on', on); toast(on ? 'Added to favourites' : 'Removed from favourites'); } catch (err) { toast(err.message, true); }
  } else if (b.matches('[data-delete]')) {
    const [kind, id] = b.dataset.delete.split(':');
    let keep = '';
    if (b.hasAttribute('data-ask-keep')) { const k = confirm('Keep the pages in this chapter? OK keeps them in the book; Cancel sends them to the recycle bin with the chapter.'); keep = k ? '?keep=1' : ''; }
    if (!confirm(`Delete this ${kind}? It goes to the recycle bin for 30 days.`)) return;
    try { await api('DELETE', `/api/edit/${kind === 'shelf' ? 'shelves' : kind + 's'}/${id}${keep}`); location.href = b.dataset.after || '/'; } catch (err) { toast(err.message, true); }
  } else if (b.matches('[data-restore]')) {
    const [id, n] = b.dataset.restore.split(':');
    if (!confirm(`Restore revision ${n}? It becomes a new revision; nothing is lost.`)) return;
    try { await api('POST', `/api/edit/pages/${id}/restore`, { number: +n }); location.href = location.pathname.replace(/\/revisions$/, ''); } catch (err) { toast(err.message, true); }
  } else if (b.matches('[data-offline-book]')) saveOffline(b);
});
// Close an open menu when clicking elsewhere.
document.addEventListener('click', (e) => { for (const d of $$('details.new-menu[open], details.menu-btn-wrap[open]')) if (!d.contains(e.target)) d.open = false; });

// ---------- checklists ----------
const art = $('article.page[data-checks]');
if (art) {
  const items = $$('.prose ul.checklist > li, .prose ol.checklist > li', art);
  const key = `scout-checks-${art.dataset.page}`;
  const bar = $('.checks-bar', art);
  let state = owner ? JSON.parse(art.dataset.checks || 'null') : (() => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } })();
  const apply = () => {
    let done = 0;
    items.forEach((li, i) => { const on = state ? !!state[i] : li.dataset.checked === 'true'; li.dataset.checked = on; li.setAttribute('aria-checked', on); if (on) done++; });
    $('[data-checks-count]', art).textContent = `${done} of ${items.length} done`;
    bar.hidden = false;
  };
  let saveT;
  const save = () => {
    if (owner) { clearTimeout(saveT); saveT = setTimeout(() => api('PUT', `/api/edit/pages/${art.dataset.page}/checks`, { checks: state }).catch((e) => toast(e.message, true)), 400); }
    else try { if (state) localStorage.setItem(key, JSON.stringify(state)); else localStorage.removeItem(key); } catch { /* ignore */ }
  };
  items.forEach((li, i) => {
    li.setAttribute('role', 'checkbox'); li.tabIndex = 0;
    const flip = (e) => { if (e.target.closest('a')) return; state = state || Object.fromEntries(items.map((x, k) => [k, x.dataset.checked === 'true'])); state[i] = !state[i]; apply(); save(); };
    li.addEventListener('click', flip);
    li.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(e); } });
  });
  $('[data-checks-reset]', art).addEventListener('click', () => { state = Object.fromEntries(items.map((x, k) => [k, false])); apply(); save(); });
  apply();
}

// ---------- save a book for offline reading ----------
async function saveOffline(b) {
  const pages = JSON.parse(b.dataset.pages || '[]');
  if (!('caches' in window) || !navigator.serviceWorker?.controller) { toast('Offline reading needs this page to be loaded once more (the offline helper is still starting). Try again in a moment.', true); return; }
  const cache = await caches.open('scout-v2');
  const label = $('span', b); const was = label.textContent; let n = 0;
  b.disabled = true;
  for (const url of [location.pathname, ...pages]) {
    try { const res = await fetch(url, { credentials: 'same-origin' }); if (res.ok) { await cache.put(url, res.clone()); for (const m of (await res.text()).matchAll(/<img[^>]+src="(\/files\/[^"]+)"/g)) { const r2 = await fetch(m[1]).catch(() => null); if (r2 && r2.ok) await cache.put(m[1], r2); } } } catch { /* keep going */ }
    label.textContent = `Saving ${++n} of ${pages.length + 1}…`;
  }
  b.disabled = false; label.textContent = 'Saved for offline'; toast(`Saved ${pages.length} pages: they open without a connection on this device.`);
  setTimeout(() => { label.textContent = was; }, 4000);
}

// ---------- ask the wiki (owner, search page) ----------
const askForm = $('[data-ask]');
if (askForm) {
  askForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = $('[data-ask-answer]', askForm); const btnEl = $('button', askForm);
    const question = askForm.elements.question.value.trim(); if (!question) return;
    out.hidden = false; out.textContent = 'Reading your pages…'; btnEl.disabled = true;
    try {
      const r = await api('POST', '/api/edit/ask', { question });
      out.replaceChildren();
      for (const para of r.answer.split(/\n{2,}/)) {
        const p = document.createElement('p');
        // Plain text, with [n] turned into links to the cited page.
        for (const part of para.split(/(\[\d+\])/)) {
          const m = /^\[(\d+)\]$/.exec(part); const src = m && r.sources[+m[1] - 1];
          if (src) { const sup = document.createElement('sup'); const a = document.createElement('a'); a.href = src.path; a.textContent = part; a.title = src.name; sup.append(a); p.append(sup); } else p.append(part);
        }
        out.append(p);
      }
      if (r.sources.length) {
        const ol = document.createElement('ol');
        for (const s of r.sources) { const li = document.createElement('li'); const a = document.createElement('a'); a.href = s.path; a.textContent = s.name; li.append(a, ` · ${s.book}`); ol.append(li); }
        out.append(ol);
      }
    } catch (err) { out.textContent = err.message; }
    btnEl.disabled = false;
  });
}
