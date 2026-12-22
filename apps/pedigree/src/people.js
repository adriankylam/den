// Who is in a tree (managers) and comments.
//
// Signing in is Cloudflare Access (one-time email code, Google, Apple...). Collar keeps who is
// invited and their role in each tree, and puts invited emails in the Access group, so nobody
// edits Access by hand. Pausing or removing someone everywhere is done in Kennel's People tab.

import { json, error } from '../../../packages/kit/http.js';
import { ROLES, rank, cleanEmail, validEmail, treePeople } from './roles.js';
import { can, visibility, treeSettings } from './privacy.js';
import { getGraph } from './graph.js';
import { notify } from './inbox.js';
import { userNames } from './changes.js';

const clean = (s, n) => String(s ?? '').trim().slice(0, n);
async function body(req) { try { return await req.json(); } catch { return {}; } }

const accessNote = (r) => (r && r.access ? r.access : { ok: true, unchanged: true });

// Collar's people for the tree, with Pedigree's extras (person, steps, trusted) and last seen.
async function memberList(env, tree) {
  const people = await treePeople(env, tree);
  const emails = people.map((m) => m.email);
  const extras = {};
  const seen = {};
  for (let i = 0; i < emails.length; i += 90) {
    const part = emails.slice(i, i + 90);
    const q = part.map(() => '?').join(',');
    const { results } = await env.DB.prepare(`SELECT email, person, steps, trusted FROM members WHERE tree = ? AND email IN (${q})`).bind(tree, ...part).all();
    for (const r of results) extras[r.email] = r;
    const { results: us } = await env.DB.prepare(`SELECT email, name, last_seen FROM users WHERE email IN (${q})`).bind(...part).all();
    for (const r of us) seen[r.email] = r;
  }
  return people.map((m) => {
    const x = extras[m.email] || {};
    return { userId: m.userId, email: m.email, name: (seen[m.email] && seen[m.email].name) || m.name || '', role: m.role, everyTree: !!m.everyTree, owner: !!m.owner,
      status: m.status, paused: m.status === 'paused', person: x.person || null, steps: x.steps || 0, trusted: !!x.trusted, lastSeen: seen[m.email] ? seen[m.email].last_seen : null };
  }).sort((p, q) => rank(q.role) - rank(p.role) || p.email.localeCompare(q.email));
}

function readMember(b, { partial = false } = {}) {
  const out = {};
  if (!partial || b.role !== undefined) {
    if (!ROLES.includes(b.role)) return { fail: `Role must be one of: ${ROLES.join(', ')}` };
    out.role = b.role;
  }
  if (!partial || b.person !== undefined) out.person = clean(b.person, 32) || null;
  if (!partial || b.steps !== undefined) { const s = Number(b.steps) || 0; out.steps = Math.max(0, Math.min(20, Math.round(s))); }
  if (!partial || b.trusted !== undefined) out.trusted = b.trusted ? 1 : 0;
  return out;
}

async function saveExtras(env, tree, email, m, by) {
  await env.DB.prepare(`INSERT INTO members (tree, email, person, steps, trusted, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(tree, email) DO UPDATE SET person = excluded.person, steps = excluded.steps, trusted = excluded.trusted`)
    .bind(tree, email, m.person ?? null, m.steps ?? 0, m.trusted ?? 0, by, Date.now()).run();
}

const collarFail = (r) => error(r.status && r.status < 500 ? r.status : 502, r.code || 'collar', r.error || 'The people service didn\'t answer');

