// GEDCOM 5.5.1 / 7 reading and writing, shared by the browser and the Worker (no DOM, no
// dependencies). Records are kept as their own GEDCOM text, like webtrees does, so nothing a
// program wrote is lost on a round trip; everything else (names, dates, links) is read from it.
//
//   splitRecords(text)       whole file -> [{ xref, type, gedcom }]
//   parse(gedcom)            one record -> node { level, xref, tag, value, children }
//   write(node)              node -> GEDCOM text (long values split with CONC/CONT)
//   parseDate(text)          GEDCOM date -> { text, min, max, year, sort, qual, approx }
//   summary(gedcom)          record -> what lists, charts and privacy need
//   Tree                     an index over many records (parents, children, spouses, living)

export const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const FRENCH = ['VEND', 'BRUM', 'FRIM', 'NIVO', 'PLUV', 'VENT', 'GERM', 'FLOR', 'PRAI', 'MESS', 'THER', 'FRUC', 'COMP'];
const HEBREW = ['TSH', 'CSH', 'KSL', 'TVT', 'SHV', 'ADR', 'ADS', 'NSN', 'IYR', 'SVN', 'TMZ', 'AAV', 'ELL'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// ---------- Reading a file ----------

// A file (or the .ged inside a webtrees ZIP) -> records. Accepts LF, CRLF or CR, a BOM, and
// the leading spaces some programs add. HEAD and TRLR come back too (type HEAD / TRLR).
export function splitRecords(text) {
  const out = [];
  let cur = null;
  const lines = String(text).replace(/^﻿/, '').split(/\r\n|\r|\n/);
  for (const raw of lines) {
    const line = raw.replace(/^\s+/, '');
    if (!line) continue;
    const m = /^(\d+)\s+(?:(@[^@\s]+@)\s+)?(\S+)(?:\s(.*))?$/.exec(line);
    if (!m) { if (cur) cur.lines.push(line); continue; } // a broken line: keep it with its record
    if (m[1] === '0') {
      cur = { xref: m[2] ? m[2].slice(1, -1) : '', type: m[3].toUpperCase(), lines: [line] };
      out.push(cur);
    } else if (cur) cur.lines.push(line);
  }
  return out.map((r) => ({ xref: r.xref, type: r.type, gedcom: r.lines.join('\n') }));
}

// What the file says about itself (for the import screen).
export function headInfo(records) {
  const head = records.find((r) => r.type === 'HEAD');
  if (!head) return {};
  const n = parse(head.gedcom);
  return {
    source: first(n, 'SOUR'), sourceName: first(n, 'SOUR.NAME'), version: first(n, 'GEDC.VERS'),
    charset: first(n, 'CHAR'), date: first(n, 'DATE'), file: first(n, 'FILE'),
  };
}

// ---------- One record ----------

// GEDCOM text -> a tree of nodes. CONC/CONT are folded into their parent's value.
export function parse(gedcom) {
  const root = { level: -1, tag: '', value: '', children: [] };
  const stack = [root];
  for (const raw of String(gedcom).split('\n')) {
    const line = raw.replace(/\r$/, '');
    const m = /^\s*(\d+)\s+(?:(@[^@\s]+@)\s+)?(\S+)(?:\s(.*))?$/.exec(line);
    if (!m) continue;
    const level = Number(m[1]);
    const tag = m[3].toUpperCase();
    const value = m[4] === undefined ? '' : m[4];
    while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop();
    const parent = stack[stack.length - 1];
    if (tag === 'CONT' || tag === 'CONC') {
      if (parent !== root) parent.value += (tag === 'CONT' ? '\n' : '') + value;
      continue;
    }
    const node = { level, tag, value, children: [] };
    if (m[2]) node.xref = m[2].slice(1, -1);
    parent.children.push(node);
    stack.push(node);
  }
  return root.children[0] || { level: 0, tag: '', value: '', children: [] };
}

// node -> GEDCOM text. Values with line breaks become CONT lines; long lines are split with
// CONC (never at a space, so readers that trim don't lose it).
export function write(node, level = 0) {
  const out = [];
  const emit = (n, lv) => {
    const head = `${lv}${n.xref ? ` @${n.xref}@` : ''} ${n.tag}`;
    const parts = String(n.value ?? '').split('\n');
    out.push(...splitLong(head, parts[0], lv));
    for (const p of parts.slice(1)) out.push(...splitLong(`${lv + 1} CONT`, p, lv + 1));
    for (const c of n.children || []) emit(c, lv + 1);
  };
  emit(node, level);
  return out.join('\n');
}

function splitLong(head, value, lv) {
  if (value === '') return [head];
  const max = 240;
  if (value.length <= max) return [`${head} ${value}`];
  const out = [];
  let rest = value;
  let first = true;
  while (rest.length) {
    let cut = Math.min(max, rest.length);
    if (cut < rest.length) { while (cut > 1 && (rest[cut - 1] === ' ' || rest[cut] === ' ')) cut--; }
    const piece = rest.slice(0, cut);
    rest = rest.slice(cut);
    out.push(first ? `${head} ${piece}` : `${lv + 1} CONC ${piece}`);
    first = false;
  }
  return out;
}

// Path helpers: "BIRT.DATE" -> first matching node / value; all(node, 'NAME') -> nodes.
export function find(node, path) {
  let cur = [node];
  for (const tag of path.split('.')) {
    const next = [];
    for (const n of cur) for (const c of n.children || []) if (c.tag === tag) next.push(c);
    cur = next;
    if (!cur.length) return null;
  }
  return cur[0];
}
export function first(node, path) { const n = find(node, path); return n ? n.value : ''; }
export function all(node, tag) { return (node.children || []).filter((c) => c.tag === tag); }
export const ptr = (v) => { const m = /^@([^@\s]+)@$/.exec(String(v || '').trim()); return m ? m[1] : ''; };

// ---------- Dates ----------
// A day number for sorting and ranges: Julian Day Number of the Gregorian (or Julian) date.

export function jdn(y, m, d, julian = false) {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  if (julian) return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - 32083;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}
export function fromJdn(j) {
  const a = j + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor(146097 * b / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor(1461 * d / 4);
  const m = Math.floor((5 * e + 2) / 153);
  return { d: e - Math.floor((153 * m + 2) / 5) + 1, m: m + 3 - 12 * Math.floor(m / 10), y: 100 * b + d - 4800 + Math.floor(m / 10) };
}
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// ---------- Hebrew calendar (Fourmilab's algorithm, in whole day numbers) ----------
// Months by GEDCOM code in year order; ADR is Adar (Adar I in a leap year), ADS Adar II.
const HEB_NUM = { NSN: 1, IYR: 2, SVN: 3, TMZ: 4, AAV: 5, ELL: 6, TSH: 7, CSH: 8, KSL: 9, TVT: 10, SHV: 11, ADR: 12, ADS: 13 };
export const HEBREW_NAMES = { 1: 'Nisan', 2: 'Iyar', 3: 'Sivan', 4: 'Tammuz', 5: 'Av', 6: 'Elul', 7: 'Tishrei', 8: 'Cheshvan', 9: 'Kislev', 10: 'Tevet', 11: 'Shevat', 12: 'Adar', 13: 'Adar II' };
const hLeap = (y) => ((7 * y) + 1) % 19 < 7;
const hMonths = (y) => (hLeap(y) ? 13 : 12);
function hDelay1(y) { const months = Math.floor((235 * y - 234) / 19); const parts = 12084 + 13753 * months; let day = months * 29 + Math.floor(parts / 25920); if ((3 * (day + 1)) % 7 < 3) day += 1; return day; }
function hDelay2(y) { const last = hDelay1(y - 1); const present = hDelay1(y); const next = hDelay1(y + 1); return next - present === 356 ? 2 : present - last === 382 ? 1 : 0; }
const hYearDays = (y) => hebrewToJdn(y + 1, 7, 1) - hebrewToJdn(y, 7, 1);
function hMonthDays(y, m) {
  if ([2, 4, 6, 10, 13].includes(m)) return 29;
  if (m === 12 && !hLeap(y)) return 29;
  if (m === 8 && hYearDays(y) % 10 !== 5) return 29;
  if (m === 9 && hYearDays(y) % 10 === 3) return 29;
  return 30;
}
export function hebrewToJdn(y, m, d) {
  let j = 347997 + hDelay1(y) + hDelay2(y) + d;
  if (m < 7) { for (let k = 7; k <= hMonths(y); k++) j += hMonthDays(y, k); for (let k = 1; k < m; k++) j += hMonthDays(y, k); } else for (let k = 7; k < m; k++) j += hMonthDays(y, k);
  return j;
}
export function jdnToHebrew(j) {
  let y = Math.floor(((j - 347997) * 98496) / 35975351) - 1;
  while (j >= hebrewToJdn(y + 1, 7, 1)) y += 1;
  let m = j < hebrewToJdn(y, 1, 1) ? 7 : 1;
  while (j > hebrewToJdn(y, m, hMonthDays(y, m))) m += 1;
  return { y, m, d: j - hebrewToJdn(y, m, 1) + 1 };
}

// ---------- French Republican calendar (years I to XIV, 1792-1805) ----------
// 1 Vendémiaire an I = 22 September 1792. Years III, VII and XI had a sixth extra day.
export const FRENCH_NAMES = ['Vendémiaire', 'Brumaire', 'Frimaire', 'Nivôse', 'Pluviôse', 'Ventôse', 'Germinal', 'Floréal', 'Prairial', 'Messidor', 'Thermidor', 'Fructidor', 'jours complémentaires'];
const frLeapsBefore = (y) => [3, 7, 11, 15].filter((l) => l < y).length;
export function frenchToJdn(y, m, d) { return 2375840 + (y - 1) * 365 + frLeapsBefore(y) + (m - 1) * 30 + (d - 1); }
const roman = (n) => { const r = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]; let out = ''; for (const [v, t] of r) while (n >= v) { out += t; n -= v; } return out; };

// A Gregorian y/m/d for any day number (the rest of the app works in these).
const greg = (j) => fromJdn(j);

// One calendar date "12 MAR 1890", "MAR 1890", "1890", "1890/91", "@#DJULIAN@ 3 FEB 1700",
// "10 BCE" -> { y, m, d, min, max } (min/max as day numbers), or null.
function simpleDate(text) {
  let t = String(text).trim().toUpperCase();
  let cal = 'G';
  const c = /^@#D([A-Z ]+)@\s*/.exec(t);
  if (c) { cal = c[1].trim(); t = t.slice(c[0].length); }
  const g7 = /^(JULIAN|GREGORIAN|FRENCH_R|HEBREW)\s+/.exec(t);
  if (g7) { cal = g7[1]; t = t.slice(g7[0].length); }
  if (cal === 'FRENCH R' || cal === 'FRENCH_R' || cal === 'HEBREW') {
    // Kept in its own calendar for showing (cy/cm/cd), and as Gregorian y/m/d for everything else.
    const hm = /^(?:(\d{1,2})\s+)?(?:([A-Z]{3,4})\s+)?(\d{1,4})$/.exec(t);
    if (!hm) return null;
    const cy = Number(hm[3]);
    const heb = cal === 'HEBREW';
    const cm = hm[2] ? (heb ? HEB_NUM[hm[2]] : FRENCH.indexOf(hm[2]) + 1) : 0;
    if (hm[2] && !cm) return null;
    const cd = hm[1] ? Number(hm[1]) : 0;
    const toJ = heb ? hebrewToJdn : frenchToJdn;
    if (!heb && (cy < 1 || cy > 14)) return null;
    let min; let max;
    if (cm && cd) { min = toJ(cy, cm, cd); max = min; } else if (cm) { min = toJ(cy, cm, 1); max = heb ? toJ(cy, cm, hMonthDays(cy, cm)) : toJ(cy, cm, cm === 13 ? 5 : 30); } else { min = heb ? hebrewToJdn(cy, 7, 1) : frenchToJdn(cy, 1, 1); max = (heb ? hebrewToJdn(cy + 1, 7, 1) : frenchToJdn(cy + 1, 1, 1)) - 1; }
    const g = greg(min);
    return { y: g.y, m: cm && cd ? g.m : 0, d: cm && cd ? g.d : 0, min, max, cal: heb ? 'HEBREW' : 'FRENCH_R', cy, cm, cd };
  }
  const bce = /\s*(B\.?C\.?(E)?)$/.exec(t);
  if (bce) t = t.slice(0, bce.index);
  const m = /^(?:(\d{1,2})\s+)?(?:([A-Z]{3,4})\s+)?(\d{1,4})(?:\/(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  let y = Number(m[3]);
  if (m[4]) y += 1; // dual year 1700/01: the later (new style) year
  if (bce) y = 1 - y;
  const mon = m[2] ? MONTHS.indexOf(m[2]) + 1 : 0;
  if (m[2] && mon === 0 && !FRENCH.includes(m[2]) && !HEBREW.includes(m[2])) return null;
  const d = m[1] ? Number(m[1]) : 0;
  if (d && !mon) return null;
  if (mon && d > daysIn(y, mon)) return null;
  const julian = cal === 'JULIAN';
  const min = jdn(y, mon || 1, d || 1, julian);
  const max = jdn(y, mon || 12, d || daysIn(y, mon || 12), julian);
  if (julian && mon && d) { const g = greg(min); return { y: g.y, m: g.m, d: g.d, min, max, cal, cy: y, cm: mon, cd: d }; }
  return { y, m: mon, d, min, max, cal };
}

// A full GEDCOM date value. qual: '', 'abt', 'cal', 'est', 'bef', 'aft', 'bet', 'from', 'to',
// 'fromto', 'int', 'phrase'. min/max are day numbers (null when open-ended).
export function parseDate(value) {
  const text = String(value || '').trim();
  const out = { text, qual: '', min: null, max: null, year: null, sort: null, approx: false, d1: null, d2: null, phrase: '' };
  if (!text) return out;
  let t = text.toUpperCase().replace(/\s+/g, ' ');
  const ph = /\((.*)\)\s*$/.exec(text);
  if (ph) { out.phrase = ph[1]; t = t.slice(0, t.indexOf('(')).trim(); }
  const rules = [
    [/^BET (.+) AND (.+)$/, 'bet'], [/^FROM (.+) TO (.+)$/, 'fromto'], [/^FROM (.+)$/, 'from'], [/^TO (.+)$/, 'to'],
    [/^(?:BEF|BEFORE)\.? (.+)$/, 'bef'], [/^(?:AFT|AFTER)\.? (.+)$/, 'aft'], [/^(?:ABT|ABOUT|CIRCA|CA|C)\.? (.+)$/, 'abt'],
    [/^(?:CAL)\.? (.+)$/, 'cal'], [/^(?:EST)\.? (.+)$/, 'est'], [/^INT (.+)$/, 'int'],
  ];
  let a = null; let b = null; let qual = '';
  for (const [re, q] of rules) {
    const m = re.exec(t);
    if (!m) continue;
    qual = q;
    a = simpleDate(m[1]);
    if (m[2]) b = simpleDate(m[2]);
    break;
  }
  if (!qual) { a = t ? simpleDate(t) : null; if (!a && (t || out.phrase)) qual = 'phrase'; }
  out.qual = qual;
  out.d1 = a; out.d2 = b;
  out.approx = ['abt', 'cal', 'est', 'bef', 'aft', 'bet', 'from', 'to', 'fromto'].includes(qual);
  if (!a) return out;
  const pad = (n) => n * 365;
  switch (qual) {
    case 'bef': case 'to': out.min = a.min - pad(10); out.max = a.max; break;
    case 'aft': case 'from': out.min = a.min; out.max = a.max + pad(10); break;
    case 'abt': case 'cal': case 'est': out.min = a.min - pad(2); out.max = a.max + pad(2); break;
    case 'bet': case 'fromto': out.min = a.min; out.max = (b || a).max; break;
    default: out.min = a.min; out.max = a.max;
  }
  out.sort = qual === 'bef' || qual === 'to' ? a.min - 1 : qual === 'aft' ? a.max + 1 : a.min;
  out.year = a.y;
  return out;
}

// "ABT MAR 1890" -> "about March 1890" (English; the app is English-only for now).
// How dates are written (My account › Display): long "3 March 1880", short "3 Mar 1880",
// us "March 3, 1880", iso "1880-03-03", numeric "03/03/1880".
let dateStyle = 'long';
export function setDateStyle(s) { dateStyle = s || 'long'; }

export function formatDate(value, { short = false } = {}) {
  const p = typeof value === 'string' ? parseDate(value) : value;
  if (!p || !p.text) return '';
  if (!p.d1) return p.phrase || p.text;
  const one = (d) => {
    if (!d) return '';
    // Dates kept in another calendar are shown in it, with the everyday date alongside.
    if (d.cal === 'HEBREW' || d.cal === 'FRENCH_R' || (d.cal === 'JULIAN' && d.cy)) {
      const heb = d.cal === 'HEBREW';
      const mn = d.cm ? (heb ? HEBREW_NAMES[d.cm === 12 && hLeap(d.cy) ? 12 : d.cm] + (d.cm === 12 && hLeap(d.cy) ? ' I' : '') : d.cal === 'JULIAN' ? MONTH_NAMES[d.cm - 1] : FRENCH_NAMES[d.cm - 1]) : '';
      const yr = d.cal === 'FRENCH_R' ? `an ${roman(d.cy)}` : String(d.cy);
      const own = [d.cd || '', mn, yr].filter(Boolean).join(' ');
      const g = greg(d.min);
      const ev = d.cd ? `${g.d} ${short ? MONTH_NAMES[g.m - 1].slice(0, 3) : MONTH_NAMES[g.m - 1]} ${g.y}` : String(g.y);
      return short ? (d.cal === 'JULIAN' ? `${own} (O.S.)` : ev) : `${own} (${d.cal === 'JULIAN' ? 'Julian; ' : ''}${ev})`;
    }
    const y = d.y <= 0 ? `${1 - d.y} BCE` : String(d.y);
    if (!d.m) return y;
    const pad = (n) => String(n).padStart(2, '0');
    if (dateStyle === 'iso' && d.y > 0) return d.d ? `${String(d.y).padStart(4, '0')}-${pad(d.m)}-${pad(d.d)}` : `${String(d.y).padStart(4, '0')}-${pad(d.m)}`;
    if (dateStyle === 'numeric' && d.y > 0) return d.d ? `${pad(d.d)}/${pad(d.m)}/${y}` : `${pad(d.m)}/${y}`;
    const mn = short || dateStyle === 'short' ? MONTH_NAMES[d.m - 1].slice(0, 3) : MONTH_NAMES[d.m - 1];
    if (dateStyle === 'us') return d.d ? `${mn} ${d.d}, ${y}` : `${mn} ${y}`;
    return d.d ? `${d.d} ${mn} ${y}` : `${mn} ${y}`;
  };
  const a = one(p.d1); const b = one(p.d2);
  const words = { abt: 'about', cal: 'calculated', est: 'estimated', bef: 'before', aft: 'after', from: 'from', to: 'to', int: '' };
  let s;
  if (p.qual === 'bet') s = `between ${a} and ${b}`;
  else if (p.qual === 'fromto') s = `from ${a} to ${b}`;
  else s = `${words[p.qual] ? `${words[p.qual]} ` : ''}${a}`;
  if (short) s = s.replace(/^about /, 'c. ').replace(/^calculated |^estimated /, 'c. ').replace(/^between (.+) and (.+)$/, '$1–$2');
  if (p.phrase && p.qual === 'int') s += ` (${p.phrase})`;
  return s;
}

export function todayJdn(now = new Date()) { return jdn(now.getFullYear(), now.getMonth() + 1, now.getDate()); }

// Age in whole years between two parsed dates (null when unknown), with "about" if either is vague.
export function ageBetween(from, to) {
  if (!from || !from.d1 || !to || to.min == null) return null;
  const a = from.d1; const b = to.d1 || fromJdn(to.min);
  let years = b.y - a.y;
  if (a.m && b.m && (b.m < a.m || (b.m === a.m && a.d && b.d && b.d < a.d))) years -= 1;
  if (years < 0 || years > 150) return null;
  const vague = from.approx || to.approx || !a.m || !b.m;
  return { years, vague };
}

// ---------- Names ----------

// "John Henry /Smith/ Jr" -> parts and display forms.
export function parseName(value, node) {
  const v = String(value || '').trim();
  const m = /^(.*?)\/(.*?)\/(.*)$/.exec(v);
  let given = m ? m[1].trim() : v;
  let surname = m ? m[2].trim() : '';
  let suffix = m ? m[3].trim() : '';
  if (node) {
    given = first(node, 'GIVN') && !given ? first(node, 'GIVN') : given;
    surname = first(node, 'SURN') && !surname ? first(node, 'SURN') : surname;
    suffix = suffix || first(node, 'NSFX');
  }
  const prefix = node ? first(node, 'NPFX') : '';
  const nick = node ? first(node, 'NICK') : '';
  const full = [given, surname, suffix].filter(Boolean).join(' ').replace(/\s+/g, ' ');
  const spfx = node ? first(node, 'SPFX') : '';
  const sortSur = surname.replace(new RegExp(`^${spfx ? spfx.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+' : '(?:van der |van den |van de |van |von |de la |de |du |le |la |da |di |del |della |o\')'}`, 'i'), '');
  return {
    given, surname, suffix, prefix, nick, full: full || '', type: node ? first(node, 'TYPE').toLowerCase() : '',
    sort: `${(sortSur || surname || '@N.N.').toUpperCase()}, ${given || '@P.N.'}`,
  };
}

// ---------- Facts ----------

export const FACT_LABELS = {
  BIRT: 'Birth', CHR: 'Christening', BAPM: 'Baptism', DEAT: 'Death', BURI: 'Burial', CREM: 'Cremation',
  ADOP: 'Adoption', BARM: 'Bar mitzvah', BASM: 'Bat mitzvah', BLES: 'Blessing', CHRA: 'Adult christening',
  CONF: 'Confirmation', FCOM: 'First communion', ORDN: 'Ordination', NATU: 'Naturalisation', EMIG: 'Emigration',
  IMMI: 'Immigration', CENS: 'Census', PROB: 'Probate', WILL: 'Will', GRAD: 'Graduation', RETI: 'Retirement',
  EVEN: 'Event', FACT: 'Fact', CAST: 'Caste', DSCR: 'Description', EDUC: 'Education', IDNO: 'ID number',
  NATI: 'Nationality', NCHI: 'Number of children', NMR: 'Number of marriages', OCCU: 'Occupation', PROP: 'Property',
  RELI: 'Religion', RESI: 'Residence', SSN: 'Social security number', TITL: 'Title',
  MARR: 'Marriage', MARB: 'Marriage banns', MARC: 'Marriage contract', MARL: 'Marriage licence', MARS: 'Marriage settlement',
  ENGA: 'Engagement', DIV: 'Divorce', DIVF: 'Divorce filed', ANUL: 'Annulment', SEPA: 'Separation',
  _MILT: 'Military service', _DEG: 'Degree', _MDCL: 'Medical', _NMAR: 'Never married',
};
export const BIRTH_TAGS = ['BIRT', 'CHR', 'BAPM'];
export const DEATH_TAGS = ['DEAT', 'BURI', 'CREM'];
export const INDI_FACTS = ['BIRT', 'CHR', 'BAPM', 'ADOP', 'BARM', 'BASM', 'BLES', 'CHRA', 'CONF', 'FCOM', 'ORDN', 'NATU', 'EMIG', 'IMMI', 'CENS', 'PROB', 'WILL', 'GRAD', 'RETI', 'DEAT', 'BURI', 'CREM', 'EVEN', 'FACT', 'CAST', 'DSCR', 'EDUC', 'IDNO', 'NATI', 'NCHI', 'NMR', 'OCCU', 'PROP', 'RELI', 'RESI', 'SSN', 'TITL', '_MILT', '_DEG', '_MDCL'];
export const FAM_FACTS = ['ENGA', 'MARB', 'MARC', 'MARL', 'MARR', 'MARS', 'DIVF', 'DIV', 'ANUL', 'SEPA', 'CENS', 'RESI', 'EVEN', 'FACT', 'NCHI', '_NMAR'];
export const factLabel = (tag, type) => (type && (tag === 'EVEN' || tag === 'FACT') ? type : FACT_LABELS[tag] || tag.replace(/^_/, '').replace(/^\w/, (c) => c.toUpperCase()).toLowerCase().replace(/^\w/, (c) => c.toUpperCase()));

// A fact node -> { tag, label, value, date, place, age, note, sources, media, type, node }
export function readFact(n) {
  const type = first(n, 'TYPE');
  const plac = find(n, 'PLAC');
  return {
    tag: n.tag, label: factLabel(n.tag, type), type, value: n.value && n.value !== 'Y' ? n.value : '',
    date: parseDate(first(n, 'DATE')), place: plac ? plac.value : '',
    lat: plac ? coord(first(plac, 'MAP.LATI')) : null, lng: plac ? coord(first(plac, 'MAP.LONG')) : null,
    age: first(n, 'AGE'), cause: first(n, 'CAUS'), addr: first(n, 'ADDR'),
    notes: all(n, 'NOTE').map((x) => x.value), sources: all(n, 'SOUR').map((x) => ({ xref: ptr(x.value), page: first(x, 'PAGE'), text: ptr(x.value) ? '' : x.value, quay: first(x, 'QUAY') })),
    media: all(n, 'OBJE').map((x) => ptr(x.value)).filter(Boolean), node: n,
  };
}

// "N51.5" / "S33.8" / "-37.81" -> number
export function coord(v) {
  const t = String(v || '').trim().toUpperCase();
  if (!t) return null;
  const m = /^([NSEW])?\s*(-?[\d.]+)$/.exec(t);
  if (!m) return null;
  let n = Number(m[2]);
  if (m[1] === 'S' || m[1] === 'W') n = -Math.abs(n);
  return Number.isFinite(n) ? n : null;
}

// ---------- Record summaries ----------
// What the server keeps in columns and what lists show, from the record text.

export function summary(gedcom) {
  const n = parse(gedcom);
  const type = n.tag;
  const s = { xref: n.xref || '', type, title: '', sort: '', sex: '', by: null, dy: null, bsort: null, dead: false, links: [], resn: first(n, 'RESN').toLowerCase().split(',')[0].trim(), rin: first(n, '_UID') || first(n, 'RIN') };
  // Every pointer anywhere in the record (for the change log, deletes and media use).
  const walk = (x) => { for (const c of x.children || []) { const p = ptr(c.value); if (p) s.links.push([c.tag, p]); walk(c); } };
  walk(n);
  if (type === 'INDI') {
    const names = all(n, 'NAME');
    const nm = parseName(names[0] ? names[0].value : '', names[0]);
    s.title = nm.full || '(no name)';
    s.sort = nm.sort;
    s.sex = (first(n, 'SEX') || 'U').toUpperCase().slice(0, 1);
    const birth = BIRTH_TAGS.map((t) => find(n, t)).find((x) => x && first(x, 'DATE'));
    const death = DEATH_TAGS.map((t) => find(n, t)).find((x) => x && first(x, 'DATE'));
    const bd = birth ? parseDate(first(birth, 'DATE')) : null;
    const dd = death ? parseDate(first(death, 'DATE')) : null;
    s.by = bd ? bd.year : null;
    s.dy = dd ? dd.year : null;
    s.bsort = bd ? bd.sort : null;
    // Dead for sure when a death, burial or cremation is recorded at all ("1 DEAT Y" counts).
    s.dead = DEATH_TAGS.some((t) => find(n, t));
  } else if (type === 'FAM') {
    s.title = '';
    const m = find(n, 'MARR');
    const md = m ? parseDate(first(m, 'DATE')) : null;
    s.by = md ? md.year : null;
    s.bsort = md ? md.sort : null;
  } else if (type === 'SOUR') {
    s.title = first(n, 'TITL') || first(n, 'ABBR') || '(untitled source)';
  } else if (type === 'REPO') {
    s.title = first(n, 'NAME') || '(unnamed repository)';
  } else if (type === 'NOTE' || type === 'SNOTE') {
    s.title = String(n.value || '').split('\n')[0].slice(0, 100) || '(empty note)';
  } else if (type === 'OBJE') {
    s.title = first(n, 'TITL') || first(n, 'FILE.TITL') || (first(n, 'FILE').split(/[\\/]/).pop()) || '(media)';
  } else if (type === 'SUBM') {
    s.title = first(n, 'NAME') || 'Submitter';
  } else {
    s.title = type;
  }
  if (!s.sort) s.sort = s.title.toUpperCase();
  return s;
}

// ---------- Links between people ----------
// A Graph holds only what relationships and privacy need, so the Worker can build one from
// table columns without reading every record's text:
//   people: xref -> { by, ey, dead, famc: [], fams: [] }   (ey: earliest year of any event)
//   families: xref -> { husb, wife, chil: [], marr }

export const MAX_AGE = 110; // anyone born longer ago than this is treated as dead

export class Graph {
  constructor() { this.people = new Map(); this.families = new Map(); this._livingBy = null; }
  addPerson(x, p) { this.people.set(x, { by: p.by ?? null, ey: p.ey ?? null, dead: !!p.dead, famc: [], fams: [] }); }
  addFamily(f, fam) { this.families.set(f, { husb: fam.husb || '', wife: fam.wife || '', chil: [...(fam.chil || [])], marr: fam.marr ?? null }); }
  // Call after adding everything: drops links to missing people and fills famc/fams.
  link() {
    for (const p of this.people.values()) { p.famc = []; p.fams = []; }
    for (const [f, fam] of this.families) {
      if (fam.husb && !this.people.has(fam.husb)) fam.husb = '';
      if (fam.wife && !this.people.has(fam.wife)) fam.wife = '';
      fam.chil = fam.chil.filter((c) => this.people.has(c));
      for (const p of [fam.husb, fam.wife]) if (p) this.people.get(p).fams.push(f);
      for (const c of fam.chil) this.people.get(c).famc.push(f);
    }
    this._livingBy = null;
    return this;
  }
  famc(x) { const p = this.people.get(x); return p ? p.famc : []; }
  fams(x) { const p = this.people.get(x); return p ? p.fams : []; }
  family(f) { return this.families.get(f) || null; }
  parents(x) {
    const out = [];
    for (const f of this.famc(x)) { const fam = this.family(f); if (fam.husb) out.push(fam.husb); if (fam.wife) out.push(fam.wife); }
    return out;
  }
  spouse(f, x) { const fam = this.family(f); if (!fam) return ''; return fam.husb === x ? fam.wife : fam.husb; }
  spouses(x) { return this.fams(x).map((f) => this.spouse(f, x)).filter(Boolean); }
  children(x) { const out = []; for (const f of this.fams(x)) out.push(...this.family(f).chil); return out; }
  siblings(x) {
    const out = [];
    for (const f of this.famc(x)) for (const c of this.family(f).chil) if (c !== x && !out.includes(c)) out.push(c);
    return out;
  }

  // Who is living (for privacy). Dead if: a death/burial is recorded; or the person (or an
  // estimate from close relatives) was born more than MAX_AGE years ago. People with no dates
  // and no dated relatives count as living, which is the safe side.
  get living() { return this.livingFor(this.maxAge || MAX_AGE); }
  livingFor(maxAge = MAX_AGE) {
    this._livingBy = this._livingBy || new Map();
    if (this._livingBy.has(maxAge)) return this._livingBy.get(maxAge);
    const nowY = new Date().getFullYear();
    const est = new Map();
    for (const [x, p] of this.people) {
      let y = p.by;
      if (y == null && p.ey != null) y = p.ey;
      est.set(x, y);
    }
    for (let pass = 0; pass < 3; pass++) {
      for (const [x] of this.people) {
        if (est.get(x) != null) continue;
        let y = null;
        const take = (v) => { if (v != null && (y == null || v < y)) y = v; };
        for (const c of this.children(x)) { const v = est.get(c); if (v != null) take(v - 45); }
        for (const p of this.parents(x)) { const v = est.get(p); if (v != null) take(v + 15); }
        for (const sp of this.spouses(x)) { const v = est.get(sp); if (v != null) take(v - 10); }
        for (const f of this.fams(x)) { const m = this.family(f).marr; if (m != null) take(m - 40); }
        if (y != null) est.set(x, y);
      }
    }
    const living = new Set();
    for (const [x, p] of this.people) {
      if (p.dead) continue;
      const y = est.get(x);
      if (y != null && y < nowY - maxAge) continue;
      living.add(x);
    }
    this._livingBy.set(maxAge, living);
    return living;
  }
  isLiving(x) { return this.living.has(x); }

  // Steps from one person to everyone within max (parent, child or spouse = 1 step).
  distances(from, max = 60) {
    const dist = new Map([[from, 0]]);
    if (!this.people.has(from)) return dist;
    let frontier = [from];
    for (let d = 1; d <= max && frontier.length; d++) {
      const next = [];
      for (const x of frontier) {
        for (const y of [...this.parents(x), ...this.children(x), ...this.spouses(x)]) {
          if (!dist.has(y)) { dist.set(y, d); next.push(y); }
        }
      }
      frontier = next;
    }
    return dist;
  }
}

// The earliest year of any dated event in a record (for the living estimate).
export function earliestYear(n) {
  let y = null;
  for (const c of n.children || []) {
    const d = first(c, 'DATE');
    if (!d) continue;
    const p = parseDate(d);
    if (p.year == null) continue;
    const v = c.tag === 'MARR' ? p.year - 18 : p.year;
    if (y == null || v < y) y = v;
  }
  return y;
}

// The family links in a FAM record.
export function famLinks(n) {
  return { husb: ptr(first(n, 'HUSB')), wife: ptr(first(n, 'WIFE')), chil: all(n, 'CHIL').map((c) => ptr(c.value)).filter(Boolean) };
}

// ---------- A whole tree (in the browser) ----------

export class Tree {
  // records: [{ xref, type, gedcom }]
  constructor(records = []) {
    this.recs = new Map();
    this.nodes = new Map();
    for (const r of records) this.recs.set(r.xref, r);
    this._idx = null;
  }
  set(r) { this.recs.set(r.xref, r); this.nodes.delete(r.xref); this._idx = null; }
  delete(xref) { this.recs.delete(xref); this.nodes.delete(xref); this._idx = null; }
  get(xref) { return this.recs.get(xref) || null; }
  has(xref) { return this.recs.has(xref); }
  sum(xref) { const r = this.recs.get(xref); if (!r) return null; return r.sum || (r.sum = summary(r.gedcom)); }
  node(xref) {
    if (!this.recs.has(xref)) return null;
    let n = this.nodes.get(xref);
    if (!n) { n = parse(this.recs.get(xref).gedcom); this.nodes.set(xref, n); }
    return n;
  }
  ofType(type) { const out = []; for (const r of this.recs.values()) if (r.type === type) out.push(r); return out; }

  get idx() {
    if (this._idx) return this._idx;
    const g = new Graph();
    const info = new Map();
    for (const r of this.recs.values()) {
      if (r.type !== 'INDI') continue;
      const s = this.sum(r.xref);
      info.set(r.xref, s);
      g.addPerson(r.xref, { by: s.by, ey: s.by == null ? earliestYear(this.node(r.xref)) : null, dead: s.dead });
    }
    for (const r of this.recs.values()) {
      if (r.type !== 'FAM') continue;
      const s = this.sum(r.xref);
      g.addFamily(r.xref, { ...famLinks(this.node(r.xref)), marr: s.by });
      g.families.get(r.xref).msort = s.bsort;
    }
    g.link();
    g.maxAge = this.maxAge || MAX_AGE;
    // Children in birth order (undated keep their place); spouses' families by marriage date.
    for (const f of g.families.values()) {
      const order = f.chil.map((c, i) => ({ c, i, s: info.get(c).bsort }));
      order.sort((a, b) => (a.s != null && b.s != null ? a.s - b.s : a.i - b.i));
      f.chil = order.map((o) => o.c);
    }
    for (const p of g.people.values()) {
      if (p.fams.length > 1) p.fams.sort((a, b) => (g.families.get(a).msort ?? Infinity) - (g.families.get(b).msort ?? Infinity));
    }
    this._idx = { g, info };
    return this._idx;
  }
  get graph() { return this.idx.g; }
  person(x) { return this.idx.info.get(x) || null; }
  family(f) { return this.graph.family(f); }
  famc(x) { return this.graph.famc(x); }
  fams(x) { return this.graph.fams(x); }
  parents(x) { return this.graph.parents(x); }
  spouse(f, x) { return this.graph.spouse(f, x); }
  spouses(x) { return this.graph.spouses(x); }
  children(x) { return this.graph.children(x); }
  siblings(x) { return this.graph.siblings(x); }
  isLiving(x) { return this.graph.isLiving(x); }
  get living() { return this.graph.living; }
  distances(from, max) { return this.graph.distances(from, max); }
  // The birth family: one with PEDI birth (or none given), else the first.
  birthFamily(x) {
    const list = this.famc(x);
    if (list.length < 2) return list[0] || '';
    const n = this.node(x);
    for (const c of all(n, 'FAMC')) { const pedi = first(c, 'PEDI').toLowerCase(); if (!pedi || pedi === 'birth') { const f = ptr(c.value); if (list.includes(f)) return f; } }
    return list[0];
  }
  father(x) { const f = this.family(this.birthFamily(x)); return f ? f.husb : ''; }
  mother(x) { const f = this.family(this.birthFamily(x)); return f ? f.wife : ''; }
  pedi(x, f) {
    const n = this.node(x);
    const c = n ? all(n, 'FAMC').find((c) => ptr(c.value) === f) : null;
    return c ? first(c, 'PEDI').toLowerCase() : '';
  }
}

// ---------- Sounds-like matching ----------

// Russell (American) Soundex: "Robert" -> "R163".
export function soundex(word) {
  const s = String(word || '').toUpperCase().normalize('NFD').replace(/[^A-Z]/g, '');
  if (!s) return '';
  const code = { B: 1, F: 1, P: 1, V: 1, C: 2, G: 2, J: 2, K: 2, Q: 2, S: 2, X: 2, Z: 2, D: 3, T: 3, L: 4, M: 5, N: 5, R: 6 };
  let out = s[0];
  let last = code[s[0]] || 0;
  for (let i = 1; i < s.length && out.length < 4; i++) {
    const ch = s[i];
    const c = code[ch] || 0;
    if (c && c !== last) out += c;
    if (ch !== 'H' && ch !== 'W') last = c;
  }
  return out.padEnd(4, '0');
}

// Daitch-Mokotoff Soundex (better for Eastern European and Jewish names). Returns every code a
// name can give ("Peters" -> ["739400", "734000"]).
const DM = [
  ['AI', 0, 1, 99], ['AJ', 0, 1, 99], ['AY', 0, 1, 99], ['AU', 0, 7, 99], ['A', 0, 99, 99], ['Ą', 99, 99, [6, 99]],
  ['EI', 0, 1, 99], ['EJ', 0, 1, 99], ['EY', 0, 1, 99], ['EU', 1, 1, 99], ['E', 0, 99, 99], ['Ę', 99, 99, [6, 99]],
  ['IA', 1, 99, 99], ['IE', 1, 99, 99], ['IO', 1, 99, 99], ['IU', 1, 99, 99], ['I', 0, 99, 99],
  ['OI', 0, 1, 99], ['OJ', 0, 1, 99], ['OY', 0, 1, 99], ['O', 0, 99, 99],
  ['UI', 0, 1, 99], ['UJ', 0, 1, 99], ['UY', 0, 1, 99], ['UE', 0, 99, 99], ['U', 0, 99, 99], ['Y', 1, 99, 99],
  ['J', [1, 4], [99, 4], [99, 4]], ['B', 7, 7, 7],
  ['CHS', 5, 54, 54], ['CH', [5, 4], [5, 4], [5, 4]], ['CK', [5, 45], [5, 45], [5, 45]], ['CZS', 4, 4, 4], ['CZ', 4, 4, 4], ['CSZ', 4, 4, 4], ['CS', 4, 4, 4], ['C', [5, 4], [5, 4], [5, 4]],
  ['DRZ', 4, 4, 4], ['DRS', 4, 4, 4], ['DSH', 4, 4, 4], ['DSZ', 4, 4, 4], ['DS', 4, 4, 4], ['DZH', 4, 4, 4], ['DZS', 4, 4, 4], ['DZ', 4, 4, 4], ['DT', 3, 3, 3], ['D', 3, 3, 3],
  ['FB', 7, 7, 7], ['F', 7, 7, 7], ['G', 5, 5, 5], ['H', 5, 5, 99], ['KS', 5, 54, 54], ['KH', 5, 5, 5], ['K', 5, 5, 5],
  ['L', 8, 8, 8], ['MN', 66, 66, 66], ['M', 6, 6, 6], ['NM', 66, 66, 66], ['N', 6, 6, 6],
  ['PF', 7, 7, 7], ['PH', 7, 7, 7], ['P', 7, 7, 7], ['Q', 5, 5, 5], ['RZ', [94, 4], [94, 4], [94, 4]], ['RS', [94, 4], [94, 4], [94, 4]], ['R', 9, 9, 9],
  ['SCHTSCH', 2, 4, 4], ['SCHTSH', 2, 4, 4], ['SCHTCH', 2, 4, 4], ['SCHD', 2, 43, 43], ['SCHT', 2, 43, 43], ['SCH', 4, 4, 4], ['SHTCH', 2, 4, 4], ['SHCH', 2, 4, 4], ['SHTSH', 2, 4, 4], ['SHT', 2, 43, 43], ['SHD', 2, 43, 43], ['SH', 4, 4, 4],
  ['STCH', 2, 4, 4], ['STSCH', 2, 4, 4], ['SC', 2, 4, 4], ['STRZ', 2, 4, 4], ['STRS', 2, 4, 4], ['STSH', 2, 4, 4], ['ST', 2, 43, 43], ['SZCZ', 2, 4, 4], ['SZCS', 2, 4, 4], ['SZT', 2, 43, 43], ['SHD', 2, 43, 43], ['SZD', 2, 43, 43], ['SD', 2, 43, 43], ['SZ', 4, 4, 4], ['S', 4, 4, 4],
  ['TCH', 4, 4, 4], ['TTCH', 4, 4, 4], ['TTSCH', 4, 4, 4], ['TH', 3, 3, 3], ['TRZ', 4, 4, 4], ['TRS', 4, 4, 4], ['TSCH', 4, 4, 4], ['TSH', 4, 4, 4], ['TS', 4, 4, 4], ['TTS', 4, 4, 4], ['TTSZ', 4, 4, 4], ['TC', 4, 4, 4], ['TZ', 4, 4, 4], ['TTZ', 4, 4, 4], ['TZS', 4, 4, 4], ['TSZ', 4, 4, 4], ['T', 3, 3, 3],
  ['V', 7, 7, 7], ['W', 7, 7, 7], ['X', 5, 54, 54], ['YA', 1, 99, 99], ['YE', 1, 99, 99], ['YI', 1, 99, 99], ['YO', 1, 99, 99], ['YU', 1, 99, 99],
  ['ZDZH', 2, 4, 4], ['ZDZ', 2, 4, 4], ['ZSH', 4, 4, 4], ['ZS', 4, 4, 4], ['ZHDZH', 2, 4, 4], ['ZHD', 2, 43, 43], ['ZH', 4, 4, 4], ['ZD', 2, 43, 43], ['Z', 4, 4, 4],
].sort((a, b) => b[0].length - a[0].length);
const VOWEL = /^[AEIOUYĄĘ]/;

export function dmSoundex(word) {
  const s = String(word || '').toUpperCase().replace(/[^A-ZĄĘ]/g, '');
  if (!s) return [];
  let branches = [{ code: '', last: null }];
  let i = 0;
  while (i < s.length) {
    const rule = DM.find((r) => s.startsWith(r[0], i));
    if (!rule) { i++; continue; }
    const len = rule[0].length;
    const next = s[i + len] || '';
    const col = i === 0 ? 1 : VOWEL.test(next) ? 2 : 3;
    const opts = [].concat(rule[col]);
    const out = [];
    for (const b of branches) {
      for (const o of opts) {
        if (o === 99) { out.push({ code: b.code, last: null }); continue; }
        const str = String(o);
        if (b.last === str) { out.push(b); continue; }
        out.push({ code: b.code + str, last: str });
      }
    }
    const seen = new Set();
    branches = out.filter((b) => { const k = b.code + '|' + b.last; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 32);
    i += len;
  }
  return [...new Set(branches.map((b) => (b.code.replace(/^0+(?=\d)/, (m) => m) + '000000').slice(0, 6)))];
}

// Words of a name, ready for sounds-like comparison.
export function nameWords(text) { return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().split(/[^A-Z]+/).filter((w) => w.length > 1); }

// ---------- Making ids ----------
export function nextXref(prefix, used) {
  let n = 1;
  for (const x of used) { const m = new RegExp(`^${prefix}(\\d+)$`).exec(x); if (m) n = Math.max(n, Number(m[1]) + 1); }
  return `${prefix}${n}`;
}
export const PREFIX = { INDI: 'I', FAM: 'F', SOUR: 'S', REPO: 'R', NOTE: 'N', OBJE: 'M', SUBM: 'U' };
