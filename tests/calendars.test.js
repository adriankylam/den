import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDate, parseDate, jdnToHebrew, hebrewToJdn, frenchToJdn, jdn, fromJdn } from '../public/assets/gedcom.js';

test('Hebrew dates convert both ways', () => {
  assert.equal(formatDate('@#DHEBREW@ 1 TSH 5785'), '1 Tishrei 5785 (3 October 2024)');
  assert.equal(formatDate('@#DHEBREW@ 15 NSN 5784'), '15 Nisan 5784 (23 April 2024)');
  assert.deepEqual(jdnToHebrew(jdn(2000, 1, 1)), { y: 5760, m: 10, d: 23 });
  for (const j of [jdn(1900, 3, 1), jdn(1950, 9, 12), jdn(2024, 10, 3)]) {
    const h = jdnToHebrew(j);
    assert.equal(hebrewToJdn(h.y, h.m, h.d), j);
  }
});

test('French Republican and Julian dates', () => {
  const d = fromJdn(frenchToJdn(1, 1, 1));
  assert.deepEqual([d.y, d.m, d.d], [1792, 9, 22]);
  assert.match(formatDate('@#DJULIAN@ 3 FEB 1700'), /13 February 1700/);
  assert.ok(parseDate('@#DJULIAN@ 3 FEB 1700').d1.min > 0);
});
