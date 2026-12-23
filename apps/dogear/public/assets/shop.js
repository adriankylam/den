// Shopping: Satchel's shopping lists, kept in step both ways (src/hub.js).
import { esc } from '/share/render.js';
import { api } from './store.js';
import { $, ICONS } from './ui.js';
import { pref, setPref, fail, errorBox, pageBar } from './hubparts.js';

export function mountShop(el, rest = '') {
  let alive = true;
  let listId = rest ? decodeURIComponent(rest) : pref('shopList', null);
  let data = null;
  let lists = null;
  let rev = 0;
  el.innerHTML = `${pageBar('🛒 Shopping')}<div class="sh-wrap"><p class="muted fd-pad">Loading…</p></div>`;
  const wrap = $('.sh-wrap', el);

  function drawPicker() {
    wrap.innerHTML = `<div class="sh-head"><h1>Shopping</h1></div>
      <ul class="sh-lists">${lists.map((l) => `<li><a href="#/shop/${esc(l.id)}"><b>${esc(l.name)}</b><small class="muted">${esc(l.household || '')}</small><span class="sh-open">${l.open || ''}</span></a></li>`).join('') || '<li class="muted">No lists yet. Make one in Satchel.</li>'}</ul>
      <p class="small"><a href="https://satchel.adrianlam.com/#/lists" target="_blank" rel="noopener">Open Satchel ↗</a></p>`;
  }
  function draw() {
    if (!data) return;
    const groups = new Map();
    const open = data.items.filter((i) => !i.checked);
    const done = data.items.filter((i) => i.checked);
    for (const i of open) { const a = i.aisle || 'Other'; if (!groups.has(a)) groups.set(a, []); groups.get(a).push(i); }
    const order = [...(data.aisles || []), ...[...groups.keys()].filter((a) => !(data.aisles || []).includes(a))].filter((a) => groups.has(a));
    const row = (i) => `<li class="sh-item${i.checked ? ' done' : ''}" data-id="${esc(i.id)}"><label><input type="checkbox" ${i.checked ? 'checked' : ''} data-act="sh-tick"><span><span class="sh-text">${esc(i.text)}</span>${i.note ? ` <small class="muted">${esc(i.note)}</small>` : ''}</span></label><button type="button" class="icon-btn tiny sh-del" data-act="sh-del" aria-label="Remove">${ICONS.close}</button></li>`;
    wrap.innerHTML = `<div class="sh-head">${lists && lists.length > 1 ? `<a class="icon-btn" href="#/shop" data-act="sh-all" data-back aria-label="All lists">${ICONS.back}</a>` : ''}<h1>${esc(data.list.name)}</h1><span class="de-grow"></span>
        <a class="icon-btn" href="${esc(data.list.url || 'https://satchel.adrianlam.com/#/lists')}" target="_blank" rel="noopener" aria-label="Open in Satchel" title="Open in Satchel">${ICONS.open}</a></div>
      <form class="sh-add" data-act="sh-add"><input type="text" name="t" placeholder="Add an item, e.g. 2 kg potatoes" autocomplete="off" enterkeyhint="done" aria-label="Add an item"><button type="submit" class="btn primary small">Add</button></form>
      ${data.list.recipes && data.list.recipes.length ? `<p class="muted small sh-recipes">For: ${data.list.recipes.map(esc).join(', ')}</p>` : ''}
      ${order.map((a) => `<section class="sh-aisle"><h2>${esc(a)}</h2><ul>${groups.get(a).map(row).join('')}</ul></section>`).join('') || '<p class="muted">Nothing to buy. 🎉</p>'}
      ${done.length ? `<details class="sh-done"${pref('shopDoneOpen', false) ? ' open' : ''}><summary>In the trolley (${done.length})</summary><ul>${done.map(row).join('')}</ul></details>` : ''}`;
    const d = $('.sh-done', wrap);
    if (d) d.addEventListener('toggle', () => setPref('shopDoneOpen', d.open));
  }
  async function load() {
    try {
      if (!lists) lists = (await api('GET', '/api/v1/shop/lists')).lists;
      if (!alive) return;
      if (!listId || !lists.some((l) => l.id === listId)) listId = lists.length === 1 ? lists[0].id : null;
      if (!listId) { drawPicker(); return; }
      setPref('shopList', listId);
      data = await api('GET', `/api/v1/shop/lists/${encodeURIComponent(listId)}`);
      rev = data.list.rev;
      if (alive) draw();
    } catch (err) { if (alive) wrap.innerHTML = errorBox(err, 'Shopping'); }
  }
  async function poll() {
    if (!alive || !listId || !data || document.visibilityState !== 'visible' || busy) return;
    try { const r = await api('GET', `/api/v1/shop/lists/${encodeURIComponent(listId)}/rev`); if (r.rev !== rev) { const keep = $('.sh-add input', wrap); const typed = keep ? keep.value : ''; data = await api('GET', `/api/v1/shop/lists/${encodeURIComponent(listId)}`); rev = data.list.rev; draw(); if (typed) { const i = $('.sh-add input', wrap); i.value = typed; } } } catch { /* offline */ }
  }
  let busy = 0;
  const onClick = async (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const li = a.closest('.sh-item');
    const it = li && data && data.items.find((x) => x.id === li.dataset.id);
    if (a.dataset.act === 'sh-tick' && it) {
      it.checked = a.checked; draw(); busy++;
      try { await api('PUT', `/api/v1/shop/items/${encodeURIComponent(it.id)}`, { checked: it.checked }); rev = -1; } catch (err) { it.checked = !it.checked; draw(); fail(err); } finally { busy--; }
    }
    if (a.dataset.act === 'sh-del' && it) {
      data.items = data.items.filter((x) => x !== it); draw(); busy++;
      try { await api('DELETE', `/api/v1/shop/items/${encodeURIComponent(it.id)}`); rev = -1; } catch (err) { fail(err); load(); } finally { busy--; }
    }
    if (a.dataset.act === 'sh-all') { e.preventDefault(); listId = null; setPref('shopList', null); data = null; location.hash = '#/shop/'; drawPicker(); }
    if (a.dataset.act === 'hb-retry') { lists = null; load(); }
  };
  const onSubmit = async (e) => {
    if (!e.target.matches('.sh-add')) return;
    e.preventDefault();
    const input = $('input', e.target);
    const text = input.value.trim();
    if (!text) return;
    input.value = ''; busy++;
    try { data = await api('POST', `/api/v1/shop/lists/${encodeURIComponent(listId)}/items`, { text }); rev = data.list.rev; draw(); $('.sh-add input', wrap).focus(); }
    catch (err) { input.value = text; fail(err); } finally { busy--; }
  };
  el.addEventListener('click', onClick);
  el.addEventListener('submit', onSubmit);
  const timer = setInterval(poll, 8000);
  load();
  return () => { alive = false; clearInterval(timer); el.removeEventListener('click', onClick); el.removeEventListener('submit', onSubmit); };
}
