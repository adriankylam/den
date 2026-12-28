// Scout's pages, rendered in the Worker. Every value from the Library is escaped here
// (esc) except page bodies, which were cleaned by html.js when they were saved.
import { esc } from './html.js';
import { icon } from './icons.js';
import { coverSvg } from './covers.js';
import { ASSETS } from './manifest.js';

export const SITE = 'Scout';
export const ORIGIN = 'https://scout.adrianlam.com';

const THEME_BTN = `<button class="mini-theme" type="button" data-mini-theme data-mode="system" aria-label="Theme: System" title="Theme">
        <svg data-icon="system" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path class="mini-fill" d="M12 3.5a8.5 8.5 0 0 1 0 17z"/></svg>
        <svg data-icon="light" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/></svg>
        <svg data-icon="dark" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>
        <span class="mini-theme-label">System</span>
      </button>`;

const HELP = (owner) => esc(JSON.stringify({
  groups: [
    ['Reading', [['/', 'Search'], ['Esc', 'Close search or a menu'], ['[ and ]', 'Previous and next page in a book'], ['F', 'Focus mode (hide the side panels)'], ['A', 'Reading settings']]],
    ...(owner ? [['Editing', [['E', 'Edit this page'], ['N', 'New page in this book'], ['Ctrl S', 'Save the page (in the editor)'], ['Ctrl Shift M', 'Switch rich text and Markdown']]]] : []),
  ],
  credits: 'Scout is a wiki of handbooks. Guide text comes from the sources credited on each book; the 18F Guides are public domain.',
}));

// <time> shows a date; the script turns it into "2 h ago" in the reader's time zone.
export function when(iso, { abs = false } = {}) {
  if (!iso) return '';
  const d = new Date(iso);
  const text = d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Melbourne' });
  return `<time datetime="${esc(iso)}"${abs ? ' data-abs' : ''}>${esc(text)}</time>`;
}

export function cover(c, uid, label = '') {
  return `<span class="cover">${coverSvg(c, { uid: `${uid}l`, label }).replace('<svg', '<svg class="cov-l"')}${coverSvg(c, { uid: `${uid}d`, dark: true, label }).replace('<svg', '<svg class="cov-d"')}</span>`;
}

const tagChip = (t, linked = true) => {
  const inner = `${t.value ? `<b>${esc(t.name)}</b>${esc(t.value)}` : esc(t.name)}`;
  if (!linked) return `<span class="tag">${inner}</span>`;
  const q = t.value ? `[${t.name}=${t.value}]` : `[${t.name}]`;
  return `<a class="tag" href="/search?q=${encodeURIComponent(q)}">${inner}</a>`;
};
export const tagList = (tags, linked = true) => (tags && tags.length ? `<span class="tags">${tags.map((t) => tagChip(t, linked)).join('')}</span>` : '');
const lockBadge = (b) => (b.visibility === 'public' ? `<span class="vis" title="Anyone can read this book">${icon('globe')}Public</span>` : `<span class="vis private" title="Only you can see this book">${icon('lock')}Private</span>`);
const pageUrl = (bookSlug, slug) => `/books/${bookSlug}/page/${slug}`;
const chapterUrl = (bookSlug, slug) => `/books/${bookSlug}/chapter/${slug}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function layout({ title, description = '', url = '/', body, who, crumbs = [], wide = false, bodyClass = '', scripts = [], book = null, noindex = false, status }) {
  const owner = !!who?.owner;
  const full = title === SITE ? `${SITE}: good handbooks, easy to read` : `${title} | ${SITE}`;
  const crumbHtml = crumbs.length ? `<nav class="crumbs" aria-label="Breadcrumb">${crumbs.map((c, i) => (i < crumbs.length - 1 ? `<a href="${esc(c.url)}">${esc(c.title)}</a><span aria-hidden="true">/</span>` : `<span aria-current="page">${esc(c.title)}</span>`)).join('')}</nav>` : '';
  const nav = (href, label, key) => `<a href="${href}"${url.startsWith(key) ? ' aria-current="true"' : ''}>${label}</a>`;
  return `<!doctype html>
<html lang="en" data-site="${SITE}"${owner ? ' data-owner' : ''}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(full)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="color-scheme" content="light dark">
  ${noindex || owner ? '<meta name="robots" content="noindex">' : ''}
  <meta property="og:title" content="${esc(full)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${ORIGIN}${esc(url)}">
  <link rel="canonical" href="${ORIGIN}${esc(url)}">
  <link rel="icon" href="/icons/icon.v5.svg" type="image/svg+xml">
  <link rel="icon" href="/icons/icon-32.v5.png" sizes="32x32">
  <link rel="apple-touch-icon" href="/icons/apple-touch-icon.v5.png">
  <link rel="stylesheet" href="/shared/mini-backup.1.0.0.css">
  <link rel="stylesheet" href="https://adrianlam.com/shared/1/mini.css">
  <script src="/shared/mini.1.5.0.js"></script>
  <meta name="mini-sw" content="/sw.js">
  <script src="/shared/mini-stats.1.2.0.js" defer></script>
  <script src="${ASSETS['prefs.js']}"></script>
  <link rel="stylesheet" href="${ASSETS['wiki.css']}">
