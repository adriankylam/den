// The book form's cover picker: every shared symbol, grouped, with a search box, a Suggest
// button and a live preview. On a new book the cover follows the name as it is typed, until
// a symbol or colour is chosen by hand.
import { SYMBOLS, GROUPS, search, suggestCover, coverSvg } from '/assets/covers.4d0579f8.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const box = $('[data-symbols]');
if (box) {
  const form = box.closest('form');
  const grid = $('[data-symbol-grid]', box);
  const preview = $('[data-cover-preview]', form);
  const note = $('[data-suggest-note]', box);
  let current = box.dataset.current || 'book';
  let auto = box.hasAttribute('data-auto');

  const line = (k) => {
    const s = SYMBOLS[k];
    const paths = s.parts.map(([kind, d, w]) => `<path d="${d}" stroke-width="${(kind === 's' || kind === 'a' ? (w || 6) : 4.2) * 0.85}"/>`).join('');
    return `<svg viewBox="0 0 100 100" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${paths}</g></svg>`;
  };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const tile = (k) => `<label class="symbol" title="${esc(SYMBOLS[k].name)}"><input type="radio" name="cover_symbol" value="${k}"${k === current ? ' checked' : ''} aria-label="${esc(SYMBOLS[k].name)}">${line(k)}</label>`;

  const draw = (q = '') => {
    const keys = q.trim() ? search(q) : null;
    if (keys) {
      grid.innerHTML = keys.length ? `<div class="symbol-row">${keys.map(tile).join('')}</div>` : '<p class="muted small">No symbol matches that. Try a broader word, like "home" or "money".</p>';
    } else {
      grid.innerHTML = GROUPS.map((g) => {
        const ks = Object.keys(SYMBOLS).filter((k) => SYMBOLS[k].group === g);
        return ks.length ? `<h3 class="symbol-group">${g}</h3><div class="symbol-row">${ks.map(tile).join('')}</div>` : '';
      }).join('');
    }
    // keep the chosen symbol in the form even when the search hides it
    if (!$(`input[name="cover_symbol"][value="${current}"]`, grid)) grid.insertAdjacentHTML('beforeend', `<input type="hidden" name="cover_symbol" value="${esc(current)}">`);
  };

  const color = () => ($('input[name="cover_color"]:checked', form) || {}).value || '#475569';
  const show = () => {
    if (!preview) return;
    const c = { symbol: current, color: color() };
    preview.innerHTML = `<span class="cover">${coverSvg(c, { uid: 'pvl' }).replace('<svg', '<svg class="cov-l"')}${coverSvg(c, { uid: 'pvd', dark: true }).replace('<svg', '<svg class="cov-d"')}</span>`;
  };
  const choose = (k, col) => {
    current = k;
    if (col) { const r = $(`input[name="cover_color"][value="${col}"]`, form); if (r) r.checked = true; }
    const r = $(`input[name="cover_symbol"][value="${k}"]`, grid); if (r) r.checked = true; else draw($('[data-symbol-search]', box).value);
    show();
  };
  const fromForm = () => ({
    name: form.name?.value || '',
    description: form.description?.value || '',
    tags: $$('[data-tags] .tag-row', form).map((r) => ({ name: $('input[name="tag_name"]', r).value, value: $('input[name="tag_value"]', r).value })).filter((t) => t.name),
  });
  const suggestNow = (quiet) => {
    const s = suggestCover(fromForm());
    choose(s.symbol, s.color);
    if (note) note.textContent = s.symbol === 'book' && !s.sure ? (quiet ? note.textContent : 'Nothing clear fits yet, so it stays an open book. Try a word in the name or a tag.') : `Suggested: ${SYMBOLS[s.symbol].name}.`;
  };

  draw(); show();
  grid.addEventListener('change', (e) => { if (e.target.name === 'cover_symbol') { current = e.target.value; auto = false; show(); } });
  for (const r of $$('input[name="cover_color"]', form)) r.addEventListener('change', () => { auto = false; show(); });
  $('[data-symbol-search]', box).addEventListener('input', (e) => draw(e.target.value));
  $('[data-suggest]', box).addEventListener('click', () => suggestNow(false));
  if (auto && form.name) {
    let t = 0;
    form.name.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { if (auto) suggestNow(true); }, 250); });
  }
}
