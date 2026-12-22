# Collar

People, groups and roles for Adrian's apps. Cloudflare Access signs people in (Entra, one-time
email codes, Google, Apple); Collar says who they are and what they may do in each app.
Design: https://claude.ai/artifact/8A7ouP8da9Vs3xv2iFeghP

This folder is the live source: Cloudflare builds and deploys it from `main`. The old `collar`
repository is no longer used.

Collar has **no public address**: no routes, `workers_dev` and preview URLs off. Other Workers
reach it only through service bindings. Runs on Workers Free with its own D1 (`collar`).

## Entrypoints

| Entrypoint | Who binds it | What it can do |
| --- | --- | --- |
| `CollarApp` | each app (Pedigree, Dogear, ...) with `props: { app: "<id>" }` | its own app only: `whoami`, `membership`, `listMembers`, `invite`, `setRole`, `removeRole`, `removeFromApp`, device tokens, and the owner's phones for Dogear and Schnauzer (`ownerToken` in `src/apps.js`) |
| `CollarAdmin` | Kennel only (People tab) | everyone and every app: users, groups, grants, pause, remove everywhere, devices, audit log, Access sync, health |
| `CollarGuard` | any app (`GUARD` binding) | `flags()`: which heavy features Kennel's cost guard has paused. Kennel decides and writes `guard:flags` in the shared KV store; Collar only reads it (`src/guard.js`) |

Every `CollarApp` and `CollarAdmin` method returns `{ ok: true, ... }` or `{ ok: false, status, code, error }`.

```jsonc
// app wrangler.jsonc
"services": [
  { "binding": "COLLAR", "service": "collar", "entrypoint": "CollarApp", "props": { "app": "pedigree" } }
]
```

### In an app

```js
import { verifyAccessUser, signinReason } from './lib/access.js'; // kit access.js with verifyAccessUser
import { collarUser, collarRole } from './lib/collar.js';         // packages/kit/collar.js

const email = await verifyAccessUser(request, env);
if (!email) return error(401, 'signin', `Sign in first (${signinReason(request, env, { anyEmail: true })})`);
const user = await collarUser(env, email); // cached 60 s; null = not invited or paused
if (!user) return error(403, 'not_invited', 'Ask Adrian for an invite');
const role = collarRole(user, treeId, ['viewer', 'member', 'editor', 'reviewer', 'manager']);
```

`whoami(email)` answers `{ userId, email, name, status, owner, admin, scopes: { '<scope>': role } }`.
`scopes['*']` is an app-wide role; `admin` is true for the owner and for app admins. The app
keeps its own extra rules (Pedigree's living-people privacy, a person's own record) and
decides which of its roles may invite.

Phone apps: the signed-in web app calls `issueDeviceToken({ userId, label })` and shows the
`cl1_...` token once (QR code). The phone sends it as a bearer token to the app's
`/api/app/*` (Access Bypass), and the app calls `verifyDeviceToken(token)`. A token opens only
the app that issued it. Pausing or removing a person deletes all their tokens.

Anonymous share links (Dogear share/list, Park boards, Bone) stay capability links and never
touch Collar.

## Roles

`src/apps.js` lists each app and its roles, lowest first. Collar stores role strings per app
and scope (`'*'` = the whole app), for a person or a group. The highest applicable role wins.
`admin` at scope `'*'` is the app admin. `OWNER_EMAIL` is created on first use and is admin
of every app; it can't be paused or removed.

## Access setup (one time)

1. Zero Trust > Access > Access groups: create **collar-members** (any one email rule). Copy its ID.
2. Each multi-user app's Access application policy: Include > Access group > collar-members
   (keep your own login rule too). Turn on One-time PIN, Google and Apple under Settings >
   Authentication, and allow them on the app.
3. API token (My Profile > API Tokens > Create custom token): Account > **Access: Organizations,
   Identity Providers, and Groups > Edit**, restricted to your account, 1-year expiry.
4. Collar Worker secrets: `OWNER_EMAIL`, `CF_API_TOKEN`, `CF_ACCOUNT_ID`, `ACCESS_GROUP_ID`.

Without step 3/4 Collar still works; Access then needs invited emails added by hand, and
`invite` answers include `access: { ok: false, code: 'not_set_up' }`.

When someone is invited, Collar puts every invited or active email into the group. When
someone is paused or removed it also ends their Access sessions (`revoke_user`) and frees their
seat (best effort; the answer says `revoke` and `seat` results).

## Free plan budget

`whoami` is two indexed lookups plus a once-an-hour `seen_at` write, and apps cache it for 60
seconds, so even a busy day stays far below 100k of the account's 5M daily D1 reads. No cron.
Service binding calls cost nothing extra; with the cache an app makes at most one Collar call
per person per minute.

## Develop

```sh
npm test        # node:test over node:sqlite (packages/testing/d1.js), nothing to install
npm run check   # wrangler deploy --dry-run
```

Workers Builds deploys `main` from this folder (settings: the repository's README).
