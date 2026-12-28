// Charts as SVG: ancestors (pedigree), descendants, hourglass, fan, family tree (interactive),
// relationship path and a life timeline. Every chart can be dragged, zoomed, printed and saved.
import { esc, ICONS, toast } from './ui.js';
import { pref } from './prefs.js';
import { state, mediaUrl } from './store.js';
import { T, tid, href, recHref, nameOf, lifespan, isPrivate, shortName, facts, birthOf, formatDate, parseDate, mainPhoto } from './fmt.js';

import { relationship, path as relPath, paths as relPaths, step } from './rel.js';
import { compact, lifespans, closeFamily, ancestorList, descendantList, familyBook } from './charts2.js';
import { treeView, toggle, expandAll, resetTree, personCard } from './treeview.js';

const BW = 190; const BH = 52; const GX = 40; const GY = 34;

let clipN = 0;
function box(x, px, py, { root = false, w = BW, small = false } = {}) {
  if (!x) return `<g transform="translate(${px},${py})" class="cb empty"><rect width="${w}" height="${BH}" rx="10"/><text x="${w / 2}" y="${BH / 2 + 4}" text-anchor="middle">Unknown</text></g>`;
  const priv = isPrivate(x);
  const p = T().person(x) || {};
  const sex = priv ? 'u' : (p.sex || 'U').toLowerCase();
  const name = priv ? 'Private' : small ? shortName(x) : nameOf(x);
  const ls = priv ? '' : lifespan(x);
  const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const photo = priv || !pref('chartPhotos') ? null : mainPhoto(x);
  const initials = priv ? '?' : name.split(/\s+/).filter(Boolean).map((q) => q[0]).filter((c) => /\p{L}/u.test(c)).slice(0, 2).join('').toUpperCase();
  const id = `cbc${++clipN}`;
  const av = photo
    ? `<clipPath id="${id}"><circle cx="24" cy="${BH / 2}" r="16"/></clipPath><circle class="av" cx="24" cy="${BH / 2}" r="16"/><text class="ini" x="24" y="${BH / 2 + 4}" text-anchor="middle">${esc(initials)}</text><image href="${mediaUrl(tid(), photo, { thumb: true, v: T().get(photo).rev })}" x="8" y="${BH / 2 - 16}" width="32" height="32" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/>`
    : `<circle class="av" cx="24" cy="${BH / 2}" r="16"/><text class="ini" x="24" y="${BH / 2 + 4}" text-anchor="middle">${esc(initials)}</text>`;
  return `<g transform="translate(${px},${py})" class="cb sex-${sex}${root ? ' root' : ''}${priv ? ' private' : ''}" data-x="${esc(x)}" tabindex="0" role="link" aria-label="${esc(name)}">
    <rect width="${w}" height="${BH}" rx="10"/>${av}
    <text x="48" y="22" class="nm">${esc(clip(name, Math.floor((w - 50) / 7.2)))}</text>
    <text x="48" y="39" class="ls">${esc(ls)}</text></g>`;
}
const line = (x1, y1, x2, y2) => `<path class="cl" d="M${x1},${y1}H${(x1 + x2) / 2}V${y2}H${x2}"/>`;
const vline = (x1, y1, x2, y2) => `<path class="cl" d="M${x1},${y1}V${(y1 + y2) / 2}H${x2}V${y2}"/>`;

// ---------- Ancestors (left to right) ----------
function pedigree(root, gens) {
  const t = T();
  const slots = [[root]];
  for (let g = 1; g < gens; g++) {
    const prev = slots[g - 1];
    slots.push(prev.flatMap((x) => (x ? [t.father(x) || null, t.mother(x) || null] : [null, null])));
  }
  // Trim empty trailing generations.
  while (slots.length > 1 && slots[slots.length - 1].every((x) => !x)) slots.pop();
  const rows = 2 ** (slots.length - 1);
  const H = rows * (BH + 12);
  const parts = [];
  for (let g = 0; g < slots.length; g++) {
    const n = slots[g].length;
    for (let i = 0; i < n; i++) {
      const x = slots[g][i];
      if (!x && g > 0) continue;
      const y = (i + 0.5) * (H / n) - BH / 2;
      const px = g * (BW + GX);
      parts.push(box(x, px, y, { root: g === 0 }));
      if (g > 0) {
        const py = (Math.floor(i / 2) + 0.5) * (H / (n / 2));
        parts.unshift(line(px - GX, py, px, y + BH / 2));
      }
    }
  }
  return { svg: parts.join(''), w: slots.length * (BW + GX), h: H };
}

