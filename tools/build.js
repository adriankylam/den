#!/usr/bin/env node
/*
 * Build the site into public/ from content/<source>/ and src/.
 *
 *   node tools/build.js           # write public/
 *   node tools/build.js --check   # fail if public/ is out of date (CI)
 *
 * Each folder in content/ is one source of guides (content/18f/ comes from
 * sources/18f/import.js). A source has a source.json (name, licence, guides
 * and their navigation) and pages/*.json (title, headings, text, html).
 * Adding another source means writing an importer that produces the same
 * shape; nothing here needs to change.
 *
 * Every page is a plain HTML file, so the site works without JavaScript;
 * the script adds search, the theme switch and the phone menu.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const CONTENT = path.join(ROOT, 'content');
const PUB = path.join(ROOT, 'public');
const SITE = 'Scout';
const ORIGIN = 'https://scout.adrianlam.com';
const check = process.argv.includes('--check');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);

/* ---------- output: collect every file, then write or compare ---------- */

const out = new Map(); // path under public/ -> string or Buffer
const put = (rel, data) => out.set(rel, data);

function asset(name, data) { // content-hashed name, cached for a year
  const ext = path.extname(name); const base = name.slice(0, -ext.length);
  const rel = `assets/${base}.${hash(data)}${ext}`;
  put(rel, data);
  return '/' + rel;
}

/* ---------- load the sources ---------- */

const sources = fs.readdirSync(CONTENT).filter((d) => fs.existsSync(path.join(CONTENT, d, 'source.json'))).sort().map((id) => {
  const src = JSON.parse(fs.readFileSync(path.join(CONTENT, id, 'source.json'), 'utf8'));
  const dir = path.join(CONTENT, id, 'pages');
  const pages = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  src.pages = new Map(pages.map((p) => [p.url, p]));
  return src;
});

/* ---------- shared pieces ---------- */

const css = asset('site.css', fs.readFileSync(path.join(ROOT, 'src', 'site.css')));
const pages = []; // every page, for search and the sitemap
for (const s of sources) for (const p of s.pages.values()) pages.push({ s, p });

const THEME_BTN = `<button class="mini-theme" type="button" data-mini-theme data-mode="system" aria-label="Theme: System" title="Theme">
        <svg data-icon="system" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path class="mini-fill" d="M12 3.5a8.5 8.5 0 0 1 0 17z"/></svg>
        <svg data-icon="light" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/></svg>
        <svg data-icon="dark" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>
        <span class="mini-theme-label">System</span>
      </button>`;
const HELP = JSON.stringify({
  groups: [['Reading', [['/', 'Search all guides'], ['Esc', 'Close search'], ['↑ ↓, Enter', 'Pick a search result'], ['[ and ]', 'Previous and next page in a guide']]]],
  credits: 'Guide text comes from the public-domain sources credited on each page.'
}, null, 1);

function layout({ title, description, url, body, crumbs = [], wide = false, js }) {
  const full = title === SITE ? `${SITE}: a library of public-domain handbooks` : `${title} | ${SITE}`;
  const crumbHtml = crumbs.length ? `<nav class="crumbs" aria-label="Breadcrumb">${crumbs.map((c, i) => (i < crumbs.length - 1 ? `<a href="${c.url}">${esc(c.title)}</a><span aria-hidden="true">/</span>` : `<span aria-current="page">${esc(c.title)}</span>`)).join('')}</nav>` : '';
  return `<!doctype html>
<html lang="en" data-site="${SITE}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(full)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="color-scheme" content="light dark">
  <meta property="og:title" content="${esc(full)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${ORIGIN}${url}">
  <link rel="canonical" href="${ORIGIN}${url}">
  <link rel="icon" href="/icons/icon.v4.svg" type="image/svg+xml">
  <link rel="icon" href="/icons/icon-32.v4.png" sizes="32x32">
  <link rel="apple-touch-icon" href="/icons/apple-touch-icon.v4.png">
  <link rel="stylesheet" href="https://adrianlam.com/shared/1/mini.css">
  <script src="/shared/mini.1.4.0.js"></script>
  <meta name="mini-sw" content="/sw.js">
  <script src="/shared/mini-stats.1.2.0.js" defer></script>
  <link rel="stylesheet" href="${css}">
</head>
<body>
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
      <a class="brand mini-brand mini-brand--compact" href="/" aria-label="${SITE}: all guides" title="All guides"><img class="mini-brand-icon" src="/icons/icon.v4.svg" alt="" width="28" height="28"><span class="mini-brand-name">${SITE}</span></a>
      <button type="button" class="search-open" data-search-open aria-label="Search all guides">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
        <span>Search all guides</span><kbd>/</kbd>
      </button>
      <div class="header-actions">
        <button type="button" class="icon-btn menu-btn" data-menu aria-label="Pages in this guide" aria-expanded="false" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
        </button>
        <button type="button" class="icon-btn" id="theme-toggle" aria-label="Change theme"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path class="fill" d="M12 3.5a8.5 8.5 0 0 1 0 17z"/></svg></button>
      </div>
    </div>
  </header>
  <main id="main" tabindex="-1" class="${wide ? 'wide' : ''}">
    ${crumbHtml}
    ${body}
  </main>
  <footer class="site-foot">
    <p>${SITE} keeps useful public-domain handbooks easy to read and search. It is an independent copy, not affiliated with or endorsed by the authors of any guide.</p>
  </footer>
  <script src="${js}" defer></script>
  <script type="application/json" id="mini-help">${HELP}</script>
</body>
</html>
`;
}

