// Reports like webtrees': lists of births, deaths, marriages, burials, occupations, changes,
// facts that cite a source, missing facts, a person with all their families, and their
// relatives. Each one has a small form, then a printable page ("Print or save as PDF").
import { esc, $, ICONS } from './ui.js';
import { state, api } from './store.js';
import { T, href, recHref, nameOf, lifespan, recLink, personLink, placeParts, isPrivate, facts, birthOf, factRow } from './fmt.js';
import { find, first, all, ptr, parseDate, formatDate, readFact } from './gedcom.js';
import { relationship } from './rel.js';
import { pickPerson } from './edit.js';

export const REPORTS = {
  births: { title: 'Births', about: 'Everyone born in a place or between two years.', form: ['name', 'place', 'from', 'to'] },
  deaths: { title: 'Deaths', about: 'Everyone who died in a place or between two years.', form: ['name', 'place', 'from', 'to'] },
  marriages: { title: 'Marriages', about: 'Every marriage in a place or between two years.', form: ['name', 'place', 'from', 'to'] },
  bdm: { title: 'Births, deaths and marriages', about: 'All three together, in date order.', form: ['name', 'place', 'from', 'to'] },
  cemetery: { title: 'Burials', about: 'Everyone buried or cremated in a place (a cemetery, a town).', form: ['place', 'from', 'to'] },
  occupation: { title: 'Occupations', about: 'Everyone with an occupation, or one you name.', form: ['occupation', 'from', 'to'] },
  changes: { title: 'Changes', about: 'Every change published between two dates.', form: ['fromdate', 'todate'] },
  sources: { title: 'Facts from a source', about: 'Every fact that cites one source.', form: ['source'] },
  missing: { title: 'Missing facts', about: 'What is still missing for a person and their relatives: birth, death, marriage, sources.', form: ['person', 'scope'] },
  person: { title: 'Individual', about: 'One person: facts, parents, notes and sources.', form: ['person'] },
  family: { title: 'Family group sheet', about: 'A couple and their children.', form: ['family'] },
  individualfamilies: { title: 'A person and their families', about: 'One person with their parents\' family and every family of their own.', form: ['person'] },
  ancestors: { title: 'Ancestors (Ahnentafel)', about: 'Every ancestor with their facts, numbered.', form: ['person'] },
  descendants: { title: 'Descendants', about: 'Every descendant with their facts.', form: ['person'] },
  pedigree: { title: 'Pedigree', about: 'A printable ancestors chart.', form: ['person'] },
  related: { title: 'Related individuals', about: 'A person\'s relatives and how each is related.', form: ['person', 'scope'] },
};

const FIELD = {
  name: () => '<label class="field">Surname or name (optional)<input name="name"></label>',
  place: () => '<label class="field">Place (optional, any part)<input name="place" placeholder="e.g. Ballarat"></label>',
  from: () => '<label class="field">From year<input name="from" type="number" min="1" max="3000"></label>',
  to: () => '<label class="field">To year<input name="to" type="number" min="1" max="3000"></label>',
  occupation: () => '<label class="field">Occupation (optional)<input name="occupation" placeholder="e.g. blacksmith"></label>',
  fromdate: () => '<label class="field">From<input name="fromdate" type="date"></label>',
  todate: () => '<label class="field">To<input name="todate" type="date"></label>',
  source: () => `<label class="field">Source<select name="source">${T().ofType('SOUR').filter((r) => !r.stub).map((r) => r.xref).sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map((x) => `<option value="${esc(x)}">${esc(nameOf(x).slice(0, 90))}</option>`).join('')}</select></label>`,
  person: () => `<div class="field">Person<div class="pg-row"><input type="hidden" name="person" value="${esc(state.info.person || state.info.home || '')}"><span data-pname>${esc(state.info.person || state.info.home ? nameOf(state.info.person || state.info.home) : 'Choose someone')}</span><button type="button" class="btn small" data-pickp>Choose</button></div></div>`,
  family: () => `<label class="field">Family<select name="family">${T().ofType('FAM').filter((r) => !r.stub).map((r) => r.xref).sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map((x) => `<option value="${esc(x)}">${esc(nameOf(x))}</option>`).join('')}</select></label>`,
  scope: () => '<label class="field">Who<select name="scope"><option value="family">Close family</option><option value="ancestors">Ancestors</option><option value="descendants">Descendants</option><option value="all">Ancestors and descendants</option></select></label>',
};

