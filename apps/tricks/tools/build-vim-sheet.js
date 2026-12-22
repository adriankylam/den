// Build the Vim cheat sheet data from rtorr/vim-cheat-sheet (MIT licence,
// https://github.com/rtorr/vim-cheat-sheet), which Adrian forked.
//   git clone --depth 1 https://github.com/adriankylam/vim-cheat-sheet /tmp/vcs
//   node tools/build-vim-sheet.js /tmp/vcs
// Writes assets/vim-sheet.js (English, plus the list of languages) and
// vim-sheet/<VERSION>/<lang>.json for every translation. Bump VERSION when the
// translations change, since those files are cached for a year.
const fs = require('fs'), path = require('path');
const VERSION = 'v1';
const src = process.argv[2];
if (!src) { console.error('usage: node tools/build-vim-sheet.js <path to a vim-cheat-sheet checkout>'); process.exit(1); }
const root = path.join(__dirname, '..', 'public');
const hbs = fs.readFileSync(path.join(src, 'views/partials/sheet.hbs'), 'utf8');
const RTL = new Set(['ar', 'fa_ir', 'he']);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Translations may use <kbd> and <code>; anything else is shown as text. */
function clean(s) {
  return esc(s).replace(/&lt;(\/?)(kbd|code)&gt;/g, '<$1$2>');
}
const get = (obj, key) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);

function build(file) {
  const loc = JSON.parse(fs.readFileSync(path.join(src, 'locales', file), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(src, 'locales', 'en_us.json'), 'utf8'));
  const t = (key) => { const v = get(loc, key); return clean(typeof v === 'string' && v.trim() ? v : get(en, key) || key); };
  let html = hbs
    .replace(/\{\{\{__ '([^']+)'\s*\}\}\}/g, (m, k) => t(k))
    .replace(/\{\{__ '([^']+)'\s*\}\}/g, (m, k) => t(k))
    .replace(/\{page\.(words\.\w+)\}/g, (m, k) => t(k))
    .replace(/\{`\{([^}]*)\}`\}/g, '{$1}');
  // Turn the original's grid into a flat run of sections: <section><h2>..</h2> lists and tips </section>.
  html = html.replace(/<div class="well">([\s\S]*?)<\/div>/g, (m, inner) => `<aside class="vs-tip">${inner}</aside>`)
    .replace(/<\/?div[^>]*>/g, '');
  const parts = html.split(/<h2>/).slice(1).map((chunk) => {
    const [title, rest] = chunk.split('</h2>');
    const body = rest
      .replace(/&emsp;/g, '')
      .replace(/<li>\s*([\s\S]*?)\s*<\/li>/g, (m, inner) => {
        const k = /^(<kbd>[\s\S]*?)\s+-\s+([\s\S]*)$/.exec(inner.replace(/\s+/g, ' '));
        return k ? `<li><span class="vs-k">${k[1].trim()}</span><span class="vs-d">${k[2].trim()}</span></li>` : `<li>${inner}</li>`;
      })
      .replace(/\n\s*/g, '');
    return `<section><h2>${title.trim()}</h2>${body}</section>`;
  });
  return { id: file.replace(/\.json$/, ''), tag: loc.lang_tag || 'en', name: loc.title, dir: RTL.has(file.replace(/\.json$/, '')) ? 'rtl' : 'ltr', html: parts.join('') };
}

const files = fs.readdirSync(path.join(src, 'locales')).filter((f) => f.endsWith('.json')).sort();
const all = files.map(build);
const outDir = path.join(root, 'vim-sheet', VERSION);
fs.rmSync(path.join(root, 'vim-sheet'), { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
fs.copyFileSync(path.join(src, 'License.txt'), path.join(root, 'vim-sheet', 'LICENSE.txt'));
for (const s of all) fs.writeFileSync(path.join(outDir, s.id + '.json'), JSON.stringify(s));
const en = all.find((s) => s.id === 'en_us');
const langs = all.map(({ id, tag, name }) => [id, tag, name]);
const js = `/*!
 * Vim cheat sheet, from vim-cheat-sheet by Richard Torruellas and contributors
 * (https://github.com/rtorr/vim-cheat-sheet). Built by tools/build-vim-sheet.js.
 *
 * Copyright 2019 Richard Torruellas
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
 * FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 * COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
 * IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
 * CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
(function (root) {
  'use strict';
  root.OpenVim = Object.assign(root.OpenVim || {}, {
    vimSheet: { base: '/vim-sheet/${VERSION}/', langs: ${JSON.stringify(langs)}, en: ${JSON.stringify(en)} }
  });
})(typeof window !== 'undefined' ? window : globalThis);
`;
for (const f of fs.readdirSync(path.join(root, 'assets'))) if (/^vim-sheet\.[0-9a-f]{8}\.js$/.test(f)) fs.rmSync(path.join(root, 'assets', f));
fs.writeFileSync(path.join(root, 'assets', 'vim-sheet.js'), js); // then run node tools/rev.js
console.log(`${all.length} languages, English ${en.html.length} bytes, ${(en.html.match(/<li>/g) || []).length} commands`);
