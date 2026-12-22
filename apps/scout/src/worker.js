// Scout: a wiki of handbooks (shelves, books, chapters, pages), in the spirit of BookStack,
// on Workers Free. Pages are rendered here from the Library Durable Object (src/library.js).
// Reading is public for books marked public; everything else, and all editing, needs the
// owner signed in through Cloudflare Access (paths /edit and /api/edit are behind Access;
// elsewhere the Access cookie is checked when present, so private books show when signed in).
import { WorkerEntrypoint } from 'cloudflare:workers';
import { router, json, error } from '../../../packages/kit/http.js';
import { verifyAccess, signinReason } from '../../../packages/kit/access.js';
import { Library, warmAllAssets } from './library.js';
import { ASSETS, SEED } from './manifest.js';
import * as V from './render.js';
import * as E from './render-edit.js';
import { pageExport } from './exports.js';
import { esc, slugify } from './html.js';

export { Library };

const CSP = "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self' https://adrianlam.com; frame-src https://adrianlam.com https://doodle.adrianlam.com; script-src 'self'; connect-src 'self' https://adrianlam.com; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
const BASE_HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'content-security-policy': CSP };
const MAX_UPLOAD = 25 * 1024 * 1024;
const EDIT_HEADER = 'x-scout'; // every write sends it, so another site can't post a form at the API

const lib = (env) => env.LIBRARY.get(env.LIBRARY.idFromName('library'));

// Signed in? The Access header on /edit and /api/edit; the CF_Authorization cookie elsewhere.
export async function whoIs(request, env) {
  // Local testing only: `wrangler dev` with DEV_OWNER=1 in .dev.vars (gitignored, never set
  // on Cloudflare) treats every visit as the owner, so the editor can be tried without Access.
  // (wrangler dev rewrites request URLs to the route's host, so the host can't be checked.)
  // Where Access is set up, as on Cloudflare, it is ignored.
  if (env.DEV_OWNER === '1' && !env.ACCESS_AUD) return { owner: true, email: 'dev@localhost' };
  let req = request;
  if (!request.headers.get('cf-access-jwt-assertion')) {
    const m = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(request.headers.get('cookie') || '');
    if (!m) return null;
    const h = new Headers(request.headers); h.set('cf-access-jwt-assertion', m[1]);
    req = new Request(request.url, { headers: h });
  }
  const email = await verifyAccess(req, env);
  return email && email !== 'service' ? { owner: true, email } : null;
}

let seededHere = false;
async function ensureSeed(env, L) {
  if (seededHere) return;
  if (await L.isEmpty()) {
    const res = await env.ASSETS.fetch(new Request(`https://assets${SEED}`));
    if (res.ok) await L.importBooks(await res.json(), { mark: 'seeded-18f' });
  }
  seededHere = true;
}

function html(body, { status = 200, owner = false, headers = {} } = {}) {
  return new Response(body, { status, headers: { ...BASE_HEADERS, 'content-type': 'text/html; charset=utf-8', 'cache-control': owner ? 'private, no-store' : 'no-cache, no-transform', ...(owner ? { vary: 'cookie' } : {}), ...headers } });
}
const redirect = (to, status = 302) => new Response(null, { status, headers: { location: to, 'cache-control': 'no-store' } });
const page = (who, opts) => html(V.layout({ who, ...opts }), { owner: !!who?.owner, status: opts.status });
const notFound = (who, url) => page(who, { title: 'Page not found', url, status: 404, body: V.messageView('Page not found', `That page isn't here${who?.owner ? '' : ', or it is in a private book'}. Try searching, or go back to <a href="/">the library</a>.`) });
const download = (name, type, body) => new Response(body, { headers: { ...BASE_HEADERS, 'content-type': type, 'content-disposition': `attachment; filename="${name.replace(/[^\w.-]+/g, '-')}"`, 'cache-control': 'private, no-store' } });

