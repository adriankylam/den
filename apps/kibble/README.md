# Kibble

Small games in one app, with a switch at the top to move between them. Live at **[kibble.adrianlam.com](https://kibble.adrianlam.com)**.

- **Fetch** (`/`): guess the day's five-letter word in six tries, plus Practice and Past days, stats, streaks, a share grid, hard mode and high contrast. Was Five Letters.
- **Letters** (`/letters/`): make words from seven letters on a wheel, always using the middle one. A daily wheel plus practice wheels; ranks from Pup to Top dog.
- **Sudoku** (`/sudoku/`): easy, medium and hard boards, saved as you go.
- **Nonograms** (`/nonograms/`): over 220 picture puzzles in themed chapters that show in colour once solved, a hard daily grid (15×15 on weekdays, 20×20 at weekends) and random grids up to 25×25. Every grid can be solved by logic alone. Settings for mistakes (off, shown, or 3 lives), auto-cross, per-number greying, highlights, fill colour and left-handed tools; a Progress screen with a calendar of past dailies; a guided tutorial at `#learn`; up to 3 stars per picture (no hints, no mistakes), a Gallery of solved pictures that replays each reveal, 17 achievements; random grids of any size from 5 to 30 a side (`#random/12x8`); and a puzzle maker (`#make`) that checks a drawing has one answer, can start from a photo, and shares puzzles as links (`#x/<code>`, the puzzle is in the link; nothing is uploaded).
- **Mines** (`/minesweeper/`): minesweeper in three sizes, with a *No guessing* mode (on by default).
- **Solitaire** (`/solitaire/`): Klondike, Spider and FreeCell, with undo, hints and stats for each.
- **Mahjong** (`/mahjong/`): mahjong solitaire with 39 layouts in five groups (Classic, Kibble, Animals, Shapes, Places) plus a random layout maker you can share by link. Easy, Standard and Expert modes; deals that can always be cleared, or fully random ones; a daily challenge with seven challenge types, streaks, a calendar and best scores; a short tutorial; three tile sets, tile colours, board colours and patterns; zen mode, pause, pinch zoom, keyboard play, sounds and music, and stats for every layout.
- **2048** (`/2048/`): slide and merge tiles to reach 2048.

**Sync across devices**: Options in any game, *All games*, *Sync across devices*. Turning it on gives a code (`XXXX-XXXX-XXXX-XXXX`) or link to enter on your other devices; after that your games, stats and settings follow you. No account: saves are encrypted in the browser with a key made from the code, so the server only stores data it can't read. The theme stays per device.

Add `?solo` to any game's address to show just the game, with no header (for example `/nonograms/?solo`). The whole app installs to the home screen as one app and works offline.

## Run it locally

Plain HTML, CSS and JavaScript, with nothing to install. The one build step, `npm run web`, copies the shared template in from `packages/web` and runs before every deploy.

```sh
npm run dev        # wrangler dev: static files with their _headers, plus the /api Worker
npx wrangler dev   # or run it the way Cloudflare does
```

Then open http://localhost:8000.

| Path | What it is |
| --- | --- |
| `public/index.html`, `css/`, `js/` | Fetch |
| `public/<game>/` | Each other game, with its rules in their own file (for example `mines.js`, `cards.js`, `nonogram.js`) and the page code in `app.js` |
| `public/common/` | The Kibble header and game switch, the shared game title row (`game-head.*.css`), `?solo` and service worker registration |
| `public/shared/` | The shared mini-apps template (see below), put there by `npm run web` and never committed |
| `public/common/sync.*.js` | Sync across devices: change times for every save, merging, encryption and the sync panel |
| `src/` | The Worker, which only runs for `/api/*`: `worker.js` (route table), `routes/progress.js` (sync store) |
| `migrations/` | D1 schema for the sync store |
| `public/sw.js`, `public/_headers` | Offline cache, and cache rules (versioned files for a year, pages always rechecked) |
| `tools/` | Builders for the Nonogram chapters and pools and the Letters word lists (see `tools/README.md`) |
| `tests/` | Unit tests for the game rules, the sync merge and encryption, and the API (against SQLite) |

New games use the shared title row in `public/common/game-head.*.css`: title and icons (help, stats, settings) on the first row, mode and *New game* on the second.

**Changing a file.** CSS, JS, icons and the manifest have a version in their name or path (`app.v4.js`, `assets/1.1.0/`). Give a changed file the next version, update its references in the pages, `sw.js` and `_headers`, and bump `VERSION` in `sw.js`.

**Saved games** stay under the keys each game always used: `fiveletters:*` (Fetch), `2048:*`, `sudoku`, `letters:*`, `nonograms:*` (stars, achievements and made puzzles in `nonograms:stars`, `nonograms:awards` and `nonograms:made`), `mines:*`, `solitaire:*`, `mahjong:*`, and `mini:theme` for the theme. Sync keeps its own state in `kibble:sync` (the code and revision) and `kibble:sync:times` (when each key last changed). Games keep using `localStorage` as before; sync notices changes on its own.

## Tests

```sh
npm test
npm install --no-save playwright-core
npm run smoke      # every game in headless Chrome
```

The smoke test opens every game in headless Chrome (desktop and phone, light and dark) and fails on any console error; `smoke-extra.mjs` checks the header, `?solo`, and plays a quick round of Mines, Nonograms, Letters, Solitaire and Mahjong by touch. Set `CHROME` if Chrome isn't in the usual place. GitHub Actions runs both on every push (`.github/workflows/test.yml`).

## Deploy

The Cloudflare Worker `kibble` (`wrangler.jsonc`): static assets from `public/`, plus `src/worker.js` for `/api/*` only. Workers Builds deploys it from `apps/kibble` on every push to `main`; a merge is live in a minute or two. There is no workers.dev address and no preview URLs. Workers Builds doesn't build other branches, so CI runs `npx wrangler deploy --dry-run`.

**Database.** D1 database `kibble-sync`, bound as `DB`. The Worker creates its tables and triggers on first use (the same SQL as `migrations/`), so a deploy needs no manual step. For later schema changes, add a file to `migrations/` and apply it with `npx wrangler d1 migrations apply DB --remote` (or set the Workers Builds deploy command to `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`). Rate limits (`READ_LIMIT`, `WRITE_LIMIT`, `CREATE_LIMIT`) need no setup. There is no cron (the account's 5 free cron slots are all used): saves no device has changed for 180 days are deleted when a new sync code is made, and a `totals` row keeps the number of saves so the 1,000-save check reads one row.

## API

| Endpoint | What it does |
| --- | --- |
| `GET /api/v1/progress/:id[?rev=N]` | An encrypted save: `{"rev": 3, "iv": "…", "ct": "…", "updated": "2026-12-11T06:30:00.000Z"}`, or `{"rev": 3, "same": true}` if it is still at rev N |
| `PUT /api/v1/progress/:id` | Save `{"rev", "iv", "ct"}`. `rev: 0` creates; otherwise `rev` must be current or the answer is 409 `{"code": "conflict", "rev": 4}` |
| `DELETE /api/v1/progress/:id` | Delete a save |

`:id` is 43 base64url characters derived from the sync code in the browser; the server stores only its SHA-256. Writes need Kibble's own `Origin`. Errors are `{"error": "sentence", "code": "slug"}` and every response is `Cache-Control: no-store`. Limits: 120 reads, 30 writes and 5 new codes a minute per IP; 400,000 characters per save; 1,000 saves in all.

## Secrets

None. The sync store needs no keys, and the encryption key never leaves the browser.

## Shared look

The site bar, `?` shortcuts dialog, theme toggle and colours come from Adrian's shared mini-apps template ([mini-apps-shared](https://github.com/adriankylam/mini-apps-shared), private). `public/shared/` comes from `packages/web`, with the template version in the file names. From template 1.2.0 the stylesheet and the app switcher load live from [adrianlam.com](https://github.com/adriankylam/adrianlam.com) and only the script is copied. The icons in `public/icons/` are the adrianlam.com dog with Kibble's badge, made by the template's icon generator. Apps carry no GitHub links; credits go in the `?` dialog.

## Credits and licence

Fetch and the new games are MIT (`LICENSE`). 2048 and Sudoku keep the licences from their original repos, in `licenses/`, along with the SCOWL word list notice for Letters. The video game Nonogram chapters are our own art; the open source games that inspired them are credited in `licenses/nonogram-games.txt` (the Block world pictures are CC BY-SA 3.0). Mahjong's tile faces and layouts are our own; the game was inspired by [Mah](https://github.com/ffalt/mah) (MIT), with nothing copied.
