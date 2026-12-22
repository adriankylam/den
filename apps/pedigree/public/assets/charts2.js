// More charts, like webtrees': compact tree, family book, lifespans, ancestors and descendants
// as numbered lists. Charts drawn as SVG reuse the chart frame (drag, zoom, print, save).
import { esc } from './ui.js';
import { T, href, recHref, nameOf, lifespan, isPrivate, shortName, personLink, birthOf } from './fmt.js';
import { find, first, parseDate, formatDate } from './gedcom.js';

const BW = 170; const BH = 48;

function box(x, cx, cy, { root = false } = {}) {
  const px = cx - BW / 2; const py = cy - BH / 2;
  if (!x) return `<g transform="translate(${px},${py})" class="cb empty"><rect width="${BW}" height="${BH}" rx="8"/></g>`;
  const priv = isPrivate(x);
  const p = T().person(x) || {};
  const sex = priv ? 'u' : (p.sex || 'U').toLowerCase();
  const name = priv ? 'Private' : shortName(x);
  const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  return `<g transform="translate(${px},${py})" class="cb sex-${sex}${root ? ' root' : ''}${priv ? ' private' : ''}" data-x="${esc(x)}" tabindex="0" role="link" aria-label="${esc(name)}">
    <rect width="${BW}" height="${BH}" rx="8"/><rect class="stripe" width="5" height="${BH}" rx="2"/>
    <text x="13" y="20" class="nm">${esc(clip(name, 21))}</text><text x="13" y="37" class="ls">${esc(priv ? '' : lifespan(x))}</text></g>`;
}

// ---------- Compact tree: an "H-tree" of ancestors around the person ----------
// Parents above and below, their parents left and right, and so on, so five generations fit
// in a square instead of a very wide chart.
export function compact(root, gens) {
  const t = T();
  const d = []; // offset of level l's parents from their child
  const ext = []; // half extents [x, y] of a subtree whose top node is at level l
  ext[gens - 1] = [BW / 2, BH / 2];
  for (let l = gens - 2; l >= 0; l--) {
    const [cx, cy] = ext[l + 1];
    const vertical = (l + 1) % 2 === 1;
    if (vertical) { d[l] = cy + BH / 2 + 14; ext[l] = [Math.max(BW / 2, cx), d[l] + cy]; } else { d[l] = cx + BW / 2 + 22; ext[l] = [d[l] + cx, Math.max(BH / 2, cy)]; }
  }
  const parts = [];
  const lines = [];
  const place = (x, l, px, py) => {
    parts.push(box(x, px, py, { root: l === 0 }));
    if (!x || l >= gens - 1) return;
    const f = t.father(x) || null; const m = t.mother(x) || null;
    if (!f && !m) return;
    const vertical = (l + 1) % 2 === 1;
    const [ax, ay] = vertical ? [px, py - d[l]] : [px - d[l], py];
    const [bx, by] = vertical ? [px, py + d[l]] : [px + d[l], py];
    if (vertical) { lines.push(`<path class="cl" d="M${px},${py - BH / 2}V${ay + BH / 2}M${px},${py + BH / 2}V${by - BH / 2}"/>`); } else lines.push(`<path class="cl" d="M${px - BW / 2},${py}H${ax + BW / 2}M${px + BW / 2},${py}H${bx - BW / 2}"/>`);
    place(f, l + 1, ax, ay);
    place(m, l + 1, bx, by);
  };
  place(root, 0, 0, 0);
  const [hx, hy] = ext[0];
  return { svg: `<g transform="translate(${hx},${hy})">${lines.join('')}${parts.join('')}</g>`, w: hx * 2, h: hy * 2 };
}