// ---------- reading ----------
async function reader(request, env, ctx, url, who) {
  const L = lib(env);
  await ensureSeed(env, L);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const owner = !!who?.owner;

  if (path === '/') return page(who, { title: V.SITE, url: '/', description: 'A wiki of good handbooks: accessibility, plain language, user research, product and engineering, easy to read and search.', body: V.homeView(await L.home(who), who) });
  if (path === '/shelves') return page(who, { title: 'Shelves', url: path, crumbs: [{ title: 'Home', url: '/' }, { title: 'Shelves' }], body: V.shelvesView(await L.shelvesWithBooks(who), who) });
  if (parts[0] === 'shelves' && parts.length === 2) {
    const s = await L.shelf(parts[1], who); if (!s) return notFound(who, path);
    return page(who, { title: s.name, url: path, description: s.description, crumbs: [{ title: 'Shelves', url: '/shelves' }, { title: s.name }], body: V.shelfView(s, who) });
  }
  if (path === '/books') return page(who, { title: 'Books', url: path, crumbs: [{ title: 'Home', url: '/' }, { title: 'Books' }], body: V.booksView(await L.books(who), who) });
  if (parts[0] === 'books' && parts.length >= 2) {
    const bslug = parts[1];
    if (parts.length === 2) {
      const r = await L.book(bslug, who); if (!r) return notFound(who, path);
      return page(who, { title: r.book.name, url: path, description: r.book.description, book: bslug, crumbs: [r.shelves[0] ? { title: r.shelves[0].name, url: `/shelves/${r.shelves[0].slug}` } : { title: 'Books', url: '/books' }, { title: r.book.name }], body: V.bookView(r, who) });
    }
    if (parts[2] === 'table' && parts.length === 3) {
      const t = await L.table(bslug, who); if (!t) return notFound(who, path);
      return page(who, { title: `${t.book.name}: table`, url: path, book: bslug, noindex: true, crumbs: [{ title: t.book.name, url: `/books/${bslug}` }, { title: 'Table view' }], body: V.tableView(t, who, { sort: url.searchParams.get('sort') || '', dir: url.searchParams.get('dir') === 'desc' ? 'desc' : 'asc' }) });
    }
    if (parts[2] === 'print' && parts.length === 3) {
      const r = await L.bookFull(bslug, who); if (!r) return notFound(who, path);
      const pages = new Map(r.items.flatMap((i) => (i.type === 'chapter' ? i.pages : [i])).map((p) => [p.id, p]));
      return page(who, { title: `${r.book.name} (whole book)`, url: path, bodyClass: 'print-mode', book: bslug, noindex: true, body: V.printView(r, pages) });
    }
    if (parts[2] === 'export' && parts.length === 4) {
      if (!['epub', 'md', 'html'].includes(parts[3])) return notFound(who, path);
      await warmAllAssets(L); // 18F books: images from R2, not 50+ asset reads
      const bytes = await L.exportBook(bslug, parts[3], who); if (!bytes) return notFound(who, path);
      return parts[3] === 'epub' ? download(`${bslug}.epub`, 'application/epub+zip', bytes) : download(`${bslug}-${parts[3] === 'md' ? 'markdown' : 'web'}.zip`, 'application/zip', bytes);
    }
    if (parts[2] === 'chapter' && parts.length === 4) {
      const r = await L.chapter(bslug, parts[3], who); if (!r) return notFound(who, path);
      return page(who, { title: `${r.chapter.name} · ${r.book.name}`, url: path, description: r.chapter.description, book: bslug, crumbs: [{ title: r.book.name, url: `/books/${bslug}` }, { title: r.chapter.name }], body: V.chapterView(r, who) });
    }
    if (parts[2] === 'page' && parts.length >= 4) {
      if (parts.length === 4) {
        const rev = owner ? parseInt(url.searchParams.get('revision'), 10) || null : null;
        const r = await L.page(bslug, parts[3], who, { revision: rev });
        if (!r) { const to = await L.redirect(`/books/${bslug}/page/${parts[3]}`); return to ? redirect(to, 301) : notFound(who, path); }
        const desc = (r.page.text || '').slice(0, 180).replace(/\s\S*$/, '') + '…';
        return page(who, { title: `${r.page.name} · ${r.book.name}`, url: path, description: desc, wide: true, book: bslug, crumbs: [{ title: r.book.name, url: `/books/${bslug}` }, ...(r.chapter ? [{ title: r.chapter.name, url: `/books/${bslug}/chapter/${r.chapter.slug}` }] : []), { title: r.page.name }], body: V.pageView(r, who), scripts: [] });
      }
      if (parts[4] === 'export' && parts.length === 6) {
        const r = await L.page(bslug, parts[3], who); if (!r) return notFound(who, path);
        const x = pageExport(parts[5], r); return download(x.name, x.type, x.body);
      }
      if (parts[4] === 'revisions' && parts.length === 5 && owner) {
        const r0 = await L.page(bslug, parts[3], who); if (!r0) return notFound(who, path);
        const r = await L.revisions(r0.page.id);
        const b = parseInt(url.searchParams.get('b'), 10) || r.page.revision;
        const a = parseInt(url.searchParams.get('a'), 10) || Math.max(1, b - 1);
        const cmp = a !== b ? await L.compare(r0.page.id, a, b) : null;
        return page(who, { title: `Revisions · ${r.page.name}`, url: path, book: bslug, crumbs: [{ title: r.page.book_name, url: `/books/${bslug}` }, { title: r.page.name, url: `/books/${bslug}/page/${r.page.slug}` }, { title: 'Revisions' }], body: V.revisionsView(r, cmp, { a, b }) });
      }
    }
    return notFound(who, path);
  }
  if (path === '/search') {
    let q = url.searchParams.get('q') || '';
    const types = url.searchParams.getAll('type'); const inBook = url.searchParams.get('in'); const upd = url.searchParams.get('updated'); const is = url.searchParams.getAll('is');
    if (types.length && types.length < 3) q += ` {type:${types.join('|')}}`;
    if (inBook) q += ` {in:${inBook}}`;
    if (upd) q += ` {updated:${upd}}`;
    for (const x of is) q += ` {is:${x}}`;
    q = q.trim();
    const [r, books, tags] = await Promise.all([L.search(q, who), L.books(who), L.tagIndex(who)]);
    const shown = url.searchParams.get('q') || '';
    return page(who, { title: shown ? `Search: ${shown}` : 'Search', url: '/search', noindex: true, crumbs: [{ title: 'Home', url: '/' }, { title: 'Search' }], body: V.searchView(shown, r, who, { books, tags: [...tags].sort((x, y) => y.n - x.n) }) });
  }
  if (path === '/tags') return page(who, { title: 'Tags', url: path, crumbs: [{ title: 'Home', url: '/' }, { title: 'Tags' }], body: V.tagsView(await L.tagIndex(who)) });
  if (path === '/recent') return page(who, { title: 'Recent', url: path, noindex: true, crumbs: [{ title: 'Home', url: '/' }, { title: 'Recent' }], body: V.recentView(await L.recent(who), who) });
  if (path === '/sitemap.xml') {
    const [pages, books] = await Promise.all([L.sitemap(), L.bookSlugs(null)]);
    const urls = ['/', '/shelves', '/books', ...books.map((b) => `/books/${b}`), ...pages.map((p) => `/books/${p.book_slug}/page/${p.slug}`)];
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${V.ORIGIN}${esc(u)}</loc></url>`).join('\n')}\n</urlset>\n`, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
  }
  if (path === '/robots.txt') return new Response(`User-agent: *\nAllow: /\nDisallow: /edit/\nDisallow: /api/\nDisallow: /search\nDisallow: /books/*/print\nDisallow: /books/*/table\nDisallow: /books/*/export/\nDisallow: /books/*/page/*/export/\nSitemap: ${V.ORIGIN}/sitemap.xml\n`, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' } });

  // Old addresses (the static 18F library, renamed pages) go to their new home.
  const to = await L.redirect(url.pathname) || await L.redirect(url.pathname.endsWith('/') ? url.pathname : url.pathname + '/');
  if (to) return redirect(to, 301);
  return notFound(who, path);
}

// ---------- files in R2 ----------
async function serveFile(request, env, id, who) {
  if (!env.FILES) return new Response('Not found', { status: 404 });
  const f = await lib(env).file(id, who);
  if (!f) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  const o = await env.FILES.get(`files/${id}`);
  if (!o) return new Response('Not found', { status: 404 });
  const inline = f.kind === 'image' && /^image\/(png|jpe?g|gif|webp|avif|svg\+xml)$/.test(f.type);
  return new Response(o.body, { headers: {
    'content-type': f.type || 'application/octet-stream',
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${f.name.replace(/[^\w.-]+/g, '-')}"`,
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    'x-content-type-options': 'nosniff',
    'cache-control': f.visibility === 'public' ? 'public, max-age=86400' : 'private, max-age=3600',
  } });
}

// ---------- editing pages (/edit/*) ----------
async function editor(request, env, url, who) {
  const path = url.pathname.replace(/\/+$/, '');
  if (!who) {
    const reason = signinReason(request, env);
    return page(null, { title: 'Sign in', url: path, noindex: true, status: 401, body: E.signinView(reason) });
  }
  const L = lib(env); await ensureSeed(env, L);
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 1) return redirect('/', 302);
  const findBook = async (slug) => (slug ? (await L.book(slug, who)) : null);
  const shell = (title, body, opts = {}) => page(who, { title, url: path, noindex: true, body, ...opts });

  if (parts[1] === 'signin') { const to = url.searchParams.get('to') || '/'; return redirect(/^\/(?!\/)/.test(to) ? to : '/'); }
  if (parts[1] === 'new' && parts[2] === 'page') {
    const r = await findBook(url.searchParams.get('book')); if (!r) return notFound(who, path);
    const made = await L.createPage({ book_id: r.book.id, chapter_id: parseInt(url.searchParams.get('chapter'), 10) || null, template_id: parseInt(url.searchParams.get('template'), 10) || null, name: 'New page' });
    return redirect(`/edit/page/${made.id}`);
  }
  if (parts[1] === 'page' && parts[2]) {
    const id = parseInt(parts[2], 10);
    const d = await L.pageForEdit(id); if (!d) return notFound(who, path);
    if (parts[3] === 'move' || parts[3] === 'copy') {
      const books = await L.books(who);
      const chapters = (await Promise.all(books.map(async (b) => ((await L.book(b.slug, who))?.items || []).filter((i) => i.type === 'chapter').map((c) => ({ id: c.id, name: c.name, book_id: b.id }))))).flat();
      return shell(`${parts[3] === 'copy' ? 'Copy' : 'Move'} ${d.page.name}`, E.moveView({ page: { ...d.page, book_slug: d.book.slug }, books, chapters, mode: parts[3] }), { scripts: ['manage.js'] });
    }
    return html(V.layout({ who, title: `Editing ${d.page.name}`, url: path, noindex: true, bodyClass: 'editing', book: d.book.slug, body: E.editorView(d, await L.templates()), scripts: ['editor.js'] }), { owner: true });
  }
  if (parts[1] === 'new' && parts[2] === 'inventory') {
    const r = await L.newInventory();
    return redirect(`/books/${r.slug}`, 303);
  }
  if (parts[1] === 'new' && parts[2] === 'book') {
    return shell('New book', E.bookFormView({ book: null, shelves: await L.shelfList(), templates: await L.templates(), shelfPick: parseInt(url.searchParams.get('shelf'), 10) || null }), { scripts: ['manage.js', 'covers-pick.js'] });
  }
  if (parts[1] === 'book' && parts[2]) {
    const all = await L.books(who); const b = all.find((x) => x.id === +parts[2]); if (!b) return notFound(who, path);
    const r = await L.book(b.slug, who);
    if (parts[3] === 'sort') return shell(`Sort ${b.name}`, E.sortView({ book: r.book, items: r.items }), { scripts: ['manage.js'] });
    const shelves = await L.shelfList();
    return shell(`Edit ${b.name}`, E.bookFormView({ book: r.book, shelves, onShelves: shelves.filter((s) => r.shelves.some((x) => x.slug === s.slug)).map((s) => s.id), templates: await L.templates(), tags: r.tags }), { scripts: ['manage.js', 'covers-pick.js'] });
  }
  if (parts[1] === 'new' && parts[2] === 'chapter') {
    const r = await findBook(url.searchParams.get('book')); if (!r) return notFound(who, path);
    return shell('New chapter', E.chapterFormView({ chapter: null, book: r.book }), { scripts: ['manage.js'] });
  }
  if (parts[1] === 'chapter' && parts[2]) {
    const all = await L.books(who);
    for (const b of all) {
      const r = await L.book(b.slug, who); const c = r.items.find((i) => i.type === 'chapter' && i.id === +parts[2]);
      if (c) { const cr = await L.chapter(b.slug, c.slug, who); return shell(`Edit ${c.name}`, E.chapterFormView({ chapter: c, book: r.book, tags: cr.chapter.tags }), { scripts: ['manage.js'] }); }
    }
    return notFound(who, path);
  }
  if (parts[1] === 'new' && parts[2] === 'shelf') return shell('New shelf', E.shelfFormView({ shelf: null, books: await L.books(who) }), { scripts: ['manage.js'] });
  if (parts[1] === 'shelf' && parts[2]) {
    const list = await L.shelfList(); const s0 = list.find((x) => x.id === +parts[2]); if (!s0) return notFound(who, path);
    const s = await L.shelf(s0.slug, who);
    return shell(`Edit ${s.name}`, E.shelfFormView({ shelf: s, books: await L.books(who), onShelf: s.books.map((b) => b.id), tags: s.tags }), { scripts: ['manage.js'] });
  }
  if (parts[1] === 'bin') return shell('Recycle bin', E.binView(await L.bin()), { scripts: ['manage.js'] });
  if (parts[1] === 'tidy') return shell('Tidy library', E.tidyView(await L.tidyReport()), { scripts: ['tidy.js'] });
  if (parts[1] === 'import') return shell('Import', E.importView({ books: await L.books(who) }), { scripts: ['import.js'] });
  return notFound(who, path);
}

