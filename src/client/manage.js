// Forms for books, chapters and shelves, sorting a book, moving and copying pages, and the
// recycle bin. Each form is sent as JSON to /api/edit/* (see the data-api attribute).
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

async function api(method, url, data) {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-scout': '1' }, body: data === undefined ? undefined : JSON.stringify(data) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
  return out;
}
function say(form, text, bad) {
  let p = $('.form-msg', form);
  if (!p) { p = document.createElement('p'); p.className = 'form-msg'; p.setAttribute('role', 'alert'); $('.row-end', form).before(p); }
  p.textContent = text; p.classList.toggle('bad', !!bad);
}

// ---------- tags editor ----------
export function tagsOf(root) {
  return $$('.tag-row', root).map((r) => ({ name: $('[name="tag_name"]', r).value.trim(), value: $('[name="tag_value"]', r).value.trim() })).filter((t) => t.name);
}
document.addEventListener('click', (e) => {
  const add = e.target.closest('[data-tag-add]');
  if (add) { const rows = add.previousElementSibling; const r = $('.tag-row:last-child', rows).cloneNode(true); $$('input', r).forEach((i) => { i.value = ''; }); rows.append(r); $('input', r).focus(); }
  const rm = e.target.closest('[data-tag-remove]');
  if (rm) { const rows = rm.closest('[data-tags]'); if ($$('.tag-row', rows).length > 1) rm.closest('.tag-row').remove(); else $$('input', rm.closest('.tag-row')).forEach((i) => { i.value = ''; }); }
});

// ---------- forms ----------
for (const form of $$('form[data-api]')) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const [method, url] = form.dataset.api.split(' ');
    const data = {};
    for (const el of form.elements) {
      if (!el.name || el.name.startsWith('tag_')) continue;
      if (el.type === 'checkbox') { if (el.name === 'shelves' || el.name === 'books') { data[el.name] = data[el.name] || []; if (el.checked) data[el.name].push(el.value); } else data[el.name] = el.checked; continue; }
      if (el.type === 'radio') { if (el.checked) data[el.name] = el.value; continue; }
      data[el.name] = el.value;
    }
    if ($('[data-tags]', form)) data.tags = tagsOf(form);
    const btn = $('button[type="submit"]', form); btn.disabled = true;
    try {
      const r = await api(method, url, data);
      const go = form.dataset.go;
      location.href = r.url || (go === 'book' ? `/books/${r.slug}` : go === 'chapter' ? `/books/${r.book_slug}/chapter/${r.slug}` : go === 'shelf' ? `/shelves/${r.slug}` : '/');
    } catch (err) { say(form, err.message, true); btn.disabled = false; }
  });
}

// ---------- cover preview ----------
const preview = $('[data-cover-preview]');
if (preview) {
  const update = () => {
    const sym = $('input[name="cover_symbol"]:checked'); const col = $('input[name="cover_color"]:checked');
    if (!sym || !col) return;
    for (const svg of $$('svg', preview)) {
      const src = $(`input[name="cover_symbol"][value="${sym.value}"]`).parentElement.querySelector('svg');
      const dark = svg.classList.contains('cov-d');
      const groups = $$('g', src).map((g) => g.innerHTML);
      $$('g', svg).forEach((g, i) => { g.innerHTML = groups[i].replace(/stroke="#[0-9A-Fa-f]{6}"/g, `stroke="${dark ? '#F1ECE0' : '#2A2A2A'}"`); });
      const swipe = $$('path', svg).find((p) => p.getAttribute('opacity'));
      if (swipe) swipe.setAttribute('fill', col.value);
    }
  };
  for (const i of $$('input[name="cover_symbol"], input[name="cover_color"]')) i.addEventListener('change', update);
}

// ---------- drag to sort (shelf books, the book's order) ----------
function draggable(list, { nested = false } = {}) {
  let drag = null;
  list.addEventListener('dragstart', (e) => { drag = e.target.closest('[draggable="true"]'); if (!drag) return; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); requestAnimationFrame(() => drag.classList.add('dragging')); e.stopPropagation(); });
  list.addEventListener('dragend', () => { if (drag) drag.classList.remove('dragging'); drag = null; });
  list.addEventListener('dragover', (e) => {
    if (!drag) return; e.preventDefault();
    let host = e.target.closest('ol'); if (!host || !list.contains(host) && host !== list) host = list;
    if (nested && drag.dataset.type === 'chapter') host = list; // chapters stay at the top level
    const after = [...host.children].filter((c) => c !== drag && c.matches('[draggable]')).find((c) => { const r = c.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    if (after) host.insertBefore(drag, after); else host.append(drag);
  });
}
const shelfList = $('[data-sortable]'); if (shelfList) draggable(shelfList);

const sortForm = $('form[data-sort]');
if (sortForm) {
  const root = $('[data-sort-root]', sortForm);
  draggable(root, { nested: true });
  // Arrows for touch screens and keyboards.
  for (const li of $$('[draggable]', root)) {
    const box = document.createElement('span'); box.className = 'moves';
    for (const [dir, label] of [['up', 'Move up'], ['down', 'Move down']]) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'icon-btn'; b.textContent = dir === 'up' ? '↑' : '↓'; b.setAttribute('aria-label', label);
      b.addEventListener('click', () => {
        const sib = dir === 'up' ? li.previousElementSibling : li.nextElementSibling;
        if (sib) { if (dir === 'up') sib.before(li); else sib.after(li); return; }
        // At the end of a chapter: step out into the book; at the edge of the book next to a chapter: step in.
        const parentCh = li.parentElement.closest('.s-chapter');
        if (li.dataset.type === 'page' && parentCh) { if (dir === 'up') parentCh.before(li); else parentCh.after(li); }
      });
      box.append(b);
    }
    (li.querySelector('.s-head') || li).append(box);
  }
  sortForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const order = [...root.children].map((li) => (li.dataset.type === 'chapter' ? { type: 'chapter', id: +li.dataset.id, pages: $$('.s-pages > li', li).map((p) => +p.dataset.id) } : { type: 'page', id: +li.dataset.id }));
    try { await api('PUT', `/api/edit/books/${sortForm.dataset.sort}/sort`, { order }); location.href = sortForm.dataset.after; } catch (err) { $('[data-sort-status]').textContent = err.message; }
  });
}

// ---------- move/copy: chapters of the chosen book ----------
const bookPick = $('[data-book-pick]'); const chPick = $('[data-chapter-pick]');
if (bookPick && chPick) {
  const sync = () => { for (const o of $$('option[data-book]', chPick)) { o.hidden = o.dataset.book !== bookPick.value; if (o.hidden && o.selected) chPick.value = ''; } };
  bookPick.addEventListener('change', sync); sync();
}

// ---------- recycle bin ----------
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-bin]'); if (!b) return;
  const [action, kind, id] = b.dataset.bin.split(':');
  if (action === 'purge' && !confirm('Delete this for good? This cannot be undone.')) return;
  try { await api('POST', `/api/edit/bin/${action}`, { kind, id: +id }); b.closest('li').remove(); } catch (err) { alert(err.message); }
});
