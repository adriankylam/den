// Moving trees in and out: GEDCOM files, and ZIP files with the media alongside (what
// webtrees' "Export" with media makes). Everything is read and written in the browser; the
// server only receives records in batches and files one at a time.
import { esc, toast } from './ui.js';
import { api, state, mediaUrl, sync } from './store.js';
import { splitRecords, headInfo, parse, first, all, ptr } from './gedcom.js';
import { makeThumb } from './edit.js';

// ---------- ZIP reading (stored and deflated entries) ----------
export async function readZip(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(buf.buffer);
  // End of central directory: search backwards for 0x06054b50.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This is not a ZIP file I can read');
  let count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  if (off === 0xffffffff || count === 0xffff) throw new Error('This ZIP is too big to open here (ZIP64). Export without media, or in smaller parts.');
  const entries = [];
  const dec = new TextDecoder();
  while (count-- > 0) {
    if (dv.getUint32(off, true) !== 0x02014b50) break;
    const method = dv.getUint16(off + 10, true);
    const csize = dv.getUint32(off + 20, true);
    const size = dv.getUint32(off + 24, true);
    const nlen = dv.getUint16(off + 28, true); const xlen = dv.getUint16(off + 30, true); const clen = dv.getUint16(off + 32, true);
    const local = dv.getUint32(off + 42, true);
    const name = dec.decode(buf.subarray(off + 46, off + 46 + nlen));
    off += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    entries.push({ name, method, csize, size, local });
  }
  const data = async (e) => {
    const lnlen = dv.getUint16(e.local + 26, true); const lxlen = dv.getUint16(e.local + 28, true);
    const start = e.local + 30 + lnlen + lxlen;
    const raw = buf.subarray(start, start + e.csize);
    if (e.method === 0) return raw;
    if (e.method !== 8) throw new Error(`${e.name}: unsupported compression`);
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  };
  return { entries, data };
}

// ---------- ZIP writing (stored, no compression: pictures are compressed already) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function makeZip(files) {
  const enc = new TextEncoder();
  const parts = []; const central = []; let offset = 0;
  const d = new Date();
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = f.data instanceof Uint8Array ? f.data : enc.encode(f.data);
    const crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const csize = central.reduce((n, p) => n + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}

