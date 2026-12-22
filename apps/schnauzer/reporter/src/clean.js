// What may leave home. Two layers: names are cleaned one by one as the report is built, and
// the finished text is checked once more before it is sent.

const IPV4 = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/;
const IPV6 = /(?<![0-9a-z:])(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{0,4}|::(?:[0-9a-f]{1,4}:)*[0-9a-f]{1,4}/i;
const MAC = /(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}/i;
const URLISH = /[a-z][a-z0-9+.-]*:\/\//i;
const PATTERNS = [['an IP address', IPV4], ['an IP address', IPV6], ['a MAC address', MAC], ['a URL', URLISH]];

const findPrivate = (text) => PATTERNS.find(([, re]) => re.test(text))?.[0] || null;

// A name from a source, safe to show: one line, at most 80 characters, no addresses.
export function safeName(value, fallback = 'Unnamed') {
  // eslint-disable-next-line no-control-regex
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 80);
  if (!text) return fallback;
  return findPrivate(text) ? 'Hidden name' : text;
}

export const num = (v, digits = 1) => {
  const n = typeof v === 'number' ? v : Number.parseFloat(v);
  return Number.isFinite(n) ? Number(n.toFixed(digits)) : null;
};

// Every piece of text in the report, keys included.
function* strings(value) {
  if (typeof value === 'string') yield value;
  else if (Array.isArray(value)) for (const v of value) yield* strings(v);
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { yield k; yield* strings(v); }
}

// Throws (without repeating the text) if anything private got through.
export function assertClean(report, secrets = []) {
  for (const s of strings(report)) {
    const found = findPrivate(s);
    if (found) throw new Error(`report held back: it contains ${found}`);
    if (secrets.some((k) => s.includes(k))) throw new Error('report held back: it contains a key');
  }
}
