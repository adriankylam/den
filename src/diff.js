// Word-level comparison of two revisions' HTML, for the Revisions page. Tags of the newer
// version are kept; added words are wrapped in <ins>, removed words in <del>.
const tokens = (html) => String(html || '').match(/<[^>]+>|[^<\s]+|\s+/g) || [];

function lcs(a, b) {
  // Trim the common start and end, then a DP table over what's left (bounded in size).
  let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0; while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const A = a.slice(s, a.length - e); const B = b.slice(s, b.length - e);
  const ops = [];
  for (let i = 0; i < s; i++) ops.push(['=', a[i]]);
  if (A.length * B.length > 6e6) { // too big to compare word by word: show it as replaced
    for (const t of A) ops.push(['-', t]); for (const t of B) ops.push(['+', t]);
  } else {
    const n = A.length; const m = B.length;
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0; let j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { ops.push(['=', A[i]]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push(['-', A[i++]]); else ops.push(['+', B[j++]]);
    }
    while (i < n) ops.push(['-', A[i++]]); while (j < m) ops.push(['+', B[j++]]);
  }
  for (let i = a.length - e; i < a.length; i++) ops.push(['=', a[i]]);
  return ops;
}

export function diffHtml(oldHtml, newHtml) {
  const ops = lcs(tokens(oldHtml), tokens(newHtml));
  let out = ''; let added = 0; let removed = 0; let run = null; let buf = '';
  const flush = () => { if (run && buf) out += run === '+' ? `<ins>${buf}</ins>` : `<del>${buf}</del>`; run = null; buf = ''; };
  for (const [op, t] of ops) {
    const tag = t[0] === '<';
    if (op === '=') { flush(); out += t; continue; }
    if (tag) { flush(); if (op === '+') out += t; continue; }
    if (/^\s+$/.test(t)) { if (run === op) buf += t; else if (op === '+' || !run) { flush(); out += op === '+' ? t : ''; } continue; }
    if (run !== op) flush();
    run = op; buf += t;
    if (op === '+') added++; else removed++;
  }
  flush();
  return { html: out, added, removed };
}
