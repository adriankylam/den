// Showing records: names, life spans, links, facts, places, pictures.
import { esc, ICONS } from './ui.js';
import { state, mediaUrl } from './store.js';
import { pref } from './prefs.js';
import { parse, first, all, find, ptr, parseName, parseDate, formatDate, readFact, ageBetween, BIRTH_TAGS, DEATH_TAGS } from './gedcom.js';

export const T = () => { const t = state.tree; if (t && state.info && state.info.settings) t.maxAge = state.info.settings.maxAge; return t; };
export const tid = () => state.treeId;
export const href = (path) => `#/t/${tid()}${path}`;
export const recHref = (x) => href(`/x/${encodeURIComponent(x)}`);

export function isPrivate(x) { const r = T().get(x); return !!(r && r.stub); }

export function nameOf(x) {
  const t = T();
  const r = t.get(x);
  if (!r) return 'Unknown';
  if (r.stub) return 'Private';
  const s = t.sum(x);
  if (r.type === 'FAM') {
    const f = t.family(x);
    const n = [f && f.husb, f && f.wife].filter(Boolean).map((p) => shortName(p));
    return n.length ? n.join(' & ') : 'Family';
  }
  if (r.type === 'INDI' && (pref('nameOrder') === 'surname' || pref('surnameCaps'))) {
    const nm = parseName(first(t.node(x), 'NAME'), find(t.node(x), 'NAME'));
    if (nm.surname) {
      const sur = pref('surnameCaps') ? nm.surname.toLocaleUpperCase() : nm.surname;
      const given = [nm.prefix, nm.given].filter(Boolean).join(' ');
      if (pref('nameOrder') === 'surname') return given ? `${sur}, ${given}${nm.suffix ? ` ${nm.suffix}` : ''}` : sur;
      return s.title.replace(nm.surname, sur);
    }
  }
  return s.title;
}
export function shortName(x) {
  const r = T().get(x);
  if (!r) return '?';
  if (r.stub) return 'Private';
  const n = T().node(x);
  const nm = parseName(first(n, 'NAME'), find(n, 'NAME'));
  const given = (nm.given || '').split(/\s+/)[0];
  return [given, nm.surname].filter(Boolean).join(' ') || T().sum(x).title;
}

// "1880–1951", "b. 1945", "d. 1985" (approximate years get "c.")
export function lifespan(x) {
  const r = T().get(x);
  if (!r || r.stub || r.type !== 'INDI') return '';
  const n = T().node(x);
  const pick = (tags) => { for (const t of tags) { const f = find(n, t); if (f && first(f, 'DATE')) return parseDate(first(f, 'DATE')); } return null; };
  const b = pick(BIRTH_TAGS);
  const d = pick(DEATH_TAGS);
  const y = (p) => (p && p.year != null ? `${p.approx ? 'c. ' : ''}${p.year <= 0 ? `${1 - p.year} BCE` : p.year}` : '');
  const by = y(b); const dy = y(d);
  if (by && dy) return `${by}–${dy}`;
  if (by) return T().isLiving(x) ? `b. ${by}` : `${by}–`;
  if (dy) return `d. ${dy}`;
  return T().sum(x).dead ? 'deceased' : '';
}

export function sexClass(x) { const p = T().person(x); return p ? `sex-${(p.sex || 'U').toLowerCase()}` : 'sex-u'; }

export function personLink(x, { span = true, cls = '' } = {}) {
  if (!x || !T().has(x)) return '<span class="muted">Unknown</span>';
  if (isPrivate(x)) return `<span class="pg-private ${cls}">Private</span>`;
  const ls = span ? lifespan(x) : '';
  return `<a class="pg-plink ${sexClass(x)} ${cls}" href="${recHref(x)}">${esc(nameOf(x))}</a>${ls ? ` <span class="muted small">${esc(ls)}</span>` : ''}`;
}
export function recLink(x) {
  const r = T().get(x);
  if (!r) return `<span class="muted">${esc(x)}</span>`;
  if (r.type === 'INDI') return personLink(x);
  return `<a href="${recHref(x)}">${esc(nameOf(x))}</a>`;
}

// Places: "Ballarat, Victoria, Australia" -> parts (most specific first).
export const placeParts = (p) => String(p || '').split(',').map((s) => s.trim()).filter(Boolean);
export const placeHref = (p) => href(`/places/${encodeURIComponent(placeParts(p).reverse().join('|'))}`);
export function placeLink(p) {
  if (!p) return '';
  return `<a class="pg-place" href="${placeHref(p)}">${esc(p)}</a>`;
}

// A person's main picture (first OBJE marked _PRIM Y, else the first image).
export function mainPhoto(x) {
  const n = T().node(x);
  if (!n) return null;
  const objs = all(n, 'OBJE').map((o) => ({ x: ptr(o.value), prim: first(o, '_PRIM') === 'Y' })).filter((o) => o.x && T().has(o.x));
  const img = (o) => { const m = T().node(o.x); const f = first(m, 'FILE'); const form = (first(m, 'FILE.FORM') || f.split('.').pop() || '').toLowerCase(); return /jpe?g|png|gif|webp|avif|heic|tiff?|bmp/.test(form); };
  const pick = objs.find((o) => o.prim && img(o)) || objs.find(img);
  return pick ? pick.x : null;
}
export function thumb(x, { size = 64, cls = '' } = {}) {
  const m = x ? mainPhoto(x) : null;
  if (m) return `<img class="pg-thumb ${cls}" src="${mediaUrl(tid(), m, { thumb: true, v: T().get(m).rev })}" alt="" width="${size}" height="${size}" loading="lazy">`;
  return `<span class="pg-thumb pg-thumb-none ${sexClass(x)} ${cls}" style="width:${size}px;height:${size}px">${ICONS.person}</span>`;
}