// ---------- Reading a GEDCOM file's text ----------
export function decodeGedcom(bytes) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4000));
  const char = (/\n\s*1 CHAR\s+(\S+)/.exec(head) || [])[1] || '';
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return { text: new TextDecoder('utf-8').decode(bytes), charset: 'UTF-8' };
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return { text: new TextDecoder(bytes[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(bytes), charset: 'UTF-16' };
  if (/^(ANSI|WINDOWS|CP1252|IBMPC|ASCII)/i.test(char)) return { text: new TextDecoder('windows-1252').decode(bytes), charset: char };
  if (/^ANSEL/i.test(char)) return { text: new TextDecoder('windows-1252').decode(bytes), charset: 'ANSEL', warn: 'This file uses the old ANSEL character set. Accented letters may come out wrong; export it again as UTF-8 if you can.' };
  return { text: new TextDecoder('utf-8').decode(bytes), charset: char || 'UTF-8' };
}

// Opens a .ged or .zip and returns what will be imported.
export async function openImport(file) {
  let gedBytes = null; let gedName = file.name; let zip = null;
  if (/\.zip$/i.test(file.name) || file.type === 'application/zip') {
    zip = await readZip(file);
    const ged = zip.entries.find((e) => /\.ged$/i.test(e.name));
    if (!ged) throw new Error('There is no .ged file inside this ZIP');
    gedName = ged.name;
    gedBytes = await zip.data(ged);
  } else gedBytes = new Uint8Array(await file.arrayBuffer());
  const { text, charset, warn } = decodeGedcom(gedBytes);
  const all_ = splitRecords(text);
  const head = all_.find((r) => r.type === 'HEAD');
  const records = all_.filter((r) => r.xref && r.type !== 'TRLR');
  const counts = {};
  for (const r of records) counts[r.type] = (counts[r.type] || 0) + 1;
  // Which media files the records use, and which of them are in the ZIP.
  const wanted = [];
  for (const r of records) {
    if (r.type !== 'OBJE') continue;
    for (const f of all(parse(r.gedcom), 'FILE')) if (f.value && !/^https?:/i.test(f.value)) wanted.push(f.value);
  }
  // Inline OBJE (5.5 style "1 OBJE" with "2 FILE" under a person) also count.
  for (const r of records) for (const m of r.gedcom.matchAll(/^\s*2 FILE (.+)$/gm)) if (r.type !== 'OBJE' && !/^https?:/i.test(m[1])) wanted.push(m[1].trim());
  const media = [];
  let missing = 0;
  if (zip) {
    const byName = new Map(zip.entries.map((e) => [e.name.replace(/\\/g, '/'), e]));
    const byBase = new Map();
    for (const e of zip.entries) { const b = e.name.split('/').pop().toLowerCase(); if (!byBase.has(b)) byBase.set(b, e); }
    for (const w of new Set(wanted)) {
      const norm = w.replace(/\\/g, '/').replace(/^\.?\//, '');
      let e = byName.get(norm) || [...byName.entries()].find(([n]) => n.endsWith(`/${norm}`))?.[1] || byBase.get(norm.split('/').pop().toLowerCase());
      if (e) media.push({ path: norm, entry: e }); else missing++;
    }
  } else missing = new Set(wanted).size;
  return { file: file.name, gedName, head, info: head ? headInfo([head]) : {}, records, counts, zip, media, missing, charset, warn };
}

// Sends it all. onProgress(text, fraction).
export async function runImport(treeId, plan, { replace = true, onProgress = () => {} } = {}) {
  await api('POST', `/trees/${treeId}/import/start`, { replace });
  const recs = plan.records;
  const errors = [];
  const BATCH = 100;
  for (let i = 0; i < recs.length; i += BATCH) {
    onProgress(`Saving records ${i + 1}–${Math.min(i + BATCH, recs.length)} of ${recs.length}`, (i / recs.length) * (plan.media.length ? 0.5 : 1));
    let tries = 0;
    for (;;) {
      try {
        const res = await api('POST', `/trees/${treeId}/import/batch`, { records: recs.slice(i, i + BATCH).map((r) => ({ gedcom: r.gedcom })) });
        errors.push(...res.errors);
        break;
      } catch (err) {
        if (++tries > 4 || (err.status && err.status < 500 && err.status !== 429)) throw err;
        await new Promise((r) => setTimeout(r, 1500 * tries));
      }
    }
  }
  let done = 0; let failed = 0;
  for (const m of plan.media) {
    onProgress(`Uploading pictures and documents: ${done + 1} of ${plan.media.length}`, 0.5 + (done / plan.media.length) * 0.5);
    try {
      const bytes = await plan.zip.data(m.entry);
      const type = typeOf(m.path);
      const blob = new Blob([bytes], { type });
      await api('PUT', `/trees/${treeId}/media?path=${encodeURIComponent(m.path)}`, blob, { headers: { 'content-type': type } });
      const th = await makeThumb(blob);
      if (th) await api('PUT', `/trees/${treeId}/media?path=${encodeURIComponent(m.path)}&thumb=1`, th, { headers: { 'content-type': 'image/jpeg' } });
    } catch (err) { failed++; console.warn(m.path, err); }
    done++;
  }
  onProgress('Finishing', 1);
  const fin = await api('POST', `/trees/${treeId}/import/finish`, { head: plan.head ? plan.head.gedcom : null, file: plan.file });
  return { ...fin, errors, mediaUploaded: done - failed, mediaFailed: failed };
}

function typeOf(path) {
  const ext = (path.split('.').pop() || '').toLowerCase();
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff', bmp: 'image/bmp', pdf: 'application/pdf', mp3: 'audio/mpeg', mp4: 'video/mp4', mov: 'video/quicktime', txt: 'text/plain', heic: 'image/heic' }[ext] || 'application/octet-stream';
}

// ---------- Export ----------
const ORDER = { INDI: 1, FAM: 2, SOUR: 3, REPO: 4, NOTE: 5, OBJE: 6, SUBM: 7 };
export async function buildGedcom({ includePrivate = false, only = null } = {}) {
  const t = state.tree;
  let head = null;
  try { head = (await api('GET', `/trees/${state.treeId}/head`)).head; } catch { head = null; }
  const d = new Date();
  const date = `${d.getDate()} ${['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][d.getMonth()]} ${d.getFullYear()}`;
  const lines = ['0 HEAD', '1 SOUR PEDIGREE', '2 NAME Pedigree', '2 VERS 1.0', `1 DATE ${date}`, '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8', `1 FILE ${(state.info && state.info.name) || 'tree'}.ged`];
  if (head) { const subm = /\n1 SUBM (@[^@]+@)/.exec(head); if (subm) lines.push(`1 SUBM ${subm[1]}`); }
  const recs = [...t.recs.values()].filter((r) => (includePrivate || !r.stub) && (!only || only.has(r.xref))).sort((a, b) => (ORDER[a.type] || 9) - (ORDER[b.type] || 9) || a.xref.localeCompare(b.xref, undefined, { numeric: true }));
  // A part of the tree (clippings cart): drop links to records that aren't in it.
  const trim = (g) => (only ? g.split('\n').filter((l) => { const m = /^\s*[1-9]\d*\s+\S+\s+@([^@\s]+)@\s*$/.exec(l); return !m || only.has(m[1]); }).join('\n') : g);
  const body = recs.map((r) => trim(r.stub ? r.gedcom.replace(/\n1 _PRIVATE Y/, '') : r.gedcom)).join('\n');
  return `${lines.join('\n')}\n${body}\n0 TRLR\n`;
}

export async function exportFile({ media = false, onProgress = () => {}, only = null, fileName = '' } = {}) {
  const name = (fileName || (state.info && state.info.name) || 'tree').replace(/[^\w -]+/g, '').trim() || 'tree';
  const ged = await buildGedcom({ only });
  if (!media) return download(new Blob([ged], { type: 'text/plain;charset=utf-8' }), `${name}.ged`);
  const files = [{ name: `${name}.ged`, data: ged }];
  const objs = state.tree.ofType('OBJE').filter((r) => !r.stub && (!only || only.has(r.xref)));
  let i = 0;
  const seen = new Set();
  for (const o of objs) {
    onProgress(`Fetching files: ${++i} of ${objs.length}`);
    const fs = all(parse(o.gedcom), 'FILE');
    for (let n = 0; n < fs.length; n++) {
      const path = fs[n].value.replace(/\\/g, '/').replace(/^\.?\//, '');
      if (!path || /^https?:/i.test(path) || seen.has(path)) continue;
      seen.add(path);
      try {
        const res = await fetch(mediaUrl(state.treeId, o.xref, { n }), { credentials: 'same-origin' });
        if (res.ok) files.push({ name: path, data: new Uint8Array(await res.arrayBuffer()) });
      } catch { /* left out */ }
    }
  }
  download(makeZip(files), `${name}.zip`);
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export { esc, toast, sync, first, ptr };
