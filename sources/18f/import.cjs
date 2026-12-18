#!/usr/bin/env node
/*
 * Import the 18F guides (https://github.com/18F/guides) into content/18f/.
 *
 * The guides are an Eleventy site full of Liquid includes and shortcodes, so
 * rather than re-implement those, we read the site Eleventy builds:
 *
 *   git clone https://github.com/18F/guides && cd guides
 *   npm ci && npx @11ty/eleventy          # writes _site/
 *   node sources/18f/import.js /path/to/guides
 *
 * Every page's <main> is cleaned down to plain, safe HTML (no USWDS classes,
 * icons, scripts or forms), internal links are pointed at this site, and the
 * images and small downloads it uses are copied over. The 18F guides are a
 * work of the US government: public domain in the US and CC0 elsewhere.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const src = path.resolve(process.argv[2] || '');
const site = path.join(src, '_site');
if (!fs.existsSync(path.join(site, 'accessibility', 'index.html'))) {
  console.error('Usage: node sources/18f/import.js <18F/guides checkout with _site built>');
  process.exit(1);
}
const req = createRequire(path.join(src, 'package.json'));
const cheerio = req('cheerio');
const yaml = req('js-yaml');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'content', '18f');
const FILES = path.join(ROOT, 'public', 'files', '18f'); // images and downloads, served as they are
const SOURCE = '18f';
const BASE = `/${SOURCE}`;
const UPSTREAM = 'https://github.com/18F/guides';
const MAX_DOWNLOAD = 1024 * 1024; // bigger downloads link to GitHub instead

// The guides, in the order they're listed. The visual identity guide is
// left out: it's 18F's own logo and brand kit, of no use outside 18F.
const GUIDES = [
  ['accessibility', 'Accessibility', 'How to build websites and apps that everyone can use, with testing tools and checklists.'],
  ['content-guide', 'Content guide', 'Writing for the web in plain language: voice, tone, structure and style.'],
  ['ux-guide', 'User experience guide', 'Doing user research and design in government: research, ethics, testing and tools.'],
  ['methods', 'Methods', 'Over 50 human-centred design methods, from interviews and journey maps to usability testing.'],
  ['product', 'Product guide', 'Running a product team: vision, roadmaps, metrics, and working with stakeholders.'],
  ['engineering', 'Engineering', 'How 18F engineers approach code review, security, testing, languages and tools.'],
  ['agile', 'Agile', 'An introduction to agile principles and how to work in short, user-centred cycles.'],
  ['derisking-government-tech', 'De-risking guide', 'Buying and overseeing custom software so government technology projects succeed.'],
  ['derisking', 'De-risking field guides', 'Shorter field guides on state and federal software budgeting and oversight.'],
  ['eng-hiring', 'Engineering hiring guide', 'Running a fair, consistent hiring process for engineers.']
];
const GUIDE_IDS = new Set(GUIDES.map((g) => g[0]));

const read = (f) => fs.readFileSync(f, 'utf8');
const rmrf = (d) => fs.rmSync(d, { recursive: true, force: true });
const norm = (u) => (u.endsWith('/') ? u : u + '/');

/* ---------- every built page, and the redirects ---------- */

const pages = new Map(); // '/accessibility/tools/' -> file
const redirects = new Map(); // old path -> new path
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { if (!['assets', 'admin', 'img'].includes(e.name)) walk(f); continue; }
    if (e.name !== 'index.html') continue;
    const url = '/' + path.relative(site, path.dirname(f)).split(path.sep).join('/');
    const u = norm(url);
    const html = read(f);
    const r = /http-equiv="refresh"[^>]*url=([^"]+)"/.exec(html);
    if (r) { redirects.set(u, r[1].trim()); continue; }
    const guide = u.split('/')[1];
    if (GUIDE_IDS.has(guide) && !/\/print\/$/.test(u)) pages.set(u, f);
  }
})(site);

