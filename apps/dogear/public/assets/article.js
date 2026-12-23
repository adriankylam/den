// Turns the HTML of a feed article into something safe and tidy to show: known tags only,
// pictures through Dogear (/api/v1/feeds/img), no trackers, ads or "gift article" lines.

export const imgUrl = (src, base) => { try { const u = new URL(src, base || undefined); return /^https?:$/.test(u.protocol) ? `/api/v1/feeds/img?u=${encodeURIComponent(u.href)}` : null; } catch { return null; } };

// Article HTML, cleaned: a short allowlist of tags and attributes, pictures through
// Dogear, links open outside. The page's CSP blocks scripts and inline handlers anyway.
const KEEP = new Set(['P', 'BR', 'A', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'INS', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'CODE', 'IMG', 'FIGURE', 'FIGCAPTION', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION', 'HR', 'SUP', 'SUB', 'SPAN', 'DIV', 'SMALL', 'MARK', 'DL', 'DT', 'DD', 'ABBR', 'CITE', 'Q', 'KBD', 'TIME', 'SECTION', 'ARTICLE', 'ASIDE', 'HEADER', 'FOOTER', 'DETAILS', 'SUMMARY']);
const DROP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'LINK', 'META', 'BASE', 'SVG', 'MATH', 'CANVAS']);
// A lazy-loaded picture's real address: src, unless it's a placeholder; else data-src and friends,
// else the biggest srcset entry (also from a <picture>'s <source>).
const LAZY_ATTRS = ['data-src', 'data-lazy-src', 'data-original', 'data-url', 'data-hi-res-src'];
const fromSrcset = (v) => {
  const parts = String(v || '').split(/,\s+(?=\S)/).map((x) => x.trim().split(/\s+/)).filter((x) => x[0]);
  if (!parts.length) return '';
  const size = (d) => parseFloat(d || '1') * (/x$/.test(d || '') ? 1000 : 1) || 0;
  return parts.sort((a, b) => size(b[1]) - size(a[1]))[0][0];
};
function bestSrc(img, picture) {
  const src = img.getAttribute('src') || '';
  if (src && !/^data:/i.test(src) && !/\b(blank|spacer|placeholder|transparent|lazy)\b[^/]*\.(gif|png|svg)/i.test(src)) return src;
  for (const a of LAZY_ATTRS) if (img.getAttribute(a)) return img.getAttribute(a);
  const set = img.getAttribute('srcset') || img.getAttribute('data-srcset');
  if (set) return fromSrcset(set);
  const source = picture && picture.querySelector('source[srcset], source[data-srcset]');
  return source ? fromSrcset(source.getAttribute('srcset') || source.getAttribute('data-srcset')) : '';
}
// Lines that are only an advert marker ("Advertisement", "Story continues below", ...).
// Also The Age / SMH "gift article" and sharing prompts.
const PROMO_LINE = /^(no gift articles left|you('|’)ve used all (of )?your gift articles[^]*|\d+ more will become available[^]*|you have reached your maximum number of saved items[^]*|remove items from your saved list[^]*|\d+ ?\/ ?\d+|gift this article[^]*|you have \d+ gift articles? (left|remaining)[^]*|share this article[^]*|save articles? for later[^]*|add articles to your saved list[^]*|copy link|license this article|we're sorry, this feature is currently unavailable[^]*)\.?$/i;
const AD_LINE = /^(advertisement|advertisment|advert|sponsored( content)?|ad|ads|story continues below( advertisement)?|article continues below( advertisement)?|continue reading below|scroll to continue( with content)?)\.?$/i;

// A post that is just a picture (a comic, a photo of the day): no banner on top, no full-text fetch.
export const pictureOnly = (html) => /<img\b/i.test(html || '') && String(html || '').replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim().length < 60;

export function cleanArticle(html, base) {
  // Handlers come off as text first, so parsing doesn't log CSP reports (they would be blocked anyway).
  const pre = String(html || '').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  const doc = new DOMParser().parseFromString(`<div>${pre}</div>`, 'text/html');
  const root = doc.body.firstElementChild || doc.body;
  // Pictures that only exist inside <noscript> (lazy loaders): keep them.
  for (const ns of [...root.querySelectorAll('noscript')]) {
    const inner = new DOMParser().parseFromString(`<div>${ns.textContent || ns.innerHTML}</div>`, 'text/html').body.firstElementChild;
    const img = inner && inner.querySelector('img');
    const prev = ns.previousElementSibling;
    if (img && !(prev && prev.tagName === 'IMG' && bestSrc(prev))) ns.replaceWith(doc.importNode(img, true));
  }
  for (const img of [...root.querySelectorAll('img')]) { const b = bestSrc(img, img.closest('picture')); if (b) img.setAttribute('src', b); }
  const walk = (node) => {
    for (const el of [...node.children]) {
      const tag = el.tagName;
      if (DROP.has(tag)) { el.remove(); continue; }
      if (tag === 'IFRAME' || tag === 'VIDEO' || tag === 'AUDIO') {
        const src = el.getAttribute('src') || (el.querySelector('source') && el.querySelector('source').getAttribute('src')) || '';
        let href = null; try { href = new URL(src, base || undefined).href; } catch { /* bad */ }
        if (href && /^https?:/.test(href)) { const a = doc.createElement('a'); a.href = href; a.textContent = tag === 'IFRAME' ? `▶ Open embedded content (${new URL(href).hostname})` : `▶ Play ${tag === 'VIDEO' ? 'video' : 'audio'}`; const p = doc.createElement('p'); p.append(a); el.replaceWith(p); walk(p); } else el.remove();
        continue;
      }
      if (tag === 'PICTURE') { const img = el.querySelector('img'); if (img) { el.replaceWith(img); walk({ children: [img] }); } else el.remove(); continue; }
      if (!KEEP.has(tag)) { el.replaceWith(...el.childNodes); continue; }
      for (const at of [...el.attributes]) {
        const n = at.name.toLowerCase();
        const ok = (tag === 'A' && n === 'href') || (tag === 'IMG' && (n === 'src' || n === 'alt' || n === 'width' || n === 'height')) || ((tag === 'TD' || tag === 'TH') && (n === 'colspan' || n === 'rowspan')) || (n === 'title') || (tag === 'TIME' && n === 'datetime');
        if (!ok) el.removeAttribute(at.name);
      }
      if (tag === 'A') {
        let href = el.getAttribute('href') || '';
        try { href = new URL(href, base || undefined).href; } catch { href = ''; }
        if (/^(https?:|mailto:)/i.test(href)) { el.setAttribute('href', href); el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noopener noreferrer'); } else el.removeAttribute('href');
      }
      if (tag === 'IMG') {
        const src = imgUrl(el.getAttribute('src') || '', base);
        if (!src) { el.remove(); continue; }
        el.setAttribute('src', src); el.setAttribute('loading', 'lazy'); el.setAttribute('decoding', 'async');
        const w = +el.getAttribute('width');
        if (w && w < 3) { el.remove(); continue; } // tracking pixels
      }
      walk(el);
    }
  };
  walk(root);
  // Advert markers left as lines of their own.
  for (const el of [...root.querySelectorAll('p,div,span,small,figcaption,h3,h4,h5,h6,section,aside')]) {
    { const t = (el.textContent || '').trim(); if (el.isConnected && !el.querySelector('img') && (AD_LINE.test(t) || PROMO_LINE.test(t))) el.remove(); }
  }
  const tw = doc.createTreeWalker(root, 4);
  const ads = [];
  while (tw.nextNode()) { const t = tw.currentNode.nodeValue.trim(); if (AD_LINE.test(t) || PROMO_LINE.test(t)) ads.push(tw.currentNode); }
  ads.forEach((n) => n.remove());
  // The same picture twice in a row (placeholder + real copy): keep one.
  const seen = new Set();
  for (const img of [...root.querySelectorAll('img')]) { const k = img.getAttribute('src'); if (seen.has(k)) img.remove(); else seen.add(k); }
  // A picture's title text is its caption (xkcd's hover text, for example).
  for (const img of [...root.querySelectorAll('img[title]')]) {
    const t = (img.getAttribute('title') || '').trim();
    img.removeAttribute('title');
    if (!t || img.closest('figure')) continue;
    const fig = doc.createElement('figure'); const cap = doc.createElement('figcaption'); cap.textContent = t;
    img.replaceWith(fig); fig.append(img, cap);
  }
  // Headings shrink one step so the article's own title stays the biggest.
  for (const hh of [...root.querySelectorAll('h1,h2')]) { const n = doc.createElement('h3'); n.append(...hh.childNodes); hh.replaceWith(n); }
  return root.innerHTML;
}