// ---------- the API ----------
const body = async (request) => { try { return await request.json(); } catch { return {}; } };
const tagsFrom = (b) => (Array.isArray(b.tags) ? b.tags : []).map((t) => ({ name: String(t.name || ''), value: String(t.value || '') }));
const ok = (data) => json(data ?? { ok: true });
const fail = (e) => error(e.code === 'conflict' ? 409 : e.status || 400, e.code || (e.status === 503 ? 'unavailable' : 'bad_request'), e.message || 'That did not work');
const wrap = (fn) => async (req, env, ctx, params, url) => { try { return ok(await fn(req, env, ctx, params, url)); } catch (e) { return fail(e); } };

// Ask the wiki (Workers AI). Owner only, since every question uses the account's free daily
// AI allowance. The answer may only use the pages found by search, and cites them as [1], [2].
const ASK_MODEL = '@cf/meta/llama-3.1-8b-instruct-fast';
export async function ask(env, question, who) {
  question = String(question || '').trim().slice(0, 500);
  if (!question) throw Object.assign(new Error('Type a question first'), { status: 400 });
  if (!env.AI) throw Object.assign(new Error('Ask the wiki needs the Workers AI binding (AI) on this Worker'), { status: 503 });
  const sources = await lib(env).askContext(question, who);
  if (!sources.length) return { answer: "I couldn't find any pages about that, so I can't answer from the wiki.", sources: [] };
  const context = sources.map((s, i) => `[${i + 1}] ${s.name} (${s.book})\n${s.text}`).join('\n\n');
  const messages = [
    { role: 'system', content: 'You answer questions using only the wiki pages given. Be brief and practical (at most about 150 words). Cite the pages you used as [1], [2] and so on. If the pages do not contain the answer, say so plainly and do not guess. Use Australian English.' },
    { role: 'user', content: `Wiki pages:\n\n${context}\n\nQuestion: ${question}` },
  ];
  let out;
  try { out = await env.AI.run(env.AI_MODEL || ASK_MODEL, { messages, max_tokens: 500, temperature: 0.2 }); }
  catch (e) { console.error('ask:', e && e.message); throw Object.assign(new Error('The AI service is not answering right now (the free daily allowance may be used up). Try again later.'), { status: 503 }); }
  const answer = String(out?.response ?? out?.result?.response ?? '').trim() || 'No answer came back.';
  return { answer, sources: sources.map(({ name, book, path }) => ({ name, book, path })) };
}