export function reportsIndex() {
  return { title: 'Reports', html: `<div class="pg-page wide"><h1>Reports</h1><p class="muted small">Pick a report, fill in what it needs, then print it or save it as a PDF from the print window.</p>
    <div class="pg-cards">${Object.entries(REPORTS).map(([id, r]) => `<details class="pg-card pg-report-card"><summary><strong>${esc(r.title)}</strong><span class="muted small">${esc(r.about)}</span></summary>
      <form data-report="${id}">${r.form.map((f) => FIELD[f]()).join('')}<button class="btn primary small">${ICONS.print}<span>Show report</span></button></form></details>`).join('')}</div></div>`,
  wire: (el) => {
    for (const b of el.querySelectorAll('[data-pickp]')) b.onclick = async () => { const x = await pickPerson(b); if (x) { b.parentElement.querySelector('input').value = x; b.parentElement.querySelector('[data-pname]').textContent = nameOf(x); } };
    for (const f of el.querySelectorAll('[data-report]')) f.onsubmit = (e) => {
      e.preventDefault();
      const d = Object.fromEntries([...new FormData(f)].filter(([, v]) => v !== ''));
      const id = f.dataset.report;
      const one = d.person || d.family;
      if (['person', 'family', 'ancestors', 'descendants', 'individualfamilies', 'pedigree', 'related', 'missing'].includes(id) && !one) return;
      if (id === 'pedigree') { location.hash = href(`/chart/pedigree/${encodeURIComponent(one)}?g=5`); return; }
      if (['person', 'family', 'ancestors', 'descendants'].includes(id)) { location.hash = href(`/report/${id}/${encodeURIComponent(one)}`); return; }
      location.hash = href(`/report/${id}/${encodeURIComponent(one || '-')}?${new URLSearchParams(d)}`);
    };
  } };
}

const head = (title, sub = '') => `<div class="pg-report-bar no-print"><button type="button" class="btn small primary" data-print>${ICONS.print}<span>Print or save as PDF</span></button><a class="btn small ghost" href="${href('/reports')}">All reports</a></div>
  <h1>${esc(title)}</h1><p class="muted small">${esc(state.info.name)} · ${new Date().toLocaleDateString()}${sub ? ` · ${esc(sub)}` : ''}</p>`;

function matches(v, q) { return !q || String(v || '').toLowerCase().includes(q.toLowerCase()); }

// Facts of some kinds on people (or families), filtered by name, place and years.
function factList(tags, { name, place, from, to, value, onFam = false }) {
  const out = [];
  for (const r of T().recs.values()) {
    if (r.stub || r.type !== (onFam ? 'FAM' : 'INDI')) continue;
    if (name && !matches(nameOf(r.xref), name)) continue;
    const n = T().node(r.xref);
    for (const c of n.children) {
      if (!tags.includes(c.tag)) continue;
      const f = readFact(c);
      const y = f.date.year;
      if (place && !matches(f.place, place)) continue;
      if (from && (y == null || y < Number(from))) continue;
      if (to && (y == null || y > Number(to))) continue;
      if (value && !matches(c.value, value)) continue;
      out.push({ x: r.xref, f, value: c.value });
    }
  }
  return out.sort((a, b) => (a.f.date.sort ?? 9e9) - (b.f.date.sort ?? 9e9) || nameOf(a.x).localeCompare(nameOf(b.x)));
}

