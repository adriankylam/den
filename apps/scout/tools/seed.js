// Turns the imported 18F guides (content/18f/, from sources/18f/import.cjs) into Scout's
// wiki shape: one public book per guide on an "18F Guides" shelf, with the guide's sections
// as chapters, links rewritten to the new addresses and redirects from the old ones.
// tools/build.js writes the result to public/seed/; the Worker loads it into the Library
// the first time it starts with an empty wiki.
import fs from 'node:fs';
import path from 'node:path';
import { slugify, mapLinks } from '../src/html.js';

// Per guide: book slug, cover, chapter names to change, and for flat guides a grouping.
const BOOKS = {
  accessibility: { slug: 'accessibility', cover: { symbol: 'door', color: '#2563EB' }, groups: [
    ['Checklists and tools', ['Checklist', 'Tools', 'Trainings and videos', 'Other .Gov Accessibility Sites']],
    ['Topics', ['Keyboard access', 'Images', 'Color and contrast', 'Forms', 'Flashing', 'Page titles', 'Headings', 'Hidden content', 'Landmarks', 'Multimedia', 'Timeouts', 'Language', 'Tables', 'CSS dependence', 'Inline frames', 'Links and repetitive content', 'Alternative versions']],
  ] },
  'content-guide': { slug: 'content-guide', cover: { symbol: 'pen', color: '#0891B2' } },
  'ux-guide': { slug: 'user-experience-guide', cover: { symbol: 'people', color: '#DB2777' }, rename: { 'More pages': 'More resources' } },
  methods: { slug: 'methods', cover: { symbol: 'compass', color: '#EA580C' }, phaseTags: true, rename: { 'More pages': 'Examples' } },
  product: { slug: 'product-guide', cover: { symbol: 'rocket', color: '#7C3AED' } },
  engineering: { slug: 'engineering', cover: { symbol: 'terminal', color: '#475569' } },
  agile: { slug: 'agile', cover: { symbol: 'stairs', color: '#65A30D' } },
  'derisking-government-tech': { slug: 'de-risking-guide', cover: { symbol: 'shield', color: '#059669' }, rename: { 'Read the guide': 'The guide' } },
  derisking: { slug: 'de-risking-field-guides', cover: { symbol: 'map', color: '#CA8A04' }, renameUrl: { '/18f/derisking/federal-field-guide/': 'Federal field guide', '/18f/derisking/state-field-guide/': 'State field guide' } },
  'eng-hiring': { slug: 'engineering-hiring-guide', cover: { symbol: 'id', color: '#9333EA' }, rename: { 'Overview of interviews': 'Interviews' } },
};

