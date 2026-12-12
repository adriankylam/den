// Record pages: person, family, source, repository, note, media, place.
import { esc, h, $, $$, ICONS, menu, toast, relTime, dateTime } from './ui.js';
import { pref } from './prefs.js';
import { state, api, mediaUrl, atLeast } from './store.js';
import { T, tid, href, recHref, nameOf, lifespan, personLink, recLink, placeLink, placeParts, placeHref, thumb, factRow, facts, birthOf, noteText, linkify, sexWord, isPrivate, parse, first, all, find, ptr, formatDate, parseDate, md, sexClass } from './fmt.js';
import { relationship } from './rel.js';
import { parseName, readFact } from './gedcom.js';
import * as edit from './edit.js';
import { loadStories, addFavourite } from './blocks.js';
import { addToCart } from './cart.js';
import { historicFor } from './history.js';

// Records that point at x (sources used by, notes used by...).
export function usedBy(x) {
  const out = [];
  for (const r of T().recs.values()) {
    if (r.stub) continue;
    const s = T().sum(r.xref);
    if (s.links.some(([, y]) => y === x)) out.push(r.xref);
  }
  return out;
}

function section(title, body, { id = '', actions = '' } = {}) {
  return `<section class="pg-sec"${id ? ` id="${id}"` : ''}><div class="pg-sec-head"><h2>${esc(title)}</h2>${actions}</div>${body}</section>`;
}

function editBtn(act, label, icon = ICONS.plus) {
  return atLeast('editor') ? `<button type="button" class="btn small ghost" data-act="${act}">${icon}<span>${esc(label)}</span></button>` : '';
}

function relToMe(x) {
  const me = state.info && state.info.person;
  if (!me || me === x || !T().has(me) || isPrivate(me)) return me === x ? 'This is you' : '';
  const r = relationship(T(), me, x);
  if (!r) return '';
  return `Your ${esc(r.text)} · <a href="${href(`/chart/relationship/${encodeURIComponent(me)}/${encodeURIComponent(x)}`)}">how?</a>`;
}

function privateNote() {
  return '<div class="pg-empty"><p>This person is private.</p><p class="muted small">Living people, and people marked private, are only shown to family members with access. Ask a manager if you think you should see them.</p></div>';
}

