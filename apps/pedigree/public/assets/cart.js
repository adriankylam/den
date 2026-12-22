// The clippings cart (webtrees "clippings"): collect people, branches and their records, then
// download just that part of the tree as GEDCOM (or a ZIP with the pictures). Kept on this
// device, per tree. Only what you can see goes in, so private people stay out.
import { esc, $, ICONS, toast, confirmDialog } from './ui.js';
import { state, kvGet, kvPut } from './store.js';
import { T, href, recLink, nameOf } from './fmt.js';
import { exportFile } from './transfer.js';

const key = () => `cart:${state.treeId}`;
let cache = null;
async function load() { if (!cache || cache.tree !== state.treeId) cache = { tree: state.treeId, set: new Set((await kvGet(key())) || []) }; return cache.set; }
async function save(set) { cache = { tree: state.treeId, set }; await kvPut(key(), [...set]); window.dispatchEvent(new Event('pg-cart')); }
export async function cartSize() { return (await load()).size; }

// Add people, and optionally their close family, ancestors or descendants.
export async function addToCart(xs, { family = false, ancestors = 0, descendants = 0 } = {}) {
  const t = T();
  const set = await load();
  const before = set.size;
  const add = (x) => { if (x && t.has(x) && !t.get(x).stub) set.add(x); };
  const addFam = (f) => { if (!t.has(f) || t.get(f).stub) return; set.add(f); };
  const walkUp = (x, n) => { if (n < 0 || !x) return; add(x); for (const f of t.famc(x)) { addFam(f); const fam = t.family(f); walkUp(fam.husb, n - 1); walkUp(fam.wife, n - 1); } };
  const walkDown = (x, n) => { if (n < 0 || !x) return; add(x); for (const f of t.fams(x)) { addFam(f); const fam = t.family(f); add(t.spouse(f, x)); for (const c of fam.chil) walkDown(c, n - 1); } };
  for (const x of xs) {
    add(x);
    if (family) { for (const f of [...t.famc(x), ...t.fams(x)]) { addFam(f); const fam = t.family(f); [fam.husb, fam.wife, ...fam.chil].forEach(add); } }
    if (ancestors) walkUp(x, ancestors);
    if (descendants) walkDown(x, descendants);
  }
  // Records the people and families use: sources, notes, pictures, repositories.
  for (let pass = 0; pass < 2; pass++) {
    for (const x of [...set]) for (const [, y] of t.sum(x).links) { const r = t.get(y); if (r && !r.stub && !['INDI', 'FAM'].includes(r.type)) set.add(y); }
  }
  await save(set);
  toast(`${set.size - before} records added to the clippings cart`, { action: 'Open', onAction: () => { location.hash = href('/cart'); } });
}

export function cartPage() {
  return { title: 'Clippings cart', html: '<div class="pg-page wide"><div data-cart><p class="muted">Loading…</p></div></div>', wire: (el) => draw($('[data-cart]', el)) };
}

async function draw(box) {
  const set = await load();
  const t = T();
  for (const x of [...set]) if (!t.has(x)) set.delete(x);
  const by = (type) => [...set].filter((x) => t.get(x).type === type).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const people = by('INDI');
  const groups = [['People', people], ['Families', by('FAM')], ['Sources', by('SOUR')], ['Pictures and documents', by('OBJE')], ['Notes', by('NOTE')], ['Repositories', by('REPO')]];
  box.innerHTML = `<div class="pg-chart-head"><h1>Clippings cart <span class="muted">${set.size}</span></h1><span class="pg-grow"></span>
    ${set.size ? `<button type="button" class="btn primary" data-dl>${ICONS.export}<span>Download GEDCOM</span></button><button type="button" class="btn" data-zip>${ICONS.export}<span>With pictures (ZIP)</span></button><button type="button" class="btn ghost" data-empty>Empty</button>` : ''}</div>
    <p class="muted small">Collect people and branches from their pages (⋯ › Add to clippings cart), then download only that part of the tree, for example to share one branch with a cousin. Private people are never added.</p>
    ${set.size ? groups.filter(([, l]) => l.length).map(([title, l]) => `<h2>${title} <span class="muted">${l.length}</span></h2><ul class="pg-list cols">${l.map((x) => `<li>${recLink(x)} <button type="button" class="icon-btn tiny" data-rm="${esc(x)}" aria-label="Remove">×</button></li>`).join('')}</ul>`).join('') : '<p>The cart is empty.</p>'}`;
  const dl = (media) => exportFile({ only: new Set(set), media, fileName: `${state.info.name} clippings`, onProgress: (m) => toast(m, { ms: 1500 }) });
  const b1 = $('[data-dl]', box); if (b1) b1.onclick = () => dl(false);
  const b2 = $('[data-zip]', box); if (b2) b2.onclick = () => dl(true);
  const b3 = $('[data-empty]', box); if (b3) b3.onclick = async () => { if (await confirmDialog('Empty the cart?', 'Everything in it is taken out (the tree isn\'t changed).', { ok: 'Empty' })) { await save(new Set()); draw(box); } };
  box.onclick = async (e) => { const b = e.target.closest('[data-rm]'); if (b) { set.delete(b.dataset.rm); await save(set); draw(box); } };
  void people;
}
