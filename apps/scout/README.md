# Scout

A wiki of good handbooks, easy to read and search, in the spirit of BookStack: **shelves** hold **books**, books hold **chapters** and **pages**. Live at **[scout.adrianlam.com](https://scout.adrianlam.com)**.

It starts with the [18F Guides](https://github.com/18F/guides) (public domain), rebuilt as ten books on the "18F Guides" shelf: accessibility, content, UX, design methods, product, engineering, agile, de-risking and engineering hiring, 245 pages in all. They are normal editable books now, with 18F's credit kept on each one. Old `/18f/...` addresses redirect to the new pages. Scout is not affiliated with or endorsed by 18F.

Reading is public for public books and needs no JavaScript. Signing in (Cloudflare Access) lets Adrian write: new books are **private** until he makes them public.

## What it does

- Rich text editor and a Markdown editor with preview, autosaved drafts, paste and drop of images, a `/` menu, callouts, tables, code and **checklists** (ticks are kept apart from the page, so ticking makes no revision).
- **Revisions** for every save, a word-by-word compare, and restore. Saving over someone else's newer revision is refused.
- **Tags** with values, page **templates**, attachments, favourites, recently viewed, a recycle bin kept 30 days, drag-to-sort and move/copy.
- **Search** with BookStack-style filters: `"exact words"`, `-not`, `[tag]`, `[tag=value]`, `{in:book}`, `{type:page}`, `{updated:week}`, `{is:favourite}`.
- **Exports**: a page as HTML, Markdown or text; a book as print/PDF, EPUB, or a zip of HTML or Markdown files.
- **Imports**: Markdown folders, Obsidian, Notion exports and BookStack's portable zips.
- **Reading settings** (text size, width, font, line spacing, focus mode), **offline** reading of chosen books, and Sketchbook-style book covers.
- `ScoutClip`, a private RPC entrypoint other Workers call through a service binding (`clip({ url, title, text, note })`) to drop a web page into the private Inbox book. Dogear's share button uses it.

## How it is built

| Path | What it is |
| --- | --- |
| `src/worker.js` | Routes: reading pages, `/edit/*` editor pages, `/api/edit/*` (signed in), `/api/search`, files, exports; `ScoutClip` |
| `src/library.js` | `Library`, one SQLite-backed Durable Object holding everything: shelves, books, chapters, pages, revisions, tags, files list, FTS5 search |
| `src/render.js`, `src/render-edit.js` | The HTML for every page |
| `src/html.js` | The HTML sanitiser (allowlist), headings and plain text |
| `src/client/` | Browser scripts and `wiki.css`; `tools/build.js` hashes them into `public/assets/` |
| `src/covers.js`, `src/icons.js` | Book covers (Sketchbook style) and icons |
| `tools/seed.js` | Turns `content/18f/` into the wiki seed (`public/seed/18f.<hash>.json`), imported once into an empty library |
| `sources/18f/import.cjs` | Refreshes `content/18f/` from 18F's repo (only needed to re-seed) |

Uploaded images and attachments live in the R2 bucket `scout-files`. No D1 database is used. Kennel backs the library up each week (both a restorable copy and a readable zip of HTML and Markdown).

## Run it locally

```sh
node tools/build.js                 # after changing src/client/ or content/
echo DEV_OWNER=1 > .dev.vars        # optional: be the signed-in owner locally (never set on Cloudflare)
npm run dev                         # http://localhost:8787 (wrangler dev without the AI binding)
```

## Tests

```sh
node tools/build.js --check         # built files match src/ and content/
npm test                            # Library tests over node:sqlite
npm install --no-save playwright-core
npm run smoke                       # the wiki in headless Chrome, on wrangler dev
```

## Deploy

The Cloudflare Worker `scout`, deployed by Workers Builds from `apps/scout` on every push to `main` (the built files are committed; the deploy only copies in the shared template). There is no workers.dev address and no preview URLs.

One-time setup in Cloudflare: the R2 bucket `scout-files`; an Access application covering `scout.adrianlam.com/edit` and `scout.adrianlam.com/api/edit`; and the Worker secrets `ACCESS_TEAM`, `ACCESS_AUD` (that Access app's audience tag) and `ALLOWED_EMAIL`.

## Shared look

The site bar, `?` shortcuts dialog, theme toggle and colours come from Adrian's shared mini-apps template ([mini-apps-shared](https://github.com/adriankylam/mini-apps-shared), private). `public/shared/` is put there by `npm run web`, from `packages/web`, with the template version in the file names. From template 1.2.0 the stylesheet and the app switcher load live from [adrianlam.com](https://github.com/adriankylam/adrianlam.com) and only the script is copied. The app icons are in `public/icons/`. Apps carry no GitHub links; credits go in the `?` dialog and the page footer.

## Credits and licence

Code (`tools/`, `src/`, `sources/` and the page templates) is MIT. Guide text keeps its source's licence: the 18F Guides are public domain in the US and dedicated to the public domain worldwide under CC0. See `LICENSE`.
