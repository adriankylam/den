// The webtrees-style extras around a tree: news, FAQ, stories and journals (posts), favourites,
// messages between members, and saved map locations for places.
//
// Privacy: nothing here stores a person's name. Favourites and stories point at a record id,
// and the browser shows the name from its own copy of the tree (so a private person stays
// "Private"). Stories are only sent with records the reader may fully see.

import { json, error } from '../../../packages/kit/http.js';
import { can, visibility, treeSettings } from './privacy.js';
import { getGraph } from './graph.js';
import { notify } from './inbox.js';
import { userNames } from './changes.js';
import { treePeople, rank, cleanEmail } from './roles.js';

const clean = (s, n) => String(s ?? '').trim().slice(0, n);
async function body(req) { try { return await req.json(); } catch { return {}; } }

// Post kinds: who may write them, and whether they belong to one person.
const KINDS = {
  news: { write: 'manage', own: false },
  faq: { write: 'manage', own: false },
  story: { write: 'edit', own: false, xref: true },
  journal: { write: 'view', own: true },
  html: { write: 'manage', own: false }, // the welcome text and other text blocks on the home page
};
const MAX_BODY = 20000;

async function visibleSet(env, ctx) {
  const g = await getGraph(env, ctx.tree.id, ctx.tree.rev, ctx);
  return visibility(g, ctx.member, treeSettings(ctx.tree.settings));
}

const postOut = (r, names) => ({ id: r.id, kind: r.kind, xref: r.xref || null, title: r.title, body: r.body, author: r.author,
  authorName: names[r.author] || '', at: r.at, editedAt: r.edited_at, pinned: !!r.pinned, mine: false });

// Journals are private notes, so anyone in the tree may keep one.
function canWrite(ctx, kind) { return KINDS[kind].own || can(ctx.member, KINDS[kind].write); }

