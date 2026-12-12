// Interactive tree: the chosen person in the middle, ancestors to the right and descendants
// (with their partners) to the left. Every branch can be opened or closed with its + / − button,
// so you can walk out from one person as far as the tree goes.
import { T, isPrivate, nameOf, lifespan, facts, birthOf, formatDate, recHref, href } from './fmt.js';
import { pref } from './prefs.js';
import { esc } from './ui.js';

const BW = 190; const BH = 52; const GAP = 14; const COL = BW + 70; const SP = 18; // spouse box indent

const opened = new Map(); // root -> Set of open keys ('a:X' ancestors, 'd:X' descendants)

export function openSet(root, ag = pref('treeAncestors'), dg = pref('treeDescendants')) {
  if (opened.has(root)) return opened.get(root);
  const t = T(); const s = new Set();
  const up = (x, g) => { if (!x || g >= ag || isPrivate(x)) return; if (t.father(x) || t.mother(x)) { s.add(`a:${x}`); up(t.father(x), g + 1); up(t.mother(x), g + 1); } };
  const down = (x, g) => { if (!x || g >= dg || isPrivate(x)) return; if (t.children(x).length) { s.add(`d:${x}`); for (const c of t.children(x)) down(c, g + 1); } };
  up(root, 0); down(root, 0);
  opened.set(root, s);
  return s;
}

export function toggle(root, key) {
  const s = opened.get(root) || openSet(root);
  if (s.has(key)) s.delete(key); else s.add(key);
}

export function expandAll(root, dir, n = 3) {
  const t = T(); const s = opened.get(root) || openSet(root);
  const up = (x, g) => { if (!x || g >= n || isPrivate(x)) return; if (t.father(x) || t.mother(x)) { s.add(`a:${x}`); up(t.father(x), g + 1); up(t.mother(x), g + 1); } };
  const down = (x, g, seen) => { if (!x || g >= n || isPrivate(x) || seen.has(x)) return; seen.add(x); if (t.children(x).length) { s.add(`d:${x}`); for (const c of t.children(x)) down(c, g + 1, seen); } };
  if (dir === 'up') { s.clear(); up(root, 0); } else if (dir === 'down') down(root, 0, new Set());
}

export function resetTree(root) { opened.delete(root); }

