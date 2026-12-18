// Import: Markdown files or folders, Obsidian vaults, Notion exports, BookStack "Portable
// ZIP" exports and plain web pages. Everything is read here in the browser; pictures and
// attachments are uploaded, the pages are sent to /api/edit/import, and the Worker cleans
// every page again before it is saved.
import { readZip } from '/assets/zip.0bcdedcf.js';
import { mdToHtml } from '/assets/mdconv.c39dccc1.js';
import { slugify, mapLinks, parse, plain } from '/assets/html.3fc576c3.js';

const $ = (s, el = document) => el.querySelector(s);
const form = $('form[data-import]');
const status = $('[data-import-status]'); const prev = $('[data-import-preview]');
const dec = new TextDecoder();
const say = (t, bad) => { status.textContent = t; status.classList.toggle('bad', !!bad); };

async function api(method, url, data, raw) {
  const res = await fetch(url, { method, headers: raw ? { 'content-type': raw.type || 'application/octet-stream', 'x-scout': '1' } : { 'content-type': 'application/json', 'x-scout': '1' }, body: raw || (data === undefined ? undefined : JSON.stringify(data)) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
  return out;
}

// All chosen files as [{ path, data }], with ZIPs opened.
async function gather() {
  const out = [];
  const add = async (path, file) => {
    const data = new Uint8Array(await file.arrayBuffer());
    if (/\.zip$/i.test(path)) { for (const z of await readZip(data)) if (!/(^|\/)(__MACOSX|\.)/.test(z.name)) out.push({ path: z.name, data: z.data }); }
    else out.push({ path, data });
  };
  for (const f of form.files.files) await add(f.name, f);
  for (const f of form.folder.files) if (!/(^|\/)\./.test(f.webkitRelativePath)) await add(f.webkitRelativePath || f.name, f);
  return out;
}

const IMG = /\.(png|jpe?g|gif|webp|avif|svg)$/i;
const stripId = (s) => s.replace(/\s+[0-9a-f]{32}$/i, '').replace(/\s+[0-9a-f]{32}(?=\.\w+$)/i, ''); // Notion adds ids to names
const baseName = (p) => p.split('/').pop().replace(/\.(md|markdown|txt|html?)$/i, '');
const dirOf = (p) => p.split('/').slice(0, -1).join('/');
const norm = (p) => { const out = []; for (const s of p.split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); } return out.join('/'); };

// Markdown-like sources -> one book; the first folder level becomes chapters.
function fromMarkdown(files, kind) {
  const pagesIn = files.filter((f) => /\.(md|markdown|txt)$/i.test(f.path));
  const htmlIn = kind === 'html' ? files.filter((f) => /\.html?$/i.test(f.path)) : [];
  const all = [...pagesIn, ...htmlIn];
  if (!all.length) throw new Error('No Markdown or web pages found in what you picked');
  // Common top folder = the book's name.
  const tops = new Set(all.map((f) => f.path.split('/')[0]));
  const root = tops.size === 1 && all.every((f) => f.path.includes('/')) ? [...tops][0] : '';
  const rel = (p) => (root ? p.slice(root.length + 1) : p);
  const slugs = new Map(); const used = new Set();
  const pageName = (f) => stripId(baseName(f.path)).replace(/[-_]+/g, (m) => (kind === 'markdown' && !/\s/.test(baseName(f.path)) ? ' ' : m)).trim() || 'Untitled';
  for (const f of all) { let s = slugify(pageName(f)); let k = 2; const b = s; while (used.has(s)) s = `${b}-${k++}`; used.add(s); slugs.set(f.path, s); }
  const byName = new Map(all.map((f) => [pageName(f).toLowerCase(), f.path]));
  const media = new Map(); // zip path -> { data, name }
  const findFile = (from, ref) => {
    const clean = decodeURIComponent(ref.split('#')[0].split('?')[0]);
    const cands = [norm(`${dirOf(from)}/${clean}`), norm(clean), ...(root ? [norm(`${root}/${clean}`)] : [])];
    for (const c of cands) { const f = files.find((x) => x.path === c); if (f) return f; }
    const name = clean.split('/').pop(); return files.find((x) => x.path.split('/').pop() === name) || null;
  };
  const items = []; const chapters = new Map();
  for (const f of all.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))) {
    const r = rel(f.path); const parts = r.split('/');
    let text = dec.decode(f.data);
    let tags = [];
    if (/\.html?$/i.test(f.path)) { const m = /<body[^>]*>([\s\S]*)<\/body>/i.exec(text); text = m ? m[1] : text; }
    if (/\.html?$/i.test(f.path)) { // pictures inlined as data: URLs (BookStack "Contained web file") become real files
      let n = 0;
      text = text.replace(/(<img\b[^>]*?\bsrc=)(["'])data:image\/(png|jpe?g|gif|webp|avif);base64,([A-Za-z0-9+/=\s]+)\2/gi, (m, pre, q, ext, b64) => {
        const bin = atob(b64.replace(/\s+/g, '')); const data = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
        const path = `${f.path}.img${++n}.${ext.toLowerCase().replace('jpeg', 'jpg')}`; const x = { path, data }; files.push(x); media.set(path, x);
        return `${pre}${q}scout-media:${encodeURIComponent(path)}${q}`;
      });
    }
    else {
      const fm = /^---\n([\s\S]*?)\n---\n/.exec(text); // front matter: tags only
      if (fm) { text = text.slice(fm[0].length); const t = /^tags:\s*\[?([^\n\]]*)\]?/m.exec(fm[1]); if (t) tags = t[1].split(',').map((x) => x.trim().replace(/^["'#]|["']$/g, '')).filter(Boolean).map((name) => ({ name, value: '' })); }
      text = text.replace(/(^|\s)#([A-Za-z][\w/-]{1,40})\b/g, (m, s, t) => { if (kind === 'obsidian') { tags.push({ name: t, value: '' }); } return m; });
    }
    const name = pageName(f);
    let html = /\.html?$/i.test(f.path) ? text : mdToHtml(text.replace(new RegExp(`^#\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\n`, 'i'), ''), {
      wikiLink: ({ image, target, hash, label }) => {
        if (image) { const x = findFile(f.path, target); if (x) { media.set(x.path, x); return `![${label}](scout-media:${encodeURIComponent(x.path)})`; } return null; }
        const p = byName.get(target.toLowerCase()) || byName.get(stripId(target).toLowerCase());
        return p ? `[${label}](scout-page:${slugs.get(p)}${hash ? '#' + slugify(hash.slice(1)) : ''})` : label;
      },
    });
    html = mapLinks(html, (u, k) => {
      if (/^(https?:|mailto:|tel:|#|scout-)/i.test(u)) return undefined;
      const x = findFile(f.path, u); if (!x) return undefined;
      if (/\.(md|markdown|html?)$/i.test(x.path) && slugs.has(x.path)) return `scout-page:${slugs.get(x.path)}`;
      media.set(x.path, x); return `scout-media:${encodeURIComponent(x.path)}`;
    });
    const page = { type: 'page', name, slug: slugs.get(f.path), html, tags };
    if (parts.length > 1) {
      const ch = stripId(parts[0]);
      if (!chapters.has(ch)) { const c = { type: 'chapter', name: ch, description: '', pages: [] }; chapters.set(ch, c); items.push(c); }
      chapters.get(ch).pages.push(page);
    } else items.push(page);
  }
  return { books: [{ name: stripId(root) || 'Imported', description: '', items }], media };
}

// BookStack Portable ZIP: data.json + files/.
function fromBookStack(files) {
  const dj = files.find((f) => /(^|\/)data\.json$/.test(f.path));
  if (!dj) throw new Error('This is not a BookStack Portable ZIP (no data.json). In BookStack, use Export > Portable ZIP.');
  const data = JSON.parse(dec.decode(dj.data));
  const prefix = dj.path.replace(/data\.json$/, '');
  const media = new Map(); const refs = new Map(); // "image:22" -> zip path
  const page = (p) => {
    for (const im of p.images || []) refs.set(`image:${im.id}`, `${prefix}files/${im.file}`);
    for (const at of p.attachments || []) if (at.file) refs.set(`attachment:${at.id}`, `${prefix}files/${at.file}`);
    let html = p.markdown ? mdToHtml(p.markdown) : p.html || '';
    html = html.replace(/\[\[bsexport:(image|attachment|page|chapter|book):(\d+)\]\]/g, (m, k, id) => {
      if (k === 'image' || k === 'attachment') { const path = refs.get(`${k}:${id}`); const f = path && files.find((x) => x.path === path); if (f) { media.set(path, f); return `scout-media:${encodeURIComponent(path)}`; } }
      if (k === 'page' && pageSlugs.has(+id)) return `scout-page:${pageSlugs.get(+id)}`;
      return '#';
    });
    const links = (p.attachments || []).filter((a) => refs.has(`attachment:${a.id}`)).map((a) => `<p><a class="file-link" href="[[bsexport:attachment:${a.id}]]">${a.name}</a></p>`).join('').replace(/\[\[bsexport:attachment:(\d+)\]\]/g, (m, id) => { const path = refs.get(`attachment:${id}`); const f = files.find((x) => x.path === path); if (f) { media.set(path, f); return `scout-media:${encodeURIComponent(path)}`; } return '#'; });
    return { type: 'page', name: p.name, slug: pageSlugs.get(p.id), html: html + links, markdown: p.markdown || null, tags: (p.tags || []).map((t) => ({ name: t.name, value: t.value || '' })) };
  };
  const pageSlugs = new Map(); const used = new Set();
  const all = [...(data.book?.pages || []), ...(data.book?.chapters || []).flatMap((c) => c.pages || []), ...(data.chapter?.pages || []), ...(data.page ? [data.page] : [])];
  for (const p of all) { let s = slugify(p.name); let k = 2; const b = s; while (used.has(s)) s = `${b}-${k++}`; used.add(s); pageSlugs.set(p.id, s); }
  const desc = (h) => plain(parse(h || '')).slice(0, 2000);
  let book;
  if (data.book) {
    const items = [...(data.book.chapters || []).map((c) => ({ ...c, kind: 'chapter' })), ...(data.book.pages || []).map((p) => ({ ...p, kind: 'page' }))].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
      .map((x) => (x.kind === 'chapter' ? { type: 'chapter', name: x.name, description: desc(x.description_html), tags: (x.tags || []).map((t) => ({ name: t.name, value: t.value || '' })), pages: (x.pages || []).sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0)).map(page) } : page(x)));
    book = { name: data.book.name, description: desc(data.book.description_html), tags: (data.book.tags || []).map((t) => ({ name: t.name, value: t.value || '' })), items };
  } else if (data.chapter) book = { name: data.chapter.name, description: desc(data.chapter.description_html), items: [{ type: 'chapter', name: data.chapter.name, description: desc(data.chapter.description_html), pages: (data.chapter.pages || []).map(page) }] };
  else if (data.page) book = { name: data.page.name, description: '', items: [page(data.page)] };
  else throw new Error('That BookStack export has no book, chapter or page in it');
  return { books: [book], media };
}

let plan = null;
async function prepare() {
  const files = await gather();
  if (!files.length) throw new Error('Pick some files or a folder first');
  const kind = form.kind.value;
  // A BookStack "Contained web file" is one .html page with its images inlined: read it as a web page.
  const bsHtml = kind === 'bookstack' && !files.some((f) => /(^|\/)data\.json$/.test(f.path)) && files.some((f) => /\.html?$/i.test(f.path));
  plan = kind === 'bookstack' && !bsHtml ? fromBookStack(files) : fromMarkdown(files, bsHtml ? 'html' : kind);
  const b = plan.books[0];
  if (form.book_name.value.trim()) b.name = form.book_name.value.trim();
  const pages = b.items.reduce((n, i) => n + (i.type === 'chapter' ? i.pages.length : 1), 0);
  const chs = b.items.filter((i) => i.type === 'chapter').length;
  prev.hidden = false;
  prev.textContent = `Ready: "${b.name}", ${pages} pages${chs ? ` in ${chs} chapters` : ''}, ${plan.media.size} pictures or files.`;
  return plan;
}
form.addEventListener('change', async (e) => { if (e.target.type === 'file' || e.target.name === 'kind') { try { await prepare(); say(''); } catch (err) { prev.hidden = true; say(err.message, true); } } });

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = form.querySelector('button[type="submit"]'); btn.disabled = true;
  try {
    const p = await prepare();
    const into = form.into.value === 'existing' ? +form.book_id.value : null;
    // Upload pictures and files, then point the pages at them.
    const urls = new Map(); const ids = []; let n = 0;
    for (const [path, f] of p.media) {
      say(`Uploading ${++n} of ${p.media.size}…`);
      const name = path.split('/').pop();
      const type = IMG.test(name) ? { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml' }[name.split('.').pop().toLowerCase()] : 'application/octet-stream';
      try { const r = await api('POST', `/api/edit/files?kind=${IMG.test(name) ? 'image' : 'file'}&name=${encodeURIComponent(name)}`, null, new Blob([f.data], { type })); urls.set(path, r.url); ids.push(r.id); } catch (err) { say(`${name}: ${err.message}`); }
    }
    const book = p.books[0];
    const bookSlug = into ? form.book_id.selectedOptions[0].dataset.slug : slugify(book.name);
    const fix = (html) => html.replace(/scout-media:([^"')\s]+)/g, (m, x) => urls.get(decodeURIComponent(x)) || '#').replace(/scout-page:([a-z0-9-]+)/g, (m, s) => (bookSlug ? `/books/${bookSlug}/page/${s}` : '#'));
    for (const it of book.items) for (const pg of it.type === 'chapter' ? it.pages : [it]) { pg.html = fix(pg.html); if (pg.markdown) pg.markdown = fix(pg.markdown); }
    book.visibility = form.public.checked ? 'public' : 'private';
    say('Saving pages…');
    const r = await api('POST', '/api/edit/import', into ? { into_book: into, books: [book] } : { books: [book], source: form.kind.value });
    const bookId = into || (Array.isArray(r) && r[0]?.id);
    if (ids.length && bookId) await api('POST', '/api/edit/files/attach', { ids, book_id: bookId });
    say('Done.');
    location.href = `/books/${into ? bookSlug : r[0].slug}`;
  } catch (err) { say(err.message, true); btn.disabled = false; }
});
