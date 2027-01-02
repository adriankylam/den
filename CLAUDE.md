# Den: notes for Claude

If your change makes a line here wrong, fix it in the same PR. If the code and this file disagree, trust the code. Keep it short.

Adrian's apps in one repo: each `apps/<name>` is its own Cloudflare Worker with its own data. Plain
JavaScript (ES modules), no TypeScript, no framework, no formatter or linter. Read `README.md` for the
layout and the app's own `README.md` before changing an app. This file is what those don't make obvious.

- **Edit apps only here.** The old one-app repos (dogear, satchel, howl...) are archived. Not in den:
  kennel, paws, park, adrianlam.com, truffle, doodle, mini-apps-shared.
- **This repo is public.** No secrets, personal data, real names of invited people or private addresses,
  in code, tests, screenshots or PR text. Secrets are set in the Cloudflare dashboard.
- **Merging to `main` deploys** to production within minutes. There is no staging.

## Commands

From the root. Name apps to keep it quick; with no names they run for all 12.

```sh
npm test -- stash             # unit and API tests; installs the app's packages the first time
npm run check -- stash        # style and setup checks, then a trial build. No sign-in needed
npm install --no-save --no-package-lock playwright-core@1   # once, for smoke
CHROME=/path/to/chrome npm run smoke -- stash               # the real page in headless Chrome
```