export function treeView(root, box) {
  const t = T();
  const open = opened.get(root) || openSet(root);
  const parts = []; const lines = [];
  let minX = 0; let maxX = BW; let minY = 0; let maxY = 0;
  const grow = (px, py, w = BW) => { minX = Math.min(minX, px); maxX = Math.max(maxX, px + w); minY = Math.min(minY, py); maxY = Math.max(maxY, py + BH); };
  const btn = (key, px, py, isOpen) => `<g class="tv-btn" tabindex="0" data-tog="${esc(key)}" transform="translate(${px},${py})" role="button" aria-label="${isOpen ? 'Close' : 'Open'} this branch"><circle r="10"/><path d="M-5,0H5${isOpen ? '' : 'M0,-5V5'}"/></g>`;
  const hasParents = (x) => !!(t.father(x) || t.mother(x));

  // ----- Ancestors -----
  const seenUp = new Set();
  const ancH = (x) => {
    if (!x || isPrivate(x) || !open.has(`a:${x}`) || !hasParents(x) || seenUp.has(x)) return BH + GAP;
    seenUp.add(x);
    const h = [t.father(x), t.mother(x)].reduce((a, p) => a + ancH(p), 0);
    seenUp.delete(x);
    return Math.max(BH + GAP, h);
  };
  const placeUp = (x, col, top, h, isRoot) => {
    const cy = top + h / 2; const px = col * COL; const py = cy - BH / 2;
    if (!isRoot) { parts.push(box(x, px, py)); grow(px, py); }
    if (!x || isPrivate(x) || !hasParents(x) || seenUp.has(x)) return cy;
    const isOpen = open.has(`a:${x}`);
    parts.push(btn(`a:${x}`, px + BW + 14, cy, isOpen));
    if (!isOpen) return cy;
    seenUp.add(x);
    let y = top + (h - [t.father(x), t.mother(x)].reduce((a, p) => a + ancH(p), 0)) / 2;
    for (const p of [t.father(x), t.mother(x)]) {
      const ph = ancH(p);
      const pc = placeUp(p || null, col + 1, y, ph, false);
      lines.push(`<path class="cl" d="M${px + BW + 24},${cy}H${px + BW + 40}V${pc}H${(col + 1) * COL}"/>`);
      y += ph;
    }
    seenUp.delete(x);
    return cy;
  };

  // ----- Descendants -----
  const seenDown = new Set();
  const unitH = (x) => (1 + t.fams(x).filter((f) => t.spouse(f, x)).length) * (BH + 6) - 6 + GAP;
  const kidsOf = (x) => t.fams(x).map((f) => ({ f, sp: t.spouse(f, x), kids: t.family(f).chil }));
  const descH = (x) => {
    const u = unitH(x);
    if (isPrivate(x) || !open.has(`d:${x}`) || !t.children(x).length || seenDown.has(x)) return u;
    seenDown.add(x);
    const h = t.children(x).reduce((a, c) => a + descH(c), 0);
    seenDown.delete(x);
    return Math.max(u, h);
  };
  const placeDown = (x, col, top, h, isRoot) => {
    const u = unitH(x) - GAP;
    const ut = top + (h - u) / 2; const px = -col * COL;
    if (!isRoot) { parts.push(box(x, px, ut)); grow(px, ut); }
    const fams = kidsOf(x);
    const spY = {};
    let sy = ut + BH + 6;
    for (const fm of fams) {
      if (fm.sp) {
        parts.push(box(fm.sp, px + SP, sy, { w: BW - SP }));
        grow(px + SP, sy);
        lines.push(`<path class="cl spouse" d="M${px + 8},${ut + BH}V${sy + BH / 2}H${px + SP}"/>`);
        spY[fm.f] = sy + BH / 2; sy += BH + 6;
      } else spY[fm.f] = ut + BH / 2;
    }
    if (isPrivate(x) || !t.children(x).length || seenDown.has(x)) return ut + BH / 2;
    const isOpen = open.has(`d:${x}`);
    parts.push(btn(`d:${x}`, px - 14, ut + BH / 2, isOpen));
    if (!isOpen) return ut + BH / 2;
    seenDown.add(x);
    let y = top + (h - t.children(x).reduce((a, c) => a + descH(c), 0)) / 2;
    for (const fm of fams) {
      for (const c of fm.kids) {
        const ch = descH(c);
        const cTop = y + (ch - (unitH(c) - GAP)) / 2;
        placeDown(c, col + 1, y, ch, false);
        const ex = -(col + 1) * COL + BW;
        lines.push(`<path class="cl" d="M${px - 24},${spY[fm.f]}H${px - 40}V${cTop + BH / 2}H${ex}"/>`);
        y += ch;
      }
    }
    seenDown.delete(x);
    return ut + BH / 2;
  };

  // Root: its own box at (0, -BH/2), partners under it, both sides laid out around y = 0.
  const ah = ancH(root);
  placeUp(root, 0, -ah / 2, ah, true);
  const dh = descH(root);
  const u = unitH(root) - GAP;
  placeDown(root, 0, -BH / 2 - (dh - u) / 2, dh, true);
  parts.push(box(root, 0, -BH / 2, { root: true }));
  grow(0, -BH / 2);
  return { svg: lines.join('') + parts.join(''), minX: minX - 40, minY: minY - 20, w: maxX - minX + 80, h: maxY - minY + 40 };
}

// A small card about one person, shown when you click their box.
export function personCard(x) {
  const t = T();
  const f = facts(x);
  const d = (tag) => { const e = f.find((q) => q.tag === tag); return e ? [e.date ? formatDate(e.date, { short: true }) : '', e.place || ''].filter(Boolean).join(', ') : ''; };
  const b = d('BIRT') || d('CHR') || d('BAPM'); const de = d('DEAT') || d('BURI');
  const sp = t.spouses(x);
  return `<div class="tv-card" role="dialog"><strong>${esc(nameOf(x))}</strong><span class="muted small">${esc(lifespan(x))}</span>
    ${b ? `<div class="small"><span class="muted">Born</span> ${esc(b)}</div>` : ''}${de ? `<div class="small"><span class="muted">Died</span> ${esc(de)}</div>` : ''}
    ${sp.length ? `<div class="small"><span class="muted">Partner${sp.length > 1 ? 's' : ''}</span> ${sp.map((s) => esc(isPrivate(s) ? 'Private' : nameOf(s))).join(', ')}</div>` : ''}
    <div class="pg-row"><a class="btn small primary" href="${recHref(x)}">Open page</a><a class="btn small" href="${href(`/chart/tree/${encodeURIComponent(x)}`)}">Centre here</a></div></div>`;
}

export { birthOf };
