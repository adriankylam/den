import test from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, client } from './helpers.js';
import { clearCollarCache } from '../../../packages/kit/collar.js';
import { fakeCollar } from './fake-collar.js';
import { vicHolidays, termsBetween, easter, addDays } from '../src/holidays.js';
import { occurrences, nextReminder, zoned, cleanEvent } from '../src/calrules.js';
import { clearLayerCache, lastDay } from '../src/calendar.js';
import { CalendarClock, reminderText } from '../src/calclock.js';
import { icsFor } from '../src/calics.js';
import { MIGRATIONS } from '../src/db.js';

test('Victorian public holidays follow the rules (checked against business.vic.gov.au 2027)', () => {
  assert.equal(easter(2027), '2027-03-28');
  assert.equal(easter(2026), '2026-04-05');
  const h27 = Object.fromEntries(vicHolidays(2027).map((h) => [h.name, h.day]));
  assert.equal(h27["New Year's Day"], '2027-01-01');
  assert.equal(h27['Australia Day'], '2027-01-26');
  assert.equal(h27['Labour Day'], '2027-03-08');
  assert.equal(h27['Good Friday'], '2027-03-26');
  assert.equal(h27['Easter Monday'], '2027-03-29');
  assert.equal(h27['Anzac Day'], '2027-04-25');
  assert.equal(h27["King's Birthday"], '2027-06-14');
  assert.equal(h27['Melbourne Cup'], '2027-11-02');
  assert.equal(h27['Christmas Day (extra day)'], '2027-12-27');
  assert.equal(h27['Boxing Day (extra day)'], '2027-12-28');
  assert.equal(h27['Friday before the AFL Grand Final (expected)'], '2027-09-24');
  const h26 = vicHolidays(2026).map((h) => `${h.day} ${h.name}`);
  assert.ok(h26.includes('2026-12-28 Boxing Day (extra day)'));
  assert.ok(h26.includes('2026-09-25 Friday before the AFL Grand Final'));
  assert.deepEqual(termsBetween('2027-01-01', '2027-04-30').map((t) => [t.term, t.start, t.end]), [[1, '2027-01-27', '2027-03-25'], [2, '2027-04-12', '2027-06-25']]);
});

test('repeats: weekly, monthly on the 31st, yearly on 29 Feb, until, count, skipped days', () => {
  const ev = (o) => ({ start_day: '2027-01-09', end_day: '2027-01-09', ...o });
  assert.deepEqual(occurrences(ev({ repeat: { freq: 'weekly', interval: 1, days: [6], until: '2027-01-30' } }), '2027-01-01', '2027-02-28'),
    ['2027-01-09', '2027-01-16', '2027-01-23', '2027-01-30']);
  assert.deepEqual(occurrences(ev({ repeat: { freq: 'weekly', interval: 2, days: [2, 4] }, skip: ['2027-01-21'] }), '2027-01-09', '2027-02-05'),
    ['2027-01-19', '2027-02-02', '2027-02-04']);
  // Every second week on Monday and Sunday: the same Monday-to-Sunday week.
  assert.deepEqual(occurrences(ev({ start_day: '2027-01-04', end_day: '2027-01-04', repeat: { freq: 'weekly', interval: 2, days: [0, 1], count: 4 } }), '2027-01-01', '2027-03-31'),
    ['2027-01-04', '2027-01-10', '2027-01-18', '2027-01-24']);
  assert.deepEqual(occurrences(ev({ start_day: '2027-01-31', end_day: '2027-01-31', repeat: { freq: 'monthly', interval: 1 } }), '2027-01-01', '2027-05-31'),
    ['2027-01-31', '2027-03-31', '2027-05-31']);
  assert.deepEqual(occurrences(ev({ start_day: '2024-02-29', end_day: '2024-02-29', repeat: { freq: 'yearly', interval: 1 } }), '2025-01-01', '2028-12-31'), ['2028-02-29']);
  assert.deepEqual(occurrences(ev({ repeat: { freq: 'daily', interval: 1, count: 3 } }), '2027-01-01', '2027-12-31'), ['2027-01-09', '2027-01-10', '2027-01-11']);
  // A three-day event that started before the range still shows.
  assert.deepEqual(occurrences({ start_day: '2027-01-30', end_day: '2027-02-01' }, '2027-02-01', '2027-02-28'), ['2027-01-30']);
  assert.equal(lastDay({ start_day: '2027-01-09', end_day: '2027-01-10', repeat: JSON.stringify({ freq: 'daily', interval: 1, count: 3 }) }), '2027-01-12');
  assert.equal(lastDay({ start_day: '2027-01-09', end_day: '2027-01-09', repeat: JSON.stringify({ freq: 'weekly', interval: 1, days: [6] }) }), '9999-12-31');
});

