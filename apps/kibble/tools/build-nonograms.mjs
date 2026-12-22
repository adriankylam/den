#!/usr/bin/env node
// Builds public/nonograms/assets/1.6.0/big.js: the big pictures (20×20 to 30×30)
// and pools of hard random grids for the daily and random puzzles.
//
//   node tools/build-nonograms.mjs            # pictures + pools
//   node tools/build-nonograms.mjs --pictures # pictures only, keeps the pools
//   node tools/build-nonograms.mjs --pool=25:40 # only that pool, on every CPU core
//
// Pictures are drawn as SVG in tools/pictures/pictures.js. They are pixelated
// in headless Chromium (Playwright), then the fewest cells are flipped until
// the puzzle has exactly one solution that logic alone reaches (line solving
// plus "try a cell both ways" lookahead, the same solver the tests use).
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const N = require(path.join(root, 'public/nonograms/assets/1.6.0/nonogram.js'));
const pictures = require(path.join(root, 'tools/pictures/pictures.js'));
const OUT = path.join(root, 'public/nonograms/assets/1.6.0/big.js');
const picturesOnly = process.argv.includes('--pictures');

const toRows = (cells, w, h) => Array.from({ length: h }, (_, r) => cells.slice(r * w, r * w + w).map(v => v ? '#' : '.').join(''));
const cluesOf = (cells, w, h) => N.clues({ w, h, cells });

async function rasterise() {
  let pw;
  try { pw = require('playwright'); } catch (e) { pw = require(process.env.PLAYWRIGHT || 'playwright-core'); }
  const browser = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const page = await browser.newPage();
  const out = {};
  for (const pic of pictures) {
    out[pic.id] = await page.evaluate(async ({ svg, size }) => {
      const S = 600;
      const src = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${S}" height="${S}"><rect width="100" height="100" fill="#fff"/>${svg}</svg>`;
      const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src);
      await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = S;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, S, S).data, cell = S / size, cells = [];
      for (let r = 0; r < size; r++) for (let col = 0; col < size; col++) {
        let dark = 0, n = 0;
        for (let y = Math.floor(r * cell); y < Math.floor((r + 1) * cell); y++)
          for (let x = Math.floor(col * cell); x < Math.floor((col + 1) * cell); x++) { dark += d[(y * S + x) * 4] < 128 ? 1 : 0; n++; }
        cells.push(dark / n > 0.45 ? 1 : 0);
      }
      return cells;
    }, pic);
  }
  await browser.close();
  return out;
}

// Flip cells until logic alone solves the picture. Each round tries flipping a
// sample of the cells the solver could not settle and keeps the flip that
// leaves the fewest unsettled cells.
function fix(cells, size, rand) {
  const w = size, h = size, flips = [];
  for (let round = 0; round < 80; round++) {
    const s = N.solve(w, h, cluesOf(cells, w, h), 30000);
    if (s.solved) return { cells, flips, probes: s.probes };
    const unknown = [];
    (s.grid || []).forEach((v, i) => { if (v === -1) unknown.push(i); });
    if (!unknown.length) throw new Error('solver gave up without a grid');
    for (let i = unknown.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [unknown[i], unknown[j]] = [unknown[j], unknown[i]]; }
    let best = null;
    for (const i of unknown.slice(0, 24)) {
      const t = cells.slice(); t[i] ^= 1;
      const r = N.solve(w, h, cluesOf(t, w, h), 8000);
      const left = r.solved ? 0 : (r.grid ? r.grid.filter(v => v === -1).length : w * h);
      if (!best || left < best.left) best = { i, left };
      if (!left) break;
    }
    cells[best.i] ^= 1; flips.push(best.i);
  }
  throw new Error('could not make it unique in 80 flips');
}