export function buildSeed(root) {
  const dir = path.join(root, 'content', '18f');
  const src = JSON.parse(fs.readFileSync(path.join(dir, 'source.json'), 'utf8'));
  const pages = new Map(fs.readdirSync(path.join(dir, 'pages')).filter((f) => f.endsWith('.json')).map((f) => {
    const p = JSON.parse(fs.readFileSync(path.join(dir, 'pages', f), 'utf8'));
    return [p.url, p];
  }));
  const credit = `From the ${src.name} by ${src.publisher}. ${src.licence}`;
  const books = []; const urlMap = new Map(); // old url -> new url

  for (const g of src.guides) {
    const cfg = BOOKS[g.id] || { slug: slugify(g.title), cover: { symbol: 'book', color: '#475569' } };
    const placed = new Set(); const slugs = new Set();
    const pageSlug = (name) => { let s = slugify(name); let k = 2; const b = s; while (slugs.has(s)) s = `${b}-${k++}`; slugs.add(s); return s; };
    const flat = (nodes) => nodes.flatMap((n) => [...(n.url ? [n] : []), ...flat(n.children)]);
    const makePage = (node, chapterName) => {
      if (!node.url || placed.has(node.url) || !pages.has(node.url)) return null;
      placed.add(node.url);
      const p = pages.get(node.url);
      let name = node.title;
      if (/^(home|.*homepage)$/i.test(name)) name = 'Introduction';
      if (/^see all (\w+) cards$/i.test(name)) name = `All ${node.title.split(' ')[2]} methods`;
      const slug = pageSlug(name === 'Introduction' && slugs.has('introduction') ? `${chapterName || ''} introduction` : name);
      urlMap.set(node.url, `/books/${cfg.slug}/page/${slug}`);
      const tags = [];
      if (cfg.phaseTags && chapterName && ['Discover', 'Decide', 'Make', 'Validate'].includes(chapterName)) tags.push({ name: 'phase', value: chapterName.toLowerCase() });
      return { type: 'page', name, slug, html: p.html, tags, url: node.url };
    };
    // Which chapter each page belongs to: the first top-level section with children that holds it
    // (or whose own address starts the page's address).
    const sections = g.nav.filter((n) => n.children.length);
    const home = (url) => {
      for (const s of sections) if (flat(s.children).some((n) => n.url === url) || s.url === url) return s;
      for (const s of sections) if (s.url && s.url !== g.url && url.startsWith(s.url)) return s;
      return null;
    };
    let items = [];
    if (cfg.groups) {
      const byTitle = new Map(flat(g.nav).map((n) => [n.title, n]));
      const grouped = new Set(cfg.groups.flatMap(([, t]) => t));
      for (const n of g.nav) {
        if (grouped.has(n.title)) {
          const grp = cfg.groups.find(([, t]) => t.includes(n.title));
          if (!items.some((i) => i.type === 'chapter' && i.name === grp[0])) items.push({ type: 'chapter', name: grp[0], description: '', pages: grp[1].map((t) => makePage(byTitle.get(t), grp[0])).filter(Boolean) });
        } else { const p = makePage(n); if (p) items.push(p); }
      }
    } else {
      const chapters = new Map();
      for (const n of g.nav) {
        const s = n.children.length ? n : home(n.url);
        if (!s) { const p = makePage(n); if (p) items.push(p); continue; }
        if (!chapters.has(s)) {
          const name = (cfg.renameUrl && cfg.renameUrl[s.url]) || (cfg.rename && cfg.rename[s.title]) || s.title;
          const ch = { type: 'chapter', name, description: '', pages: [] };
          chapters.set(s, ch); items.push(ch);
        }
        const ch = chapters.get(s);
        if (n !== s) { const p = makePage(n, ch.name); if (p) ch.pages.push(p); continue; }
        // the section itself: its own page first, then everything under it (flattened)
        for (const x of [...(s.url ? [{ ...s, title: s.url === g.url ? 'Introduction' : 'Overview' }] : []), ...flat(s.children)]) { const p = makePage(x, ch.name); if (p) ch.pages.push(p); }
        // pages listed at the top level that live under this section's address
        for (const x of g.nav) if (!x.children.length && x.url && home(x.url) === s) { const p = makePage(x, ch.name); if (p) ch.pages.push(p); }
      }
      items = items.filter((i) => i.type !== 'chapter' || i.pages.length);
    }
    // Every page the guide has but the navigation missed goes at the end.
    for (const p of pages.values()) if (p.guide === g.id && !placed.has(p.url)) { const x = makePage({ url: p.url, title: p.title }); if (x) items.push(x); }
    // A chapter's description: the lead paragraph its pages share (Methods), if any.
    for (const ch of items.filter((i) => i.type === 'chapter')) {
      const m = ch.pages[0] && /^\s*\w+\s*<p>([^<]{20,240})<\/p>/.exec(ch.pages[0].html);
      if (m) ch.description = m[1].trim();
    }
    urlMap.set(g.url, urlMap.get(g.url) || `/books/${cfg.slug}`);
    books.push({ name: g.title, slug: cfg.slug, description: g.summary, cover: cfg.cover, visibility: 'public', credit, tags: [{ name: 'source', value: '18F' }], items });
  }

  // Tidy each page's HTML and point its links at the new addresses.
  const fix = (html, guide) => {
    let h = html.replace(/<a href="#">Return to top<\/a>/g, '');
    if (guide === 'methods') h = h.replace(/^\s*\w+\s*<p>[^<]*<\/p>\s*/, ''); // the phase's lead line, kept as the chapter description
    return mapLinks(h, (u, k) => {
      if (k !== 'href' || !u.startsWith('/18f/')) return undefined;
      const [base, hash] = u.split('#');
      const to = urlMap.get(base) || urlMap.get(base.endsWith('/') ? base : base + '/');
      return to ? to + (hash ? '#' + hash : '') : undefined;
    });
  };
  for (const b of books) {
    const guide = Object.keys(BOOKS).find((k) => BOOKS[k].slug === b.slug);
    for (const it of b.items) for (const p of it.type === 'chapter' ? it.pages : [it]) { p.html = fix(p.html, guide); delete p.url; }
  }
  const redirects = { '/18f/': '/shelves/18f-guides' };
  for (const [from, to] of urlMap) redirects[from] = to;
  return { source: '18F Guides', shelf: { name: '18F Guides', description: src.summary }, books, redirects };
}
