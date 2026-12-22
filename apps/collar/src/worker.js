// Collar: people, groups and roles for all of Adrian's apps. Cloudflare Access signs people
// in; Collar says who they are and what they may do in each app.
//
// Collar has NO public address (no routes, workers_dev and preview URLs off). Other Workers
// reach it only through service bindings, by entrypoint:
//
//   CollarApp    for an app (Pedigree, Dogear, ...). The binding sets props { app: '<id>' }, so
//                an app can only read and manage its own roles, never another app's:
//                  { binding: "COLLAR", service: "collar", entrypoint: "CollarApp",
//                    props: { app: "pedigree" } }
//   CollarAdmin  for Kennel's People tab only: everyone, every app, groups, audit log.
//   CollarGuard  for any app: which heavy features Kennel's cost guard has paused (src/guard.js).
//                  { binding: "GUARD", service: "collar", entrypoint: "CollarGuard" }
//
// Every CollarApp and CollarAdmin method returns { ok: true, ... } or { ok: false, status, code, error }.

import { WorkerEntrypoint } from 'cloudflare:workers';
import { ensureSchema } from './db.js';
import { APPS } from './apps.js';
import * as store from './store.js';
import * as devices from './devices.js';
import { pauseFlags } from './guard.js';
import { syncAccessGroup, signOutEverywhere } from './access-sync.js';

async function run(env, fn) {
  try {
    if (!env.DB) return { ok: false, status: 503, code: 'not_set_up', error: 'Collar has no database binding' };
    await ensureSchema(env.DB);
    const out = await fn();
    return { ok: true, ...out };
  } catch (err) {
    if (err instanceof store.CollarError) return { ok: false, status: err.status, code: err.code, error: err.message };
    console.error('collar', err && err.stack || err);
    return { ok: false, status: 503, code: 'unavailable', error: 'Collar could not reach its database right now' };
  }
}

// After a change to who may sign in, bring the Access group up to date (and sign out removed
// or paused people). Reported in the answer; never fails the change itself.
async function afterAccessChange(env, email = null) {
  const access = await syncAccessGroup(env).catch((e) => ({ ok: false, code: 'api_error', error: String(e) }));
  const out = { access };
  if (email) out.signout = await signOutEverywhere(env, email).catch((e) => ({ ok: false, code: 'api_error', error: String(e) }));
  return out;
}

export class CollarGuard extends WorkerEntrypoint {
  // { [feature]: { until, reason, by } }, read by packages/kit/guard.js. Nothing private.
  flags() { return pauseFlags(this.env); }
}

export class CollarApp extends WorkerEntrypoint {
  get app() {
    const app = this.ctx && this.ctx.props && this.ctx.props.app;
    if (!app || !APPS[app]) throw new store.CollarError('no_app', 'This service binding has no props.app (see Collar README)', 500);
    return app;
  }

  // Signed-in email -> { user: { userId, email, name, status, owner, admin, scopes } } or
  // { user: null } when the person isn't invited to this app. Check user.status: 'paused'
  // means no entry. Cache it for up to a minute (packages/kit/collar.js does).
  whoami(email) { return run(this.env, async () => ({ user: await store.whoami(this.env, this.app, email) })); }

  // The role a person holds in one scope (e.g. a tree id): { membership: { role, via } | null }.
  membership(userId, scope = '*') { return run(this.env, async () => ({ membership: await store.membership(this.env, this.app, userId, scope) })); }

  // People with a role in one scope. The app decides who may call this (e.g. tree managers).
  listMembers(scope = '*') { return run(this.env, async () => ({ members: await store.listMembers(this.env, this.app, scope) })); }

  // Invite by email before the person ever signs in: { email, name?, scope, role, by }.
  // by = the inviting user's id. Adds them to the Access group so they can sign in.
  invite(input = {}) {
    return run(this.env, async () => {
      const r = await store.invite(this.env, { ...input, app: this.app });
      return { ...r, ...(r.created ? await afterAccessChange(this.env) : {}) };
    });
  }

  setRole({ userId, scope = '*', role, by = null } = {}) {
    return run(this.env, () => store.setGrant(this.env, { app: this.app, scope, kind: 'user', principal: userId, role, by }).then((grant) => ({ grant })));
  }

  removeRole({ userId, scope = '*', by = null } = {}) {
    return run(this.env, () => store.removeGrant(this.env, { app: this.app, scope, kind: 'user', principal: userId, by }));
  }

