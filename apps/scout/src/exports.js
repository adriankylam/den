// Exports: one page as HTML, Markdown or text; a book (or the whole wiki) as a ZIP of
// Markdown or web pages, or as an EPUB. The web-page ZIP works with no Scout at all: open
// index.html in any browser. The same code makes the "readable" weekly backup.
import { esc, parse, walk, plain, slugify } from './html.js';
import { toMarkdown } from './markdown.js';
import { makeZip } from './zip.js';

const VOID = new Set(['br', 'hr', 'img', 'col', 'wbr']);
export function xhtml(node) {
  if (typeof node === 'string') return node.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inner = node.children.map(xhtml).join('');
  if (node.tag === '#root') return inner;
  const attrs = Object.entries(node.attrs).map(([k, v]) => ` ${k}="${esc(v === '' ? k : v)}"`).join('');
  return VOID.has(node.tag) ? `<${node.tag}${attrs}/>` : `<${node.tag}${attrs}>${inner}</${node.tag}>`;
}

export const READ_CSS = `:root{color-scheme:light dark;--bg:#fff;--fg:#1f2933;--muted:#5b6270;--line:#d9dee5;--accent:#386bd4;--soft:#eef0f3}
@media (prefers-color-scheme:dark){:root{--bg:#111418;--fg:#e6e8eb;--muted:#9aa1ad;--line:#2f3640;--accent:#6b9bf0;--soft:#1a1e25}}
body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:46rem;margin:0 auto;padding:2rem 1.25rem 4rem}a{color:var(--accent)}img{max-width:100%;height:auto}
h1{font-size:2.1rem;line-height:1.15;margin:.2em 0 .6em}h2{margin-top:1.8em}pre{background:var(--soft);padding:1em;overflow:auto;border-radius:6px}
code{font:.92em ui-monospace,SFMono-Regular,Menlo,monospace}table{border-collapse:collapse;width:100%}td,th{border:1px solid var(--line);padding:.4em .6em;text-align:left;vertical-align:top}
blockquote{margin:1em 0;padding:.2em 1em;border-left:4px solid var(--line);color:var(--muted)}.callout{border-left:4px solid var(--accent);background:var(--soft);padding:.6em 1em;border-radius:4px;margin:1em 0}
.callout-warning{border-color:#d97706}.callout-danger{border-color:#dc2626}.callout-success{border-color:#059669}
ul.checklist{list-style:none;padding-left:.2em}ul.checklist li::before{content:"☐ ";}ul.checklist li[data-checked="true"]::before{content:"☑ ";}
nav.crumbs,.meta{font-size:.9rem;color:var(--muted)}.toc li{margin:.2em 0}.foot{margin-top:3rem;font-size:.85rem;color:var(--muted);border-top:1px solid var(--line);padding-top:1rem}`;

export function standalonePage({ title, html, crumbs = '', foot = '', css = READ_CSS }) {
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${css}</style></head>\n<body><main>${crumbs}<h1>${esc(title)}</h1>\n${html}\n${foot ? `<p class="foot">${foot}</p>` : ''}</main></body></html>\n`;
}

export function pageExport(fmt, { page, book }) {
  const name = slugify(page.name);
  if (fmt === 'md') return { name: `${name}.md`, type: 'text/markdown; charset=utf-8', body: `# ${page.name}\n\n${toMarkdown(page.html)}` };
  if (fmt === 'txt') return { name: `${name}.txt`, type: 'text/plain; charset=utf-8', body: `${page.name}\n${'='.repeat(Math.min(80, page.name.length))}\n\n${plain(parse(page.html))}\n` };
  return { name: `${name}.html`, type: 'text/html; charset=utf-8', body: standalonePage({ title: page.name, html: page.html, crumbs: `<nav class="crumbs">${esc(book.name)}</nav>`, foot: book.credit ? esc(book.credit) : '' }) };
}

