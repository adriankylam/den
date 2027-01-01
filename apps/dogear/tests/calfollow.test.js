import test from 'node:test';
import assert from 'node:assert/strict';
import { freshEnv, client } from './helpers.js';
import { handle } from '../src/worker.js';
import { addDays } from '../src/holidays.js';
import { localDay } from '../src/calrules.js';
import { cleanLink } from '../src/calfollow.js';
import { CalendarClock } from '../src/calclock.js';
import { readIcs, spreadIcs, importIcs } from '../public/assets/icsread.js';

const cal = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:School\\, Fairfield', ...events.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR', ''].join('\r\n');
const MEL = ';TZID=Australia/Melbourne:';
const days = (text, from, to) => spreadIcs(readIcs(text).events, from, to).items.map((x) => `${x.title} ${x.start_day}${x.start_time ? ` ${x.start_time}` : ''}`);

// The expected days below were checked with Python's recurring-ical-events.
test('reads .ics files: repeats, moved and skipped days, time zones, folded lines', () => {
  const swim = cal(
    ['UID:a', `DTSTART${MEL}20261007T183000`, `DTEND${MEL}20261007T193000`, 'RRULE:FREQ=WEEKLY;BYDAY=WE;UNTIL=20261104T123000Z', `EXDATE${MEL}20261014T183000`, 'SUMMARY:Swim', 'BEGIN:VALARM', 'SUMMARY:No', 'END:VALARM'],
    ['UID:a', `RECURRENCE-ID${MEL}20261021T183000`, `DTSTART${MEL}20261022T200000`, 'SUMMARY:Swim moved'],
    ['UID:a', `RECURRENCE-ID${MEL}20261028T183000`, `DTSTART${MEL}20261028T183000`, 'STATUS:CANCELLED', 'SUMMARY:Swim']);
  assert.deepEqual(days(swim, '2026-10-01', '2026-12-31'), ['Swim 2026-10-07 18:30', 'Swim moved 2026-10-22 20:00', 'Swim 2026-11-04 18:30']);
  assert.deepEqual(days(cal(['UID:b', 'DTSTART;VALUE=DATE:20261103', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1TU', 'SUMMARY:Cup']), '2026-01-01', '2028-12-31'), ['Cup 2026-11-03', 'Cup 2027-11-02', 'Cup 2028-11-07']);
  // New York, across both places' daylight saving; Outlook's zone names; UTC.
  assert.deepEqual(days(cal(['UID:c', 'DTSTART;TZID=America/New_York:20260930T090000', 'DURATION:PT1H30M', 'RRULE:FREQ=MONTHLY;BYDAY=-1WE;COUNT=3', 'SUMMARY:Call']), '2026-01-01', '2027-12-31'), ['Call 2026-09-30 23:00', 'Call 2026-10-29 00:00', 'Call 2026-11-26 01:00']);
  assert.deepEqual(days(cal(['UID:d', 'DTSTART;TZID="AUS Eastern Standard Time":20270109T090000', 'SUMMARY:O'], ['UID:e', 'DTSTART:20270108T220000Z', 'SUMMARY:U']), '2027-01-01', '2027-01-31'), ['O 2027-01-09 09:00', 'U 2027-01-09 09:00']);
  const r = readIcs(cal(['UID:f', 'DTSTART;VALUE=DATE:20261230', 'DTEND;VALUE=DATE:20270105', 'SUMMARY:Camp\\, with a ver', ' y long name', 'DESCRIPTION:One\\nTwo']));
  assert.equal(r.name, 'School, Fairfield');
  const [camp] = spreadIcs(r.events, '2027-01-01', '2027-01-31').items;
  assert.deepEqual([camp.title, camp.notes, camp.start_day, camp.end_day, camp.all_day], ['Camp, with a very long name', 'One\nTwo', '2026-12-30', '2027-01-04', true]);
  assert.throws(() => readIcs('<html>'));
});

test('import keeps simple repeats as repeats and writes the others out', () => {
  const r = importIcs(readIcs(cal(
    ['UID:a', `DTSTART${MEL}20261007T183000`, 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=9', `EXDATE${MEL}20261014T183000`, 'SUMMARY:Swim'],
    ['UID:b', `DTSTART${MEL}20261030T160000`, 'RRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=3', 'SUMMARY:Drinks'])).events, '2026-10-01');
  assert.equal(r.spread, 1);
  assert.deepEqual(r.items.map((x) => [x.title, x.start_day, x.repeat ? { ...x.repeat } : null, x.skip || null]), [
    ['Swim', '2026-10-07', { freq: 'weekly', interval: 1, days: [1, 3], count: 9 }, ['2026-10-14']],
    ['Drinks', '2026-10-30', null, null], ['Drinks', '2026-11-27', null, null], ['Drinks', '2026-12-25', null, null]]);
});

test('importing: added once, undone, and only where the person may write', async () => {
  const env = freshEnv();
  const call = client(env);
  const calendar_id = (await call('GET', '/api/v1/calendar')).data.calendars[0].id;
  const events = importIcs(readIcs(cal(['UID:a', 'DTSTART;VALUE=DATE:20270109', 'RRULE:FREQ=WEEKLY', "SUMMARY:It's \"on\""], ['UID:b', `DTSTART${MEL}20270110T090000`, 'SUMMARY:One'])).events, '2027-01-01').items;
  const r = await call('POST', '/api/v1/calendar/import', { calendar_id, events: [...events, { key: 'bad', title: 'No day' }] });
  assert.equal(r.status, 200);
  assert.deepEqual([r.data.added.length, r.data.already, r.data.skipped], [2, 0, 1]);
  const again = await call('POST', '/api/v1/calendar/import', { calendar_id, events });
  assert.deepEqual([again.data.added.length, again.data.already], [0, 2]);
  const jan = (await call('GET', '/api/v1/calendar?from=2027-01-01&to=2027-01-31')).data.items.filter((x) => x.kind === 'event');
  assert.deepEqual(jan.map((x) => `${x.title} ${x.day} ${x.editable}`), ['It\'s "on" 2027-01-09 true', 'One 2027-01-10 true', 'It\'s "on" 2027-01-16 true', 'It\'s "on" 2027-01-23 true', 'It\'s "on" 2027-01-30 true']);
  assert.equal((await call('POST', '/api/v1/calendar/import', { calendar_id: 'cal-somebodyelse', events })).status, 404);
  assert.equal((await call('POST', '/api/v1/calendar/import', { calendar_id, events: Array(101).fill(events[0]) })).status, 400);
  assert.equal((await call('POST', '/api/v1/calendar/import/undo', { calendar_id, ids: r.data.added })).data.removed, 2);
});

test('links Dogear will not read', () => {
  assert.equal(cleanLink('webcal://p01-caldav.icloud.com/published/2/x').href, 'https://p01-caldav.icloud.com/published/2/x');
  for (const bad of ['', 'x', 'ftp://a.com/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://2130706433/', 'https://[::1]/x', 'https://nas.local/x', 'https://me:pw@a.com/x', 'https://dogear.adrianlam.com/cal/dgc_x.ics']) assert.throws(() => cleanLink(bad), undefined, bad);
});

test('following a calendar: read at once, kept private, refreshed when stale, in the subscribe links', async (t) => {
  const today = localDay(); const d = (n) => addDays(today, n).replace(/-/g, '');
  const secret = 'https://calendar.example.com/private-abc123/basic.ics';
  let answer = () => new Response(cal(['UID:a', `DTSTART;VALUE=DATE:${d(3)}`, 'SUMMARY:Sports day'], ['UID:b', `DTSTART${MEL}${d(4)}T090000`, `DTEND${MEL}${d(4)}T100000`, 'SUMMARY:Assembly']));
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (u) => { asked.push(u); return answer(u); });
  const env = freshEnv();
  const clock = new CalendarClock({}, env);
  env.CAL_CLOCK = { idFromName: (n) => n, get: (n) => ({ fetch: async (u, i) => (n === 'follow' ? clock.fetch(new Request(u, i)) : new Response('ok')) }) };
  const call = client(env);
  // Kept only if it can be read, and a redirect to somewhere private is refused.
  for (const [res, status, text] of [[() => new Response('<!DOCTYPE html>'), 422, /web page/], [() => new Response('', { status: 404 }), 422, /404/], [() => new Response(null, { status: 302, headers: { location: 'https://10.0.0.1/' } }), 422, /on the internet/]]) {
    const ok = answer; answer = res;
    const r = await call('POST', '/api/v1/calendar/follows', { url: secret });
    assert.equal(r.status, status); assert.match(JSON.stringify(r.data), text); assert.doesNotMatch(JSON.stringify(r.data), /abc123/);
    answer = ok;
  }
  const made = await call('POST', '/api/v1/calendar/follows', { url: secret.replace('https', 'webcal') });
  assert.equal(made.status, 201);
  assert.equal(made.data.follow.name, 'School, Fairfield');
  assert.equal(asked.at(-1), secret);
  const id = made.data.follow.id;
  const range = `/api/v1/calendar?from=${today}&to=${addDays(today, 10)}`;
  const titles = (r) => r.data.items.filter((x) => x.calendar_id === id).map((x) => `${x.title} ${x.day} ${x.start_time || ''}`.trim());
  let r = await call('GET', range);
  assert.deepEqual(titles(r), [`Sports day ${addDays(today, 3)}`, `Assembly ${addDays(today, 4)} 09:00`]);
  assert.equal(r.data.items.find((x) => x.calendar_id === id).editable, false);
  assert.equal(r.data.follows.length, 1);
  assert.doesNotMatch(JSON.stringify(r.data), /abc123/);
  // In another app's link.
  const link = (await call('POST', '/api/v1/calendar/links', { name: 'Tesserae' })).data.url;
  assert.match(await (await handle(new Request(link.replace('https://dogear.adrianlam.com', 'http://localhost')), env, {})).text(), /SUMMARY:Sports day/);
  // Stale: the old copy is shown now, the new one next time.
  const look = async () => { const jobs = []; await handle(new Request(`http://localhost${range}`, { headers: { 'x-dogear': '1' } }), env, { waitUntil: (p) => jobs.push(p) }); await Promise.all(jobs); };
  const n = asked.length;
  await look();
  assert.equal(asked.length, n); // fresh: not read again
  answer = () => new Response(cal(['UID:a', `DTSTART;VALUE=DATE:${d(5)}`, 'SUMMARY:Sports day']));
  await env.DB.prepare('UPDATE cal_follows SET checked_at = 1').run();
  await look();
  assert.equal(asked.length, n + 1);
  assert.deepEqual(titles(await call('GET', range)), [`Sports day ${addDays(today, 5)}`]);
  // A failed read keeps the last copy and says so.
  answer = () => new Response('', { status: 500 });
  assert.equal((await call('POST', `/api/v1/calendar/follows/${id}/refresh`, {})).status, 422);
  r = await call('GET', range);
  assert.equal(titles(r).length, 1);
  assert.match(r.data.follows[0].error, /500/);
  // Hidden, renamed, removed.
  await call('PUT', '/api/v1/calendar/prefs', { hidden: [id] });
  assert.deepEqual(titles(await call('GET', range)), []);
  assert.equal((await call('PATCH', `/api/v1/calendar/follows/${id}`, { name: 'School', color: 'red' })).data.follow.color, 'red');
  assert.equal((await call('DELETE', `/api/v1/calendar/follows/${id}`)).status, 200);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM cal_follow_months').first()).n, 0);
});
