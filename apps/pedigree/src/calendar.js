// Birthdays for Dogear's family calendar (the PedigreeCalendar entrypoint in worker.js; only
// Dogear's PEDIGREE service binding reaches it, never the internet).
//
// Who is on the calendar is chosen in Dogear: "immediate family" (the home person of the tree,
// their parents, partners, brothers and sisters, and children) plus people picked one by one,
// minus people taken off. Only living people come back, and only their day and month of birth
// plus the year (Dogear decides who may see the year). Nothing is copied: Dogear asks again
// when the calendar is opened (and keeps the answer for a few minutes).

import { getGraph } from './graph.js';
import { parse, find, first, parseDate, BIRTH_TAGS, all, parseName } from '../public/assets/gedcom.js';

const ORIGIN = 'https://pedigree.adrianlam.com';
const XREF = /^[A-Za-z0-9_.-]{1,32}$/;
const MAX_PEOPLE = 200;

// The tree the calendar uses: the first one with a home person, else the first one.
async function calendarTree(env, treeId) {
  if (treeId) return env.DB.prepare('SELECT id, name, rev, home FROM trees WHERE id = ?').bind(String(treeId)).first();
  return env.DB.prepare('SELECT id, name, rev, home FROM trees ORDER BY (home IS NULL), created_at LIMIT 1').first();
}

function cleanList(v) {
  return Array.isArray(v) ? [...new Set(v.map(String).filter((x) => XREF.test(x)))].slice(0, MAX_PEOPLE) : [];
}

// home person plus parents, partners, brothers and sisters, and children.
export function immediateFamily(graph, home) {
  if (!home || !graph.people.has(home)) return [];
  return [...new Set([home, ...graph.parents(home), ...graph.spouses(home), ...graph.siblings(home), ...graph.children(home)])];
}

// One person's birthday from their record text: { month, day, year } or null (no day known).
export function birthOf(gedcom) {
  const n = parse(gedcom);
  const birth = BIRTH_TAGS.map((t) => find(n, t)).find((x) => x && first(x, 'DATE'));
  if (!birth) return null;
  const d = parseDate(first(birth, 'DATE'));
  // Only plain dates with a day: "ABT 1950" or "MAR 1950" can't go on a calendar.
  if (!d.d1 || d.qual !== '' || !d.d1.m || !d.d1.d || d.d1.cal === 'HEBREW' || d.d1.cal === 'FRENCH_R') return null;
  return { month: d.d1.m, day: d.d1.d, year: d.d1.y || null };
}

function nameOf(gedcom) {
  const n = parse(gedcom);
  const names = all(n, 'NAME');
  const nm = parseName(names[0] ? names[0].value : '', names[0]);
  return { full: nm.full || '(no name)', given: nm.given || '' };
}

async function readRecords(env, tree, xrefs) {
  const out = new Map();
  for (let i = 0; i < xrefs.length; i += 80) {
    const part = xrefs.slice(i, i + 80);
    const { results } = await env.DB.prepare(`SELECT xref, gedcom FROM records WHERE tree = ? AND type = 'INDI' AND xref IN (${part.map(() => '?').join(',')})`)
      .bind(tree, ...part).all();
    for (const r of results) out.set(r.xref, r.gedcom);
  }
  return out;
}

// { immediate, include, exclude, tree? } -> { tree: { id, name }, home, people: [{ xref, name, given, month, day, year, immediate, url }] }
export async function calendarBirthdays(env, opts = {}, ctx) {
  const t = await calendarTree(env, opts.tree);
  if (!t) return { tree: null, home: null, people: [] };
  const g = await getGraph(env, t.id, t.rev, ctx);
  const fam = opts.immediate === false ? [] : immediateFamily(g.graph, t.home);
  const famSet = new Set(fam);
  const exclude = new Set(cleanList(opts.exclude));
  const wanted = [...new Set([...fam, ...cleanList(opts.include)])]
    .filter((x) => !exclude.has(x) && g.graph.people.has(x) && g.graph.isLiving(x)).slice(0, MAX_PEOPLE);
  const recs = await readRecords(env, t.id, wanted);
  const people = [];
  for (const x of wanted) {
    const text = recs.get(x);
    if (!text) continue;
    const b = birthOf(text);
    if (!b) continue;
    const nm = nameOf(text);
    people.push({ xref: x, name: nm.full, given: nm.given, ...b, immediate: famSet.has(x), url: `${ORIGIN}/#/t/${encodeURIComponent(t.id)}/x/${encodeURIComponent(x)}` });
  }
  people.sort((a, b) => a.month - b.month || a.day - b.day);
  return { tree: { id: t.id, name: t.name }, home: t.home || null, people };
}

// Search living people by name, for picking "certain other people": { q, limit, tree? } ->
// { people: [{ xref, name, born, immediate }] }. born = year only, to tell two people apart.
export async function calendarPeople(env, opts = {}, ctx) {
  const t = await calendarTree(env, opts.tree);
  if (!t) return { people: [] };
  const q = String(opts.q || '').trim().slice(0, 60);
  const limit = Math.min(Math.max(Number(opts.limit) || 20, 1), 50);
  const g = await getGraph(env, t.id, t.rev, ctx);
  const famSet = new Set(immediateFamily(g.graph, t.home));
  let rows;
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    ({ results: rows } = await env.DB.prepare(`SELECT xref, title, by FROM records WHERE tree = ? AND type = 'INDI' AND dead = 0 AND title LIKE ? ESCAPE '\\' ORDER BY title LIMIT ?`)
      .bind(t.id, like, limit * 3).all());
  } else {
    const ids = [...famSet].slice(0, limit);
    rows = ids.length ? (await env.DB.prepare(`SELECT xref, title, by FROM records WHERE tree = ? AND xref IN (${ids.map(() => '?').join(',')})`).bind(t.id, ...ids).all()).results : [];
  }
  const people = rows.filter((r) => g.graph.isLiving(r.xref)).slice(0, limit)
    .map((r) => ({ xref: r.xref, name: r.title, born: r.by || null, immediate: famSet.has(r.xref) }));
  return { people };
}