test('reminders: Melbourne time (daylight saving), next moment, readable text', () => {
  assert.equal(new Date(zoned('2027-01-09', '09:00')).toISOString(), '2027-01-08T22:00:00.000Z'); // AEDT
  assert.equal(new Date(zoned('2027-07-10', '09:00')).toISOString(), '2027-07-09T23:00:00.000Z'); // AEST
  const ev = { start_day: '2027-01-09', end_day: '2027-01-09', all_day: 0, start_time: '09:00', repeat: { freq: 'weekly', interval: 1, days: [6] }, reminders: [45, 1440] };
  const first = nextReminder(ev, Date.parse('2027-01-01T00:00:00Z'));
  assert.equal(new Date(first).toISOString(), '2027-01-07T22:00:00.000Z'); // a day before
  const second = nextReminder(ev, first);
  assert.equal(new Date(second).toISOString(), '2027-01-08T21:15:00.000Z'); // 45 min before
  assert.equal(reminderText(ev, second), 'In 45 min, at 09:00');
  assert.equal(reminderText(ev, first), 'Tomorrow, 09:00');
  assert.equal(cleanEvent({ title: 'x', start_day: '2027-02-30' }).err, 'start_day must be a date (YYYY-MM-DD)');
  assert.match(cleanEvent({ title: 'x', start_day: '2027-02-03', all_day: false }).err, /start_time/);
});

function fakeApps() {
  const calls = [];
  return {
    calls,
    CHOW: { async calendar(o) { calls.push(['trips', o]); return { ok: true, trips: [{ id: 't1', name: 'Sydney', place: 'Sydney', start: '2027-01-10', end: '2027-01-13', url: 'https://satchel.adrianlam.com/#/trips/t1' }, { id: 't2', name: 'Work trip', start: '2027-01-20', end: '2027-01-21' }], flights: [{ id: 'f1', trip: 't1', day: '2027-01-10', from: 'MEL', to: 'SYD', flight: 'QF 412', departs: '2027-01-10T09:00:00+11:00' }] }; } },
    PEDIGREE: {
      async birthdays(o) { calls.push(['bdays', o]); return { home: 'I1', people: [{ xref: 'I9', name: 'Emma Hartley', given: 'Emma', month: 1, day: 15, year: 2017, immediate: true, url: 'https://pedigree.adrianlam.com/#/t/x/x/I9' }] }; },
      async people(o) { return { people: [{ xref: 'I5', name: 'Joan Price', born: 1950 }] }; },
    },
    PAWS: { async fetch(req) { calls.push(['paws', new URL(req.url).pathname]); return Response.json({ parcels: [{ id: 3, name: 'Keyboard', status: 'in_transit', status_label: 'In transit', eta: '2027-01-12', url: 'https://paws.adrianlam.com/parcels/#p3' }, { id: 4, name: 'Old', status: 'delivered', eta: '2027-01-11' }] }); } },
  };
}

