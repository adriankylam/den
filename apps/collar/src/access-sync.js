// Keeps Cloudflare Access in step with Collar, so only invited people even reach a sign-in:
//   - the Access group (ACCESS_GROUP_ID) lists every invited or active email;
//   - removing or pausing someone also ends their Access sessions and frees their seat.
// Each multi-user app's Access policy includes that group (see README, Access setup).
//
// Settings (Worker secrets): CF_API_TOKEN (Account > Access: Organizations, Identity
// Providers, and Groups > Edit), CF_ACCOUNT_ID, ACCESS_GROUP_ID. Optional ACCESS_GROUP_NAME
// (default "collar-members"). Without them every call answers { ok: false, code: 'not_set_up' }
// and Collar still works; Access then needs the emails added by hand.

import { accessEmails } from './store.js';

const API = 'https://api.cloudflare.com/client/v4';

function settings(env) {
  return {
    token: String(env.CF_API_TOKEN || '').trim(),
    account: String(env.CF_ACCOUNT_ID || '').trim(),
    group: String(env.ACCESS_GROUP_ID || '').trim(),
    name: String(env.ACCESS_GROUP_NAME || 'collar-members').trim(),
  };
}

async function cf(env, fetchFn, method, path, body) {
  const { token } = settings(env);
  const res = await fetchFn(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok || (data && data.success === false)) {
    const msg = data && data.errors && data.errors[0] ? data.errors[0].message : `HTTP ${res.status}`;
    return { ok: false, code: res.status === 403 || res.status === 401 ? 'token_rejected' : 'api_error', error: msg };
  }
  return { ok: true, data };
}

export async function syncAccessGroup(env, { fetchFn = fetch } = {}) {
  const s = settings(env);
  if (!s.token || !s.account || !s.group) return { ok: false, code: 'not_set_up', error: 'CF_API_TOKEN, CF_ACCOUNT_ID and ACCESS_GROUP_ID are not all set' };
  const emails = await accessEmails(env);
  // Access refuses a group with no rules, and Collar always has the owner, so include >= 1.
  const r = await cf(env, fetchFn, 'PUT', `/accounts/${s.account}/access/groups/${s.group}`, {
    name: s.name,
    include: emails.map((email) => ({ email: { email } })),
    exclude: [],
    require: [],
  });
  return r.ok ? { ok: true, count: emails.length } : r;
}

// End someone's Access sessions (all apps) and free their seat. Best effort: both are
// reported, neither throws.
export async function signOutEverywhere(env, email, { fetchFn = fetch } = {}) {
  const s = settings(env);
  if (!s.token || !s.account) return { ok: false, code: 'not_set_up' };
  const revoke = await cf(env, fetchFn, 'POST', `/accounts/${s.account}/access/organizations/revoke_user`, { email });
  let seat = { ok: false, code: 'no_seat' };
  const users = await cf(env, fetchFn, 'GET', `/accounts/${s.account}/access/users?email=${encodeURIComponent(email)}`);
  const match = users.ok && Array.isArray(users.data?.result) ? users.data.result.find((u) => String(u.email).toLowerCase() === email) : null;
  if (match && match.seat_uid) {
    seat = await cf(env, fetchFn, 'PATCH', `/accounts/${s.account}/access/seats`, [{ seat_uid: match.seat_uid, access_seat: false, gateway_seat: false }]);
  }
  return { ok: revoke.ok, revoke: revoke.ok ? 'done' : revoke.code, seat: seat.ok ? 'freed' : seat.code };
}