// ---------- Lifespans: bars from birth to death on one time line ----------
export function lifespans(xs) {
  const t = T();
  const nowY = new Date().getFullYear();
  const rows = [];
  for (const x of xs) {
    if (!t.has(x) || isPrivate(x)) continue;
    const p = t.person(x);
    let b = p.by; let dd = p.dy;
    const living = t.isLiving(x);
    const guessB = b == null;
    if (b == null && dd != null) b = dd - 70;
    if (b == null) continue;
    const guessD = dd == null && !living;
    if (dd == null) dd = living ? nowY : Math.min(nowY, b + 75);
    rows.push({ x, b, d: dd, living, guessB, guessD, sex: (p.sex || 'U').toLowerCase() });
  }
  if (!rows.length) return null;
  rows.sort((a, b) => a.b - b.b);
  const y0 = Math.floor(Math.min(...rows.map((r) => r.b)) / 10) * 10;
  const y1 = Math.ceil(Math.max(...rows.map((r) => r.d)) / 10) * 10;
  const PX = Math.max(4, Math.min(12, 900 / Math.max(1, y1 - y0)));
  const W = (y1 - y0) * PX;
  const parts = [];
  for (let yr = y0; yr <= y1; yr += 10) parts.push(`<path class="grid" d="M${(yr - y0) * PX},18V${30 + rows.length * 30}"/><text class="yr" x="${(yr - y0) * PX}" y="12" text-anchor="middle">${yr}</text>`);
  rows.forEach((r, i) => {
    const x0 = (r.b - y0) * PX; const w = Math.max(4, (r.d - r.b) * PX); const y = 26 + i * 30;
    parts.push(`<g class="lsbar sex-${r.sex}${r.guessB || r.guessD ? ' guess' : ''}" data-x="${esc(r.x)}" tabindex="0" role="link"><rect x="${x0}" y="${y}" width="${w}" height="22" rx="5"/>
      <text x="${x0 + 6}" y="${y + 15}" class="nm">${esc(nameOf(r.x))} <tspan class="ls">${esc(lifespan(r.x))}${r.living ? '' : ` (${r.d - r.b})`}</tspan></text></g>`);
  });
  return { svg: parts.join(''), w: W + 320, h: 40 + rows.length * 30 };
}

// Who to show on a lifespans chart: a person and their close family (or a list given).
export function closeFamily(x) {
  const t = T();
  const out = new Set([x]);
  for (const p of t.parents(x)) out.add(p);
  for (const s of t.siblings(x)) out.add(s);
  for (const s of t.spouses(x)) out.add(s);
  for (const c of t.children(x)) { out.add(c); for (const g of t.children(c)) out.add(g); }
  for (const p of t.parents(x)) for (const gp of t.parents(p)) out.add(gp);
  return [...out];
}

// ---------- Ancestors as a numbered list (Ahnentafel numbers) ----------
export function ancestorList(root, gens) {
  const t = T();
  const out = [];
  const seen = new Map();
  const walk = (x, n, g) => {
    if (!x || g > gens) return;
    const again = seen.has(x);
    out.push({ x, n, g, again: again ? seen.get(x) : null });
    if (again) return;
    seen.set(x, n);
    walk(t.father(x), n * 2, g + 1);
    walk(t.mother(x), n * 2 + 1, g + 1);
  };
  walk(root, 1, 1);
  out.sort((a, b) => a.n - b.n);
  const genName = (g) => (g === 1 ? 'The person' : g === 2 ? 'Parents' : g === 3 ? 'Grandparents' : `${'Great-'.repeat(g - 3)}grandparents`);
  let html = '';
  let cur = 0;
  for (const r of out) {
    if (r.g !== cur) { if (cur) html += '</ol>'; cur = r.g; html += `<h2>${genName(r.g)}</h2><ol class="pg-anclist">`; }
    html += `<li value="${r.n}"><span class="pg-anc-n">${r.n}</span>${personLink(r.x, { span: false })}${r.again ? ` <span class="muted small">(also number ${r.again}: the same person appears twice)</span>` : ''}${born(r.x)}</li>`;
  }
  return out.length ? `${html}</ol>` : '<p class="muted">No ancestors recorded.</p>';
}

