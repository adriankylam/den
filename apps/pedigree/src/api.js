// The /api/v1 routes. The Worker (src/worker.js) has already checked who is signed in and put
// ctx.user there; routes under /api/v1/trees/:t also get ctx.tree and ctx.member (see
// withTree below), so every handler knows the person's role in that tree.

import { router, json, error } from '../../../packages/kit/http.js';
import { getGraph, dropGraph } from './graph.js';
import { visibility, stub, redact, can, treeSettings, DEFAULT_SETTINGS, HISTORIC_LISTS, cleanBlocks, cleanFactRules, cleanDisplay, SURNAME_TRADITIONS } from './privacy.js';
import { columns } from './records.js';
import { changeRoutes, userNames } from './changes.js';
import { inboxRoutes, notify, unread } from './inbox.js';
import { pushRoutes, vapidKeys } from './push.js';
import { peopleRoutes } from './people.js';
import { mediaRoutes } from './media.js';
import { deviceRoutes } from './devices.js';
import { extraRoutes, messageRoutes } from './extras.js';
import { ROLES, membership, treeRole, treeIds } from './roles.js';

const PAGE = 1000;

async function unreadMessages(env, email) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM messages WHERE recipient = ? AND read = 0 AND gone_recipient = 0 ORDER BY id DESC LIMIT 100)').bind(email).first();
  return r ? r.n : 0;
} // records per sync page

const clean = (s, n) => String(s ?? '').trim().slice(0, n);
async function body(req) { try { return await req.json(); } catch { return null; } }

function randomId(n = 10) {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  return [...crypto.getRandomValues(new Uint8Array(n))].map((b) => abc[b % abc.length]).join('');
}

// One record as a browser gets it.
function outRecord(g, v, role, r) {
  const vis = v.vis(r.xref);
  if (vis === 'hidden') return null;
  if (vis === 'stub') return { xref: r.xref, type: r.type, rev: r.rev, gedcom: stub(g, r.xref, v), stub: 1 };
  return { xref: r.xref, type: r.type, rev: r.rev, gedcom: redact(r.gedcom, role, v) };
}

