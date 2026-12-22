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

test('relationship paths: shortest first, other routes, blood only', async () => {
  const { paths } = await import('../public/assets/rel.js');
  // A and B are cousins, and A's brother C also married B.
  const P = { A: ['F1', 'M1'], C: ['F1', 'M1'], B: ['F2', 'M2'], F1: ['G', 'H'], F2: ['G', 'H'] };
  const sp = { C: ['B'], B: ['C'] };
  const tree = {
    parents: (x) => P[x] || [],
    children: (x) => Object.keys(P).filter((k) => P[k].includes(x)),
    spouses: (x) => sp[x] || [],
    person: () => ({}),
  };
  const all = paths(tree, 'A', 'B');
  assert.ok(all.length >= 2);
  assert.deepEqual(all[0], ['A', 'F1', 'C', 'B']);
  assert.ok(all.every((p, i) => i === 0 || p.length >= all[i - 1].length));
  const blood = paths(tree, 'A', 'B', { blood: true });
  assert.ok(blood.every((p) => !p.includes('C')));
  assert.equal(blood[0].length, 5);
});
