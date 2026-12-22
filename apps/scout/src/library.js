// The Library: one SQLite-backed Durable Object that holds the whole wiki (shelves, books,
// chapters, pages, revisions, tags, files' details, favourites, activity) with an FTS5
// search index. One object (idFromName('library')) is the single source of truth, so
// writes are serial and there are no sync conflicts. Runs on Workers Free (SQLite DOs).
//
// The Worker calls these methods over RPC and passes `who` ({ owner: true } when the
// request is signed in through Access). Without it only books marked public are visible.
import { DurableObject } from 'cloudflare:workers';
import { esc, cleanPage, slugify, plain, parse, sanitize, mapLinks } from './html.js';
import { diffHtml } from './diff.js';
import { archive, epub } from './exports.js';
import { suggestCover, suggest, SYMBOLS, stem } from '../../../packages/kit/symbols.js';

const BIN_DAYS = 30;
const MAX_REVISIONS = 200; // per page; the oldest are dropped past this (the first is kept)
const now = () => new Date().toISOString();
const J = (v, d = null) => { try { return v == null ? d : JSON.parse(v); } catch { return d; } };

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)`,
  `CREATE TABLE IF NOT EXISTS shelves (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, updated TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS books (id INTEGER PRIMARY KEY, slug TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', cover TEXT, visibility TEXT NOT NULL DEFAULT 'private', template_id INTEGER, credit TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, updated TEXT NOT NULL, deleted TEXT)`,
  `CREATE TABLE IF NOT EXISTS shelf_books (shelf_id INTEGER NOT NULL, book_id INTEGER NOT NULL, sort INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (shelf_id, book_id))`,
  `CREATE TABLE IF NOT EXISTS chapters (id INTEGER PRIMARY KEY, book_id INTEGER NOT NULL, slug TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, updated TEXT NOT NULL, deleted TEXT)`,
  `CREATE TABLE IF NOT EXISTS pages (id INTEGER PRIMARY KEY, book_id INTEGER NOT NULL, chapter_id INTEGER, slug TEXT NOT NULL, name TEXT NOT NULL, html TEXT NOT NULL DEFAULT '', markdown TEXT, editor TEXT NOT NULL DEFAULT 'wysiwyg', text TEXT NOT NULL DEFAULT '', headings TEXT NOT NULL DEFAULT '[]', template INTEGER NOT NULL DEFAULT 0, checks TEXT, revision INTEGER NOT NULL DEFAULT 0, draft TEXT, sort INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, updated TEXT NOT NULL, deleted TEXT)`,
  `CREATE INDEX IF NOT EXISTS pages_book ON pages (book_id, chapter_id, sort)`,
  `CREATE INDEX IF NOT EXISTS pages_updated ON pages (updated)`,
  `CREATE TABLE IF NOT EXISTS revisions (id INTEGER PRIMARY KEY, page_id INTEGER NOT NULL, number INTEGER NOT NULL, name TEXT NOT NULL, html TEXT NOT NULL, markdown TEXT, summary TEXT NOT NULL DEFAULT '', created TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS revisions_page ON revisions (page_id, number)`,
  `CREATE TABLE IF NOT EXISTS tags (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, item_id INTEGER NOT NULL, name TEXT NOT NULL, value TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS tags_item ON tags (kind, item_id)`,
  `CREATE INDEX IF NOT EXISTS tags_name ON tags (name, value)`,
  `CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, book_id INTEGER, page_id INTEGER, kind TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, created TEXT NOT NULL, deleted TEXT)`,
  `CREATE TABLE IF NOT EXISTS favourites (kind TEXT NOT NULL, item_id INTEGER NOT NULL, created TEXT NOT NULL, PRIMARY KEY (kind, item_id))`,
  `CREATE TABLE IF NOT EXISTS views (kind TEXT NOT NULL, item_id INTEGER NOT NULL, viewed TEXT NOT NULL, PRIMARY KEY (kind, item_id))`,
  `CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY, at TEXT NOT NULL, action TEXT NOT NULL, kind TEXT NOT NULL, item_id INTEGER, name TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS redirects (path TEXT PRIMARY KEY, target TEXT NOT NULL)`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(name, text, tags, page_id UNINDEXED, tokenize = 'porter unicode61 remove_diacritics 2')`,
];

// 18F images copied from the static assets into the files bucket (see warmAssets).
export const ASSET_STEP = 30; // ASSETS reads per call: under the free plan's 50 subrequests
export const assetKey = (url) => `assets${url}`;

// Calls warmAssets() until every 18F image is in R2 (each call is its own invocation).
export async function warmAllAssets(L) {
  const skip = [];
  for (let i = 0; i < 40; i += 1) {
    const r = await L.warmAssets({ skip });
    skip.push(...(r.missing || []));
    if (r.done) return;
  }
}

export class Library extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    for (const s of SCHEMA) this.sql.exec(s);
  }

  // ---------- small helpers ----------
  all(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  one(q, ...a) { const r = this.sql.exec(q, ...a).toArray(); return r[0] || null; }
  run(q, ...a) { return this.sql.exec(q, ...a); }
  lastId() { return this.one('SELECT last_insert_rowid() AS id').id; }
  tx(fn) { return this.ctx.storage.transactionSync(fn); }
  log(action, kind, id, name, detail = '') {
    this.run('INSERT INTO activity (at, action, kind, item_id, name, detail) VALUES (?, ?, ?, ?, ?, ?)', now(), action, kind, id ?? null, name || '', detail);
    this.run(`DELETE FROM activity WHERE id <= (SELECT id FROM activity ORDER BY id DESC LIMIT 1 OFFSET 2000)`);
  }
  getMeta(k) { const r = this.one('SELECT value FROM meta WHERE key = ?', k); return r ? r.value : null; }
  setMeta(k, v) { this.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, String(v)); }

  // Once a day, on the first write: empty the recycle bin of anything older than 30 days.
  tidy() {
    const day = now().slice(0, 10);
    if (this.getMeta('tidied') === day) return;
    this.setMeta('tidied', day);
    const cut = new Date(Date.now() - BIN_DAYS * 864e5).toISOString();
    for (const b of this.all('SELECT id FROM books WHERE deleted IS NOT NULL AND deleted < ?', cut)) this.purgeBook(b.id);
    for (const c of this.all('SELECT id FROM chapters WHERE deleted IS NOT NULL AND deleted < ?', cut)) this.purgeChapter(c.id);
    for (const p of this.all('SELECT id FROM pages WHERE deleted IS NOT NULL AND deleted < ?', cut)) this.purgePage(p.id);
  }

  bookVisible(book, who) { return book && !book.deleted && (who?.owner || book.visibility === 'public'); }
  visibleBookIds(who) {
    return new Set(this.all(`SELECT id FROM books WHERE deleted IS NULL ${who?.owner ? '' : "AND visibility = 'public'"}`).map((r) => r.id));
  }
  tagsFor(kind, id) { return this.all('SELECT name, value FROM tags WHERE kind = ? AND item_id = ? ORDER BY sort, id', kind, id); }
  setTags(kind, id, tags) {
    this.run('DELETE FROM tags WHERE kind = ? AND item_id = ?', kind, id);
    (tags || []).slice(0, 50).forEach((t, i) => {
      const name = String(t.name || '').trim().slice(0, 60); if (!name) return;
      this.run('INSERT INTO tags (kind, item_id, name, value, sort) VALUES (?, ?, ?, ?, ?)', kind, id, name, String(t.value || '').trim().slice(0, 120), i);
    });
    if (kind === 'page') this.index(id);
  }
  index(pageId) {
    this.run('DELETE FROM pages_fts WHERE page_id = ?', pageId);
    const p = this.one('SELECT id, name, text, deleted FROM pages WHERE id = ?', pageId);
    if (!p || p.deleted) return;
    const tags = this.tagsFor('page', pageId).map((t) => `${t.name} ${t.value}`).join(' ');
    this.run('INSERT INTO pages_fts (name, text, tags, page_id) VALUES (?, ?, ?, ?)', p.name, p.text, tags, pageId);
  }
  uniqueSlug(table, base, where = '', ...args) {
    let slug = slugify(base); let k = 2; const root = slug;
    while (this.one(`SELECT 1 AS x FROM ${table} WHERE slug = ? ${where}`, slug, ...args)) slug = `${root}-${k++}`;
    return slug;
  }
  cover(v) { const c = J(v, null); return c && typeof c === 'object' ? c : null; }
  bookRow(b) { return b && { ...b, cover: this.cover(b.cover) }; }

  // ---------- reading ----------
  stats(who) {
    const ids = [...this.visibleBookIds(who)];
    if (!ids.length) return { shelves: 0, books: 0, pages: 0 };
    const q = ids.join(',');
    return {
      books: ids.length,
      pages: this.one(`SELECT COUNT(*) AS n FROM pages WHERE deleted IS NULL AND template = 0 AND book_id IN (${q})`).n,
      shelves: this.one(`SELECT COUNT(DISTINCT shelf_id) AS n FROM shelf_books WHERE book_id IN (${q})`).n,
    };
  }

  bookSummaries(ids) {
    if (!ids.length) return [];
    const q = ids.join(',');
    const counts = new Map(this.all(`SELECT book_id, COUNT(*) AS n FROM pages WHERE deleted IS NULL AND template = 0 AND book_id IN (${q}) GROUP BY book_id`).map((r) => [r.book_id, r.n]));
    const chs = new Map(this.all(`SELECT book_id, COUNT(*) AS n FROM chapters WHERE deleted IS NULL AND book_id IN (${q}) GROUP BY book_id`).map((r) => [r.book_id, r.n]));
    return this.all(`SELECT id, slug, name, description, cover, visibility, updated, sort FROM books WHERE id IN (${q}) AND deleted IS NULL`).map((b) => ({ ...this.bookRow(b), pages: counts.get(b.id) || 0, chapters: chs.get(b.id) || 0 }));
  }

  shelvesWithBooks(who, { only } = {}) {
    const visible = this.visibleBookIds(who);
    const books = new Map(this.bookSummaries([...visible]).map((b) => [b.id, b]));
    const shelves = this.all(`SELECT * FROM shelves ${only ? 'WHERE slug = ?' : ''} ORDER BY sort, name`, ...(only ? [only] : []));
    const links = this.all('SELECT shelf_id, book_id FROM shelf_books ORDER BY sort');
    const onShelf = new Set();
    const out = shelves.map((s) => {
      const bs = links.filter((l) => l.shelf_id === s.id && books.has(l.book_id)).map((l) => { onShelf.add(l.book_id); return books.get(l.book_id); });
      return { ...s, books: bs, tags: this.tagsFor('shelf', s.id) };
    }).filter((s) => who?.owner || s.books.length);
    for (const l of links) if (books.has(l.book_id)) onShelf.add(l.book_id);
    const loose = [...books.values()].filter((b) => !onShelf.has(b.id)).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
    return { shelves: out, loose };
  }

  home(who) {
    const visible = [...this.visibleBookIds(who)];
    const q = visible.join(',') || '0';
    const recent = this.all(`SELECT p.id, p.slug, p.name, p.updated, p.revision, b.slug AS book_slug, b.name AS book_name, c.name AS chapter_name, p.draft IS NOT NULL AS has_draft
      FROM pages p JOIN books b ON b.id = p.book_id LEFT JOIN chapters c ON c.id = p.chapter_id
      WHERE p.deleted IS NULL AND p.template = 0 AND p.book_id IN (${q}) ORDER BY p.updated DESC LIMIT 8`);
    return {
      ...this.shelvesWithBooks(who),
      stats: this.stats(who),
      recent,
      favourites: who?.owner ? this.favourites() : [],
      due: who?.owner ? this.due(who) : [],
      drafts: who?.owner ? this.all(`SELECT p.id, p.slug, p.name, json_extract(p.draft, '$.updated') AS updated, b.slug AS book_slug, b.name AS book_name FROM pages p JOIN books b ON b.id = p.book_id WHERE p.draft IS NOT NULL AND p.deleted IS NULL ORDER BY updated DESC LIMIT 5`) : [],
    };
  }

  // Dates kept as page tags: "review by", "warranty until" and "expires" with a YYYY-MM-DD
  // value. Home lists what is overdue or due within `days` (the household inventory uses them).
  due(who, { days = 60 } = {}) {
    const vis = [...this.visibleBookIds(who)].join(',') || '0';
    const until = new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
    return this.all(`SELECT t.name AS kind, t.value AS date, p.id, p.slug, p.name, b.slug AS book_slug, b.name AS book_name
      FROM tags t JOIN pages p ON p.id = t.item_id JOIN books b ON b.id = p.book_id
      WHERE t.kind = 'page' AND lower(t.name) IN ('review by', 'warranty until', 'expires') AND t.value GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*'
        AND substr(t.value, 1, 10) <= ? AND p.deleted IS NULL AND p.template = 0 AND p.book_id IN (${vis})
      ORDER BY substr(t.value, 1, 10) LIMIT 20`, until).map((r) => ({ ...r, date: r.date.slice(0, 10) }));
  }

  // A book as a table: one row per page, one column per tag name (the inventory view).
  table(slug, who) {
    const book = this.one('SELECT * FROM books WHERE slug = ? AND deleted IS NULL', slug);
    if (!this.bookVisible(book, who)) return null;
    const pages = this.all(`SELECT p.id, p.slug, p.name, p.updated, c.name AS chapter_name, c.sort AS csort, p.sort FROM pages p LEFT JOIN chapters c ON c.id = p.chapter_id
      WHERE p.book_id = ? AND p.deleted IS NULL AND p.template = 0 AND p.revision > 0 ORDER BY COALESCE(c.sort, p.sort), p.sort`, book.id);
    const tags = this.all(`SELECT t.item_id, t.name, t.value FROM tags t JOIN pages p ON p.id = t.item_id WHERE t.kind = 'page' AND p.book_id = ? AND p.deleted IS NULL AND p.template = 0 ORDER BY t.sort, t.id`, book.id);
    const columns = [];
    const byPage = new Map();
    for (const t of tags) {
      const key = t.name.toLowerCase();
      if (!columns.some((c) => c.toLowerCase() === key)) columns.push(t.name);
      if (!byPage.has(t.item_id)) byPage.set(t.item_id, {});
      const row = byPage.get(t.item_id); row[key] = row[key] ? `${row[key]}, ${t.value || '✓'}` : (t.value || '✓');
    }
    return { book: { ...book, cover: book.cover ? JSON.parse(book.cover) : null }, columns, rows: pages.map((p) => ({ ...p, tags: byPage.get(p.id) || {} })) };
  }

  // Starts a household inventory: a private book with a chapter per room and an "Item"
  // template whose tags (room, bought, price, warranty until, review by…) fill the table view.
  newInventory() {
    const existing = this.one("SELECT slug FROM books WHERE deleted IS NULL AND name = 'Household inventory'");
    if (existing) return { slug: existing.slug, existed: true };
    const b = this.saveBook({ name: 'Household inventory', description: 'Things in the house: where they are, when they were bought, receipts, manuals and warranties. Each item is a page; open the table view to see them all.', visibility: 'private', cover: { symbol: 'home', color: '#0f766e' }, tags: [{ name: 'inventory' }] });
    const tpl = this.createPage({ book_id: b.id, name: 'Item template' });
    this.savePage({ id: tpl.id, name: 'Item template', template: true, base: 0, summary: 'Inventory item template',
      tags: [{ name: 'room', value: '' }, { name: 'brand', value: '' }, { name: 'model', value: '' }, { name: 'serial', value: '' }, { name: 'bought', value: 'YYYY-MM-DD' }, { name: 'price', value: '' }, { name: 'from', value: '' }, { name: 'warranty until', value: 'YYYY-MM-DD' }, { name: 'review by', value: 'YYYY-MM-DD' }],
      html: '<div class="callout callout-info"><p>Fill in the tags (Tags tab): dates as YYYY-MM-DD. Attach the receipt and manual in the Files tab.</p></div><h2>Receipt and manual</h2><p>Attached below.</p><h2>How to use it</h2><p></p><h2>Care and servicing</h2><ul class="checklist"><li data-checked="false">Clean the filter</li></ul><h2>Notes</h2><p></p>' });
    this.run('UPDATE books SET template_id = ? WHERE id = ?', tpl.id, b.id);
    ['Kitchen', 'Laundry', 'Living room', 'Bedrooms', 'Outdoors and garage', 'Tech'].forEach((name) => this.saveChapter({ book_id: b.id, name }));
    return { slug: b.slug, existed: false };
  }

  shelf(slug, who) {
    const r = this.shelvesWithBooks(who, { only: slug });
    return r.shelves[0] || null;
  }
  shelfList() { return this.all('SELECT id, slug, name FROM shelves ORDER BY sort, name'); }

  books(who) {
    const visible = [...this.visibleBookIds(who)];
    return this.bookSummaries(visible).sort((a, b) => a.name.localeCompare(b.name));
  }

  // The book's table of contents: loose pages and chapters in one order.
  contents(bookId, { templates = false, owner = false } = {}) {
    const chapters = this.all('SELECT id, slug, name, description, sort, updated FROM chapters WHERE book_id = ? AND deleted IS NULL ORDER BY sort, id', bookId);
    const pages = this.all(`SELECT id, slug, name, chapter_id, sort, updated, revision, template, draft IS NOT NULL AS has_draft, checks IS NOT NULL AS has_checks FROM pages WHERE book_id = ? AND deleted IS NULL ${templates ? '' : 'AND template = 0'} ${owner ? '' : 'AND revision > 0'} ORDER BY sort, id`, bookId);
    const tags = new Map();
    if (pages.length) for (const t of this.all(`SELECT item_id, name, value FROM tags WHERE kind = 'page' AND item_id IN (${pages.map((p) => p.id).join(',')}) ORDER BY sort`)) {
      if (!tags.has(t.item_id)) tags.set(t.item_id, []);
      tags.get(t.item_id).push({ name: t.name, value: t.value });
    }
    for (const p of pages) p.tags = tags.get(p.id) || [];
    const byChapter = new Map(chapters.map((c) => [c.id, { ...c, type: 'chapter', pages: [] }]));
    const items = [];
    for (const p of pages) {
      if (p.chapter_id && byChapter.has(p.chapter_id)) byChapter.get(p.chapter_id).pages.push({ ...p, type: 'page' });
      else items.push({ ...p, type: 'page' });
    }
    items.push(...byChapter.values());
    items.sort((a, b) => a.sort - b.sort || (a.type === b.type ? a.id - b.id : a.type === 'page' ? -1 : 1));
    return items;
  }
  flatPages(items) { return items.flatMap((i) => (i.type === 'chapter' ? i.pages : [i])); }

  book(slug, who) {
    const b = this.bookRow(this.one('SELECT * FROM books WHERE slug = ? AND deleted IS NULL', slug));
    if (!this.bookVisible(b, who)) return null;
    const items = this.contents(b.id, { templates: !!who?.owner, owner: !!who?.owner });
    const shelves = this.all('SELECT s.slug, s.name FROM shelves s JOIN shelf_books sb ON sb.shelf_id = s.id WHERE sb.book_id = ?', b.id);
    return {
      book: b, items, shelves, tags: this.tagsFor('book', b.id),
      favourite: who?.owner ? !!this.one("SELECT 1 AS x FROM favourites WHERE kind = 'book' AND item_id = ?", b.id) : false,
      activity: who?.owner ? this.all(`SELECT a.* FROM activity a WHERE (a.kind = 'book' AND a.item_id = ?) OR (a.kind = 'page' AND a.item_id IN (SELECT id FROM pages WHERE book_id = ?)) ORDER BY a.id DESC LIMIT 6`, b.id, b.id) : [],
      count: this.flatPages(items).filter((p) => !p.template).length,
    };
  }

  chapter(bookSlug, chapterSlug, who) {
    const r = this.book(bookSlug, who);
    if (!r) return null;
    const c = r.items.find((i) => i.type === 'chapter' && i.slug === chapterSlug);
    if (!c) return null;
    return { ...r, chapter: { ...c, tags: this.tagsFor('chapter', c.id) } };
  }

  page(bookSlug, pageSlug, who, { revision } = {}) {
    const b = this.bookRow(this.one('SELECT * FROM books WHERE slug = ? AND deleted IS NULL', bookSlug));
    if (!this.bookVisible(b, who)) return null;
    const p = this.one('SELECT * FROM pages WHERE book_id = ? AND slug = ? AND deleted IS NULL', b.id, pageSlug);
    if (!p) return null;
    if ((p.template || !p.revision) && !who?.owner) return null;
    const items = this.contents(b.id, { owner: !!who?.owner });
    const flat = this.flatPages(items);
    const i = flat.findIndex((x) => x.id === p.id);
    const chapter = p.chapter_id ? this.one('SELECT id, slug, name FROM chapters WHERE id = ?', p.chapter_id) : null;
    let shown = p;
    if (revision && who?.owner) {
      const r = this.one('SELECT * FROM revisions WHERE page_id = ? AND number = ?', p.id, revision);
      if (r) shown = { ...p, html: r.html, name: r.name, headings: JSON.stringify(cleanPage(r.html).headings), shownRevision: r.number };
    }
    if (who?.owner) this.run("INSERT INTO views (kind, item_id, viewed) VALUES ('page', ?, ?) ON CONFLICT(kind, item_id) DO UPDATE SET viewed = excluded.viewed", p.id, now());
    const files = this.all('SELECT id, name, type, size, kind FROM files WHERE page_id = ? AND deleted IS NULL ORDER BY created', p.id);
    return {
      book: b, chapter, items,
      page: { ...shown, headings: J(shown.headings, []), checks: who?.owner ? J(p.checks, null) : null, draft: undefined, has_draft: !!p.draft, markdown: undefined },
      tags: this.tagsFor('page', p.id),
      prev: i > 0 ? flat[i - 1] : null, next: i >= 0 && i < flat.length - 1 ? flat[i + 1] : null,
      attachments: files.filter((f) => f.kind === 'file'),
      favourite: who?.owner ? !!this.one("SELECT 1 AS x FROM favourites WHERE kind = 'page' AND item_id = ?", p.id) : false,
      backlinks: this.backlinks(b.slug, p.slug, who),
    };
  }

  backlinks(bookSlug, pageSlug, who) {
    const url = `/books/${bookSlug}/page/${pageSlug}`;
    const vis = [...this.visibleBookIds(who)].join(',') || '0';
    return this.all(`SELECT p.slug, p.name, b.slug AS book_slug, b.name AS book_name FROM pages p JOIN books b ON b.id = p.book_id WHERE p.deleted IS NULL AND p.book_id IN (${vis}) AND (instr(p.html, ?) > 0 OR instr(p.html, ?) > 0) LIMIT 20`, `href="${url}"`, `href="${url}#`);
  }

  // A whole book with every page's HTML and tags, for exports and the readable backup.
  bookFull(slug, who) {
    const b = this.bookRow(this.one('SELECT * FROM books WHERE slug = ? AND deleted IS NULL', slug));
    if (!this.bookVisible(b, who)) return null;
    const items = this.contents(b.id);
    const full = new Map(this.all('SELECT id, name, slug, html, updated FROM pages WHERE book_id = ? AND deleted IS NULL AND template = 0 AND revision > 0', b.id).map((p) => [p.id, p]));
    const fill = (p) => ({ ...full.get(p.id), tags: p.tags });
    return { book: b, items: items.map((it) => (it.type === 'chapter' ? { ...it, pages: it.pages.map(fill) } : { ...fill(it), type: 'page' })) };
  }
  bookSlugs(who) { return this.all(`SELECT slug FROM books WHERE deleted IS NULL ${who?.owner ? '' : "AND visibility = 'public'"} ORDER BY name`).map((r) => r.slug); }
  sitemap() {
    return this.all("SELECT b.slug AS book_slug, p.slug, p.updated FROM pages p JOIN books b ON b.id = p.book_id WHERE p.deleted IS NULL AND p.template = 0 AND p.revision > 0 AND b.deleted IS NULL AND b.visibility = 'public' ORDER BY b.slug, p.sort");
  }

  // The page as the editor needs it: the saved version and any draft.
  pageForEdit(id) {
    const p = this.one('SELECT * FROM pages WHERE id = ? AND deleted IS NULL', id);
    if (!p) return null;
    const b = this.bookRow(this.one('SELECT id, slug, name, visibility FROM books WHERE id = ?', p.book_id));
    const chapter = p.chapter_id ? this.one('SELECT id, slug, name FROM chapters WHERE id = ?', p.chapter_id) : null;
    return { page: { ...p, headings: J(p.headings, []), draft: J(p.draft, null), checks: undefined }, book: b, chapter, tags: this.tagsFor('page', p.id), files: this.all('SELECT id, name, type, size, kind, created FROM files WHERE page_id = ? AND deleted IS NULL ORDER BY created DESC', p.id) };
  }

  templates() {
    return this.all("SELECT p.id, p.name, p.slug, b.name AS book_name, b.slug AS book_slug, substr(p.text, 1, 140) AS excerpt FROM pages p JOIN books b ON b.id = p.book_id WHERE p.template = 1 AND p.deleted IS NULL AND b.deleted IS NULL ORDER BY p.name");
  }
  template(id) { const p = this.one('SELECT id, name, html, markdown, editor FROM pages WHERE id = ? AND template = 1 AND deleted IS NULL', id); return p ? { ...p, tags: this.tagsFor('page', id) } : null; }

  recent(who) {
    const vis = [...this.visibleBookIds(who)].join(',') || '0';
    return {
      updated: this.all(`SELECT p.id, p.slug, p.name, p.updated, p.revision, b.slug AS book_slug, b.name AS book_name, c.name AS chapter_name FROM pages p JOIN books b ON b.id = p.book_id LEFT JOIN chapters c ON c.id = p.chapter_id WHERE p.deleted IS NULL AND p.template = 0 AND p.book_id IN (${vis}) ORDER BY p.updated DESC LIMIT 40`),
      viewed: who?.owner ? this.all(`SELECT p.id, p.slug, p.name, v.viewed, b.slug AS book_slug, b.name AS book_name FROM views v JOIN pages p ON p.id = v.item_id AND v.kind = 'page' JOIN books b ON b.id = p.book_id WHERE p.deleted IS NULL ORDER BY v.viewed DESC LIMIT 20`) : [],
      activity: who?.owner ? this.all('SELECT * FROM activity ORDER BY id DESC LIMIT 40') : [],
    };
  }

  favourites() {
    const rows = this.all('SELECT kind, item_id, created FROM favourites ORDER BY created DESC');
    const out = [];
    for (const f of rows) {
      if (f.kind === 'page') { const p = this.one('SELECT p.slug, p.name, b.slug AS book_slug, b.name AS book_name FROM pages p JOIN books b ON b.id = p.book_id WHERE p.id = ? AND p.deleted IS NULL', f.item_id); if (p) out.push({ kind: 'page', ...p }); }
      else if (f.kind === 'book') { const b = this.one('SELECT slug, name FROM books WHERE id = ? AND deleted IS NULL', f.item_id); if (b) out.push({ kind: 'book', ...b }); }
    }
    return out;
  }

  tagIndex(who) {
    const vis = [...this.visibleBookIds(who)].join(',') || '0';
    return this.all(`SELECT t.name, t.value, COUNT(*) AS n FROM tags t JOIN pages p ON t.kind = 'page' AND p.id = t.item_id WHERE p.deleted IS NULL AND p.book_id IN (${vis}) GROUP BY t.name, t.value ORDER BY t.name, t.value`);
  }

  redirect(path) { const r = this.one('SELECT target FROM redirects WHERE path = ?', path); return r ? r.target : null; }

  // ---------- search ----------
  // Query syntax (as in BookStack): words, "exact phrase", -excluded, [tag], [tag=value],
  // {in:book-slug}, {type:page|chapter|book}, {updated:week|month}, {is:favourite|draft|template|attachments}.
  search(query, who, { limit = 30, offset = 0 } = {}) {
    const q = parseQuery(query);
    const vis = [...this.visibleBookIds(who)];
    if (q.in) { const b = this.one('SELECT id FROM books WHERE slug = ?', q.in); const keep = b && vis.includes(b.id); vis.length = 0; if (keep) vis.push(b.id); }
    const types = q.types.length ? q.types : ['page', 'chapter', 'book'];
    const results = [];
    const visQ = vis.join(',') || '0';
    const since = q.updated === 'week' ? new Date(Date.now() - 7 * 864e5).toISOString() : q.updated === 'month' ? new Date(Date.now() - 31 * 864e5).toISOString() : null;
    if (types.includes('page')) {
      const where = [`p.deleted IS NULL AND p.book_id IN (${visQ})`];
      const args = [];
      if (!(who?.owner && q.is.includes('template'))) where.push('p.template = 0'); else where.push('p.template = 1');
      if (since) { where.push('p.updated >= ?'); args.push(since); }
      for (const t of q.tags) {
        where.push(`EXISTS (SELECT 1 FROM tags t WHERE t.kind = 'page' AND t.item_id = p.id AND t.name = ? COLLATE NOCASE ${t.value != null ? `AND t.value ${t.op === '=' ? '= ? COLLATE NOCASE' : t.op === '!=' ? '!= ? COLLATE NOCASE' : t.op === '>' ? '> ?' : t.op === '<' ? '< ?' : 'LIKE ?'}` : ''})`);
        args.push(t.name); if (t.value != null) args.push(t.op === 'like' ? `%${t.value}%` : t.value);
      }
      if (who?.owner && q.is.includes('favourite')) where.push("EXISTS (SELECT 1 FROM favourites f WHERE f.kind = 'page' AND f.item_id = p.id)");
      if (who?.owner && q.is.includes('draft')) where.push('p.draft IS NOT NULL');
      if (q.is.includes('attachments')) where.push("EXISTS (SELECT 1 FROM files f WHERE f.page_id = p.id AND f.kind = 'file' AND f.deleted IS NULL)");
      let rows;
      const cols = `p.id, p.slug, p.name, p.updated, b.slug AS book_slug, b.name AS book_name, c.name AS chapter_name, c.slug AS chapter_slug`;
      if (q.match) {
        try {
          const run = (m) => this.all(`SELECT ${cols}, snippet(pages_fts, 1, '\u0001', '\u0002', '…', 24) AS snip, bm25(pages_fts, 8.0, 1.0, 3.0) AS rank FROM pages_fts JOIN pages p ON p.id = pages_fts.page_id JOIN books b ON b.id = p.book_id LEFT JOIN chapters c ON c.id = p.chapter_id WHERE pages_fts MATCH ? AND ${where.join(' AND ')} ORDER BY rank LIMIT ? OFFSET ?`, m, ...args, limit, offset);
          rows = run(q.match);
          if (!rows.length && q.loose && offset === 0) { rows = run(q.loose); q.loosened = rows.length > 0; }
        } catch { rows = []; }
      } else if (q.tags.length || q.is.length || since || q.in) {
        rows = this.all(`SELECT ${cols}, substr(p.text, 1, 220) AS snip FROM pages p JOIN books b ON b.id = p.book_id LEFT JOIN chapters c ON c.id = p.chapter_id WHERE ${where.join(' AND ')} ORDER BY p.updated DESC LIMIT ? OFFSET ?`, ...args, limit, offset);
      } else rows = [];
      const tags = new Map();
      if (rows.length) for (const t of this.all(`SELECT item_id, name, value FROM tags WHERE kind = 'page' AND item_id IN (${rows.map((r) => r.id).join(',')}) ORDER BY sort`)) { if (!tags.has(t.item_id)) tags.set(t.item_id, []); tags.get(t.item_id).push(t); }
      for (const r of rows) results.push({ type: 'page', ...r, tags: tags.get(r.id) || [] });
    }
    if (q.words.length && !q.tags.length && !q.is.length && offset === 0) {
      const like = q.words.map(() => '(name LIKE ? OR description LIKE ?)').join(' AND ');
      const largs = q.words.flatMap((w) => [`%${w}%`, `%${w}%`]);
      if (types.includes('chapter')) for (const c of this.all(`SELECT c.id, c.slug, c.name, c.description AS snip, b.slug AS book_slug, b.name AS book_name FROM chapters c JOIN books b ON b.id = c.book_id WHERE c.deleted IS NULL AND c.book_id IN (${visQ}) AND ${like.replace(/name/g, 'c.name').replace(/description/g, 'c.description')} LIMIT 5`, ...largs)) results.unshift({ type: 'chapter', ...c, tags: [] });
      if (types.includes('book')) for (const b of this.all(`SELECT id, slug, name, description AS snip FROM books WHERE deleted IS NULL AND id IN (${visQ}) AND ${like} LIMIT 5`, ...largs)) results.unshift({ type: 'book', ...b, book_slug: b.slug, tags: [] });
    }
    return { query: q, results };
  }

  // Ask the wiki: the pages most likely to answer a question, for the AI to read. Uses
  // the FTS index (any of the question's words, best matches first) and keeps a window
  // of each page's text around the first match, so the prompt stays small.
  askContext(question, who, { pages = 6, chars = 1600 } = {}) {
    const words = [...new Set(String(question || '').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])].filter((w) => !STOP_WORDS.has(w)).slice(0, 12);
    if (!words.length) return [];
    const vis = [...this.visibleBookIds(who)].join(',') || '0';
    let rows = [];
    try {
      rows = this.all(`SELECT p.id, p.slug, p.name, p.text, b.slug AS book_slug, b.name AS book_name FROM pages_fts JOIN pages p ON p.id = pages_fts.page_id JOIN books b ON b.id = p.book_id
        WHERE pages_fts MATCH ? AND p.deleted IS NULL AND p.template = 0 AND p.book_id IN (${vis}) ORDER BY bm25(pages_fts, 8.0, 1.0, 3.0) LIMIT ?`, words.map((w) => `"${w}"*`).join(' OR '), pages);
    } catch { rows = []; }
    return rows.map((r) => {
      const text = r.text || '';
      const lower = text.toLowerCase();
      const at = Math.max(0, Math.min(...words.map((w) => { const i = lower.indexOf(w); return i < 0 ? Infinity : i; }).concat(text.length)) - 300);
      const start = at > text.length - chars ? Math.max(0, text.length - chars) : at;
      return { name: r.name, book: r.book_name, path: `/books/${r.book_slug}/page/${r.slug}`, text: (start ? '…' : '') + text.slice(start, start + chars) + (start + chars < text.length ? '…' : '') };
    });
  }

  // ---------- writing: shelves ----------
  saveShelf({ id, name, description = '', books = [], tags = [] }) {
    this.tidy();
    name = String(name || '').trim().slice(0, 120); if (!name) throw new Error('A shelf needs a name');
    return this.tx(() => {
      if (id) {
        const s = this.one('SELECT * FROM shelves WHERE id = ?', id); if (!s) throw new Error('No such shelf');
        this.run('UPDATE shelves SET name = ?, description = ?, updated = ? WHERE id = ?', name, String(description).slice(0, 2000), now(), id);
      } else {
        const slug = this.uniqueSlug('shelves', name);
        const sort = (this.one('SELECT MAX(sort) AS m FROM shelves').m ?? -1) + 1;
        this.run('INSERT INTO shelves (slug, name, description, sort, created, updated) VALUES (?, ?, ?, ?, ?, ?)', slug, name, String(description).slice(0, 2000), sort, now(), now());
        id = this.lastId();
      }
      this.run('DELETE FROM shelf_books WHERE shelf_id = ?', id);
      books.forEach((b, i) => this.run('INSERT OR IGNORE INTO shelf_books (shelf_id, book_id, sort) VALUES (?, ?, ?)', id, +b, i));
      this.setTags('shelf', id, tags);
      this.log(id ? 'updated' : 'created', 'shelf', id, name);
      return this.one('SELECT id, slug, name FROM shelves WHERE id = ?', id);
    });
  }
  deleteShelf(id) { // shelves only group books; deleting one keeps its books
    const s = this.one('SELECT * FROM shelves WHERE id = ?', id); if (!s) return false;
    this.run('DELETE FROM shelf_books WHERE shelf_id = ?', id); this.run('DELETE FROM shelves WHERE id = ?', id);
    this.run("DELETE FROM tags WHERE kind = 'shelf' AND item_id = ?", id);
    this.log('deleted', 'shelf', id, s.name); return true;
  }
  sortShelves(ids) { ids.forEach((id, i) => this.run('UPDATE shelves SET sort = ? WHERE id = ?', i, +id)); }

  // ---------- books ----------
  saveBook({ id, name, description = '', visibility = 'private', cover = null, shelves, tags = [], credit, template_id = null }) {
    this.tidy();
    name = String(name || '').trim().slice(0, 120); if (!name) throw new Error('A book needs a name');
    visibility = visibility === 'public' ? 'public' : 'private';
    let cov = cover && typeof cover === 'object' && cover.symbol ? JSON.stringify({ symbol: String(cover.symbol).slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(cover.color) ? cover.color : '#475569' }) : null;
    if (!cov && !id) { const c = suggestCover({ name, description, tags }); cov = JSON.stringify({ symbol: c.symbol, color: c.color }); } // a new book always gets a cover
    return this.tx(() => {
      let created = false;
      if (id) {
        const b = this.one('SELECT * FROM books WHERE id = ? AND deleted IS NULL', id); if (!b) throw new Error('No such book');
        this.run('UPDATE books SET name = ?, description = ?, visibility = ?, cover = COALESCE(?, cover), template_id = ?, credit = COALESCE(?, credit), updated = ? WHERE id = ?', name, String(description).slice(0, 4000), visibility, cov, template_id ? +template_id : null, credit == null ? null : String(credit).slice(0, 2000), now(), id);
      } else {
        const slug = this.uniqueSlug('books', name);
        this.run('INSERT INTO books (slug, name, description, cover, visibility, credit, template_id, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', slug, name, String(description).slice(0, 4000), cov, visibility, String(credit || '').slice(0, 2000), template_id ? +template_id : null, now(), now());
        id = this.lastId(); created = true;
      }
      if (Array.isArray(shelves)) {
        this.run('DELETE FROM shelf_books WHERE book_id = ?', id);
        for (const s of shelves) this.run('INSERT OR IGNORE INTO shelf_books (shelf_id, book_id, sort) VALUES (?, ?, (SELECT COALESCE(MAX(sort), -1) + 1 FROM shelf_books WHERE shelf_id = ?))', +s, id, +s);
      }
      this.setTags('book', id, tags);
      this.log(created ? 'created' : 'updated', 'book', id, name);
      return this.bookRow(this.one('SELECT * FROM books WHERE id = ?', id));
    });
  }
  deleteBook(id) {
    const b = this.one('SELECT * FROM books WHERE id = ? AND deleted IS NULL', id); if (!b) return false;
    this.run('UPDATE books SET deleted = ? WHERE id = ?', now(), id);
    for (const p of this.all('SELECT id FROM pages WHERE book_id = ?', id)) this.run('DELETE FROM pages_fts WHERE page_id = ?', p.id);
    this.log('deleted', 'book', id, b.name); return true;
  }

  // ---------- chapters ----------
  saveChapter({ id, book_id, name, description = '', tags = [] }) {
    this.tidy();
    name = String(name || '').trim().slice(0, 120); if (!name) throw new Error('A chapter needs a name');
    return this.tx(() => {
      if (id) {
        const c = this.one('SELECT * FROM chapters WHERE id = ? AND deleted IS NULL', id); if (!c) throw new Error('No such chapter');
        this.run('UPDATE chapters SET name = ?, description = ?, updated = ? WHERE id = ?', name, String(description).slice(0, 2000), now(), id);
        this.touchBook(c.book_id);
      } else {
        const b = this.one('SELECT id FROM books WHERE id = ? AND deleted IS NULL', book_id); if (!b) throw new Error('No such book');
        const slug = this.uniqueSlug('chapters', name, 'AND book_id = ? AND deleted IS NULL', book_id);
        this.run('INSERT INTO chapters (book_id, slug, name, description, sort, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)', book_id, slug, name, String(description).slice(0, 2000), this.nextSort(book_id, null), now(), now());
        id = this.lastId();
        this.touchBook(book_id);
      }
      this.setTags('chapter', id, tags);
      this.log('saved', 'chapter', id, name);
      return this.one('SELECT c.*, b.slug AS book_slug FROM chapters c JOIN books b ON b.id = c.book_id WHERE c.id = ?', id);
    });
  }
  deleteChapter(id, { keepPages = false } = {}) {
    const c = this.one('SELECT * FROM chapters WHERE id = ? AND deleted IS NULL', id); if (!c) return false;
    const t = now();
    if (keepPages) { let s = this.nextSort(c.book_id, null); for (const p of this.all('SELECT id FROM pages WHERE chapter_id = ? AND deleted IS NULL ORDER BY sort', id)) this.run('UPDATE pages SET chapter_id = NULL, sort = ? WHERE id = ?', s++, p.id); }
    else for (const p of this.all('SELECT id FROM pages WHERE chapter_id = ? AND deleted IS NULL', id)) { this.run('UPDATE pages SET deleted = ? WHERE id = ?', t, p.id); this.run('DELETE FROM pages_fts WHERE page_id = ?', p.id); }
    this.run('UPDATE chapters SET deleted = ? WHERE id = ?', t, id);
    this.log('deleted', 'chapter', id, c.name); return true;
  }
  nextSort(bookId, chapterId) {
    if (chapterId) return (this.one('SELECT MAX(sort) AS m FROM pages WHERE chapter_id = ?', chapterId).m ?? -1) + 1;
    const a = this.one('SELECT MAX(sort) AS m FROM pages WHERE book_id = ? AND chapter_id IS NULL', bookId).m ?? -1;
    const b = this.one('SELECT MAX(sort) AS m FROM chapters WHERE book_id = ?', bookId).m ?? -1;
    return Math.max(a, b) + 1;
  }
  touchBook(id) { this.run('UPDATE books SET updated = ? WHERE id = ?', now(), id); }

  // ---------- pages ----------
  createPage({ book_id, chapter_id = null, name = 'New page', template_id = null, html, markdown, editor, tags }) {
    this.tidy();
    const b = this.one('SELECT * FROM books WHERE id = ? AND deleted IS NULL', book_id); if (!b) throw new Error('No such book');
    if (chapter_id && !this.one('SELECT 1 AS x FROM chapters WHERE id = ? AND book_id = ? AND deleted IS NULL', chapter_id, book_id)) throw new Error('No such chapter');
    const tpl = template_id ? this.template(template_id) : b.template_id ? this.template(b.template_id) : null;
    const body = cleanPage(html ?? tpl?.html ?? '');
    name = String(name || 'New page').trim().slice(0, 160) || 'New page';
    return this.tx(() => {
      const slug = this.uniqueSlug('pages', name, 'AND book_id = ? AND deleted IS NULL', book_id);
      this.run('INSERT INTO pages (book_id, chapter_id, slug, name, html, markdown, editor, text, headings, revision, sort, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)',
        book_id, chapter_id || null, slug, name, body.html, markdown ?? tpl?.markdown ?? null, editor || tpl?.editor || 'wysiwyg', body.text, JSON.stringify(body.headings), this.nextSort(book_id, chapter_id), now(), now());
      const id = this.lastId();
      this.setTags('page', id, tags || tpl?.tags || []);
      this.touchBook(book_id);
      this.log('created', 'page', id, name);
      return this.one('SELECT p.id, p.slug, b.slug AS book_slug FROM pages p JOIN books b ON b.id = p.book_id WHERE p.id = ?', id);
    });
  }

  // Saves a new revision of a page. html is cleaned here, whatever the client sent.
  savePage({ id, name, html, markdown = null, editor = 'wysiwyg', summary = '', tags, template, base }) {
    this.tidy();
    const p = this.one('SELECT * FROM pages WHERE id = ? AND deleted IS NULL', id); if (!p) throw new Error('No such page');
    if (base != null && base !== p.revision) throw Object.assign(new Error(`This page changed since you opened it (now revision ${p.revision}). Copy your text, reload and try again.`), { code: 'conflict' });
    name = String(name ?? p.name).trim().slice(0, 160) || p.name;
    const body = cleanPage(html ?? p.html);
    return this.tx(() => {
      const number = p.revision + 1;
      let slug = p.slug;
      if (name !== p.name) {
        slug = this.uniqueSlug('pages', name, 'AND book_id = ? AND deleted IS NULL AND id != ?', p.book_id, p.id);
        const b = this.one('SELECT slug FROM books WHERE id = ?', p.book_id);
        if (slug !== p.slug) this.run('INSERT INTO redirects (path, target) VALUES (?, ?) ON CONFLICT(path) DO UPDATE SET target = excluded.target', `/books/${b.slug}/page/${p.slug}`, `/books/${b.slug}/page/${slug}`);
      }
      this.run('UPDATE pages SET name = ?, slug = ?, html = ?, markdown = ?, editor = ?, text = ?, headings = ?, revision = ?, draft = NULL, template = COALESCE(?, template), updated = ? WHERE id = ?',
        name, slug, body.html, editor === 'markdown' ? String(markdown ?? '') : null, editor === 'markdown' ? 'markdown' : 'wysiwyg', body.text, JSON.stringify(body.headings), number, template == null ? null : template ? 1 : 0, now(), id);
      this.run('INSERT INTO revisions (page_id, number, name, html, markdown, summary, created) VALUES (?, ?, ?, ?, ?, ?, ?)', id, number, name, body.html, editor === 'markdown' ? String(markdown ?? '') : null, String(summary || '').slice(0, 200), now());
      const n = this.one('SELECT COUNT(*) AS n FROM revisions WHERE page_id = ?', id).n;
      if (n > MAX_REVISIONS) this.run('DELETE FROM revisions WHERE page_id = ? AND number > 1 AND number <= (SELECT number FROM revisions WHERE page_id = ? AND number > 1 ORDER BY number LIMIT 1 OFFSET ?)', id, id, n - MAX_REVISIONS - 1);
      if (tags) this.setTags('page', id, tags); else this.index(id);
      this.touchBook(p.book_id);
      this.log('updated', 'page', id, name, summary);
      return this.one('SELECT p.id, p.slug, p.revision, b.slug AS book_slug FROM pages p JOIN books b ON b.id = p.book_id WHERE p.id = ?', id);
    });
  }
  saveDraft({ id, name, html, markdown = null, editor = 'wysiwyg' }) {
    const p = this.one('SELECT id FROM pages WHERE id = ? AND deleted IS NULL', id); if (!p) throw new Error('No such page');
    const t = now();
    // Drafts are cleaned too, so nothing unsafe sits in the database.
    this.run('UPDATE pages SET draft = ? WHERE id = ?', JSON.stringify({ name: String(name || '').slice(0, 160), html: cleanPage(html || '').html, markdown: editor === 'markdown' ? String(markdown ?? '').slice(0, 2e6) : null, editor, updated: t }), id);
    return { updated: t };
  }
  discardDraft(id) { this.run('UPDATE pages SET draft = NULL WHERE id = ?', id); return true; }

  deletePage(id) {
    const p = this.one('SELECT * FROM pages WHERE id = ? AND deleted IS NULL', id); if (!p) return false;
    this.run('UPDATE pages SET deleted = ? WHERE id = ?', now(), id);
    this.run('DELETE FROM pages_fts WHERE page_id = ?', id);
    this.log('deleted', 'page', id, p.name); return true;
  }

  // Moves a page to another book and/or chapter (end of the list).
  movePage({ id, book_id, chapter_id = null }) {
    const p = this.one('SELECT * FROM pages WHERE id = ? AND deleted IS NULL', id); if (!p) throw new Error('No such page');
    const b = this.one('SELECT slug FROM books WHERE id = ? AND deleted IS NULL', book_id); if (!b) throw new Error('No such book');
    if (chapter_id && !this.one('SELECT 1 AS x FROM chapters WHERE id = ? AND book_id = ? AND deleted IS NULL', chapter_id, book_id)) throw new Error('No such chapter');
    return this.tx(() => {
      let slug = p.slug;
      if (book_id !== p.book_id) {
        slug = this.uniqueSlug('pages', p.slug, 'AND book_id = ? AND deleted IS NULL', book_id);
        const old = this.one('SELECT slug FROM books WHERE id = ?', p.book_id);
        this.run('INSERT INTO redirects (path, target) VALUES (?, ?) ON CONFLICT(path) DO UPDATE SET target = excluded.target', `/books/${old.slug}/page/${p.slug}`, `/books/${b.slug}/page/${slug}`);
        this.run('UPDATE files SET book_id = ? WHERE page_id = ?', book_id, id);
      }
      this.run('UPDATE pages SET book_id = ?, chapter_id = ?, slug = ?, sort = ?, updated = ? WHERE id = ?', book_id, chapter_id || null, slug, this.nextSort(book_id, chapter_id), now(), id);
      this.log('moved', 'page', id, p.name);
      return { book_slug: b.slug, slug };
    });
  }

  // Applies a whole new order for a book: [{ type, id, pages?: [ids] }] (chapters carry their pages).
  sortBook(bookId, order) {
    const b = this.one('SELECT id FROM books WHERE id = ? AND deleted IS NULL', bookId); if (!b) throw new Error('No such book');
    return this.tx(() => {
      order.forEach((item, i) => {
        if (item.type === 'chapter') {
          this.run('UPDATE chapters SET sort = ? WHERE id = ? AND book_id = ?', i, +item.id, bookId);
          (item.pages || []).forEach((pid, j) => this.run('UPDATE pages SET chapter_id = ?, sort = ? WHERE id = ? AND book_id = ?', +item.id, j, +pid, bookId));
        } else this.run('UPDATE pages SET chapter_id = NULL, sort = ? WHERE id = ? AND book_id = ?', i, +item.id, bookId);
      });
      this.touchBook(bookId);
      this.log('sorted', 'book', bookId, '');
      return true;
    });
  }

  copyPage({ id, book_id, chapter_id = null, name }) {
    const p = this.one('SELECT * FROM pages WHERE id = ? AND deleted IS NULL', id); if (!p) throw new Error('No such page');
    const r = this.createPage({ book_id: book_id || p.book_id, chapter_id: book_id && book_id !== p.book_id ? chapter_id : (chapter_id ?? p.chapter_id), name: name || `${p.name} (copy)`, html: p.html, markdown: p.markdown, editor: p.editor, tags: this.tagsFor('page', id) });
    return r;
  }

  // ---------- revisions ----------
  revisions(pageId) {
    const p = this.one('SELECT p.id, p.slug, p.name, p.revision, b.slug AS book_slug, b.name AS book_name FROM pages p JOIN books b ON b.id = p.book_id WHERE p.id = ? AND p.deleted IS NULL', pageId);
    if (!p) return null;
    return { page: p, revisions: this.all('SELECT number, name, summary, created, length(html) AS size FROM revisions WHERE page_id = ? ORDER BY number DESC', pageId) };
  }
  compare(pageId, a, b) {
    const ra = this.one('SELECT number, name, html FROM revisions WHERE page_id = ? AND number = ?', pageId, a);
    const rb = this.one('SELECT number, name, html FROM revisions WHERE page_id = ? AND number = ?', pageId, b);
    if (!ra || !rb) return null;
    return { a: ra.number, b: rb.number, nameA: ra.name, nameB: rb.name, ...diffHtml(ra.html, rb.html) };
  }
  restoreRevision(pageId, number) {
    const r = this.one('SELECT * FROM revisions WHERE page_id = ? AND number = ?', pageId, number); if (!r) throw new Error('No such revision');
    return this.savePage({ id: pageId, name: r.name, html: r.html, markdown: r.markdown, editor: r.markdown != null ? 'markdown' : 'wysiwyg', summary: `Restored revision ${number}` });
  }

  // ---------- checklists, favourites ----------
  // The owner's ticks on a checklist page, kept apart from the page so ticking doesn't make revisions.
  setChecks(pageId, checks) {
    const v = checks && typeof checks === 'object' ? JSON.stringify(Object.fromEntries(Object.entries(checks).slice(0, 2000).map(([k, x]) => [String(k).slice(0, 12), !!x]))) : null;
    this.run('UPDATE pages SET checks = ? WHERE id = ?', v, pageId);
    return true;
  }
  setFavourite(kind, id, on) {
    if (!['page', 'book'].includes(kind)) throw new Error('Bad kind');
    if (on) this.run('INSERT OR IGNORE INTO favourites (kind, item_id, created) VALUES (?, ?, ?)', kind, id, now());
    else this.run('DELETE FROM favourites WHERE kind = ? AND item_id = ?', kind, id);
    return on;
  }

  // ---------- files ----------
  addFile({ id, page_id, kind, name, type, size }) {
    const p = page_id ? this.one('SELECT book_id FROM pages WHERE id = ?', page_id) : null;
    this.run('INSERT INTO files (id, book_id, page_id, kind, name, type, size, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, p ? p.book_id : null, page_id || null, kind === 'file' ? 'file' : 'image', String(name).slice(0, 200), String(type).slice(0, 100), +size, now());
    return { id, name, type, size, kind };
  }
  // Who may read a file: public when its page's book is public.
  file(id, who) {
    const f = this.one('SELECT f.*, b.visibility, b.deleted AS book_deleted FROM files f LEFT JOIN books b ON b.id = f.book_id WHERE f.id = ? AND f.deleted IS NULL', id);
    if (!f) return null;
    if (!who?.owner && (f.visibility !== 'public' || f.book_deleted)) return null;
    return f;
  }
  // Files uploaded before their book existed (imports) join it here.
  attachFiles(ids, bookId) { for (const id of ids) this.run('UPDATE files SET book_id = ? WHERE id = ? AND book_id IS NULL', bookId, id); return true; }
  deleteFile(id) { this.run('UPDATE files SET deleted = ? WHERE id = ?', now(), id); return true; }
  images(pageId) { return this.all("SELECT id, name, size, created, page_id FROM files WHERE kind = 'image' AND deleted IS NULL ORDER BY (page_id = ?) DESC, created DESC LIMIT 60", pageId || 0); }

  // ---------- recycle bin ----------
  bin() {
    return {
      books: this.all('SELECT id, name, deleted FROM books WHERE deleted IS NOT NULL ORDER BY deleted DESC'),
      chapters: this.all('SELECT c.id, c.name, c.deleted, b.name AS book_name FROM chapters c JOIN books b ON b.id = c.book_id WHERE c.deleted IS NOT NULL ORDER BY c.deleted DESC'),
      pages: this.all('SELECT p.id, p.name, p.deleted, b.name AS book_name FROM pages p JOIN books b ON b.id = p.book_id WHERE p.deleted IS NOT NULL ORDER BY p.deleted DESC LIMIT 200'),
      days: BIN_DAYS,
    };
  }
  restore(kind, id) {
    return this.tx(() => {
      if (kind === 'book') {
        const b = this.one('SELECT * FROM books WHERE id = ?', id); if (!b) throw new Error('Not found');
        if (this.one('SELECT 1 AS x FROM books WHERE slug = ? AND deleted IS NULL AND id != ?', b.slug, id)) this.run('UPDATE books SET slug = ? WHERE id = ?', this.uniqueSlug('books', b.slug), id);
        this.run('UPDATE books SET deleted = NULL WHERE id = ?', id);
        for (const p of this.all('SELECT id FROM pages WHERE book_id = ? AND deleted IS NULL', id)) this.index(p.id);
      } else if (kind === 'chapter') {
        const c = this.one('SELECT * FROM chapters WHERE id = ?', id); if (!c) throw new Error('Not found');
        this.run('UPDATE chapters SET deleted = NULL WHERE id = ?', id);
        for (const p of this.all('SELECT id FROM pages WHERE chapter_id = ? AND deleted = ?', id, c.deleted)) { this.run('UPDATE pages SET deleted = NULL WHERE id = ?', p.id); this.index(p.id); }
      } else if (kind === 'page') {
        const p = this.one('SELECT * FROM pages WHERE id = ?', id); if (!p) throw new Error('Not found');
        if (p.chapter_id && this.one('SELECT deleted FROM chapters WHERE id = ?', p.chapter_id)?.deleted) this.run('UPDATE pages SET chapter_id = NULL WHERE id = ?', id);
        if (this.one('SELECT 1 AS x FROM pages WHERE book_id = ? AND slug = ? AND deleted IS NULL AND id != ?', p.book_id, p.slug, id)) this.run('UPDATE pages SET slug = ? WHERE id = ?', this.uniqueSlug('pages', p.slug, 'AND book_id = ? AND deleted IS NULL', p.book_id), id);
        this.run('UPDATE pages SET deleted = NULL WHERE id = ?', id);
        this.index(id);
      }
      this.log('restored', kind, id, '');
      return true;
    });
  }
  purge(kind, id) { if (kind === 'book') this.purgeBook(id); else if (kind === 'chapter') this.purgeChapter(id); else this.purgePage(id); return true; }
  purgePage(id) {
    this.run('DELETE FROM revisions WHERE page_id = ?', id); this.run("DELETE FROM tags WHERE kind = 'page' AND item_id = ?", id);
    this.run("DELETE FROM favourites WHERE kind = 'page' AND item_id = ?", id); this.run("DELETE FROM views WHERE kind = 'page' AND item_id = ?", id);
    this.run('DELETE FROM pages_fts WHERE page_id = ?', id); this.run('UPDATE files SET deleted = COALESCE(deleted, ?) WHERE page_id = ?', now(), id);
    this.run('DELETE FROM pages WHERE id = ?', id);
  }
  purgeChapter(id) { for (const p of this.all('SELECT id FROM pages WHERE chapter_id = ?', id)) this.purgePage(p.id); this.run("DELETE FROM tags WHERE kind = 'chapter' AND item_id = ?", id); this.run('DELETE FROM chapters WHERE id = ?', id); }
  purgeBook(id) {
    for (const p of this.all('SELECT id FROM pages WHERE book_id = ?', id)) this.purgePage(p.id);
    for (const c of this.all('SELECT id FROM chapters WHERE book_id = ?', id)) this.purgeChapter(c.id);
    this.run('DELETE FROM shelf_books WHERE book_id = ?', id); this.run("DELETE FROM tags WHERE kind = 'book' AND item_id = ?", id);
    this.run("DELETE FROM favourites WHERE kind = 'book' AND item_id = ?", id); this.run('DELETE FROM books WHERE id = ?', id);
  }
  // Files marked deleted, for the Worker to remove from R2 (then forget()).
  deletedFiles() { return this.all('SELECT id FROM files WHERE deleted IS NOT NULL AND deleted < ? LIMIT 100', new Date(Date.now() - BIN_DAYS * 864e5).toISOString()); }
  forgetFiles(ids) { for (const id of ids) this.run('DELETE FROM files WHERE id = ?', id); }

  // ---------- tidy library ----------
  // Suggestions for the owner's own books (not the 18F guides): covers to add or improve,
  // shelves for books on none, likely duplicates and empty books. Nothing changes until
  // applyTidy() is called with the ticked rows.
  tidyReport() {
    const books = this.all("SELECT id, slug, name, description, cover, credit, updated FROM books WHERE deleted IS NULL ORDER BY name COLLATE NOCASE");
    const tags = new Map(); for (const t of this.all("SELECT item_id, name, value FROM tags WHERE kind = 'book'")) { if (!tags.has(t.item_id)) tags.set(t.item_id, []); tags.get(t.item_id).push(t); }
    const is18F = (b) => /18F/i.test(b.credit || '') || (tags.get(b.id) || []).some((t) => t.name === 'source' && /18F/i.test(t.value));
    const own = books.filter((b) => !is18F(b)).map((b) => ({ ...b, cover: this.cover(b.cover), tags: tags.get(b.id) || [] }));
    const counts = new Map(this.all('SELECT book_id, COUNT(*) AS n, SUM(LENGTH(text)) AS chars FROM pages WHERE deleted IS NULL AND template = 0 GROUP BY book_id').map((r) => [r.book_id, r]));
    const shelves = this.all('SELECT id, slug, name FROM shelves ORDER BY sort, name');
    const onShelf = new Set(this.all('SELECT DISTINCT book_id FROM shelf_books').map((r) => r.book_id));
    const sug = new Map(own.map((b) => [b.id, suggestCover(b)]));
    const card = (b) => ({ id: b.id, slug: b.slug, name: b.name, cover: b.cover });
    // Covers: none at all, an unknown symbol, or the plain open book when a clear match exists.
    const covers = own.filter((b) => {
      const s = sug.get(b.id);
      if (!b.cover || !SYMBOLS[b.cover.symbol]) return true;
      return b.cover.symbol === 'book' && s.sure && s.symbol !== 'book';
    }).map((b) => ({ ...card(b), suggestion: { symbol: sug.get(b.id).symbol, color: sug.get(b.id).color }, reason: !b.cover ? 'No cover' : !SYMBOLS[b.cover.symbol] ? 'Cover symbol no longer exists' : 'Plain book cover' }));
    // Shelves: a book on no shelf goes to a shelf named after its topic group (an existing
    // shelf with that name, or a new one) when the cover match is clear.
    const byName = new Map(shelves.map((s) => [s.name.toLowerCase(), s]));
    const group = (b) => SYMBOLS[(b.cover && SYMBOLS[b.cover.symbol] && b.cover.symbol !== 'book') ? b.cover.symbol : sug.get(b.id).symbol]?.group;
    const shelfFor = own.filter((b) => !onShelf.has(b.id)).map((b) => {
      const g = (b.cover && b.cover.symbol !== 'book') || sug.get(b.id).sure ? group(b) : null;
      if (!g) return null;
      const s = byName.get(g.toLowerCase());
      return { ...card(b), shelf: s ? { id: s.id, name: s.name } : { id: null, name: g } };
    }).filter(Boolean);
    // Duplicates: same name once cleaned, or nearly the same set of words.
    const norm = (n) => n.toLowerCase().replace(/\(\d+\)|copy|\bv?\d+\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
    const wordsOf = (n) => new Set(norm(n).split(' ').filter((w) => w.length > 2));
    const dups = [];
    for (let i = 0; i < own.length; i++) for (let j = i + 1; j < own.length; j++) {
      const a = own[i], b = own[j]; const na = norm(a.name), nb = norm(b.name);
      const wa = wordsOf(a.name), wb = wordsOf(b.name); const inter = [...wa].filter((w) => wb.has(w)).length; const uni = new Set([...wa, ...wb]).size;
      if ((na && na === nb) || (uni >= 2 && inter / uni >= 0.75)) dups.push([{ ...card(a), pages: counts.get(a.id)?.n || 0 }, { ...card(b), pages: counts.get(b.id)?.n || 0 }]);
    }
    // Empty: no pages, or one page with almost nothing on it.
    const empty = own.map((b) => ({ ...card(b), pages: counts.get(b.id)?.n || 0, chars: counts.get(b.id)?.chars || 0 })).filter((b) => b.pages === 0 || (b.pages === 1 && b.chars < 80));
    // Descriptions: books with none get one drafted from their chapters or first page, to edit.
    const describe = (b) => {
      const chs = this.all('SELECT name FROM chapters WHERE book_id = ? AND deleted IS NULL ORDER BY sort LIMIT 6', b.id).map((c) => c.name);
      const pgs = this.all('SELECT name, text FROM pages WHERE book_id = ? AND deleted IS NULL AND template = 0 ORDER BY chapter_id IS NOT NULL, sort LIMIT 6', b.id);
      const first = (pgs.find((p) => (p.text || '').trim().length > 40)?.text || '').replace(/\s+/g, ' ').trim();
      const sentence = (first.match(/^.{20,200}?[.!?](\s|$)/) || [first.slice(0, 160)])[0].trim();
      const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0]);
      if (chs.length >= 2) return `Covers ${list(chs.slice(0, 5))}.`;
      if (sentence) return sentence.length < first.length && !/[.!?]$/.test(sentence) ? `${sentence}…` : sentence;
      if (pgs.length) return `Pages on ${list(pgs.slice(0, 5).map((p) => p.name))}.`;
      return '';
    };
    const descriptions = own.filter((b) => !String(b.description || '').trim()).map((b) => ({ ...card(b), suggestion: describe(b) }));
    // Tags: a "topic" tag for books (their cover's group), and for pages the tags already used
    // elsewhere in the library whose word is in the page's title or used often in its text,
    // plus the subject the cover matcher finds clearly in the title.
    const tagRows = this.all("SELECT kind, item_id, name, value FROM tags WHERE kind IN ('book', 'page')");
    const has = new Map(); for (const t of tagRows) { const k = `${t.kind}:${t.item_id}`; if (!has.has(k)) has.set(k, new Set()); has.get(k).add(t.name.toLowerCase()); }
    const ownIds = new Set(own.map((b) => b.id));
    const vocab = [...new Set(tagRows.filter((t) => t.kind === 'page' || ownIds.has(t.item_id)).map((t) => t.name.toLowerCase()))].filter((n) => n.length >= 3 && !['source', 'topic', 'inventory'].includes(n));
    const wordsIn = (txt) => (String(txt || '').toLowerCase().match(/[a-z0-9][a-z0-9'-]+/g) || []).map(stem);
    const tagSugs = [];
    for (const b of own) {
      const mine = has.get(`book:${b.id}`) || new Set();
      const sym = b.cover && SYMBOLS[b.cover.symbol] && b.cover.symbol !== 'book' ? b.cover.symbol : (sug.get(b.id).sure ? sug.get(b.id).symbol : null);
      if (sym && !mine.has('topic')) tagSugs.push({ kind: 'book', id: b.id, name: b.name, url: `/books/${b.slug}`, tags: [{ name: 'topic', value: SYMBOLS[sym].group }] });
    }
    const pages = own.length ? this.all(`SELECT p.id, p.slug, p.name, p.text, b.slug AS book_slug, b.name AS book_name FROM pages p JOIN books b ON b.id = p.book_id WHERE p.deleted IS NULL AND p.template = 0 AND p.book_id IN (${[...ownIds].join(',')}) ORDER BY b.name, p.sort LIMIT 2000`) : [];
    for (const p of pages) {
      if (tagSugs.length >= 300) break;
      const mine = has.get(`page:${p.id}`) || new Set();
      const title = new Set(wordsIn(p.name)); const body = wordsIn(String(p.text).slice(0, 20000));
      const freq = new Map(); for (const w of body) freq.set(w, (freq.get(w) || 0) + 1);
      const add = new Map();
      for (const v of vocab) { const st = stem(v); if (mine.has(v) || v.includes(' ')) continue; if (title.has(st) || (freq.get(st) || 0) >= 3) add.set(v, ''); }
      const [m] = suggest({ name: p.name }, 1);
      if (m && m.score >= 3 && m.symbol !== 'book' && !mine.has(m.symbol)) { // the title's own word ("washing", not its stem "wash")
        const raw = String(p.name).toLowerCase().match(/[a-z0-9][a-z0-9'-]+/g) || [];
        const w = raw.find((x) => SYMBOLS[m.symbol].keywords.some((k) => stem(k) === stem(x)) || stem(m.symbol) === stem(x));
        if (w && !mine.has(w)) add.set(w, '');
      }
      if (add.size) tagSugs.push({ kind: 'page', id: p.id, name: p.name, where: p.book_name, url: `/books/${p.book_slug}/page/${p.slug}`, tags: [...add.keys()].slice(0, 4).map((name) => ({ name, value: '' })) });
    }
    return { books: own.length, covers, shelves: shelfFor, descriptions, tags: tagSugs, duplicates: dups.slice(0, 50), empty, shelfList: shelves };
  }
  applyTidy({ covers = [], shelves = [], descriptions = [], tags = [] } = {}) {
    const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#475569');
    let n = 0; const made = new Map();
    this.tx(() => {
      for (const c of covers.slice(0, 500)) {
        if (!SYMBOLS[c.symbol]) continue;
        const b = this.one('SELECT id, name FROM books WHERE id = ? AND deleted IS NULL', +c.id); if (!b) continue;
        this.run('UPDATE books SET cover = ?, updated = ? WHERE id = ?', JSON.stringify({ symbol: c.symbol, color: hex(c.color) }), now(), b.id); n++;
      }
      const reindex = new Set();
      for (const t of tags.slice(0, 2000)) {
        const kind = t.kind === 'page' ? 'page' : t.kind === 'book' ? 'book' : null; if (!kind) continue;
        const name = String(t.name || '').trim().slice(0, 60); if (!name) continue;
        const table = kind === 'page' ? 'pages' : 'books';
        if (!this.one(`SELECT id FROM ${table} WHERE id = ? AND deleted IS NULL`, +t.id)) continue;
        if (this.one('SELECT id FROM tags WHERE kind = ? AND item_id = ? AND name = ? COLLATE NOCASE', kind, +t.id, name)) continue;
        const sort = (this.one('SELECT MAX(sort) AS m FROM tags WHERE kind = ? AND item_id = ?', kind, +t.id).m ?? -1) + 1;
        this.run('INSERT INTO tags (kind, item_id, name, value, sort) VALUES (?, ?, ?, ?, ?)', kind, +t.id, name, String(t.value || '').trim().slice(0, 120), sort); n++;
        if (kind === 'page') reindex.add(+t.id);
      }
      for (const id of reindex) this.index(id);
      for (const d of descriptions.slice(0, 500)) {
        const text = String(d.description || '').trim().slice(0, 4000); if (!text) continue;
        const b = this.one('SELECT id FROM books WHERE id = ? AND deleted IS NULL', +d.id); if (!b) continue;
        this.run('UPDATE books SET description = ?, updated = ? WHERE id = ?', text, now(), b.id); n++;
      }
      for (const s of shelves.slice(0, 500)) {
        const b = this.one('SELECT id FROM books WHERE id = ? AND deleted IS NULL', +s.book_id); if (!b) continue;
        let id = s.shelf_id ? this.one('SELECT id FROM shelves WHERE id = ?', +s.shelf_id)?.id : null;
        if (!id && s.shelf_name) {
          const name = String(s.shelf_name).trim().slice(0, 120); if (!name) continue;
          id = made.get(name.toLowerCase()) || this.one('SELECT id FROM shelves WHERE name = ? COLLATE NOCASE', name)?.id;
          if (!id) {
            const slug = this.uniqueSlug('shelves', name); const sort = (this.one('SELECT MAX(sort) AS m FROM shelves').m ?? -1) + 1;
            this.run('INSERT INTO shelves (slug, name, description, sort, created, updated) VALUES (?, ?, ?, ?, ?, ?)', slug, name, '', sort, now(), now());
            id = this.lastId(); this.log('created', 'shelf', id, name);
          }
          made.set(name.toLowerCase(), id);
        }
        if (!id) continue;
        this.run('INSERT OR IGNORE INTO shelf_books (shelf_id, book_id, sort) VALUES (?, ?, (SELECT COALESCE(MAX(sort), -1) + 1 FROM shelf_books WHERE shelf_id = ?))', id, b.id, id); n++;
      }
    });
    if (n) this.log('updated', 'library', 0, `Tidy: ${n} change${n === 1 ? '' : 's'}`);
    return { changed: n };
  }

  // ---------- import ----------
  isEmpty() { return !this.one('SELECT 1 AS x FROM books LIMIT 1') && !this.getMeta('seeded'); }

  // Imports books in Scout's seed shape:
  // { shelf?: {name, description}, books: [{ name, slug?, description, visibility, cover, credit, tags,
  //   items: [{ type: 'page', name, slug?, html, tags } | { type: 'chapter', name, description, pages: [...] }] }],
  //   redirects?: { path: target } }
  importBooks(data, { mark } = {}) {
    if (mark && this.getMeta(mark)) return [];
    const made = [];
    this.tx(() => {
      let shelfId = null;
      if (data.shelf) {
        const s = this.one('SELECT id FROM shelves WHERE name = ?', data.shelf.name);
        shelfId = s ? s.id : this.saveShelf({ name: data.shelf.name, description: data.shelf.description || '' }).id;
      }
      for (const bk of data.books || []) {
        const slug = this.uniqueSlug('books', bk.slug || bk.name);
        this.run('INSERT INTO books (slug, name, description, cover, visibility, credit, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', slug, String(bk.name).slice(0, 120), String(bk.description || '').slice(0, 4000), JSON.stringify(bk.cover || (({ symbol, color }) => ({ symbol, color }))(suggestCover(bk))), bk.visibility === 'public' ? 'public' : 'private', String(bk.credit || '').slice(0, 2000), now(), now());
        const bookId = this.lastId();
        this.setTags('book', bookId, bk.tags || []);
        if (shelfId) this.run('INSERT OR IGNORE INTO shelf_books (shelf_id, book_id, sort) VALUES (?, ?, (SELECT COALESCE(MAX(sort), -1) + 1 FROM shelf_books WHERE shelf_id = ?))', shelfId, bookId, shelfId);
        let sort = 0;
        const addPage = (pg, chapterId, s) => {
          const body = cleanPage(pg.html || '');
          const pslug = this.uniqueSlug('pages', pg.slug || pg.name, 'AND book_id = ? AND deleted IS NULL', bookId);
          this.run('INSERT INTO pages (book_id, chapter_id, slug, name, html, markdown, editor, text, headings, revision, template, sort, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)', bookId, chapterId, pslug, String(pg.name).slice(0, 160), body.html, pg.markdown ?? null, pg.markdown != null ? 'markdown' : 'wysiwyg', body.text, JSON.stringify(body.headings), pg.template ? 1 : 0, s, now(), now());
          const pid = this.lastId();
          this.run('INSERT INTO revisions (page_id, number, name, html, markdown, summary, created) VALUES (?, 1, ?, ?, ?, ?, ?)', pid, String(pg.name).slice(0, 160), body.html, pg.markdown ?? null, String(pg.summary || 'Imported').slice(0, 200), now());
          this.setTags('page', pid, pg.tags || []);
          return pslug;
        };
        for (const it of bk.items || []) {
          if (it.type === 'chapter') {
            const cslug = this.uniqueSlug('chapters', it.slug || it.name, 'AND book_id = ? AND deleted IS NULL', bookId);
            this.run('INSERT INTO chapters (book_id, slug, name, description, sort, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)', bookId, cslug, String(it.name).slice(0, 120), String(it.description || '').slice(0, 2000), sort++, now(), now());
            const cid = this.lastId();
            this.setTags('chapter', cid, it.tags || []);
            (it.pages || []).forEach((pg, j) => addPage(pg, cid, j));
          } else addPage(it, null, sort++);
        }
        this.log('imported', 'book', bookId, bk.name, data.source || '');
        made.push({ id: bookId, slug, name: bk.name });
      }
      for (const [path, target] of Object.entries(data.redirects || {})) this.run('INSERT INTO redirects (path, target) VALUES (?, ?) ON CONFLICT(path) DO UPDATE SET target = excluded.target', path, target);
      if (mark) this.setMeta(mark, now());
    });
    return made;
  }
  seeded(key) { return this.getMeta(key); }

  // A web page sent from another app (Dogear's share button): a new page in the private
  // "Inbox" book, made if missing. Body: the note, the quoted text, then the source link.
  clip({ url, title, text = '', note = '' }) {
    let u;
    try { u = new URL(String(url || '')); } catch { return { ok: false, code: 'bad_url', error: 'That is not a web address' }; }
    if (!/^https?:$/.test(u.protocol)) return { ok: false, code: 'bad_url', error: 'Only http and https pages can be saved' };
    const name = String(title || '').trim().slice(0, 160) || u.hostname;
    const para = (t) => String(t).trim().split(/\n{2,}/).filter(Boolean).map((x) => `<p>${esc(x).replace(/\n/g, '<br>')}</p>`).join('');
    const html = `${note ? para(String(note).slice(0, 2000)) : ''}${text ? `<blockquote>${para(String(text).slice(0, 20000))}</blockquote>` : ''}<p>Source: <a href="${esc(u.href)}">${esc(u.hostname + u.pathname.replace(/\/$/, ''))}</a></p>`;
    let book = this.one("SELECT id, slug, name FROM books WHERE deleted IS NULL AND name = 'Inbox' ORDER BY id LIMIT 1");
    if (!book) { const b = this.saveBook({ name: 'Inbox', description: 'Pages sent from other apps. Move them into a book when you have a moment.', visibility: 'private', cover: { symbol: 'box', color: '#475569' } }); book = this.one('SELECT id, slug, name FROM books WHERE id = ?', b.id); }
    const p = this.createPage({ book_id: book.id, name });
    const saved = this.savePage({ id: p.id, name, html, summary: `Sent from ${u.hostname}`, tags: [{ name: 'source', value: u.hostname }], base: 0 });
    return { ok: true, id: saved.id, path: `/books/${saved.book_slug}/page/${saved.slug}`, book: book.name };
  }

  // ---------- exports and backups (run here: a Durable Object gets 30 s of CPU, a Worker 10 ms) ----------
  // An image or file a page uses, as bytes, if `who` may see it.
  async fileBytes(url, who) {
    const m = /^\/files\/([A-Za-z0-9_-]{8,40})\//.exec(url || '');
    if (m && this.env.FILES) { if (!this.file(m[1], who)) return null; const o = await this.env.FILES.get(`files/${m[1]}`); return o ? new Uint8Array(await o.arrayBuffer()) : null; }
    if (url && url.startsWith('/files/18f/')) {
      // A copy made by warmAssets() first: an R2 read, not one of the 50 subrequests.
      const c = this.env.FILES && await this.env.FILES.get(assetKey(url)); if (c) return new Uint8Array(await c.arrayBuffer());
      if (this.env.ASSETS) { const r = await this.env.ASSETS.fetch(new Request(`https://assets${url}`)); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; }
    }
    return null;
  }

  // The 18F guides' images are static assets. Reading one goes through the ASSETS binding,
  // and a free Worker may make only 50 such subrequests per invocation, so a backup or export
  // that read all 69 at once failed with "Too many subrequests". R2 calls have a separate
  // allowance of 1,000. warmAssets() copies the images into the files bucket
  // (assets/files/18f/...) ASSET_STEP at a time; call it until done, each call being a fresh
  // Durable Object invocation, and fileBytes() then reads them from R2. Kennel's mirror only
  // copies files/, so these copies are not backed up twice (they are in the repo anyway).
  assetUrls() {
    const set = new Set();
    for (const r of this.all('SELECT html, markdown FROM pages WHERE deleted IS NULL')) {
      for (const s of [r.html, r.markdown]) for (const m of String(s || '').matchAll(/\/files\/18f\/[^"'()\s<>]+/g)) set.add(m[0]);
    }
    return [...set].sort();
  }
  async warmAssets({ skip = [] } = {}) {
    if (!this.env.FILES || !this.env.ASSETS) return { done: true, copied: 0, missing: [] };
    const have = new Set(); let cursor;
    do {
      const page = await this.env.FILES.list({ prefix: 'assets/files/18f/', cursor });
      for (const o of page.objects) have.add(o.key);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    const skipped = new Set(skip);
    const todo = this.assetUrls().filter((u) => !have.has(assetKey(u)) && !skipped.has(u));
    const missing = []; let copied = 0;
    for (const u of todo.slice(0, ASSET_STEP)) {
      const r = await this.env.ASSETS.fetch(new Request(`https://assets${u}`));
      if (!r.ok) { missing.push(u); continue; }
      await this.env.FILES.put(assetKey(u), await r.arrayBuffer(), { httpMetadata: { contentType: r.headers.get('content-type') || 'application/octet-stream' } });
      copied += 1;
    }
    return { done: todo.length <= ASSET_STEP, copied, missing };
  }
  async exportBook(slug, fmt, who) {
    const r = this.bookFull(slug, who); if (!r) return null;
    const getFile = (u) => this.fileBytes(u, who);
    return fmt === 'epub' ? epub(r, { getFile }) : archive([r], { fmt, getFile });
  }

  // Kennel's weekly backup (through ScoutBackup): writes to the kennel-backups bucket
  //   scout/<date>.json                manifest: counts, parts, and when
  //   scout/<date>/data-NNNN.json      the tables, for putting back into Scout (restoreFrom)
  //   scout/<date>/readable.zip        every book as web pages and Markdown with its images:
  //                                    open index.html in any browser, no Scout needed
  // Uploaded files themselves are mirrored by Kennel from scout-files.
  async backupTo(date) {
    if (!this.env.BACKUPS) throw new Error('Scout has no BACKUPS bucket binding');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Bad date');
    const B = this.env.BACKUPS; const base = `scout/${date}`;
    const parts = []; let bytes = 0;
    const put = async (rows, table) => { const key = `${base}/data-${String(parts.length + 1).padStart(4, '0')}.json`; const body = JSON.stringify({ table, rows }); await B.put(key, body, { httpMetadata: { contentType: 'application/json' } }); parts.push({ key, table, rows: rows.length }); bytes += body.length; };
    for (const t of this.dumpTables()) await put(t.rows, t.table);
    for (let after = 0, rows; (rows = this.dumpPages(after)).length; after = rows.at(-1).id) await put(rows, 'pages');
    for (let after = 0, rows; (rows = this.dumpRevisions(after)).length; after = rows.at(-1).id) await put(rows, 'revisions');
    const books = this.bookSlugs({ owner: true }).map((slug) => this.bookFull(slug, { owner: true })).filter(Boolean);
    const zip = await archive(books, { fmt: 'both', getFile: (u) => this.fileBytes(u, { owner: true }), title: `Scout wiki, ${date}`, note: 'A copy of Scout made by Kennel. Open index.html in a browser, or the markdown/ folder in any text editor or Obsidian.' });
    await B.put(`${base}/readable.zip`, zip, { httpMetadata: { contentType: 'application/zip' } });
    const stats = this.stats({ owner: true });
    const manifest = { app: 'scout', date, made: now(), parts, readable: `${base}/readable.zip`, readableBytes: zip.byteLength, ...stats };
    await B.put(`${base}.json`, JSON.stringify(manifest), { httpMetadata: { contentType: 'application/json' }, customMetadata: { pages: String(stats.pages), books: String(stats.books), bytes: String(bytes + zip.byteLength) } });
    return { pages: stats.pages, books: stats.books, bytes: bytes + zip.byteLength };
  }

  // Puts a backup made by backupTo() back, replacing everything.
  async restoreFrom(date) {
    if (!this.env.BACKUPS) throw new Error('Scout has no BACKUPS bucket binding');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Bad date');
    const m = await this.env.BACKUPS.get(`scout/${date}.json`); if (!m) throw new Error('That copy is not in the bucket');
    const manifest = JSON.parse(await m.text());
    const data = [];
    for (const p of manifest.parts) { const o = await this.env.BACKUPS.get(p.key); if (!o) throw new Error(`Part missing: ${p.key}`); data.push(JSON.parse(await o.text())); }
    this.restoreBegin();
    for (const d of data) this.restoreRows(d.table, d.rows);
    const stats = this.restoreEnd();
    return { pages: stats.pages, books: stats.books };
  }

  // Everything (minus the search index, which is rebuilt) for backups and exports.
  // Returned in parts so one RPC response stays small: tables in order, pages by id range.
  dumpTables() {
    return ['meta', 'shelves', 'books', 'shelf_books', 'chapters', 'tags', 'files', 'favourites', 'redirects'].map((t) => ({ table: t, rows: this.all(`SELECT * FROM ${t}`) }));
  }
  dumpPages(afterId = 0, limit = 200) { return this.all('SELECT * FROM pages WHERE id > ? ORDER BY id LIMIT ?', afterId, limit); }
  dumpRevisions(afterId = 0, limit = 300) { return this.all('SELECT * FROM revisions WHERE id > ? ORDER BY id LIMIT ?', afterId, limit); }

  // Replaces everything with a backup made by dump*() (used by Kennel's restore).
  restoreBegin() {
    this.tx(() => { for (const t of ['meta', 'shelves', 'books', 'shelf_books', 'chapters', 'pages', 'revisions', 'tags', 'files', 'favourites', 'views', 'activity', 'redirects']) this.run(`DELETE FROM ${t}`); this.run('DELETE FROM pages_fts'); });
    return true;
  }
  restoreRows(table, rows) {
    const ok = ['meta', 'shelves', 'books', 'shelf_books', 'chapters', 'pages', 'revisions', 'tags', 'files', 'favourites', 'redirects'];
    if (!ok.includes(table)) throw new Error('Bad table');
    const cols = new Set(this.all(`PRAGMA table_info(${table})`).map((c) => c.name));
    this.tx(() => {
      for (const r of rows) {
        const keys = Object.keys(r).filter((k) => cols.has(k));
        this.run(`INSERT OR REPLACE INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map((k) => r[k]));
      }
    });
    return rows.length;
  }
  restoreEnd() {
    for (const p of this.all('SELECT id FROM pages WHERE deleted IS NULL')) this.index(p.id);
    this.log('restored', 'library', null, 'from a backup');
    return this.stats({ owner: true });
  }
}

const STOP_WORDS = new Set('a an and are as at be by can do does for from how i if in is it me my of on or should the this to was what when where which who why will with you your'.split(' '));

export function parseQuery(input) {
  const q = { words: [], phrases: [], not: [], tags: [], types: [], in: null, updated: null, is: [], raw: String(input || '').slice(0, 300) };
  const re = /(-?)"([^"]+)"|\[([^\]=<>!]+?)\s*(?:(!=|=|<|>|~)\s*([^\]]*))?\]|\{(\w+):([^}]+)\}|(-?)(\S+)/g;
  let m;
  while ((m = re.exec(q.raw))) {
    if (m[2]) (m[1] ? q.not : q.phrases).push(m[2].trim());
    else if (m[3]) q.tags.push({ name: m[3].trim(), op: m[4] === '~' ? 'like' : m[4] || null, value: m[4] ? (m[5] || '').trim() : null });
    else if (m[6]) {
      const k = m[6].toLowerCase(); const v = m[7].trim().toLowerCase();
      if (k === 'in') q.in = v; else if (k === 'type') q.types.push(...v.split('|').filter((x) => ['page', 'chapter', 'book'].includes(x)));
      else if (k === 'updated' && ['week', 'month'].includes(v)) q.updated = v; else if (k === 'is') q.is.push(v);
    } else if (m[9]) {
      const w = m[9].replace(/["*^:(){}\[\]]/g, '').trim(); if (!w) continue;
      (m[8] ? q.not : q.words).push(w);
    }
  }
  const quote = (s) => `"${s.replace(/"/g, '')}"`;
  const pos = [...q.phrases.map(quote), ...q.words.map((w) => `${quote(w)}*`)];
  q.match = pos.length ? pos.join(' AND ') + q.not.map((w) => ` NOT ${quote(w)}`).join('') : null;
  // A question in plain words ("how do I reset the dishwasher") rarely has every word on
  // one page: when the strict search finds nothing, search() retries with any of the
  // meaningful words, best matches first.
  const meaningful = q.words.filter((w) => !STOP_WORDS.has(w.toLowerCase()));
  q.loose = q.words.length > 1 && !q.phrases.length && meaningful.length ? `(${meaningful.map((w) => `${quote(w)}*`).join(' OR ')})${q.not.map((w) => ` NOT ${quote(w)}`).join('')}` : null;
  return q;
}
