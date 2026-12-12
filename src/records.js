// Reading the table columns out of a record's GEDCOM text, and checking text people send.
import { parse, summary, earliestYear, famLinks, ptr } from '../public/assets/gedcom.js';

export const TYPES = new Set(['INDI', 'FAM', 'SOUR', 'REPO', 'NOTE', 'OBJE', 'SUBM', 'SNOTE', '_LOC']);
export const XREF_RE = /^[A-Za-z0-9_][A-Za-z0-9_:.-]{0,30}$/;
export const MAX_RECORD = 256 * 1024; // one record's text

// gedcom -> { xref, type, title, sex, by, ey, dead, resn, refs, fam } or throws a readable Error.
export function columns(gedcom) {
  const text = String(gedcom || '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!text) throw new Error('The record is empty');
  if (text.length > MAX_RECORD) throw new Error('The record is too long');
  const n = parse(text);
  if (n.level !== 0 || !n.xref) throw new Error('A record must start with "0 @ID@ TYPE"');
  if (!XREF_RE.test(n.xref)) throw new Error(`"${n.xref}" is not a usable record id`);
  if (!TYPES.has(n.tag)) throw new Error(`Records of type ${n.tag} are not kept`);
  // Only one level-0 line per record.
  if (text.split('\n').slice(1).some((l) => /^\s*0\s/.test(l))) throw new Error('A record can only have one "0" line');
  const s = summary(text);
  const refs = [...new Set(s.links.map(([, x]) => x))].filter((x) => x !== n.xref);
  const out = {
    xref: n.xref, type: n.tag, gedcom: text, title: s.title.slice(0, 200), sex: n.tag === 'INDI' ? s.sex : null,
    by: s.by, ey: n.tag === 'INDI' ? earliestYear(n) : null, dead: s.dead ? 1 : 0,
    resn: ['confidential', 'privacy', 'locked', 'none'].includes(s.resn) ? s.resn : '',
    refs: refs.join(' '), fam: null,
  };
  if (n.tag === 'FAM') {
    const f = famLinks(n);
    out.fam = [f.husb || '-', f.wife || '-', ...f.chil].join(' ');
  }
  return out;
}

// Pointer values in a record (for checking that links point somewhere real).
export function pointers(gedcom) {
  const out = [];
  for (const line of String(gedcom).split('\n')) {
    const m = /^\s*[1-9]\d*\s+\S+\s+(@[^@\s]+@)\s*$/.exec(line);
    if (m) out.push(ptr(m[1]));
  }
  return out;
}

export function famOf(col) {
  if (!col) return { husb: '', wife: '', chil: [] };
  const [h, w, ...c] = col.split(' ');
  return { husb: h === '-' ? '' : h, wife: w === '-' ? '' : w, chil: c.filter(Boolean) };
}
