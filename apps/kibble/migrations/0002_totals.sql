-- Number of saves, kept by triggers, so the "full" check reads one row instead of
-- counting the table. The Worker runs the same statements itself when the totals row is
-- missing (TOTALS in src/routes/progress.js), so applying this by hand is optional.
CREATE TABLE IF NOT EXISTS totals (k TEXT PRIMARY KEY, n INTEGER NOT NULL);
INSERT OR IGNORE INTO totals (k, n) SELECT 'saves', COUNT(*) FROM saves;
CREATE TRIGGER IF NOT EXISTS saves_count_add AFTER INSERT ON saves BEGIN
  UPDATE totals SET n = n + 1 WHERE k = 'saves';
END;
CREATE TRIGGER IF NOT EXISTS saves_count_drop AFTER DELETE ON saves BEGIN
  UPDATE totals SET n = n - 1 WHERE k = 'saves';
END;