const editApi = router({
  'POST /api/edit/ask': wrap(async (req, env) => ask(env, (await body(req)).question, { owner: true })),
  'POST /api/edit/books': wrap(async (req, env) => { const b = await body(req); return lib(env).saveBook({ ...b, cover: { symbol: b.cover_symbol, color: b.cover_color }, shelves: (b.shelves || []).map(Number), tags: tagsFrom(b) }); }),
  'PUT /api/edit/books/:id': wrap(async (req, env, ctx, { id }) => { const b = await body(req); return lib(env).saveBook({ ...b, id: +id, cover: b.cover_symbol ? { symbol: b.cover_symbol, color: b.cover_color } : null, shelves: (b.shelves || []).map(Number), tags: tagsFrom(b) }); }),
  'DELETE /api/edit/books/:id': wrap((req, env, ctx, { id }) => lib(env).deleteBook(+id)),
  'PUT /api/edit/books/:id/sort': wrap(async (req, env, ctx, { id }) => lib(env).sortBook(+id, (await body(req)).order || [])),
  'POST /api/edit/chapters': wrap(async (req, env) => { const b = await body(req); return lib(env).saveChapter({ ...b, book_id: +b.book_id, tags: tagsFrom(b) }); }),
  'PUT /api/edit/chapters/:id': wrap(async (req, env, ctx, { id }) => { const b = await body(req); return lib(env).saveChapter({ ...b, id: +id, tags: tagsFrom(b) }); }),
  'DELETE /api/edit/chapters/:id': wrap((req, env, ctx, { id }, url) => lib(env).deleteChapter(+id, { keepPages: url.searchParams.get('keep') === '1' })),
  'POST /api/edit/shelves': wrap(async (req, env) => { const b = await body(req); return lib(env).saveShelf({ ...b, books: (b.books || []).map(Number), tags: tagsFrom(b) }); }),
  'PUT /api/edit/shelves/:id': wrap(async (req, env, ctx, { id }) => { const b = await body(req); return lib(env).saveShelf({ ...b, id: +id, books: (b.books || []).map(Number), tags: tagsFrom(b) }); }),
  'DELETE /api/edit/shelves/:id': wrap((req, env, ctx, { id }) => lib(env).deleteShelf(+id)),
  'POST /api/edit/pages': wrap(async (req, env) => { const b = await body(req); return lib(env).createPage({ book_id: +b.book_id, chapter_id: b.chapter_id ? +b.chapter_id : null, name: b.name, html: b.html, markdown: b.markdown, editor: b.editor, template_id: b.template_id ? +b.template_id : null, tags: b.tags ? tagsFrom(b) : undefined }); }),
  'PUT /api/edit/pages/:id': wrap(async (req, env, ctx, { id }) => { const b = await body(req); return lib(env).savePage({ id: +id, name: b.name, html: b.html, markdown: b.markdown, editor: b.editor, summary: b.summary, tags: tagsFrom(b), template: b.template == null ? null : !!b.template, base: b.base == null ? null : +b.base }); }),
  'DELETE /api/edit/pages/:id': wrap((req, env, ctx, { id }) => lib(env).deletePage(+id)),
  'PUT /api/edit/pages/:id/draft': wrap(async (req, env, ctx, { id }) => { const b = await body(req); return lib(env).saveDraft({ id: +id, ...b }); }),
  'DELETE /api/edit/pages/:id/draft': wrap(async (req, env, ctx, { id }) => { const L = lib(env); const d = await L.pageForEdit(+id); if (d && !d.page.revision) { await L.deletePage(+id); await L.purge('page', +id); return { removed: true, book: d.book.slug }; } await L.discardDraft(+id); return { removed: false }; }),
  'PUT /api/edit/pages/:id/checks': wrap(async (req, env, ctx, { id }) => lib(env).setChecks(+id, (await body(req)).checks)),
  'POST /api/edit/pages/:id/move': wrap(async (req, env, ctx, { id }) => { const b = await body(req); const r = await lib(env).movePage({ id: +id, book_id: +b.book_id, chapter_id: b.chapter_id ? +b.chapter_id : null }); return { url: `/books/${r.book_slug}/page/${r.slug}` }; }),
  'POST /api/edit/pages/:id/copy': wrap(async (req, env, ctx, { id }) => { const b = await body(req); const r = await lib(env).copyPage({ id: +id, book_id: +b.book_id, chapter_id: b.chapter_id ? +b.chapter_id : null, name: b.name }); await lib(env).savePage({ id: r.id, summary: 'Copied' }); return { url: `/books/${r.book_slug}/page/${r.slug}` }; }),
  'POST /api/edit/pages/:id/restore': wrap(async (req, env, ctx, { id }) => lib(env).restoreRevision(+id, +(await body(req)).number)),
  'GET /api/edit/templates/:id': wrap((req, env, ctx, { id }) => lib(env).template(+id)),
  'POST /api/edit/favourites': wrap(async (req, env) => { const b = await body(req); return lib(env).setFavourite(b.kind, +b.id, !!b.on); }),
  'GET /api/edit/images': wrap((req, env, ctx, p, url) => lib(env).images(parseInt(url.searchParams.get('page'), 10) || 0)),
  'POST /api/edit/files': async (req, env, ctx, p, url) => {
    if (!env.FILES) return error(503, 'no_storage', 'File storage (the scout-files R2 bucket) is not connected yet');
    const size = +(req.headers.get('content-length') || 0);
    if (size > MAX_UPLOAD) return error(413, 'too_big', 'Files can be up to 25 MB');
    const name = (url.searchParams.get('name') || 'file').slice(0, 200);
    const kind = url.searchParams.get('kind') === 'file' ? 'file' : 'image';
    let type = (req.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim().slice(0, 100);
    if (kind === 'image' && !/^image\/(png|jpeg|gif|webp|avif|svg\+xml)$/.test(type)) return error(415, 'not_image', 'That is not a picture Scout can show (PNG, JPEG, GIF, WebP, AVIF or SVG)');
    const data = await req.arrayBuffer();
    if (data.byteLength > MAX_UPLOAD) return error(413, 'too_big', 'Files can be up to 25 MB');
    const id = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    await env.FILES.put(`files/${id}`, data, { httpMetadata: { contentType: type } });
    const f = await lib(env).addFile({ id, page_id: parseInt(url.searchParams.get('page'), 10) || null, kind, name, type, size: data.byteLength });
    return json({ ...f, url: `/files/${id}/${encodeURIComponent(name)}` });
  },
  'POST /api/edit/files/attach': wrap(async (req, env) => { const b = await body(req); return lib(env).attachFiles((b.ids || []).map(String).slice(0, 2000), +b.book_id); }),
  'DELETE /api/edit/files/:id': wrap((req, env, ctx, { id }) => lib(env).deleteFile(id)),
  'POST /api/edit/tidy': wrap(async (req, env) => { const b = await body(req); return lib(env).applyTidy({ covers: Array.isArray(b.covers) ? b.covers : [], shelves: Array.isArray(b.shelves) ? b.shelves : [], descriptions: Array.isArray(b.descriptions) ? b.descriptions : [], tags: Array.isArray(b.tags) ? b.tags : [] }); }),
  'POST /api/edit/bin/:action': wrap(async (req, env, ctx, { action }) => { const b = await body(req); const L = lib(env); return action === 'restore' ? L.restore(b.kind, +b.id) : L.purge(b.kind, +b.id); }),
  'POST /api/edit/import': wrap(async (req, env) => {
    const b = await body(req); const L = lib(env);
    if (b.into_book) { // pages into an existing book: one chapter per folder
      const items = b.books?.[0]?.items || []; const out = [];
      for (const it of items) {
        if (it.type === 'chapter') { const c = await L.saveChapter({ book_id: +b.into_book, name: it.name, description: it.description || '' }); for (const pg of it.pages || []) out.push(await importPage(L, +b.into_book, c.id, pg)); }
        else out.push(await importPage(L, +b.into_book, null, it));
      }
      return { pages: out.length };
    }
    return L.importBooks({ books: (b.books || []).slice(0, 50), source: String(b.source || 'Import').slice(0, 60) });
  }),
}, { prefix: '/api/edit/' });

async function importPage(L, bookId, chapterId, pg) {
  const made = await L.createPage({ book_id: bookId, chapter_id: chapterId, name: pg.name, html: pg.html, markdown: pg.markdown, editor: pg.markdown != null ? 'markdown' : 'wysiwyg', tags: pg.tags || [] });
  await L.savePage({ id: made.id, summary: 'Imported' });
  return made.id;
}

const publicApi = router({
  'GET /api/search': async (req, env, ctx, p, url) => {
    const who = await whoIs(req, env);
    const r = await lib(env).search(url.searchParams.get('q') || '', who, { limit: 12 });
    return json({ results: r.results.map((x) => ({ type: x.type, name: x.name, url: x.type === 'book' ? `/books/${x.slug}` : x.type === 'chapter' ? `/books/${x.book_slug}/chapter/${x.slug}` : `/books/${x.book_slug}/page/${x.slug}`, where: x.type === 'book' ? 'Book' : `${x.book_name}${x.chapter_name ? ` › ${x.chapter_name}` : ''}`, snip: (x.snip || '').replace(/[\u0001\u0002]/g, '') })) }, { cache: who ? 'private, no-store' : 'public, max-age=60' });
  },
}, { prefix: '/api/' });

// ---------- signed-out visitors: edge cache and rate limits (review 18 Dec 2026) ----------
// A visitor with no Access cookie sees only public books, so the page is the same for all of
// them: it is kept in this data centre's cache for a few minutes (the browser is still told
// no-cache, so the address bar never shows a stale copy for long). Edits reach signed-out
// visitors within PUBLIC_TTL. A cache miss counts against a per-visitor limit; search,
// export, print and table views (heavier, and what crawlers hammer) have a tighter one.
const PUBLIC_TTL = 300;
const HEAVY = /^\/(search$|api\/search$|books\/[^/]+\/(print|table|export\/[^/]+)$|books\/[^/]+\/page\/[^/]+\/export\/[^/]+$)/;
export function anonymous(request) {
  return !request.headers.get('cf-access-jwt-assertion') && !/(?:^|;\s*)CF_Authorization=/.test(request.headers.get('cookie') || '');
}
async function limited(binding, request) {
  if (!binding) return false;
  const { success } = await binding.limit({ key: request.headers.get('cf-connecting-ip') || 'x' });
  return !success;
}
async function publicRead(request, env, ctx, url) {
  const cache = globalThis.caches && globalThis.caches.default;
  const key = new Request(`${url.origin}${url.pathname}${url.search}`, { method: 'GET' });
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return clientCopy(hit, request);
  }
  const heavy = HEAVY.test(url.pathname.replace(/\/+$/, ''));
  if (await limited(heavy ? env.HEAVY_LIMIT : env.PUBLIC_LIMIT, request)) {
    return html(V.layout({ who: null, title: 'Slow down', url: url.pathname, noindex: true, body: V.messageView('Slow down a little', 'Too many pages at once. Try again in a minute.') }), { status: 429, headers: { 'retry-after': '60' } });
  }
  const res = await reader(request, env, ctx, url, null);
  if (cache && res.status === 200 && !/private|no-store/.test(res.headers.get('cache-control') || '')) {
    const keep = new Response(res.clone().body, res);
    keep.headers.set('cache-control', `public, max-age=${PUBLIC_TTL}`);
    keep.headers.set('x-scout-cc', res.headers.get('cache-control') || 'no-cache, no-transform');
    ctx.waitUntil(cache.put(key, keep).catch(() => {}));
  }
  return res;
}
// The cached copy, with the Cache-Control the browser would have had from a fresh render.
function clientCopy(hit, request) {
  const out = new Response(request.method === 'HEAD' ? null : hit.body, hit);
  out.headers.set('cache-control', out.headers.get('x-scout-cc') || 'no-cache, no-transform');
  out.headers.delete('x-scout-cc');
  return out;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (path.startsWith('/api/edit/')) {
        const who = await whoIs(request, env);
        if (!who) return error(401, 'signin', `Sign in first (${signinReason(request, env)})`);
        if (request.method !== 'GET' && request.headers.get(EDIT_HEADER) !== '1') return error(403, 'bad_origin', 'Send changes from Scout itself');
        await ensureSeed(env, lib(env));
        return (await editApi(request, env, ctx)) || error(404, 'not_found', 'Not found');
      }
      if (path.startsWith('/api/')) {
        const slow = await limited(env.HEAVY_LIMIT, request);
        if (slow) return error(429, 'rate_limited', 'Too many searches. Try again in a minute.', { headers: { 'retry-after': '60' } });
        return (await publicApi(request, env, ctx)) || error(404, 'not_found', 'Not found');
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
      const who = await whoIs(request, env);
      const fm = /^\/files\/([A-Za-z0-9_-]{8,40})(?:\/|$)/.exec(path);
      if (fm) return serveFile(request, env, fm[1], who);
      if (path === '/edit' || path.startsWith('/edit/')) return await editor(request, env, url, who);
      // Old static addresses like /18f/methods/ end with a slash; new ones don't.
      if (path.length > 1 && path.endsWith('/') && !path.startsWith('/18f/')) return redirect(path.replace(/\/+$/, '') + url.search, 301);
      if (!who && anonymous(request)) return await publicRead(request, env, ctx, url);
      return await reader(request, env, ctx, url, who);
    } catch (e) {
      console.error(`${request.method} ${path}:`, e && e.stack || e);
      return html(V.layout({ who: null, title: 'Something went wrong', url: path, body: V.messageView('Something went wrong', 'Scout hit a problem showing this page. Try again in a moment.') }), { status: 500 });
    }
  },
};