const table = (rows, { valueCol = false } = {}) => (rows.length ? `<table class="pg-table pg-report-table"><thead><tr><th>Who</th><th>What</th>${valueCol ? '<th></th>' : ''}<th>Date</th><th>Place</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${recLink(r.x)}</td><td>${esc(r.f.label)}</td>${valueCol ? `<td>${esc(r.value)}</td>` : ''}<td>${esc(formatDate(r.f.date, { short: true }))}</td><td>${esc(placeParts(r.f.place).join(', '))}</td></tr>`).join('')}</tbody></table><p class="muted small">${rows.length} found.</p>` : '<p class="muted">Nothing found.</p>');

function relatives(x, scope) {
  const t = T();
  const out = new Set([x]);
  if (scope === 'family' || !scope) { for (const y of [...t.parents(x), ...t.siblings(x), ...t.spouses(x), ...t.children(x)]) out.add(y); }
  if (scope === 'ancestors' || scope === 'all') { const up = (p, d) => { if (!p || d > 30 || out.has(p) && p !== x) return; out.add(p); t.parents(p).forEach((q) => up(q, d + 1)); }; t.parents(x).forEach((q) => up(q, 1)); }
  if (scope === 'descendants' || scope === 'all') { const down = (p, d) => { if (d > 30) return; for (const c of t.children(p)) { if (out.has(c)) continue; out.add(c); t.spouses(c).forEach((s) => out.add(s)); down(c, d + 1); } }; down(x, 1); }
  return [...out].filter((y) => t.has(y));
}

export function listReport(kind, x, params) {
  const r = REPORTS[kind];
  const p = Object.fromEntries(params);
  const filt = [p.name && `name ${p.name}`, p.place && `in ${p.place}`, p.occupation && `“${p.occupation}”`, (p.from || p.to) && `${p.from || '…'}–${p.to || '…'}`].filter(Boolean).join(', ');
  let html = '';
  let wire = null;
  if (kind === 'births') html = head(r.title, filt) + table(factList(['BIRT', 'CHR', 'BAPM'], p));
  else if (kind === 'deaths') html = head(r.title, filt) + table(factList(['DEAT'], p));
  else if (kind === 'marriages') html = head(r.title, filt) + table(factList(['MARR'], { ...p, onFam: true }));
  else if (kind === 'bdm') html = head(r.title, filt) + table([...factList(['BIRT', 'CHR', 'BAPM', 'DEAT'], p), ...factList(['MARR'], { ...p, onFam: true })].sort((a, b) => (a.f.date.sort ?? 9e9) - (b.f.date.sort ?? 9e9)));
  else if (kind === 'cemetery') html = head(r.title, filt) + table(factList(['BURI', 'CREM'], p));
  else if (kind === 'occupation') html = head(r.title, filt) + table(factList(['OCCU'], { ...p, value: p.occupation }), { valueCol: true });
  else if (kind === 'sources') {
    const s = p.source;
    const rows = [];
    for (const rec of T().recs.values()) {
      if (rec.stub || !['INDI', 'FAM'].includes(rec.type)) continue;
      const n = T().node(rec.xref);
      for (const c of n.children) {
        const cites = c.tag === 'SOUR' ? [c] : all(c, 'SOUR');
        const hit = cites.find((k) => ptr(k.value) === s);
        if (hit) rows.push({ x: rec.xref, f: c.tag === 'SOUR' ? { label: 'Whole record', date: {}, place: '' } : readFact(c), value: first(hit, 'PAGE') });
      }
    }
    html = head(`Facts from ${s && T().has(s) ? nameOf(s) : 'a source'}`) + (rows.length ? `<table class="pg-table"><thead><tr><th>Who</th><th>Fact</th><th>Date</th><th>Where in the source</th></tr></thead><tbody>${rows.map((q) => `<tr><td>${recLink(q.x)}</td><td>${esc(q.f.label)}</td><td>${esc(q.f.date && q.f.date.d1 ? formatDate(q.f.date, { short: true }) : '')}</td><td>${esc(q.value || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No facts cite it.</p>');
  } else if (kind === 'missing') {
    const rows = relatives(x, p.scope).filter((y) => T().get(y).type === 'INDI' && !isPrivate(y)).map((y) => {
      const n = T().node(y);
      const has = (tags) => tags.some((tag) => { const f = find(n, tag); return f && (first(f, 'DATE') || first(f, 'PLAC') || f.value === 'Y'); });
      const miss = [];
      if (!has(['BIRT', 'CHR', 'BAPM'])) miss.push('birth');
      if (!T().isLiving(y) && !has(['DEAT', 'BURI', 'CREM'])) miss.push('death');
      if (T().fams(y).some((f) => { const fn = T().node(f); return fn && !find(fn, 'MARR'); })) miss.push('marriage');
      if (!T().parents(y).length) miss.push('parents');
      if (!n.children.some((c) => c.tag === 'SOUR' || all(c, 'SOUR').length)) miss.push('any source');
      return { y, miss };
    }).filter((q) => q.miss.length);
    html = head(`Missing facts: ${nameOf(x)}`) + (rows.length ? `<table class="pg-table"><thead><tr><th>Who</th><th>Missing</th></tr></thead><tbody>${rows.map((q) => `<tr><td>${personLink(q.y)}</td><td>${esc(q.miss.join(', '))}</td></tr>`).join('')}</tbody></table>` : '<p>Nothing missing.</p>');
  } else if (kind === 'related') {
    const rows = relatives(x, p.scope || 'all').filter((y) => y !== x && T().get(y).type === 'INDI').map((y) => ({ y, rel: (relationship(T(), x, y) || {}).text || '' }));
    html = head(`Relatives of ${nameOf(x)}`) + `<table class="pg-table"><thead><tr><th>Who</th><th>Relationship</th><th>Born</th><th>Died</th></tr></thead><tbody>${rows.map((q) => { const s = T().person(q.y) || {}; return `<tr><td>${personLink(q.y, { span: false })}</td><td>${esc(q.rel)}</td><td>${isPrivate(q.y) ? '' : s.by ?? ''}</td><td>${isPrivate(q.y) ? '' : s.dy ?? ''}</td></tr>`; }).join('')}</tbody></table>`;
  } else if (kind === 'individualfamilies') {
    const t = T();
    const famBlock = (f, title) => { const fam = t.family(f); const evs = t.get(f).stub ? [] : t.node(f).children.filter((c) => /^(MARR|DIV|ENGA)$/.test(c.tag)).map(readFact); return `<h2>${esc(title)}</h2><p>${[fam.husb, fam.wife].filter(Boolean).map((q) => personLink(q)).join(' and ') || 'Partners unknown'}</p>${evs.length ? `<table class="pg-facts compact">${evs.map((e) => factRow(e)).join('')}</table>` : ''}${fam.chil.length ? `<h3>Children</h3><ol>${fam.chil.map((c) => `<li>${personLink(c)}</li>`).join('')}</ol>` : ''}`; };
    html = `${head(`${nameOf(x)} and their families`)}<h2>${esc(nameOf(x))} <span class="muted small">${esc(lifespan(x))}</span></h2><table class="pg-facts compact">${isPrivate(x) ? '' : facts(x).map((f) => factRow(f, { birth: birthOf(x) })).join('')}</table>
      ${t.famc(x).map((f) => famBlock(f, 'Parents\' family')).join('')}${t.fams(x).map((f, i) => famBlock(f, t.fams(x).length > 1 ? `Family ${i + 1}` : 'Own family')).join('')}`;
  } else if (kind === 'changes') {
    html = `${head(r.title, [p.fromdate, p.todate].filter(Boolean).join(' to '))}<div data-changes><p class="muted">Loading…</p></div>`;
    wire = async (el) => {
      const from = p.fromdate ? Date.parse(p.fromdate) : 0; const to = p.todate ? Date.parse(p.todate) + 864e5 : Infinity;
      const rows = [];
      let before = '';
      for (let i = 0; i < 20; i++) {
        const d = await api('GET', `/trees/${state.treeId}/changes${before ? `?before=${before}` : ''}`);
        const sets = d.sets || [];
        for (const s of sets) if (s.status === 'accepted' && s.at >= from && s.at < to) rows.push(s);
        if (sets.length < 50 || sets[sets.length - 1].at < from) break;
        before = sets[sets.length - 1].id;
      }
      $('[data-changes]', el).innerHTML = rows.length ? `<table class="pg-table"><thead><tr><th>When</th><th>What</th><th>Who</th></tr></thead><tbody>${rows.map((s) => `<tr><td class="small">${esc(new Date(s.at).toLocaleString())}</td><td>${esc(s.summary)}</td><td class="small">${esc(s.authorName || s.author)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No changes in that time.</p>';
    };
  }
  return { title: r.title, html: `<div class="pg-page pg-report">${html}</div>`, wire: (el) => { const b = el.querySelector('[data-print]'); if (b) b.onclick = () => window.print(); if (wire) wire(el); } };
}

export { recHref, parseDate };
