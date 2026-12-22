# Den

Adrian's apps in one repository. Each app is still its own Cloudflare Worker with its own data;
only the code lives together, so shared code exists once and a change to it is tested against
every app here.

| Folder | What it holds |
| --- | --- |
| `apps/<name>/` | One app: its Worker, tests, `wrangler.jsonc` and README |
| `packages/kit/` | Server code shared by the apps |
| `packages/testing/` | Test helpers: a D1 stand-in and a `cloudflare:workers` shim |

This is a trial with one app, Collar. The other apps are still in their own repositories.

## Work on it

```sh
npm test                 # every app's tests
npm test -- collar       # one app
npm run check            # a trial build of every app (wrangler deploy --dry-run)
```

An app imports shared code by relative path, for example `../../../packages/kit/http.js`, and
wrangler bundles it. There is nothing to install and nothing to copy.

## Deploy

Workers Builds deploys each app from `main`. Per app (Settings > Builds):

| Setting | Value |
| --- | --- |
| Root directory | `apps/<name>` |
| Deploy command | `npx wrangler deploy` |
| Build watch paths, include | `apps/<name>/*`, `packages/*` |

## Shared code during the trial

`packages/` holds copies of files from the private `mini-apps-shared` repository, which stays the
master while other apps sync from it. `packages/sources.json` lists where each came from. With
both repositories checked out side by side, this reports any that differ:

```sh
node tools/kit-diff.mjs ../mini-apps-shared
```