function setup(extra = {}) {
  clearCollarCache();
  clearLayerCache();
  const apps = fakeApps();
  const env = freshEnv({ COLLAR: fakeCollar(), CHOW: apps.CHOW, PEDIGREE: apps.PEDIGREE, PAWS: apps.PAWS, ...extra });
  const owner = client(env);
  const as = (email) => { const e = { ...env, DEV_EMAIL: undefined, DEV_MEMBER: email }; return (...a) => { clearCollarCache(); return client(e)(...a); }; };
  return { env, owner, as, apps };
}

test('calendars in a shared space: events with repeats, layers shared only where chosen, members see what they may', async () => {
  const { env, owner, as, apps } = setup();
  let r = await owner('GET', '/api/v1/calendar?from=2027-01-01&to=2027-01-31');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.calendars.map((c) => c.name), ['My calendar']);
  // Owner-only layers by default: trips, flights, birthdays (with age) and parcels on the way.
  const kinds = (items) => items.map((x) => `${x.kind}:${x.title}`);
  assert.ok(kinds(r.data.items).includes('trip:Sydney'));
  assert.ok(kinds(r.data.items).includes('flight:QF 412 MEL → SYD'));
  assert.equal(r.data.items.find((x) => x.kind === 'flight').start_time, '09:00');
  assert.ok(kinds(r.data.items).includes('birthday:Emma turns 10'));
  assert.ok(kinds(r.data.items).includes('parcel:Keyboard'));
  assert.ok(!kinds(r.data.items).includes('parcel:Old'));
  assert.ok(kinds(r.data.items).includes('holiday:Australia Day'));
  assert.ok(!r.data.items.some((x) => x.kind === 'term'));
  assert.equal(r.data.terms.length > 4, true);

  await owner('POST', '/api/v1/spaces', { id: 'sp-family01', name: 'Family' });
  r = await owner('POST', '/api/v1/calendar/calendars', { name: 'Family', color: 'blue', space_id: 'sp-family01' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const fam = r.data.calendar.id;
  r = await owner('POST', '/api/v1/calendar/events', { calendar_id: fam, title: 'Swimming', all_day: false, start_day: '2027-01-09', end_day: '2027-01-09', start_time: '09:00', end_time: '09:45', place: 'Fairfield Pool', people: ['Sam', 'Mia'], repeat: { freq: 'weekly', days: [6], until: '2027-03-25' }, reminders: [45] });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const swim = r.data.event.id;
  assert.deepEqual(r.data.event.reminders, [45]);
  const row = await env.DB.prepare('SELECT next_remind_at, last_day FROM events WHERE id = ?').bind(swim).first();
  assert.equal(row.last_day, '2027-03-25');
  assert.ok(row.next_remind_at > 0);

  // Trips and birthdays go on the Family calendar; trips only the chosen one; birthdays without years for others.
  r = await owner('PUT', '/api/v1/calendar/settings', { trips: { calendar: fam, all: false, ids: ['t1'] }, birthdays: { calendar: fam, include: ['I5'], exclude: ['bad xref!'] } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.settings.birthdays.include, ['I5']);
  assert.deepEqual(r.data.settings.birthdays.exclude, []);
  r = await owner('PUT', '/api/v1/calendar/settings', { trips: { calendar: 'cal-nope00000' } });
  assert.equal(r.status, 400);

  // Sam is invited to Family as a viewer.
  await owner('POST', '/api/v1/spaces/sp-family01/members', { email: 'sam@example.com', name: 'Sam', role: 'viewer' });
  const sam = as('sam@example.com');
  r = await sam('GET', '/api/v1/calendar?from=2027-01-01&to=2027-01-31');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.calendars.map((c) => [c.name, c.role]).sort(), [['Family', 'viewer'], ['My calendar', 'owner']]);
  const samKinds = kinds(r.data.items);
  assert.ok(samKinds.includes('event:Swimming'));
  assert.equal(r.data.items.filter((x) => x.title === 'Swimming').length, 4);
  assert.deepEqual(r.data.items.find((x) => x.title === 'Swimming').reminders, []); // not theirs
  assert.ok(samKinds.includes('trip:Sydney'));
  assert.ok(!samKinds.includes('trip:Work trip'));
  assert.ok(samKinds.includes("birthday:Emma's birthday"));
  assert.equal(r.data.items.find((x) => x.kind === 'birthday').url, null);
  assert.ok(!samKinds.some((k) => k.startsWith('parcel:')));
  assert.equal(r.data.settings, undefined);
  // A viewer can't add to Family, or change the owner's settings, but has their own calendar.
  r = await sam('POST', '/api/v1/calendar/events', { calendar_id: fam, title: 'Nope', start_day: '2027-01-05' });
  assert.equal(r.status, 403);
  r = await sam('PUT', '/api/v1/calendar/settings', { parcels: { on: false } });
  assert.equal(r.status, 403);
  const samCal = (await sam('GET', '/api/v1/calendar?from=2027-01-01&to=2027-01-02')).data.calendars.find((c) => c.name === 'My calendar').id;
  r = await sam('POST', '/api/v1/calendar/events', { calendar_id: samCal, title: 'Sam dentist', start_day: '2027-01-05', reminders: [60] });
  assert.equal(r.status, 201);
  assert.deepEqual(r.data.event.reminders, []); // reminders reach Adrian's devices only, so none for members
  r = await owner('GET', '/api/v1/calendar?from=2027-01-01&to=2027-01-31');
  assert.ok(!kinds(r.data.items).includes('event:Sam dentist'));

  // Each person's own view: hide a layer, turn terms on.
  r = await sam('PUT', '/api/v1/calendar/prefs', { hidden: ['layer:birthdays'], terms: true });
  assert.equal(r.status, 200);
  r = await sam('GET', '/api/v1/calendar?from=2027-01-01&to=2027-01-31');
  assert.ok(!r.data.items.some((x) => x.kind === 'birthday'));
  assert.ok(kinds(r.data.items).includes('term:Term 1 starts'));

  // Range limits.
  r = await owner('GET', '/api/v1/calendar?from=2027-01-01&to=2027-12-31');
  assert.equal(r.status, 400);
  assert.ok(apps.calls.some(([k]) => k === 'bdays'));
});

test('changing one day, this-and-following, and deleting occurrences', async () => {
  const { owner } = setup();
  const cal = (await owner('GET', '/api/v1/calendar?from=2027-01-01&to=2027-01-02')).data.calendars[0].id;
  const swim = (await owner('POST', '/api/v1/calendar/events', { calendar_id: cal, title: 'Swim', start_day: '2027-01-02', repeat: { freq: 'weekly', days: [6] } })).data.event.id;
  const titles = async () => (await owner('GET', '/api/v1/calendar?from=2027-01-01&to=2027-01-31')).data.items.filter((x) => x.kind === 'event').map((x) => `${x.day} ${x.title}`);
  let r = await owner('PATCH', `/api/v1/calendar/events/${swim}`, { day: '2027-01-09', scope: 'one', title: 'Swim (pool closed?)' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(await titles(), ['2027-01-02 Swim', '2027-01-09 Swim (pool closed?)', '2027-01-16 Swim', '2027-01-23 Swim', '2027-01-30 Swim']);
  r = await owner('PATCH', `/api/v1/calendar/events/${swim}`, { day: '2027-01-23', scope: 'following', title: 'Swim lessons' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(await titles(), ['2027-01-02 Swim', '2027-01-09 Swim (pool closed?)', '2027-01-16 Swim', '2027-01-23 Swim lessons', '2027-01-30 Swim lessons']);
  r = await owner('DELETE', `/api/v1/calendar/events/${swim}?day=2027-01-16&scope=one`);
  assert.equal(r.status, 200);
  assert.deepEqual(await titles(), ['2027-01-02 Swim', '2027-01-09 Swim (pool closed?)', '2027-01-23 Swim lessons', '2027-01-30 Swim lessons']);
  r = await owner('DELETE', `/api/v1/calendar/events/${swim}`);
  assert.deepEqual(await titles(), ['2027-01-09 Swim (pool closed?)', '2027-01-23 Swim lessons', '2027-01-30 Swim lessons']);
  r = await owner('DELETE', `/api/v1/calendar/calendars/${cal}`);
  assert.equal(r.status, 409); // the last private calendar stays
});

test('subscribe links: one per app, work without sign-in, each reset on its own', async () => {
  const { owner, env } = setup();
  const cal = (await owner('GET', '/api/v1/calendar?from=2027-01-01&to=2027-01-02')).data.calendars[0].id;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date());
  await owner('POST', '/api/v1/calendar/events', { calendar_id: cal, title: 'Dinner, with Nana; bring dessert', all_day: false, start_day: today, start_time: '19:00', end_time: '21:00' });
  assert.equal((await owner('POST', '/api/v1/calendar/links', {})).status, 400);
  const other = new URL((await owner('POST', '/api/v1/calendar/links', { name: 'Tesserae' })).data.url).pathname;
  let r = await owner('POST', '/api/v1/calendar/links', { name: 'Home Assistant' });
  const { id } = r.data.link;
  assert.equal(r.status, 201);
  const url = new URL(r.data.url);
  assert.match(url.pathname, /^\/cal\/dgc_[A-Za-z0-9]{40}\.ics$/);
  const get = (path) => client({ ...env, DEV_EMAIL: undefined })('GET', path);
  r = await get(url.pathname);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/calendar/);
  assert.match(r.data, /SUMMARY:Dinner\\, with Nana\\; bring dessert/);
  assert.match(r.data, /BEGIN:VCALENDAR[\s\S]*END:VCALENDAR\r\n$/);
  r = await owner('POST', `/api/v1/calendar/links/${id}/reset`);
  const fresh = new URL(r.data.url).pathname;
  assert.equal((await get(url.pathname)).status, 404);
  assert.equal((await get(fresh)).status, 200);
  assert.equal((await get(other)).status, 200); // the other app's link is untouched
  await owner('PATCH', `/api/v1/calendar/links/${id}`, { name: 'HA' });
  r = await owner('GET', '/api/v1/calendar/links');
  assert.deepEqual(r.data.links.map((l) => [l.name, l.used_at > 0]), [['Tesserae', true], ['HA', true]]);
  assert.ok(!JSON.stringify(r.data).includes('dgc_'));
  await owner('DELETE', `/api/v1/calendar/links/${id}`);
  assert.equal((await get(fresh)).status, 404);
  assert.equal((await get(other)).status, 200);
  assert.equal((await owner('POST', `/api/v1/calendar/links/${id}/reset`)).status, 404);
  r = await get('/cal/nope.ics');
  assert.equal(r.status, 404);
  const ics = icsFor([{ id: 'x', title: 'A'.repeat(200), day: '2027-01-02', end: '2027-01-03', all_day: true }]);
  assert.ok(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75));
  assert.match(ics, /DTEND;VALUE=DATE:20270104/);
});

test('the single link from before keeps working, and is only its own person\'s', async () => {
  const { env, owner } = setup();
  const token = `dgc_${'a'.repeat(40)}`;
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  // A database from before migration 15, with one link.
  for (const sql of MIGRATIONS.slice(0, 14).flat()) await env.DB.prepare(sql).run();
  await env.DB.prepare(`INSERT INTO meta (key, value) VALUES ('schema', '14') ON CONFLICT(key) DO UPDATE SET value = '14'`).run();
  await env.DB.prepare(`INSERT INTO cal_feeds (user_id, email, token_hash, created_at) VALUES ('owner', NULL, ?, 5), ('u2', 'x@example.com', 'h2', 6)`).bind(hash).run();
  assert.equal((await client({ ...env, DEV_EMAIL: undefined })('GET', `/cal/${token}.ics`)).status, 200);
  const { links } = (await owner('GET', '/api/v1/calendar/links')).data;
  assert.deepEqual(links.map((l) => [l.id, l.name]), [['first-owner', 'First link']]);
  assert.equal((await owner('DELETE', '/api/v1/calendar/links/first-u2')).status, 404);
});

test('reminder clock: sends through Howl and moves on to the next one', async () => {
  const sent = [];
  const { env, owner } = setup({ HOWL_SEND: { async send(a) { sent.push(a); return { status: 1 }; } } });
  const cal = (await owner('GET', '/api/v1/calendar?from=2027-01-01&to=2027-01-02')).data.calendars[0].id;
  const start = addDays(new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date()), 14);
  const r = await owner('POST', '/api/v1/calendar/events', { calendar_id: cal, title: 'Bins out', all_day: false, start_day: start, start_time: '19:00', place: 'Kerb', repeat: { freq: 'weekly' }, reminders: [30] });
  const id = r.data.event.id;
  const first = (await env.DB.prepare('SELECT next_remind_at FROM events WHERE id = ?').bind(id).first()).next_remind_at;
  assert.equal(new Date(first).toISOString(), new Date(zoned(start, '18:30')).toISOString());
  let alarm = null;
  const clock = new CalendarClock({ storage: { setAlarm: async (t) => { alarm = t; }, deleteAlarm: async () => { alarm = null; }, get: async () => null, put: async () => {} } }, env);
  await clock.schedule(first - 3600e3);
  assert.equal(alarm, first);
  await clock.alarm(first);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].title, 'Bins out');
  assert.equal(sent[0].message, 'In 30 min, at 19:00 · Kerb');
  const next = (await env.DB.prepare('SELECT next_remind_at FROM events WHERE id = ?').bind(id).first()).next_remind_at;
  assert.equal(next, zoned(addDays(start, 7), '18:30')); // a week later (daylight saving included)
  assert.equal(alarm, next);
});