// Library.search() results as plain rows for another app: [{ kind, title, text, url }].
export function shapeFind({ results = [] } = {}) {
  return results.map((x) => ({
    kind: x.type === 'book' ? 'Book' : x.type === 'chapter' ? 'Chapter' : 'Page', title: x.name,
    text: x.type === 'book' ? '' : x.book_name || '',
    url: `${V.ORIGIN}/books/${x.book_slug}${x.type === 'book' ? '' : `/${x.type}/${x.slug}`}`,
  }));
}

// Private RPC for Adrian's other Workers (service binding SCOUT, entrypoint ScoutClip).
// Only his own Workers can reach it, so it needs no sign-in. Dogear's share button calls
// clip({ url, title, text, note }) to add the page to the private Inbox book.
export class ScoutClip extends WorkerEntrypoint {
  async clip(input = {}) {
    try {
      const L = lib(this.env); await ensureSeed(this.env, L);
      const r = await L.clip({ url: input.url, title: String(input.title || '').slice(0, 300), text: String(input.text || '').slice(0, 20000), note: String(input.note || '').slice(0, 2000) });
      return r.ok ? { ok: true, id: r.id, url: `${V.ORIGIN}${r.path}`, book: r.book } : r;
    } catch (e) {
      console.error('clip:', e && e.stack || e);
      return { ok: false, code: 'failed', error: 'Scout could not save that page' };
    }
  }
  // Dogear's quick find (only Adrian can use it there, so his private books are searched too):
  // { q, limit } -> { ok, results: [{ kind, title, text, url }] }.
  async search({ q, limit } = {}) {
    try {
      const L = lib(this.env); await ensureSeed(this.env, L);
      const r = await L.search(String(q || '').slice(0, 200), { owner: true }, { limit: Math.min(10, Math.max(1, Number(limit) || 5)) });
      return { ok: true, results: shapeFind(r) };
    } catch (e) {
      console.error('find:', e && e.stack || e);
      return { ok: false, code: 'failed', error: 'Scout could not search' };
    }
  }
}

// Private RPC for Kennel's weekly backups (service binding SCOUT, entrypoint ScoutBackup).
// The work runs in the Library Durable Object, which writes to the kennel-backups bucket.
export class ScoutBackup extends WorkerEntrypoint {
  async backup({ date } = {}) { const L = lib(this.env); await ensureSeed(this.env, L); await warmAllAssets(L); return L.backupTo(String(date || '')); }
  async restore({ date } = {}) { return lib(this.env).restoreFrom(String(date || '')); }
}