  // Remove a person from this app only (roles and this app's devices). Collar keeps them
  // for other apps; Kennel's People tab removes someone everywhere.
  removeFromApp({ userId, by = null } = {}) {
    return run(this.env, () => store.removeUser(this.env, userId, { app: this.app, by }));
  }

  // Phone apps: the signed-in web app asks for a token (shown once, e.g. as a QR code).
  issueDeviceToken({ userId, label = '' } = {}) {
    return run(this.env, async () => ({ device: await devices.issueDevice(this.env, this.app, userId, label) }));
  }

  // Bearer token from the phone -> { user } or { user: null }. Tokens only open their own app.
  verifyDeviceToken(token) {
    return run(this.env, async () => ({ user: await devices.verifyDevice(this.env, this.app, token) }));
  }

  listDevices(userId) { return run(this.env, async () => ({ devices: await devices.listDevices(this.env, { app: this.app, userId }) })); }

  revokeDevice({ id, userId } = {}) { return run(this.env, () => devices.revokeDevice(this.env, id, { app: this.app, userId })); }

  // The owner's own phones, for apps with an ownerToken in apps.js (packages/kit/owner-devices.js).
  ownerDevices() { return run(this.env, async () => ({ devices: await devices.listOwnerDevices(this.env, this.app) })); }
  issueOwnerDevice({ label = '' } = {}) { return run(this.env, async () => ({ device: await devices.issueOwnerDevice(this.env, this.app, label) })); }
  revokeOwnerDevice({ id } = {}) { return run(this.env, () => devices.revokeOwnerDevice(this.env, this.app, id)); }
  adoptOwnerDevice(input = {}) { return run(this.env, async () => ({ device: await devices.adoptOwnerDevice(this.env, this.app, input) })); }
}

export class CollarAdmin extends WorkerEntrypoint {
  apps() { return run(this.env, async () => ({ apps: APPS })); }
  listUsers() { return run(this.env, async () => ({ users: await store.listUsers(this.env) })); }
  listGroups() { return run(this.env, async () => ({ groups: await store.listGroups(this.env) })); }

  // { email, name?, app, scope?, role, by? }
  invite(input = {}) {
    return run(this.env, async () => {
      const r = await store.invite(this.env, input);
      return { ...r, ...(r.created ? await afterAccessChange(this.env) : {}) };
    });
  }

  // { app, scope?, kind: 'user'|'group', principal, role, by? }
  setGrant(input = {}) { return run(this.env, async () => ({ grant: await store.setGrant(this.env, input) })); }
  removeGrant(input = {}) { return run(this.env, () => store.removeGrant(this.env, input)); }

  setStatus({ userId, status, by = null } = {}) {
    return run(this.env, async () => {
      const user = await store.setStatus(this.env, userId, status, by);
      return { user, ...(await afterAccessChange(this.env, status === 'paused' ? user.email : null)) };
    });
  }

  // Remove everywhere: roles, groups, devices, Access group entry, sessions and seat.
  removeUser({ userId, by = null } = {}) {
    return run(this.env, async () => {
      const r = await store.removeUser(this.env, userId, { by });
      return { ...r, ...(await afterAccessChange(this.env, r.user.email)) };
    });
  }

  createGroup({ name, by = null } = {}) { return run(this.env, async () => ({ group: await store.createGroup(this.env, name, by) })); }
  setGroupMembers({ groupId, userIds, by = null } = {}) { return run(this.env, async () => ({ group: await store.setGroupMembers(this.env, groupId, userIds, by) })); }

  listDevices(userId = null) { return run(this.env, async () => ({ devices: await devices.listDevices(this.env, { userId }) })); }
  revokeDevice({ id, by = null } = {}) { return run(this.env, () => devices.revokeDevice(this.env, id, { by })); }

  auditLog(limit = 100) { return run(this.env, async () => ({ entries: await store.auditLog(this.env, limit) })); }

  // Push the full invited/active list to the Access group now (the People tab's "Sync" button).
  syncAccess() { return run(this.env, async () => ({ access: await syncAccessGroup(this.env) })); }

  // For Kennel Health: database reachable and Access sync set up.
  health() {
    return run(this.env, async () => ({
      db: 'ok',
      accessSync: !!(this.env.CF_API_TOKEN && this.env.CF_ACCOUNT_ID && this.env.ACCESS_GROUP_ID),
      owner: !!this.env.OWNER_EMAIL,
    }));
  }
}

// No public address; if a route is ever added by mistake, answer nothing useful.
export default {
  fetch() { return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } }); },
};
