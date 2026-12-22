#!/usr/bin/env node
// Checks the Nonograms picture pack: every picture is rectangular, ids are
// unique, and it has exactly one solution that line logic alone reaches.
//   node tools/check-nonograms.js          check, exit 1 on a problem
//   node tools/check-nonograms.js --show   also print each picture
const N = require('../public/nonograms/assets/1.2.0/nonogram.js');
const pack = require('../public/nonograms/assets/1.2.0/puzzles.js');
const show = process.argv.includes('--show');
let bad = 0;
const ids = new Set();
for (const g of pack) for (const pz of g.puzzles) {
  let problem = '';
  try {
    if (ids.has(pz.id)) throw new Error('duplicate id');
    ids.add(pz.id);
    const p = N.parse(pz.rows);
    const cl = N.clues(p);
    const res = N.countSolutions(p.w, p.h, cl);
    if (res.count !== 1) problem = `${res.count} solutions`;
    else if (!res.lineOnly) problem = 'needs a guess';
    if (pz.rows.some((r) => /[^#.]/.test(r))) problem += ' (stray characters)';
    if (show || problem) {
      console.log(`${pz.id} ${p.w}x${p.h}${problem ? '  <-- ' + problem : ''}`);
      if (show) console.log(pz.rows.map((r) => '  ' + r.replace(/#/g, '██').replace(/\./g, '· ')).join('\n'));
    }
  } catch (e) { problem = e.message; console.log(`${pz.id}: ${problem}`); }
  if (problem) bad++;
}
console.log(bad ? `${bad} picture(s) need fixing.` : `All ${ids.size} pictures have one solution, reachable without guessing.`);
process.exit(bad ? 1 : 0);
