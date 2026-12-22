// The tree-first home screen: the interactive tree fills the screen, and clicking a person opens
// a panel with their details (a side panel on wide screens, a sheet from the bottom on phones).
import { esc, ICONS, $ } from './ui.js';
import { state, atLeast } from './store.js';
import { T, href, recHref, nameOf, lifespan, isPrivate, thumb, facts, formatDate, sexWord } from './fmt.js';
import { treeStage, wireTreeStage } from './charts.js';
import { relationship } from './rel.js';
import { expandAll, resetTree } from './treeview.js';

const rootKey = () => `pg-root-${state.treeId}`;

export function startPerson() {
  const t = T(); const i = state.info || {};
  const saved = localStorage.getItem(rootKey());
  for (const x of [saved, i.person, i.home]) if (x && t.has(x) && !isPrivate(x)) return x;
  const firstP = t.ofType('INDI').find((r) => !r.stub);
  return firstP ? firstP.xref : '';
}

export function treeHome(params) {
  const t = T();
  const want = params.get('p');
  const x = want && t.has(want) && !isPrivate(want) ? want : startPerson();
  if (!x) return null;
  localStorage.setItem(rootKey(), x);
  const sel = params.get('sel') && t.has(params.get('sel')) ? params.get('sel') : '';
  const info = state.info;
  return { title: info.name, html: `<div class="th">
    <div class="th-bar">
      <div class="th-title"><strong>${esc(info.name)}</strong><span class="muted small">${t.ofType('INDI').length.toLocaleString()} people</span></div>
      <button type="button" class="th-search" data-act="find">${ICONS.search}<span>Find someone</span><kbd>Ctrl K</kbd></button>
      <span class="pg-grow"></span>
      <div class="th-tools">
        <button type="button" class="btn small ghost" data-tv="up" title="Open every ancestor">${ICONS.chart}<span>Ancestors</span></button>
        <button type="button" class="btn small ghost" data-tv="down" title="Open three generations of descendants">${ICONS.tree}<span>Descendants</span></button>
        <button type="button" class="btn small ghost" data-tv="reset" title="Back to the start">${ICONS.history}<span>Reset</span></button>
        <a class="btn small ghost" href="${href('/dashboard')}" title="News, birthdays, recent changes">${ICONS.home}<span>Dashboard</span></a>
        ${atLeast('editor') ? `<button type="button" class="btn small" data-act="add">${ICONS.plus}<span>Add</span></button>` : ''}
      </div>
    </div>
    <div class="th-stage">${treeStage(x)}</div>
    <aside class="th-panel" aria-label="Person details" ${sel ? '' : 'hidden'}>${sel ? panel(sel, x) : ''}</aside>
  </div>`,
  wire: (el) => {
    const side = $('.th-panel', el);
    const open = (y) => {
      side.innerHTML = panel(y, x); side.hidden = false;
      // Keep the chosen box clear of the panel.
      const g = el.querySelector(`.cb[data-x="${CSS.escape(y)}"]`); const st = el.querySelector('.th-stage');
      if (g && st && st.treeApi) {
        const b = g.getBoundingClientRect(); const p2 = side.getBoundingClientRect(); const sr = st.getBoundingClientRect();
        const wide = p2.left > sr.left + 200;
        if (wide && b.right > p2.left - 24) st.treeApi.panBy(b.right - p2.left + 48, 0);
        if (!wide && b.bottom > p2.top - 16) st.treeApi.panBy(0, b.bottom - p2.top + 32);
      }
      history.replaceState(null, '', `#/t/${state.treeId}?p=${encodeURIComponent(x)}&sel=${encodeURIComponent(y)}`);
    };
    const close = () => { side.hidden = true; el.querySelectorAll('.cb.sel').forEach((n) => n.classList.remove('sel')); history.replaceState(null, '', `#/t/${state.treeId}?p=${encodeURIComponent(x)}`); };
    wireTreeStage($('.th-stage', el), x, { onPick: open, onDouble: (y) => { location.hash = href(`?p=${encodeURIComponent(y)}`); } });
    const st = $('.th-stage', el);
    el.querySelectorAll('[data-tv]').forEach((b2) => { b2.onclick = () => { const a = b2.dataset.tv; if (a === 'reset') resetTree(x); else expandAll(x, a, a === 'up' ? 12 : 3); st.treeApi.redraw(); st.treeApi.centre(); }; });
    side.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) close();
      const c = e.target.closest('[data-centre]'); if (c) location.hash = `#/t/${state.treeId}?p=${encodeURIComponent(c.dataset.centre)}&sel=${encodeURIComponent(c.dataset.centre)}`;
      const s2 = e.target.closest('[data-sel]'); if (s2) { e.preventDefault(); open(s2.dataset.sel); const g = el.querySelector(`.cb[data-x="${CSS.escape(s2.dataset.sel)}"]`); el.querySelectorAll('.cb.sel').forEach((n) => n.classList.remove('sel')); if (g) g.classList.add('sel'); }
    });
    document.addEventListener('keydown', function esc2(e) { if (!document.body.contains(el)) { document.removeEventListener('keydown', esc2); return; } if (e.key === 'Escape' && !side.hidden) close(); });
    if (sel) { const g = el.querySelector(`.cb[data-x="${CSS.escape(sel)}"]`); if (g) g.classList.add('sel'); }
  } };
}

