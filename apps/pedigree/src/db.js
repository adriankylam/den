// D1 schema and migrations. The Worker applies them itself on first use (one cheap read per
// isolate after that), so a deploy never needs a separate migration step.
// Rules: only add numbered migrations at the end, never edit an old one, and keep each one
// backward compatible (add columns/tables; don't drop what running code reads).
//
// Read budget (the D1 free read limit is shared by every app on the account):
//   - Every query reads through an index; no COUNT(*) or scans per request.
//   - Record totals live on the trees row, kept by triggers.
//   - Browsers keep a copy of the tree and sync "changed since", so a normal load reads only
//     changed rows. The privacy graph (who is living, who links to whom) is kept in R2 and
//     patched on each change, so it is not rebuilt from every row.

export const MIGRATIONS = [
  // 1: first version
  [
    `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)`,
    // One row per family tree. settings: JSON (privacy defaults, see src/privacy.js).
    // rev counts changes to records; seq hands out new record ids.
    `CREATE TABLE IF NOT EXISTS trees (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, settings TEXT NOT NULL DEFAULT '{}',
      rev INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL DEFAULT 0, epoch INTEGER NOT NULL DEFAULT 0,
      people INTEGER NOT NULL DEFAULT 0, families INTEGER NOT NULL DEFAULT 0, records INTEGER NOT NULL DEFAULT 0,
      media_bytes INTEGER NOT NULL DEFAULT 0, home TEXT,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
    // One row per GEDCOM record, kept as its own text. The other columns are read from it
    // (src/records.js) for the privacy graph: by = birth year, ey = earliest event year,
    // refs = every record it points to, fam = "husb wife child child" for families.
    `CREATE TABLE IF NOT EXISTS records (
      tree TEXT NOT NULL, xref TEXT NOT NULL, type TEXT NOT NULL, gedcom TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '', sex TEXT, by INTEGER, ey INTEGER, dead INTEGER NOT NULL DEFAULT 0,
      resn TEXT NOT NULL DEFAULT '', refs TEXT NOT NULL DEFAULT '', fam TEXT,
      rev INTEGER NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT,
      PRIMARY KEY (tree, xref))`,
    `CREATE INDEX IF NOT EXISTS records_rev ON records(tree, rev)`,
    `CREATE TRIGGER IF NOT EXISTS records_ai AFTER INSERT ON records BEGIN
      UPDATE trees SET records = records + 1, people = people + (new.type = 'INDI'), families = families + (new.type = 'FAM') WHERE id = new.tree; END`,
    `CREATE TRIGGER IF NOT EXISTS records_ad AFTER DELETE ON records BEGIN
      UPDATE trees SET records = records - 1, people = people - (old.type = 'INDI'), families = families - (old.type = 'FAM') WHERE id = old.tree; END`,
    // Records deleted, so other browsers drop them on their next sync.
    `CREATE TABLE IF NOT EXISTS gone (tree TEXT NOT NULL, xref TEXT NOT NULL, rev INTEGER NOT NULL, PRIMARY KEY (tree, xref))`,
    `CREATE INDEX IF NOT EXISTS gone_rev ON gone(tree, rev)`,
    // Who may sign in and their roles live in Collar (packages/kit/collar.js). Here: each person's
    // own settings (display name, notification choices), made on first sign-in.
    `CREATE TABLE IF NOT EXISTS users (
      email TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', prefs TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL, last_seen INTEGER)`,
    // Pedigree's own extras for a person in a tree (their role is in Collar): person = their
    // own record in the tree; steps = how far from them they may see living relatives
    // (0 = no limit); trusted = an editor whose changes go live without review.
    `CREATE TABLE IF NOT EXISTS members (
      tree TEXT NOT NULL, email TEXT NOT NULL, person TEXT,
      steps INTEGER NOT NULL DEFAULT 0, trusted INTEGER NOT NULL DEFAULT 0,
      added_by TEXT, added_at INTEGER NOT NULL, PRIMARY KEY (tree, email))`,
    `CREATE INDEX IF NOT EXISTS members_email ON members(email)`,
    // Every change, grouped in sets (adding a child changes the family and adds a person).
    // status: pending (waiting for review), accepted, rejected, undone.
    `CREATE TABLE IF NOT EXISTS changesets (
      id INTEGER PRIMARY KEY, tree TEXT NOT NULL, status TEXT NOT NULL, author TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL,
      reviewer TEXT, reviewed_at INTEGER, reason TEXT, undo_of INTEGER)`,
    `CREATE INDEX IF NOT EXISTS changesets_tree ON changesets(tree, id)`,
    `CREATE INDEX IF NOT EXISTS changesets_pending ON changesets(tree, status) WHERE status = 'pending'`,
    `CREATE INDEX IF NOT EXISTS changesets_author ON changesets(author, id)`,
    // old/new: the record's text before and after (null = didn't exist / deleted).
    `CREATE TABLE IF NOT EXISTS changes (
      id INTEGER PRIMARY KEY, set_id INTEGER NOT NULL, tree TEXT NOT NULL, xref TEXT NOT NULL,
      type TEXT NOT NULL, old TEXT, new TEXT, base_rev INTEGER)`,
    `CREATE INDEX IF NOT EXISTS changes_set ON changes(set_id)`,
    `CREATE INDEX IF NOT EXISTS changes_xref ON changes(tree, xref, id)`,
    // Comments on a person, family, picture or source.
    `CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY, tree TEXT NOT NULL, xref TEXT NOT NULL, author TEXT NOT NULL,
      body TEXT NOT NULL, at INTEGER NOT NULL, edited_at INTEGER, deleted INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX IF NOT EXISTS comments_xref ON comments(tree, xref, id)`,
    `CREATE INDEX IF NOT EXISTS comments_tree ON comments(tree, id)`,
    // Notifications shown in the app (and sent by push where someone turned that on).
    `CREATE TABLE IF NOT EXISTS notes_in (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL, tree TEXT, kind TEXT NOT NULL, xref TEXT,
      ref INTEGER, text TEXT NOT NULL, at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX IF NOT EXISTS notes_in_email ON notes_in(email, id)`,
    // Web Push subscriptions (browsers and Home Screen apps), one per device.
    `CREATE TABLE IF NOT EXISTS push_subs (
      endpoint TEXT PRIMARY KEY, email TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS push_subs_email ON push_subs(email)`,
    // Pictures and documents (bytes in R2 under m/<tree>/<key>), linked to an OBJE record.
    `CREATE TABLE IF NOT EXISTS media (
      tree TEXT NOT NULL, key TEXT NOT NULL, path TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL,
      thumb INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, created_by TEXT,
      PRIMARY KEY (tree, key))`,
    `CREATE UNIQUE INDEX IF NOT EXISTS media_path ON media(tree, path)`,
    `CREATE TRIGGER IF NOT EXISTS media_ai AFTER INSERT ON media BEGIN
      UPDATE trees SET media_bytes = media_bytes + new.size WHERE id = new.tree; END`,
    `CREATE TRIGGER IF NOT EXISTS media_ad AFTER DELETE ON media BEGIN
      UPDATE trees SET media_bytes = media_bytes - old.size WHERE id = old.tree; END`,
    `CREATE TRIGGER IF NOT EXISTS media_au AFTER UPDATE OF size ON media BEGIN
      UPDATE trees SET media_bytes = media_bytes - old.size + new.size WHERE id = new.tree; END`,
    `INSERT OR IGNORE INTO meta (key, value) VALUES ('installed_at', CAST(strftime('%s', 'now') AS INTEGER) * 1000)`,
  ],
  // 2: webtrees-style extras (src/extras.js)
  [
    // News, FAQ, stories (xref) and text blocks belong to the tree (owner ''); journals to one person.
    `CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY, tree TEXT NOT NULL, kind TEXT NOT NULL, owner TEXT NOT NULL DEFAULT '', xref TEXT,
      title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, author TEXT NOT NULL, at INTEGER NOT NULL,
      edited_at INTEGER, pinned INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX IF NOT EXISTS posts_tree ON posts(tree, kind, owner, id)`,
    `CREATE INDEX IF NOT EXISTS posts_xref ON posts(tree, kind, xref) WHERE xref IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS posts_owner ON posts(owner, tree, kind, id) WHERE owner <> ''`,
    // Favourites: the tree's (owner '') and each person's own. A record id or a link, never a name.
    `CREATE TABLE IF NOT EXISTS favs (
      id INTEGER PRIMARY KEY, tree TEXT NOT NULL, owner TEXT NOT NULL DEFAULT '', xref TEXT, url TEXT,
      title TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS favs_tree ON favs(tree, owner, id)`,
    // Messages between people in a tree. Each side can delete their copy.
    `CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY, tree TEXT, sender TEXT NOT NULL, recipient TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL, at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0,
      gone_sender INTEGER NOT NULL DEFAULT 0, gone_recipient INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX IF NOT EXISTS messages_to ON messages(recipient, id)`,
    `CREATE INDEX IF NOT EXISTS messages_from ON messages(sender, id)`,
    // Saved map points for place names (webtrees "locations"), as well as any MAP in the records.
    `CREATE TABLE IF NOT EXISTS places (
      tree TEXT NOT NULL, place TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, updated_at INTEGER NOT NULL,
      PRIMARY KEY (tree, place))`,
  ],
  // 3: "Download my data" in My account looks things up by person.
  [
    `CREATE INDEX IF NOT EXISTS comments_author ON comments(author, id)`,
    `CREATE INDEX IF NOT EXISTS favs_owner ON favs(owner, id) WHERE owner <> ''`,
  ],
];

let ready = null;
export function resetSchemaCache() { ready = null; }

export async function ensureSchema(db) {
  if (!db) throw new Error('The DB binding is missing');
  if (!ready) {
    ready = (async () => {
      let version = 0;
      try {
        const row = await db.prepare(`SELECT value FROM meta WHERE key = 'schema'`).first();
        version = row ? Number(row.value) : 0;
      } catch { version = 0; }
      for (let i = version; i < MIGRATIONS.length; i++) {
        const stmts = MIGRATIONS[i].map((sql) => db.prepare(sql));
        stmts.push(db.prepare(`INSERT INTO meta (key, value) VALUES ('schema', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(String(i + 1)));
        await db.batch(stmts);
      }
    })().catch((err) => { ready = null; throw err; });
  }
  return ready;
}
