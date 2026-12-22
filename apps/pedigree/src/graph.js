// The privacy graph of a tree: for every record its type, years, death flag, restriction,
// links and rev, without the record text. Privacy (src/privacy.js) is worked out from it.
//
// Keeping reads low: the graph is cached in memory per isolate and in R2 (g/<tree>.json).
// A copy that is behind the tree's rev is brought up to date by reading only the rows changed
// since (records_rev and gone_rev indexes), so it is built from every row only once, when a
// tree is first opened (or if the R2 copy is lost).

import { Graph } from '../public/assets/gedcom.js';
import { famOf } from './records.js';

const mem = new Map(); // tree -> { rev, recs, built }
const SAVE_AFTER = 50; // write the R2 copy back when this many rows were caught up

export function clearGraphCache() { mem.clear(); }

const COLS = 'xref, type, by, ey, dead, resn, refs, fam, rev';
const entry = (r) => [r.type, r.by, r.ey, r.dead ? 1 : 0, r.resn || '', r.refs || '', r.fam || '', r.rev];

async function fromR2(env, tree) {
  if (!env.FILES) return null;
  try {
    const obj = await env.FILES.get(`g/${tree}.json`);
    if (!obj) return null;
    const data = JSON.parse(new TextDecoder().decode(await obj.arrayBuffer()));
    return data && data.v === 1 && data.recs ? { rev: data.rev, recs: data.recs } : null;
  } catch { return null; }
}

async function toR2(env, tree, g) {
  if (!env.FILES) return;
  await env.FILES.put(`g/${tree}.json`, JSON.stringify({ v: 1, rev: g.rev, recs: g.recs }), { httpMetadata: { contentType: 'application/json' } });
}

async function fullBuild(env, tree) {
  const recs = {};
  let rev = 0;
  // Every row once. Paged by primary key so a big tree doesn't need one huge result.
  let after = '';
  for (;;) {
    const { results } = await env.DB.prepare(`SELECT ${COLS} FROM records WHERE tree = ? AND xref > ? ORDER BY xref LIMIT 2000`).bind(tree, after).all();
    for (const r of results) { recs[r.xref] = entry(r); if (r.rev > rev) rev = r.rev; }
    if (results.length < 2000) break;
    after = results[results.length - 1].xref;
  }
  return { rev, recs };
}

// The tree row must be read already (its rev says how current the graph must be).
// Returns { rev, recs, graph } where graph is a gedcom.js Graph of people and families.
export async function getGraph(env, tree, treeRev, ctx) {
  let g = mem.get(tree);
  if (g && g.rev > treeRev) g = null; // the tree was replaced (import): start again
  let source = 'mem';
  if (!g) { g = await fromR2(env, tree); source = 'r2'; if (g && g.rev > treeRev) g = null; }
  let caught = 0;
  if (!g) { g = await fullBuild(env, tree); source = 'built'; caught = Infinity; }
  if (g.rev < treeRev) {
    const [chg, gone] = await env.DB.batch([
      env.DB.prepare(`SELECT ${COLS} FROM records WHERE tree = ? AND rev > ? ORDER BY rev LIMIT 5001`).bind(tree, g.rev),
      env.DB.prepare('SELECT xref, rev FROM gone WHERE tree = ? AND rev > ? ORDER BY rev LIMIT 5001').bind(tree, g.rev),
    ]);
    if (chg.results.length > 5000 || gone.results.length > 5000) {
      g = await fullBuild(env, tree); caught = Infinity;
    } else {
      const recs = { ...g.recs };
      // Deletions and changes in rev order (a record deleted and made again keeps the later one).
      const events = [...gone.results.map((r) => ({ rev: r.rev, gone: r.xref })), ...chg.results.map((r) => ({ rev: r.rev, row: r }))].sort((a, b) => a.rev - b.rev);
      for (const e of events) { if (e.gone) delete recs[e.gone]; else recs[e.row.xref] = entry(e.row); }
      g = { rev: treeRev, recs };
      caught = events.length;
    }
    g.rev = Math.max(g.rev, treeRev);
  }
  if (!g.graph) g.graph = buildGraph(g.recs);
  mem.set(tree, g);
  if (caught >= SAVE_AFTER || source === 'built') {
    const p = toR2(env, tree, g).catch((err) => console.error('graph save failed', err));
    if (ctx && ctx.waitUntil) ctx.waitUntil(p); else await p;
  }
  return g;
}

export function buildGraph(recs) {
  const g = new Graph();
  for (const [x, e] of Object.entries(recs)) if (e[0] === 'INDI') g.addPerson(x, { by: e[1], ey: e[2], dead: e[3] });
  for (const [x, e] of Object.entries(recs)) if (e[0] === 'FAM') g.addFamily(x, { ...famOf(e[6]), marr: e[1] });
  return g.link();
}

// After a tree is wiped (replace import), forget the cached copies.
export async function dropGraph(env, tree) {
  mem.delete(tree);
  if (env.FILES) await env.FILES.delete(`g/${tree}.json`);
}
