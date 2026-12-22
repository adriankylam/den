// Book covers in the Sketchbook style of Adrian's app icons (cream paper, a wobbly pencil
// symbol, a marker swipe in the book's colour). The symbols, their groups and keywords and
// the cover matcher are the shared set in src/lib/symbols.js (a copy from mini-apps-shared's
// kit: don't edit it here). Parts: [kind, path, width?], every part drawn as a pencil line.
import { SYMBOLS } from '../../../packages/kit/symbols.js';
export { SYMBOLS, GROUPS, GROUP_COLOR, suggestCover, suggest, search } from '../../../packages/kit/symbols.js';

export const COLORS = ['#475569', '#2563EB', '#0891B2', '#059669', '#65A30D', '#CA8A04', '#EA580C', '#DC2626', '#DB2777', '#9333EA', '#7C3AED', '#78716C'];

const SWIPE = 'M24 60 Q50 54 78 58 L76 74 Q50 70 26 76Z';
const hexOk = (c) => /^#[0-9a-f]{6}$/i.test(c || '');
function lift(hex, k) { // mix toward white, for the brighter swipe on dark paper
  const n = parseInt(hex.slice(1), 16); const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * k));
  return '#' + ch.map((v) => v.toString(16).padStart(2, '0')).join('');
}

// An SVG cover. uid keeps filter ids unique when several covers share a page.
export function coverSvg(cover, { dark = false, uid = 'c', label = '' } = {}) {
  const sym = SYMBOLS[cover && cover.symbol] || SYMBOLS.book;
  const color = hexOk(cover && cover.color) ? cover.color : '#475569';
  const paper = dark ? '#1F1E1C' : '#FBF7EE'; const ink = dark ? '#F1ECE0' : '#2A2A2A';
  const swipe = dark ? lift(color, 0.35) : color; const op = dark ? 0.7 : 0.34;
  const part = (p, w, extra) => {
    const [kind, d, width] = p;
    const sw = kind === 's' || kind === 'a' ? (width || 6) * w : 4.2 * w;
    return `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
  };
  const g = (w, f, extra, t) => `<g filter="url(#${uid}${f})" transform="${t}"${extra}>${sym.parts.map((p) => part(p, w, '')).join('')}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="${label.replace(/[<>&"]/g, '')}"><defs>`
    + `<filter id="${uid}r" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves="2" seed="3"/><feDisplacementMap in="SourceGraphic" scale="2.6"/></filter>`
    + `<filter id="${uid}s" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".12" numOctaves="2" seed="8"/><feDisplacementMap in="SourceGraphic" scale="3.2"/></filter></defs>`
    + `<rect width="100" height="100" fill="${paper}"/>`
    + `<path d="${SWIPE}" fill="${swipe}" opacity="${op}" filter="url(#${uid}r)"/>`
    + g(0.7, 'r', '', 'translate(6 6) scale(.88)')
    + g(0.27, 's', ' opacity=".6"', 'translate(6.8 5.4) scale(.88)')
    + `</svg>`;
}