export const peopleRoutes = {
  // ---------- People in one tree (managers). Roles are kept in Collar. ----------
  'GET /api/v1/trees/:t/members': async (req, env, ctx) => {
    if (!can(ctx.member, 'manage')) return error(403, 'not_manager', 'Only managers can see who is in the tree');
    return json({ members: await memberList(env, ctx.tree.id) });
  },

  // Invite someone: { email, name, role, person, steps, trusted }. Collar adds them to the
  // Access group so they can sign in with a one-time code.
  'POST /api/v1/trees/:t/members': async (req, env, ctx) => {
    if (!can(ctx.member, 'manage')) return error(403, 'not_manager', 'Only managers can invite people');
    const b = await body(req);
    const email = cleanEmail(b.email);
    if (!validEmail(email)) return error(400, 'bad_email', 'That doesn\'t look like an email address');
    const m = readMember(b);
    if (m.fail) return error(400, 'bad_request', m.fail);
    const r = await env.COLLAR.invite({ email, name: clean(b.name, 80), scope: ctx.tree.id, role: m.role, by: ctx.user.userId });
    if (!r.ok) return collarFail(r);
    await saveExtras(env, ctx.tree.id, email, m, ctx.user.email);
    if (b.name) await env.DB.prepare('INSERT INTO users (email, name, created_at) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING').bind(email, clean(b.name, 80), Date.now()).run();
    return json({ ok: true, created: !!r.created, access: accessNote(r) }, { status: r.created ? 201 : 200 });
  },

  'PATCH /api/v1/trees/:t/members/:email': async (req, env, ctx, p) => {
    if (!can(ctx.member, 'manage')) return error(403, 'not_manager', 'Only managers can change roles');
    const b = await body(req);
    const m = readMember(b, { partial: true });
    if (m.fail) return error(400, 'bad_request', m.fail);
    const email = cleanEmail(p.email);
    const cur = (await memberList(env, ctx.tree.id)).find((x) => x.email === email);
    if (!cur) return error(404, 'not_found', 'That person isn\'t in this tree');
    if (m.role && m.role !== cur.role) {
      if (cur.everyTree) return error(409, 'every_tree', 'This person has a role in every tree. Change it in Kennel\'s People tab.');
      const r = await env.COLLAR.setRole({ userId: cur.userId, scope: ctx.tree.id, role: m.role, by: ctx.user.userId });
      if (!r.ok) return collarFail(r);
    }
    await saveExtras(env, ctx.tree.id, email, { person: cur.person, steps: cur.steps, trusted: cur.trusted ? 1 : 0, ...m }, ctx.user.email);
    if (b.name !== undefined) await env.DB.prepare('INSERT INTO users (email, name, created_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET name = excluded.name').bind(email, clean(b.name, 80), Date.now()).run();
    return json({ ok: true });
  },

  'DELETE /api/v1/trees/:t/members/:email': async (req, env, ctx, p) => {
    if (!can(ctx.member, 'manage')) return error(403, 'not_manager', 'Only managers can remove people');
    const email = cleanEmail(p.email);
    const cur = (await memberList(env, ctx.tree.id)).find((x) => x.email === email);
    if (!cur) return error(404, 'not_found', 'That person isn\'t in this tree');
    if (cur.owner || cur.everyTree) return error(409, 'every_tree', 'This person has a role in every tree. Change it in Kennel\'s People tab.');
    const r = await env.COLLAR.removeRole({ userId: cur.userId, scope: ctx.tree.id, by: ctx.user.userId });
    if (!r.ok) return collarFail(r);
    await env.DB.prepare('DELETE FROM members WHERE tree = ? AND email = ?').bind(ctx.tree.id, email).run();
    return json({ ok: true, access: accessNote(r) });
  },

  // ---------- Comments ----------
  'GET /api/v1/trees/:t/comments': async (req, env, ctx, p, url) => {
    const xref = url.searchParams.get('xref');
    const before = Number(url.searchParams.get('before')) || 9e15;
    const g = await getGraph(env, ctx.tree.id, ctx.tree.rev, ctx);
    const v = visibility(g, ctx.member, treeSettings(ctx.tree.settings));
    let rows;
    if (xref) {
      if (v.vis(xref) !== 'full') return json({ comments: [] });
      ({ results: rows } = await env.DB.prepare('SELECT * FROM comments WHERE tree = ? AND xref = ? AND deleted = 0 ORDER BY id LIMIT 200').bind(ctx.tree.id, xref).all());
    } else {
      ({ results: rows } = await env.DB.prepare('SELECT * FROM comments WHERE tree = ? AND id < ? AND deleted = 0 ORDER BY id DESC LIMIT 50').bind(ctx.tree.id, before).all());
      rows = rows.filter((r) => v.vis(r.xref) === 'full');
    }
    const names = await userNames(env, rows.map((r) => r.author));
    return json({ comments: rows.map((r) => ({ id: r.id, xref: r.xref, author: r.author, authorName: names[r.author] || '', body: r.body, at: r.at, edited: r.edited_at, mine: r.author === ctx.user.email })) });
  },

  'POST /api/v1/trees/:t/comments': async (req, env, ctx) => {
    if (!can(ctx.member, 'comment')) return error(403, 'read_only', 'Your role can\'t comment');
    const b = await body(req);
    const xref = clean(b.xref, 32);
    const text = clean(b.body, 5000);
    if (!xref || !text) return error(400, 'bad_request', 'Write something first');
    const g = await getGraph(env, ctx.tree.id, ctx.tree.rev, ctx);
    const v = visibility(g, ctx.member, treeSettings(ctx.tree.settings));
    if (v.vis(xref) !== 'full') return error(404, 'not_found', 'That record doesn\'t exist');
    const now = Date.now();
    const r = await env.DB.prepare('INSERT INTO comments (tree, xref, author, body, at) VALUES (?, ?, ?, ?, ?) RETURNING id').bind(ctx.tree.id, xref, ctx.user.email, text, now).first();
    // Tell everyone else in the conversation, and whoever this person is linked to.
    const { results: before } = await env.DB.prepare('SELECT DISTINCT author FROM comments WHERE tree = ? AND xref = ? AND deleted = 0 LIMIT 50').bind(ctx.tree.id, xref).all();
    const { results: linked } = await env.DB.prepare('SELECT email FROM members WHERE tree = ? AND person = ? LIMIT 10').bind(ctx.tree.id, xref).all();
    // Only people who still have a role and can see the record hear about it.
    let people = [];
    try { people = await treePeople(env, ctx.tree.id); } catch { people = []; }
    const roleOf = Object.fromEntries(people.map((m) => [m.email, m.role]));
    const to = [...before.map((x) => x.author), ...linked.map((x) => x.email), ...people.filter((m) => m.role === 'manager').map((m) => m.email)];
    const allowed = [];
    for (const email of new Set(to)) {
      if (!roleOf[email]) continue;
      const x = await env.DB.prepare('SELECT person, steps FROM members WHERE tree = ? AND email = ?').bind(ctx.tree.id, email).first();
      const mem = { role: roleOf[email], person: x ? x.person : null, steps: roleOf[email] === 'manager' ? 0 : (x ? x.steps : 0) };
      if (visibility(g, mem, treeSettings(ctx.tree.settings)).vis(xref) === 'full') allowed.push(email);
    }
    const title = (await env.DB.prepare('SELECT title FROM records WHERE tree = ? AND xref = ?').bind(ctx.tree.id, xref).first() || {}).title || xref;
    notify(env, ctx, allowed, { tree: ctx.tree.id, kind: 'comment', xref, ref: r.id, text: `${ctx.user.name || ctx.user.email} on ${title}: ${text.slice(0, 140)}`, url: `/#/t/${ctx.tree.id}/x/${xref}` }, { except: ctx.user.email });
    return json({ id: r.id }, { status: 201 });
  },

  'PATCH /api/v1/trees/:t/comments/:id': async (req, env, ctx, p) => {
    const b = await body(req);
    const c = await env.DB.prepare('SELECT * FROM comments WHERE id = ? AND tree = ?').bind(Number(p.id), ctx.tree.id).first();
    if (!c || c.deleted) return error(404, 'not_found', 'No such comment');
    if (c.author !== ctx.user.email) return error(403, 'not_yours', 'You can only edit your own comments');
    const text = clean(b.body, 5000);
    if (!text) return error(400, 'bad_request', 'Write something first');
    await env.DB.prepare('UPDATE comments SET body = ?, edited_at = ? WHERE id = ?').bind(text, Date.now(), c.id).run();
    return json({ ok: true });
  },

  'DELETE /api/v1/trees/:t/comments/:id': async (req, env, ctx, p) => {
    const c = await env.DB.prepare('SELECT * FROM comments WHERE id = ? AND tree = ?').bind(Number(p.id), ctx.tree.id).first();
    if (!c || c.deleted) return error(404, 'not_found', 'No such comment');
    if (c.author !== ctx.user.email && !can(ctx.member, 'manage')) return error(403, 'not_yours', 'You can only delete your own comments');
    await env.DB.prepare('UPDATE comments SET deleted = 1 WHERE id = ?').bind(c.id).run();
    return json({ ok: true });
  },
};