export const extraRoutes = {
  // ---------- Posts ----------
  // ?kind=news|faq|story|journal|html (&xref= for stories of one record). Journals are your own.
  'GET /api/v1/trees/:t/posts': async (req, env, ctx, p, url) => {
    const kind = url.searchParams.get('kind') || 'news';
    if (!KINDS[kind]) return error(400, 'bad_kind', 'Unknown kind');
    const xref = clean(url.searchParams.get('xref'), 32);
    let rows;
    if (KINDS[kind].own) {
      ({ results: rows } = await env.DB.prepare('SELECT * FROM posts WHERE owner = ? AND tree = ? AND kind = ? ORDER BY id DESC LIMIT 100').bind(ctx.user.email, ctx.tree.id, kind).all());
    } else if (xref) {
      ({ results: rows } = await env.DB.prepare('SELECT * FROM posts WHERE tree = ? AND kind = ? AND xref = ? ORDER BY id LIMIT 50').bind(ctx.tree.id, kind, xref).all());
    } else {
      ({ results: rows } = await env.DB.prepare("SELECT * FROM posts WHERE tree = ? AND kind = ? AND owner = '' ORDER BY pinned DESC, id DESC LIMIT 100").bind(ctx.tree.id, kind).all());
    }
    if (KINDS[kind].xref && rows.length) {
      const v = await visibleSet(env, ctx);
      rows = rows.filter((r) => !r.xref || v.vis(r.xref) === 'full');
    }
    const names = await userNames(env, rows.map((r) => r.author));
    return json({ posts: rows.map((r) => ({ ...postOut(r, names), mine: r.author === ctx.user.email })), canWrite: canWrite(ctx, kind) });
  },

  'POST /api/v1/trees/:t/posts': async (req, env, ctx) => {
    const b = await body(req);
    const kind = String(b.kind || '');
    if (!KINDS[kind]) return error(400, 'bad_kind', 'Unknown kind');
    if (!canWrite(ctx, kind)) return error(403, 'not_allowed', 'You can\'t write these in this tree');
    const text = clean(b.body, MAX_BODY);
    if (!text) return error(400, 'empty', 'Write something first');
    let xref = null;
    if (KINDS[kind].xref) {
      xref = clean(b.xref, 32);
      const v = await visibleSet(env, ctx);
      if (!xref || v.vis(xref) !== 'full') return error(400, 'bad_xref', 'Pick a person or family you can see');
    }
    const owner = KINDS[kind].own ? ctx.user.email : '';
    const { results } = await env.DB.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM posts WHERE tree = ? AND kind = ? AND owner = ? LIMIT 2001)`).bind(ctx.tree.id, kind, owner).all();
    if (results[0].n >= 2000) return error(409, 'too_many', 'That\'s the most this tree can keep. Delete some old ones first.');
    const r = await env.DB.prepare('INSERT INTO posts (tree, kind, owner, xref, title, body, author, at, pinned) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(ctx.tree.id, kind, owner, xref, clean(b.title, 200), text, ctx.user.email, Date.now(), b.pinned ? 1 : 0).first();
    if (kind === 'news') {
      const people = (await treePeople(env, ctx.tree.id)).map((m) => m.email);
      notify(env, ctx, people, { tree: ctx.tree.id, kind: 'news', ref: r.id, text: `News in ${ctx.tree.name}: ${clean(b.title, 80) || text.slice(0, 80)}`, url: `/#/t/${ctx.tree.id}` }, { except: ctx.user.email });
    }
    return json({ id: r.id }, { status: 201 });
  },

  'PATCH /api/v1/trees/:t/posts/:id': async (req, env, ctx, { id }) => {
    const row = await env.DB.prepare('SELECT * FROM posts WHERE id = ? AND tree = ?').bind(Number(id), ctx.tree.id).first();
    if (!row || (KINDS[row.kind].own && row.owner !== ctx.user.email)) return error(404, 'not_found', 'Not found');
    if (!(row.author === ctx.user.email && canWrite(ctx, row.kind)) && !can(ctx.member, 'manage')) return error(403, 'not_allowed', 'Only the writer or a manager can change this');
    const b = await body(req);
    const text = b.body !== undefined ? clean(b.body, MAX_BODY) : row.body;
    if (!text) return error(400, 'empty', 'Write something first');
    await env.DB.prepare('UPDATE posts SET title = ?, body = ?, pinned = ?, edited_at = ? WHERE id = ?')
      .bind(b.title !== undefined ? clean(b.title, 200) : row.title, text, b.pinned !== undefined ? (b.pinned ? 1 : 0) : row.pinned, Date.now(), row.id).run();
    return json({ ok: true });
  },

  'DELETE /api/v1/trees/:t/posts/:id': async (req, env, ctx, { id }) => {
    const row = await env.DB.prepare('SELECT * FROM posts WHERE id = ? AND tree = ?').bind(Number(id), ctx.tree.id).first();
    if (!row || (KINDS[row.kind].own && row.owner !== ctx.user.email)) return error(404, 'not_found', 'Not found');
    if (row.author !== ctx.user.email && !can(ctx.member, 'manage')) return error(403, 'not_allowed', 'Only the writer or a manager can delete this');
    await env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(row.id).run();
    return json({ ok: true });
  },

  // ---------- Favourites: the tree's (managers) and your own ----------
  'GET /api/v1/trees/:t/favourites': async (req, env, ctx) => {
    const { results } = await env.DB.prepare("SELECT id, owner, xref, url, title, note, at FROM favs WHERE tree = ? AND owner IN ('', ?) ORDER BY id LIMIT 400").bind(ctx.tree.id, ctx.user.email).all();
    return json({ tree: results.filter((r) => !r.owner).map(favOut), mine: results.filter((r) => r.owner).map(favOut), canTree: can(ctx.member, 'manage') });
  },
  'POST /api/v1/trees/:t/favourites': async (req, env, ctx) => {
    const b = await body(req);
    const shared = !!b.tree;
    if (shared && !can(ctx.member, 'manage')) return error(403, 'not_manager', 'Only managers can change the tree\'s favourites');
    const xref = clean(b.xref, 32) || null;
    let link = clean(b.url, 500) || null;
    if (link && !/^https?:\/\//i.test(link) && !link.startsWith('#/')) return error(400, 'bad_url', 'Links must start with https://');
    if (!xref && !link) return error(400, 'bad_request', 'Pick a record or give a link');
    const owner = shared ? '' : ctx.user.email;
    const dup = xref ? await env.DB.prepare('SELECT id FROM favs WHERE tree = ? AND owner = ? AND xref = ?').bind(ctx.tree.id, owner, xref).first() : null;
    if (dup) return json({ id: dup.id });
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM favs WHERE tree = ? AND owner = ? LIMIT 201)').bind(ctx.tree.id, owner).first();
    if (n.n >= 200) return error(409, 'too_many', 'Up to 200 favourites');
    const r = await env.DB.prepare('INSERT INTO favs (tree, owner, xref, url, title, note, at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(ctx.tree.id, owner, xref, xref ? null : link, xref ? '' : clean(b.title, 120), clean(b.note, 300), Date.now()).first();
    return json({ id: r.id }, { status: 201 });
  },
  'DELETE /api/v1/trees/:t/favourites/:id': async (req, env, ctx, { id }) => {
    const row = await env.DB.prepare('SELECT owner FROM favs WHERE id = ? AND tree = ?').bind(Number(id), ctx.tree.id).first();
    if (!row) return json({ ok: true });
    if (row.owner ? row.owner !== ctx.user.email : !can(ctx.member, 'manage')) return error(403, 'not_allowed', 'That isn\'t yours to remove');
    await env.DB.prepare('DELETE FROM favs WHERE id = ?').bind(Number(id)).run();
    return json({ ok: true });
  },

  // ---------- Messages between people in the same tree ----------
  // Who you can write to: everyone in the tree (names only, and the managers marked).
  'GET /api/v1/trees/:t/contacts': async (req, env, ctx) => {
    const people = await treePeople(env, ctx.tree.id);
    const names = await userNames(env, people.map((m) => m.email));
    const contact = cleanEmail(treeSettings(ctx.tree.settings).contact);
    return json({ people: people.filter((m) => m.email !== ctx.user.email && m.status !== 'paused')
      .map((m) => ({ email: m.email, name: names[m.email] || m.name || m.email.split('@')[0], manager: rank(m.role) >= rank('manager'), contact: m.email === contact })) });
  },
  'POST /api/v1/trees/:t/messages': async (req, env, ctx) => {
    const b = await body(req);
    const subject = clean(b.subject, 200);
    const text = clean(b.body, 10000);
    if (!text) return error(400, 'empty', 'Write a message first');
    const people = await treePeople(env, ctx.tree.id);
    const emails = new Set(people.filter((m) => m.status !== 'paused').map((m) => m.email));
    let to = Array.isArray(b.to) ? b.to.map(cleanEmail) : [];
    if (b.toManagers) {
      const contact = cleanEmail(treeSettings(ctx.tree.settings).contact);
      to = contact && emails.has(contact) ? [contact] : people.filter((m) => rank(m.role) >= rank('manager')).map((m) => m.email);
    }
    if (b.toAll) {
      if (!can(ctx.member, 'manage')) return error(403, 'not_manager', 'Only managers can write to everyone');
      to = [...emails];
    }
    to = [...new Set(to)].filter((e) => emails.has(e) && e !== ctx.user.email).slice(0, 200);
    // People can turn off messages from other members in My account. Managers can still write
    // to them, and anyone can still write to the managers.
    if (to.length && !b.toManagers && !can(ctx.member, 'manage')) {
      const { results } = await env.DB.prepare(`SELECT email, prefs FROM users WHERE email IN (${to.map(() => '?').join(',')})`).bind(...to).all();
      const off = new Set(results.filter((r) => { try { return JSON.parse(r.prefs || '{}').messages === false; } catch { return false; } }).map((r) => r.email));
      const managers = new Set(people.filter((m) => rank(m.role) >= rank('manager')).map((m) => m.email));
      const kept = to.filter((e) => !off.has(e) || managers.has(e));
      if (!kept.length) return error(403, 'messages_off', to.length === 1 ? 'They have turned off messages' : 'They have all turned off messages');
      to = kept;
    }
    if (!to.length) return error(400, 'no_one', 'Pick who to send it to');
    const now = Date.now();
    await env.DB.batch(to.map((e) => env.DB.prepare('INSERT INTO messages (tree, sender, recipient, subject, body, at) VALUES (?, ?, ?, ?, ?, ?)').bind(ctx.tree.id, ctx.user.email, e, subject, text, now)));
    const from = ctx.user.name || ctx.user.email.split('@')[0];
    notify(env, ctx, to, { tree: ctx.tree.id, kind: 'message', text: `Message from ${from}: ${subject || text.slice(0, 80)}`, url: '/#/messages' });
    return json({ sent: to.length }, { status: 201 });
  },

  // ---------- Saved map locations for places (any visible place name -> lat/lng) ----------
  // The browser sends the place names it can see and gets back the saved points for those.
  'POST /api/v1/trees/:t/places/lookup': async (req, env, ctx) => {
    const b = await body(req);
    const names = Array.isArray(b.places) ? [...new Set(b.places.map((s) => clean(s, 300)).filter(Boolean))].slice(0, 5000) : [];
    const out = {};
    for (let i = 0; i < names.length; i += 90) {
      const part = names.slice(i, i + 90);
      const { results } = await env.DB.prepare(`SELECT place, lat, lng FROM places WHERE tree = ? AND place IN (${part.map(() => '?').join(',')})`).bind(ctx.tree.id, ...part).all();
      for (const r of results) out[r.place] = [r.lat, r.lng];
    }
    return json({ points: out });
  },
  'PUT /api/v1/trees/:t/places': async (req, env, ctx) => {
    if (!can(ctx.member, 'edit')) return error(403, 'not_editor', 'Only editors can place things on the map');
    const b = await body(req);
    const list = Array.isArray(b.points) ? b.points.slice(0, 200) : [];
    const stmts = [];
    for (const pt of list) {
      const place = clean(pt.place, 300);
      if (!place) continue;
      if (pt.lat == null) { stmts.push(env.DB.prepare('DELETE FROM places WHERE tree = ? AND place = ?').bind(ctx.tree.id, place)); continue; }
      const lat = Number(pt.lat); const lng = Number(pt.lng);
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return error(400, 'bad_point', `${place}: that isn't a point on the map`);
      stmts.push(env.DB.prepare('INSERT INTO places (tree, place, lat, lng, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(tree, place) DO UPDATE SET lat = excluded.lat, lng = excluded.lng, updated_at = excluded.updated_at')
        .bind(ctx.tree.id, place, Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5, Date.now()));
    }
    if (stmts.length) await env.DB.batch(stmts);
    return json({ saved: stmts.length });
  },
};