</head>
<body class="${esc(bodyClass)}"${book ? ` data-book="${esc(book)}"` : ''}>
  <a class="sr-only" href="#main">Skip to content</a>
  <details class="mini-apps mini-apps--corner">
    <summary aria-label="Apps" title="Apps"><svg viewBox="0 0 18 18" aria-hidden="true" focusable="false"><circle cx="3" cy="3" r="1.8"/><circle cx="9" cy="3" r="1.8"/><circle cx="15" cy="3" r="1.8"/><circle cx="3" cy="9" r="1.8"/><circle cx="9" cy="9" r="1.8"/><circle cx="15" cy="9" r="1.8"/><circle cx="3" cy="15" r="1.8"/><circle cx="9" cy="15" r="1.8"/><circle cx="15" cy="15" r="1.8"/></svg></summary>
    <div class="mini-apps-menu">
      <iframe src="https://adrianlam.com/apps/" title="Apps" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-top-navigation-by-user-activation allow-popups allow-popups-to-escape-sandbox"></iframe>
      <p class="mini-apps-offline">You're offline. The app list needs a connection.</p>
      <div class="mini-apps-tools">
        ${THEME_BTN}
        <button class="mini-keys" type="button" data-mini-help aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)">?</button>
      </div>
    </div>
  </details>
  <header class="site-header mini-head">
    <div class="header-inner">
      <button type="button" class="icon-btn menu-btn" data-menu aria-label="Contents" aria-expanded="false" hidden>${icon('menu')}</button>
      <a class="brand mini-brand mini-brand--compact" href="/" aria-label="${SITE}: home" title="Home"><img class="mini-brand-icon" src="/icons/icon.v5.svg" alt="" width="28" height="28"><span class="mini-brand-name">${SITE}</span></a>
      <button type="button" class="search-open" data-search-open aria-label="Search">${icon('search')}<span>Search</span><kbd>/</kbd></button>
      <nav class="top-nav" aria-label="Library">${nav('/shelves', 'Shelves', '/shelves')}${nav('/books', 'Books', '/books')}${nav('/recent', 'Recent', '/recent')}${nav('/tags', 'Tags', '/tags')}</nav>
      <div class="header-actions">
        <button type="button" class="icon-btn" data-prefs aria-label="Reading settings" title="Reading settings (A)">${icon('aa')}</button>
        ${owner ? `<details class="new-menu"><summary class="btn small">${icon('plus')}<span>New</span></summary><div class="menu">${book ? `<a href="/edit/new/page?book=${esc(book)}" data-new-page>${icon('file')}Page in this book</a><a href="/edit/new/chapter?book=${esc(book)}">${icon('folder')}Chapter in this book</a>` : ''}<a href="/edit/new/book">${icon('book')}Book</a><a href="/edit/new/shelf">${icon('shelf')}Shelf</a><a href="/edit/new/inventory">${icon('tmpl')}Household inventory</a><hr><a href="/edit/tidy">${icon('sparkle')}Tidy library</a><a href="/edit/import">${icon('dl')}Import</a><a href="/edit/bin">${icon('bin')}Recycle bin</a></div></details>` : `<a class="icon-btn signin" href="/edit/signin?to=${encodeURIComponent(url)}" title="Sign in to edit" aria-label="Sign in to edit">${icon('signin')}</a>`}
      </div>
    </div>
  </header>
  <main id="main" tabindex="-1" class="${wide ? 'wide' : ''}">
    ${crumbHtml}
    ${body}
  </main>
  <footer class="site-foot">
    <p>${SITE} is a wiki of good handbooks. Each book credits its source; the 18F Guides are public domain. ${owner ? 'You are signed in.' : ''}</p>
  </footer>
  <dialog class="search-dialog" id="search-dialog" aria-label="Search">
    <form method="get" action="/search" class="search-form">${icon('search')}<input type="search" name="q" placeholder="Search pages, chapters and books" autocomplete="off" aria-label="Search" data-search-input><kbd>Esc</kbd></form>
    <div class="results" data-results role="listbox"></div>
    <p class="search-tips">Tips: <code>"exact words"</code> <code>[tag]</code> <code>[tag=value]</code> <code>{in:book}</code> <code>-word</code>. Enter for all results.</p>
  </dialog>
  <dialog class="prefs-dialog" id="prefs-dialog" aria-label="Reading settings">
    <h2>Reading settings</h2>
    <fieldset><legend>Text size</legend><div class="seg" data-pref="size"><button type="button" value="s">S</button><button type="button" value="m">M</button><button type="button" value="l">L</button><button type="button" value="xl">XL</button></div></fieldset>
    <fieldset><legend>Width</legend><div class="seg" data-pref="width"><button type="button" value="narrow">Narrow</button><button type="button" value="normal">Normal</button><button type="button" value="wide">Wide</button></div></fieldset>
    <fieldset><legend>Font</legend><div class="seg" data-pref="font"><button type="button" value="sans">Sans</button><button type="button" value="serif">Serif</button><button type="button" value="mono">Mono</button></div></fieldset>
    <fieldset><legend>Line spacing</legend><div class="seg" data-pref="leading"><button type="button" value="tight">Tight</button><button type="button" value="normal">Normal</button><button type="button" value="loose">Loose</button></div></fieldset>
    <label class="check"><input type="checkbox" data-pref-focus> Focus mode: hide the side panels (F)</label>
    <div class="row-end"><button type="button" class="btn" data-prefs-reset>Reset</button><button type="button" class="btn primary" data-close>Done</button></div>
  </dialog>
  <script src="${ASSETS['wiki.js']}" type="module"></script>
  ${scripts.map((s) => `<script src="${ASSETS[s]}" type="module"></script>`).join('\n  ')}
  <script type="application/json" id="mini-help">${HELP(owner)}</script>
