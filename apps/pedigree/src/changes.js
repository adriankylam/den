// Changing the tree. Every change is a set of record edits (adding a child changes the family
// and adds a person), saved with the text before and after so it can be reviewed and undone.
//
// Reviewers, managers and trusted editors publish at once. Other editors' sets wait as
// "pending" until a reviewer accepts or rejects them; the author can withdraw one.
//
// New records use placeholder ids NEW1, NEW2, ... in the request; the server swaps in real
// ids (I123, F45, ...) so two people adding at once never clash.

import { json, error } from '../../../packages/kit/http.js';
import { columns, pointers } from './records.js';
import { PREFIX } from '../public/assets/gedcom.js';
import { getGraph } from './graph.js';
import { visibility, redact, can, treeSettings } from './privacy.js';
import { rank, emailsWith } from './roles.js';
import { notify } from './inbox.js';

export const MAX_OPS = 100;
const NEW_RE = /^NEW\d{1,4}$/;
const LINK_TAGS = new Set(['FAMC', 'FAMS', 'HUSB', 'WIFE', 'CHIL']);

async function rowsFor(env, tree, xrefs) {
  const out = new Map();
  const list = [...new Set(xrefs)];
  for (let i = 0; i < list.length; i += 90) {
    const part = list.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT xref, type, gedcom, title, rev FROM records WHERE tree = ? AND xref IN (${part.map(() => '?').join(',')})`).bind(tree, ...part).all();
    for (const r of results) out.set(r.xref, r);
  }
  return out;
}

const describe = (op, title, type) => {
  const what = { INDI: '', FAM: 'family ', SOUR: 'source ', REPO: 'repository ', NOTE: 'note ', OBJE: 'media ', SUBM: 'submitter ' }[type] ?? '';
  const name = type === 'FAM' ? '' : `${title || ''}`.trim();
  return `${op} ${what}${name}`.trim();
};

function summarise(items) {
  const parts = items.slice(0, 4).map((c) => describe(c.old == null ? 'Added' : c.new == null ? 'Deleted' : 'Changed', c.title, c.type));
  if (items.length > 4) parts.push(`${items.length - 4} more`);
  return parts.join('; ').slice(0, 300);
}

// Checks and prepares a set of ops. Returns { items, map } or { fail: Response }.
async function prepare(env, ctx, ops) {
  const { tree, member } = ctx;
  if (!Array.isArray(ops) || !ops.length) return { fail: error(400, 'bad_request', 'Send at least one change') };
  if (ops.length > MAX_OPS) return { fail: error(413, 'too_many', `Up to ${MAX_OPS} records in one change`) };

  // Real ids for placeholders, from the tree's counter.
  const newIds = [...new Set(ops.map((o) => String(o.xref || '')).filter((x) => NEW_RE.test(x)))];
  const map = {};
  if (newIds.length) {
    const row = await env.DB.prepare('UPDATE trees SET seq = seq + ? WHERE id = ? RETURNING seq').bind(newIds.length, tree.id).first();
    let n = row.seq - newIds.length;
    for (const x of newIds) {
      const op = ops.find((o) => o.xref === x);
      const type = (/^0 @[^@]+@ (\S+)/.exec(String(op.gedcom || '')) || [])[1] || 'INDI';
      map[x] = `${PREFIX[type] || 'X'}${++n}`;
    }
  }
  const swap = (text) => String(text || '').replace(/@(NEW\d{1,4})@/g, (m, x) => (map[x] ? `@${map[x]}@` : m));

  const xrefs = ops.map((o) => map[o.xref] || String(o.xref || ''));
  const existing = await rowsFor(env, tree.id, xrefs);
  const g = await getGraph(env, tree.id, tree.rev, ctx);
  const v = visibility(g, member, treeSettings(tree.settings));
  const items = [];
  const touched = new Set();
  for (const o of ops) {
    const isNew = NEW_RE.test(String(o.xref || ''));
    const xref = map[o.xref] || String(o.xref || '');
    if (touched.has(xref)) return { fail: error(400, 'bad_request', `${xref} is changed twice in one set`) };
    touched.add(xref);
    const cur = existing.get(xref) || null;
    if (isNew && cur) return { fail: error(409, 'conflict', `${xref} already exists`) };
    if (cur && rank(member.role) < rank('reviewer') && v.vis(xref) !== 'full') return { fail: error(403, 'private', 'You can\'t change a record you can\'t see') };
    if (cur && Number(o.base) !== cur.rev) return { fail: error(409, 'conflict', `Someone else changed ${cur.title || xref} since you opened it. Reload and try again.`, { extra: { xref } }) };
    if (o.op === 'delete') {
      if (!cur) return { fail: error(404, 'not_found', `${xref} doesn't exist`) };
      items.push({ xref, type: cur.type, old: cur.gedcom, new: null, base: cur.rev, title: cur.title });
      continue;
    }
    if (o.op !== 'put') return { fail: error(400, 'bad_request', 'Each change is "put" or "delete"') };
    let col;
    try { col = columns(swap(o.gedcom)); } catch (err) { return { fail: error(400, 'bad_record', `${xref}: ${err.message}`) }; }
    if (col.xref !== xref) return { fail: error(400, 'bad_record', `The record says ${col.xref} but the change is for ${xref}`) };
    if (cur && cur.type !== col.type) return { fail: error(400, 'bad_record', `${xref} can't change from ${cur.type} to ${col.type}`) };
    if (cur && cur.gedcom === col.gedcom) continue; // nothing changed
    items.push({ xref, type: col.type, old: cur ? cur.gedcom : null, new: col.gedcom, base: cur ? cur.rev : null, title: col.title, col });
  }
  if (!items.length) return { fail: error(400, 'no_change', 'Nothing changed') };

  // Family links must point at records that exist (or are made in this set), and a deleted
  // record must not be left with family links pointing at it.
  const after = new Map(items.map((i) => [i.xref, i]));
  const missing = new Set();
  for (const i of items) {
    if (!i.new) continue;
    for (const line of i.new.split('\n')) {
      const m = /^\s*1\s+(\S+)\s+@([^@\s]+)@\s*$/.exec(line);
      if (!m || !LINK_TAGS.has(m[1])) continue;
      const target = m[2];
      if (after.has(target)) { if (!after.get(target).new) missing.add(target); continue; }
      if (!g.recs[target]) missing.add(target);
    }
  }
  if (missing.size) return { fail: error(400, 'bad_link', `These links point at records that don't exist: ${[...missing].join(', ')}`) };
  for (const i of items) {
    if (i.new) continue;
    for (const [x, e] of Object.entries(g.recs)) {
      if (after.has(x) || !(e[0] === 'INDI' || e[0] === 'FAM')) continue;
      if (e[5] && e[5].split(' ').includes(i.xref) && (e[0] === 'FAM' || i.type === 'FAM')) {
        return { fail: error(400, 'still_linked', `${i.title || i.xref} is still linked from ${x}. Remove the link first.`) };
      }
    }
  }
  void pointers;
  return { items, map };
}

