// Who sees what. Every record a person is sent passes through here, so a browser (or phone)
// only ever holds what its user may see.
//
// For each record the answer is 'full' (the record, with any parts they may not see taken
// out), 'stub' (a "Private" placeholder that keeps the tree's shape: links only, no names,
// dates or places) or 'hidden' (not sent at all).
//
// Roles (src/roles.js): viewer < member < editor < reviewer < manager.
//   - Dead people are open to everyone, unless the tree hides them from viewers.
//   - Living people: viewers get "Private"; members and editors see living relatives within
//     their step limit (0 = everyone); reviewers and managers see everyone.
//   - RESN on a record or fact: "none" opens a living person to all; "privacy" hides from
//     viewers; "confidential" is for managers only.
//   - Notes and media go with whoever they are attached to (visible if any record that uses
//     them is fully visible).

import { parse, write } from '../public/assets/gedcom.js';
import { famOf } from './records.js';
import { rank } from './roles.js';

export const DEFAULT_SETTINGS = {
  privateAs: 'private', // 'private' = show a "Private" box; 'hidden' = leave them out
  viewersSeeDead: true, // viewers can see people who have died
  viewersSeeSources: true,
  livingNames: false, // viewers see living people's names (still no dates or places)
};

export function treeSettings(json) {
  let s = {};
  try { s = typeof json === 'string' ? JSON.parse(json || '{}') : json || {}; } catch { s = {}; }
  return { ...DEFAULT_SETTINGS, ...s };
}

// g: getGraph() result; member: { role, person, steps }; settings: treeSettings().
// Returns { vis(xref) -> 'full'|'stub'|'hidden', hash } (cached on g per member key).
export function visibility(g, member, settings) {
  const key = `${member.role}|${member.person || ''}|${member.steps || 0}|${JSON.stringify(settings)}`;
  g.visCache = g.visCache || new Map();
  if (g.visCache.has(key)) return g.visCache.get(key);
  const r = rank(member.role);
  const recs = g.recs;
  const graph = g.graph;
  const out = new Map();

  let near = null;
  if (r < rank('reviewer') && member.steps > 0) {
    near = member.person && recs[member.person] ? graph.distances(member.person, member.steps) : new Map();
  }
  const living = graph.living;

  const personVis = (x, e) => {
    const resn = e[4];
    if (r >= rank('manager')) return 'full';
    if (resn === 'confidential') return 'stub';
    if (r >= rank('reviewer')) return 'full';
    if (resn === 'none') return 'full';
    const isMe = member.person === x;
    if (r >= rank('member')) {
      if (isMe) return 'full';
      if (!living.has(x)) return 'full';
      if (!near) return 'full';
      return near.has(x) ? 'full' : 'stub';
    }
    // viewer
    if (isMe) return 'full';
    if (resn === 'privacy') return 'stub';
    if (living.has(x)) return 'stub';
    return settings.viewersSeeDead ? 'full' : 'stub';
  };

  for (const [x, e] of Object.entries(recs)) if (e[0] === 'INDI') out.set(x, personVis(x, e));
  const hideStubs = settings.privateAs === 'hidden';
  if (hideStubs) for (const [x, v] of out) if (v === 'stub') out.set(x, 'hidden');

  for (const [x, e] of Object.entries(recs)) {
    if (e[0] !== 'FAM') continue;
    const f = famOf(e[6]);
    const spouses = [f.husb, f.wife].filter((p) => p && recs[p]);
    const members = [...spouses, ...f.chil.filter((c) => recs[c])];
    const resn = e[4];
    let v;
    if (r >= rank('manager')) v = 'full';
    else if (resn === 'confidential') v = 'stub';
    else if (resn === 'privacy' && r < rank('member')) v = 'stub';
    else if (spouses.length) v = spouses.every((p) => out.get(p) === 'full') ? 'full' : 'stub';
    else v = members.some((p) => out.get(p) === 'full') ? 'full' : 'stub';
    if (v === 'stub' && (hideStubs || !members.some((p) => out.get(p) !== 'hidden'))) v = 'hidden';
    out.set(x, v);
  }

  // Who points at each note and media record.
  const usedBy = new Map();
  for (const [x, e] of Object.entries(recs)) {
    if (!e[5]) continue;
    for (const t of e[5].split(' ')) { if (!usedBy.has(t)) usedBy.set(t, []); usedBy.get(t).push(x); }
  }
  const open = (resn) => {
    if (r >= rank('manager')) return true;
    if (resn === 'confidential') return false;
    if (resn === 'privacy') return r >= rank('member');
    return true;
  };
  // Sources and repositories first (they can't point at people), then notes and media,
  // which go with the records that use them.
  for (const [x, e] of Object.entries(recs)) {
    const t = e[0];
    if (t === 'INDI' || t === 'FAM') continue;
    if (!open(e[4])) { out.set(x, 'hidden'); continue; }
    if (t === 'SOUR' || t === 'REPO' || t === '_LOC') { out.set(x, r >= rank('member') || settings.viewersSeeSources ? 'full' : 'hidden'); continue; }
    if (t === 'SUBM') { out.set(x, 'full'); continue; }
  }
  for (const [x, e] of Object.entries(recs)) {
    const t = e[0];
    if (out.has(x)) continue;
    // NOTE, SNOTE, OBJE
    if (r >= rank('reviewer')) { out.set(x, 'full'); continue; }
    const users = (usedBy.get(x) || []).filter((u) => recs[u] && recs[u][0] !== 'NOTE' && recs[u][0] !== 'SNOTE' && recs[u][0] !== 'OBJE');
    if (!users.length) { out.set(x, r >= rank('member') ? 'full' : 'hidden'); continue; }
    out.set(x, users.some((u) => out.get(u) === 'full') ? 'full' : 'hidden');
    void t;
  }

  // A short fingerprint of the whole answer, so a browser knows when to re-check its copy.
  let h = 2166136261;
  const keys = [...out.keys()].sort();
  for (const k of keys) {
    const s = k + out.get(k)[0];
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  }
  const res = { vis: (x) => out.get(x) || 'hidden', hash: (h >>> 0).toString(36), map: out };
  if (g.visCache.size > 50) g.visCache.clear();
  g.visCache.set(key, res);
  return res;
}