const favOut = (r) => ({ id: r.id, xref: r.xref, url: r.url, title: r.title, note: r.note, at: r.at });

// Messages are yours whichever tree they came from, so these live outside /trees/:t.
export const messageRoutes = {
  'GET /api/v1/messages': async (req, env, ctx, p, url) => {
    const box = url.searchParams.get('box') === 'sent' ? 'sent' : 'in';
    const col = box === 'sent' ? 'sender' : 'recipient';
    const hidden = box === 'sent' ? 'gone_sender' : 'gone_recipient';
    const { results } = await env.DB.prepare(`SELECT id, tree, sender, recipient, subject, body, at, read FROM messages WHERE ${col} = ? AND ${hidden} = 0 ORDER BY id DESC LIMIT 100`).bind(ctx.user.email).all();
    const names = await userNames(env, results.flatMap((r) => [r.sender, r.recipient]));
    const name = (e) => names[e] || e.split('@')[0];
    return json({ messages: results.map((r) => ({ id: r.id, tree: r.tree, from: r.sender, fromName: name(r.sender), to: r.recipient, toName: name(r.recipient), subject: r.subject, body: r.body, at: r.at, read: !!r.read })) });
  },
  'POST /api/v1/messages/:id/read': async (req, env, ctx, { id }) => {
    await env.DB.prepare('UPDATE messages SET read = 1 WHERE id = ? AND recipient = ?').bind(Number(id), ctx.user.email).run();
    return json({ ok: true });
  },
  'DELETE /api/v1/messages/:id': async (req, env, ctx, { id }) => {
    const n = Number(id);
    await env.DB.batch([
      env.DB.prepare('UPDATE messages SET gone_recipient = 1 WHERE id = ? AND recipient = ?').bind(n, ctx.user.email),
      env.DB.prepare('UPDATE messages SET gone_sender = 1 WHERE id = ? AND sender = ?').bind(n, ctx.user.email),
      env.DB.prepare('DELETE FROM messages WHERE id = ? AND gone_sender = 1 AND gone_recipient = 1').bind(n),
    ]);
    return json({ ok: true });
  },
};