/* ---------- navigation ---------- */

function navHtml(nodes, current, depth = 0) {
  const has = (n) => n.url === current || n.children.some(has);
  return `<ul class="tree${depth ? '' : ' top'}">${nodes.map((n) => {
    const open = has(n);
    const link = n.url ? `<a href="${n.url}"${n.url === current ? ' aria-current="page"' : ''}>${esc(n.title)}</a>` : `<span class="group">${esc(n.title)}</span>`;
    if (!n.children.length) return `<li>${link}</li>`;
    return `<li class="branch${open ? ' open' : ''}"><div class="node">${link}<button type="button" class="twist" aria-label="Show pages under ${esc(n.title)}" aria-expanded="${open}"></button></div>${navHtml(n.children, current, depth + 1)}</li>`;
  }).join('')}</ul>`;
}
const flatNav = (nodes) => nodes.flatMap((n) => [...(n.url ? [n] : []), ...flatNav(n.children)]);

function credit(s, upstreamPath) {
  return `<aside class="credit">From the <a href="/${s.id}/">${esc(s.name)}</a> by ${esc(s.publisher)}. ${esc(s.licence)} <a href="${s.licenceUrl}">Licence</a> · <a href="${s.upstream}${upstreamPath || ''}">Original source</a>.</aside>`;
}

/* ---------- pages ---------- */

const js = asset('site.js', fs.readFileSync(path.join(ROOT, 'src', 'site.js')));
// Search data, fetched the first time someone searches.
const searchData = JSON.stringify(pages.map(({ s, p }) => {
  const g = s.guides.find((x) => x.id === p.guide);
  return [p.title, p.url, `${s.name} · ${g ? g.title : ''}`, p.headings.map((h) => h.text).join(' · '), p.text];
}));
const searchUrl = asset('search.json', searchData);
const jsTagged = js; // site.js reads the search URL from <body data-search>
const withSearch = (html) => html.replace('<body>', `<body data-search="${searchUrl}">`);

for (const s of sources) {
  for (const g of s.guides) {
    const flat = flatNav(g.nav);
    for (const node of flat) {
      if (!s.pages.has(node.url)) throw new Error(`Navigation points at a missing page: ${node.url}`);
    }
    const inGuide = [...s.pages.values()].filter((p) => p.guide === g.id);
    for (const p of inGuide) {
      const i = flat.findIndex((n) => n.url === p.url);
      const prev = i > 0 ? flat[i - 1] : null; const next = i >= 0 && i < flat.length - 1 ? flat[i + 1] : null;
      const toc = p.headings.filter((h) => h.level === 2);
      const isHome = p.url === g.url;
      const body = `<div class="doc">
      <aside class="side" id="side" aria-label="${esc(g.title)} pages">
        <a class="guide-name" href="${g.url}">${esc(g.title)}</a>
        ${navHtml(g.nav, p.url)}
      </aside>
      <article class="page">
        <p class="eyebrow">${esc(s.name)} · ${esc(g.title)}</p>
        <h1>${esc(isHome && /^(introduction|home|about this guide)$/i.test(p.title) ? g.title : p.title)}</h1>
        ${toc.length > 2 ? `<details class="toc-inline"><summary>On this page</summary><ul>${toc.map((h) => `<li><a href="#${esc(h.id)}">${esc(h.text)}</a></li>`).join('')}</ul></details>` : ''}
        <div class="prose">${p.html}</div>
        <nav class="pager" aria-label="Previous and next page">
          ${prev ? `<a class="prev" href="${prev.url}" rel="prev"><span>Previous</span>${esc(prev.title)}</a>` : '<span></span>'}
          ${next ? `<a class="next" href="${next.url}" rel="next"><span>Next</span>${esc(next.title)}</a>` : '<span></span>'}
        </nav>
        ${credit(s, '')}
      </article>
      ${toc.length > 2 ? `<nav class="toc" aria-label="On this page"><p>On this page</p><ul>${toc.map((h) => `<li><a href="#${esc(h.id)}">${esc(h.text)}</a></li>`).join('')}</ul></nav>` : ''}
    </div>`;
      const description = (p.text.slice(0, 180).replace(/\s\S*$/, '') + '…');
      put(p.url.slice(1) + 'index.html', withSearch(layout({
        title: `${p.title} · ${g.title}`, description, url: p.url, js: jsTagged, wide: true,
        crumbs: [{ title: SITE, url: '/' }, { title: s.name, url: `/${s.id}/` }, ...(isHome ? [] : [{ title: g.title, url: g.url }]), { title: isHome ? g.title : p.title }],
        body
      })));
    }
  }

  // The source's own page: what it is, its licence and its guides.
  put(`${s.id}/index.html`, withSearch(layout({
    title: s.name, description: s.summary, url: `/${s.id}/`, js: jsTagged,
    crumbs: [{ title: SITE, url: '/' }, { title: s.name }],
    body: `<section class="page-head"><p class="eyebrow">${s.guides.length} guides · ${s.pages.size} pages</p><h1>${esc(s.name)}</h1><p class="lead">${esc(s.summary)}</p></section>
    ${guideCards(s)}
    ${credit(s, '')}`
  })));
}

