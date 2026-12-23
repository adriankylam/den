# Den

Adrian's apps in one repository. Each app is still its own Cloudflare Worker with its own data;
only the code lives together, so shared code exists once and a change to it is tested against
every app here.

| Folder | What it holds |
| --- | --- |
| `apps/<name>/` | One app: its Worker, tests, `wrangler.jsonc` and README |
| `packages/kit/` | Server code shared by the apps |
| `packages/web/` | Browser files shared by the apps, copied into an app's `public/` when it deploys |
| `packages/checks/` | The shared look and setup checks |
| `packages/testing/` | Test helpers: a D1 stand-in, a `cloudflare:workers` shim, and the local server and browser steps the smoke tests share |
| `ios/` | Swift shared by the iPhone apps: the link code and its Keychain, the pairing screen, and the web view's files. Kept out of `packages/` so a change here does not redeploy every site |

Collar, Stash, Howl, Pedigree, Satchel, Schnauzer, Dogear, Tricks, Scout, Latchkey and Kibble are here. `dogear-tasks` is the part of Dogear that other apps
call (tasks and reminders), a Worker without a web address. The other apps are still in their own repositories.

## Work on it

```sh
npm test                 # every app's tests
npm test -- collar       # one app
npm run check            # a trial build of every app (wrangler deploy --dry-run)
npm run smoke            # every app in headless Chrome (needs: npm install --no-save --no-package-lock playwright-core@1)
```

An app imports shared code by relative path, for example `../../../packages/kit/http.js`, and
wrangler bundles it. Each app has its own `package-lock.json`, and `npm test` installs from it the first
time. It pins `wrangler`, the tool that deploys, so a deploy never picks up a new version by itself:
Dependabot proposes updates monthly.

Files a page loads (`packages/web/public`) have to sit in the app's own `public/`, so the app's
`wrangler.jsonc` copies them in before each deploy (`npm run web`); they are never committed there.

## Deploy

Workers Builds deploys each app from `main`. Per app (Settings > Builds):

| Setting | Value |
| --- | --- |
| Root directory | `apps/<name>` |
| Deploy command | `npx wrangler deploy` |
| Build watch paths, include | `apps/<name>/*`, `packages/*` (`dogear-tasks` also watches Dogear: see its README) |
| Previews Base tab: Builds for Preview branches | Off (GitHub runs the tests and trial builds) |

`main` only takes a pull request whose `test` check passed (Settings > Rules).

## Shared code during the move

`packages/` holds copies of files from the private `mini-apps-shared` repository, which stays the
master while other apps sync from it. `packages/sources.json` lists where each came from. With
both repositories checked out side by side, this reports any that differ:

```sh
node tools/kit-diff.mjs ../mini-apps-shared
```