// Books with their pages, in order: [{ book, items: [{ type, name, pages: [page] } | page] }]
// as built by the Worker from the Library. Images on /files/... are fetched with getFile(url)
// -> Uint8Array | null and put beside the pages.
function plan(books) {
  const out = [];
  for (const { book, items } of books) {
    const bdir = slugify(book.slug || book.name);
    let n = 1; const pages = [];
    for (const it of items) {
      if (it.type === 'chapter') {
        const cdir = `${String(n++).padStart(2, '0')}-${slugify(it.name)}`;
        it.pages.forEach((p, i) => pages.push({ p, path: `${bdir}/${cdir}/${String(i + 1).padStart(2, '0')}-${slugify(p.slug || p.name)}`, chapter: it }));
      } else pages.push({ p: it, path: `${bdir}/${String(n++).padStart(2, '0')}-${slugify(it.slug || it.name)}` });
    }
    out.push({ book, items, bdir, pages });
  }
  return out;
}

// fmt: 'md', 'html' or 'both'. Returns the ZIP bytes.
export async function archive(books, { fmt = 'html', getFile, title = 'Scout', note = '' } = {}) {
  const P = plan(books);
  const files = []; const media = new Map(); // url -> local path
  const where = new Map(); // "/books/b/page/p" -> path (without extension)
  for (const b of P) for (const x of b.pages) where.set(`/books/${b.book.slug}/page/${x.p.slug}`, x.path);
  const rel = (from, to) => { const a = from.split('/').slice(0, -1); const t = to.split('/'); let i = 0; while (i < a.length && a[i] === t[i]) i++; return '../'.repeat(a.length - i) + t.slice(i).join('/'); };
  const fixLink = (from, ext) => (u) => {
    const m = /^\/books\/([^/]+)\/page\/([^/#?]+)(#.*)?$/.exec(u || '');
    if (m && where.has(`/books/${m[1]}/page/${m[2]}`)) return rel(from, where.get(`/books/${m[1]}/page/${m[2]}`) + ext) + (m[3] || '');
    if (u && u.startsWith('/')) return 'https://scout.adrianlam.com' + u;
    return u;
  };
  const fixImg = (from) => (u) => {
    if (!u || !u.startsWith('/files/')) return u;
    if (!media.has(u)) media.set(u, `media/${String(media.size + 1).padStart(4, '0')}-${slugify(decodeURIComponent(u.split('/').pop()).replace(/\.[^.]+$/, ''), 40)}${(/\.[a-z0-9]{2,5}$/i.exec(u) || [''])[0].toLowerCase()}`);
    return rel(from, media.get(u));
  };
  const relink = (html, from, ext) => {
    const tree = parse(html);
    walk(tree, (n) => { if (n.attrs?.href) n.attrs.href = fixLink(from, ext)(n.attrs.href); if (n.attrs?.src) n.attrs.src = fixImg(from)(n.attrs.src); });
    return tree;
  };
  const doMd = fmt === 'md' || fmt === 'both'; const doHtml = fmt === 'html' || fmt === 'both';
  const pre = fmt === 'both' ? { md: 'markdown/', html: 'web/' } : { md: '', html: '' };
  for (const b of P) {
    for (const x of b.pages) {
      if (doMd) {
        const from = pre.md + x.path + '.md';
        const md = toMarkdown(x.p.html, { link: (u) => fixLink(x.path + '.md', '.md')(u), image: (u) => fixImg(x.path + '.md')(u) });
        const tags = (x.p.tags || []).map((t) => `  - "${(t.value ? `${t.name}: ${t.value}` : t.name).replace(/"/g, "'")}"`).join('\n');
        files.push({ name: from, data: `---\ntitle: "${x.p.name.replace(/"/g, "'")}"\nbook: "${b.book.name.replace(/"/g, "'")}"${x.chapter ? `\nchapter: "${x.chapter.name.replace(/"/g, "'")}"` : ''}\nupdated: ${x.p.updated || ''}${tags ? `\ntags:\n${tags}` : ''}\n---\n\n# ${x.p.name}\n\n${md}` });
      }
      if (doHtml) {
        const tree = relink(x.p.html, x.path + '.html', '.html');
        const up = rel(x.path + '.html', `${b.bdir}/index.html`);
        files.push({ name: pre.html + x.path + '.html', data: standalonePage({ title: x.p.name, html: xhtml(tree), crumbs: `<nav class="crumbs"><a href="${up}">${esc(b.book.name)}</a>${x.chapter ? ` › ${esc(x.chapter.name)}` : ''}</nav>`, foot: b.book.credit ? esc(b.book.credit) : '' }) });
      }
    }
    if (doHtml) {
      const toc = b.items.map((it) => (it.type === 'chapter' ? `<li><b>${esc(it.name)}</b><ol>${it.pages.map((p) => `<li><a href="${rel(`${b.bdir}/index.html`, where.get(`/books/${b.book.slug}/page/${p.slug}`) + '.html')}">${esc(p.name)}</a></li>`).join('')}</ol></li>` : `<li><a href="${rel(`${b.bdir}/index.html`, where.get(`/books/${b.book.slug}/page/${it.slug}`) + '.html')}">${esc(it.name)}</a></li>`)).join('');
      files.push({ name: `${pre.html}${b.bdir}/index.html`, data: standalonePage({ title: b.book.name, html: `<p>${esc(b.book.description || '')}</p><ol class="toc">${toc}</ol>`, crumbs: P.length > 1 ? '<nav class="crumbs"><a href="../index.html">All books</a></nav>' : '', foot: b.book.credit ? esc(b.book.credit) : '' }) });
    }
    if (doMd) {
      const toc = b.items.map((it) => (it.type === 'chapter' ? `- **${it.name}**\n${it.pages.map((p) => `  - [${p.name}](${rel(`${b.bdir}/README.md`, where.get(`/books/${b.book.slug}/page/${p.slug}`) + '.md').replace(/ /g, '%20')})`).join('\n')}` : `- [${it.name}](${rel(`${b.bdir}/README.md`, where.get(`/books/${b.book.slug}/page/${it.slug}`) + '.md')})`)).join('\n');
      files.push({ name: `${pre.md}${b.bdir}/README.md`, data: `# ${b.book.name}\n\n${b.book.description || ''}\n\n${toc}\n${b.book.credit ? `\n_${b.book.credit}_\n` : ''}` });
    }
  }
  if (P.length > 1 || fmt === 'both') {
    const list = P.map((b) => `<li><a href="${pre.html ? 'web/' : ''}${b.bdir}/index.html">${esc(b.book.name)}</a> <small>${b.pages.length} pages</small></li>`).join('');
    files.unshift({ name: 'index.html', data: standalonePage({ title, html: `<p>${note || 'A copy of the wiki that needs no app: open any page in a browser.'}</p>${doMd ? '<p>Markdown copies of every page are in the <code>markdown</code> folder; they open in Obsidian or any text editor.</p>' : ''}<ul>${list}</ul>` }) });
  }
  // Images, once each, under every format folder that uses them.
  for (const [url, path] of media) {
    const bytes = getFile ? await getFile(url) : null;
    if (!bytes) continue;
    if (doMd) files.push({ name: pre.md + path, data: bytes });
    if (doHtml && pre.html !== pre.md) files.push({ name: pre.html + path, data: bytes });
  }
  return makeZip(files);
}

// An EPUB 3 of one book. Images under /files/ are included through getFile.
export async function epub({ book, items }, { getFile } = {}) {
  const id = `urn:scout:${book.slug}`;
  const chapters = []; const media = new Map();
  const fixImg = (u) => {
    if (!u || !u.startsWith('/files/')) return u && u.startsWith('/') ? 'https://scout.adrianlam.com' + u : u;
    if (!media.has(u)) media.set(u, `img${media.size + 1}${(/\.[a-z0-9]{2,5}$/i.exec(u) || ['.png'])[0].toLowerCase()}`);
    return media.get(u);
  };
  const where = new Map(); let k = 1;
  const flat = items.flatMap((it) => (it.type === 'chapter' ? [{ chapter: it }, ...it.pages.map((p) => ({ p, chapter: it }))] : [{ p: it }]));
  for (const x of flat) { x.file = `s${String(k++).padStart(3, '0')}.xhtml`; if (x.p) where.set(x.p.slug, x.file); }
  for (const x of flat) {
    let body;
    if (!x.p) body = `<h1>${esc(x.chapter.name)}</h1>${x.chapter.description ? `<p>${esc(x.chapter.description)}</p>` : ''}`;
    else {
      const tree = parse(x.p.html);
      walk(tree, (n) => {
        if (n.attrs?.src) n.attrs.src = fixImg(n.attrs.src);
        if (n.attrs?.href) { const m = new RegExp(`^/books/${book.slug}/page/([^/#?]+)(#.*)?$`).exec(n.attrs.href); n.attrs.href = m && where.has(m[1]) ? where.get(m[1]) + (m[2] || '') : n.attrs.href.startsWith('/') ? 'https://scout.adrianlam.com' + n.attrs.href : n.attrs.href; }
        if (n.attrs && 'data-checked' in n.attrs) delete n.attrs['data-checked'];
      });
      body = `<h1>${esc(x.p.name)}</h1>${xhtml(tree)}`;
    }
    chapters.push({ file: x.file, title: x.p ? x.p.name : x.chapter.name, data: `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en"><head><title>${esc(x.p ? x.p.name : x.chapter.name)}</title><link rel="stylesheet" href="style.css" type="text/css"/></head><body>${body}</body></html>` });
  }
  const navItems = items.map((it) => (it.type === 'chapter' ? `<li><a href="${flat.find((x) => !x.p && x.chapter === it).file}">${esc(it.name)}</a><ol>${it.pages.map((p) => `<li><a href="${where.get(p.slug)}">${esc(p.name)}</a></li>`).join('')}</ol></li>` : `<li><a href="${where.get(it.slug)}">${esc(it.name)}</a></li>`)).join('');
  const files = [
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: '<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' },
    { name: 'OEBPS/style.css', data: 'body{font-family:serif;line-height:1.5}pre,code{font-family:monospace}pre{white-space:pre-wrap}table{border-collapse:collapse}td,th{border:1px solid #999;padding:.2em .4em}.callout{border-left:4px solid #888;padding:.2em .8em;margin:1em 0}img{max-width:100%}' },
    { name: 'OEBPS/nav.xhtml', data: `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en"><head><title>Contents</title></head><body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${navItems}</ol></nav></body></html>` },
    ...chapters.map((c) => ({ name: `OEBPS/${c.file}`, data: c.data })),
  ];
  const mediaItems = [];
  for (const [url, name] of media) {
    const bytes = getFile ? await getFile(url) : null; if (!bytes) continue;
    const ext = name.split('.').pop(); const type = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' }[ext] || 'image/png';
    files.push({ name: `OEBPS/${name}`, data: bytes }); mediaItems.push(`<item id="m${mediaItems.length}" href="${name}" media-type="${type}"/>`);
  }
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  files.splice(2, 0, { name: 'OEBPS/content.opf', data: `<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">${esc(id)}</dc:identifier><dc:title>${esc(book.name)}</dc:title><dc:language>en</dc:language>${book.credit ? `<dc:rights>${esc(book.credit)}</dc:rights>` : ''}<meta property="dcterms:modified">${modified}</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/>${chapters.map((c, i) => `<item id="c${i}" href="${c.file}" media-type="application/xhtml+xml"/>`).join('')}${mediaItems.join('')}</manifest><spine>${chapters.map((c, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>` });
  return makeZip(files);
}
