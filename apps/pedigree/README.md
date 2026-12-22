# Pedigree

A family tree for the whole family: everything webtrees does, in the shared style, on the
Cloudflare free plan. Import the current tree from webtrees (GEDCOM, with pictures), invite
family with their own roles, and keep living relatives private.

- **People and families**: person pages with facts, family, pictures, sources, notes, comments
  and history; family, source, repository, note and media pages; places by country, state and
  town; search (names, years, places, "sounds like").
- **Charts**: ancestors, descendants, hourglass, fan, interactive family tree, timeline and
  "how are we related?", with zoom, print and SVG download.
- **Calendar, statistics, map and reports**: birthdays and anniversaries, "a year in history",
  surnames and names, lifespans, an OpenStreetMap map of every place with coordinates, and
  printable individual, family, ancestor and descendant reports.
- **Editing**: names, facts, relatives, partners, pictures, citations, notes, sources and
  restrictions, raw GEDCOM for anything else, merging duplicates, data checks.
- **Many people**: roles (viewer, family member, editor, reviewer, manager) per tree, kept in
  [Collar](https://github.com/adriankylam/collar). Each person can be linked to their own
  entry; family members see living relatives within a number of steps of themselves. Editors'
  changes wait in a review queue unless they are trusted. Every change can be undone.
- **Notifications**: in the app, and as push notifications on phones and computers.
- **Import and export**: GEDCOM 5.5.1 (UTF-8, UTF-16, ANSI) and ZIP with media, both ways.
- **iPhone app**: `ios/` (links with a QR code from My account).

## Privacy

Anyone with no recorded death who was born in the last 110 years (or has no dates) counts as
living. The Worker only ever sends a person what their role lets them see: living people
become "Private" boxes for viewers (or disappear, a tree setting), "managers only" records are
hidden from everyone else, and the browser's offline copy holds only what was sent.
Tree data never goes in this repository.

## Layout

| Path | What |
| --- | --- |
| `src/worker.js` | Access sign-in, Collar, phone tokens, rate limit, write guard |
| `src/roles.js` | roles from Collar plus Pedigree's own extras (person, steps, trusted) |
| `src/privacy.js`, `src/graph.js` | who sees what; the cached family graph |
| `src/api.js`, `src/changes.js`, `src/people.js`, `src/media.js` | the API |
| `public/assets/` | the web app (no build step) |
| `tests/` | `npm test` (node:test on node:sqlite; `tests/fake-collar.js` stands in for Collar) |

## Try it locally

```sh
npm test
npm run dev              # http://localhost:8787, signed in as owner@example.com
```

## Setup (Adrian)

1. D1 database `pedigree`: put its id in `wrangler.jsonc`.
2. R2 bucket `pedigree-files` (pictures and documents).
3. Rate limit namespace 4701 is in `wrangler.jsonc`.
4. Worker `pedigree` from this folder with Workers Builds (settings: the repository's README), custom domain
   `pedigree.adrianlam.com`.
5. Cloudflare Access application for the domain: your own login plus the `collar-members`
   group, One-time PIN (and Google/Apple) allowed. Bypass `/api/app/*` (the iPhone app uses
   its own device tokens).
6. Secrets: `ACCESS_TEAM`, `ACCESS_AUD`, `ALLOWED_EMAIL` (you, the owner).
7. Collar must be deployed first (the `COLLAR` service binding). Invited people's emails go
   into the Access group by hand (Collar has no Cloudflare API token).