function resolvePage(u) {
  let p = norm(u); const seen = new Set();
  while (redirects.has(p) && !seen.has(p)) { seen.add(p); p = norm(redirects.get(p).replace(/[?#].*$/, '')); }
  return pages.has(p) ? p : null;
}
const toSite = (u) => BASE + u; // '/accessibility/tools/' -> '/18f/accessibility/tools/'

/* ---------- copying images and downloads ---------- */

const copied = new Map();
function copyFile(abs) { // abs: '/assets/x/y.png' inside _site; returns our URL or null
  if (copied.has(abs)) return copied.get(abs);
  const from = path.join(site, decodeURIComponent(abs));
  let out = null;
  if (fs.existsSync(from) && fs.statSync(from).isFile() && fs.statSync(from).size <= MAX_DOWNLOAD) {
    const rel = abs.replace(/^\/(assets\/)?/, '');
    const to = path.join(FILES, decodeURIComponent(rel));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    out = `/files/${SOURCE}/${rel}`;
  }
  copied.set(abs, out);
  return out;
}

/* ---------- cleaning a page ---------- */

const KEEP = {
  p: [], h2: ['id'], h3: ['id'], h4: ['id'], h5: ['id'], h6: ['id'], ul: [], ol: ['start', 'type'], li: ['id', 'value'],
  a: ['href', 'id', 'title'], strong: [], em: [], b: [], i: [], code: [], pre: [], kbd: [], blockquote: [], hr: [], br: [],
  table: [], caption: [], thead: [], tbody: [], tfoot: [], tr: [], th: ['colspan', 'rowspan', 'scope'], td: ['colspan', 'rowspan'],
  img: ['src', 'alt', 'width', 'height'], figure: [], figcaption: [], dl: [], dt: [], dd: [], sup: ['id'], sub: [],
  details: [], summary: [], abbr: ['title'], cite: [], q: [], mark: [], s: [], del: [], ins: [], small: []
};
const DROP = 'script, style, noscript, form, button, input, select, textarea, svg, nav, .heading-permalink, .usa-sr-only, [hidden], [aria-hidden="true"]';

const missingLinks = new Set();
function clean(url, file) {
  const $ = cheerio.load(read(file), { decodeEntities: false });
  const docTitle = $('title').text().replace(/\s*\|.*$/, '').trim();
  const main = $('main').first();
  if (!main.length) return null; // a helper page, not part of a guide
  let title = main.find('h1').first().text().replace(/\s+/g, ' ').trim();
  main.find('h1').first().remove();
  if (!title) title = docTitle;

  main.find('iframe').each((_, el) => {
    const s = $(el).attr('src') || ''; const t = $(el).attr('title') || 'Watch the video';
    const yt = /youtube(?:-nocookie)?\.com\/embed\/([\w-]+)/.exec(s);
    const href = yt ? `https://www.youtube.com/watch?v=${yt[1]}` : s;
    $(el).replaceWith(href ? `<p class="video-link"><a href="${href}">▶ ${$('<i>').text(t).html()}</a></p>` : '');
  });
  main.find(DROP).remove();
  main.find('h1').each((_, el) => { el.tagName = 'h2'; });

  // Unwrap anything not on the list, innermost first, then strip attributes.
  const all = main.find('*').toArray().reverse();
  for (const el of all) {
    const tag = el.tagName.toLowerCase();
    if (!KEEP[tag]) {
      // Keep link targets: an unwrapped section's id moves to an empty anchor.
      const id = $(el).attr('id');
      if (id) $(el).prepend(`<a id="${id.replace(/"/g, '')}"></a>`);
      $(el).replaceWith($(el).contents());
      continue;
    }
    for (const a of Object.keys(el.attribs || {})) if (!KEEP[tag].includes(a)) $(el).removeAttr(a);
  }

  main.find('a[href]').each((_, el) => {
    const a = $(el); let href = a.attr('href').trim();
    if (href.startsWith('#')) return;
    let u;
    try { u = new URL(href, 'https://guides.18f.local' + url); } catch (_) { a.removeAttr('href'); return; }
    if (u.hostname === 'guides.18f.local' || u.hostname === 'guides.18f.gov' || u.hostname === '18f.gsa.gov' && u.pathname.startsWith('/guides')) {
      const p = u.pathname.replace(/^\/guides(?=\/)/, '');
      if (/\.[a-z0-9]{2,5}$/i.test(p)) {
        const f = copyFile(p);
        a.attr('href', f || `${UPSTREAM}/raw/main/${p.replace(/^\//, '')}`);
      } else {
        const page = resolvePage(p);
        if (page) a.attr('href', toSite(page) + u.hash);
        else { missingLinks.add(`${url} -> ${p}`); a.attr('href', `https://guides.18f.gov${p}${u.hash}`); a.attr('target', '_blank'); a.attr('rel', 'noopener'); }
      }
      return;
    }
    if (!/^(https?|mailto):/.test(u.protocol)) { a.removeAttr('href'); return; }
    a.attr('href', u.href);
    if (u.protocol !== 'mailto:') { a.attr('target', '_blank'); a.attr('rel', 'noopener'); }
  });
  main.find('img').each((_, el) => {
    const i = $(el); const s = i.attr('src') || '';
    if (/^https?:/.test(s)) return;
    let p; try { p = new URL(s, 'https://x' + url).pathname; } catch (_) { i.remove(); return; }
    const f = copyFile(p);
    if (f) i.attr('src', f); else i.remove();
    if (i.attr('alt') === undefined) i.attr('alt', '');
    i.attr('loading', 'lazy');
  });
  main.find('p, li, td, th, h2, h3, h4, dt, dd').each((_, el) => { if (!$(el).text().trim() && !$(el).find('img').length) $(el).remove(); });

  let html = main.html().replace(/\n\s*\n+/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
  const headings = main.find('h2[id], h3[id]').toArray().map((h) => ({ id: $(h).attr('id'), level: +h.tagName[1], text: $(h).text().replace(/\s+/g, ' ').trim() }));
  const text = main.text().replace(/\s+/g, ' ').trim();
  return { title, html, headings, text, sidenav: sidenav($, url) };
}

/** The side navigation the page was built with, as a tree of page URLs. */
function sidenav($, url) {
  const top = $('ul.usa-sidenav').first();
  if (!top.length) return [];
  const walk = (ul) => ul.children('li').toArray().map((li) => {
    const a = $(li).children('a').first();
    const href = a.attr('href');
    const page = href && resolvePage(new URL(href, 'https://x' + url).pathname);
    const sub = $(li).children('ul').first();
    return { title: a.text().replace(/\s+/g, ' ').trim(), url: page, children: sub.length ? walk(sub) : [] };
  }).filter((n) => n.title);
  return walk(top);
}

/* ---------- build ---------- */

rmrf(OUT); rmrf(FILES);
fs.mkdirSync(path.join(OUT, 'pages'), { recursive: true });

const done = new Map();
for (const [u, f] of pages) { const p = clean(u, f); if (p) done.set(u, p); else pages.delete(u); }

// Merge every page's side navigation into one tree per guide, keeping order.
function mergeInto(tree, nodes) {
  for (const n of nodes) {
    let t = tree.find((x) => (n.url && x.url === n.url) || (!n.url && !x.url && x.title === n.title));
    if (!t) { t = { title: n.title, url: n.url, children: [] }; tree.push(t); }
    mergeInto(t.children, n.children);
  }
}
const navYaml = yaml.load(read(path.join(src, '_data', 'navigation.yaml')));
const fromYaml = (items) => (items || []).map((i) => ({ title: i.name, url: i.url ? resolvePage(i.url) : null, children: fromYaml(i.children) }));

// URL nesting: /a/b/c/ belongs under /a/b/ when /a/b/ is in the tree.
const isUnder = (child, parent) => parent && child && child !== parent && child.startsWith(parent);
function nest(list, home) {
  const out = [];
  const find = (ns, u) => { for (const n of ns) { const d = find(n.children, u); if (d) return d; if (n.url !== home && isUnder(u, n.url)) return n; } return null; };
  for (const n of list) {
    const p = n.url && find(out, n.url);
    if (p) p.children.push(n); else out.push(n);
  }
  for (const n of out) n.children = nest(n.children, home);
  return out;
}
// Side navs also list headings on the same page: those aren't pages.
const dropSelf = (ns, parent) => ns.filter((n) => !(parent && n.url === parent)).map((n) => ({ ...n, children: dropSelf(n.children, n.url) }));

const guides = [];
for (const [id, title, summary] of GUIDES) {
  const home = `/${id}/`;
  const urls = [...done.keys()].filter((u) => u.split('/')[1] === id).sort((a, b) => (a === home ? -1 : b === home ? 1 : a.localeCompare(b)));
  let tree = [];
  for (const u of urls) mergeInto(tree, dropSelf(done.get(u).sidenav, null));
  mergeInto(tree, fromYaml(navYaml[id]));
  tree = dropSelf(tree, null);
  const listed = new Set();
  const mark = (ns) => { for (const n of ns) { if (n.url) listed.add(n.url); mark(n.children); } };
  mark(tree);
  if (!listed.has(home)) { tree.unshift({ title: 'Introduction', url: home, children: [] }); listed.add(home); }
  const rest = urls.filter((u) => !listed.has(u)).sort((a, b) => done.get(a).title.localeCompare(done.get(b).title));
  tree = nest([...tree, ...rest.map((u) => ({ title: done.get(u).title, url: u, children: [], extra: true }))], home);
  const extras = tree.filter((n) => n.extra); tree = tree.filter((n) => !n.extra);
  if (extras.length) tree.push({ title: 'More pages', url: null, children: extras });
  // Keep the housekeeping pages at the end, after the guide itself.
  const last = (n) => /^(license|resources|about)$/i.test(n.title);
  tree = [...tree.filter((n) => !last(n)), ...tree.filter(last)];
  const fix = (ns) => ns.filter((n) => n.url || n.children.length).map((n) => ({ title: n.title, url: n.url ? toSite(n.url) : null, children: fix(n.children) }));
  guides.push({ id, title, summary, url: toSite(home), pages: urls.length, nav: fix(tree) });
}

// Links to a heading that no longer exists (broken upstream too) go to the top of the page instead.
const idsOn = new Map([...done].map(([u, p]) => [toSite(u), new Set([...p.html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]));
let dropped = 0;
for (const p of done.values()) {
  p.html = p.html.replace(/href="(\/18f\/[^"#]*)#([^"]+)"/g, (m, page, hash) => {
    const ids = idsOn.get(page);
    if (!ids || ids.has(decodeURIComponent(hash))) return m;
    dropped++; return `href="${page}"`;
  });
}
if (dropped) console.log(`${dropped} links to missing headings now go to the top of their page`);

for (const [u, p] of done) {
  const guide = u.split('/')[1];
  const file = path.join(OUT, 'pages', u.slice(1, -1).replace(/\//g, '__') + '.json');
  fs.writeFileSync(file, JSON.stringify({ url: toSite(u), guide, title: p.title, headings: p.headings, text: p.text, html: p.html }, null, 1) + '\n');
}

let commit = '';
try { commit = require('child_process').execSync('git rev-parse HEAD', { cwd: src }).toString().trim(); } catch (_) { /* not a git checkout */ }
fs.writeFileSync(path.join(OUT, 'source.json'), JSON.stringify({
  id: SOURCE,
  name: '18F Guides',
  publisher: '18F, part of the US General Services Administration',
  summary: 'Handbooks from 18F, the digital services team inside the US government, on accessibility, plain-language content, user research, product, engineering and buying software.',
  upstream: UPSTREAM,
  commit,
  licence: 'Public domain in the US (a work of the US government) and CC0 1.0 worldwide.',
  licenceUrl: 'https://github.com/18F/guides/blob/main/LICENSE.md',
  guides
}, null, 1) + '\n');

console.log(`18F: ${done.size} pages in ${guides.length} guides, ${[...copied.values()].filter(Boolean).length} files copied`);
if (missingLinks.size) console.log(`${missingLinks.size} links to pages that don't exist (pointed at guides.18f.gov):\n  ` + [...missingLinks].slice(0, 20).join('\n  '));
