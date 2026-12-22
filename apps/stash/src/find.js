// Search for Dogear's quick find (StashSubs.search): transactions by payee, description, notes
// or tag, newest first, plus bills and subscriptions by name. No amounts or balances: Dogear
// is also on phones that are signed in with a link code, so those stay in Stash itself.
const ORIGIN = 'https://stash.adrianlam.com';
const like = (w) => `%${w.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;

export async function stashSearch(db, { q, limit = 5 } = {}) {
  const words = (String(q || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).slice(0, 8);
  if (!words.length) return [];
  const n = Math.min(10, Math.max(1, Number(limit) || 5));
  const [bills, tx] = await db.batch([
    db.prepare(`SELECT name FROM bills WHERE active = 1 AND ${words.map(() => "name LIKE ? ESCAPE '\\'").join(' AND ')} ORDER BY name LIMIT 2`).bind(...words.map(like)),
    // Newest rows first straight from the index, so a common word doesn't read every match.
    db.prepare(`SELECT t.date, t.kind, t.payee, t.description FROM tx_fts JOIN transactions t ON t.rowid = tx_fts.rowid
      WHERE tx_fts MATCH ? ORDER BY tx_fts.rowid DESC LIMIT ?`).bind(words.map((w) => `"${w}"*`).join(' '), n),
  ]);
  const see = `${ORIGIN}/#/tx?q=${encodeURIComponent(words.join(' '))}`;
  return [
    ...bills.results.map((b) => ({ kind: 'Bill', title: b.name, text: '', url: `${ORIGIN}/#/bills` })),
    ...tx.results.sort((a, b) => b.date.localeCompare(a.date)).map((t) => ({ kind: 'Transaction', title: t.payee || t.description || 'Transaction', text: [t.date, t.payee ? t.description : ''].filter(Boolean).join(' · '), url: see })),
  ].slice(0, n);
}