function panel(y, root) {
  const t = T();
  const f = facts(y);
  const line = (tags) => { const e = f.find((q) => tags.includes(q.tag)); if (!e) return ''; return [e.date && e.date.d1 ? formatDate(e.date, { short: true }) : (e.date && e.date.text) || '', e.place || ''].filter(Boolean).join(' · '); };
  const born = line(['BIRT', 'CHR', 'BAPM']); const died = line(['DEAT', 'BURI', 'CREM']);
  const occ = f.filter((q) => q.tag === 'OCCU' && q.value).map((q) => q.value).slice(0, 2).join(', ');
  const who = (z, rel) => `<li><a href="${recHref(z)}" data-sel="${esc(z)}">${thumb(z, { size: 28 })}<span><b>${esc(isPrivate(z) ? 'Private' : nameOf(z))}</b><span class="muted small">${esc(rel)}${isPrivate(z) ? '' : ` · ${esc(lifespan(z))}`}</span></span></a></li>`;
  const parents = [t.father(y), t.mother(y)].filter(Boolean);
  const fams = t.fams(y).map((fm) => ({ sp: t.spouse(fm, y), kids: t.family(fm).chil }));
  const sibs = t.siblings(y);
  const me = state.info && state.info.person;
  const rel = me && me !== y && t.has(me) ? relationship(t, me, y) : null;
  return `<div class="th-panel-in">
    <button type="button" class="icon-btn th-close" data-close aria-label="Close">${ICONS.close}</button>
    <div class="th-who">${thumb(y, { size: 72 })}<div><h2>${esc(nameOf(y))}</h2><div class="muted">${esc(lifespan(y))}</div>${rel ? `<div class="pg-rel small">Your ${esc(rel.text)}</div>` : ''}</div></div>
    <dl class="th-facts">${born ? `<dt>Born</dt><dd>${esc(born)}</dd>` : ''}${died ? `<dt>Died</dt><dd>${esc(died)}</dd>` : ''}${occ ? `<dt>Work</dt><dd>${esc(occ)}</dd>` : ''}</dl>
    <div class="th-actions"><a class="btn primary" href="${recHref(y)}">${ICONS.person}<span>Open profile</span></a>${y !== root ? `<button type="button" class="btn" data-centre="${esc(y)}">${ICONS.family}<span>Centre tree here</span></button>` : ''}</div>
    ${parents.length ? `<h3>Parents</h3><ul class="th-list">${parents.map((z) => who(z, sexWord(z, 'Father', 'Mother', 'Parent'))).join('')}</ul>` : ''}
    ${fams.map((fm) => `<h3>${fm.sp ? 'Partner and children' : 'Children'}</h3><ul class="th-list">${fm.sp ? who(fm.sp, sexWord(fm.sp, 'Husband', 'Wife', 'Partner')) : ''}${fm.kids.map((z) => who(z, sexWord(z, 'Son', 'Daughter', 'Child'))).join('')}</ul>`).join('')}
    ${sibs.length ? `<h3>Brothers and sisters</h3><ul class="th-list">${sibs.map((z) => who(z, sexWord(z, 'Brother', 'Sister', 'Sibling'))).join('')}</ul>` : ''}
  </div>`;
}