</body>
</html>
`;
}

// ---------- pieces ----------
export function bookCard(b, i, { owner } = {}) {
  return `<li><a class="card book-card" href="/books/${esc(b.slug)}">${cover(b.cover, `b${b.id}x${i}`, b.name)}<span class="book-body"><strong>${esc(b.name)}</strong><span class="desc">${esc(b.description)}</span><small>${b.chapters ? `${plural(b.chapters, 'chapter')} · ` : ''}${plural(b.pages, 'page')}${owner ? ` ${b.visibility === 'public' ? icon('globe') : icon('lock')}` : ''}</small></span></a></li>`;
}
const bookGrid = (books, who, extra = '') => `<ul class="books">${books.map((b, i) => bookCard(b, i, { owner: who?.owner })).join('')}${extra}</ul>`;

const pageLine = (bookSlug, p, owner) => `<li class="pg${p.template ? ' is-template' : ''}"><a href="${pageUrl(bookSlug, esc(p.slug))}">${icon(p.has_checks ? 'checklist' : 'file')}<span>${esc(p.name)}</span></a>${p.template ? '<span class="badge">Template</span>' : ''}${owner && !p.revision ? '<span class="badge">New, not saved</span>' : owner && p.has_draft ? '<span class="badge">Draft</span>' : ''}${tagList(p.tags)}<span class="meta">${when(p.updated)}</span></li>`;

function contentsList(bookSlug, items, owner, { open = true } = {}) {
  return `<ol class="contents">${items.map((it) => {
    if (it.type === 'page') return pageLine(bookSlug, it, owner);
    return `<li class="ch"><details${open ? ' open' : ''}><summary>${icon('folder')}<a href="${chapterUrl(bookSlug, esc(it.slug))}">${esc(it.name)}</a>${it.description ? `<span class="desc">${esc(it.description)}</span>` : ''}<span class="meta">${plural(it.pages.length, 'page')}</span></summary><ol>${it.pages.map((p) => pageLine(bookSlug, p, owner)).join('')}</ol></details></li>`;
  }).join('')}</ol>`;
}

// The book's tree beside a page.
function sideTree(book, items, current) {
  const link = (p) => `<a href="${pageUrl(esc(book.slug), esc(p.slug))}"${p.id === current ? ' aria-current="page"' : ''}>${esc(p.name)}</a>`;
  return `<aside class="side" id="side" aria-label="${esc(book.name)} contents">
    <a class="side-book" href="/books/${esc(book.slug)}">${cover(book.cover, `s${book.id}`, '')}<span>${esc(book.name)}</span></a>
    <input class="side-filter" type="search" placeholder="Filter this book" aria-label="Filter this book" data-side-filter>
    <ul class="tree">${items.map((it) => {
      if (it.type === 'page') return `<li>${link(it)}</li>`;
      const open = it.pages.some((p) => p.id === current);
      return `<li class="branch${open ? ' open' : ''}"><div class="node"><button type="button" class="twist" aria-expanded="${open}" aria-label="Show pages in ${esc(it.name)}"></button><a class="group" href="${chapterUrl(esc(book.slug), esc(it.slug))}">${esc(it.name)}</a></div><ul>${it.pages.map((p) => `<li>${link(p)}</li>`).join('')}</ul></li>`;
    }).join('')}</ul>
  </aside>`;
}

const actions = (list) => `<div class="actions">${list.filter(Boolean).join('')}</div>`;
const btn = (href, ic, label, cls = '') => `<a class="btn ${cls}" href="${href}">${icon(ic)}<span>${label}</span></a>`;
const bbtn = (attrs, ic, label, cls = '') => `<button type="button" class="btn ${cls}" ${attrs}>${icon(ic)}<span>${label}</span></button>`;

// ---------- views ----------
export function homeView(d, who) {
  const owner = !!who?.owner;
  const recent = d.recent.length ? `<section class="panel"><h2 class="sub">Recently updated</h2><ul class="list">${d.recent.map((p) => `<li><a href="${pageUrl(esc(p.book_slug), esc(p.slug))}">${esc(p.name)}</a><small>${esc(p.book_name)}${p.chapter_name ? ` › ${esc(p.chapter_name)}` : ''} · ${when(p.updated)}</small></li>`).join('')}</ul><a class="more" href="/recent">All recent changes</a></section>` : '';
  const favs = owner && d.favourites.length ? `<section class="panel"><h2 class="sub">Favourites</h2><ul class="list">${d.favourites.map((f) => `<li><a href="${f.kind === 'page' ? pageUrl(esc(f.book_slug), esc(f.slug)) : `/books/${esc(f.slug)}`}">${icon('star', 'fav')} ${esc(f.name)}</a>${f.book_name ? `<small>${esc(f.book_name)}</small>` : ''}</li>`).join('')}</ul></section>` : '';
  const dueLabel = (k) => ({ 'review by': 'Review', 'warranty until': 'Warranty ends', expires: 'Expires' })[k.toLowerCase()] || k;
  const today = new Date().toISOString().slice(0, 10);
  const due = owner && d.due?.length ? `<section class="panel due"><h2 class="sub">Coming up</h2><ul class="list">${d.due.map((x) => `<li><a href="${pageUrl(esc(x.book_slug), esc(x.slug))}">${esc(x.name)}</a><small class="${x.date < today ? 'late' : ''}">${esc(dueLabel(x.kind))} ${x.date < today ? 'was due' : 'by'} ${esc(dueDate(x.date))} · ${esc(x.book_name)}</small></li>`).join('')}</ul></section>` : '';
  const drafts = owner && d.drafts.length ? `<section class="panel"><h2 class="sub">Your drafts</h2><ul class="list">${d.drafts.map((p) => `<li><a href="/edit/page/${p.id}">${esc(p.name)}</a><small>${esc(p.book_name)} · ${when(p.updated)}</small></li>`).join('')}</ul></section>` : '';
  const shelves = d.shelves.map((s) => `<section class="shelf"><div class="shelf-head"><h2><a href="/shelves/${esc(s.slug)}">${esc(s.name)}</a></h2>${tagList(s.tags)}<a class="more" href="/shelves/${esc(s.slug)}">Open shelf</a></div>${s.books.length ? bookGrid(s.books, who) : '<p class="empty">No books on this shelf yet.</p>'}</section>`).join('');
  const loose = d.loose.length ? `<section class="shelf"><div class="shelf-head"><h2>${d.shelves.length ? 'Not on a shelf' : 'Books'}</h2></div>${bookGrid(d.loose, who)}</section>` : '';
  const empty = !d.shelves.length && !d.loose.length ? `<section class="panel empty"><p>${owner ? 'The wiki is empty. Make a book to start.' : 'Nothing here yet.'}</p>${owner ? btn('/edit/new/book', 'plus', 'New book', 'primary') : ''}</section>` : '';
  return `<section class="hero"><div><p class="eyebrow">${owner ? 'Your wiki' : 'A wiki of handbooks'}</p><h1>Good handbooks, easy to read.</h1>
    <p class="lead">${plural(d.stats.shelves, 'shelf', 'shelves')} · ${plural(d.stats.books, 'book')} · ${plural(d.stats.pages, 'page')}. Every page is searchable, works on a phone, and has a dark mode.</p></div>
    ${actions([`<button type="button" class="btn" data-search-open>${icon('search')}<span>Search</span><kbd>/</kbd></button>`, owner && btn('/edit/new/shelf', 'shelf', 'New shelf'), owner && btn('/edit/new/book', 'plus', 'New book', 'primary')])}</section>
    <div class="home">${'<div class="home-main">' + shelves + loose + empty + '</div>'}<div class="home-side">${due}${drafts}${recent}${favs}</div></div>`;
}

export function shelvesView(d, who) {
  return `<section class="page-head"><p class="eyebrow">Library</p><h1>Shelves</h1><p class="lead">Shelves group books. A book can sit on more than one shelf.</p>${who?.owner ? actions([btn('/edit/new/shelf', 'plus', 'New shelf', 'primary')]) : ''}</section>
  ${d.shelves.map((s) => `<section class="shelf"><div class="shelf-head"><h2><a href="/shelves/${esc(s.slug)}">${esc(s.name)}</a></h2><span class="meta">${plural(s.books.length, 'book')}</span>${who?.owner ? `<a class="more" href="/edit/shelf/${s.id}">Edit</a>` : ''}</div>${s.description ? `<p class="muted">${esc(s.description)}</p>` : ''}${bookGrid(s.books, who)}</section>`).join('') || '<p class="empty">No shelves yet.</p>'}`;
}

export function shelfView(s, who) {
  return `<section class="page-head"><p class="eyebrow">Shelf</p><h1>${esc(s.name)}</h1>${s.description ? `<p class="lead">${esc(s.description)}</p>` : ''}${tagList(s.tags)}
  ${who?.owner ? actions([btn(`/edit/shelf/${s.id}`, 'edit', 'Edit shelf'), btn(`/edit/new/book?shelf=${s.id}`, 'plus', 'New book on this shelf', 'primary')]) : ''}</section>
  ${s.books.length ? bookGrid(s.books, who) : '<p class="empty">No books on this shelf yet.</p>'}`;
}

export function booksView(books, who) {
  return `<section class="page-head"><p class="eyebrow">Library</p><h1>Books</h1><p class="lead">${plural(books.length, 'book')}, A to Z.</p>${who?.owner ? actions([btn('/edit/new/book', 'plus', 'New book', 'primary')]) : ''}</section>${bookGrid(books, who)}`;
}

export function bookView(r, who) {
  const b = r.book; const owner = !!who?.owner;
  const pages = r.items.flatMap((i) => (i.type === 'chapter' ? i.pages : [i])).map((p) => pageUrl(b.slug, p.slug));
  return `<div class="book-layout"><div>
    <section class="book-head">${cover(b.cover, `h${b.id}`, b.name)}<div><p class="eyebrow">Book${r.shelves.length ? ` · ${r.shelves.map((s) => `<a href="/shelves/${esc(s.slug)}">${esc(s.name)}</a>`).join(', ')}` : ''}</p><h1>${esc(b.name)}</h1>${b.description ? `<p class="lead">${esc(b.description)}</p>` : ''}</div></section>
    ${actions([
      owner && `<a class="btn primary" href="/edit/new/page?book=${esc(b.slug)}" data-new-page>${icon('plus')}<span>New page</span></a>`,
      owner && btn(`/edit/new/chapter?book=${esc(b.slug)}`, 'folder', 'New chapter'),
      owner && btn(`/edit/book/${b.id}`, 'edit', 'Edit book'),
      owner && btn(`/edit/book/${b.id}/sort`, 'sort', 'Sort'),
      btn(`/books/${esc(b.slug)}/table`, 'table', 'Table'),
      `<details class="menu-btn-wrap"><summary class="btn">${icon('dl')}<span>Export</span></summary><div class="menu"><a href="/books/${esc(b.slug)}/print">${icon('printer')}Print or save as PDF</a><a href="/books/${esc(b.slug)}/export/epub">${icon('book')}EPUB e-book</a><a href="/books/${esc(b.slug)}/export/md">${icon('md')}Markdown (zip)</a><a href="/books/${esc(b.slug)}/export/html">${icon('code')}Web pages (zip)</a></div></details>`,
      `<button type="button" class="btn" data-offline-book data-pages="${esc(JSON.stringify(pages))}">${icon('offline')}<span>Save for offline</span></button>`,
      owner && `<button type="button" class="btn${r.favourite ? ' on' : ''}" data-fav="book:${b.id}" aria-pressed="${r.favourite}">${icon('star')}<span>Favourite</span></button>`,
    ])}
    ${r.items.length ? contentsList(b.slug, r.items, owner) : `<p class="empty">This book is empty.${owner ? ' Add a page or a chapter.' : ''}</p>`}
  </div>
  <aside class="book-side">
    <section class="panel"><h2 class="sub">Book</h2><dl class="facts">${owner ? `<dt>Visibility</dt><dd>${lockBadge(b)}</dd>` : ''}<dt>Chapters</dt><dd>${r.items.filter((i) => i.type === 'chapter').length}</dd><dt>Pages</dt><dd>${r.count}</dd><dt>Updated</dt><dd>${when(b.updated)}</dd></dl></section>
    ${r.tags.length ? `<section class="panel"><h2 class="sub">Tags</h2>${tagList(r.tags)}</section>` : ''}
    ${b.credit ? `<section class="panel"><h2 class="sub">Credit</h2><p class="muted small">${esc(b.credit)}</p></section>` : ''}
    ${owner && r.activity.length ? `<section class="panel"><h2 class="sub">Activity</h2><ul class="list small">${r.activity.map((a) => `<li>${esc(a.action)} ${esc(a.kind)} <b>${esc(a.name)}</b><small>${when(a.at)}</small></li>`).join('')}</ul></section>` : ''}
    <form class="panel search-in" action="/search" method="get"><h2 class="sub">Search this book</h2><input type="search" name="q" aria-label="Search this book" placeholder="Words…"><input type="hidden" name="in" value="${esc(b.slug)}"></form>
  </aside></div>`;
}

export function chapterView(r, who) {
  const b = r.book; const c = r.chapter; const owner = !!who?.owner;
  return `<section class="page-head"><p class="eyebrow">Chapter · <a href="/books/${esc(b.slug)}">${esc(b.name)}</a></p><h1>${esc(c.name)}</h1>${c.description ? `<p class="lead">${esc(c.description)}</p>` : ''}${tagList(c.tags)}
  ${owner ? actions([`<a class="btn primary" href="/edit/new/page?book=${esc(b.slug)}&chapter=${c.id}" data-new-page>${icon('plus')}<span>New page</span></a>`, btn(`/edit/chapter/${c.id}`, 'edit', 'Edit chapter')]) : ''}</section>
  ${c.pages.length ? `<ol class="contents">${c.pages.map((p) => pageLine(b.slug, p, owner)).join('')}</ol>` : '<p class="empty">No pages in this chapter yet.</p>'}`;
}

export function pageView(r, who) {
  const { book: b, page: p, chapter: c } = r; const owner = !!who?.owner;
  const toc = p.headings.filter((h) => h.level === 2 || h.level === 3);
  const url = pageUrl(b.slug, p.slug);
  const hasChecks = /class="[^"]*checklist/.test(p.html);
  return `<div class="doc">
    ${sideTree(b, r.items, p.id)}
    <article class="page" data-page="${p.id}"${hasChecks ? ` data-checks="${esc(JSON.stringify(p.checks || null))}"` : ''}>
      <p class="eyebrow"><a href="/books/${esc(b.slug)}">${esc(b.name)}</a>${c ? ` · <a href="${chapterUrl(esc(b.slug), esc(c.slug))}">${esc(c.name)}</a>` : ''}</p>
      <h1>${esc(p.name)}</h1>
      ${p.shownRevision ? `<p class="notice">You're looking at revision ${p.shownRevision}. <a href="${url}">See the current page</a> or <a href="${url}/revisions">compare revisions</a>.</p>` : ''}
      <div class="page-meta">${owner ? `<span>Revision ${p.revision}${p.has_draft ? ' · <a href="/edit/page/' + p.id + '">you have a draft</a>' : ''}</span>` : ''}<span>Updated ${when(p.updated)}</span>${tagList(r.tags)}</div>
      ${actions([
        owner && `<a class="btn primary" href="/edit/page/${p.id}" data-edit>${icon('edit')}<span>Edit</span></a>`,
        owner && btn(`${url}/revisions`, 'hist', 'Revisions'),
        `<details class="menu-btn-wrap"><summary class="btn">${icon('dl')}<span>Export</span></summary><div class="menu"><a href="${url}/export/html">${icon('code')}Web page (.html)</a><a href="${url}/export/md">${icon('md')}Markdown (.md)</a><a href="${url}/export/txt">${icon('file')}Plain text (.txt)</a><button type="button" data-print>${icon('printer')}Print or save as PDF</button></div></details>`,
        owner && `<button type="button" class="btn icon-only${r.favourite ? ' on' : ''}" data-fav="page:${p.id}" aria-pressed="${r.favourite}" title="Favourite" aria-label="Favourite">${icon('star')}</button>`,
        `<button type="button" class="btn icon-only" data-copy-link title="Copy link" aria-label="Copy link">${icon('link')}</button>`,
        owner && `<details class="menu-btn-wrap"><summary class="btn icon-only" aria-label="More">${icon('more')}</summary><div class="menu"><a href="/edit/page/${p.id}/move">${icon('move')}Move</a><a href="/edit/page/${p.id}/copy">${icon('copy')}Copy</a><button type="button" data-delete="page:${p.id}" data-after="/books/${esc(b.slug)}">${icon('bin')}Delete</button></div></details>`,
      ])}
      ${toc.length > 2 ? `<details class="toc-inline"><summary>On this page</summary><ul>${toc.map((h) => `<li class="l${h.level}"><a href="#${esc(h.id)}">${esc(h.text)}</a></li>`).join('')}</ul></details>` : ''}
      ${hasChecks ? `<div class="checks-bar" hidden><span data-checks-count></span><button type="button" class="btn small" data-checks-reset>${icon('reset')}<span>Untick all</span></button></div>` : ''}
      <div class="prose">${p.html}</div>
      ${r.attachments.length ? `<section class="attachments"><h2 class="sub">Attachments</h2><ul>${r.attachments.map((f) => `<li><a href="/files/${esc(f.id)}/${encodeURIComponent(f.name)}">${icon('clip')}${esc(f.name)}</a> <small>${Math.max(1, Math.round(f.size / 1024))} KB</small></li>`).join('')}</ul></section>` : ''}
      <nav class="pager" aria-label="Previous and next page">
        ${r.prev ? `<a class="prev" href="${pageUrl(esc(b.slug), esc(r.prev.slug))}" rel="prev"><span>Previous</span>${esc(r.prev.name)}</a>` : '<span></span>'}
        ${r.next ? `<a class="next" href="${pageUrl(esc(b.slug), esc(r.next.slug))}" rel="next"><span>Next</span>${esc(r.next.name)}</a>` : '<span></span>'}
      </nav>
      ${b.credit ? `<aside class="credit">${esc(b.credit)}</aside>` : ''}
    </article>
    <aside class="toc" aria-label="On this page">
      ${toc.length ? `<p>On this page</p><ul>${toc.map((h) => `<li class="l${h.level}"><a href="#${esc(h.id)}">${esc(h.text)}</a></li>`).join('')}</ul>` : ''}
      ${r.backlinks.length ? `<p>Linked from</p><ul>${r.backlinks.map((l) => `<li><a href="${pageUrl(esc(l.book_slug), esc(l.slug))}">${esc(l.name)}</a></li>`).join('')}</ul>` : ''}
    </aside>
  </div>`;
}

const typeIcon = { page: 'file', chapter: 'folder', book: 'book' };
export function searchView(q, r, who, facets) {
  const mark = (s) => esc(s || '').replace(/\u0001/g, '<mark>').replace(/\u0002/g, '</mark>');
  const results = r.results.map((x) => {
    const href = x.type === 'book' ? `/books/${esc(x.slug)}` : x.type === 'chapter' ? chapterUrl(esc(x.book_slug), esc(x.slug)) : pageUrl(esc(x.book_slug), esc(x.slug));
    const where = x.type === 'book' ? 'Book' : `${esc(x.book_name)}${x.chapter_name ? ` › ${esc(x.chapter_name)}` : ''}${x.type === 'chapter' ? ' · chapter' : ''}`;
    return `<li class="card result"><a href="${href}">${icon(typeIcon[x.type])}<strong>${esc(x.name)}</strong></a><div class="where">${where} ${tagList(x.tags)}</div>${x.snip ? `<p>${mark(x.snip)}${x.snip.length >= 200 ? '…' : ''}</p>` : ''}</li>`;
  }).join('');
  const chk = (name, val, label, on) => `<label class="check"><input type="checkbox" name="${name}" value="${val}"${on ? ' checked' : ''}> ${label}</label>`;
  const types = r.query.types;
  return `<div class="search-layout">
    <form class="filters" method="get" action="/search" data-filters>
      <input type="hidden" name="q" value="${esc(q)}">
      <h2 class="sub">Type</h2>${chk('type', 'page', 'Pages', !types.length || types.includes('page'))}${chk('type', 'chapter', 'Chapters', !types.length || types.includes('chapter'))}${chk('type', 'book', 'Books', !types.length || types.includes('book'))}
      <h2 class="sub">Book</h2><select name="in"><option value="">All books</option>${facets.books.map((b) => `<option value="${esc(b.slug)}"${r.query.in === b.slug ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
      <h2 class="sub">Updated</h2>${['', 'week', 'month'].map((v) => `<label class="check"><input type="radio" name="updated" value="${v}"${(r.query.updated || '') === v ? ' checked' : ''}> ${v ? `This ${v}` : 'Any time'}</label>`).join('')}
      <h2 class="sub">Other</h2>${who?.owner ? chk('is', 'favourite', 'Only my favourites', r.query.is.includes('favourite')) + chk('is', 'draft', 'Has a draft', r.query.is.includes('draft')) + chk('is', 'template', 'Templates', r.query.is.includes('template')) : ''}${chk('is', 'attachments', 'Has attachments', r.query.is.includes('attachments'))}
      <button class="btn small" type="submit">Apply</button>
    </form>
    <div>
      <form class="big-search" method="get" action="/search">${icon('search')}<input type="search" name="q" value="${esc(q)}" aria-label="Search" placeholder="Search the wiki" autofocus></form>
      ${who?.owner ? `<form class="ask card" data-ask><label for="ask-q">${icon('sparkle')} <b>Ask the wiki</b> <span class="muted small">An AI answer from your pages, with links. Uses the free Workers AI allowance.</span></label><div class="ask-row"><input id="ask-q" name="question" maxlength="500" placeholder="How do I reset the dishwasher?" value="${esc(q && !/[[\]{}"]/.test(q) && /\s\S+\s/.test(q) ? q : '')}"><button class="btn primary" type="submit">Ask</button></div><div class="ask-answer" data-ask-answer hidden></div></form>` : ''}
      <p class="search-tips">Tips: <code>"exact words"</code> <code>[tag]</code> <code>[tag=value]</code> <code>{in:book}</code> <code>{type:page}</code> <code>-word</code></p>
      ${q.trim() ? `<p class="muted small">${plural(r.results.length, 'result')}${r.results.length >= 30 ? ' (the first 30)' : ''}${r.query.loosened ? '. No page has every word, so these have some of them.' : ''}</p>` : ''}
      ${results ? `<ol class="results-list">${results}</ol>` : q.trim() ? '<p class="empty">Nothing found. Try fewer or different words.</p>' : ''}
      ${!q.trim() && facets.tags.length ? `<h2 class="sub">Popular tags</h2>${tagList(facets.tags.slice(0, 30))}` : ''}
    </div></div>`;
}

export function tagsView(index) {
  const by = new Map();
  for (const t of index) { if (!by.has(t.name)) by.set(t.name, []); by.get(t.name).push(t); }
  return `<section class="page-head"><p class="eyebrow">Library</p><h1>Tags</h1><p class="lead">Tags on pages. Pick one to see its pages.</p></section>
  <div class="tag-index">${[...by].map(([name, vals]) => `<section class="panel"><h2><a href="/search?q=${encodeURIComponent(`[${name}]`)}">${esc(name)}</a> <small>${vals.reduce((a, v) => a + v.n, 0)}</small></h2>${vals.some((v) => v.value) ? `<ul class="tags">${vals.filter((v) => v.value).map((v) => `<li><a class="tag" href="/search?q=${encodeURIComponent(`[${name}=${v.value}]`)}">${esc(v.value)} <small>${v.n}</small></a></li>`).join('')}</ul>` : ''}</section>`).join('') || '<p class="empty">No tags yet.</p>'}</div>`;
}

export function recentView(r, who) {
  const row = (p, t) => `<li><a href="${pageUrl(esc(p.book_slug), esc(p.slug))}">${esc(p.name)}</a><small>${esc(p.book_name)}${p.chapter_name ? ` › ${esc(p.chapter_name)}` : ''} · ${when(t)}</small></li>`;
  return `<section class="page-head"><p class="eyebrow">Library</p><h1>Recent</h1></section>
  <div class="cols">
    <section class="panel"><h2 class="sub">Recently updated pages</h2><ul class="list">${r.updated.map((p) => row(p, p.updated)).join('')}</ul></section>
    ${who?.owner ? `<section class="panel"><h2 class="sub">Recently viewed</h2><ul class="list">${r.viewed.map((p) => row(p, p.viewed)).join('') || '<li class="empty">Nothing yet.</li>'}</ul></section>
    <section class="panel"><h2 class="sub">Activity</h2><ul class="list small">${r.activity.map((a) => `<li>${esc(a.action)} ${esc(a.kind)} <b>${esc(a.name)}</b>${a.detail ? ` · ${esc(a.detail)}` : ''}<small>${when(a.at)}</small></li>`).join('')}</ul></section>` : ''}
  </div>`;
}

export function revisionsView(r, cmp, sel) {
  const p = r.page; const url = pageUrl(p.book_slug, p.slug);
  return `<section class="page-head"><p class="eyebrow"><a href="/books/${esc(p.book_slug)}">${esc(p.book_name)}</a> · <a href="${url}">${esc(p.name)}</a></p><h1>Revisions</h1><p class="lead">Every save is kept. Compare two, look at an old one, or restore it. Restoring adds a new revision, so nothing is lost.</p></section>
  <div class="rev-layout">
    <ol class="card rev-list">${r.revisions.map((v) => `<li class="${sel.b === v.number ? 'on' : ''}"><a href="${url}/revisions?a=${Math.max(1, v.number - 1)}&b=${v.number}"><b>Revision ${v.number}</b>${v.number === p.revision ? ' <span class="badge">current</span>' : ''}<small>${when(v.created)}${v.summary ? ` · ${esc(v.summary)}` : ''}</small></a></li>`).join('')}</ol>
    ${cmp ? `<section class="card diff"><div class="diff-head"><b>Revision ${cmp.a} → ${cmp.b}</b><span class="muted small">${plural(cmp.added, 'word')} added, ${cmp.removed} removed</span><span class="grow"></span>${btn(`${url}?revision=${cmp.a}`, 'eye', `View revision ${cmp.a}`)}${cmp.a !== p.revision ? `<button type="button" class="btn" data-restore="${p.id}:${cmp.a}">${icon('restore')}<span>Restore revision ${cmp.a}</span></button>` : ''}</div>
    ${cmp.nameA !== cmp.nameB ? `<p class="muted">Title: <del>${esc(cmp.nameA)}</del> <ins>${esc(cmp.nameB)}</ins></p>` : ''}<div class="prose">${cmp.html}</div></section>` : '<section class="card diff"><p class="empty">This page has only one revision.</p></section>'}
  </div>`;
}

export function printView(r, pages) {
  const b = r.book;
  const toc = r.items.map((it) => (it.type === 'chapter' ? `<li>${esc(it.name)}<ol>${it.pages.map((p) => `<li><a href="#p-${p.id}">${esc(p.name)}</a></li>`).join('')}</ol></li>` : `<li><a href="#p-${it.id}">${esc(it.name)}</a></li>`)).join('');
  const body = r.items.map((it) => (it.type === 'chapter' ? `<section class="print-chapter"><h1 class="chapter-title">${esc(it.name)}</h1>${it.description ? `<p class="lead">${esc(it.description)}</p>` : ''}${it.pages.map((p) => pageBlock(pages.get(p.id))).join('')}</section>` : pageBlock(pages.get(it.id)))).join('');
  function pageBlock(p) { if (!p) return ''; return `<article class="print-page" id="p-${p.id}"><h2 class="page-title">${esc(p.name)}</h2><div class="prose">${p.html.replace(/ id="/g, ` id="p${p.id}-`).replace(/href="#/g, `href="#p${p.id}-`)}</div></article>`; }
  return `<div class="print-book"><p class="print-note no-print">This is the whole book on one page. Use your browser's Print command and choose "Save as PDF". <button type="button" class="btn primary" data-print>${icon('printer')}<span>Print or save as PDF</span></button></p>
  <section class="print-cover">${cover(b.cover, 'pc', b.name)}<h1>${esc(b.name)}</h1><p class="lead">${esc(b.description)}</p>${b.credit ? `<p class="muted small">${esc(b.credit)}</p>` : ''}</section>
  <nav class="print-toc"><h2>Contents</h2><ol>${toc}</ol></nav>${body}</div>`;
}

export function messageView(title, text, link) {
  return `<section class="page-head"><h1>${esc(title)}</h1><p class="lead">${text}</p>${link ? `<p><a class="btn primary" href="${esc(link.url)}">${esc(link.label)}</a></p>` : ''}</section>`;
}

// "12 Mar 2027" from "2027-03-12".
export function dueDate(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(+d) ? iso : d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

// A book as a table: a row per page, a column per tag (the household inventory view).
export function tableView(t, who, { sort = '', dir = 'asc' } = {}) {
  const b = t.book;
  const key = sort.toLowerCase();
  const rows = [...t.rows];
  if (key) rows.sort((x, y) => { const a = key === 'name' ? x.name : x.tags[key] ?? ''; const c = key === 'name' ? y.name : y.tags[key] ?? ''; const n = String(a).localeCompare(String(c), 'en', { numeric: true }); return dir === 'desc' ? -n : n; });
  const head = (label, k) => { const on = key === k.toLowerCase(); const next = on && dir === 'asc' ? 'desc' : 'asc'; return `<th scope="col"${on ? ` aria-sort="${dir === 'asc' ? 'ascending' : 'descending'}"` : ''}><a href="?sort=${encodeURIComponent(k)}&amp;dir=${next}">${esc(label)}${on ? (dir === 'asc' ? ' ▲' : ' ▼') : ''}</a></th>`; };
  const today = new Date().toISOString().slice(0, 10);
  const cell = (col, v) => { if (v == null) return '<td></td>'; const date = /^\d{4}-\d{2}-\d{2}/.test(v); const late = date && /review|warranty|expires/i.test(col) && v.slice(0, 10) < today; return `<td${late ? ' class="late"' : ''}>${esc(date ? dueDate(v.slice(0, 10)) : v)}</td>`; };
  return `<section class="page-head"><p class="eyebrow"><a href="/books/${esc(b.slug)}">${esc(b.name)}</a></p><h1>Table view</h1><p class="lead">${plural(rows.length, 'page')}. Columns are the pages' tags; click a heading to sort.</p>
    ${actions([btn(`/books/${esc(b.slug)}`, 'book', 'Back to the book'), who?.owner && `<a class="btn primary" href="/edit/new/page?book=${esc(b.slug)}" data-new-page>${icon('plus')}<span>New page</span></a>`])}</section>
    ${rows.length ? `<div class="table-wrap card"><table class="book-table"><thead><tr>${head('Page', 'name')}${t.rows.some((r) => r.chapter_name) ? '<th scope="col">Chapter</th>' : ''}${t.columns.map((c) => head(c, c)).join('')}</tr></thead><tbody>${rows.map((r) => `<tr><th scope="row"><a href="${pageUrl(esc(b.slug), esc(r.slug))}">${esc(r.name)}</a></th>${t.rows.some((x) => x.chapter_name) ? `<td>${esc(r.chapter_name || '')}</td>` : ''}${t.columns.map((c) => cell(c, r.tags[c.toLowerCase()])).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="empty">No pages yet.</p>'}`;
}
