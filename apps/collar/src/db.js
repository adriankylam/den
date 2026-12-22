// Collar's D1 schema. The Worker applies migrations itself on first use (one cheap read per
// isolate after that). Rules: only append numbered migrations, never edit an old one.
//
// Read budget: every lookup goes through a primary key or unique index; apps cache whoami
// answers for 60 s (packages/kit/collar.js), so a busy day costs a few thousand rows read.

export const MIGRATIONS = [
  // 1: first version
  [
    `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)`,
    // status: invited (no sign-in yet), active, paused (no entry, keeps roles), removed
    // (roles, devices and Access group entry gone; row kept for the audit log).
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'invited',
      owner INTEGER NOT NULL DEFAULT 0,
      invited_by TEXT,
      created_at TEXT NOT NULL,
      seen_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS group_members (
      group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (group_id, user_id)
    )`,
    `CREATE INDEX IF NOT EXISTS group_members_user ON group_members(user_id)`,
    // A role in one app and scope ('*' = the whole app), held by a user or a group.
    `CREATE TABLE IF NOT EXISTS grants (
      app TEXT NOT NULL,
      scope TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('user', 'group')),
      principal TEXT NOT NULL,
      role TEXT NOT NULL,
      by TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (app, kind, principal, scope)
    )`,
    `CREATE INDEX IF NOT EXISTS grants_scope ON grants(app, scope)`,
    // Phone app tokens: only the SHA-256 of the secret is kept.
    `CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      app TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      used_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS devices_user ON devices(user_id, app)`,
    `CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      actor TEXT,
      app TEXT,
      action TEXT NOT NULL,
      target TEXT,
      detail TEXT
    )`,
  ],
];

let ready = null; // per isolate

export async function ensureSchema(db) {
  if (ready) return ready;
  ready = (async () => {
    let version = 0;
    try {
      const row = await db.prepare(`SELECT value FROM meta WHERE key = 'schema'`).first();
      version = row ? Number(row.value) : 0;
    } catch { version = 0; }
    for (let i = version; i < MIGRATIONS.length; i++) {
      await db.batch([
        ...MIGRATIONS[i].map((sql) => db.prepare(sql)),
        db.prepare(`INSERT INTO meta (key, value) VALUES ('schema', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(String(i + 1)),
      ]);
    }
  })().catch((err) => { ready = null; throw err; });
  return ready;
}

export function resetSchemaCache() { ready = null; }
