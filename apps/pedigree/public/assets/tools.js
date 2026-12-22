// Calendar, statistics, map, printable reports, duplicates and merging, data checks,
// import/export and storage.
import { esc, $, ICONS, toast, relTime, confirmDialog, menu } from './ui.js';
import { state, api, atLeast, sync } from './store.js';
import { T, href, recHref, nameOf, lifespan, personLink, recLink, placeLink, placeParts, isPrivate, facts, birthOf, factRow, noteText, sexWord, shortName, first, all, find, ptr, formatDate, parseDate } from './fmt.js';
import { MONTH_NAMES, HEBREW_NAMES, soundex, nameWords, parseName, readFact, todayJdn, fromJdn, jdn, jdnToHebrew, hebrewToJdn } from './gedcom.js';
import { placeIndex } from './views.js';
import { openImport, runImport, exportFile } from './transfer.js';
import * as edit from './edit.js';
import { fixesTab, wireFixes } from './fixes.js';

const people = () => T().ofType('INDI').filter((r) => !r.stub).map((r) => r.xref);

// ---------- Calendar ----------
const ANNIV = { BIRT: 'Birthday', MARR: 'Wedding anniversary', DEAT: 'Died', BURI: 'Buried', CHR: 'Christened', BAPM: 'Baptised' };
function events() {
  const out = [];
  for (const r of T().recs.values()) {
    if (r.stub || (r.type !== 'INDI' && r.type !== 'FAM')) continue;
    const n = T().node(r.xref);
    for (const c of n.children) {
      if (!ANNIV[c.tag]) continue;
      const d = parseDate(first(c, 'DATE'));
      if (!d.d1 || d.qual && !['int'].includes(d.qual)) continue;
      out.push({ x: r.xref, tag: c.tag, d: d.d1, date: d, place: first(c, 'PLAC') });
    }
  }
  return out;
}

export function calendarPage(params) {
  const now = new Date();
  const view = params.get('view') || 'month';
  const month = Number(params.get('m')) || now.getMonth() + 1;
  const year = Number(params.get('y')) || now.getFullYear();
  const all_ = events();
  const nowY = now.getFullYear();
  const row = (e) => {
    const years = e.d.y ? (view === 'year' ? null : nowY - e.d.y) : null;
    const living = e.tag === 'BIRT' && T().isLiving(e.x);
    const label = e.tag === 'BIRT' ? (living ? `Birthday${years != null ? `, turns ${years}` : ''}` : `Born${years != null ? ` ${years} years ago` : ''}`)
      : e.tag === 'MARR' ? `Married${years != null ? ` ${years} years ago` : ''}` : `${ANNIV[e.tag]}${years != null ? ` ${years} years ago` : ''}`;
    return `<tr class="${living ? 'is-living' : ''}"><td class="pg-cal-day">${e.d.d || ''}</td><td>${recLink(e.x)}</td><td>${esc(label)}</td><td class="muted small">${esc(formatDate(e.date, { short: true }))}${e.place ? ` · ${esc(placeParts(e.place)[0])}` : ''}</td></tr>`;
  };
  let list; let title;
  if (view === 'yahrzeit') return yahrzeitPage();
  if (view === 'today') {
    list = all_.filter((e) => e.d.m === now.getMonth() + 1 && e.d.d === now.getDate());
    title = `Today, ${now.getDate()} ${MONTH_NAMES[now.getMonth()]}`;
  } else if (view === 'year') {
    list = all_.filter((e) => e.d.y === year).sort((a, b) => a.date.sort - b.date.sort);
    title = `Events in ${year}`;
  } else {
    list = all_.filter((e) => e.d.m === month && e.d.d).sort((a, b) => a.d.d - b.d.d || (a.tag === 'BIRT' ? -1 : 1));
    title = MONTH_NAMES[month - 1];
  }
  const nav = view === 'year'
    ? `<a class="btn small ghost" href="${href(`/calendar?view=year&y=${year - 1}`)}">‹ ${year - 1}</a><a class="btn small ghost" href="${href(`/calendar?view=year&y=${year + 1}`)}">${year + 1} ›</a><input class="pg-yr" type="number" value="${year}" data-yr aria-label="Year">`
    : view === 'month' ? `<a class="btn small ghost" href="${href(`/calendar?m=${month === 1 ? 12 : month - 1}`)}">‹ ${MONTH_NAMES[(month + 10) % 12]}</a><a class="btn small ghost" href="${href(`/calendar?m=${month === 12 ? 1 : month + 1}`)}">${MONTH_NAMES[month % 12]} ›</a>` : '';
  return { title: 'Calendar', html: `<div class="pg-page"><nav class="pg-tabs"><a class="${view === 'today' ? 'on' : ''}" href="${href('/calendar?view=today')}">Today</a><a class="${view === 'month' ? 'on' : ''}" href="${href('/calendar')}">Month</a><a class="${view === 'year' ? 'on' : ''}" href="${href(`/calendar?view=year&y=${year}`)}">A year in history</a><a href="${href('/calendar?view=yahrzeit')}">Yahrzeits</a></nav>
    <div class="pg-chart-head"><h1>${esc(title)}</h1><span class="pg-grow"></span>${nav}</div>
    ${list.length ? `<table class="pg-table pg-cal">${list.map(row).join('')}</table>` : '<p class="muted">Nothing recorded.</p>'}</div>`,
  wire: (el) => { const y = el.querySelector('[data-yr]'); if (y) y.onchange = () => { location.hash = href(`/calendar?view=year&y=${y.value}`); }; } };
}

// Upcoming birthdays and anniversaries (home page).
// Yahrzeits: the anniversary of a death in the Hebrew calendar, for the next twelve months.
function yahrzeitPage() {
  const rows = yahrzeits();
  return yahrzeitHtml(rows);
}

export function yahrzeits() {
  const today = todayJdn();
  const hy = jdnToHebrew(today).y;
  const rows = [];
  for (const r of T().ofType('INDI')) {
    if (r.stub) continue;
    const d = find(T().node(r.xref), 'DEAT');
    const pd = d ? parseDate(first(d, 'DATE')) : null;
    if (!pd || !pd.d1 || !pd.d1.d || pd.qual) continue;
    const h = jdnToHebrew(pd.d1.min);
    for (const y of [hy, hy + 1]) {
      let m = h.m;
      const leap = ((7 * y) + 1) % 19 < 7;
      if (m === 13 && !leap) m = 12; // Adar II in a year with one Adar
      let j = hebrewToJdn(y, m, h.d);
      if (jdnToHebrew(j).m !== m) j = hebrewToJdn(y, m, h.d - 1); // the 30th of a short month
      if (j >= today && j < today + 366 && j > pd.d1.min) { rows.push({ x: r.xref, j, h, years: y - h.y }); break; }
    }
  }
  rows.sort((a, b) => a.j - b.j);
  return rows;
}