// ---------- Descendants (top to bottom) ----------
function descTree(x, gens, seen = new Set()) {
  const t = T();
  if (seen.has(x)) return { x, spouses: [], w: BW };
  seen.add(x);
  const node = { x, spouses: [], w: 0 };
  if (gens > 1) {
    for (const f of t.fams(x)) {
      const sp = t.spouse(f, x);
      const kids = t.family(f).chil.map((c) => descTree(c, gens - 1, seen));
      node.spouses.push({ f, sp, kids });
    }
  }
  const selfW = BW + node.spouses.length * (BW * 0.82 + 10);
  const kidsW = node.spouses.reduce((s, sp) => s + sp.kids.reduce((a, k) => a + k.w + GX / 2, 0), 0) - (node.spouses.some((s) => s.kids.length) ? GX / 2 : 0);
  node.w = Math.max(selfW, kidsW);
  return node;
}
function drawDesc(node, left, top, parts) {
  const selfW = BW + node.spouses.length * (BW * 0.82 + 10);
  const cx = left + node.w / 2;
  const sx = cx - selfW / 2;
  parts.push(box(node.x, sx, top, { root: !parts.length }));
  let kidLeft = left + (node.w - (node.spouses.reduce((s, sp) => s + sp.kids.reduce((a, k) => a + k.w + GX / 2, 0), 0) - (node.spouses.some((s) => s.kids.length) ? GX / 2 : 0))) / 2;
  node.spouses.forEach((s, i) => {
    const spx = sx + BW + 10 + i * (BW * 0.82 + 10);
    parts.push(box(s.sp, spx, top, { w: BW * 0.82, small: true }));
    parts.unshift(`<path class="cl spouse" d="M${spx - 10},${top + BH / 2}h10"/>`);
    const fromX = spx - 5; const fromY = top + BH;
    for (const k of s.kids) {
      const kx = kidLeft + k.w / 2;
      parts.unshift(vline(fromX, fromY, kx, top + BH + GY * 2));
      drawDesc(k, kidLeft, top + BH + GY * 2, parts);
      kidLeft += k.w + GX / 2;
    }
  });
}
function descendants(root, gens) {
  const tree = descTree(root, gens);
  const parts = [];
  drawDesc(tree, 0, 0, parts);
  const depth = (n) => 1 + Math.max(0, ...n.spouses.flatMap((s) => s.kids.map(depth)));
  return { svg: parts.join(''), w: tree.w, h: depth(tree) * (BH + GY * 2) };
}

// ---------- Hourglass: ancestors above, descendants below ----------
function hourglass(root, up, down) {
  const t = T();
  const d = descendants(root, down);
  // Ancestors drawn upwards, centred over the root.
  const parts = [];
  const levels = [[root]];
  for (let g = 1; g < up; g++) levels.push(levels[g - 1].flatMap((x) => (x ? [t.father(x) || null, t.mother(x) || null] : [null, null])));
  while (levels.length > 1 && levels[levels.length - 1].every((x) => !x)) levels.pop();
  const topW = (2 ** (levels.length - 1)) * (BW + 16);
  const W = Math.max(topW, d.w);
  const rootX = (W - d.w) / 2 + d.w / 2 - (BW + (T().fams(root).length * (BW * 0.82 + 10))) / 2;
  const upH = (levels.length - 1) * (BH + GY * 1.5);
  for (let g = 1; g < levels.length; g++) {
    const n = levels[g].length;
    const span = topW / n;
    const off = rootX + BW / 2 - topW / 2;
    for (let i = 0; i < n; i++) {
      const x = levels[g][i];
      if (!x) continue;
      const px = off + (i + 0.5) * span - BW / 2;
      const py = upH - g * (BH + GY * 1.5);
      parts.push(box(x, px, py));
      const childSpan = topW / (n / 2);
      const cx = g === 1 ? rootX + BW / 2 : off + (Math.floor(i / 2) + 0.5) * childSpan;
      const cy = upH - (g - 1) * (BH + GY * 1.5);
      parts.unshift(`<path class="cl" d="M${px + BW / 2},${py + BH}V${cy - GY * 0.75}H${cx}V${cy}"/>`);
    }
  }
  const shift = (W - d.w) / 2;
  return { svg: `${parts.join('')}<g transform="translate(${shift},${upH})">${d.svg}</g>`, w: Math.max(W, rootX + BW * 3), h: upH + d.h, minX: Math.min(0, rootX + BW / 2 - topW / 2) };
}