// Statements that write a set's items to the records table (rev from the tree row).
function applyStatements(env, tree, items, who, now) {
  const db = env.DB;
  const stmts = [db.prepare('UPDATE trees SET rev = rev + 1, updated_at = ? WHERE id = ?').bind(now, tree)];
  const rev = '(SELECT rev FROM trees WHERE id = ?)';
  for (const i of items) {
    if (i.new) {
      const c = i.col || columns(i.new);
      stmts.push(db.prepare(`INSERT INTO records (tree, xref, type, gedcom, title, sex, by, ey, dead, resn, refs, fam, rev, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${rev}, ?, ?)
        ON CONFLICT(tree, xref) DO UPDATE SET gedcom = excluded.gedcom, title = excluded.title, sex = excluded.sex, by = excluded.by,
          ey = excluded.ey, dead = excluded.dead, resn = excluded.resn, refs = excluded.refs, fam = excluded.fam, rev = excluded.rev,
          updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
        .bind(tree, c.xref, c.type, c.gedcom, c.title, c.sex, c.by, c.ey, c.dead, c.resn, c.refs, c.fam, tree, now, who));
      stmts.push(db.prepare('DELETE FROM gone WHERE tree = ? AND xref = ?').bind(tree, c.xref));
    } else {
      stmts.push(db.prepare('DELETE FROM records WHERE tree = ? AND xref = ?').bind(tree, i.xref));
      stmts.push(db.prepare(`INSERT INTO gone (tree, xref, rev) VALUES (?, ?, ${rev}) ON CONFLICT(tree, xref) DO UPDATE SET rev = excluded.rev`).bind(tree, i.xref, tree));
    }
  }
  return stmts;
}

function logStatements(env, tree, items, setFields) {
  const db = env.DB;
  const f = setFields;
  const stmts = [db.prepare(`INSERT INTO changesets (tree, status, author, note, summary, at, reviewer, reviewed_at, undo_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(tree, f.status, f.author, f.note || '', f.summary, f.at, f.reviewer || null, f.reviewed_at || null, f.undo_of || null)];
  for (const i of items) {
    stmts.push(db.prepare('INSERT INTO changes (set_id, tree, xref, type, old, new, base_rev) VALUES ((SELECT MAX(id) FROM changesets), ?, ?, ?, ?, ?, ?)')
      .bind(tree, i.xref, i.type, i.old, i.new, i.base));
  }
  return stmts;
}

async function lastSetId(env) {
  const r = await env.DB.prepare('SELECT MAX(id) AS id FROM changesets').first();
  return r ? r.id : null;
}

const reviewers = (env, tree) => emailsWith(env, tree, 'reviewer');

const clean = (s, n) => String(s || '').trim().slice(0, n);

export const changeRoutes = {
  // Make a change: { ops: [{ op: 'put', xref, gedcom, base }, { op: 'delete', xref, base }], note }
  'POST /api/v1/trees/:t/changes': async (req, env, ctx) => {
    if (!can(ctx.member, 'edit')) return error(403, 'read_only', 'Your role can\'t change the tree');
    let body;
    try { body = await req.json(); } catch { return error(400, 'bad_request', 'Send JSON'); }
    const prep = await prepare(env, ctx, body.ops);
    if (prep.fail) return prep.fail;
    const { items, map } = prep;
    const now = Date.now();
    const who = ctx.user.email;
    const summary = summarise(items);
    const note = clean(body.note, 500);
    if (can(ctx.member, 'publish')) {
      await env.DB.batch([
        ...applyStatements(env, ctx.tree.id, items, who, now),
        ...logStatements(env, ctx.tree.id, items, { status: 'accepted', author: who, note, summary, at: now, reviewer: who, reviewed_at: now }),
      ]);
      const t = await env.DB.prepare('SELECT rev FROM trees WHERE id = ?').bind(ctx.tree.id).first();
      return json({ status: 'accepted', set: await lastSetId(env), map, rev: t.rev });
    }
    await env.DB.batch(logStatements(env, ctx.tree.id, items, { status: 'pending', author: who, note, summary, at: now }));
    const set = await lastSetId(env);
    notify(env, ctx, await reviewers(env, ctx.tree.id), { tree: ctx.tree.id, kind: 'pending', ref: set, text: `${ctx.user.name || who} suggested: ${summary}`, url: `/#/t/${ctx.tree.id}/review` }, { except: who });
    return json({ status: 'pending', set, map });
  },

  // Changes, newest first. ?status=pending|all  ?xref=I12  ?mine=1  ?before=<set id>
  'GET /api/v1/trees/:t/changes': async (req, env, ctx, p, url) => {
    const status = url.searchParams.get('status') || 'all';
    const xref = url.searchParams.get('xref');
    const mine = url.searchParams.get('mine') === '1';
    const before = Number(url.searchParams.get('before')) || 9e15;
    const reviewer = can(ctx.member, 'review');
    const tree = ctx.tree.id;
    let sets;
    if (xref) {
      const { results } = await env.DB.prepare(`SELECT DISTINCT s.* FROM changes c JOIN changesets s ON s.id = c.set_id
        WHERE c.tree = ? AND c.xref = ? AND s.id < ? ORDER BY s.id DESC LIMIT 30`).bind(tree, xref, before).all();
      sets = results;
    } else if (status === 'pending') {
      const { results } = await env.DB.prepare("SELECT * FROM changesets WHERE tree = ? AND status = 'pending' AND id < ? ORDER BY id DESC LIMIT 50").bind(tree, before).all();
      sets = results;
    } else if (mine) {
      const { results } = await env.DB.prepare('SELECT * FROM changesets WHERE author = ? AND tree = ? AND id < ? ORDER BY id DESC LIMIT 50').bind(ctx.user.email, tree, before).all();
      sets = results;
    } else {
      const { results } = await env.DB.prepare('SELECT * FROM changesets WHERE tree = ? AND id < ? ORDER BY id DESC LIMIT 50').bind(tree, before).all();
      sets = results;
    }
    // Pending sets are only for their author and reviewers.
    sets = sets.filter((s) => s.status !== 'pending' || reviewer || s.author === ctx.user.email);
    if (!sets.length) return json({ sets: [] });
    const ids = sets.map((s) => s.id);
    const items = [];
    for (let i = 0; i < ids.length; i += 90) {
      const part = ids.slice(i, i + 90);
      const { results } = await env.DB.prepare(`SELECT id, set_id, xref, type, old, new, base_rev FROM changes WHERE set_id IN (${part.map(() => '?').join(',')})`).bind(...part).all();
      items.push(...results);
    }
    const g = await getGraph(env, tree, ctx.tree.rev, ctx);
    const v = visibility(g, ctx.member, treeSettings(ctx.tree.settings));
    const names = await userNames(env, sets.flatMap((s) => [s.author, s.reviewer]));
    const out = [];
    for (const s of sets) {
      const own = s.author === ctx.user.email;
      const list = items.filter((i) => i.set_id === s.id).map((i) => {
        // The text is shown to reviewers, the author, and editors who can see the record.
        const seeIt = reviewer || own || (rank(ctx.member.role) >= rank('editor') && v.vis(i.xref) === 'full');
        if (!(reviewer || own || v.vis(i.xref) === 'full')) return null;
        return { xref: i.xref, type: i.type, op: i.old == null ? 'add' : i.new == null ? 'delete' : 'change', base: i.base_rev,
          old: seeIt && i.old != null ? (reviewer ? i.old : redact(i.old, ctx.member.role, v)) : undefined,
          new: seeIt && i.new != null ? (reviewer ? i.new : redact(i.new, ctx.member.role, v)) : undefined };
      }).filter(Boolean);
      if (!list.length) continue;
      out.push({ id: s.id, status: s.status, author: s.author, authorName: names[s.author] || '', note: s.note, summary: reviewer || own || list.length === items.filter((i) => i.set_id === s.id).length ? s.summary : 'Changes',
        at: s.at, reviewer: s.reviewer, reviewerName: names[s.reviewer] || '', reviewedAt: s.reviewed_at, reason: s.reason, undoOf: s.undo_of, items: list });
    }
    return json({ sets: out });
  },

  'POST /api/v1/trees/:t/changes/:id/accept': async (req, env, ctx, p) => review(req, env, ctx, p, 'accept'),
  'POST /api/v1/trees/:t/changes/:id/reject': async (req, env, ctx, p) => review(req, env, ctx, p, 'reject'),
  'POST /api/v1/trees/:t/changes/:id/withdraw': async (req, env, ctx, p) => review(req, env, ctx, p, 'withdraw'),
  'POST /api/v1/trees/:t/changes/:id/undo': async (req, env, ctx, p) => review(req, env, ctx, p, 'undo'),
};

export async function userNames(env, emails) {
  const list = [...new Set(emails.filter(Boolean))];
  const out = {};
  for (let i = 0; i < list.length; i += 90) {
    const part = list.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT email, name FROM users WHERE email IN (${part.map(() => '?').join(',')})`).bind(...part).all();
    for (const r of results) out[r.email] = r.name;
  }
  return out;
}

async function review(req, env, ctx, { id }, action) {
  let body = {};
  try { body = await req.json(); } catch { /* optional */ }
  const tree = ctx.tree.id;
  const set = await env.DB.prepare('SELECT * FROM changesets WHERE id = ? AND tree = ?').bind(Number(id), tree).first();
  if (!set) return error(404, 'not_found', 'That change doesn\'t exist');
  const me = ctx.user.email;
  const now = Date.now();
  if (action === 'withdraw') {
    if (set.author !== me || set.status !== 'pending') return error(403, 'not_yours', 'Only a waiting change of your own can be withdrawn');
    await env.DB.prepare("UPDATE changesets SET status = 'withdrawn', reviewed_at = ? WHERE id = ?").bind(now, set.id).run();
    return json({ ok: true, status: 'withdrawn' });
  }
  if (!can(ctx.member, 'review')) return error(403, 'not_reviewer', 'Only reviewers and managers can do that');
  const { results: items } = await env.DB.prepare('SELECT xref, type, old, new, base_rev FROM changes WHERE set_id = ?').bind(set.id).all();
  const current = await rowsFor(env, tree, items.map((i) => i.xref));
  const force = !!body.force;

  if (action === 'reject') {
    if (set.status !== 'pending') return error(409, 'not_pending', 'That change isn\'t waiting for review');
    await env.DB.prepare("UPDATE changesets SET status = 'rejected', reviewer = ?, reviewed_at = ?, reason = ? WHERE id = ?").bind(me, now, clean(body.reason, 500), set.id).run();
    notify(env, ctx, [set.author], { tree, kind: 'rejected', ref: set.id, text: `${ctx.user.name || me} didn't accept your change: ${set.summary}${body.reason ? ` (${clean(body.reason, 200)})` : ''}`, url: `/#/t/${tree}/changes` }, { except: me });
    return json({ ok: true, status: 'rejected' });
  }

  if (action === 'accept') {
    if (set.status !== 'pending') return error(409, 'not_pending', 'That change isn\'t waiting for review');
    const stale = items.filter((i) => (current.get(i.xref) ? current.get(i.xref).rev : null) !== i.base_rev);
    if (stale.length && !force) return error(409, 'conflict', `${stale.length} record(s) changed since this was suggested. Look at them, then accept anyway or reject.`, { extra: { xrefs: stale.map((s) => s.xref) } });
    const apply = items.map((i) => ({ ...i, base: i.base_rev, title: '' }));
    // A link to a record deleted meanwhile would break the tree: refuse.
    for (const i of apply) {
      if (!i.new) continue;
      for (const line of i.new.split('\n')) {
        const m = /^\s*1\s+(FAMC|FAMS|HUSB|WIFE|CHIL)\s+@([^@\s]+)@/.exec(line);
        if (m && !current.has(m[2]) && !apply.some((a) => a.xref === m[2] && a.new)) {
          const exists = await env.DB.prepare('SELECT 1 AS x FROM records WHERE tree = ? AND xref = ?').bind(tree, m[2]).first();
          if (!exists) return error(409, 'conflict', `This change links to ${m[2]}, which no longer exists. Reject it.`);
        }
      }
    }
    await env.DB.batch([
      ...applyStatements(env, tree, apply, set.author, now),
      env.DB.prepare("UPDATE changesets SET status = 'accepted', reviewer = ?, reviewed_at = ? WHERE id = ?").bind(me, now, set.id),
    ]);
    notify(env, ctx, [set.author], { tree, kind: 'accepted', ref: set.id, text: `${ctx.user.name || me} accepted your change: ${set.summary}`, url: `/#/t/${tree}/changes` }, { except: me });
    return json({ ok: true, status: 'accepted' });
  }

  // undo: put every record back the way it was before this set.
  if (set.status !== 'accepted') return error(409, 'not_accepted', 'Only a published change can be undone');
  const moved = items.filter((i) => (current.get(i.xref) ? current.get(i.xref).gedcom : null) !== i.new);
  if (moved.length && !force) return error(409, 'conflict', `${moved.length} record(s) changed again since. Undo anyway to put them back as they were before this change.`, { extra: { xrefs: moved.map((s) => s.xref) } });
  const back = items.map((i) => {
    const cur = current.get(i.xref);
    return { xref: i.xref, type: i.type, old: cur ? cur.gedcom : null, new: i.old, base: cur ? cur.rev : null, title: cur ? cur.title : '' };
  }).filter((i) => i.old !== i.new);
  if (!back.length) return error(400, 'no_change', 'Nothing to undo');
  await env.DB.batch([
    ...applyStatements(env, tree, back, me, now),
    ...logStatements(env, tree, back, { status: 'accepted', author: me, note: `Undo of change ${set.id}`, summary: `Undid: ${set.summary}`.slice(0, 300), at: now, reviewer: me, reviewed_at: now, undo_of: set.id }),
    env.DB.prepare("UPDATE changesets SET status = 'undone' WHERE id = ?").bind(set.id),
  ]);
  return json({ ok: true, status: 'undone' });
}
