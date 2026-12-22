// Leave-now alerts for trip bookings: 15 minutes before it's time to leave Home for a stop
// today or tomorrow (tripsfeed.js works out the leave-by time), Satchel sends a Howl alert,
// once per stop. The on/off switch and hours are in Howl (Settings › Watches), so Satchel
// asks Howl whether to look, and Howl never has to ask Satchel.
//
// No cron: the same Durable Object alarm as the webhooks (ChowClock). It looks every 10
// minutes inside the hours, and every 30 minutes when there is nothing to do.

import { parseJSON } from './db.js';
import { tripsFeed } from './tripsfeed.js';

const LEAD = 15 * 60e3;
const SOON = 10 * 60e3, IDLE = 30 * 60e3;
const SENT_KEEP = 3 * 86400e3;
const KEY = 'leave:sent'; // { [stop id]: when it was sent }

const clock = (iso, zone) => new Intl.DateTimeFormat('en-AU', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso)).replace(/\s/g, ' ');

// Sends what is due. -> when to look again.
export async function runLeaveAlerts(env, now = Date.now()) {
  if (!env.HOWL || !env.GOOGLE_MAPS_KEY) return now + IDLE;
  // Stops first: most days there are none, and then nothing else is asked.
  if (!(await tripsFeed(env, { now, leave: false })).soon.length) return now + IDLE;
  const watch = await env.HOWL.watching('trips');
  if (!watch.on || !watch.open) return now + IDLE;

  const { soon } = await tripsFeed(env, { now });
  const row = await env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(KEY).first();
  const before = parseJSON(row && row.value, {});
  const sent = Object.fromEntries(Object.entries(before).filter(([, at]) => now - at <= SENT_KEEP));
  for (const x of soon) {
    const by = Date.parse(x.leaveBy || '');
    if (!by || sent[x.id] || now < by - LEAD || now > Date.parse(x.at)) continue;
    const how = x.by === 'drive' ? 'driving' : 'by public transport';
    const r = await env.HOWL.send({
      app: 'Satchel', title: `Leave by ${clock(by, watch.tz)}: ${x.title}`,
      message: [`${x.minutes} min ${how} from home${x.place ? ` to ${x.place}` : ''}, for ${clock(x.at, watch.tz)}.`, x.tripName ? `Trip: ${x.tripName}` : null].filter(Boolean).join('\n'),
      priority: 1, url: x.url, url_title: 'Open in Satchel',
    });
    if (r && r.status === 1) sent[x.id] = now; // refused: tried again at the next look
  }
  if (JSON.stringify(sent) !== JSON.stringify(before)) {
    await env.DB.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(KEY, JSON.stringify(sent)).run();
  }
  return now + SOON;
}