// ---------- Descendants as a numbered list (d'Aboville numbers: 1, 1.1, 1.1.2) ----------
export function descendantList(root, gens) {
  const t = T();
  const seen = new Set();
  const walk = (x, num, g) => {
    if (!x || g > gens || seen.has(x)) return '';
    seen.add(x);
    const fams = t.fams(x);
    let kids = ''; let i = 0;
    for (const f of fams) {
      const sp = t.spouse(f, x);
      const fam = t.family(f);
      const inner = fam.chil.map((c) => walk(c, `${num}.${++i}`, g + 1)).join('');
      kids += `<li class="pg-desc-sp">${sp ? `<span class="muted small">with</span> ${personLink(sp)}` : '<span class="muted small">with an unknown partner</span>'}${inner ? `<ul class="pg-desclist">${inner}</ul>` : ''}</li>`;
    }
    return `<li><span class="pg-anc-n">${num}</span>${personLink(x, { span: false })}${born(x)}${kids && g < gens ? `<ul class="pg-desclist">${kids}</ul>` : ''}</li>`;
  };
  const html = walk(root, '1', 1);
  return html ? `<ul class="pg-desclist top">${html}</ul>` : '';
}

function born(x) {
  if (isPrivate(x)) return '';
  const n = T().node(x);
  const b = ['BIRT', 'CHR', 'BAPM'].map((tag) => find(n, tag)).find((f) => f && (first(f, 'DATE') || first(f, 'PLAC')));
  const d = ['DEAT', 'BURI'].map((tag) => find(n, tag)).find((f) => f && (first(f, 'DATE') || first(f, 'PLAC')));
  const bit = (f, w) => (f ? `${w} ${[formatDate(parseDate(first(f, 'DATE')), { short: true }), first(f, 'PLAC').split(',')[0]].filter(Boolean).join(', ')}` : '');
  const s = [bit(b, 'b.'), bit(d, 'd.')].filter(Boolean).join('; ');
  return s ? ` <span class="muted small">${esc(s)}</span>` : '';
}

// ---------- Family book: each family in turn, going down the generations ----------
// For every person: their parents, partner(s) and children, then the same for each child.
export function familyBook(root, gens) {
  const t = T();
  const seen = new Set();
  const pages = [];
  const visit = (x, g) => {
    if (!x || g > gens || seen.has(x) || isPrivate(x)) return;
    seen.add(x);
    const fams = t.fams(x);
    const parents = [t.father(x), t.mother(x)].filter(Boolean);
    pages.push(`<section class="pg-book-page"><h2>${personLink(x, { span: false })}</h2>${born(x)}
      ${parents.length ? `<p class="small"><span class="muted">${esc(sexWordOf(x))} of</span> ${parents.map((p) => personLink(p)).join(' and ')}</p>` : ''}
      ${fams.map((f) => { const sp = t.spouse(f, x); const fam = t.family(f); const mar = find(t.node(f), 'MARR'); return `<div class="pg-book-fam"><h3>${sp ? `With ${personLink(sp)}` : 'Family'}${mar && first(mar, 'DATE') ? ` <span class="muted small">married ${esc(formatDate(parseDate(first(mar, 'DATE')), { short: true }))}</span>` : ''}</h3>
        ${fam.chil.length ? `<ol class="pg-list">${fam.chil.map((c) => `<li>${personLink(c, { span: false })}${born(c)}</li>`).join('')}</ol>` : '<p class="muted small">No children recorded.</p>'}</div>`; }).join('')}</section>`);
    for (const f of fams) for (const c of t.family(f).chil) visit(c, g + 1);
  };
  visit(root, 1);
  return pages.join('');
}
function sexWordOf(x) { const p = T().person(x); return p && p.sex === 'M' ? 'Son' : p && p.sex === 'F' ? 'Daughter' : 'Child'; }

export { href, recHref, birthOf };
