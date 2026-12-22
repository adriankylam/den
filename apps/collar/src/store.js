// People, groups, roles and devices. Every function takes env (env.DB = Collar's D1) and
// returns plain JSON. Errors are thrown as CollarError(code, message, status) and turned into
// { ok: false, ... } by the entrypoints.

import { APPS, ADMIN_ROLE, appRoles, highestRole } from './apps.js';

export class CollarError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

const now = () => new Date().toISOString();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SCOPE_RE = /^[A-Za-z0-9:_.\-*]{1,100}$/;

export function normEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(e) || e.length > 254) throw new CollarError('bad_email', 'That is not an email address');
  return e;
}

export function newId(prefix) {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return prefix + '_' + [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function checkApp(app) {
  if (!APPS[app]) throw new CollarError('unknown_app', `Collar doesn't know the app "${app}"`, 404);
}
function checkScope(scope) {
  const s = String(scope ?? '*');
  if (!SCOPE_RE.test(s)) throw new CollarError('bad_scope', 'Scope must be 1-100 letters, digits or :_.-*');
  return s;
}
function checkRole(app, role) {
  if (!appRoles(app).includes(role)) throw new CollarError('bad_role', `"${role}" is not a role in ${APPS[app].name}`);
}

export function publicUser(u) {
  if (!u) return null;
  return { userId: u.id, email: u.email, name: u.name, status: u.status, owner: !!u.owner, createdAt: u.created_at, seenAt: u.seen_at };
}

export async function audit(env, { actor = null, app = null, action, target = null, detail = null }) {
  await env.DB.prepare(`INSERT INTO audit (at, actor, app, action, target, detail) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(now(), actor, app, action, target, detail == null ? null : JSON.stringify(detail)).run();
}

export async function userByEmail(env, email) {
  return env.DB.prepare(`SELECT * FROM users WHERE email = ?`).bind(normEmail(email)).first();
}
export async function userById(env, id) {
  return env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(String(id || '')).first();
}

// The owner (Adrian) is created on first use from OWNER_EMAIL, so there is no setup step.
let ownerDone = null; // per isolate: skip the check once the owner row is known good

export async function ensureOwner(env) {
  if (!env.OWNER_EMAIL) return null;
  const email = normEmail(env.OWNER_EMAIL);
  if (ownerDone === email) return null;
  const found = await env.DB.prepare(`SELECT * FROM users WHERE email = ?`).bind(email).first();
  if (found) {
    if (!found.owner || found.status !== 'active') {
      await env.DB.prepare(`UPDATE users SET owner = 1, status = 'active' WHERE id = ?`).bind(found.id).run();
    }
    ownerDone = email;
    return found;
  }
  const id = newId('u');
  await env.DB.prepare(`INSERT INTO users (id, email, name, status, owner, created_at) VALUES (?, ?, '', 'active', 1, ?)`)
    .bind(id, email, now()).run();
  ownerDone = email;
  return userById(env, id);
}

export function resetOwnerCache() { ownerDone = null; }

// All grants that apply to a user in an app: their own plus their groups'.
async function grantsFor(env, userId, app) {
  const { results } = await env.DB.prepare(
    `SELECT scope, role, kind FROM grants WHERE app = ? AND kind = 'user' AND principal = ?
     UNION ALL
     SELECT g.scope, g.role, g.kind FROM group_members m JOIN grants g
       ON g.app = ? AND g.kind = 'group' AND g.principal = m.group_id
     WHERE m.user_id = ?`,
  ).bind(app, userId, app, userId).all();
  return results;
}

// Who is this signed-in email, for this app? null = not invited (or removed/paused: see status).
// Marks an invited person active on first sight and stamps seen_at at most once an hour.
export async function whoami(env, app, email) {
  checkApp(app);
  await ensureOwner(env);
  const u = await userByEmail(env, email);
  if (!u || u.status === 'removed') return null;
  if (u.status === 'paused') return { ...publicUser(u), admin: false, scopes: {} };
  const grants = await grantsFor(env, u.id, app);
  const admin = !!u.owner || grants.some((g) => g.scope === '*' && g.role === ADMIN_ROLE);
  if (!admin && grants.length === 0) return null; // known person, but not invited to this app
  const stamp = !u.seen_at || Date.now() - Date.parse(u.seen_at) > 3600e3;
  if (u.status === 'invited' || stamp) {
    await env.DB.prepare(`UPDATE users SET status = 'active', seen_at = ? WHERE id = ?`).bind(now(), u.id).run();
    u.status = 'active';
  }
  // Every scope the person has a role in, with the highest applicable role.
  const scopes = {};
  for (const g of grants) scopes[g.scope] = highestRole(app, [scopes[g.scope], g.role].filter(Boolean));
  return { ...publicUser(u), admin, scopes };
}

// The role a user holds in one scope: the highest of a grant for that scope and one for '*'.
export async function membership(env, app, userId, scope) {
  checkApp(app);
  const s = checkScope(scope);
  const u = await userById(env, userId);
  if (!u || u.status === 'removed' || u.status === 'paused') return null;
  if (u.owner) return { role: ADMIN_ROLE, via: 'owner' };
  const grants = (await grantsFor(env, u.id, app)).filter((g) => g.scope === s || g.scope === '*');
  if (!grants.length) return null;
  const role = highestRole(app, grants.map((g) => g.role));
  const best = grants.find((g) => g.role === role);
  return { role, via: best.kind, scope: best.scope };
}

// Invite someone to an app scope with a role (creates the person if new). An existing person
// who was removed comes back as invited. Returns the person and whether they are new.
export async function invite(env, { app, scope = '*', email, name = '', role, by = null }) {
  checkApp(app);
  const s = checkScope(scope);
  checkRole(app, role);
  if (role === ADMIN_ROLE && s !== '*') throw new CollarError('bad_role', 'Admin is only given for the whole app (scope *)');
  const e = normEmail(email);
  let u = await userByEmail(env, e);
  let created = false;
  if (!u) {
    const id = newId('u');
    await env.DB.prepare(`INSERT INTO users (id, email, name, status, invited_by, created_at) VALUES (?, ?, ?, 'invited', ?, ?)`)
      .bind(id, e, String(name).slice(0, 100), by, now()).run();
    u = await userById(env, id);
    created = true;
  } else if (u.status === 'removed') {
    await env.DB.prepare(`UPDATE users SET status = 'invited', invited_by = ? WHERE id = ?`).bind(by, u.id).run();
    u.status = 'invited';
    created = true;
  } else if (name && !u.name) {
    await env.DB.prepare(`UPDATE users SET name = ? WHERE id = ?`).bind(String(name).slice(0, 100), u.id).run();
    u.name = String(name).slice(0, 100);
  }
  await setGrant(env, { app, scope: s, kind: 'user', principal: u.id, role, by });
  await audit(env, { actor: by, app, action: 'invite', target: u.id, detail: { email: e, scope: s, role } });
  return { user: publicUser(u), created };
}

export async function setGrant(env, { app, scope = '*', kind = 'user', principal, role, by = null }) {
  checkApp(app);
  const s = checkScope(scope);
  checkRole(app, role);
  if (kind !== 'user' && kind !== 'group') throw new CollarError('bad_kind', 'kind must be user or group');
  if (role === ADMIN_ROLE && s !== '*') throw new CollarError('bad_role', 'Admin is only given for the whole app (scope *)');
  const exists = kind === 'user'
    ? await env.DB.prepare(`SELECT id FROM users WHERE id = ? AND status != 'removed'`).bind(String(principal || '')).first()
    : await env.DB.prepare(`SELECT id FROM groups WHERE id = ?`).bind(String(principal || '')).first();
  if (!exists) throw new CollarError('not_found', kind === 'user' ? 'No such person' : 'No such group', 404);
  await env.DB.prepare(
    `INSERT INTO grants (app, scope, kind, principal, role, by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(app, kind, principal, scope) DO UPDATE SET role = excluded.role, by = excluded.by`,
  ).bind(app, s, kind, principal, role, by, now()).run();
  await audit(env, { actor: by, app, action: 'set_role', target: principal, detail: { kind, scope: s, role } });
  return { app, scope: s, kind, principal, role };
}

export async function removeGrant(env, { app, scope = '*', kind = 'user', principal, by = null }) {
  checkApp(app);
  const s = checkScope(scope);
  const r = await env.DB.prepare(`DELETE FROM grants WHERE app = ? AND scope = ? AND kind = ? AND principal = ?`)
    .bind(app, s, kind, principal).run();
  await audit(env, { actor: by, app, action: 'remove_role', target: principal, detail: { kind, scope: s } });
  return { removed: r.meta.changes > 0 };
}

// People with a direct role in one app scope (group members are listed by the group).
export async function listMembers(env, app, scope = '*') {
  checkApp(app);
  const s = checkScope(scope);
  const { results } = await env.DB.prepare(
    `SELECT u.*, g.role, g.scope AS grant_scope FROM grants g JOIN users u ON u.id = g.principal
     WHERE g.app = ? AND g.kind = 'user' AND g.scope = ? AND u.status != 'removed' ORDER BY u.email`,
  ).bind(app, s).all();
  return results.map((r) => ({ ...publicUser(r), role: r.role, scope: r.grant_scope }));
}

export async function setStatus(env, userId, status, by = null) {
  if (!['active', 'paused'].includes(status)) throw new CollarError('bad_status', 'Status must be active or paused');
  const u = await userById(env, userId);
  if (!u || u.status === 'removed') throw new CollarError('not_found', 'No such person', 404);
  if (u.owner && status === 'paused') throw new CollarError('owner', "The owner can't be paused");
  await env.DB.prepare(`UPDATE users SET status = ? WHERE id = ?`).bind(status, u.id).run();
  if (status === 'paused') await env.DB.prepare(`DELETE FROM devices WHERE user_id = ?`).bind(u.id).run();
  await audit(env, { actor: by, action: status === 'paused' ? 'pause' : 'unpause', target: u.id });
  return publicUser({ ...u, status });
}

// Remove someone everywhere: roles, groups and devices go; the row stays (status removed) so
// the audit log still reads. Optional `app` removes them from one app only.
export async function removeUser(env, userId, { app = null, by = null } = {}) {
  const u = await userById(env, userId);
  if (!u || u.status === 'removed') throw new CollarError('not_found', 'No such person', 404);
  if (u.owner) throw new CollarError('owner', "The owner can't be removed");
  if (app) {
    checkApp(app);
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM grants WHERE app = ? AND kind = 'user' AND principal = ?`).bind(app, u.id),
      env.DB.prepare(`DELETE FROM devices WHERE app = ? AND user_id = ?`).bind(app, u.id),
    ]);
    await audit(env, { actor: by, app, action: 'remove_from_app', target: u.id });
    return { user: publicUser(u), everywhere: false };
  }
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM grants WHERE kind = 'user' AND principal = ?`).bind(u.id),
    env.DB.prepare(`DELETE FROM group_members WHERE user_id = ?`).bind(u.id),
    env.DB.prepare(`DELETE FROM devices WHERE user_id = ?`).bind(u.id),
    env.DB.prepare(`UPDATE users SET status = 'removed' WHERE id = ?`).bind(u.id),
  ]);
  await audit(env, { actor: by, action: 'remove', target: u.id, detail: { email: u.email } });
  return { user: publicUser({ ...u, status: 'removed' }), everywhere: true };
}

export async function listUsers(env) {
  await ensureOwner(env);
  const { results: users } = await env.DB.prepare(`SELECT * FROM users WHERE status != 'removed' ORDER BY owner DESC, email`).all();
  const { results: grants } = await env.DB.prepare(`SELECT app, scope, kind, principal, role FROM grants`).all();
  const { results: members } = await env.DB.prepare(`SELECT group_id, user_id FROM group_members`).all();
  return users.map((u) => ({
    ...publicUser(u),
    grants: grants.filter((g) => g.kind === 'user' && g.principal === u.id).map(({ app, scope, role }) => ({ app, scope, role })),
    groups: members.filter((m) => m.user_id === u.id).map((m) => m.group_id),
  }));
}

export async function createGroup(env, name, by = null) {
  const n = String(name || '').trim().slice(0, 60);
  if (!n) throw new CollarError('bad_name', 'A group needs a name');
  const id = newId('g');
  try {
    await env.DB.prepare(`INSERT INTO groups (id, name, created_at) VALUES (?, ?, ?)`).bind(id, n, now()).run();
  } catch {
    throw new CollarError('exists', `There is already a group called "${n}"`, 409);
  }
  await audit(env, { actor: by, action: 'group_create', target: id, detail: { name: n } });
  return { id, name: n };
}

export async function setGroupMembers(env, groupId, userIds, by = null) {
  const g = await env.DB.prepare(`SELECT * FROM groups WHERE id = ?`).bind(groupId).first();
  if (!g) throw new CollarError('not_found', 'No such group', 404);
  const ids = [...new Set((userIds || []).map(String))];
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM group_members WHERE group_id = ?`).bind(groupId),
    ...ids.map((uid) => env.DB.prepare(`INSERT INTO group_members (group_id, user_id) SELECT ?, id FROM users WHERE id = ? AND status != 'removed'`).bind(groupId, uid)),
  ]);
  await audit(env, { actor: by, action: 'group_members', target: groupId, detail: { count: ids.length } });
  return { id: groupId, members: ids };
}

export async function listGroups(env) {
  const { results: groups } = await env.DB.prepare(`SELECT id, name FROM groups ORDER BY name`).all();
  const { results: grants } = await env.DB.prepare(`SELECT app, scope, principal, role FROM grants WHERE kind = 'group'`).all();
  const { results: members } = await env.DB.prepare(`SELECT group_id, user_id FROM group_members`).all();
  return groups.map((g) => ({
    ...g,
    members: members.filter((m) => m.group_id === g.id).map((m) => m.user_id),
    grants: grants.filter((x) => x.principal === g.id).map(({ app, scope, role }) => ({ app, scope, role })),
  }));
}

export async function auditLog(env, limit = 100) {
  const n = Math.max(1, Math.min(500, Number(limit) || 100));
  const { results } = await env.DB.prepare(`SELECT * FROM audit ORDER BY id DESC LIMIT ?`).bind(n).all();
  return results.map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null }));
}

// Everyone Access should let through: invited or active people (paused/removed are left out).
export async function accessEmails(env) {
  await ensureOwner(env);
  const { results } = await env.DB.prepare(`SELECT email FROM users WHERE status IN ('invited', 'active') ORDER BY email`).all();
  return results.map((r) => r.email);
}