const treeRoutes = {
  'GET /api/v1/trees/:t': async (req, env, ctx) => {
    const t = ctx.tree;
    const pending = can(ctx.member, 'review')
      ? (await env.DB.prepare("SELECT COUNT(*) AS n FROM (SELECT 1 FROM changesets WHERE tree = ? AND status = 'pending' LIMIT 100)").bind(t.id).first()).n
      : (await env.DB.prepare("SELECT COUNT(*) AS n FROM (SELECT 1 FROM changesets WHERE author = ? AND tree = ? AND status = 'pending' LIMIT 100)").bind(ctx.user.email, t.id).first()).n;
    return json({ tree: treeOut(t, ctx.member), pending });
  },

  // Changed records since a rev. First load: since=0 (paged with ?after=<xref>).
  // vh: the visibility fingerprint the browser last saw; if it differs, the answer carries
  // `visible` (every record the person may see, f = full, s = private box) so the browser can
  // drop what it may no longer see and fetch what it now may.
  'GET /api/v1/trees/:t/sync': async (req, env, ctx, p, url) => {
    const t = ctx.tree;
    let since = Number(url.searchParams.get('since')) || 0;
    const epoch = Number(url.searchParams.get('epoch'));
    const reset = since > t.rev || (since > 0 && epoch !== t.epoch);
    if (reset) since = 0;
    const g = await getGraph(env, t.id, t.rev, ctx);
    const v = visibility(g, ctx.member, treeSettings(t.settings));
    const records = [];
    const gone = [];
    let more = false;
    let next = null;
    if (since === 0) {
      const after = url.searchParams.get('after') || '';
      const { results } = await env.DB.prepare(`SELECT xref, type, gedcom, rev FROM records WHERE tree = ? AND xref > ? ORDER BY xref LIMIT ${PAGE}`).bind(t.id, after).all();
      for (const r of results) { const o = outRecord(g, v, ctx.member.role, r); if (o) records.push(o); }
      if (results.length === PAGE) { more = true; next = results[results.length - 1].xref; }
    } else {
      const [chg, gn] = await env.DB.batch([
        env.DB.prepare(`SELECT xref, type, gedcom, rev FROM records WHERE tree = ? AND rev > ? ORDER BY rev LIMIT ${PAGE + 1}`).bind(t.id, since),
        env.DB.prepare(`SELECT xref, rev FROM gone WHERE tree = ? AND rev > ? ORDER BY rev LIMIT ${PAGE + 1}`).bind(t.id, since),
      ]);
      let rows = chg.results;
      let upto = t.rev;
      if (rows.length > PAGE || gn.results.length > PAGE) {
        // Stop before the last rev so a set is never split across pages.
        const lastRev = Math.min(rows.length > PAGE ? rows[PAGE].rev : Infinity, gn.results.length > PAGE ? gn.results[PAGE].rev : Infinity) - 1;
        if (lastRev > since) { rows = rows.filter((r) => r.rev <= lastRev); upto = lastRev; more = true; } else { rows = rows.slice(0, PAGE); upto = rows[rows.length - 1].rev; more = true; }
      }
      for (const r of rows) { const o = outRecord(g, v, ctx.member.role, r); if (o) records.push(o); else gone.push(r.xref); }
      for (const r of gn.results) if (r.rev <= upto) gone.push(r.xref);
      next = upto;
    }
    const out = { rev: t.rev, epoch: t.epoch, vh: v.hash, records, gone, more, next, reset };
    const vh = url.searchParams.get('vh');
    if (since > 0 && vh && vh !== v.hash) {
      const visible = {};
      for (const [x, s] of v.map) if (s !== 'hidden') visible[x] = s === 'full' ? 'f' : 's';
      out.visible = visible;
    }
    return json(out);
  },

  // Specific records (after the visibility changed): { xrefs: [...] } up to 500.
  'POST /api/v1/trees/:t/fetch': async (req, env, ctx) => {
    const b = await body(req);
    const xrefs = Array.isArray(b && b.xrefs) ? [...new Set(b.xrefs.map(String))].slice(0, 500) : [];
    const t = ctx.tree;
    const g = await getGraph(env, t.id, t.rev, ctx);
    const v = visibility(g, ctx.member, treeSettings(t.settings));
    const want = xrefs.filter((x) => v.vis(x) !== 'hidden');
    const records = [];
    // Private boxes come from the graph; only full records need a database read.
    const full = [];
    for (const x of want) { if (v.vis(x) === 'stub') records.push({ xref: x, type: g.recs[x][0], rev: g.recs[x][7], gedcom: stub(g, x, v), stub: 1 }); else full.push(x); }
    for (let i = 0; i < full.length; i += 90) {
      const part = full.slice(i, i + 90);
      const { results } = await env.DB.prepare(`SELECT xref, type, gedcom, rev FROM records WHERE tree = ? AND xref IN (${part.map(() => '?').join(',')})`).bind(t.id, ...part).all();
      for (const r of results) { const o = outRecord(g, v, ctx.member.role, r); if (o) records.push(o); }
    }
    return json({ records });
  },

  'PATCH /api/v1/trees/:t': async (req, env, ctx) => {
    if (!can(ctx.member, 'manage')) return error(403, 'not_manager', 'Only managers can change tree settings');
    const b = await body(req) || {};
    const t = ctx.tree;
    const name = b.name !== undefined ? clean(b.name, 80) || t.name : t.name;
    const settings = treeSettings(t.settings);
    if (b.settings && typeof b.settings === 'object') {
      for (const k of Object.keys(DEFAULT_SETTINGS)) {
        if (b.settings[k] === undefined) continue;
        const d = DEFAULT_SETTINGS[k];
        const v = b.settings[k];
        if (typeof d === 'boolean') settings[k] = !!v;
        else if (typeof d === 'number') settings[k] = Number.isFinite(Number(v)) ? Number(v) : d;
        else if (k === 'blocks') settings[k] = Array.isArray(v) ? cleanBlocks(v) : d;
        else if (k === 'factRules') settings[k] = cleanFactRules(v);
        else if (k === 'historic') settings[k] = Array.isArray(v) ? [...new Set(v.map(String))].filter((id) => HISTORIC_LISTS.includes(id)) : d;
        else if (k === 'display') settings[k] = cleanDisplay(v);
        else if (k === 'surnameTradition') settings[k] = SURNAME_TRADITIONS.includes(v) ? v : d;
        else if (k === 'description') settings[k] = String(v).slice(0, 500);
        else settings[k] = String(v).slice(0, 200);
      }
      if (!['private', 'hidden'].includes(settings.privateAs)) settings.privateAs = 'private';
      settings.maxAge = Math.max(80, Math.min(150, Math.round(settings.maxAge)));
    }
    const home = b.home !== undefined ? clean(b.home, 32) || null : t.home;
    await env.DB.prepare('UPDATE trees SET name = ?, settings = ?, home = ?, updated_at = ? WHERE id = ?').bind(name, JSON.stringify(settings), home, Date.now(), t.id).run();
    return json({ ok: true });
  },

  'DELETE /api/v1/trees/:t': async (req, env, ctx) => {
    if (!ctx.user.admin) return error(403, 'not_admin', 'Only the owner can delete a tree');
    const b = await body(req) || {};
    if (clean(b.confirm, 80) !== ctx.tree.name) return error(400, 'confirm', 'Type the tree\'s name to delete it');
    const t = ctx.tree.id;
    await wipeTree(env, t);
    // Take away the tree's roles in Collar (every-tree roles stay).
    const ms = await env.COLLAR.listMembers(t);
    if (ms.ok) for (const m of ms.members) await env.COLLAR.removeRole({ userId: m.userId, scope: t, by: ctx.user.userId });
    await env.DB.batch([
      env.DB.prepare('DELETE FROM members WHERE tree = ?').bind(t),
      env.DB.prepare('DELETE FROM comments WHERE tree = ?').bind(t),
      env.DB.prepare('DELETE FROM posts WHERE tree = ?').bind(t),
      env.DB.prepare('DELETE FROM favs WHERE tree = ?').bind(t),
      env.DB.prepare('DELETE FROM places WHERE tree = ?').bind(t),
      env.DB.prepare('DELETE FROM trees WHERE id = ?').bind(t),
    ]);
    return json({ ok: true });
  },

  // ---------- Import (managers): start, batches of records, finish ----------
  'POST /api/v1/trees/:t/import/start': async (req, env, ctx) => {
    if (!can(ctx.member, 'manage')) return error(403, 'not_manager', 'Only managers can import');
    const b = await body(req) || {};
    if (b.replace) {
      await wipeTree(env, ctx.tree.id, { keepMedia: true });
      await env.DB.prepare('UPDATE trees SET epoch = epoch + 1, seq = 0, updated_at = ? WHERE id = ?').bind(Date.now(), ctx.tree.id).run();
    }
    return json({ ok: true });
  },

  'POST /api/v1/trees/:t/import/batch': async (req, env, ctx) => {
    if (!can(ctx.member, 'manage')) return error(403, 'not_manager', 'Only managers can import');
    const b = await body(req);
    const list = Array.isArray(b && b.records) ? b.records : null;
    if (!list || !list.length) return error(400, 'bad_request', 'Send { records: [{ gedcom }] }');
    if (list.length > 100) return error(413, 'too_many', 'Up to 100 records at a time');
    const errors = [];
    const items = [];
    for (const r of list) {
      try { const c = columns(r.gedcom); items.push({ xref: c.xref, type: c.type, new: c.gedcom, col: c }); } catch (err) { errors.push({ text: String(r.gedcom || '').split('\n')[0].slice(0, 80), error: err.message }); }
    }
    if (items.length) {
      const now = Date.now();
      const db = env.DB;
      const t = ctx.tree.id;
      const rev = '(SELECT rev FROM trees WHERE id = ?)';
      const stmts = [db.prepare('UPDATE trees SET rev = rev + 1, updated_at = ? WHERE id = ?').bind(now, t)];
      for (const { col: c } of items) {
        stmts.push(db.prepare(`INSERT INTO records (tree, xref, type, gedcom, title, sex, by, ey, dead, resn, refs, fam, rev, updated_at, updated_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${rev}, ?, ?)
          ON CONFLICT(tree, xref) DO UPDATE SET type = excluded.type, gedcom = excluded.gedcom, title = excluded.title, sex = excluded.sex, by = excluded.by,
            ey = excluded.ey, dead = excluded.dead, resn = excluded.resn, refs = excluded.refs, fam = excluded.fam, rev = excluded.rev,
            updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
          .bind(t, c.xref, c.type, c.gedcom, c.title, c.sex, c.by, c.ey, c.dead, c.resn, c.refs, c.fam, t, now, ctx.user.email));
      }
      await db.batch(stmts);
    }
    return json({ saved: items.length, errors });
  },

  'POST /api/v1/trees/:t/import/finish': async (req, env, ctx) => {
    if (!can(ctx.member, 'manage')) return error(403, 'not_manager', 'Only managers can import');
    const b = await body(req) || {};
    const t = await env.DB.prepare('SELECT * FROM trees WHERE id = ?').bind(ctx.tree.id).first();
    const g = await getGraph(env, t.id, t.rev, ctx);
    // New ids continue after the highest number already used.
    let max = 0;
    for (const x of Object.keys(g.recs)) { const m = /(\d+)$/.exec(x); if (m) max = Math.max(max, Number(m[1])); }
    const now = Date.now();
    const stmts = [env.DB.prepare('UPDATE trees SET seq = MAX(seq, ?), updated_at = ? WHERE id = ?').bind(max, now, t.id)];
    if (typeof b.head === 'string' && b.head.length < 20000) stmts.push(env.DB.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(`head:${t.id}`, b.head));
    const file = clean(b.file, 120);
    stmts.push(env.DB.prepare("INSERT INTO changesets (tree, status, author, summary, at, reviewer, reviewed_at) VALUES (?, 'accepted', ?, ?, ?, ?, ?)")
      .bind(t.id, ctx.user.email, `Imported ${t.records} records${file ? ` from ${file}` : ''}`, now, ctx.user.email, now));
    if (b.home && g.recs[b.home]) stmts.push(env.DB.prepare('UPDATE trees SET home = ? WHERE id = ?').bind(String(b.home), t.id));
    await env.DB.batch(stmts);
    return json({ ok: true, people: t.people, families: t.families, records: t.records });
  },

  // The file header kept from the import (for a GEDCOM export that says where it came from).
  'GET /api/v1/trees/:t/head': async (req, env, ctx) => {
    const r = await env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(`head:${ctx.tree.id}`).first();
    return json({ head: r ? r.value : null });
  },
};

async function wipeTree(env, tree, { keepMedia = false } = {}) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM records WHERE tree = ?').bind(tree),
    env.DB.prepare('DELETE FROM gone WHERE tree = ?').bind(tree),
    env.DB.prepare('DELETE FROM changes WHERE tree = ?').bind(tree),
    env.DB.prepare('DELETE FROM changesets WHERE tree = ?').bind(tree),
    ...(keepMedia ? [] : [env.DB.prepare('DELETE FROM media WHERE tree = ?').bind(tree)]),
  ]);
  await dropGraph(env, tree);
  if (!keepMedia && env.FILES && env.FILES.list) {
    let cursor;
    do {
      const page = await env.FILES.list({ prefix: `m/${tree}/`, cursor, limit: 1000 });
      if (page.objects.length) await env.FILES.delete(page.objects.map((o) => o.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
}

export function treeOut(t, member) {
  return {
    id: t.id, name: t.name, settings: treeSettings(t.settings), rev: t.rev, epoch: t.epoch, home: t.home,
    people: t.people, families: t.families, records: t.records, mediaBytes: t.media_bytes, updated: t.updated_at,
    role: member.role, person: member.person, steps: member.steps, trusted: !!member.trusted,
  };
}

const topRoutes = {
  'GET /api/v1/me': async (req, env, ctx) => {
    const u = ctx.user;
    let trees;
    const ids = treeIds(u);
    let results = [];
    if (ids === null) ({ results } = await env.DB.prepare('SELECT * FROM trees ORDER BY name LIMIT 50').all());
    else if (ids.length) ({ results } = await env.DB.prepare(`SELECT * FROM trees WHERE id IN (${ids.slice(0, 50).map(() => '?').join(',')}) ORDER BY name`).bind(...ids.slice(0, 50)).all());
    const { results: mine } = await env.DB.prepare('SELECT tree, person, steps, trusted FROM members WHERE email = ? LIMIT 100').bind(u.email).all();
    const extra = Object.fromEntries(mine.map((m) => [m.tree, m]));
    trees = results.map((t) => {
      const role = treeRole(u, t.id);
      const x = extra[t.id] || {};
      return role && treeOut(t, { role, person: x.person || null, steps: role === 'manager' ? 0 : x.steps || 0, trusted: role === 'manager' || x.trusted ? 1 : 0 });
    }).filter(Boolean);
    return json({ email: u.email, name: u.name, admin: u.admin, owner: u.owner, prefs: u.prefs, trees, unread: await unread(env, u.email), messages: await unreadMessages(env, u.email), roles: ROLES });
  },

  // Everything Pedigree keeps about the signed-in person, as one JSON file (My account › Your data).
  'GET /api/v1/me/export': async (req, env, ctx) => {
    const e = ctx.user.email;
    const q = (sql) => env.DB.prepare(sql).bind(e).all().then((r) => r.results);
    const [user, members, changes, comments, journal, favourites, sent, received] = await Promise.all([
      env.DB.prepare('SELECT email, name, prefs, created_at, last_seen FROM users WHERE email = ?').bind(e).first(),
      q('SELECT tree, person, steps, trusted, added_at FROM members WHERE email = ? LIMIT 100'),
      q('SELECT id, tree, status, summary, note, at, reviewer, reviewed_at, reason FROM changesets WHERE author = ? ORDER BY id DESC LIMIT 5000'),
      q('SELECT id, tree, xref, body, at, edited_at FROM comments WHERE author = ? AND deleted = 0 ORDER BY id DESC LIMIT 5000'),
      q("SELECT id, tree, kind, title, body, at, edited_at FROM posts WHERE owner = ? ORDER BY id DESC LIMIT 5000"),
      q("SELECT id, tree, xref, url, title, note, at FROM favs WHERE owner = ? ORDER BY id DESC LIMIT 5000"),
      q('SELECT id, tree, recipient, subject, body, at FROM messages WHERE sender = ? AND gone_sender = 0 ORDER BY id DESC LIMIT 5000'),
      q('SELECT id, tree, sender, subject, body, at, read FROM messages WHERE recipient = ? AND gone_recipient = 0 ORDER BY id DESC LIMIT 5000'),
    ]);
    let prefs = {};
    try { prefs = JSON.parse(user?.prefs || '{}'); } catch { prefs = {}; }
    const out = { exported_at: new Date().toISOString(), email: e, name: user?.name || ctx.user.name || '', joined: user?.created_at || null, prefs,
      trees: members, changes, comments, journal, favourites, messages: { sent, received } };
    return new Response(JSON.stringify(out, null, 2), { headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="pedigree-my-data-${new Date().toISOString().slice(0, 10)}.json"`,
      'cache-control': 'no-store' } });
  },

  'PATCH /api/v1/me': async (req, env, ctx) => {
    const b = await body(req) || {};
    const prefs = { ...ctx.user.prefs };
    if (b.prefs && typeof b.prefs === 'object') {
      if (b.prefs.push !== undefined) prefs.push = !!b.prefs.push;
      if (b.prefs.email !== undefined) prefs.email = !!b.prefs.email;
      if (b.prefs.kinds && typeof b.prefs.kinds === 'object') {
        prefs.kinds = {};
        for (const k of ['pending', 'accepted', 'rejected', 'comment', 'birthday', 'member', 'news', 'message']) if (b.prefs.kinds[k] !== undefined) prefs.kinds[k] = !!b.prefs.kinds[k];
      }
      // The blocks on "My page", in order.
      if (Array.isArray(b.prefs.blocks)) prefs.blocks = cleanBlocks(b.prefs.blocks);
      if (b.prefs.display && typeof b.prefs.display === 'object') prefs.display = cleanDisplay(b.prefs.display);
      // Other members can send me messages (managers always can).
      if (b.prefs.messages !== undefined) prefs.messages = !!b.prefs.messages;
      // Who the tree starts from, per tree: { treeId: xref }.
      if (b.prefs.start && typeof b.prefs.start === 'object') {
        prefs.start = {};
        for (const [t, x] of Object.entries(b.prefs.start).slice(0, 50)) if (/^[\w-]{1,40}$/.test(t) && /^[\w-]{1,32}$/.test(String(x))) prefs.start[t] = String(x);
      }
    }
    const name = b.name !== undefined ? clean(b.name, 80) : ctx.user.name;
    await env.DB.prepare('INSERT INTO users (email, name, prefs, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET name = excluded.name, prefs = excluded.prefs')
      .bind(ctx.user.email, name, JSON.stringify(prefs), Date.now()).run();
    return json({ ok: true });
  },

  // Set "this is me" in a tree (managers set it for others in People).
  'PUT /api/v1/trees/:t/me': async (req, env, ctx) => {
    const b = await body(req) || {};
    if (!ctx.user.admin) return error(403, 'ask_manager', 'Ask a manager to link you to your own entry');
    const person = clean(b.person, 32) || null;
    await env.DB.prepare(`INSERT INTO members (tree, email, person, added_by, added_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(tree, email) DO UPDATE SET person = excluded.person`).bind(ctx.tree.id, ctx.user.email, person, ctx.user.email, Date.now()).run();
    return json({ ok: true });
  },

  'POST /api/v1/trees': async (req, env, ctx) => {
    if (!ctx.user.admin) return error(403, 'not_admin', 'Only the owner can make a new tree');
    const b = await body(req) || {};
    const name = clean(b.name, 80);
    if (!name) return error(400, 'bad_request', 'Give the tree a name');
    const { results } = await env.DB.prepare('SELECT id FROM trees LIMIT 51').all();
    if (results.length >= 50) return error(409, 'too_many', 'Up to 50 trees');
    const id = randomId(8);
    const now = Date.now();
    await env.DB.prepare('INSERT INTO trees (id, name, settings, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(id, name, JSON.stringify(DEFAULT_SETTINGS), now, now).run();
    return json({ id }, { status: 201 });
  },

  // For Kennel (Access service token): totals only, nothing private.
  'GET /api/v1/health': async (req, env) => {
    const { results } = await env.DB.prepare('SELECT people, families, records, media_bytes, updated_at FROM trees LIMIT 50').all();
    const users = await env.DB.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM users LIMIT 1000)').first(); // people who have signed in
    const sum = (k) => results.reduce((n, r) => n + (r[k] || 0), 0);
    return json({ ok: true, trees: results.length, people: sum('people'), families: sum('families'), records: sum('records'),
      mediaBytes: sum('media_bytes'), users: users.n, updated: new Date(Math.max(0, ...results.map((r) => r.updated_at || 0))).toISOString() });
  },
};

// Routes under /api/v1/trees/:t need the tree and the person's role in it.
function withTree(routes) {
  const out = {};
  for (const [key, handler] of Object.entries(routes)) {
    if (!/\/api\/v1\/trees\/:t\b/.test(key)) { out[key] = handler; continue; }
    out[key] = async (req, env, ctx, params, url) => {
      const tree = await env.DB.prepare('SELECT * FROM trees WHERE id = ?').bind(params.t).first();
      if (!tree) return error(404, 'no_tree', 'That family tree doesn\'t exist (or you aren\'t a member)');
      const member = await membership(env, ctx.user, tree.id);
      if (!member) return error(404, 'no_tree', 'That family tree doesn\'t exist (or you aren\'t a member)');
      return handler(req, env, { ...ctx, tree, member }, params, url);
    };
  }
  return out;
}

export function makeApi() {
  return router(withTree({
    ...topRoutes, ...treeRoutes, ...changeRoutes, ...inboxRoutes, ...pushRoutes, ...peopleRoutes, ...mediaRoutes, ...deviceRoutes, ...extraRoutes, ...messageRoutes,
  }));
}

export { notify, userNames, vapidKeys };
