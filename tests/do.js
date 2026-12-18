// A Durable Object storage stand-in over Node's built-in SQLite (node:sqlite), with the
// parts of ctx.storage the Library uses: sql.exec(...).toArray() and transactionSync().
import { DatabaseSync } from 'node:sqlite';

export function fakeCtx() {
  const db = new DatabaseSync(':memory:');
  let depth = 0;
  const sql = {
    exec(query, ...args) {
      const st = db.prepare(query);
      const vals = args.map((a) => (a === undefined ? null : typeof a === 'boolean' ? +a : a));
      const rows = st.columns().length ? st.all(...vals) : (st.run(...vals), []);
      const plain = rows.map((r) => ({ ...r }));
      return { toArray: () => plain, one: () => plain[0], [Symbol.iterator]: () => plain[Symbol.iterator]() };
    },
  };
  return {
    db,
    storage: {
      sql,
      transactionSync(fn) {
        const sp = `sp${depth++}`;
        db.exec(`SAVEPOINT ${sp}`);
        try { const r = fn(); db.exec(`RELEASE ${sp}`); return r; } catch (e) { db.exec(`ROLLBACK TO ${sp}`); db.exec(`RELEASE ${sp}`); throw e; } finally { depth--; }
      },
    },
  };
}
