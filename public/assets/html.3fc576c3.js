// Scout's HTML toolkit: a small, forgiving HTML parser and an allowlist sanitiser, plus
// plain text, headings and Markdown out of the same tree. Every page body goes through
// sanitize() on save (the editor, the API, imports), so what the Worker serves is only the
// tags and attributes listed here. No dependencies; runs in Workers, Node and the browser.

const VOID = new Set(['br', 'hr', 'img', 'col', 'wbr', 'input', 'source', 'area', 'base', 'link', 'meta', 'embed', 'track', 'param']);
const DROP_WITH_CONTENT = new Set(['script', 'style', 'template', 'noscript', 'iframe', 'object', 'svg', 'math', 'textarea', 'select', 'button', 'head', 'title', 'canvas', 'audio', 'video']);
// tag -> allowed attributes (besides the global ones)
const TAGS = {
  p: [], br: [], hr: [], h1: [], h2: [], h3: [], h4: [], h5: [], h6: [],
  strong: [], b: [], em: [], i: [], u: [], s: [], del: [], ins: [], mark: [], sub: [], sup: [], small: [],
  code: [], pre: [], kbd: [], samp: [], var: [], abbr: [], cite: [], q: [], blockquote: [],
  ul: [], ol: ['start', 'reversed'], li: ['data-checked', 'value'], dl: [], dt: [], dd: [],
  table: [], thead: [], tbody: [], tfoot: [], tr: [], th: ['colspan', 'rowspan', 'scope'], td: ['colspan', 'rowspan'], caption: [], colgroup: [], col: ['span'],
  a: ['href'], img: ['src', 'alt', 'width', 'height', 'data-diagram'],
  figure: [], figcaption: [], div: [], span: [], details: ['open'], summary: [], section: [], aside: [],
};
const GLOBAL = ['id', 'class', 'title', 'lang', 'dir'];
// Classes the reader and editor style; anything else is dropped.
const CLASSES = /^(callout|callout-(info|success|warning|danger)|checklist|language-[a-z0-9+#-]{1,20}|align-(left|center|right)|wide|file-link|diagram|table-wrap|todo)$/;
const RENAME = { b: 'strong', i: 'em', strike: 's', section: 'div', aside: 'div' };
const BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'blockquote', 'pre', 'figure', 'figcaption', 'details', 'summary', 'hr', 'section', 'aside']);
// Opening one of these closes an open <p> (as browsers do).
const CLOSES_P = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'dl', 'table', 'blockquote', 'pre', 'figure', 'details', 'hr', 'section', 'aside']);

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', copy: '©', reg: '®', trade: '™', middot: '·', bull: '•', times: '×', deg: '°', rarr: '→', larr: '←', laquo: '«', raquo: '»', shy: '', zwj: '', zwnj: '', ensp: ' ', emsp: ' ', thinsp: ' ', sect: '§', para: '¶', euro: '€', pound: '£', cent: '¢', frac12: '½', frac14: '¼', frac34: '¾', plusmn: '±', divide: '÷', check: '✓' };