// The "Private" placeholder for a person or family: links only.
export function stub(g, xref, v) {
  const e = g.recs[xref];
  if (!e) return null;
  const lines = [`0 @${xref}@ ${e[0]}`];
  if (e[0] === 'INDI') {
    lines.push('1 NAME Private //', '1 _PRIVATE Y');
    for (const f of g.graph.famc(xref)) if (v.vis(f) !== 'hidden') lines.push(`1 FAMC @${f}@`);
    for (const f of g.graph.fams(xref)) if (v.vis(f) !== 'hidden') lines.push(`1 FAMS @${f}@`);
  } else if (e[0] === 'FAM') {
    const f = famOf(e[6]);
    if (f.husb && v.vis(f.husb) !== 'hidden') lines.push(`1 HUSB @${f.husb}@`);
    if (f.wife && v.vis(f.wife) !== 'hidden') lines.push(`1 WIFE @${f.wife}@`);
    for (const c of f.chil) if (v.vis(c) !== 'hidden') lines.push(`1 CHIL @${c}@`);
    lines.push('1 _PRIVATE Y');
  } else return null;
  return lines.join('\n');
}

// A fully visible record, minus facts marked RESN the person may not see, and minus links to
// people and families they can't see at all.
export function redact(gedcom, role, v) {
  const r = rank(role);
  if (r >= rank('manager')) return gedcom;
  const needsResn = /\n[1-9]\d* RESN /.test(gedcom);
  const needsLinks = /@[^@\s]+@\s*$/m.test(gedcom.split('\n').slice(1).join('\n'));
  if (!needsResn && !needsLinks) return gedcom;
  const n = parse(gedcom);
  let changed = false;
  const keep = (c) => {
    const resn = (c.children || []).find((k) => k.tag === 'RESN');
    if (resn) {
      const val = String(resn.value).toLowerCase();
      if (val.includes('confidential')) return false;
      if (val.includes('privacy') && r < rank('member')) return false;
    }
    const m = /^@([^@\s]+)@$/.exec(String(c.value || '').trim());
    if (m && ['FAMC', 'FAMS', 'HUSB', 'WIFE', 'CHIL', 'ASSO', '_ASSO', 'ALIA'].includes(c.tag) && v.vis(m[1]) === 'hidden') return false;
    return true;
  };
  const walk = (node) => {
    const before = node.children.length;
    node.children = node.children.filter(keep);
    if (node.children.length !== before) changed = true;
    for (const c of node.children) walk(c);
  };
  walk(n);
  return changed ? write(n) : gedcom;
}

// What someone may do. Viewers and members only look (members can comment).
export function can(member, action) {
  const r = rank(member.role);
  switch (action) {
    case 'comment': return r >= rank('member');
    case 'edit': return r >= rank('editor');
    case 'publish': return r >= rank('reviewer') || (r >= rank('editor') && !!member.trusted);
    case 'review': return r >= rank('reviewer');
    case 'manage': return r >= rank('manager');
    default: return false;
  }
}
