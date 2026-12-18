// Markdown <-> HTML in the browser, for the editor's Markdown mode and for imports.
// marked turns Markdown into HTML (GitHub flavour: tables, task lists, strikethrough);
// Turndown turns HTML back. Both sides understand Scout's checklists and callouts
// (> [!NOTE], > [!TIP], > [!WARNING], > [!CAUTION]). The result is cleaned by html.js
// here for the preview, and again by the Worker when it is saved.
import { marked } from '/assets/vendor/marked.5d098b6b.js';
import TurndownService from '/assets/vendor/turndown.bea8cd6a.js';
import { gfm } from '/assets/vendor/turndown-plugin-gfm.a72c38fc.js';
import { cleanPage } from '/assets/html.3fc576c3.js';

marked.setOptions({ gfm: true, breaks: false });
const KINDS = { NOTE: 'info', IMPORTANT: 'info', TIP: 'success', WARNING: 'warning', CAUTION: 'danger' };

export function mdToHtml(md, { wikiLink } = {}) {
  let src = String(md || '');
  // Obsidian-style [[Page]] and ![[image.png]] links, when the importer knows where they go.
  if (wikiLink) src = src.replace(/(!?)\[\[([^\]|#]+)(#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (m, bang, target, hash, label) => wikiLink({ image: !!bang, target: target.trim(), hash: hash || '', label: label || target.trim() }) ?? m);
  let html = marked.parse(src);
  html = html.replace(/<blockquote>\s*<p>\[!(NOTE|TIP|WARNING|CAUTION|IMPORTANT)\][^\S\n]*\n?/gi, (m, k) => `<blockquote data-callout="${KINDS[k.toUpperCase()]}"><p>`)
    .replace(/<blockquote data-callout="(\w+)">([\s\S]*?)<\/blockquote>/g, '<div class="callout callout-$1">$2</div>')
    .replace(/==([^=\n]+)==/g, '<mark>$1</mark>');
  return cleanPage(html).html;
}

let td;
function service() {
  if (td) return td;
  td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '_', hr: '---' });
  td.use(gfm);
  td.addRule('checklist', {
    filter: (n) => n.nodeName === 'LI' && n.hasAttribute('data-checked'),
    replacement: (content, n) => `- [${n.getAttribute('data-checked') === 'true' ? 'x' : ' '}] ${content.replace(/^\n+/, '').replace(/\n+$/, '').replace(/\n/gm, '\n  ')}\n`,
  });
  td.addRule('callout', {
    filter: (n) => n.nodeName === 'DIV' && /\bcallout\b/.test(n.className),
    replacement: (content, n) => {
      const k = (/callout-(\w+)/.exec(n.className) || [])[1];
      const tag = { info: 'NOTE', success: 'TIP', warning: 'WARNING', danger: 'CAUTION' }[k] || 'NOTE';
      return `\n\n> [!${tag}]\n${content.trim().split('\n').map((l) => `> ${l}`.trimEnd()).join('\n')}\n\n`;
    },
  });
  td.addRule('mark', { filter: ['mark'], replacement: (c) => `==${c}==` });
  td.keep(['details', 'summary', 'sub', 'sup', 'kbd']);
  return td;
}
export const htmlToMd = (html) => service().turndown(String(html || '')).replace(/\n{3,}/g, '\n\n').trim() + '\n';
