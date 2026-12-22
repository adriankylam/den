-- Kibble "Sync across devices": one encrypted save per sync code.
-- id_hash is SHA-256 of the id the browser derives from the code; the code,
-- the id and the decryption key are never stored. See src/routes/progress.js.
CREATE TABLE IF NOT EXISTS saves (
  id_hash TEXT PRIMARY KEY,
  rev INTEGER NOT NULL,
  iv TEXT NOT NULL,
  ct TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS saves_updated_at ON saves (updated_at);