// Pack a 0/1 grid into base64 (row-major bits, most significant first).
function pack(cells) {
  const bytes = new Uint8Array(Math.ceil(cells.length / 8));
  cells.forEach((v, i) => { if (v) bytes[i >> 3] |= 128 >> (i & 7); });
  return Buffer.from(bytes).toString('base64');
}

function pool(size, want, rand, budgetSec) {
  const out = [];
  let tries = 0;
  const t0 = Date.now();
  while (out.length < want && tries < want * 400 && Date.now() - t0 < budgetSec * 1000) {
    tries++;
    const p = 0.5 + rand() * 0.1;
    const cells = Array.from({ length: size * size }, () => rand() < p ? 1 : 0);
    // Rows or columns that are empty make dull clues; skip those grids.
    const cl = cluesOf(cells, size, size);
    if (cl.rows.some(r => !r.length) || cl.cols.some(c => !c.length)) continue;
    const r = N.rate(size, size, cl);
    if (r === 'hard' || r === 'expert') {
      out.push({ g: pack(cells), d: r });
      if (out.length % 10 === 0) console.log(`    ${size}×${size}: ${out.length} so far (${tries} tries)`);
    }
  }
  console.log(`  ${size}×${size}: ${out.length} hard grids from ${tries} tries in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  return out;
}

function readPools() {
  const m = existsSync(OUT) && readFileSync(OUT, 'utf8').match(/\/\* pools \*\/ (\{.*\}) \/\* end pools \*\//);
  return m ? JSON.parse(m[1]) : {};
}

if (!isMainThread) {
  const { size, want, seed, budget } = workerData;
  parentPort.postMessage(pool(size, want, N.seeded(seed), budget));
  process.exit(0);
}

const poolArg = process.argv.find((a) => a.startsWith('--pool='));
if (poolArg) {
  const [size, want] = poolArg.slice(7).split(':').map(Number);
  const n = Math.max(1, os.cpus().length - 0), each = Math.ceil(want / n);
  console.log(`${size}×${size}: ${want} hard grids on ${n} workers`);
  const parts = await Promise.all(Array.from({ length: n }, (_, k) => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { size, want: each, seed: 7000 + size * 100 + k, budget: 3600 } });
    w.on('message', resolve); w.on('error', reject);
  })));
  const pools = readPools();
  pools[size] = parts.flat().slice(0, want);
  const text = readFileSync(OUT, 'utf8').replace(/\/\* pools \*\/ \{.*\} \/\* end pools \*\//, '/* pools */ ' + JSON.stringify(pools) + ' /* end pools */');
  writeFileSync(OUT, text);
  console.log('Wrote', pools[size].length, 'grids to', path.relative(root, OUT));
  process.exit(0);
}

const rand = N.seeded(20261209);
const raster = await rasterise();
const pics = [];
for (const pic of pictures) {
  const t0 = Date.now();
  const r = fix(raster[pic.id].slice(), pic.size, rand);
  const rating = N.rate(pic.size, pic.size, cluesOf(r.cells, pic.size, pic.size));
  console.log(`${pic.id} ${pic.size}×${pic.size}: ${r.flips.length} cells changed, ${rating}, ${Date.now() - t0}ms`);
  pics.push({ id: pic.id, name: pic.name, size: pic.size, level: rating, rows: toRows(r.cells, pic.size, pic.size) });
}

let pools;
if (picturesOnly) pools = readPools(); else {
  console.log('Hard random grids:');
  pools = { 15: pool(15, 120, rand, 300), 20: pool(20, 80, rand, 600), 25: pool(25, 40, rand, 1200) };
}

const js = `// Generated by tools/build-nonograms.mjs. Do not edit by hand.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NonogramBig = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var pictures = ${JSON.stringify(pics, null, 1)};
  var pools = /* pools */ ${JSON.stringify(pools)} /* end pools */;
  return { pictures: pictures, pools: pools };
});
`;
writeFileSync(OUT, js);
console.log('Wrote', path.relative(root, OUT), (js.length / 1024).toFixed(0) + ' KB');
