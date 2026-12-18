// Tidy library: sends the ticked suggestions to /api/edit/tidy, then reloads the report.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const page = $('[data-tidy]');
if (page) {
  const status = $('[data-tidy-status]');
  for (const all of $$('[data-tidy-all]')) all.addEventListener('change', () => { for (const c of $$('ul input[type="checkbox"]', all.closest('section'))) c.checked = all.checked; });
  const btn = $('[data-tidy-apply]');
  if (btn) btn.addEventListener('click', async () => {
    const covers = $$('input[data-cover]:checked').map((c) => ({ id: +c.dataset.cover, symbol: c.dataset.symbol, color: c.dataset.color }));
    const shelves = $$('input[data-shelf-book]:checked').map((c) => ({ book_id: +c.dataset.shelfBook, shelf_id: c.dataset.shelfId ? +c.dataset.shelfId : null, shelf_name: c.dataset.shelfName }));
    if (!covers.length && !shelves.length) { status.textContent = 'Nothing is ticked.'; return; }
    btn.disabled = true; status.textContent = 'Applying…';
    try {
      const res = await fetch('/api/edit/tidy', { method: 'POST', headers: { 'content-type': 'application/json', 'x-scout': '1' }, body: JSON.stringify({ covers, shelves }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
      status.textContent = `Done: ${out.changed} change${out.changed === 1 ? '' : 's'}.`;
      setTimeout(() => location.reload(), 600);
    } catch (e) { status.textContent = e.message; status.classList.add('bad'); btn.disabled = false; }
  });
}
