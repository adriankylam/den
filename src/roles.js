// People and roles.
//   viewer    browses; living people show as "Private"
//   member    also sees living relatives (within their step limit) and can comment
//   editor    can suggest changes (a reviewer approves them, unless the editor is trusted)
//   reviewer  sees everything except "confidential", approves or rejects changes
//   manager   everything: people, settings, import and export
// Who may sign in, and their role in each tree, is kept in Collar (the shared people service,
// reached by the COLLAR service binding). Collar admins and the owner manage every tree and
// can make new ones. Pedigree keeps only its own extras (src/db.js members, users).

import { verifyAccess, signinReason, reasonCode } from './lib/access.js';
import { collarUser, collarRole, CollarUnavailable } from './lib/collar.js';

export { CollarUnavailable };

export const ROLES = ['viewer', 'member', 'editor', 'reviewer', 'manager'];
export const rank = (role) => ROLES.indexOf(role);
export const ROLE_LABELS = { viewer: 'Viewer', member: 'Family member', editor: 'Editor', reviewer: 'Reviewer', manager: 'Manager' };

const SEEN_EVERY = 3600e3;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const cleanEmail = (e) => String(e || '').trim().toLowerCase();
export const validEmail = (e) => EMAIL_RE.test(e) && e.length <= 200;

// The kit's verifyAccess admits one email (ALLOWED_EMAIL). This app admits many, so the token
// is checked (signature, audience, issuer, expiry) against the email it claims, and the email is
// then looked up in Collar. (Swap for the kit's verifyAccessUser once that is released.)
function claimedEmail(request) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion') || '';
  const part = token.split('.')[1];
  if (!part) return '';
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));
    return cleanEmail(claims.email);
  } catch { return ''; }
}

// -> { email } | { service: true } | { fail: code, message }
export async function signedIn(request, env, opts) {
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD || !env.ALLOWED_EMAIL) return { fail: 'not_set_up', message: 'The pedigree Worker is missing ACCESS_TEAM, ACCESS_AUD or ALLOWED_EMAIL' };
  const claimed = claimedEmail(request);
  const who = await verifyAccess(request, claimed ? { ...env, ALLOWED_EMAIL: claimed } : env, opts);
  if (who === 'service') return { service: true };
  if (who) return { email: cleanEmail(who) };
  const code = reasonCode(signinReason(request, claimed ? { ...env, ALLOWED_EMAIL: claimed } : env));
  if (code === 'no_token') return { fail: 'signin', message: 'Sign in through Cloudflare Access first' };
  return { fail: 'token_rejected', message: `Access signed you in, but the token was refused (${code})` };
}

export const ownerEmail = (env) => cleanEmail(env.ALLOWED_EMAIL || (!env.ACCESS_AUD ? env.DEV_EMAIL : ''));
export const isOwner = (env, email) => !!email && ownerEmail(env) === email;

// The person behind an email, from Collar (who is invited, paused, roles) plus Pedigree's own
// row (name, notification choices): { userId, email, name, admin, owner, scopes, prefs } or null
// (not invited to Pedigree, or paused). Throws CollarUnavailable if Collar can't answer.
export async function loadUser(env, email, ctx, now = Date.now()) {
  const c = await collarUser(env, email);
  if (!c) return null;
  let row = await env.DB.prepare('SELECT name, prefs, last_seen FROM users WHERE email = ?').bind(email).first();
  if (!row) {
    row = { name: '', prefs: '{}', last_seen: now };
    await env.DB.prepare('INSERT OR IGNORE INTO users (email, name, created_at, last_seen) VALUES (?, ?, ?, ?)').bind(email, '', now, now).run();
  } else if (!row.last_seen || now - row.last_seen > SEEN_EVERY) {
    const seen = env.DB.prepare('UPDATE users SET last_seen = ? WHERE email = ?').bind(now, email).run();
    if (ctx && ctx.waitUntil) ctx.waitUntil(seen); else await seen;
  }
  let prefs = {};
  try { prefs = JSON.parse(row.prefs || '{}'); } catch { prefs = {}; }
  return { userId: c.userId, email, name: row.name || c.name || '', admin: !!c.admin, owner: !!c.owner || isOwner(env, email), scopes: c.scopes || {}, prefs };
}

// The role in one tree: Collar's role for the tree or for every tree ('*'); Collar admins and
// the owner manage every tree.
export function treeRole(user, tree) {
  const r = collarRole(user, tree, ROLES);
  if (r === 'admin') return 'manager';
  return ROLES.includes(r) ? r : null;
}

// Trees the person can open without asking the database: null = every tree.
export function treeIds(user) {
  if (user.admin || user.scopes['*']) return null;
  return Object.keys(user.scopes).filter((k) => ROLES.includes(user.scopes[k]));
}

// The user's membership of one tree. null = no access.
export async function membership(env, user, tree) {
  const role = treeRole(user, tree);
  if (!role) return null;
  const row = await env.DB.prepare('SELECT person, steps, trusted FROM members WHERE tree = ? AND email = ?').bind(tree, user.email).first();
  return { role, person: row ? row.person || null : null, steps: row && role !== 'manager' ? Number(row.steps) || 0 : 0, trusted: role === 'manager' || (row && row.trusted) ? 1 : 0 };
}

// Everyone with a role in a tree: [{ userId, email, name, status, role, scope }], the higher of
// a tree role and an every-tree role, admins as managers. One or two Collar calls.
export async function treePeople(env, tree) {
  const a = await env.COLLAR.listMembers(tree);
  const b = await env.COLLAR.listMembers('*');
  if (!a.ok || !b.ok) throw new CollarUnavailable((a.ok ? b : a).error || 'Collar did not answer');
  const out = new Map();
  for (const m of [...a.members, ...b.members]) {
    const role = m.role === 'admin' ? 'manager' : m.role;
    if (!ROLES.includes(role)) continue;
    const cur = out.get(m.email);
    if (!cur || rank(role) > rank(cur.role)) out.set(m.email, { ...m, role, everyTree: m.scope === '*' });
  }
  const owner = ownerEmail(env);
  if (owner && !out.has(owner)) out.set(owner, { userId: null, email: owner, name: '', status: 'active', role: 'manager', everyTree: true, owner: true });
  return [...out.values()];
}

// Emails of a tree's people with at least a role.
export async function emailsWith(env, tree, minRole) {
  try { return (await treePeople(env, tree)).filter((m) => rank(m.role) >= rank(minRole)).map((m) => m.email); } catch { return [ownerEmail(env)].filter(Boolean); }
}
