// Storage and timing, kept apart from Flock so tests can run it on Node's SQLite.
import { problems, compare, OFFLINE_AFTER, MINUTE } from './rules.js';
import { IDLE_MS, MAX_DEVICES, SEEN_EVERY } from './devices.js';

const POINT_EVERY = 5 * MINUTE;
const KEEP_POINTS = 30 * 24 * 60 * MINUTE;
const KEEP_EVENTS = 365 * 24 * 60 * MINUTE;
const HOME = 'home';

export class Store {
  constructor(storage, notify, clock = Date.now) {
    this.storage = storage;
    this.sql = storage.sql;
    this.notify = notify;
    this.clock = clock;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS state (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS points (host TEXT, at INTEGER, cpu REAL, mem REAL, disk REAL, PRIMARY KEY (host, at)) WITHOUT ROWID`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS open (key TEXT PRIMARY KEY, since INTEGER, notified INTEGER, level TEXT, title TEXT, text TEXT, wait INTEGER) WITHOUT ROWID`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, at INTEGER, kind TEXT, title TEXT, text TEXT)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, name TEXT, hash TEXT NOT NULL, created INTEGER, seen INTEGER) WITHOUT ROWID`);
  }

  get(k) { const r = this.sql.exec('SELECT v FROM state WHERE k = ?', k).toArray()[0]; return r ? JSON.parse(r.v) : null; }
  set(k, v) { this.sql.exec('INSERT INTO state (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v)); }
  open() { return this.sql.exec('SELECT * FROM open').toArray(); }
  event(at, kind, title, text = '') { this.sql.exec('INSERT INTO events (at, kind, title, text) VALUES (?, ?, ?, ?)', at, kind, title, text); }

  save(r) {
    this.sql.exec(`INSERT INTO open (key, since, notified, level, title, text, wait) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (key) DO UPDATE SET since = excluded.since, notified = excluded.notified, level = excluded.level, title = excluded.title, text = excluded.text, wait = excluded.wait`,
      r.key, r.since, r.notified, r.level, r.title, r.text, r.wait);
  }

  // Tells the phone. Never throws: a problem that couldn't be sent stays unsent and is tried
  // again with the next report or alarm.
  async tell(title, text, level) {
    try {
      await this.notify({ app: 'Schnauzer', title, message: text, priority: level === 'high' ? 1 : 0, url: 'https://schnauzer.adrianlam.com/', url_title: 'Open Schnauzer' });
      return true;
    } catch (err) { console.error('alert not sent:', err.message); return false; }
  }

  async report(report) {
    const now = this.clock();
    // The timer first: whatever else fails, silence after this report is noticed.
    await this.storage.setAlarm(now + OFFLINE_AFTER);

    const rows = this.open();
    const home = rows.find((r) => r.key === HOME);
    const { next, raise, cleared } = compare(rows.filter((r) => r.key !== HOME), problems(report, new Set(rows.map((r) => r.key))), now);

    this.storage.transactionSync(() => {
      this.set('report', { at: now, report });
      const last = this.get('pointAt') || 0;
      if (now - last >= POINT_EVERY - MINUTE / 2) {
        for (const h of report.hosts) {
          if (!h.stats) continue;
          const disk = Math.max(-1, ...h.stats.disks.map((d) => d.percent ?? -1));
          this.sql.exec('INSERT OR REPLACE INTO points (host, at, cpu, mem, disk) VALUES (?, ?, ?, ?, ?)', h.name, now, h.stats.cpu, h.stats.mem, disk < 0 ? null : disk);
          this.sql.exec('DELETE FROM points WHERE host = ? AND at < ?', h.name, now - KEEP_POINTS);
        }
        this.set('pointAt', now);
        this.sql.exec('DELETE FROM events WHERE at < ?', now - KEEP_EVENTS);
      }
      const old = new Map(rows.map((r) => [r.key, r]));
      const keep = new Set(next.map((r) => r.key));
      for (const r of next) if (old.get(r.key)?.title !== r.title) this.save(r); // unchanged rows cost no writes
      for (const r of rows) if (r.key !== HOME && !keep.has(r.key)) this.sql.exec('DELETE FROM open WHERE key = ?', r.key);
      for (const r of cleared) this.event(now, 'cleared', `Fixed: ${r.title}`);
      if (home) {
        this.sql.exec('DELETE FROM open WHERE key = ?', HOME);
        this.event(now, 'cleared', 'Home is back online', `Offline for ${minutes(now - home.since)}.`);
      }
    });

    if (home?.notified) await this.tell('Home is back online', `Reports are arriving again after ${minutes(now - home.since)}.`, 'normal');
    for (const r of raise) await this.raise(r, now);
    for (const r of cleared) await this.tell(`Fixed: ${r.title}`, 'No longer a problem.', 'normal');
    return { ok: true };
  }

  async raise(r, now) {
    if (!(await this.tell(r.title, r.text, r.level))) return false;
    this.save({ ...r, notified: now });
    this.event(now, 'problem', r.title, r.text);
    return true;
  }

  // Fires when no report has arrived for OFFLINE_AFTER.
  async alarm() {
    const now = this.clock();
    const last = this.get('report')?.at;
    if (!last) return;
    if (now - last < OFFLINE_AFTER) { await this.storage.setAlarm(last + OFFLINE_AFTER); return; }
    let home = this.open().find((r) => r.key === HOME);
    if (!home) {
      home = { key: HOME, since: last, notified: 0, level: 'high', title: 'Home is offline', text: 'No report for 5 minutes. The NAS, the internet connection or the reporter is down.', wait: 0 };
      this.save(home);
    }
    if (!home.notified && !(await this.raise(home, now))) await this.storage.setAlarm(now + MINUTE);
  }

  status() {
    const now = this.clock();
    const latest = this.get('report');
    return {
      now, at: latest?.at ?? null, offline: latest ? now - latest.at >= OFFLINE_AFTER : null, report: latest?.report ?? null,
      problems: this.open().map(({ key, since, level, title, text, notified }) => ({ key, since, level, title, text, notified: Boolean(notified) })).sort((a, b) => b.since - a.since),
      events: this.sql.exec('SELECT at, kind, title, text FROM events ORDER BY id DESC LIMIT 50').toArray(),
    };
  }

  // ---------- Linked iPhones ----------

  devices() { return this.sql.exec('SELECT id, name, created, seen FROM devices ORDER BY created DESC').toArray(); }

  addDevice({ id, name, hash }) {
    if (this.devices().length >= MAX_DEVICES) return false;
    this.sql.exec('INSERT INTO devices (id, name, hash, created) VALUES (?, ?, ?, ?)', id, name, hash, this.clock());
    return true;
  }

  removeDevice(id) {
    const known = this.sql.exec('SELECT id FROM devices WHERE id = ?', id).toArray().length > 0;
    if (known) this.sql.exec('DELETE FROM devices WHERE id = ?', id);
    return known;
  }

  // The device a key belongs to, or null. At most MAX_DEVICES rows are read.
  device(hash) {
    const row = this.sql.exec('SELECT id, name, created, seen FROM devices WHERE hash = ?', hash).toArray()[0];
    if (!row) return null;
    const now = this.clock();
    if (now - (row.seen || row.created) > IDLE_MS) { this.removeDevice(row.id); return null; }
    if (!row.seen || now - row.seen > SEEN_EVERY) this.sql.exec('UPDATE devices SET seen = ? WHERE id = ?', now, row.id);
    return { id: row.id, name: row.name };
  }

  // At most about 300 points, whatever the period.
  history(host, hours) {
    const from = this.clock() - hours * 60 * MINUTE;
    const step = Math.max(POINT_EVERY, Math.ceil((hours * 60 * MINUTE) / 300));
    const points = this.sql.exec(`SELECT MIN(at) AS at, ROUND(AVG(cpu), 1) AS cpu, ROUND(AVG(mem), 1) AS mem, MAX(disk) AS disk
      FROM points WHERE host = ? AND at >= ? GROUP BY CAST(at / ? AS INTEGER) ORDER BY at`, host, from, step).toArray();
    return { host, hours, points };
  }
}

export function minutes(ms) {
  const m = Math.max(1, Math.round(ms / MINUTE));
  if (m < 120) return `${m} minute${m === 1 ? '' : 's'}`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} hours` : `${Math.round(h / 24)} days`;
}
