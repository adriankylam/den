import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Library } from '../src/library.js';
import { buildSeed } from '../tools/seed.js';
import { fakeCtx } from './do.js';

const lib = () => new Library(fakeCtx(), {});

test('tidy drafts descriptions from chapters or the first page, and applies edited text', () => {
  const L = lib();
  L.importBooks(buildSeed('.'), { mark: 'seeded-18f' });
  const car = L.saveBook({ name: 'Car' });
  for (const name of ['Servicing', 'Insurance', 'Tyres']) L.saveChapter({ book_id: car.id, name });
  const garden = L.saveBook({ name: 'Garden' });
  const p = L.createPage({ book_id: garden.id, name: 'Watering', html: '<p>Water the lemon tree twice a week in summer. In winter once is enough.</p>' });
  L.savePage({ id: p.id, name: 'Watering', html: '<p>Water the lemon tree twice a week in summer. In winter once is enough.</p>' });
  L.saveBook({ name: 'Done', description: 'Already has one' });
  const r = L.tidyReport();
  const d = Object.fromEntries(r.descriptions.map((x) => [x.name, x.suggestion]));
  assert.equal(d.Car, 'Covers Servicing, Insurance and Tyres.');
  assert.equal(d.Garden, 'Water the lemon tree twice a week in summer.');
  assert.ok(!('Done' in d));
  assert.equal(L.applyTidy({ descriptions: [{ id: car.id, description: 'Rego, servicing and insurance.' }, { id: garden.id, description: '  ' }] }).changed, 1);
  assert.equal(L.one('SELECT description FROM books WHERE id = ?', car.id).description, 'Rego, servicing and insurance.');
});

test('tidy suggests topic tags for books and known tags for pages, and adds them without duplicates', () => {
  const L = lib();
  L.importBooks(buildSeed('.'), { mark: 'seeded-18f' });
  const home = L.saveBook({ name: 'Household manual' });
  const a = L.createPage({ book_id: home.id, name: 'Dishwasher warranty' });
  L.savePage({ id: a.id, name: 'Dishwasher warranty', html: '<p>Bought 2024.</p>', tags: [{ name: 'warranty' }] });
  const b = L.createPage({ book_id: home.id, name: 'Fridge warranty' });
  L.savePage({ id: b.id, name: 'Fridge warranty', html: '<p>Two years.</p>' });
  const r = L.tidyReport();
  const book = r.tags.find((x) => x.kind === 'book' && x.id === home.id);
  assert.deepEqual(book.tags, [{ name: 'topic', value: 'Home' }]);
  const page = r.tags.find((x) => x.kind === 'page' && x.id === b.id);
  assert.ok(page.tags.some((t) => t.name === 'warranty'));
  assert.ok(!r.tags.some((x) => x.kind === 'page' && x.id === a.id && x.tags.some((t) => t.name === 'warranty')));
  const all = r.tags.flatMap((x) => x.tags.map((t) => ({ kind: x.kind, id: x.id, ...t })));
  const n = L.applyTidy({ tags: all }).changed;
  assert.equal(n, all.length);
  assert.equal(L.applyTidy({ tags: all }).changed, 0);
  assert.ok(L.tagsFor('page', b.id).some((t) => t.name === 'warranty'));
  assert.equal(L.tidyReport().tags.length, 0);
});