function guideCards(s) {
  return `<ul class="cards">${s.guides.map((g) => `<li><a class="card guide" href="${g.url}"><strong>${esc(g.title)}</strong><span>${esc(g.summary)}</span><small>${g.pages} pages</small></a></li>`).join('')}</ul>`;
}

// Home: every source and its guides.
put('index.html', withSearch(layout({
  title: SITE, url: '/', js: jsTagged,
  description: 'Public-domain handbooks on accessibility, plain language, user research, product and engineering, easy to read and search.',
  body: `<section class="hero">
      <h1>Good handbooks, easy to read.</h1>
      <p class="lead">A library of public-domain guides on accessibility, plain-language writing, user research, product and engineering. Every page is searchable, works on a phone, and has a dark mode.</p>
      <button type="button" class="btn primary" data-search-open>Search ${pages.length} pages <kbd>/</kbd></button>
    </section>
    ${sources.map((s) => `<section class="source"><div class="source-head"><h2><a href="/${s.id}/">${esc(s.name)}</a></h2><p>${esc(s.summary)}</p></div>${guideCards(s)}</section>`).join('')}`
})));

put('404.html', withSearch(layout({
  title: 'Page not found', url: '/404', js: jsTagged, description: 'This page does not exist.',
  body: '<section class="page-head"><h1>Page not found</h1><p class="lead">That page isn\'t here. Try searching, or go back to <a href="/">all guides</a>.</p><button type="button" class="btn primary" data-search-open>Search the guides</button></section>'
})));

put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', ...sources.map((s) => `/${s.id}/`), ...pages.map(({ p }) => p.url)].map((u) => `  <url><loc>${ORIGIN}${u}</loc></url>`).join('\n')}\n</urlset>\n`);
put('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`);

/* ---------- write, or check ---------- */

const generated = (rel) => rel.endsWith('.html') || rel.startsWith('assets/') || rel === 'sitemap.xml' || rel === 'robots.txt';
const existing = [];
(function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name); const rel = path.relative(PUB, f).split(path.sep).join('/');
    if (e.isDirectory()) { if (!['files', 'shared', 'icons'].includes(rel)) walk(f); } else if (generated(rel)) existing.push(rel);
  }
})(PUB);

const stale = existing.filter((r) => !out.has(r));
const changed = [...out].filter(([r, d]) => !fs.existsSync(path.join(PUB, r)) || !fs.readFileSync(path.join(PUB, r)).equals(Buffer.from(d)));
if (check) {
  if (stale.length || changed.length) {
    console.error(`public/ is out of date (${changed.length} changed, ${stale.length} to remove). Run: node tools/build.js`);
    [...changed.map(([r]) => r), ...stale].slice(0, 10).forEach((r) => console.error('  ' + r));
    process.exit(1);
  }
  console.log(`public/ is up to date: ${out.size} files.`);
} else {
  for (const r of stale) fs.rmSync(path.join(PUB, r));
  for (const [r, d] of changed) { fs.mkdirSync(path.dirname(path.join(PUB, r)), { recursive: true }); fs.writeFileSync(path.join(PUB, r), d); }
  console.log(`Built ${pages.length} pages from ${sources.length} source(s): ${changed.length} files written, ${stale.length} removed.`);
}
