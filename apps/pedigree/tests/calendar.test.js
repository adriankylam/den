import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PedigreeCalendar } from '../src/worker.js';
import { birthOf } from '../src/calendar.js';
import { freshEnv, sampleTree } from './helpers.js';

const cal = (env) => new PedigreeCalendar({ waitUntil: (p) => p }, env);

test('birthOf: only plain dates with a day and month', () => {
  assert.deepEqual(birthOf('0 @I1@ INDI\n1 BIRT\n2 DATE 15 AUG 1945'), { month: 8, day: 15, year: 1945 });
  assert.equal(birthOf('0 @I1@ INDI\n1 BIRT\n2 DATE ABT 1945'), null);
  assert.equal(birthOf('0 @I1@ INDI\n1 BIRT\n2 DATE AUG 1945'), null);
  assert.equal(birthOf('0 @I1@ INDI\n1 NAME A /B/'), null);
});

test('birthdays: immediate family of the home person, living only, plus picks, minus removals', async () => {
  const env = freshEnv();
  const tree = await sampleTree(env);
  await env.DB.prepare('UPDATE trees SET home = ? WHERE id = ?').bind('I6', tree).run();
  // Peter (I6), his wife Susan (I7, no birth date) and children Daniel (I8), Emma (I9).
  // His parents Thomas and Joan are dead, so they are left out.
  let r = await cal(env).birthdays({ immediate: true });
  assert.equal(r.home, 'I6');
  assert.deepEqual(r.people.map((p) => p.xref), ['I8', 'I6', 'I9']); // Feb, Aug, Oct
  assert.ok(r.people.every((p) => p.immediate));
  const emma = r.people.find((p) => p.xref === 'I9');
  assert.equal(emma.name, 'Emma Hartley');
  assert.deepEqual([emma.month, emma.day, emma.year], [10, 30, 1981]);
  assert.match(emma.url, /^https:\/\/pedigree\.adrianlam\.com\/#\/t\/.+\/x\/I9$/);

  r = await cal(env).birthdays({ immediate: true, exclude: ['I8'] });
  assert.deepEqual(r.people.map((p) => p.xref), ['I6', 'I9']);
  r = await cal(env).birthdays({ immediate: false, include: ['I9', 'I4', 'bad xref!'] }); // Alice is dead
  assert.deepEqual(r.people.map((p) => p.xref), ['I9']);
  assert.equal(r.people[0].immediate, false);
});

test('people: name search over living people, immediate family when empty', async () => {
  const env = freshEnv();
  assert.deepEqual(await cal(env).people({ q: 'x' }), { people: [] });
  const tree = await sampleTree(env);
  await env.DB.prepare('UPDATE trees SET home = ? WHERE id = ?').bind('I8', tree).run();
  const r = await cal(env).people({ q: 'hartley' });
  assert.deepEqual(r.people.map((p) => p.name).sort(), ['Daniel Hartley', 'Emma Hartley', 'Peter Hartley']);
  const fam = await cal(env).people({});
  assert.ok(fam.people.some((p) => p.xref === 'I6' && p.immediate));
});