One test file, from `apps/<name>` (most apps need the shim; Kibble and Latchkey don't):
`node --import ../../packages/testing/cf-shim.mjs --test --no-warnings tests/api.test.js`

- Try an app with made-up data: `npm run serve` in Dogear (`HUB=1` for Home, Feeds and Shopping), Howl,
  Satchel, Schnauzer; `npm run dev` in Pedigree and Stash (`DEMO=1`). `SHOTS=dir` with smoke saves pictures in
  the apps whose smoke test uses `packages/testing/smoke.mjs`.
- Changed `packages/`? Test every app. Changed Dogear's `src/`? Test `dogear-tasks` too: it imports it.
- Swift only builds on GitHub's Macs, so let the PR's iPhone build check it.

## Code style

- 2 spaces, single quotes, semicolons, trailing commas. Long lines are fine; don't reflow code you aren't changing.
- Small files by topic. Each starts with a comment saying what it is for; comments explain why, in plain sentences.
- No new npm packages without a strong reason: most apps have none besides `wrangler`. Use the platform
  (WebCrypto, `Intl`, `node:test`) and `packages/kit`.
- Words people see are plain Australian English, sentence case, and say what to do next.
- Dates are `YYYY-MM-DD` in `Australia/Melbourne`, never UTC's "today". Money (Stash) is whole cents.

### Worker

- Import shared code by relative path: `../../../packages/kit/http.js`. Look there before writing a helper:
  `http` (router, json, error), `access` (sign-in), `web` (`ownPage`, `limited`), `net` (`safeFetch`),
  `collar` (roles), `guard` (cost pauses), `push`, `notify`.
- Errors are `error(status, 'snake_code', 'Readable message')`, giving `{ error, code }`. Routes are under `/api/v1/`.
- Order in `worker.js`: who is it (Access), write guard (same origin plus the app's `x-<app>: 1` header),
  rate limit, `ensureSchema`, then the API. Sign-in fails closed; the cost guard fails open.
  `DEV_EMAIL` works on localhost only.
- Where a token is the sign-in (Access bypassed), call `limitedByAddress` before looking the token up.
- An address that a person or another site supplied goes through `safeFetch`, not plain `fetch`.
- Other Workers call in through named `WorkerEntrypoint` classes whose methods return `{ ok: true, ... }` or
  `{ ok: false, code, error }`.

### Database (D1)

- Migrations are the `MIGRATIONS` array in `src/db.js`, applied by the Worker on first use. Only append. Never edit
  an old one, and never drop what running code reads. (Kibble also has `migrations/`, see its README; Latchkey makes its table itself.)
- The daily read limit is shared by every app on the account, and going over takes them all down. Every query uses an
  index; no `COUNT(*)` or scans per request. Totals are small tables kept by triggers.

### Pages

- `public/assets` is served as it is, with no build step, except Scout (below).
- Build elements with the app's own helpers (`h`, `esc`, `$`, `toast`, menus, dialogs; mostly in `ui.js`). `h` differs: in Dogear, Pedigree
  and Stash it takes an HTML string, so escape every value with `esc`; in Satchel it is `h(tag, attrs, ...children)`.
- The CSP is strict: no inline scripts, `<style>` blocks or outside hosts. A new host means editing `public/_headers`, where
  `/sw.js` has its own policy. Keep `no-transform` on pages, and off `/assets/*`.
- Colours and fonts come from `var(--mini-*)`. Don't set `--mini-*`, or give `--bg`, `--text`, `--accent` and the like their own
  value: the style check fails. Accent is the shared blue.
- Don't add a header bar, a footer or GitHub links, and never analytics on Latchkey. Support light, dark and a 390px phone.
  Icons in Dogear's own buttons and menus are line icons from `ICONS` in `ui.js`, not emoji.
- Files copied in by `npm run web` (`public/shared/`, `timespent.js`, `alerts.js`, `alerts.css`) are ignored by git. Edit them in `packages/web/public`.

### Tests

`node:test` with `node:assert/strict`. `tests/helpers.js` gives `freshEnv()` (real SQL on in-memory SQLite, fake R2) and
`client(env)`, which calls the real Worker. Test through the API where you can, and name tests as the behaviour
("splits must add up and land in each category"). A bug fix comes with a test.

## Gotchas

- **Kit files have a master copy.** Everything in `packages/sources.json` comes from the private `mini-apps-shared` repo, and
  kennel, paws and park use it too. Make the same change there, or the copies drift (`tools/kit-diff.mjs` compares them).
  Comments in those files that say "don't edit an app's copy" are about the apps outside den.
- **A change in `packages/` redeploys every app**, and one in `packages/web` also starts iPhone builds.
- **Renames that aren't finished.** Satchel was Chow: its database, `x-chow` header, `COLLAR` app id and `Chow*` entrypoints keep that name.
  Schnauzer's Worker is called `sheepdog`. Changing a `name` in `wrangler.jsonc` makes a second, empty Worker.
- **Don't add `routes`** to an app that has none. Deploying replaces the Worker's domains with that list, and removes ones set in the dashboard.
- **Bindings need the other side first.** Deploy the Worker with the new entrypoint before the one that binds to it, as two PRs.
- **No circles between apps.** Howl depends on no app; `dogear-tasks` only on Howl (and never on Dogear or an app that uses it).
- **Free plan.** All 5 cron slots are used: use a Durable Object alarm, or do the work on the day's first page load. Keep
  `"crons": []` where it is. D1 databases are nearly used up: ask before creating one. CPU is 10 ms and 50 outside requests a run.
- **Rate limit `namespace_id`s are unique across all apps**, including those outside den. Each app has its own prefix (Dogear is 46xx).
- **Durable Object migrations** in `wrangler.jsonc` are append-only too.
- **A rule needs an exception?** `.github/kit-allow` or `.github/mini-style-allow` in the app's folder, with the reason.
- **New app or folder:** it needs a `package-lock.json` that pins `wrangler`, and a line in `.github/dependabot.yml`.
- **iPhone apps:** never change `LinkedApp.id` (it unlinks every phone) or lower `build-offset`.

Cached file names, per app:

| App | After changing a page file |
| --- | --- |
| Tricks | `npm run rev` in its folder renames hashed files and updates what refers to them |
| Scout | Edit `src/client/`, then `node tools/build.js` and commit the result. Don't edit `public/assets` |
| Kibble, Latchkey | New version in the file's name or path, update the pages, `sw.js`, `_headers` and tests, bump `VERSION` in `sw.js` |
| The others | Nothing. Icons are `name.vN.ext` everywhere: a changed icon gets the next number |

Dogear: one file per screen, all flat in `public/assets` (the iPhone bundle expects it), no import circles, and nothing
imports `app.js`. Don't move `quickadd.js`: `dogear-tasks` uses it.

## Pull requests

- `main` needs a PR with the `test` check green. Squash merge. Adrian decides when to merge.
- Title: the app, then what changed for a person ("Dogear calendar: fortnightly and custom repeats").
  The body says what changed, what you checked and what you couldn't.
- Update the app's README when behaviour, setup, secrets or limits change. Tell Adrian about any dashboard step.