// ---------- Person ----------
export function personPage(x) {
  const t = T();
  if (isPrivate(x)) return `<div class="pg-page"><h1>Private</h1>${privateNote()}</div>`;
  const n = t.node(x);
  const names = all(n, 'NAME').map((nm) => ({ ...parseName(nm.value, nm), node: nm }));
  const nm = names[0] || { full: '(no name)' };
  const sex = first(n, 'SEX') || 'U';
  const living = t.isLiving(x);
  const birth = birthOf(x);
  const resn = first(n, 'RESN');
  const rel = relToMe(x);

  // Facts, plus family events (marriages, children's births, parents' deaths) for context.
  const own = facts(x);
  const extra = [];
  for (const f of t.fams(x)) {
    const fn = t.node(f);
    if (!fn || t.get(f).stub) continue;
    const sp = t.spouse(f, x);
    for (const c of fn.children) if (/^(MARR|ENGA|DIV|MARB|MARC|MARL|MARS|DIVF|ANUL|SEPA|_NMAR|RESI|CENS|EVEN)$/.test(c.tag)) extra.push({ ...readFact(c), owner: sp ? `with ${personLink(sp, { span: false })}` : '' });
    for (const c of t.family(f).chil) {
      if (isPrivate(c)) continue;
      const cn = t.node(c);
      const bf = ['BIRT', 'CHR', 'BAPM'].map((tag) => find(cn, tag)).find(Boolean);
      if (bf && first(bf, 'DATE')) extra.push({ ...readFact(bf), label: `Birth of ${sexWord(c, 'son', 'daughter', 'child')}`, owner: personLink(c, { span: false }) });
    }
  }
  const deathSort = (() => { const d = own.find((f) => ['DEAT', 'BURI', 'CREM'].includes(f.tag) && f.date.sort != null); return d ? d.date.sort : Infinity; })();
  const bornSort = birth && birth.sort != null ? birth.sort : -Infinity;
  for (const p of t.parents(x)) {
    if (isPrivate(p)) continue;
    const pn = t.node(p);
    const d = ['DEAT', 'BURI'].map((tag) => find(pn, tag)).find((f) => f && first(f, 'DATE'));
    if (d) { const fct = readFact(d); if (fct.date.sort != null && fct.date.sort > bornSort && fct.date.sort < deathSort) extra.push({ ...fct, label: `Death of ${sexWord(p, 'father', 'mother', 'parent')}`, owner: personLink(p, { span: false }) }); }
  }
  const all_ = [...own.map((f) => ({ ...f, mine: true })), ...extra.filter((f) => f.date.sort == null || (f.date.sort >= bornSort && f.date.sort <= deathSort))];
  all_.sort((a, b) => (a.date.sort ?? (a.mine ? 1e9 : 2e9)) - (b.date.sort ?? (b.mine ? 1e9 : 2e9)));
  const factIdx = new Map(n.children.map((c, i) => [c, i]));
  // Historic events (a manager can turn on lists in tree settings), in the person's lifetime.
  const hist = historicFor(x, bornSort, deathSort === Infinity ? null : deathSort);
  for (const e of hist) all_.push(e);
  all_.sort((a, b) => (a.date.sort ?? (a.mine ? 1e9 : 2e9)) - (b.date.sort ?? (b.mine ? 1e9 : 2e9)));
  const factRows = all_.map((f) => {
    if (f.historic) return `<tr class="pg-fact pg-histev"><th scope="row">${esc(f.label)}</th><td class="pg-fact-date">${esc(formatDate(f.date))}</td><td class="small">${esc(f.text)}</td>${atLeast('editor') ? '<td class="pg-fact-edit"></td>' : ''}</tr>`;
    let row = factRow(f, { birth, owner: f.owner });
    if (!f.mine) row = row.replace('<tr class="pg-fact', '<tr class="pg-relev pg-fact');
    if (!atLeast('editor')) return row;
    if (!f.mine) return row.replace(/<\/tr>\s*$/, '<td class="pg-fact-edit"></td></tr>');
    return row.replace('</tr>', `<td class="pg-fact-edit"><button type="button" class="icon-btn small" data-act="fact" data-i="${factIdx.get(f.node)}" aria-label="Edit">${ICONS.pencil}</button></td></tr>`);
  }).join('');

  const fam = familiesBlock(x);
  const media = all(n, 'OBJE').map((o) => ptr(o.value)).filter((m) => m && t.has(m));
  const sources = all(n, 'SOUR');
  const notes = all(n, 'NOTE');
  const otherNames = names.slice(1).map((o) => `<li>${esc(o.full)}${o.type ? ` <span class="muted small">(${esc(o.type)})</span>` : ''}${o.nick ? ` “${esc(o.nick)}”` : ''}</li>`).join('');
  const tasks = n.children.map((c, i) => ({ c, i })).filter(({ c }) => c.tag === '_TODO');
  const lifePlaces = [...new Set(own.map((f) => f.place).filter(Boolean))];
  const assoc = [...all(n, 'ASSO'), ...all(n, '_ASSO')].map((a) => ({ x: ptr(a.value), rel: first(a, 'RELA') || first(a, 'ROLE') })).filter((a) => a.x && t.has(a.x));

  const html = `<article class="pg-page pg-person ${living ? 'is-living' : ''}" data-x="${esc(x)}">
    <header class="pg-head">
      <div class="pg-head-photo">${thumb(x, { size: 96 })}</div>
      <div class="pg-head-main">
        <h1>${esc(nm.prefix ? `${nm.prefix} ` : '')}${esc(nm.full || '(no name)')}${nm.nick ? ` <span class="muted">“${esc(nm.nick)}”</span>` : ''}</h1>
        <p class="pg-head-sub">${esc(lifespan(x))}${living ? ' <span class="pg-badge">living</span>' : ''}${resn ? ` <span class="pg-badge warn" title="Restriction">${ICONS.shield}${esc(resn)}</span>` : ''} <span class="muted small">${sex === 'M' ? 'Male' : sex === 'F' ? 'Female' : sex === 'X' ? 'Other' : ''}</span></p>
        ${headFacts(x)}
        ${rel ? `<p class="pg-rel">${rel}</p>` : ''}
        <div class="pg-head-actions">
          ${atLeast('editor') ? `<button type="button" class="btn small" data-act="edit-menu">${ICONS.pencil}<span>Edit</span></button>` : ''}
          <a class="btn small primary" href="${href(`?p=${encodeURIComponent(x)}&sel=${encodeURIComponent(x)}`)}">${ICONS.family}<span>View in tree</span></a>
          <button type="button" class="btn small" data-act="charts">${ICONS.chart}<span>Charts</span></button>
          <button type="button" class="btn small ghost" data-act="more">${ICONS.dots}</button>
        </div>
      </div>
    </header>
    <nav class="pg-tabs" aria-label="Sections">
      <a href="#facts" data-jump>Facts</a><a href="#families" data-jump>Family</a>
      ${media.length ? `<a href="#media" data-jump>Media (${media.length})</a>` : ''}
      ${sources.length ? `<a href="#sources" data-jump>Sources (${sources.length})</a>` : ''}
      ${notes.length ? `<a href="#notes" data-jump>Notes</a>` : ''}
      <a href="#stories" data-jump>Stories</a>
      ${tasks.length ? `<a href="#research" data-jump>Research (${tasks.length})</a>` : ''}
      ${lifePlaces.length ? '<a href="#places" data-jump>Places</a>' : ''}
      <a href="#comments" data-jump>Comments</a><a href="#history" data-jump>History</a>
    </nav>
    <div class="pg-person-body"><div class="pg-person-main">
    ${section('Facts and events', all_.length ? `<table class="pg-facts">${factRows}</table>` : '<p class="muted">Nothing recorded yet.</p>', { id: 'facts', actions: `<label class="pg-switch small" title="Marriages, births of children and deaths of parents"><input type="checkbox" data-relev checked> Relatives' events</label>${hist.length ? '<label class="pg-switch small"><input type="checkbox" data-histev checked> Historic events</label>' : ''}${editBtn('add-fact', 'Add')}` })}
    ${otherNames ? section('Other names', `<ul class="pg-list">${otherNames}</ul>`) : ''}
    ${assoc.length ? section('Associates', `<ul class="pg-list">${assoc.map((a) => `<li>${personLink(a.x)}${a.rel ? ` <span class="muted">(${esc(a.rel)})</span>` : ''}</li>`).join('')}</ul>`) : ''}
    ${section('Family', fam, { id: 'families', actions: editBtn('add-relative', 'Add relative') })}
    ${media.length || atLeast('editor') ? section('Media', gallery(media), { id: 'media', actions: editBtn('add-media', 'Add') }) : ''}
    ${sources.length || atLeast('editor') ? section('Sources', citations(sources), { id: 'sources', actions: editBtn('add-source', 'Cite') }) : ''}
    ${notes.length || atLeast('editor') ? section('Notes', notes.map((nn) => `<div class="pg-note">${noteText(nn.value)}</div>`).join('') || '<p class="muted">No notes.</p>', { id: 'notes', actions: editBtn('add-note', 'Add') }) : ''}
    ${section('Stories', `<div class="pg-stories" data-x="${esc(x)}"><p class="muted">Loading…</p></div>`, { id: 'stories' })}
    ${tasks.length ? section('Research tasks', `<ul class="pg-list pg-tasks">${tasks.map(({ c, i }) => `<li class="${first(c, '_WT_DONE') ? 'done' : ''}">${esc(c.value || first(c, 'NOTE'))}${first(c, 'DATE') ? ` <span class="muted small">${esc(formatDate(first(c, 'DATE'), { short: true }))}</span>` : ''}${first(c, '_WT_USER') ? ` <span class="muted small">· ${esc(first(c, '_WT_USER'))}</span>` : ''}${atLeast('editor') ? ` <button type="button" class="icon-btn small" data-act="task" data-i="${i}" aria-label="Edit">${ICONS.pencil}</button>` : ''}</li>`).join('')}</ul>`, { id: 'research', actions: editBtn('add-task', 'Add') }) : ''}
    ${lifePlaces.length ? section('Places', `<ul class="pg-list">${lifePlaces.map((p) => `<li>${placeLink(p)}</li>`).join('')}</ul><p class="small"><a href="${href(`/map?x=${encodeURIComponent(x)}`)}">${ICONS.map} Show ${esc(sexWord(x, 'his', 'her', 'their'))} life on the map</a></p>`, { id: 'places' }) : ''}
    ${section('Comments', '<div class="pg-comments" data-x="' + esc(x) + '"><p class="muted">Loading…</p></div>', { id: 'comments' })}
    ${section('History', '<div class="pg-history" data-x="' + esc(x) + '"><p class="muted">Loading…</p></div>', { id: 'history' })}
    </div>${famNavigator(x)}</div>
  </article>`;
  return html;
}

// Born and died, one line each, under the name.
function headFacts(x) {
  const n = T().node(x);
  const pick = (tags) => { for (const tg of tags) { const f = find(n, tg); if (f) { const d = first(f, 'DATE'); const pl = first(f, 'PLAC'); if (d || pl) return [d ? formatDate(parseDate(d), { short: true }) : '', pl ? pl.split(',').slice(0, 2).join(',').trim() : ''].filter(Boolean).join(', '); } } return ''; };
  const b = pick(['BIRT', 'CHR', 'BAPM']); const d = pick(['DEAT', 'BURI', 'CREM']);
  if (!b && !d) return '';
  return `<p class="pg-head-facts">${b ? `<b><span>Born</span> ${esc(b)}</b>` : ''}${d ? `<b><span>Died</span> ${esc(d)}</b>` : ''}</p>`;
}

// The family navigator (webtrees sidebar): every close relative, one click away.
function famNavigator(x) {
  const t = T();
  const li = (y, rel) => `<li>${personLink(y)} <span class="muted small">${esc(rel)}</span></li>`;
  const parts = [];
  for (const f of t.famc(x)) {
    const fam = t.family(f);
    const rows = [fam.husb && li(fam.husb, sexWord(fam.husb, 'father', 'mother', 'parent')), fam.wife && li(fam.wife, sexWord(fam.wife, 'father', 'mother', 'parent')),
      ...fam.chil.filter((c) => c !== x).map((c) => li(c, sexWord(c, 'brother', 'sister', 'sibling')))].filter(Boolean);
    if (rows.length) parts.push(`<h3><a href="${recHref(f)}">Parents' family</a></h3><ul class="pg-list">${rows.join('')}</ul>`);
  }
  for (const f of t.fams(x)) {
    const fam = t.family(f);
    const sp = t.spouse(f, x);
    const rows = [sp && li(sp, sexWord(sp, 'husband', 'wife', 'partner')), ...fam.chil.map((c) => li(c, sexWord(c, 'son', 'daughter', 'child')))].filter(Boolean);
    if (rows.length) parts.push(`<h3><a href="${recHref(f)}">Own family</a></h3><ul class="pg-list">${rows.join('')}</ul>`);
  }
  const desc = descendantsSide(x);
  const meta = recordMeta(x);
  if (!parts.length && !desc && !meta) return '';
  return `<aside class="pg-navigator" aria-label="Family navigator">${parts.length ? `<h2>Family</h2>${parts.join('')}` : ''}${desc}${meta}</aside>`;
}