test('week ahead: the Home card and the dashboard copy in HOME KV', async () => {
  const kv = new Map();
  const { owner } = setup({ HOME: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } } });
  const cal = (await owner('GET', '/api/v1/calendar?from=2027-01-01&to=2027-01-02')).data.calendars[0].id;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date());
  await owner('POST', '/api/v1/calendar/events', { calendar_id: cal, title: 'Carols', all_day: false, start_day: today, start_time: '18:30' });
  const r = await owner('GET', '/api/v1/calendar/week');
  assert.equal(r.status, 200);
  assert.equal(r.data.today, today);
  assert.ok(r.data.days[0].items.some((x) => x.title === 'Carols' && x.start_time === '18:30'));
  const copy = JSON.parse(kv.get('cal:week'));
  assert.equal(copy.today, today);
  assert.ok(copy.updated);
});

test('"this and the ones after" on a repeat with a number of times keeps the total', async () => {
  const call = client(freshEnv());
  const calendar_id = (await call('GET', '/api/v1/calendar')).data.calendars[0].id;
  const repeat = { freq: 'weekly', interval: 2, count: 5 };
  const { event } = (await call('POST', '/api/v1/calendar/events', { calendar_id, title: 'Bins', start_day: '2027-01-06', repeat })).data;
  const r = await call('PATCH', `/api/v1/calendar/events/${event.id}`, { title: 'Recycling', day: '2027-02-03', scope: 'following', repeat });
  assert.equal(r.status, 200);
  const items = (await call('GET', '/api/v1/calendar?from=2027-01-01&to=2027-04-30')).data.items.filter((x) => x.kind === 'event');
  assert.deepEqual(items.map((x) => `${x.title} ${x.day}`), ['Bins 2027-01-06', 'Bins 2027-01-20', 'Recycling 2027-02-03', 'Recycling 2027-02-17', 'Recycling 2027-03-03']);
});