export function decode(s) {
  return String(s).replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,31});?/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : '\ufffd';
    }
    const v = NAMED[e] ?? NAMED[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- parse: HTML text -> tree of { tag, attrs, children } and strings ----------
export function parse(html) {
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const closeTo = (tag) => {
    for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; return true; }
    return false;
  };
  const src = String(html ?? '');
  let i = 0;
  const re = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^>]*>?|<\?[^>]*>?|<\/([a-zA-Z][a-zA-Z0-9-]*)[^>]*>|<([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let m;
  while ((m = re.exec(src))) {
    if (m.index > i) top().children.push(decode(src.slice(i, m.index)));
    i = re.lastIndex;
    if (m[1]) { // end tag
      const tag = m[1].toLowerCase();
      if (tag === 'p' && !stack.some((n) => n.tag === 'p')) { top().children.push({ tag: 'p', attrs: {}, children: [] }); continue; }
      if (tag === 'br') { top().children.push({ tag: 'br', attrs: {}, children: [] }); continue; }
      closeTo(tag);
    } else if (m[2]) { // start tag
      const tag = m[2].toLowerCase();
      const attrs = {};
      const ar = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let a;
      while ((a = ar.exec(m[3]))) {
        const name = a[1].toLowerCase();
        if (!(name in attrs)) attrs[name] = decode(a[2] ?? a[3] ?? a[4] ?? '');
      }
      if (DROP_WITH_CONTENT.has(tag) && !m[3].trim().endsWith('/')) {
        const end = new RegExp(`</${tag}\\s*>`, 'ig');
        end.lastIndex = i;
        const e = end.exec(src);
        i = e ? end.lastIndex : src.length;
        re.lastIndex = i;
        continue;
      }
      if (CLOSES_P.has(tag)) closeTo('p');
      if (tag === 'li') { const k = stack.map((n) => n.tag).lastIndexOf('li'); const l = Math.max(stack.map((n) => n.tag).lastIndexOf('ul'), stack.map((n) => n.tag).lastIndexOf('ol')); if (k > l && k > 0) stack.length = k; }
      if (tag === 'tr' || tag === 'td' || tag === 'th' || tag === 'dt' || tag === 'dd' || tag === 'option') {
        const names = stack.map((n) => n.tag);
        const scope = tag === 'tr' ? ['tr'] : tag === 'td' || tag === 'th' ? ['td', 'th'] : ['dt', 'dd'];
        const limit = tag === 'tr' ? Math.max(names.lastIndexOf('table'), names.lastIndexOf('tbody'), names.lastIndexOf('thead'), names.lastIndexOf('tfoot')) : tag === 'dt' || tag === 'dd' ? names.lastIndexOf('dl') : names.lastIndexOf('tr');
        for (let k = stack.length - 1; k > limit && k > 0; k--) if (scope.includes(stack[k].tag)) { stack.length = k; break; }
      }
      const node = { tag, attrs, children: [] };
      top().children.push(node);
      if (!VOID.has(tag) && !/\/\s*$/.test(m[3])) stack.push(node);
    }
  }
  if (i < src.length) top().children.push(decode(src.slice(i).replace(/<[\s\S]*$/, (t) => (t.length > 1 && /<[a-zA-Z/!?]/.test(t) ? '' : t))));
  return root;
}

// ---------- URLs ----------
export function safeUrl(value, { image = false } = {}) {
  const v = String(value ?? '').trim();
  const probe = v.replace(/[\u0000-\u0020\u007f-\u009f]/g, '').toLowerCase();
  if (!probe) return null;
  if (/^(https?:|mailto:|tel:)/.test(probe)) return image && !probe.startsWith('http') ? null : v;
  if (/^[a-z][a-z0-9+.-]*:/.test(probe)) return null; // javascript:, data:, vbscript:, anything else
  if (probe.startsWith('//')) return image ? 'https:' + v : 'https:' + v;
  return v; // relative: /path, #anchor, page/x
}

// ---------- sanitize: keep only the allowlist ----------
export function sanitize(tree) {
  const clean = (node) => {
    const out = [];
    for (const c of node.children) {
      if (typeof c === 'string') { if (c) out.push(c.replace(/\u0000/g, '')); continue; }
      let tag = RENAME[c.tag] || c.tag;
      if (tag === 'font' || tag === 'center' || tag === 'main' || tag === 'article' || tag === 'header' || tag === 'footer' || tag === 'nav' || tag === 'label' || tag === 'tt' || tag === 'big') { out.push(...clean(c)); continue; }
      if (tag === 'input') { // a task-list checkbox (Markdown "- [x]") becomes data-checked on its <li>
        if ((c.attrs.type || '').toLowerCase() === 'checkbox') out.push({ tag: '#check', attrs: { checked: 'checked' in c.attrs }, children: [] });
        continue;
      }
      if (!TAGS[tag]) { if (!VOID.has(c.tag)) out.push(...clean(c)); continue; }
      const allowed = [...GLOBAL, ...TAGS[tag]];
      const attrs = {};
      for (const [k, v] of Object.entries(c.attrs)) {
        if (!allowed.includes(k)) continue;
        if (k === 'class') { const cls = v.split(/\s+/).filter((x) => CLASSES.test(x)); if (cls.length) attrs.class = cls.join(' '); continue; }
        if (k === 'id') { const id = v.replace(/[^A-Za-z0-9_:.-]/g, '').slice(0, 80); if (id) attrs.id = id; continue; }
        if (k === 'href') { const u = safeUrl(v); if (u) attrs.href = u; continue; }
        if (k === 'src') { const u = safeUrl(v, { image: true }); if (u) attrs.src = u; continue; }
        if (['width', 'height', 'colspan', 'rowspan', 'start', 'span', 'value'].includes(k)) { const n = parseInt(v, 10); if (n > 0 && n < 10000) attrs[k] = String(n); continue; }
        if (k === 'data-checked') { attrs[k] = v === 'false' ? 'false' : 'true'; continue; }
        if (k === 'open' || k === 'reversed') { attrs[k] = ''; continue; }
        if (k === 'scope') { if (/^(row|col|rowgroup|colgroup)$/.test(v)) attrs.scope = v; continue; }
        if (k === 'dir') { if (/^(ltr|rtl|auto)$/.test(v)) attrs.dir = v; continue; }
        attrs[k] = String(v).slice(0, k === 'data-diagram' ? 200 : 500);
      }
      if (tag === 'img' && !attrs.src) continue;
      if (tag === 'a' && attrs.href && /^https?:/i.test(attrs.href)) attrs.rel = 'noopener';
      let children = VOID.has(tag) ? [] : clean(c);
      if (tag === 'li') { // a leading checkbox marks a checklist item
        const k = children.findIndex((x) => typeof x !== 'string' || x.trim());
        if (k >= 0 && children[k].tag === '#check') { attrs['data-checked'] = children[k].attrs.checked ? 'true' : 'false'; children.splice(k, 1); if (typeof children[k] === 'string') children[k] = children[k].replace(/^\s+/, ''); }
        if (k >= 0 && children[k] && children[k].tag === 'p') { const p = children[k]; const j = p.children.findIndex((x) => typeof x !== 'string' || x.trim()); if (j >= 0 && p.children[j].tag === '#check') { attrs['data-checked'] = p.children[j].attrs.checked ? 'true' : 'false'; p.children.splice(j, 1); } }
      }
      children = children.filter((x) => x.tag !== '#check');
      out.push({ tag, attrs, children });
    }
    return out;
  };
  const root = { tag: '#root', attrs: {}, children: clean(tree) };
  // A list whose items all carry data-checked is a checklist.
  walk(root, (n) => { if ((n.tag === 'ul' || n.tag === 'ol') && n.children.some((c) => c.attrs && 'data-checked' in c.attrs)) { const cls = new Set((n.attrs.class || '').split(' ').filter(Boolean)); cls.add('checklist'); n.attrs.class = [...cls].join(' '); for (const c of n.children) if (c.tag === 'li' && !('data-checked' in c.attrs)) c.attrs['data-checked'] = 'false'; } });
  return root;
}

export function walk(node, fn) {
  fn(node);
  for (const c of node.children || []) if (typeof c !== 'string') walk(c, fn);
}

// ---------- serialise ----------
export function render(node) {
  if (typeof node === 'string') return String(node).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inner = node.children.map(render).join('');
  if (node.tag === '#root') return inner;
  const attrs = Object.entries(node.attrs).map(([k, v]) => (v === '' && (k === 'open' || k === 'reversed') ? ` ${k}` : ` ${k}="${esc(v)}"`)).join('');
  if (VOID.has(node.tag)) return `<${node.tag}${attrs}>`;
  const nl = BLOCK.has(node.tag) && node.tag !== 'li' && node.tag !== 'td' && node.tag !== 'th' ? '\n' : '';
  return `<${node.tag}${attrs}>${inner}</${node.tag}>${nl}`;
}

// ---------- text, headings, ids ----------
export function textOf(node) {
  if (typeof node === 'string') return node;
  if (node.tag === 'br') return '\n';
  if (node.tag === 'img') return node.attrs.alt ? ` ${node.attrs.alt} ` : '';
  const inner = node.children.map(textOf).join('');
  return BLOCK.has(node.tag) ? `\n${inner}\n` : inner;
}
export const plain = (tree) => textOf(tree).replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();

export function slugify(s, max = 60) {
  return String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '') || 'untitled';
}

