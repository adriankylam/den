// Tidy library: sends the ticked suggestions to /api/edit/tidy, then reloads the report.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const page = $('[data-tidy]');
if (page) {
  const status = $('[data-tidy-status]');
  for (const all of $$('[data-tidy-all]')) all.addEventListener('change', () => { for (const c of $$('ul input[type="checkbox"]', all.closest('section'))) c.checked = all.checked; });
  // Typing in a description ticks its row.
  for (const t of $$('[data-desc-text]')) t.addEventListener('input', () => { const c = $(`[data-desc="${t.dataset.descText}"]`); if (c) c.checked = !!t.value.trim(); });
  const btn = $('[data-tidy-apply]');
  if (btn) btn.addEventListener('click', async () => {
    const covers = $$('input[data-cover]:checked').map((c) => ({ id: +c.dataset.cover, symbol: c.dataset.symbol, color: c.dataset.color }));
    const shelves = $$('input[data-shelf-book]:checked').map((c) => ({ book_id: +c.dataset.shelfBook, shelf_id: c.dataset.shelfId ? +c.dataset.shelfId : null, shelf_name: c.dataset.shelfName }));
    const descriptions = $$('input[data-desc]:checked').map((c) => ({ id: +c.dataset.desc, description: $(`[data-desc-text="${c.dataset.desc}"]`).value.trim() })).filter((d) => d.description);
    const tags = $$('input[data-tag-kind]:checked').map((c) => ({ kind: c.dataset.tagKind, id: +c.dataset.tagId, name: c.dataset.tagName, value: c.dataset.tagValue }));
    if (!covers.length && !shelves.length && !descriptions.length && !tags.length) { status.textContent = 'Nothing is ticked.'; return; }
    btn.disabled = true; status.textContent = 'Applying…';
    try {
      const res = await fetch('/api/edit/tidy', { method: 'POST', headers: { 'content-type': 'application/json', 'x-scout': '1' }, body: JSON.stringify({ covers, shelves, descriptions, tags }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
      status.textContent = `Done: ${out.changed} change${out.changed === 1 ? '' : 's'}.`;
      setTimeout(() => location.reload(), 600);
    } catch (e) { status.textContent = e.message; status.classList.add('bad'); btn.disabled = false; }
  });
}