// Descendants as an outline you can open one level at a time.
function descendantsSide(x) {
  const t = T();
  let budget = 300;
  const walk = (y, depth, seen) => {
    const kids = t.children(y).filter((c) => !seen.has(c));
    if (!kids.length || depth > 6 || budget <= 0) return '';
    return `<ul class="pg-desc">${kids.map((c) => { budget--; const sub = walk(c, depth + 1, new Set([...seen, c])); return sub ? `<li><details><summary>${personLink(c)}</summary>${sub}</details></li>` : `<li>${personLink(c)}</li>`; }).join('')}</ul>`;
  };
  const body = walk(x, 1, new Set([x]));
  return body ? `<h2>Descendants</h2>${body}` : '';
}

function recordMeta(x) {
  const n = T().node(x);
  if (!n) return '';
  const chan = find(n, 'CHAN');
  const when = chan ? first(chan, 'DATE') : '';
  const uid = first(n, '_UID') || first(n, 'UID');
  const rows = [['ID', x], when && ['Last changed', `${formatDate(parseDate(when), { short: true })}${first(chan, 'DATE.TIME') ? ` ${first(chan, 'DATE.TIME')}` : ''}`], first(n, 'RIN') && ['Record number', first(n, 'RIN')], uid && ['Unique ID', uid]].filter(Boolean);
  return `<h2>About this record</h2><dl class="pg-meta small">${rows.map(([k, v]) => `<dt class="muted">${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
}

function familiesBlock(x) {
  const t = T();
  const out = [];
  for (const f of t.famc(x)) {
    const fam = t.family(f);
    const pedi = t.pedi(x, f);
    const kids = fam.chil.map((c) => `<li class="${c === x ? 'is-self' : ''}">${c === x ? `<strong>${esc(nameOf(c))}</strong> <span class="muted small">${esc(lifespan(c))}</span>` : personLink(c)}${c !== x ? ` <span class="muted small">${esc(siblingWord(c))}</span>` : ''}</li>`).join('');
    out.push(`<div class="pg-famblock">
      <h3><a href="${recHref(f)}">Parents${pedi && pedi !== 'birth' ? ` (${esc(pedi)})` : ''}</a>${famDate(f)}</h3>
      <div class="pg-couple">${partnerCard(fam.husb, 'Father')}${partnerCard(fam.wife, 'Mother')}</div>
      ${fam.chil.length > 1 ? `<h4>Brothers and sisters</h4><ol class="pg-kids">${kids}</ol>` : ''}
    </div>`);
  }
  if (!t.famc(x).length) out.push(`<div class="pg-famblock"><h3>Parents</h3><p class="muted">No parents recorded.${atLeast('editor') ? ` <button type="button" class="btn small ghost" data-act="add-parents">${ICONS.plus}Add parents</button>` : ''}</p></div>`);
  for (const f of t.fams(x)) {
    const fam = t.family(f);
    const sp = t.spouse(f, x);
    const kids = fam.chil.map((c) => `<li>${personLink(c)}</li>`).join('');
    out.push(`<div class="pg-famblock">
      <h3><a href="${recHref(f)}">${sp ? `With ${esc(nameOf(sp))}` : 'Family'}</a>${famDate(f)}</h3>
      <div class="pg-couple">${sp ? partnerCard(sp, sexWord(sp, 'Husband', 'Wife', 'Partner')) : '<div class="muted">Partner unknown</div>'}</div>
      ${kids ? `<h4>Children</h4><ol class="pg-kids">${kids}</ol>` : '<p class="muted small">No children recorded.</p>'}
      ${atLeast('editor') ? `<button type="button" class="btn small ghost" data-act="add-child" data-f="${esc(f)}">${ICONS.plus}Add a child</button>` : ''}
    </div>`);
  }
  return out.join('');
}

function siblingWord(c) { return ''; }

function famDate(f) {
  const r = T().get(f);
  if (!r || r.stub) return '';
  const n = T().node(f);
  const m = find(n, 'MARR');
  const d = m ? formatDate(first(m, 'DATE'), { short: true }) : '';
  const div = find(n, 'DIV');
  return `${d ? ` <span class="muted small">married ${esc(d)}</span>` : m ? ' <span class="muted small">married</span>' : ''}${div ? ' <span class="muted small">· divorced</span>' : ''}`;
}

function partnerCard(x, label) {
  if (!x) return `<div class="pg-pcard empty"><span class="muted small">${esc(label)}</span><span class="muted">Unknown</span></div>`;
  return `<a class="pg-pcard ${isPrivate(x) ? 'private' : sexClass(x)}" href="${recHref(x)}">${thumb(x, { size: 40 })}<span><span class="muted small">${esc(label)}</span><strong>${esc(nameOf(x))}</strong><span class="muted small">${esc(lifespan(x))}</span></span></a>`;
}

export function gallery(list) {
  if (!list.length) return '<p class="muted">No pictures or documents.</p>';
  return `<div class="pg-gallery">${list.map((m) => {
    const mn = T().node(m);
    const title = first(mn, 'TITL') || first(mn, 'FILE.TITL') || first(mn, 'FILE').split(/[\\/]/).pop();
    const file = first(mn, 'FILE');
    const isImg = /\.(jpe?g|png|gif|webp|avif|heic|tiff?|bmp)$/i.test(file) || /jpe?g|png|gif|webp/i.test(first(mn, 'FILE.FORM'));
    return `<a class="pg-tile" href="${recHref(m)}">${isImg ? `<img src="${mediaUrl(tid(), m, { thumb: true, v: T().get(m).rev })}" alt="" loading="lazy">` : `<span class="pg-tile-doc">${ICONS.page}<span>${esc((file.split('.').pop() || '').toUpperCase())}</span></span>`}<span class="pg-tile-title">${esc(title)}</span></a>`;
  }).join('')}</div>`;
}

function citations(list) {
  if (!list.length) return '<p class="muted">No sources cited.</p>';
  return `<ul class="pg-list">${list.map((s) => {
    const x = ptr(s.value);
    const page = first(s, 'PAGE');
    const text = first(s, 'DATA.TEXT');
    return `<li>${x ? recLink(x) : esc(s.value)}${page ? ` <span class="muted">· ${esc(page)}</span>` : ''}${text ? `<blockquote class="small">${linkify(esc(text))}</blockquote>` : ''}</li>`;
  }).join('')}</ul>`;
}

// ---------- Family ----------
export function familyPage(f) {
  const t = T();
  const r = t.get(f);
  const fam = t.family(f);
  if (!fam) return '<div class="pg-page"><h1>Not found</h1></div>';
  const n = t.node(f);
  const evs = r.stub ? [] : n.children.filter((c) => /^(MARR|ENGA|DIV|MARB|MARC|MARL|MARS|DIVF|ANUL|SEPA|_NMAR|RESI|CENS|EVEN|FACT)$/.test(c.tag)).map(readFact);
  const factIdx = new Map(n.children.map((c, i) => [c, i]));
  const kids = fam.chil.map((c) => `<li>${partnerCard(c, sexWord(c, 'Son', 'Daughter', 'Child'))}</li>`).join('');
  const media = r.stub ? [] : all(n, 'OBJE').map((o) => ptr(o.value)).filter((m) => m && t.has(m));
  return `<article class="pg-page pg-family" data-x="${esc(f)}">
    <header class="pg-head"><div class="pg-head-main"><h1>${esc(nameOf(f))}</h1><p class="pg-head-sub muted">Family${r.stub ? ' · private' : ''}</p>
      <div class="pg-head-actions">${atLeast('editor') && !r.stub ? `<button type="button" class="btn small" data-act="fam-menu">${ICONS.pencil}<span>Edit</span></button>` : ''}
      <a class="btn small" href="${href(`/chart/descendants/${encodeURIComponent(fam.husb || fam.wife || fam.chil[0] || '')}`)}">${ICONS.chart}<span>Descendants</span></a>
      <a class="btn small ghost" href="${href(`/report/family/${encodeURIComponent(f)}`)}">${ICONS.print}<span>Family group sheet</span></a></div></div></header>
    <div class="pg-couple big">${partnerCard(fam.husb, 'Husband')}${partnerCard(fam.wife, 'Wife')}</div>
    ${r.stub ? '' : section('Events', evs.length ? `<table class="pg-facts">${evs.map((e) => { const row = factRow(e); return atLeast('editor') ? row.replace('</tr>', `<td class="pg-fact-edit"><button type="button" class="icon-btn small" data-act="fact" data-i="${factIdx.get(e.node)}" aria-label="Edit">${ICONS.pencil}</button></td></tr>`) : row; }).join('')}</table>` : '<p class="muted">No events recorded.</p>', { actions: editBtn('add-fact', 'Add') })}
    ${section('Children', kids ? `<ol class="pg-kidcards">${kids}</ol>` : '<p class="muted">No children recorded.</p>', { actions: editBtn('add-child', 'Add a child') })}
    ${media.length ? section('Media', gallery(media)) : ''}
    ${r.stub ? '' : section('Sources', citations(all(n, 'SOUR')))}
    ${r.stub ? '' : section('Notes', all(n, 'NOTE').map((nn) => `<div class="pg-note">${noteText(nn.value)}</div>`).join('') || '<p class="muted">No notes.</p>', { actions: editBtn('add-note', 'Add') })}
    ${r.stub ? '' : section('Comments', `<div class="pg-comments" data-x="${esc(f)}"></div>`, { id: 'comments' })}
    ${r.stub ? '' : section('History', `<div class="pg-history" data-x="${esc(f)}"></div>`, { id: 'history' })}
  </article>`;
}

// ---------- Source, repository, note ----------
function usedList(x) {
  const list = usedBy(x);
  if (!list.length) return '<p class="muted">Not used by any record you can see.</p>';
  const people = list.filter((y) => T().get(y).type === 'INDI').sort((a, b) => T().sum(a).sort.localeCompare(T().sum(b).sort));
  const rest = list.filter((y) => T().get(y).type !== 'INDI');
  return `<ul class="pg-list cols">${[...people, ...rest].map((y) => `<li>${recLink(y)}</li>`).join('')}</ul>`;
}

export function sourcePage(x) {
  const n = T().node(x);
  const rows = [['Title', first(n, 'TITL')], ['Short title', first(n, 'ABBR')], ['Author', first(n, 'AUTH')], ['Publication', first(n, 'PUBL')], ['Text', first(n, 'TEXT')]].filter(([, v]) => v);
  const repos = all(n, 'REPO').map((r) => ({ x: ptr(r.value), call: first(r, 'CALN') }));
  return `<article class="pg-page" data-x="${esc(x)}">
    <header class="pg-head"><div class="pg-head-main"><h1>${esc(first(n, 'TITL') || nameOf(x))}</h1><p class="pg-head-sub muted">Source</p>
    <div class="pg-head-actions">${atLeast('editor') ? `<button type="button" class="btn small" data-act="edit-source">${ICONS.pencil}<span>Edit</span></button>` : ''}</div></div></header>
    <table class="pg-kv">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${linkify(esc(v))}</td></tr>`).join('')}
    ${repos.map((r) => `<tr><th>Repository</th><td>${r.x ? recLink(r.x) : ''}${r.call ? ` <span class="muted">· ${esc(r.call)}</span>` : ''}</td></tr>`).join('')}</table>
    ${all(n, 'NOTE').length ? section('Notes', all(n, 'NOTE').map((nn) => `<div class="pg-note">${noteText(nn.value)}</div>`).join('')) : ''}
    ${all(n, 'OBJE').length ? section('Media', gallery(all(n, 'OBJE').map((o) => ptr(o.value)).filter((m) => m && T().has(m)))) : ''}
    ${section('Used by', usedList(x))}
    ${section('Comments', `<div class="pg-comments" data-x="${esc(x)}"></div>`)}
    ${section('History', `<div class="pg-history" data-x="${esc(x)}"></div>`)}
  </article>`;
}

export function repoPage(x) {
  const n = T().node(x);
  const addr = [first(n, 'ADDR'), first(n, 'PHON'), first(n, 'EMAIL'), first(n, 'WWW')].filter(Boolean);
  return `<article class="pg-page" data-x="${esc(x)}"><header class="pg-head"><div class="pg-head-main"><h1>${esc(first(n, 'NAME') || nameOf(x))}</h1><p class="pg-head-sub muted">Repository</p>
    <div class="pg-head-actions">${atLeast('editor') ? `<button type="button" class="btn small" data-act="edit-repo">${ICONS.pencil}<span>Edit</span></button>` : ''}</div></div></header>
    ${addr.length ? `<p>${addr.map((a) => linkify(esc(a))).join('<br>')}</p>` : ''}
    ${section('Sources held here', usedList(x))}
    ${section('History', `<div class="pg-history" data-x="${esc(x)}"></div>`)}</article>`;
}

export function notePage(x) {
  const n = T().node(x);
  return `<article class="pg-page" data-x="${esc(x)}"><header class="pg-head"><div class="pg-head-main"><h1>Note</h1>
    <div class="pg-head-actions">${atLeast('editor') ? `<button type="button" class="btn small" data-act="edit-note">${ICONS.pencil}<span>Edit</span></button>` : ''}</div></div></header>
    <div class="pg-note big pg-md">${md(n.value)}</div>
    ${section('Used by', usedList(x))}
    ${section('Comments', `<div class="pg-comments" data-x="${esc(x)}"></div>`)}
    ${section('History', `<div class="pg-history" data-x="${esc(x)}"></div>`)}</article>`;
}

export function mediaPage(x) {
  const n = T().node(x);
  const files = all(n, 'FILE');
  const title = first(n, 'TITL') || first(n, 'FILE.TITL') || (files[0] ? files[0].value.split(/[\\/]/).pop() : 'Media');
  const body = files.map((f, i) => {
    const path = f.value;
    const isImg = /\.(jpe?g|png|gif|webp|avif|bmp)$/i.test(path) || /^(jpe?g|png|gif|webp)$/i.test(first(f, 'FORM'));
    const isPdf = /\.pdf$/i.test(path);
    const isAudio = /\.(mp3|m4a|wav|ogg)$/i.test(path);
    const isVideo = /\.(mp4|mov|webm)$/i.test(path);
    const url = mediaUrl(tid(), x, { n: i, v: T().get(x).rev });
    if (/^https?:\/\//i.test(path)) return `<p><a href="${esc(path)}" target="_blank" rel="noopener noreferrer">${esc(path)}</a></p>`;
    return `<figure class="pg-figure">${isImg ? `<a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${esc(title)}"></a>`
      : isAudio ? `<audio controls src="${url}"></audio>` : isVideo ? `<video controls src="${url}"></video>`
      : `<a class="btn" href="${url}" target="_blank" rel="noopener">${ICONS.open}<span>Open ${isPdf ? 'PDF' : 'file'}</span></a>`}
      <figcaption class="muted small">${esc(path.split(/[\\/]/).pop())} · <a href="${url}&download=1">Download</a></figcaption></figure>`;
  }).join('');
  return `<article class="pg-page" data-x="${esc(x)}"><header class="pg-head"><div class="pg-head-main"><h1>${esc(title)}</h1><p class="pg-head-sub muted">Media</p>
    <div class="pg-head-actions">${atLeast('editor') ? `<button type="button" class="btn small" data-act="edit-media">${ICONS.pencil}<span>Edit</span></button>` : ''}</div></div></header>
    ${body || '<p class="muted">No file.</p>'}
    ${all(n, 'NOTE').length ? section('Notes', all(n, 'NOTE').map((nn) => `<div class="pg-note">${noteText(nn.value)}</div>`).join('')) : ''}
    ${section('Linked to', usedList(x))}
    ${section('Comments', `<div class="pg-comments" data-x="${esc(x)}"></div>`)}
    ${section('History', `<div class="pg-history" data-x="${esc(x)}"></div>`)}</article>`;
}

// ---------- Places ----------
// Every place used anywhere, as a hierarchy: country > state > town.
export function placeIndex() {
  const idx = { name: '', children: new Map(), events: [], lat: null, lng: null };
  for (const r of T().recs.values()) {
    if (r.stub || (r.type !== 'INDI' && r.type !== 'FAM')) continue;
    const n = T().node(r.xref);
    for (const c of n.children) {
      const p = find(c, 'PLAC');
      if (!p || !p.value) continue;
      const parts = placeParts(p.value).reverse();
      let node = idx;
      for (const part of parts) {
        if (!node.children.has(part)) node.children.set(part, { name: part, children: new Map(), events: [], lat: null, lng: null });
        node = node.children.get(part);
      }
      const f = readFact(c);
      node.events.push({ x: r.xref, f });
      if (f.lat != null && node.lat == null) { node.lat = f.lat; node.lng = f.lng; }
    }
  }
  return idx;
}

export function placePage(path) {
  const parts = path ? path.split('|') : [];
  let node = placeIndex();
  for (const p of parts) { node = node.children.get(p); if (!node) return '<div class="pg-page"><h1>Place not found</h1></div>'; }
  const count = (nd) => nd.events.length + [...nd.children.values()].reduce((s, c) => s + count(c), 0);
  const crumbs = [`<a href="${href('/places')}">All places</a>`, ...parts.map((p, i) => (i === parts.length - 1 ? `<span>${esc(p)}</span>` : `<a href="${href(`/places/${encodeURIComponent(parts.slice(0, i + 1).join('|'))}`)}">${esc(p)}</a>`))].join(' › ');
  const kids = [...node.children.values()].sort((a, b) => a.name.localeCompare(b.name));
  const evs = node.events.slice().sort((a, b) => (a.f.date.sort ?? 9e9) - (b.f.date.sort ?? 9e9));
  return `<article class="pg-page"><p class="pg-crumbs small">${crumbs}</p><h1>${esc(parts[parts.length - 1] || 'Places')}</h1>
    ${node.lat != null ? `<p class="muted small">${node.lat.toFixed(4)}, ${node.lng.toFixed(4)} · <a href="${href(`/map?place=${encodeURIComponent(path)}`)}">Show on map</a></p>` : ''}
    ${kids.length ? section(parts.length ? 'Places within' : 'Countries and regions', `<ul class="pg-list cols">${kids.map((k) => `<li><a href="${href(`/places/${encodeURIComponent([...parts, k.name].join('|'))}`)}">${esc(k.name)}</a> <span class="muted small">${count(k)}</span></li>`).join('')}</ul>`) : ''}
    ${evs.length ? section('Events here', `<table class="pg-table"><thead><tr><th>Who</th><th>Event</th><th>Date</th></tr></thead><tbody>${evs.map((e) => `<tr><td>${recLink(e.x)}</td><td>${esc(e.f.label)}</td><td>${esc(formatDate(e.f.date, { short: true }))}</td></tr>`).join('')}</tbody></table>`) : ''}
  </article>`;
}

// ---------- Comments and history (loaded after the page shows) ----------
export async function loadComments(el) {
  const x = el.dataset.x;
  try {
    const d = await api('GET', `/trees/${tid()}/comments?xref=${encodeURIComponent(x)}`);
    const canPost = atLeast('member');
    el.innerHTML = `${d.comments.length ? `<ul class="pg-comment-list">${d.comments.map((c) => `<li data-id="${c.id}"><div class="pg-comment-head"><strong>${esc(c.authorName || c.author)}</strong> <span class="muted small" title="${esc(dateTime(c.at))}">${esc(relTime(c.at))}${c.edited ? ' · edited' : ''}</span>${c.mine || atLeast('manager') ? `<button type="button" class="icon-btn tiny" data-act="comment-menu" data-id="${c.id}" data-mine="${c.mine ? 1 : 0}">${ICONS.dots}</button>` : ''}</div><div class="pg-comment-body">${linkify(esc(c.body))}</div></li>`).join('')}</ul>` : '<p class="muted small">No comments yet.</p>'}
      ${canPost ? `<form class="pg-comment-form"><textarea rows="2" placeholder="Ask a question or add what you know…" required maxlength="5000"></textarea><button class="btn small primary">Post</button></form>` : ''}`;
    const form = el.querySelector('form');
    if (form) form.onsubmit = async (e) => {
      e.preventDefault();
      const ta = form.querySelector('textarea');
      const text = ta.value.trim();
      if (!text) return;
      form.querySelector('button').disabled = true;
      try { await api('POST', `/trees/${tid()}/comments`, { xref: x, body: text }); loadComments(el); } catch (err) { toast(err.message); form.querySelector('button').disabled = false; }
    };
    el.onclick = (e) => {
      const b = e.target.closest('[data-act="comment-menu"]');
      if (!b) return;
      const id = b.dataset.id;
      const c = d.comments.find((k) => String(k.id) === id);
      menu(b, [
        b.dataset.mine === '1' && { label: 'Edit', icon: ICONS.pencil, onClick: async () => {
          const li = el.querySelector(`li[data-id="${id}"] .pg-comment-body`);
          li.innerHTML = '<form><textarea rows="3"></textarea><div class="pg-row"><button class="btn small primary">Save</button></div></form>';
          li.querySelector('textarea').value = c.body;
          li.querySelector('form').onsubmit = async (ev) => { ev.preventDefault(); try { await api('PATCH', `/trees/${tid()}/comments/${id}`, { body: li.querySelector('textarea').value }); loadComments(el); } catch (err) { toast(err.message); } };
        } },
        { label: 'Delete', icon: ICONS.trash, danger: true, onClick: async () => { try { await api('DELETE', `/trees/${tid()}/comments/${id}`); loadComments(el); } catch (err) { toast(err.message); } } },
      ].filter(Boolean), { align: 'end' });
    };
  } catch (err) { el.innerHTML = `<p class="muted small">${esc(err.message)}</p>`; }
}

export async function loadHistory(el) {
  const x = el.dataset.x;
  try {
    const d = await api('GET', `/trees/${tid()}/changes?xref=${encodeURIComponent(x)}`);
    el.innerHTML = d.sets.length ? `<ul class="pg-hist">${d.sets.map((s) => `<li><span class="pg-status ${s.status}">${esc(statusWord(s.status))}</span> ${esc(s.summary)} <span class="muted small">· ${esc(s.authorName || s.author)} · ${esc(relTime(s.at))}</span>${s.note ? `<div class="muted small">${esc(s.note)}</div>` : ''}</li>`).join('')}</ul><p class="small"><a href="${href(`/changes?xref=${encodeURIComponent(x)}`)}">See the changes in detail</a></p>` : '<p class="muted small">No changes since the import.</p>';
  } catch (err) { el.innerHTML = `<p class="muted small">${esc(err.message)}</p>`; }
}

export const statusWord = (s) => ({ pending: 'Waiting for review', accepted: 'Published', rejected: 'Not accepted', undone: 'Undone', withdrawn: 'Withdrawn' }[s] || s);

// ---------- Actions on record pages ----------
export function wireRecordPage(main, x) {
  $$('.pg-comments', main).forEach(loadComments);
  $$('.pg-history', main).forEach(loadHistory);
  $$('.pg-stories', main).forEach((el) => loadStories(el, el.dataset.x));
  // The two fact toggles are remembered on this device; they start as set in My account › Display.
  const toggle = (sel, cls, key, dflt) => {
    const box = $(sel, main);
    const table = main.querySelector('.pg-facts');
    if (!box || !table) return;
    const on = (localStorage.getItem(key) ?? dflt) === '1';
    box.checked = on;
    table.classList.toggle(cls, !on);
    box.onchange = () => { localStorage.setItem(key, box.checked ? '1' : '0'); table.classList.toggle(cls, !box.checked); };
  };
  toggle('[data-relev]', 'hide-relev', 'pg-relev', pref('relEvents') ? '1' : '0');
  toggle('[data-histev]', 'hide-histev', 'pg-histev', pref('histEvents') ? '1' : '0');
  main.onclick = (e) => {
    const j = e.target.closest('[data-jump]');
    if (j) { e.preventDefault(); const t = main.querySelector(j.getAttribute('href')); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const type = T().get(x) ? T().get(x).type : '';
    switch (act) {
      case 'edit-menu': menu(b, edit.personMenu(x)); break;
      case 'fam-menu': menu(b, edit.familyMenu(x)); break;
      case 'charts': menu(b, [
        { label: 'Ancestors (pedigree)', icon: ICONS.chart, onClick: () => { location.hash = href(`/chart/pedigree/${encodeURIComponent(x)}`); } },
        { label: 'Descendants', icon: ICONS.tree, onClick: () => { location.hash = href(`/chart/descendants/${encodeURIComponent(x)}`); } },
        { label: 'Hourglass', icon: ICONS.hourglass, onClick: () => { location.hash = href(`/chart/hourglass/${encodeURIComponent(x)}`); } },
        { label: 'Fan chart', icon: ICONS.fan, onClick: () => { location.hash = href(`/chart/fan/${encodeURIComponent(x)}`); } },
        { label: 'Interactive tree', icon: ICONS.family, onClick: () => { location.hash = href(`/chart/tree/${encodeURIComponent(x)}`); } },
        { label: 'Timeline', icon: ICONS.clock, onClick: () => { location.hash = href(`/chart/timeline/${encodeURIComponent(x)}`); } },
        { label: 'Compact tree', icon: ICONS.chart, onClick: () => { location.hash = href(`/chart/compact/${encodeURIComponent(x)}`); } },
        { label: 'Family book', icon: ICONS.source, onClick: () => { location.hash = href(`/chart/book/${encodeURIComponent(x)}`); } },
        { label: 'Lifespans', icon: ICONS.stats, onClick: () => { location.hash = href(`/chart/lifespans/${encodeURIComponent(x)}`); } },
        { label: 'Ancestors list', icon: ICONS.people, onClick: () => { location.hash = href(`/chart/ancestorlist/${encodeURIComponent(x)}`); } },
        { label: 'Descendants list', icon: ICONS.people, onClick: () => { location.hash = href(`/chart/descendantlist/${encodeURIComponent(x)}`); } },
        { label: 'Pedigree map', icon: ICONS.map, onClick: () => { location.hash = href(`/map?ancestors=${encodeURIComponent(x)}`); } },
        { label: 'How are we related?', icon: ICONS.link2, onClick: () => { location.hash = href(`/chart/relationship/${encodeURIComponent((state.info && state.info.person) || x)}/${encodeURIComponent(x)}`); } },
      ]); break;
      case 'more': menu(b, [
        { label: 'Individual report (print)', icon: ICONS.print, onClick: () => { location.hash = href(`/report/person/${encodeURIComponent(x)}`); } },
        { label: 'Ancestors report', icon: ICONS.print, onClick: () => { location.hash = href(`/report/ancestors/${encodeURIComponent(x)}`); } },
        { label: 'Descendants report', icon: ICONS.print, onClick: () => { location.hash = href(`/report/descendants/${encodeURIComponent(x)}`); } },
        { label: 'Related individuals report', icon: ICONS.print, onClick: () => { location.hash = href(`/report/related/${encodeURIComponent(x)}`); } },
        { label: 'Copy link', icon: ICONS.link, onClick: () => { window.navigator.clipboard.writeText(location.href).then(() => toast('Link copied')); } },
        { label: 'Add to my favourites', icon: ICONS.star || ICONS.plus, onClick: () => addFavourite(b, false, x) },
        atLeast('manager') && { label: 'Add to the tree\'s favourites', icon: ICONS.star || ICONS.plus, onClick: () => addFavourite(b, true, x) },
        { label: 'Add to clippings cart', icon: ICONS.export, submenu: () => [
          { label: 'Just this person', onClick: () => addToCart([x]) },
          { label: 'With parents, partners and children', onClick: () => addToCart([x], { family: true }) },
          { label: 'With all ancestors', onClick: () => addToCart([x], { ancestors: 99 }) },
          { label: 'With all descendants', onClick: () => addToCart([x], { descendants: 99 }) },
        ] },
        atLeast('manager') && state.info && state.info.person !== x && { label: 'This is me', icon: ICONS.person, onClick: () => edit.setMe(x) },
        state.info && state.info.home !== x && atLeast('manager') && { label: 'Make this the home person', icon: ICONS.home, onClick: () => edit.setHome(x) },
      ].filter(Boolean), { align: 'end' }); break;
      case 'fact': edit.editFact(x, Number(b.dataset.i)); break;
      case 'add-fact': edit.addFact(x); break;
      case 'add-relative': menu(b, edit.relativeMenu(x)); break;
      case 'add-parents': edit.addRelative(x, 'parents'); break;
      case 'add-child': edit.addRelative(type === 'FAM' ? x : x, 'child', b.dataset.f || (type === 'FAM' ? x : undefined)); break;
      case 'add-media': edit.addMedia(x); break;
      case 'add-source': edit.addCitation(x); break;
      case 'add-note': edit.addNote(x); break;
      case 'add-task': edit.addTask(x); break;
      case 'task': edit.addTask(x, Number(b.dataset.i)); break;
      case 'edit-source': edit.editSource(x); break;
      case 'edit-repo': edit.editRepo(x); break;
      case 'edit-note': edit.editNoteRecord(x); break;
      case 'edit-media': edit.editMediaRecord(x); break;
      default: break;
    }
  };
}

export function recordPage(x) {
  const r = T().get(x);
  if (!r) return { html: '<div class="pg-page"><h1>Not found</h1><p class="muted">This record doesn\'t exist, or you can\'t see it.</p></div>' };
  const page = { INDI: personPage, FAM: familyPage, SOUR: sourcePage, REPO: repoPage, NOTE: notePage, OBJE: mediaPage }[r.type];
  if (!page) return { html: `<div class="pg-page"><h1>${esc(r.type)} ${esc(x)}</h1><pre class="pg-raw">${esc(r.gedcom)}</pre></div>` };
  return { html: page(x), title: nameOf(x) };
}
export { h };