// Gives every h2-h4 an id (keeping good existing ones) and returns them for "On this page".
export function headings(tree) {
  const seen = new Set();
  walk(tree, (n) => { if (n.attrs && n.attrs.id && !/^h[1-6]$/.test(n.tag)) seen.add(n.attrs.id); });
  const out = [];
  walk(tree, (n) => {
    if (!/^h[2-4]$/.test(n.tag)) return;
    const text = plain(n).replace(/\s+/g, ' ').trim();
    if (!text) return;
    let id = n.attrs.id || slugify(text, 50);
    let k = 2; const base = id;
    while (seen.has(id)) id = `${base}-${k++}`;
    seen.add(id);
    n.attrs.id = id;
    out.push({ id, level: +n.tag[1], text });
  });
  return out;
}

// One call for the save path: clean HTML, its plain text and its headings.
export function cleanPage(html) {
  const tree = sanitize(parse(html));
  // Drop empty paragraphs at the end, which editors leave behind.
  while (tree.children.length) {
    const last = tree.children[tree.children.length - 1];
    if (typeof last === 'string' ? !last.trim() : last.tag === 'p' && !plain(last) && !last.children.some((c) => c.tag === 'img')) tree.children.pop(); else break;
  }
  const hs = headings(tree);
  return { html: render(tree).trim(), text: plain(tree), headings: hs };
}

// Rewrites links (href and src) with fn(url) -> url | undefined (keep).
export function mapLinks(html, fn) {
  const tree = parse(html);
  walk(tree, (n) => {
    for (const k of ['href', 'src']) if (n.attrs && n.attrs[k]) { const v = fn(n.attrs[k], k, n); if (v !== undefined) n.attrs[k] = v; }
  });
  return render(tree);
}