// ---------- Fan chart ----------
function fan(root, gens) {
  const t = T();
  const R0 = 70; const RW = 78;
  const R = R0 + (gens - 1) * RW;
  const parts = [];
  const cx = R; const cy = R;
  const arc = (r1, r2, a1, a2) => {
    const p = (r, a) => `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
    const large = a2 - a1 > Math.PI ? 1 : 0;
    return `M${p(r1, a1)}A${r1},${r1} 0 ${large} 1 ${p(r1, a2)}L${p(r2, a2)}A${r2},${r2} 0 ${large} 0 ${p(r2, a1)}Z`;
  };
  let level = [root];
  parts.push(`<g class="fs sex-${((T().person(root) || {}).sex || 'u').toLowerCase()} root" data-x="${esc(root)}"><circle cx="${cx}" cy="${cy}" r="${R0}"/><text x="${cx}" y="${cy - 4}" text-anchor="middle" class="nm">${esc(shortName(root))}</text><text x="${cx}" y="${cy + 14}" text-anchor="middle" class="ls">${esc(lifespan(root))}</text></g>`);
  for (let g = 1; g < gens; g++) {
    level = level.flatMap((x) => (x ? [t.father(x) || null, t.mother(x) || null] : [null, null]));
    const n = level.length;
    const r1 = R0 + (g - 1) * RW; const r2 = r1 + RW;
    for (let i = 0; i < n; i++) {
      const x = level[i];
      const a1 = Math.PI + (i / n) * Math.PI; const a2 = Math.PI + ((i + 1) / n) * Math.PI;
      const sex = x ? (isPrivate(x) ? 'u' : ((t.person(x) || {}).sex || 'u').toLowerCase()) : 'none';
      const mid = (a1 + a2) / 2; const rm = (r1 + r2) / 2;
      const tx = cx + rm * Math.cos(mid); const ty = cy + rm * Math.sin(mid);
      let deg = (mid * 180) / Math.PI;
      // Text reads along the radius for outer rings, across for inner ones.
      const radial = g >= 3;
      deg = radial ? deg + (deg > 270 ? 0 : 180) - 180 : deg + 90;
      if (radial && (mid > Math.PI * 1.5)) deg = (mid * 180) / Math.PI;
      if (radial && (mid <= Math.PI * 1.5)) deg = (mid * 180) / Math.PI + 180;
      const label = x ? (isPrivate(x) ? 'Private' : shortName(x)) : '';
      const maxChars = radial ? Math.floor(RW / 6.5) : Math.max(4, Math.floor(((a2 - a1) * rm) / 7));
      const clip = (s) => (s.length > maxChars ? `${s.slice(0, maxChars - 1)}…` : s);
      parts.push(`<g class="fs sex-${sex}"${x ? ` data-x="${esc(x)}"` : ''}><path d="${arc(r1, r2, a1, a2)}"/>${x ? `<g transform="translate(${tx},${ty}) rotate(${deg})"><text text-anchor="middle" class="nm" y="${g < 3 ? -2 : 3}">${esc(clip(label))}</text>${g < 4 ? `<text text-anchor="middle" class="ls" y="${g < 3 ? 13 : 16}">${esc(isPrivate(x) ? '' : lifespan(x))}</text>` : ''}</g>` : ''}</g>`);
    }
    if (level.every((x) => !x)) break;
  }
  return { svg: parts.join(''), w: 2 * R, h: R + R0 * 0.2 };
}

// ---------- Family (interactive): grandparents, parents, siblings, partners, children ----------
function family(root) {
  const t = T();
  const parts = [];
  const pX = (BW + 24);
  // Row 0: grandparents (4), row 1: parents (2), row 2: root + siblings + partners, row 3: children.
  const f = t.father(root); const m = t.mother(root);
  const gps = [f ? t.father(f) : null, f ? t.mother(f) : null, m ? t.father(m) : null, m ? t.mother(m) : null];
  const sibs = t.siblings(root);
  const partners = t.fams(root).map((fam) => ({ fam, sp: t.spouse(fam, root), kids: t.family(fam).chil }));
  const kids = partners.flatMap((p) => p.kids);
  const row2 = [...sibs.slice(0, Math.ceil(sibs.length / 2)), root, ...partners.map((p) => p.sp).filter(Boolean), ...sibs.slice(Math.ceil(sibs.length / 2))];
  const W = Math.max(4, row2.length, kids.length) * pX;
  const centre = (n, i) => W / 2 + (i - (n - 1) / 2) * pX - BW / 2;
  const Y = [0, BH + GY * 1.6, 2 * (BH + GY * 1.6), 3 * (BH + GY * 1.6)];
  gps.forEach((g, i) => { if (g) parts.push(box(g, centre(4, i), Y[0])); });
  const parentXs = [centre(2, 0), centre(2, 1)];
  [f, m].forEach((p, i) => {
    parts.push(box(p || null, parentXs[i], Y[1]));
    const gp = [gps[i * 2], gps[i * 2 + 1]];
    if (gp.some(Boolean)) {
      const a = centre(4, i * 2) + BW / 2; const b = centre(4, i * 2 + 1) + BW / 2;
      parts.unshift(`<path class="cl" d="M${a},${Y[0] + BH}V${Y[0] + BH + GY * 0.8}H${b}V${Y[0] + BH}M${(a + b) / 2},${Y[0] + BH + GY * 0.8}V${Y[1]}"/>`);
    }
  });
  const kidsOfParents = row2.filter((x) => x === root || sibs.includes(x));
  const famMid = W / 2;
  row2.forEach((x, i) => {
    const px = centre(row2.length, i);
    parts.push(box(x, px, Y[2], { root: x === root }));
    if (kidsOfParents.includes(x) && (f || m)) parts.unshift(`<path class="cl" d="M${famMid},${Y[1] + BH}V${Y[2] - GY * 0.8}H${px + BW / 2}V${Y[2]}"/>`);
  });
  const rootX = centre(row2.length, row2.indexOf(root)) + BW / 2;
  partners.forEach((p) => {
    if (!p.sp) return;
    const sx = centre(row2.length, row2.indexOf(p.sp)) + BW / 2;
    parts.unshift(`<path class="cl spouse" d="M${rootX},${Y[2] + BH / 2}H${sx}"/>`);
  });
  kids.forEach((k, i) => {
    const px = centre(kids.length, i);
    parts.push(box(k, px, Y[3]));
    const from = partners.find((p) => p.kids.includes(k));
    const sx = from && from.sp ? (rootX + centre(row2.length, row2.indexOf(from.sp)) + BW / 2) / 2 : rootX;
    parts.unshift(`<path class="cl" d="M${sx},${Y[2] + BH / 2}V${Y[3] - GY * 0.8}H${px + BW / 2}V${Y[3]}"/>`);
  });
  return { svg: parts.join(''), w: W, h: Y[3] + BH };
}

// ---------- Relationship path ----------
function relChart(a, b, given) {
  const chain = given || relPath(T(), a, b);
  if (!chain) return null;
  const parts = [];
  // Zig-zag: up steps go up, down steps go down, partners sideways.
  let x = 0; let y = 0;
  const pos = [[0, 0]];
  for (let i = 1; i < chain.length; i++) {
    const s = step(T(), chain[i - 1], chain[i]);
    if (/father|mother|parent/.test(s)) y -= 1; else if (/son|daughter|child/.test(s)) y += 1;
    x += 1;
    pos.push([x, y]);
  }
  const minY = Math.min(...pos.map((p) => p[1]));
  const px = (i) => pos[i][0] * (BW + 30); const py = (i) => (pos[i][1] - minY) * (BH + GY * 1.5);
  for (let i = 0; i < chain.length; i++) {
    parts.push(box(chain[i], px(i), py(i), { root: i === 0 || i === chain.length - 1 }));
    if (i) {
      const s = step(T(), chain[i - 1], chain[i]);
      parts.unshift(`<path class="cl" d="M${px(i - 1) + BW},${py(i - 1) + BH / 2}L${px(i)},${py(i) + BH / 2}"/><text class="steplabel" x="${(px(i - 1) + BW + px(i)) / 2}" y="${(py(i - 1) + py(i)) / 2 + BH / 2 - 6}" text-anchor="middle">${esc(s)}</text>`);
    }
  }
  return { svg: parts.join(''), w: px(chain.length - 1) + BW, h: (Math.max(...pos.map((p) => p[1])) - minY) * (BH + GY * 1.5) + BH };
}

// ---------- Timeline ----------
function timeline(x) {
  const t = T();
  const evs = [];
  const add = (who, f, label) => { if (f.date && f.date.sort != null) evs.push({ who, f, label, y: f.date.d1.y + ((f.date.d1.m || 6) - 1) / 12 }); };
  for (const f of facts(x)) add(x, f, f.label);
  for (const fam of t.fams(x)) for (const c of t.family(fam).chil) if (!isPrivate(c)) for (const f of facts(c)) if (['BIRT', 'DEAT'].includes(f.tag)) add(c, f, `${f.tag === 'BIRT' ? 'Birth' : 'Death'} of ${shortName(c)}`);
  for (const p of t.parents(x)) if (!isPrivate(p)) for (const f of facts(p)) if (f.tag === 'DEAT') add(p, f, `Death of ${shortName(p)}`);
  for (const s of t.spouses(x)) if (!isPrivate(s)) for (const f of facts(s)) if (f.tag === 'DEAT') add(s, f, `Death of ${shortName(s)}`);
  if (!evs.length) return null;
  evs.sort((a, b) => a.y - b.y);
  const y0 = Math.floor(evs[0].y / 10) * 10; const y1 = Math.ceil((evs[evs.length - 1].y + 1) / 10) * 10;
  const PX = 9; const W = (y1 - y0) * PX + 40;
  const birth = birthOf(x);
  const parts = [`<path class="axis" d="M20,40H${W - 20}"/>`];
  for (let yr = y0; yr <= y1; yr += 10) parts.push(`<path class="tick" d="M${20 + (yr - y0) * PX},34v12"/><text class="yr" x="${20 + (yr - y0) * PX}" y="24" text-anchor="middle">${yr}</text>`);
  evs.forEach((e, i) => {
    const ex = 20 + (e.y - y0) * PX; const ey = 70 + i * 34;
    const age = birth && birth.d1 && e.f.date.d1 ? e.f.date.d1.y - birth.d1.y : null;
    parts.push(`<path class="cl" d="M${ex},40V${ey - 6}"/><circle class="dot ${e.who === x ? 'own' : ''}" cx="${ex}" cy="40" r="4"/>
      <a href="${recHref(e.who)}"><text class="ev" x="${ex + 6}" y="${ey}">${esc(e.label)} · ${esc(formatDate(e.f.date, { short: true }))}${age != null && age >= 0 && e.who !== x || (age != null && age > 0 && e.f.tag !== 'BIRT') ? ` · age ${age}` : ''}</text></a>`);
  });
  return { svg: parts.join(''), w: W + 280, h: 90 + evs.length * 34 };
}

// ---------- The chart page ----------
const KINDS = {
  tree: { title: 'Interactive tree' },
  family: { title: 'Close family' },
  pedigree: { title: 'Ancestors', opt: 'gens', def: 4, max: 8 },
  descendants: { title: 'Descendants', opt: 'gens', def: 3, max: 6 },
  hourglass: { title: 'Hourglass', opt: 'gens', def: 3, max: 5 },
  fan: { title: 'Fan chart', opt: 'gens', def: 5, max: 8 },
  timeline: { title: 'Timeline' },
  compact: { title: 'Compact tree', opt: 'gens', def: 4, max: 6 },
  lifespans: { title: 'Lifespans' },
  book: { title: 'Family book', opt: 'gens', def: 3, max: 6, html: true },
  ancestorlist: { title: 'Ancestors list', opt: 'gens', def: 5, max: 12, html: true },
  descendantlist: { title: 'Descendants list', opt: 'gens', def: 4, max: 12, html: true },
};

export { KINDS as CHART_KINDS };

// The interactive tree on its own, for the tree-first home screen.
export function treeStage(x) { return chartFrame(treeView(x, box), 'tree'); }
export function wireTreeStage(el, x, { onPick, onDouble } = {}) {
  const params = new URLSearchParams(); params.onPick = onPick; params.onDouble = onDouble;
  wireChart(el, 'tree', x, null, params);
}

export function chartPage(kind, x, b, params) {
  if (kind === 'relationship') {
    const r = relationship(T(), x, b);
    const blood = params.get('blood') === '1';
    const all = relPaths(T(), x, b, { blood });
    const n = Math.min(all.length - 1, Math.max(0, Number(params.get('n')) || 0));
    const c = all.length ? relChart(x, b, all[n]) : null;
    const base = `/chart/relationship/${encodeURIComponent(x)}/${encodeURIComponent(b)}`;
    const q = (o) => { const u = new URLSearchParams({ ...(blood ? { blood: '1' } : {}), n: String(n), ...o }); return href(`${base}?${u}`); };
    const pathTabs = all.length > 1 ? `<nav class="pg-tabs small">${all.map((pp, i) => `<a class="${i === n ? 'on' : ''}" href="${q({ n: String(i) })}">Path ${i + 1} <span class="muted">(${pp.length - 1} steps)</span></a>`).join('')}</nav>` : '';
    return { title: 'How are they related?', html: `<div class="pg-page wide"><h1>How are they related?</h1>
      <div class="pg-row"><button type="button" class="btn small" data-pick="a">${esc(nameOf(x))}</button><span class="muted">and</span><button type="button" class="btn small" data-pick="b">${esc(nameOf(b))}</button></div>
      <p class="pg-rel big">${c ? `${esc(nameOf(b))} is ${esc(nameOf(x))}'s <strong>${esc(r ? r.text : 'relative')}</strong>.` : 'No connection found in the tree.'}</p>
      <div class="pg-row"><label class="pg-switch small"><input type="checkbox" data-blood${blood ? ' checked' : ''}> Blood relatives only (don't go through marriages)</label></div>
      ${pathTabs}
      ${c ? chartFrame(c, 'relationship') : ''}</div>`, wire: (el) => wireChart(el, kind, x, b, params) };
  }
  const k = KINDS[kind];
  if (!k || !T().has(x)) return { html: '<div class="pg-page"><h1>Chart not found</h1></div>' };
  const gens = Math.max(2, Math.min(k.max || 4, Number(params.get('g')) || k.def || 4));
  const extra = kind === 'lifespans' ? (params.get('p') || '').split(',').filter((y) => y && T().has(y)) : [];
  const c = k.html ? null : kind === 'pedigree' ? pedigree(x, gens) : kind === 'descendants' ? descendants(x, gens) : kind === 'hourglass' ? hourglass(x, gens, gens) : kind === 'fan' ? fan(x, gens)
    : kind === 'tree' ? treeView(x, box) : kind === 'family' ? family(x) : kind === 'compact' ? compact(x, gens) : kind === 'lifespans' ? lifespans([...new Set([...closeFamily(x), ...extra])]) : timeline(x);
  const body = kind === 'book' ? `<div class="pg-book">${familyBook(x, gens)}</div>` : kind === 'ancestorlist' ? `<div class="pg-anc">${ancestorList(x, gens)}</div>` : kind === 'descendantlist' ? `<div class="pg-anc">${descendantList(x, gens)}</div>`
    : c ? chartFrame(c, kind) : '<p class="muted">Nothing to show yet.</p>';
  const relHref = href(`/chart/relationship/${encodeURIComponent((state.info && state.info.person) || x)}/${encodeURIComponent(x)}`);
  const opts = Object.entries(KINDS).map(([id, kk]) => `<option value="${href(`/chart/${id}/${encodeURIComponent(x)}`)}"${id === kind ? ' selected' : ''}>${esc(kk.title)}</option>`).join('') + `<option value="${relHref}">Relationship</option>`;
  return { title: `${k.title}: ${nameOf(x)}`, html: `<div class="pg-page wide pg-chartpage">
    <div class="pg-chartbar">
      <label class="pg-chartpick">${ICONS.chart}<select data-kind aria-label="Chart">${opts}</select></label>
      <div class="pg-chartwho"><a href="${recHref(x)}">${esc(nameOf(x))}</a> <span class="muted small">${esc(lifespan(x))}</span></div>
      <button type="button" class="btn small" data-pick="root">${ICONS.search}<span>Someone else</span></button>
      ${k.opt ? `<label class="pg-inline small">Generations <select data-gens>${Array.from({ length: k.max - 1 }, (_, i) => i + 2).map((n) => `<option${n === gens ? ' selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
      ${kind === 'lifespans' ? `<button type="button" class="btn small ghost" data-pick="add">${ICONS.plus}<span>Add a person</span></button>` : ''}
      ${kind === 'tree' ? `<span class="pg-grow"></span><button type="button" class="btn small ghost" data-tv="up">All ancestors</button><button type="button" class="btn small ghost" data-tv="down">3 generations down</button><button type="button" class="btn small ghost" data-tv="reset">Reset</button>` : ''}
      ${k.html ? `<button type="button" class="btn small ghost" data-printpage>${ICONS.print}<span>Print</span></button>` : ''}</div>
    ${body}
    ${k.html ? '' : `<p class="muted small">Drag to move, scroll or pinch to zoom. ${kind === 'tree' ? 'Use + and − to open and close branches. Click a person for details.' : `Click a person to ${kind === 'lifespans' ? 'open their page' : 'centre the chart on them'}.`}</p>`}</div>`, wire: (el) => wireChart(el, kind, x, b, params) };
}

function chartFrame(c, kind) {
  const pad = 20;
  const minX = (c.minX || 0) - pad;
  const minY = (c.minY || 0) - pad;
  // The tree's width already counts what is left of the chosen person.
  const vb = `${minX} ${minY} ${c.w + pad * 2 - (kind === 'tree' ? 0 : c.minX || 0)} ${c.h + pad * 2}`;
  return `<div class="pg-chart" data-kind="${kind}"><div class="pg-chart-tools">
    <button type="button" class="icon-btn small" data-z="in" aria-label="Zoom in">${ICONS.plus}</button>
    <button type="button" class="icon-btn small" data-z="out" aria-label="Zoom out"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button>
    <button type="button" class="icon-btn small" data-z="fit" aria-label="Fit">${ICONS.open}</button>
    <button type="button" class="icon-btn small" data-z="save" aria-label="Save as picture">${ICONS.export}</button>
    <button type="button" class="icon-btn small" data-z="print" aria-label="Print">${ICONS.print}</button></div>
    <svg class="pg-chart-svg" viewBox="${vb}" data-vb="${vb}" xmlns="http://www.w3.org/2000/svg">${c.svg}</svg></div>`;
}

function wireChart(el, kind, x, b, params) {
  const kp = el.querySelector('[data-kind]');
  if (kp) kp.onchange = () => { location.hash = kp.value; };
  const bl = el.querySelector('[data-blood]');
  if (bl) bl.onchange = () => { location.hash = href(`/chart/relationship/${encodeURIComponent(x)}/${encodeURIComponent(b)}${bl.checked ? '?blood=1' : ''}`); };
  const pr = el.querySelector('[data-printpage]');
  if (pr) pr.onclick = () => window.print();
  const svg = el.querySelector('.pg-chart-svg');
  const sel = el.querySelector('[data-gens]');
  if (sel) sel.onchange = () => { location.hash = href(`/chart/${kind}/${encodeURIComponent(x)}?g=${sel.value}`); };
  el.querySelectorAll('[data-pick]').forEach((btn) => { btn.onclick = async () => {
    const { pickPerson } = await import('./edit.js');
    const p = await pickPerson(btn);
    if (!p) return;
    if (btn.dataset.pick === 'a') location.hash = href(`/chart/relationship/${encodeURIComponent(p)}/${encodeURIComponent(b)}`);
    else if (btn.dataset.pick === 'b') location.hash = href(`/chart/relationship/${encodeURIComponent(x)}/${encodeURIComponent(p)}`);
    else if (btn.dataset.pick === 'add') location.hash = href(`/chart/${kind}/${encodeURIComponent(x)}?p=${encodeURIComponent([...(params.get('p') || '').split(',').filter(Boolean), p].join(','))}`);
    else location.hash = href(`/chart/${kind}/${encodeURIComponent(p)}${params.get('g') ? `?g=${params.get('g')}` : ''}`);
  }; });
  if (!svg) return;
  let vb = svg.dataset.vb.split(' ').map(Number);
  const set = () => svg.setAttribute('viewBox', vb.join(' '));
  const zoom = (f, cx = vb[0] + vb[2] / 2, cy = vb[1] + vb[3] / 2) => { vb = [cx - (cx - vb[0]) * f, cy - (cy - vb[1]) * f, vb[2] * f, vb[3] * f]; set(); };
  // Fit, but never blow a small chart up past its real size.
  const fit = () => { vb = svg.dataset.vb.split(' ').map(Number); set(); const r = svg.getBoundingClientRect(); const f = Math.min(r.width / vb[2], r.height / vb[3]); if (f > 1) zoom(f); };
  fit();
  // The tree starts with all of it in view. One too big to read that way starts at the smallest
  // readable size, around the chosen person and without empty space past its edges.
  const centreTree = () => {
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const [tx, ty, tw, th] = svg.dataset.vb.split(' ').map(Number);
    const sc = Math.max(0.7, Math.min(1, r.width / tw, r.height / th));
    const w = r.width / sc; const hh = r.height / sc;
    const along = (start, size, view, at) => (size <= view ? start - (view - size) / 2 : Math.min(start + size - view, Math.max(start, at - view / 2)));
    vb = [along(tx, tw, w, 95), along(ty, th, hh, 0), w, hh];
    set();
  };
  if (kind === 'tree') { centreTree(); if (!svg.getBoundingClientRect().height) requestAnimationFrame(centreTree); }
  el.querySelector('.pg-chart-tools').onclick = (e) => {
    const z = e.target.closest('[data-z]');
    if (!z) return;
    if (z.dataset.z === 'in') zoom(0.8); else if (z.dataset.z === 'out') zoom(1.25);
    else if (z.dataset.z === 'fit') fit();
    else if (z.dataset.z === 'print') window.print();
    else if (z.dataset.z === 'save') saveSvg(svg, `${kind}-${nameOf(x)}`);
  };
  let drag = null; let moved = false;
  const pts = new Map();
  svg.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, e); drag = { x: e.clientX, y: e.clientY, vb: [...vb] }; moved = false; });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const prev = pts.get(e.pointerId); pts.set(e.pointerId, e);
    if (pts.size === 2 && prev) {
      const [a, c] = [...pts.values()];
      const others = [...pts.values()].find((p) => p.pointerId !== e.pointerId);
      const d1 = Math.hypot(prev.clientX - others.clientX, prev.clientY - others.clientY);
      const d2 = Math.hypot(a.clientX - c.clientX, a.clientY - c.clientY);
      if (d1 && d2) zoom(d1 / d2);
      moved = true;
      return;
    }
    const r = svg.getBoundingClientRect();
    const s = vb[2] / r.width;
    const dx = (e.clientX - drag.x) * s; const dy = (e.clientY - drag.y) * s;
    if (!moved && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) { moved = true; try { svg.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } }
    vb = [drag.vb[0] - dx, drag.vb[1] - dy, vb[2], vb[3]]; set();
  });
  const end = (e) => { pts.delete(e.pointerId); if (!pts.size) drag = null; };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    const cx = vb[0] + ((e.clientX - r.left) / r.width) * vb[2]; const cy = vb[1] + ((e.clientY - r.top) / r.height) * vb[3];
    zoom(e.deltaY > 0 ? 1.12 : 0.89, cx, cy);
  }, { passive: false });
  if (kind === 'tree') {
    const redraw = () => { const c = treeView(x, box); svg.innerHTML = c.svg; svg.dataset.vb = `${c.minX - 20} ${c.minY - 20} ${c.w + 40} ${c.h + 40}`; };
    const card = () => el.querySelector('.tv-card');
    el.querySelectorAll('[data-tv]').forEach((b2) => { b2.onclick = () => { const a = b2.dataset.tv; if (a === 'reset') resetTree(x); else expandAll(x, a, a === 'up' ? 12 : 3); redraw(); fit(); }; });
    svg.addEventListener('click', (e) => {
      if (moved) return;
      const c0 = card(); if (c0) c0.remove();
      const tg = e.target.closest('[data-tog]');
      if (tg) { toggle(x, tg.dataset.tog); redraw(); return; }
      const g = e.target.closest('[data-x]');
      if (!g) return;
      if (isPrivate(g.dataset.x)) { toast('This person is private'); return; }
      if (params.onPick) { svg.querySelectorAll('.cb.sel').forEach((n) => n.classList.remove('sel')); g.classList.add('sel'); params.onPick(g.dataset.x); return; }
      const wrap = el.querySelector('.pg-chart');
      wrap.insertAdjacentHTML('beforeend', personCard(g.dataset.x));
      const r = wrap.getBoundingClientRect(); const cd = card();
      cd.style.left = `${Math.min(e.clientX - r.left + 8, r.width - cd.offsetWidth - 8)}px`;
      cd.style.top = `${Math.min(e.clientY - r.top + 8, r.height - cd.offsetHeight - 8)}px`;
    });
    svg.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const tg = e.target.closest('[data-tog]'); if (tg) { toggle(x, tg.dataset.tog); redraw(); return; } const g = e.target.closest('[data-x]'); if (g && params.onPick && !isPrivate(g.dataset.x)) params.onPick(g.dataset.x); } });
    if (params.onDouble) svg.addEventListener('dblclick', (e) => { const g = e.target.closest('[data-x]'); if (g && !isPrivate(g.dataset.x)) params.onDouble(g.dataset.x); });
    el.treeApi = { fit, redraw, centre: centreTree, panBy: (dx, dy) => { const r = svg.getBoundingClientRect(); const k = vb[2] / r.width; vb = [vb[0] + dx * k, vb[1] + dy * k, vb[2], vb[3]]; set(); } };
    return;
  }
  svg.addEventListener('click', (e) => {
    if (moved) return;
    const g = e.target.closest('[data-x]');
    if (!g) return;
    const p = g.dataset.x;
    if (isPrivate(p)) { toast('This person is private'); return; }
    if (kind === 'relationship' || kind === 'timeline' || kind === 'lifespans' || e.metaKey || e.ctrlKey) location.hash = recHref(p);
    else if (p === x) location.hash = recHref(p);
    else location.hash = href(`/chart/${kind}/${encodeURIComponent(p)}${params.get('g') ? `?g=${params.get('g')}` : ''}`);
  });
  svg.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const g = e.target.closest('[data-x]'); if (g) location.hash = recHref(g.dataset.x); } });
}

function saveSvg(svg, name) {
  const clone = svg.cloneNode(true);
  clone.setAttribute('viewBox', svg.dataset.vb);
  const css = `.cb rect{fill:#fff;stroke:#c9ced6}.cb .stripe{stroke:none}.av{fill:#e8edf5}.sex-m .av{fill:#9cc0f5}.sex-f .av{fill:#f3b4c8}.ini{font-size:12px;font-weight:600;fill:#fff}.sex-m .stripe,.fs.sex-m path,.fs.sex-m circle{fill:#9cc0f5}.sex-f .stripe,.fs.sex-f path,.fs.sex-f circle{fill:#f3b4c8}.sex-u .stripe,.sex-x .stripe,.fs.sex-u path{fill:#cfd5dd}.fs path,.fs circle{stroke:#fff}.fs.sex-none path{fill:#f2f4f7}.cl{fill:none;stroke:#9aa3ad;stroke-width:1.5}text{font:13px sans-serif;fill:#222}.ls{font-size:11px;fill:#666}.nm{font-weight:600}`;
  clone.insertAdjacentHTML('afterbegin', `<style>${css}</style>`);
  const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name.replace(/[^\w -]+/g, '').trim() || 'chart'}.svg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export { parseDate };
