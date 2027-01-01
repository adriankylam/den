// The calendar's reminder clock: one Durable Object (CAL_CLOCK) with one alarm set for the
// next event reminder (events.next_remind_at). Saving an event "kicks" it to look again. When
// the alarm rings it sends what is due to Adrian's phone through Howl (HOWL_SEND) and to his
// browsers (src/push.js), then moves each event on to its next reminder. No cron, no polling.
// Kept apart from the task reminder clock, which lives in the dogear-tasks Worker.
import { sendToAll } from './push.js';
import { occurrences, nextReminder, zoned, localDay } from './calrules.js';
import { addDays } from './holidays.js';
import { readFollow } from './calfollow.js';

const STALE_MS = 6 * 3600e3; // more than 6 hours late (the Worker was down): skipped
const ORIGIN = 'https://dogear.adrianlam.com';

// "In 30 min, at 17:00", "Tomorrow, all day", "Sat 9 Jan, 9:00" for the occurrence a reminder
// at `at` belongs to.
export function reminderText(ev, at) {
  const from = localDay(at);
  for (const d of occurrences(ev, from, addDays(from, 30))) {
    const start = zoned(d, ev.all_day ? '09:00' : ev.start_time);
    if (start < at - 60e3) continue;
    const mins = Math.round((start - at) / 60e3);
    const when = ev.all_day ? 'all day' : ev.start_time;
    if (d === from) {
      if (ev.all_day) return 'Today, all day';
      if (mins <= 0) return `Now, ${when}`;
      return mins < 120 ? `In ${mins} min, at ${when}` : `Today at ${when}`;
    }
    if (d === addDays(from, 1)) return `Tomorrow, ${when}`;
    const label = new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${d}T12:00:00Z`));
    return `${label}, ${when}`;
  }
  return ev.all_day ? 'All day' : `At ${ev.start_time}`;
}

export class CalendarClock {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(req) {
    // The instance named 'follow' only reads other calendars' links (src/calfollow.js).
    const u = new URL((req && req.url) || req || 'https://clock/kick');
    if (u.pathname === '/follow') return Response.json(await readFollow(this.env, u.searchParams.get('id')));
    await this.schedule();
    return new Response('ok');
  }

  async schedule(now = Date.now()) {
    const row = await this.env.DB.prepare('SELECT MIN(next_remind_at) AS t FROM events WHERE next_remind_at IS NOT NULL').first();
    if (!row || row.t == null) { await this.state.storage.deleteAlarm(); return null; }
    const at = Math.max(row.t, now + 1000);
    await this.state.storage.setAlarm(at);
    return at;
  }

  async alarm(now = Date.now()) {
    const { results } = await this.env.DB.prepare(`SELECT * FROM events WHERE next_remind_at IS NOT NULL AND next_remind_at <= ?
      ORDER BY next_remind_at LIMIT 20`).bind(now + 5000).all();
    for (const ev of results) {
      if (now - ev.next_remind_at <= STALE_MS) await this.send(ev, ev.next_remind_at);
      const next = nextReminder(ev, Math.max(now, ev.next_remind_at));
      await this.env.DB.prepare('UPDATE events SET next_remind_at = ? WHERE id = ? AND next_remind_at = ?').bind(next, ev.id, ev.next_remind_at).run();
    }
    await this.schedule(now);
  }

  async send(ev, at) {
    const text = reminderText(ev, at);
    const message = [text, ev.place].filter(Boolean).join(' · ');
    const jobs = [];
    if (this.env.HOWL_SEND && typeof this.env.HOWL_SEND.send === 'function') {
      jobs.push(this.env.HOWL_SEND.send({ app: 'Calendar', title: ev.title, message, url: `${ORIGIN}/#/calendar`, url_title: 'Open the calendar' }));
    }
    jobs.push(sendToAll(this.env, { title: ev.title, body: message, url: '/#/calendar', tag: `event-${ev.id}` }));
    for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') console.error('calendar reminder', r.reason);
  }
}
