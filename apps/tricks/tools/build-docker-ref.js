// Build the Docker reference pages from wsargent/docker-cheat-sheet
// (CC BY 4.0, https://github.com/wsargent/docker-cheat-sheet), which Adrian forked.
//   git clone --depth 1 https://github.com/adriankylam/docker-cheat-sheet /tmp/dcs
//   node tools/build-docker-ref.js /tmp/dcs
// Writes docker-ref/<VERSION>/<lang>.json ({ md }) for English and the four
// translations, docker-ref/LICENSE.txt and assets/docker-ref.js (the list of
// languages; run tools/rev.js after). Changes made: the "Contributing"
// section (how to send edits to that GitHub repo) and the links to it are left
// out. Bump VERSION when the text changes, since those files are cached for a year.
const fs = require('fs'), path = require('path');
const VERSION = 'v1';
const src = process.argv[2];
if (!src) { console.error('usage: node tools/build-docker-ref.js <path to a docker-cheat-sheet checkout>'); process.exit(1); }
const root = path.join(__dirname, '..', 'public');
const LANGS = [['en', 'English', 'README.md'], ['es-es', 'Español', 'es-es/README.md'], ['pt-br', 'Português (Brasil)', 'pt-br/README.md'], ['ru', 'Русский', 'ru/README.md'], ['zh-cn', '中文 (简体)', 'zh-cn/README.md']];

function clean(md) {
  let lines = md.replace(/\r\n/g, '\n').split('\n');
  // The Contributing section is the last part of every translation.
  let last = -1;
  lines.forEach((l, i) => { if (/^## .*(contrib|contrin|содейств|贡献)/i.test(l)) last = i; });
  if (last < 0) throw new Error('Contributing section not found');
  lines = lines.slice(0, last).filter((l) => !/\]\(#[^)]*contrib/i.test(l));
  return lines.join('\n').replace(/\n{3,}$/, '\n').trimEnd() + '\n';
}

const outDir = path.join(root, 'docker-ref', VERSION);
fs.rmSync(path.join(root, 'docker-ref'), { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
for (const [id, , file] of LANGS) {
  const md = clean(fs.readFileSync(path.join(src, file), 'utf8'));
  fs.writeFileSync(path.join(outDir, id + '.json'), JSON.stringify({ md }));
  console.log(`${id}: ${md.split('\n').length} lines`);
}
fs.copyFileSync(path.join(src, 'LICENSE'), path.join(root, 'docker-ref', 'LICENSE.txt'));
// The English table of contents, in order: the translations keep the same
// sections but some still link to the English anchors, so the page maps
// those to the matching section by position.
const enMd = clean(fs.readFileSync(path.join(src, 'README.md'), 'utf8'));
const tocStart = enMd.indexOf('## Table of Contents');
const enToc = [...enMd.slice(tocStart, enMd.indexOf('\n## ', tocStart + 5)).matchAll(/\]\(#([^)]+)\)/g)].map((m) => m[1]);
for (const f of fs.readdirSync(path.join(root, 'assets'))) if (/^docker-ref\.[0-9a-f]{8}\.js$/.test(f)) fs.rmSync(path.join(root, 'assets', f));
fs.writeFileSync(path.join(root, 'assets', 'docker-ref.js'), `/*! Docker reference pages: docker-cheat-sheet by Will Sargent and contributors,
 * https://github.com/wsargent/docker-cheat-sheet, CC BY 4.0
 * (https://creativecommons.org/licenses/by/4.0/). Built by tools/build-docker-ref.js;
 * the Contributing section is left out. */
window.OpenVim = window.OpenVim || {};
window.OpenVim.dockerRef = ${JSON.stringify({ base: `/docker-ref/${VERSION}/`, langs: LANGS.map(([id, name]) => [id, name]), toc: enToc })};
`);
console.log('wrote docker-ref/');