// A fact as a table row on a person's page.
export function factRow(f, { birth = null, owner = null } = {}) {
  const date = formatDate(f.date);
  const age = pref('showAges') && birth && f.date.d1 && !['BIRT', 'CHR', 'BAPM'].includes(f.tag) ? ageBetween(birth, f.date) : null;
  const bits = [];
  if (f.value) bits.push(`<div class="pg-fact-value">${esc(f.value)}</div>`);
  if (f.place) bits.push(`<div>${placeLink(f.place)}</div>`);
  if (f.addr) bits.push(`<div class="muted small">${esc(f.addr)}</div>`);
  if (f.cause) bits.push(`<div class="small">Cause: ${esc(f.cause)}</div>`);
  if (f.age) bits.push(`<div class="muted small">Age given: ${esc(f.age)}</div>`);
  for (const n of f.notes) bits.push(`<div class="pg-fact-note small">${noteText(n)}</div>`);
  const cites = f.sources.map((s) => (s.xref ? `<a class="pg-cite" href="${recHref(s.xref)}" title="${esc(T().has(s.xref) ? nameOf(s.xref) : s.xref)}${s.page ? ` (${esc(s.page)})` : ''}">${ICONS.source}</a>` : `<span class="pg-cite" title="${esc(s.text)}">${ICONS.source}</span>`)).join('');
  const media = f.media.filter((m) => T().has(m)).map((m) => `<a href="${recHref(m)}"><img class="pg-fact-img" src="${mediaUrl(tid(), m, { thumb: true, v: T().get(m).rev })}" alt="" loading="lazy"></a>`).join('');
  return `<tr class="pg-fact ${f.tag === 'DEAT' || f.tag === 'BURI' ? 'pg-fact-death' : ''}">
    <th scope="row">${esc(f.label)}${owner ? `<div class="muted small">${owner}</div>` : ''}</th>
    <td class="pg-fact-date">${esc(date)}${age ? `<div class="muted small">age ${age.vague ? 'about ' : ''}${age.years}</div>` : ''}</td>
    <td>${bits.join('')}${media}${cites ? `<span class="pg-cites">${cites}</span>` : ''}</td></tr>`;
}

// A note value may be text or a pointer to a NOTE record. Notes may use simple Markdown.
export function noteText(v) {
  const x = ptr(v);
  if (x) {
    if (!T().has(x)) return '';
    const n = T().node(x);
    return `<div class="pg-md">${md(n.value)}</div><a class="muted small" href="${recHref(x)}">(shared note)</a>`;
  }
  return `<div class="pg-md">${md(v)}</div>`;
}

// ---------- A little safe Markdown for posts and notes ----------
// **bold**, *italic*, [text](https://link), # headings, - lists, > quotes, blank-line paragraphs.
export function md(text) {
  const inline = (s) => esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|#\/[^\s)]+)\)/g, (m, t, u) => `<a href="${u}"${u.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`)
    .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  const out = [];
  let list = null;
  const flush = () => { if (list) { out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; } };
  for (const block of String(text || '').replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n');
    for (const line of lines) {
      const ul = /^\s*[-*]\s+(.*)$/.exec(line);
      const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
      if (ul || ol) {
        const tag = ul ? 'ul' : 'ol';
        if (!list || list.tag !== tag) { flush(); list = { tag, items: [] }; }
        list.items.push((ul || ol)[1]);
        continue;
      }
      flush();
      const hd = /^(#{1,3})\s+(.*)$/.exec(line);
      if (hd) { out.push(`<h${hd[1].length + 2}>${inline(hd[2])}</h${hd[1].length + 2}>`); continue; }
      const q = /^>\s?(.*)$/.exec(line);
      if (q) { out.push(`<blockquote>${inline(q[1])}</blockquote>`); continue; }
      if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    }
    flush();
  }
  return out.join('').replace(/<\/p><p>/g, '<br>');
}


export function linkify(html) {
  return html.replace(/\n/g, '<br>').replace(/\bhttps?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
}

export function facts(x) {
  const n = T().node(x);
  if (!n) return [];
  return n.children.filter((c) => /^(_?[A-Z0-9]+)$/.test(c.tag) && !['NAME', 'SEX', 'FAMC', 'FAMS', 'OBJE', 'NOTE', 'SOUR', 'CHAN', 'RIN', 'RFN', 'AFN', 'REFN', '_UID', 'RESN', 'ASSO', '_ASSO', 'ALIA', 'SUBM', '_PRIVATE', 'HUSB', 'WIFE', 'CHIL', '_WT_USER', '_TODO', 'SUBN', 'ANCI', 'DESI', 'UID', 'EXID', 'CREA', '_PRIM', 'NCHI'].includes(c.tag)).map(readFact);
}

export function birthOf(x) {
  const n = T().node(x);
  if (!n) return null;
  for (const t of BIRTH_TAGS) { const f = find(n, t); if (f && first(f, 'DATE')) return parseDate(first(f, 'DATE')); }
  return null;
}

export function sexWord(x, m, f, u) { const p = T().person(x); return p && p.sex === 'M' ? m : p && p.sex === 'F' ? f : u; }
export { parse, first, all, find, ptr, formatDate, parseDate };
