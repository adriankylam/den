// HTML (as cleaned by html.js) to Markdown, for exports and the readable backup. Covers what
// Scout's pages hold: headings, paragraphs, emphasis, links, images, lists and checklists,
// quotes, code, tables, callouts (as > [!NOTE] blocks) and details. Anything else keeps its text.
import { parse, plain } from './html.js';

const escText = (s) => s.replace(/\\/g, '\\\\').replace(/([*_`[\]<>])/g, '\\$1').replace(/^(\s*)([#>+-]|\d+\.)(\s)/gm, '$1\\$2$3');

function inline(nodes, ctx) {
  let out = '';
  for (const n of nodes) {
    if (typeof n === 'string') { out += ctx.pre ? n : escText(n.replace(/\s+/g, ' ')); continue; }
    const inner = () => inline(n.children, ctx);
    switch (n.tag) {
      case 'strong': case 'b': { const t = inner(); out += t.trim() ? `**${t}**` : t; break; }
      case 'em': case 'i': { const t = inner(); out += t.trim() ? `_${t}_` : t; break; }
      case 's': case 'del': { const t = inner(); out += t.trim() ? `~~${t}~~` : t; break; }
      case 'mark': { const t = inner(); out += t.trim() ? `==${t}==` : t; break; }
      case 'code': case 'kbd': case 'samp': { const t = plain(n); const tick = t.includes('`') ? '``' : '`'; out += `${tick}${t}${tick}`; break; }
      case 'br': out += '  \n'; break;
      case 'a': { const t = inner() || n.attrs.href || ''; const href = ctx.link ? ctx.link(n.attrs.href || '') : n.attrs.href; out += href ? `[${t}](${href.replace(/ /g, '%20').replace(/\)/g, '%29')})` : t; break; }
      case 'img': { const src = ctx.image ? ctx.image(n.attrs.src || '') : n.attrs.src; out += `![${(n.attrs.alt || '').replace(/[[\]]/g, '')}](${(src || '').replace(/ /g, '%20')})`; break; }
      case 'sub': out += `~${inner()}~`; break;
      case 'sup': out += `^${inner()}^`; break;
      default: out += inner();
    }
  }
  return out;
}

const BLOCKS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'blockquote', 'pre', 'table', 'hr', 'figure', 'details', 'dl']);

function blocks(nodes, ctx, depth = 0) {
  const out = []; let run = [];
  const flushRun = () => { const t = inline(run, ctx).trim(); if (t) out.push(t); run = []; };
  for (const n of nodes) {
    if (typeof n === 'string' || !BLOCKS.has(n.tag)) { run.push(n); continue; }
    flushRun();
    out.push(block(n, ctx, depth));
  }
  flushRun();
  return out.filter((b) => b !== '').join('\n\n');
}

function list(n, ctx, depth) {
  const ordered = n.tag === 'ol'; let k = +(n.attrs.start || 1);
  return n.children.filter((c) => c.tag === 'li').map((li) => {
    const mark = ordered ? `${k++}.` : '-';
    const check = 'data-checked' in li.attrs ? (li.attrs['data-checked'] === 'true' ? '[x] ' : '[ ] ') : '';
    const body = blocks(li.children, ctx, depth + 1);
    const pad = ' '.repeat(mark.length + 1);
    return `${mark} ${check}${body.split('\n').map((l, i) => (i && l ? pad + l : l)).join('\n')}`;
  }).join('\n');
}

function table(n, ctx) {
  const rows = [];
  const walkRows = (x) => { for (const c of x.children) { if (typeof c === 'string') continue; if (c.tag === 'tr') rows.push(c); else if (['thead', 'tbody', 'tfoot'].includes(c.tag)) walkRows(c); } };
  walkRows(n);
  if (!rows.length) return '';
  const cells = rows.map((r) => r.children.filter((c) => c.tag === 'td' || c.tag === 'th').map((c) => inline(c.children, ctx).replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim()));
  const w = Math.max(...cells.map((r) => r.length));
  const line = (r) => `| ${Array.from({ length: w }, (_, i) => r[i] || '').join(' | ')} |`;
  return [line(cells[0]), `| ${Array(w).fill('---').join(' | ')} |`, ...cells.slice(1).map(line)].join('\n');
}

function block(n, ctx, depth) {
  switch (n.tag) {
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': return `${'#'.repeat(+n.tag[1])} ${inline(n.children, ctx).trim()}`;
    case 'p': return inline(n.children, ctx).trim();
    case 'hr': return '---';
    case 'ul': case 'ol': return list(n, ctx, depth);
    case 'pre': { const code = n.children.find((c) => c.tag === 'code'); const lang = code && /language-([\w+#-]+)/.exec(code.attrs.class || ''); const text = plain(code || n); return '```' + (lang ? lang[1] : '') + '\n' + text + '\n```'; }
    case 'blockquote': return blocks(n.children, ctx, depth).split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
    case 'table': return table(n, ctx);
    case 'details': { const s = n.children.find((c) => c.tag === 'summary'); return `**${s ? inline(s.children, ctx).trim() : 'Details'}**\n\n${blocks(n.children.filter((c) => c !== s), ctx, depth)}`; }
    case 'div': {
      const cls = n.attrs.class || '';
      if (/\bcallout\b/.test(cls)) {
        const kind = /callout-(\w+)/.exec(cls); const map = { info: 'NOTE', success: 'TIP', warning: 'WARNING', danger: 'CAUTION' };
        return `> [!${map[kind && kind[1]] || 'NOTE'}]\n` + blocks(n.children, ctx, depth).split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
      }
      return blocks(n.children, ctx, depth);
    }
    default: return blocks(n.children, ctx, depth);
  }
}

// toMarkdown(html, { link(url) -> url, image(src) -> src }) rewrites links on the way out.
export function toMarkdown(html, ctx = {}) {
  return blocks(parse(html).children, ctx).replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