function yahrzeitHtml(rows) {
  const g = (j) => { const d = fromJdn(j); return `${d.d} ${MONTH_NAMES[d.m - 1]} ${d.y}`; };
  return { title: 'Yahrzeits', html: `<div class="pg-page"><nav class="pg-tabs"><a href="${href('/calendar?view=today')}">Today</a><a href="${href('/calendar')}">Month</a><a href="${href('/calendar?view=year')}">A year in history</a><a class="on" href="${href('/calendar?view=yahrzeit')}">Yahrzeits</a></nav>
    <h1>Yahrzeits</h1><p class="muted small">The anniversary of each death by the Hebrew calendar, over the next year. It begins at sunset the evening before.</p>
    ${rows.length ? `<table class="pg-table"><thead><tr><th>Date</th><th>Who</th><th>Hebrew date</th><th></th></tr></thead><tbody>${rows.map((q) => `<tr><td>${esc(g(q.j))}</td><td>${recLink(q.x)}</td><td>${esc(`${q.h.d} ${HEBREW_NAMES[q.h.m]}`)}</td><td class="muted small">${q.years} ${q.years === 1 ? 'year' : 'years'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No deaths with exact dates.</p>'}</div>` };
}

export function upcoming(days = 14) {
  const t0 = todayJdn();
  const now = new Date();
  const out = [];
  for (const e of events()) {
    if (!e.d.m || !e.d.d || !['BIRT', 'MARR', 'DEAT'].includes(e.tag)) continue;
    if (e.tag === 'MARR') { const f = T().family(e.x); if (!f || [f.husb, f.wife].some((p) => p && !T().isLiving(p))) continue; }
    if (e.tag === 'BIRT' && !T().isLiving(e.x) && !atLeast('member')) continue;
    let y = now.getFullYear();
    let j = jdn(y, e.d.m, e.d.d);
    if (j < t0) { y++; j = jdn(y, e.d.m, e.d.d); }
    if (j - t0 <= days) out.push({ ...e, in: j - t0, turns: e.d.y ? y - e.d.y : null });
  }
  return out.sort((a, b) => a.in - b.in);
}

// ---------- Statistics ----------
function bars(rows, { max = null, unit = '' } = {}) {
  const top = max || Math.max(1, ...rows.map((r) => r[1]));
  return `<div class="pg-bars">${rows.map(([k, v, link]) => `<div class="pg-bar"><span class="pg-bar-k">${link ? `<a href="${link}">${esc(k)}</a>` : esc(k)}</span><span class="pg-bar-track"><span class="pg-bar-fill" style="width:${(v / top) * 100}%"></span></span><span class="pg-bar-v">${v}${unit}</span></div>`).join('')}</div>`;
}
export function statsPage() {
  const t = T();
  const ps = people();
  const sexes = { M: 0, F: 0, U: 0 };
  const surnames = new Map(); const givenM = new Map(); const givenF = new Map();
  const decades = new Map(); const lifespans = []; const marrAges = [];
  let living = 0;
  for (const x of ps) {
    const s = t.person(x);
    sexes[s.sex === 'M' || s.sex === 'F' ? s.sex : 'U']++;
    if (t.isLiving(x)) living++;
    const n = t.node(x);
    const nm = parseName(first(n, 'NAME'), find(n, 'NAME'));
    if (nm.surname) surnames.set(nm.surname, (surnames.get(nm.surname) || 0) + 1);
    const g = (nm.given || '').split(/\s+/)[0];
    if (g) (s.sex === 'F' ? givenF : givenM).set(g, ((s.sex === 'F' ? givenF : givenM).get(g) || 0) + 1);
    if (s.by != null) decades.set(Math.floor(s.by / 10) * 10, (decades.get(Math.floor(s.by / 10) * 10) || 0) + 1);
    if (s.by != null && s.dy != null && s.dy >= s.by && s.dy - s.by < 125) lifespans.push({ x, age: s.dy - s.by });
  }
  const fams = t.ofType('FAM').filter((r) => !r.stub);
  let kids = 0; let most = null;
  for (const f of fams) {
    const fam = t.family(f.xref);
    kids += fam.chil.length;
    if (!most || fam.chil.length > t.family(most).chil.length) most = f.xref;
    const m = find(t.node(f.xref), 'MARR');
    const md = m ? parseDate(first(m, 'DATE')) : null;
    if (md && md.year) for (const p of [fam.husb, fam.wife]) { if (!p || isPrivate(p)) continue; const b = t.person(p).by; if (b && md.year - b > 12 && md.year - b < 90) marrAges.push(md.year - b); }
  }
  const avg = (a) => (a.length ? Math.round(a.reduce((s, v) => s + v, 0) / a.length) : '–');
  const topN = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  const oldest = lifespans.sort((a, b) => b.age - a.age).slice(0, 10);
  const dec = [...decades.entries()].sort((a, b) => a[0] - b[0]);
  const card = (k, v) => `<div class="pg-stat"><span class="pg-stat-v">${v}</span><span class="muted small">${k}</span></div>`;
  return { title: 'Statistics', html: `<div class="pg-page wide"><h1>Statistics</h1><p class="muted small">From the records you can see.</p>
    <div class="pg-stats">${card('people', ps.length)}${card('families', fams.length)}${card('men', sexes.M)}${card('women', sexes.F)}${card('living', living)}${card('surnames', surnames.size)}${card('sources', t.ofType('SOUR').length)}${card('pictures and documents', t.ofType('OBJE').length)}${card('average lifespan', avg(lifespans.map((l) => l.age)))}${card('average age at marriage', avg(marrAges))}${card('children per family', fams.length ? (kids / fams.length).toFixed(1) : '–')}</div>
    <div class="pg-cols2">
      <section class="pg-sec"><h2>Most common surnames</h2>${bars(topN(surnames, 15).map(([k, v]) => [k, v, href(`/people?surname=${encodeURIComponent(k)}`)]))}</section>
      <section class="pg-sec"><h2>Longest lives</h2><ol class="pg-list">${oldest.map((o) => `<li>${personLink(o.x)} <span class="muted">${o.age} years</span></li>`).join('')}</ol></section>
      <section class="pg-sec"><h2>Popular names for boys</h2>${bars(topN(givenM, 10))}</section>
      <section class="pg-sec"><h2>Popular names for girls</h2>${bars(topN(givenF, 10))}</section>
      <section class="pg-sec full"><h2>Births by decade</h2>${bars(dec.map(([k, v]) => [`${k}s`, v]))}</section>
      ${most ? `<section class="pg-sec"><h2>Largest family</h2><p>${recLink(most)} with ${t.family(most).chil.length} children.</p></section>` : ''}
      ${moreStats(ps, fams)}
    </div></div>` };
}

// The rest of webtrees' statistics: by century and month, ages, places, families.
function moreStats(ps, fams) {
  const t = T();
  const nowY = new Date().getFullYear();
  const inc = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
  const ordinal = (n) => { const t2 = n % 100; const t1 = n % 10; return `${n}${t2 >= 11 && t2 <= 13 ? 'th' : t1 === 1 ? 'st' : t1 === 2 ? 'nd' : t1 === 3 ? 'rd' : 'th'}`; };
  const cent = (y) => `${ordinal(Math.floor(y / 100) + 1)} century`;
  const bCent = new Map(); const dCent = new Map(); const mCent = new Map(); const ageByCent = new Map();
  const bMonth = new Array(12).fill(0); const dMonth = new Array(12).fill(0); const mMonth = new Array(12).fill(0);
  const bPlace = new Map(); const dPlace = new Map(); const mPlace = new Map();
  const ageBands = new Map(); const kidsDist = new Map(); const firstChild = [];
  const oldestLiving = []; const grandkids = []; const marriages = new Map();
  let withSources = 0;
  const factOf = (n, tags) => tags.map((tag) => find(n, tag)).find((f) => f && (first(f, 'DATE') || first(f, 'PLAC')));
  for (const x of ps) {
    const n = t.node(x); const s = t.person(x);
    if (n.children.some((c) => c.tag === 'SOUR' || (c.children || []).some((k) => k.tag === 'SOUR'))) withSources++;
    const b = factOf(n, ['BIRT', 'CHR', 'BAPM']); const d = factOf(n, ['DEAT', 'BURI', 'CREM']);
    const bd = b ? parseDate(first(b, 'DATE')) : null; const dd = d ? parseDate(first(d, 'DATE')) : null;
    if (bd && bd.year) inc(bCent, Math.floor(bd.year / 100));
    if (dd && dd.year) inc(dCent, Math.floor(dd.year / 100));
    if (bd && bd.d1 && bd.d1.m && !bd.qual) bMonth[bd.d1.m - 1]++;
    if (dd && dd.d1 && dd.d1.m && !dd.qual) dMonth[dd.d1.m - 1]++;
    if (b && first(b, 'PLAC')) inc(bPlace, placeParts(first(b, 'PLAC'))[0]);
    if (d && first(d, 'PLAC')) inc(dPlace, placeParts(first(d, 'PLAC'))[0]);
    if (s.by != null && s.dy != null && s.dy >= s.by && s.dy - s.by < 125) {
      const age = s.dy - s.by;
      const c = Math.floor(s.dy / 100); const e = ageByCent.get(c) || [0, 0]; ageByCent.set(c, [e[0] + age, e[1] + 1]);
      inc(ageBands, Math.min(10, Math.floor(age / 10)));
    }
    if (t.isLiving(x) && s.by != null && nowY - s.by < 120) oldestLiving.push({ x, age: nowY - s.by });
    const nk = t.children(x).length;
    if (nk) { const g = t.children(x).reduce((sum, c) => sum + t.children(c).length, 0); if (g) grandkids.push({ x, n: g }); }
    inc(marriages, Math.min(4, t.fams(x).length));
    const kidYears = t.children(x).map((c) => t.person(c) && t.person(c).by).filter((y) => y != null);
    if (s.by != null && kidYears.length) { const a = Math.min(...kidYears) - s.by; if (a > 12 && a < 70) firstChild.push(a); }
  }
  for (const f of fams) {
    const fam = t.family(f.xref);
    inc(kidsDist, Math.min(10, fam.chil.length));
    const m = find(t.node(f.xref), 'MARR');
    const md = m ? parseDate(first(m, 'DATE')) : null;
    if (md && md.year) inc(mCent, Math.floor(md.year / 100));
    if (md && md.d1 && md.d1.m && !md.qual) mMonth[md.d1.m - 1]++;
    if (m && first(m, 'PLAC')) inc(mPlace, placeParts(first(m, 'PLAC'))[0]);
  }
  const byKey = (m, label) => [...m.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => [label(k), v]);
  const top = (m, n = 10) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  const months = (arr) => arr.map((v, i) => [MONTH_NAMES[i].slice(0, 3), v]);
  const sec = (title, body, full = false) => `<section class="pg-sec${full ? ' full' : ''}"><h2>${title}</h2>${body}</section>`;
  const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : '–');
  const name = (c) => cent(c * 100);
  return [
    sec('People with a source', `<p><strong>${ps.length ? Math.round((withSources / ps.length) * 100) : 0}%</strong> of people have at least one source cited.</p>`),
    sec('Average age when first becoming a parent', `<p><strong>${avg(firstChild)}</strong> years</p>`),
    sec('Births by century', bars(byKey(bCent, name))),
    sec('Deaths by century', bars(byKey(dCent, name))),
    sec('Average age at death, by century', bars([...ageByCent.entries()].sort((a, b) => a[0] - b[0]).map(([c, [sum, n]]) => [name(c), Math.round(sum / n)]), { unit: ' yrs' })),
    sec('Age at death', bars([...ageBands.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => [k === 10 ? '100+' : `${k * 10}–${k * 10 + 9}`, v]))),
    sec('Marriages by century', bars(byKey(mCent, name))),
    sec('Children per family', bars([...kidsDist.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => [k === 10 ? '10+' : String(k), v]))),
    sec('Number of marriages per person', bars([...marriages.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => [k === 4 ? '4+' : String(k), v]))),
    sec('Month of birth', bars(months(bMonth))),
    sec('Month of death', bars(months(dMonth))),
    sec('Month of marriage', bars(months(mMonth))),
    sec('Where people were born', bars(top(bPlace))),
    sec('Where people died', bars(top(dPlace))),
    sec('Where people married', bars(top(mPlace))),
    sec('Oldest living people', oldestLiving.length ? `<ol class="pg-list">${oldestLiving.sort((a, b) => b.age - a.age).slice(0, 10).map((o) => `<li>${personLink(o.x)} <span class="muted">about ${o.age}</span></li>`).join('')}</ol>` : '<p class="muted small">None you can see.</p>'),
    sec('Most grandchildren', grandkids.length ? `<ol class="pg-list">${grandkids.sort((a, b) => b.n - a.n).slice(0, 10).map((o) => `<li>${personLink(o.x)} <span class="muted">${o.n}</span></li>`).join('')}</ol>` : '<p class="muted small">None recorded.</p>'),
  ].join('');
}

// ---------- Map (OpenStreetMap tiles, places that have coordinates) ----------
// Saved map points (webtrees "locations") for place names, fetched once per tree.
let savedPts = null;
export async function savedPoints(force = false) {
  if (savedPts && !force && savedPts.tree === state.treeId) return savedPts.map;
  const names = [];
  const walk = (node, path) => { if (path.length) names.push(path.slice().reverse().join(', ')); for (const [k, c] of node.children) walk(c, [...path, k]); };
  walk(placeIndex(), []);
  let map = {};
  try { map = (await api('POST', `/trees/${state.treeId}/places/lookup`, { places: names })).points; } catch { map = {}; }
  savedPts = { tree: state.treeId, map };
  return map;
}

// The map: every place with a position, or one person's life (?x=), or their ancestors
// (?ancestors=x, webtrees "pedigree map", coloured by generation).
export function mapPage(params) {
  const x = params.get('x');
  const anc = params.get('ancestors');
  const focus = params.get('place');
  const who = x || anc;
  const title = x && T().has(x) ? `Map: ${nameOf(x)}` : anc && T().has(anc) ? `Pedigree map: ${nameOf(anc)}` : 'Map';
  return { title, html: `<div class="pg-page wide"><div class="pg-chart-head"><h1>${esc(title)}</h1><span class="pg-grow"></span>
    ${who ? `<a class="btn small ghost" href="${href('/map')}">Every place</a>` : ''}${anc ? `<label class="small">Generations <select data-gens>${[2, 3, 4, 5, 6, 8].map((g) => `<option${g === (Number(params.get('g')) || 4) ? ' selected' : ''}>${g}</option>`).join('')}</select></label>` : ''}
    ${atLeast('editor') ? `<a class="btn small" href="${href('/tools/locations')}">${ICONS.map}<span>Place things on the map</span></a>` : ''}</div>
    <div data-mapbox><p class="muted">Loading…</p></div></div>`,
  wire: async (el) => {
    const saved = await savedPoints();
    const gens = Number(params.get('g')) || 4;
    let only = null; // xref -> generation
    if (x && T().has(x)) only = new Map([[x, 0]]);
    if (anc && T().has(anc)) {
      only = new Map();
      const up = (p, g) => { if (!p || g > gens || only.has(p)) return; only.set(p, g); for (const q of T().parents(p)) up(q, g + 1); };
      up(anc, 1);
    }
    const pts = [];
    const walk = (node, path) => {
      const name = path.slice().reverse().join(', ');
      const pos = node.lat != null ? [node.lat, node.lng] : saved[name];
      let events = node.events;
      if (only) events = events.filter((ev) => only.has(ev.x) || (T().get(ev.x).type === 'FAM' && [T().family(ev.x).husb, T().family(ev.x).wife].some((p) => only.has(p))));
      if (pos && events.length) pts.push({ name, path: path.join('|'), lat: pos[0], lng: pos[1], n: events.length, events, gen: only ? Math.min(...events.map((ev) => only.get(ev.x) ?? 9)) : null });
      for (const [k, c] of node.children) walk(c, [...path, k]);
    };
    walk(placeIndex(), []);
    const box = $('[data-mapbox]', el);
    if (!box) return; // moved to another page while loading
    box.innerHTML = pts.length ? `<div class="pg-map" tabindex="0" aria-label="Map of places"><div class="pg-map-tiles"></div><div class="pg-map-pins"></div>
      <div class="pg-chart-tools"><button type="button" class="icon-btn small" data-z="in">${ICONS.plus}</button><button type="button" class="icon-btn small" data-z="out"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button></div>
      <div class="pg-map-credit small">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></div></div>
      ${anc ? `<p class="pg-legend small">${Array.from({ length: gens }, (_, i) => `<span class="pg-gen g${Math.min(i + 1, 8)}"></span>${i === 0 ? 'Self' : i === 1 ? 'Parents' : i === 2 ? 'Grandparents' : `${'Great-'.repeat(i - 2)}grandparents`}`).join(' ')}</p>` : ''}
      <div class="pg-map-info"></div>
      <p class="muted small">${pts.length} places shown.</p>`
      : `<p class="muted">No places with a map position${who ? ' for them' : ''} yet.${atLeast('editor') ? ` <a href="${href('/tools/locations')}">Place things on the map</a>.` : ''}</p>`;
    if (pts.length) slippy(box.querySelector('.pg-map'), pts, box.querySelector('.pg-map-info'), focus);
    const g = $('[data-gens]', el); if (g) g.onchange = () => { location.hash = href(`/map?ancestors=${encodeURIComponent(anc)}&g=${g.value}`); };
  } };
}

// Locations: give places a position by searching OpenStreetMap (Nominatim) or typing it in.
export function locationsPage() {
  return { title: 'Places on the map', html: '<div class="pg-page wide"><h1>Places on the map</h1><p class="muted small">Places need a position to show on maps. Search OpenStreetMap for each one, or type the latitude and longitude. Positions written in the GEDCOM (MAP) are used as they are.</p><div data-locs><p class="muted">Loading…</p></div></div>',
    wire: async (el) => {
      const saved = await savedPoints(true);
      const rows = [];
      const walk = (node, path) => { if (path.length) { const name = path.slice().reverse().join(', '); const count = node.events.length; rows.push({ name, gedcom: node.lat != null ? [node.lat, node.lng] : null, saved: saved[name] || null, count }); } for (const [k, c] of node.children) walk(c, [...path, k]); };
      walk(placeIndex(), []);
      rows.sort((a, b) => (!!(a.gedcom || a.saved) - !!(b.gedcom || b.saved)) || b.count - a.count || a.name.localeCompare(b.name));
      const box = $('[data-locs]', el);
      const missing = rows.filter((r) => !r.gedcom && !r.saved).length;
      box.innerHTML = `<p>${missing} of ${rows.length} places have no position.</p><table class="pg-table pg-locs"><thead><tr><th>Place</th><th>Used</th><th>Position</th><th></th></tr></thead><tbody>${rows.map((r, i) => `<tr data-i="${i}"><td>${esc(r.name)}</td><td class="muted small">${r.count}</td>
        <td>${r.gedcom ? `<span class="small">${r.gedcom[0].toFixed(4)}, ${r.gedcom[1].toFixed(4)} <span class="muted">(GEDCOM)</span></span>` : `<input class="pg-ll" data-ll value="${r.saved ? `${r.saved[0]}, ${r.saved[1]}` : ''}" placeholder="-37.81, 144.96" aria-label="Latitude, longitude">`}</td>
        <td>${r.gedcom ? '' : `<button type="button" class="btn small" data-find>${ICONS.search}<span>Find</span></button> <button type="button" class="btn small ghost" data-save>Save</button>`}</td></tr>`).join('')}</tbody></table>`;
      box.onclick = async (e) => {
        const tr = e.target.closest('tr[data-i]');
        if (!tr) return;
        const r = rows[Number(tr.dataset.i)];
        const input = $('[data-ll]', tr);
        if (e.target.closest('[data-find]')) {
          const b = e.target.closest('[data-find]');
          b.disabled = true;
          try {
            const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(r.name)}`, { headers: { accept: 'application/json' } });
            const found = res.ok ? await res.json() : [];
            if (!found.length) { toast('Not found. Try typing the position.'); return; }
            menu(b, found.map((f) => ({ label: f.display_name.slice(0, 90), onClick: () => { input.value = `${Number(f.lat).toFixed(5)}, ${Number(f.lon).toFixed(5)}`; save(r, input); } })));
          } catch { toast('Couldn\'t reach OpenStreetMap'); } finally { b.disabled = false; }
        }
        if (e.target.closest('[data-save]')) save(r, input);
      };
      const save = async (r, input) => {
        const v = input.value.trim();
        const m = /^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/.exec(v);
        if (v && !m) { toast('Type it as latitude, longitude, e.g. -37.81, 144.96'); return; }
        try {
          await api('PUT', `/trees/${state.treeId}/places`, { points: [{ place: r.name, lat: m ? Number(m[1]) : null, lng: m ? Number(m[2]) : null }] });
          savedPts = null;
          toast(m ? `${r.name} saved` : `${r.name} taken off the map`);
        } catch (err) { toast(err.message); }
      };
    } };
}

function slippy(box, pts, info, focus) {
  const lon2x = (lon, z) => ((lon + 180) / 360) * 256 * 2 ** z;
  const lat2y = (lat, z) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 256 * 2 ** z; };
  const W = () => box.clientWidth; const H = () => box.clientHeight;
  // Fit all points.
  const lats = pts.map((p) => p.lat); const lngs = pts.map((p) => p.lng);
  let z = 12;
  while (z > 1 && (lon2x(Math.max(...lngs), z) - lon2x(Math.min(...lngs), z) > W() - 80 || lat2y(Math.min(...lats), z) - lat2y(Math.max(...lats), z) > H() - 80)) z--;
  const f = focus && pts.find((p) => p.path === focus);
  let cx = f ? lon2x(f.lng, z) : (lon2x(Math.min(...lngs), z) + lon2x(Math.max(...lngs), z)) / 2;
  let cy = f ? lat2y(f.lat, z) : (lat2y(Math.max(...lats), z) + lat2y(Math.min(...lats), z)) / 2;
  if (f) { z = Math.min(13, z + 4); cx = lon2x(f.lng, z); cy = lat2y(f.lat, z); }
  const tiles = box.querySelector('.pg-map-tiles'); const pins = box.querySelector('.pg-map-pins');
  const draw = () => {
    const n = 2 ** z;
    const x0 = cx - W() / 2; const y0 = cy - H() / 2;
    const html = [];
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + W()) / 256); tx++) {
      for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + H()) / 256); ty++) {
        if (ty < 0 || ty >= n) continue;
        const wx = ((tx % n) + n) % n;
        html.push(`<img src="https://tile.openstreetmap.org/${z}/${wx}/${ty}.png" style="left:${tx * 256 - x0}px;top:${ty * 256 - y0}px" alt="" draggable="false" referrerpolicy="no-referrer-when-downgrade">`);
      }
    }
    tiles.innerHTML = html.join('');
    pins.innerHTML = pts.map((p, i) => `<button type="button" class="pg-pin${p.gen != null ? ` g${Math.min(p.gen, 8)}` : ''}" data-i="${i}" style="left:${lon2x(p.lng, z) - x0}px;top:${lat2y(p.lat, z) - y0}px" title="${esc(p.name)}"><span>${p.n}</span></button>`).join('');
  };
  draw();
  const zoomTo = (nz, px = W() / 2, py = H() / 2) => {
    nz = Math.max(1, Math.min(17, nz));
    if (nz === z) return;
    const wx = cx - W() / 2 + px; const wy = cy - H() / 2 + py;
    const k = 2 ** (nz - z);
    cx = wx * k - px + W() / 2; cy = wy * k - py + H() / 2; z = nz; draw();
  };
  box.querySelector('.pg-chart-tools').onclick = (e) => { const b = e.target.closest('[data-z]'); if (b) zoomTo(z + (b.dataset.z === 'in' ? 1 : -1)); };
  let drag = null;
  box.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; drag = { x: e.clientX, y: e.clientY, cx, cy }; box.setPointerCapture(e.pointerId); });
  box.addEventListener('pointermove', (e) => { if (!drag) return; cx = drag.cx - (e.clientX - drag.x); cy = drag.cy - (e.clientY - drag.y); draw(); });
  box.addEventListener('pointerup', () => { drag = null; });
  box.addEventListener('wheel', (e) => { e.preventDefault(); const r = box.getBoundingClientRect(); zoomTo(z + (e.deltaY < 0 ? 1 : -1), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  box.addEventListener('dblclick', (e) => { const r = box.getBoundingClientRect(); zoomTo(z + 1, e.clientX - r.left, e.clientY - r.top); });
  pins.addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    const p = pts[Number(b.dataset.i)];
    info.innerHTML = `<h2><a href="${href(`/places/${encodeURIComponent(p.path)}`)}">${esc(p.name)}</a></h2><ul class="pg-list">${p.events.slice(0, 50).map((ev) => `<li>${recLink(ev.x)} <span class="muted small">${esc(ev.f.label)} ${esc(formatDate(ev.f.date, { short: true }))}</span></li>`).join('')}</ul>`;
  });
}

// ---------- Printable reports ----------
export function reportPage(kind, x) {
  const t = T();
  if (!t.has(x)) return { html: '<div class="pg-page"><h1>Not found</h1></div>' };
  const head = (title) => `<div class="pg-report-bar no-print"><button type="button" class="btn small primary" data-print>${ICONS.print}<span>Print or save as PDF</span></button><a class="btn small ghost" href="${recHref(x)}">Back</a></div><h1>${esc(title)}</h1><p class="muted small">${esc((state.info && state.info.name) || '')} · ${new Date().toLocaleDateString()}</p>`;
  const personBlock = (p, { num = '' } = {}) => {
    if (isPrivate(p)) return `<div class="pg-rp"><h3>${num} Private</h3></div>`;
    const fs = facts(p);
    return `<div class="pg-rp"><h3>${esc(num)} ${esc(nameOf(p))} <span class="muted small">${esc(lifespan(p))}</span></h3>
      <table class="pg-facts compact">${fs.map((f) => factRow(f, { birth: birthOf(p) })).join('')}</table>
      ${t.fams(p).map((f) => { const sp = t.spouse(f, p); const kids = t.family(f).chil; return `<p class="small">${sp ? `Partner: ${esc(nameOf(sp))} ${esc(lifespan(sp))}` : 'Partner unknown'}${kids.length ? `. Children: ${kids.map((c) => esc(nameOf(c))).join(', ')}` : ''}.</p>`; }).join('')}</div>`;
  };
  let html = '';
  if (kind === 'person') {
    const n = t.node(x);
    html = `${head(`Individual report: ${nameOf(x)}`)}${personBlock(x)}
      <h2>Parents</h2><p>${t.parents(x).map((p) => `${esc(nameOf(p))} ${esc(lifespan(p))}`).join('<br>') || 'Not recorded'}</p>
      ${all(n, 'NOTE').length ? `<h2>Notes</h2>${all(n, 'NOTE').map((nn) => `<p>${noteText(nn.value)}</p>`).join('')}` : ''}
      ${all(n, 'SOUR').length ? `<h2>Sources</h2><ol>${all(n, 'SOUR').map((s) => `<li>${ptr(s.value) && t.has(ptr(s.value)) ? esc(nameOf(ptr(s.value))) : esc(s.value)}${first(s, 'PAGE') ? `, ${esc(first(s, 'PAGE'))}` : ''}</li>`).join('')}</ol>` : ''}`;
  } else if (kind === 'family') {
    const fam = t.family(x);
    html = `${head(`Family group sheet: ${nameOf(x)}`)}${[fam.husb, fam.wife].filter(Boolean).map((p) => personBlock(p)).join('')}
      <table class="pg-facts compact">${(t.get(x).stub ? [] : t.node(x).children.filter((c) => /^(MARR|DIV|ENGA)$/.test(c.tag)).map(readFact)).map((f) => factRow(f)).join('')}</table>
      <h2>Children</h2>${fam.chil.map((c, i) => personBlock(c, { num: `${i + 1}.` })).join('') || '<p>None recorded.</p>'}`;
  } else if (kind === 'ancestors') {
    // Ahnentafel: father of n is 2n, mother 2n+1.
    const out = []; const seen = new Set();
    const q = [[x, 1]];
    while (q.length && out.length < 500) {
      const [p, k] = q.shift();
      if (!p || seen.has(p)) continue;
      seen.add(p);
      out.push(`${personBlock(p, { num: `${k}.` })}`);
      if (!isPrivate(p)) { q.push([t.father(p), 2 * k], [t.mother(p), 2 * k + 1]); }
    }
    html = `${head(`Ancestors of ${nameOf(x)}`)}<p class="muted small">Numbered so a person's father is twice their number and their mother twice plus one.</p>${out.join('')}`;
  } else if (kind === 'descendants') {
    const out = []; const seen = new Set();
    const walk = (p, num, depth) => {
      if (!p || seen.has(p) || out.length > 500 || depth > 12) return;
      seen.add(p);
      out.push(`<div style="margin-left:${Math.min(depth, 8) * 14}px">${personBlock(p, { num })}</div>`);
      if (isPrivate(p)) return;
      t.children(p).forEach((c, i) => walk(c, `${num}.${i + 1}`, depth + 1));
    };
    walk(x, '1', 0);
    html = `${head(`Descendants of ${nameOf(x)}`)}${out.join('')}`;
  }
  return { title: 'Report', html: `<div class="pg-page pg-report">${html}</div>`, wire: (el) => { const b = el.querySelector('[data-print]'); if (b) b.onclick = () => window.print(); } };
}

// ---------- Duplicates and merging ----------
export function duplicates() {
  const t = T();
  const groups = new Map();
  for (const x of people()) {
    const n = t.node(x);
    const nm = parseName(first(n, 'NAME'), find(n, 'NAME'));
    const key = `${soundex(nm.surname)}|${soundex((nm.given || '').split(/\s+/)[0])}|${t.person(x).sex}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(x);
  }
  const pairs = [];
  for (const list of groups.values()) {
    if (list.length < 2 || list.length > 40) continue;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i]; const b = list[j];
      const ba = t.person(a).by; const bb = t.person(b).by;
      if (ba != null && bb != null && Math.abs(ba - bb) > 3) continue;
      if (t.parents(a).some((p) => t.parents(b).includes(p)) && ba !== bb) continue; // siblings with the same name
      let score = 1;
      if (ba != null && ba === bb) score += 2;
      if (nameOf(a) === nameOf(b)) score += 2;
      if (t.parents(a).some((p) => t.parents(b).includes(p))) score += 2;
      if (t.spouses(a).some((p) => t.spouses(b).includes(p))) score += 2;
      pairs.push({ a, b, score });
    }
  }
  return pairs.sort((p, q) => q.score - p.score).slice(0, 200);
}

export function mergePage(params) {
  const a = params.get('a'); const b = params.get('b');
  const t = T();
  const pick = (which, x) => `<button type="button" class="btn" data-pick="${which}">${x ? esc(nameOf(x)) : 'Choose a person'}</button>`;
  const col = (x) => (x ? `<div class="pg-merge-col"><h3>${personLink(x)}</h3><table class="pg-facts compact">${facts(x).map((f) => factRow(f)).join('')}</table>
    <p class="small">Parents: ${t.parents(x).map((p) => esc(nameOf(p))).join(', ') || 'none'}<br>Partners: ${t.spouses(x).map((p) => esc(nameOf(p))).join(', ') || 'none'}<br>Children: ${t.children(x).length}</p></div>` : '<div class="pg-merge-col muted">Pick someone</div>');
  return { title: 'Merge', html: `<div class="pg-page wide"><h1>Merge two records of the same person</h1>
    <p class="muted">Everything recorded about the second person is added to the first, every link moves over, and the second record is removed. A reviewer can undo it.</p>
    <div class="pg-row">${pick('a', a)}<span class="muted">keep, and add from</span>${pick('b', b)}</div>
    <div class="pg-merge">${col(a)}${col(b)}</div>
    ${a && b && a !== b ? `<p><button type="button" class="btn primary" data-merge>${ICONS.merge}<span>Merge into ${esc(nameOf(a))}</span></button> <button type="button" class="btn ghost" data-swap>Swap</button></p>` : ''}</div>`,
  wire: (el) => {
    el.querySelectorAll('[data-pick]').forEach((btn) => { btn.onclick = async () => { const p = await edit.pickPerson(btn); if (!p) return; const q = new URLSearchParams({ a: btn.dataset.pick === 'a' ? p : a || '', b: btn.dataset.pick === 'b' ? p : b || '' }); location.hash = href(`/tools/merge?${q}`); }; });
    const m = el.querySelector('[data-merge]');
    if (m) m.onclick = async () => { if (!await confirmDialog('Merge these records?', `${nameOf(b)} will be merged into ${nameOf(a)}.`, { ok: 'Merge' })) return; const res = await edit.merge(a, b); if (res && res.status === 'accepted') location.hash = recHref(a); };
    const s = el.querySelector('[data-swap]');
    if (s) s.onclick = () => { location.hash = href(`/tools/merge?a=${encodeURIComponent(b)}&b=${encodeURIComponent(a)}`); };
  } };
}

// ---------- Data checks ----------
export function checks() {
  const t = T();
  const out = [];
  const add = (x, text, level = 'warn') => out.push({ x, text, level });
  for (const x of people()) {
    const n = t.node(x);
    const s = t.person(x);
    if (!first(n, 'NAME').replace(/\//g, '').trim()) add(x, 'Has no name');
    if (!s.sex || s.sex === 'U') add(x, 'Sex not recorded', 'info');
    const fs = facts(x);
    for (const f of fs) if (f.date.text && !f.date.d1 && f.date.qual !== 'phrase') add(x, `${f.label} date "${f.date.text}" can't be read`);
    const b = birthOf(x);
    const d = fs.find((f) => f.tag === 'DEAT' && f.date.sort != null);
    if (b && d && d.date.max < b.min) add(x, 'Died before being born', 'error');
    if (b && d && d.date.d1 && b.d1 && d.date.d1.y - b.d1.y > 110) add(x, `Lived to over 110 (${d.date.d1.y - b.d1.y})`);
    if (d) for (const f of fs) if (!['DEAT', 'BURI', 'CREM', 'PROB', 'WILL', 'EVEN'].includes(f.tag) && f.date.min != null && f.date.min > d.date.max + 366) add(x, `${f.label} after death`);
    if (b) for (const f of fs) if (!['BIRT', 'CHR', 'BAPM'].includes(f.tag) && f.date.max != null && f.date.max < b.min - 1) add(x, `${f.label} before birth`);
    for (const p of t.parents(x)) {
      const pb = t.person(p) && t.person(p).by;
      if (b && b.year && pb) {
        const gap = b.year - pb;
        if (gap < 13) add(x, `${sexWord(p, 'Father', 'Mother', 'Parent')} only ${gap} at the birth`, gap < 0 ? 'error' : 'warn');
        if (gap > (t.person(p).sex === 'F' ? 55 : 75)) add(x, `${sexWord(p, 'Father', 'Mother', 'Parent')} ${gap} at the birth`);
      }
      const pd = t.person(p) && t.person(p).dy;
      if (b && b.year && pd && t.person(p).sex === 'F' && b.year > pd) add(x, 'Born after the mother died', 'error');
    }
    if (t.famc(x).length > 1 && !t.famc(x).some((f) => t.pedi(x, f) && t.pedi(x, f) !== 'birth')) add(x, 'Has two sets of parents and neither is marked adopted or foster', 'info');
  }
  for (const r of t.ofType('FAM')) {
    if (r.stub) continue;
    const f = t.family(r.xref);
    const members = [f.husb, f.wife, ...f.chil].filter(Boolean);
    if (members.length < 2) add(r.xref, members.length ? 'Family with only one person' : 'Empty family');
  }
  for (const r of t.ofType('OBJE')) if (!r.stub && !first(t.node(r.xref), 'FILE')) add(r.xref, 'Media record with no file');
  return out;
}

// People who aren't connected to the main tree, in groups, and records nothing links to.
export function unconnected() {
  const t = T();
  const seen = new Set(); const groups = [];
  for (const x of people()) {
    if (seen.has(x)) continue;
    const g = []; const q = [x]; seen.add(x);
    while (q.length) {
      const y = q.pop(); g.push(y);
      for (const z of [...t.parents(y), ...t.children(y), ...t.spouses(y)]) if (z && !seen.has(z) && t.has(z)) { seen.add(z); q.push(z); }
    }
    groups.push(g);
  }
  const home = state.info && (state.info.home || state.info.person);
  groups.sort((a, b) => (home && a.includes(home) ? -1 : home && b.includes(home) ? 1 : b.length - a.length));
  const linked = new Set();
  for (const r of t.recs.values()) if (!r.stub) for (const [, y] of t.sum(r.xref).links) linked.add(y);
  const orphans = [...t.recs.values()].filter((r) => !r.stub && ['SOUR', 'NOTE', 'OBJE', 'REPO', 'SUBM'].includes(r.type) && !linked.has(r.xref)).map((r) => r.xref);
  return { main: groups[0] || [], others: groups.slice(1), orphans };
}

// ---------- The Tools page ----------
export function toolsPage(sub, params) {
  if (sub === 'merge') return mergePage(params);
  if (sub === 'locations') return locationsPage();
  const tab = sub || 'import';
  const tabs = [['import', 'Import and export'], ['duplicates', 'Possible duplicates'], ['checks', 'Data checks'], ['unconnected', 'Unconnected'], atLeast('editor') && ['fixes', 'Data fixes'], atLeast('editor') && ['locations', 'Places on the map'], atLeast('manager') && ['storage', 'Storage']].filter(Boolean)
    .map(([id, l]) => `<a class="${tab === id ? 'on' : ''}" href="${href(`/tools/${id}`)}">${l}</a>`).join('');
  let body = '';
  if (tab === 'import') {
    body = `<section class="pg-sec"><h2>Export</h2><p class="muted small">Download the tree as a GEDCOM file, which any family tree program can open. You get what you can see${atLeast('manager') ? ' (as a manager, that is everything)' : ''}.</p>
      <div class="pg-row"><button type="button" class="btn" data-export="ged">${ICONS.export}<span>GEDCOM file</span></button><button type="button" class="btn" data-export="zip">${ICONS.export}<span>GEDCOM and media (ZIP)</span></button><span class="muted small" data-export-progress></span></div></section>
      ${atLeast('manager') ? `<section class="pg-sec"><h2>Import</h2>
      <p class="muted small">From webtrees: Control panel, then Family trees, then Export. Choose privacy "None" and include media files, then pick the ZIP (or .ged) here. Importing replaces this tree's records; comments and people stay.</p>
      <label class="btn">${ICONS.import}<span>Choose a .ged or .zip file</span><input type="file" accept=".ged,.zip,.GED,.ZIP" data-import hidden></label>
      <div class="pg-import" hidden></div></section>` : ''}`;
  } else if (tab === 'duplicates') {
    const pairs = duplicates();
    body = pairs.length ? `<table class="pg-table"><thead><tr><th>Person</th><th>Maybe the same as</th><th></th></tr></thead><tbody>${pairs.map((p) => `<tr><td>${personLink(p.a)}</td><td>${personLink(p.b)}</td><td>${atLeast('editor') ? `<a class="btn small" href="${href(`/tools/merge?a=${encodeURIComponent(p.a)}&b=${encodeURIComponent(p.b)}`)}">Compare</a>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No likely duplicates found.</p>';
  } else if (tab === 'checks') {
    const list = checks();
    body = list.length ? `<p class="muted small">${list.length} things to look at.</p><table class="pg-table"><tbody>${list.map((c) => `<tr class="lvl-${c.level}"><td>${recLink(c.x)}</td><td>${esc(c.text)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Everything looks fine.</p>';
  } else if (tab === 'unconnected') {
    const u = unconnected();
    body = `<p class="muted">The main tree has ${u.main.length} people. ${u.others.length ? `${u.others.reduce((a, g) => a + g.length, 0)} more are in ${u.others.length} separate ${u.others.length === 1 ? 'group' : 'groups'} with no link to it.` : 'Everyone is connected to it.'}</p>
      ${u.others.map((g, i) => `<details class="pg-sec"${i < 5 ? ' open' : ''}><summary>Group ${i + 1}: ${g.length} ${g.length === 1 ? 'person' : 'people'}</summary><ul class="pg-list">${g.slice(0, 200).map((x) => `<li>${personLink(x)}</li>`).join('')}</ul></details>`).join('')}
      <h2>Records nothing links to</h2>${u.orphans.length ? `<ul class="pg-list">${u.orphans.map((x) => `<li>${recLink(x)}</li>`).join('')}</ul>` : '<p class="muted">None. Every source, note, picture and repository is used.</p>'}`;
  } else if (tab === 'storage') {
    body = '<div data-storage><p class="muted">Loading…</p></div>';
  } else if (tab === 'fixes') {
    body = atLeast('editor') ? fixesTab() : '<p class="muted">Editors only.</p>';
  }
  return { title: 'Tools', html: `<div class="pg-page wide"><h1>Tools</h1><nav class="pg-tabs">${tabs}</nav>${body}</div>`, wire: (el) => wireTools(el, tab) };
}

function wireTools(el, tab) {
  if (tab === 'fixes') wireFixes(el);
  el.querySelectorAll('[data-export]').forEach((b) => { b.onclick = async () => {
    const prog = el.querySelector('[data-export-progress]');
    b.disabled = true;
    try { await exportFile({ media: b.dataset.export === 'zip', onProgress: (s) => { prog.textContent = s; } }); prog.textContent = 'Done'; } catch (err) { toast(err.message); } finally { b.disabled = false; }
  }; });
  const inp = el.querySelector('[data-import]');
  if (inp) inp.onchange = async () => {
    const file = inp.files[0];
    if (!file) return;
    const box = el.querySelector('.pg-import');
    box.hidden = false;
    box.innerHTML = '<p class="muted">Reading the file…</p>';
    let plan;
    try { plan = await openImport(file); } catch (err) { box.innerHTML = `<p class="bad">${esc(err.message)}</p>`; return; }
    const c = plan.counts;
    const has = state.info && state.info.records;
    box.innerHTML = `<div class="pg-card"><h3>${esc(plan.file)}</h3>
      <p>${c.INDI || 0} people, ${c.FAM || 0} families, ${c.SOUR || 0} sources, ${c.OBJE || 0} media records, ${c.NOTE || 0} notes, ${c.REPO || 0} repositories.</p>
      <p class="muted small">Made by ${esc(plan.info.sourceName || plan.info.source || 'an unknown program')}${plan.info.version ? ` (GEDCOM ${esc(plan.info.version)})` : ''}, ${esc(plan.charset)}.</p>
      ${plan.zip ? `<p>${plan.media.length} files found in the ZIP${plan.missing ? `, ${plan.missing} not found` : ''}.</p>` : plan.missing ? `<p class="muted small">${plan.missing} media files are referred to but not included. Use the ZIP export to bring pictures across.</p>` : ''}
      ${plan.warn ? `<p class="bad small">${esc(plan.warn)}</p>` : ''}
      ${has ? `<p class="bad small">This replaces the ${state.info.records} records already in this tree.</p>` : ''}
      <div class="pg-row"><button type="button" class="btn primary" data-go>${ICONS.import}<span>Import</span></button><span class="muted small" data-prog></span></div>
      <div class="pg-progress" hidden><span></span></div></div>`;
    box.querySelector('[data-go]').onclick = async (e) => {
      if (has && !await confirmDialog('Replace this tree?', `All ${state.info.records} records will be replaced by the file. Comments and members stay.`, { ok: 'Replace', danger: true })) return;
      e.target.closest('button').disabled = true;
      const bar = box.querySelector('.pg-progress'); bar.hidden = false;
      const txt = box.querySelector('[data-prog]');
      try {
        const res = await runImport(state.treeId, plan, { replace: true, onProgress: (s, f) => { txt.textContent = s; bar.firstElementChild.style.width = `${Math.round(f * 100)}%`; } });
        txt.textContent = `Imported ${res.people} people and ${res.families} families.${res.mediaUploaded ? ` ${res.mediaUploaded} files uploaded.` : ''}${res.mediaFailed ? ` ${res.mediaFailed} files failed.` : ''}${res.errors.length ? ` ${res.errors.length} records were skipped.` : ''}`;
        if (res.errors.length) box.insertAdjacentHTML('beforeend', `<details><summary>Skipped records</summary><ul class="small">${res.errors.slice(0, 100).map((x) => `<li>${esc(x.text)}: ${esc(x.error)}</li>`).join('')}</ul></details>`);
        state.rev = 0; state.epoch = -1;
        await sync();
        const me = await api('GET', '/me'); state.me = me; state.info = me.trees.find((t) => t.id === state.treeId);
        toast('Import finished', { action: 'Open the tree', onAction: () => { location.hash = href(''); } });
      } catch (err) { txt.textContent = `Stopped: ${err.message}. You can run the import again; it starts over.`; }
    };
  };
  const st = el.querySelector('[data-storage]');
  if (st) (async () => {
    try {
      const files = [];
      let after = '';
      for (let i = 0; i < 20; i++) { const d = await api('GET', `/trees/${state.treeId}/media-files?after=${encodeURIComponent(after)}`); files.push(...d.files); if (!d.next) break; after = d.next; }
      const used = new Set();
      for (const r of T().ofType('OBJE')) for (const f of all(T().node(r.xref), 'FILE')) used.add(f.value.replace(/\\/g, '/').replace(/^\.?\//, ''));
      const have = new Set(files.map((f) => f.path));
      const missing = [...used].filter((p) => !have.has(p) && !/^https?:/i.test(p));
      const unused = files.filter((f) => !used.has(f.path));
      const total = files.reduce((s, f) => s + f.size, 0);
      st.innerHTML = `<p>${files.length} files, ${(total / 1048576).toFixed(1)} MB (the free plan allows 10,000 MB).</p>
        ${missing.length ? `<h3>Referred to but not uploaded (${missing.length})</h3><ul class="small">${missing.slice(0, 200).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : '<p class="muted">Every media record has its file.</p>'}
        ${unused.length ? `<h3>Not used by any record (${unused.length})</h3><ul class="small">${unused.slice(0, 200).map((f) => `<li>${esc(f.path)} <span class="muted">${(f.size / 1024).toFixed(0)} KB</span> <button type="button" class="btn small ghost" data-del="${esc(f.path)}">Delete</button></li>`).join('')}</ul>` : ''}`;
      st.onclick = async (e) => { const b = e.target.closest('[data-del]'); if (!b) return; await api('DELETE', `/trees/${state.treeId}/media-files?path=${encodeURIComponent(b.dataset.del)}`); b.closest('li').remove(); };
    } catch (err) { st.innerHTML = `<p class="bad">${esc(err.message)}</p>`; }
  })();
}

export { relTime, readFact, nameWords, fromJdn };
