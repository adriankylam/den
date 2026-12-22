// Study (was Cramble) unit tests for the DOM-free logic: node --test tools/study-tests.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
// asset names carry a content hash (tools/rev.js)
const dir = path.join(__dirname, '..', 'public', 'study', 'assets');
const asset = base => path.join(dir, fs.readdirSync(dir).find(f => new RegExp('^' + base + '(\\.[0-9a-f]{8})?\\.js$').test(f)));
const Core = require(asset('core'));
const DECKS = require(asset('decks'));
const BANKS = require(asset('banks'));

test('new card intervals by grade', () => {
  const t = 1000;
  assert.equal(Core.review(null, 0, t).due, t);
  assert.equal(Core.review(null, 1, t).ivl, 1);
  assert.equal(Core.review(null, 2, t).ivl, 1);
  assert.equal(Core.review(null, 3, t).ivl, 4);
});

test('intervals grow with good answers and reset on a lapse', () => {
  let s = null, t = 0;
  const ivls = [];
  for (let i = 0; i < 5; i++) { s = Core.review(s, 2, t); ivls.push(s.ivl); t = s.due; }
  assert.deepEqual(ivls.slice(0, 2), [1, 3]);
  for (let i = 1; i < ivls.length; i++) assert.ok(ivls[i] > ivls[i - 1], 'grows: ' + ivls);
  const lapsed = Core.review(s, 0, t);
  assert.equal(lapsed.reps, 0);
  assert.equal(lapsed.lapses, 1);
  assert.equal(lapsed.ivl, 0);
  assert.ok(lapsed.ef < s.ef);
});

test('ease never drops below 1.3 and hard still moves forward', () => {
  let s = { ivl: 10, ef: 1.3, reps: 4, lapses: 0, seen: 1, due: 1 };
  s = Core.review(s, 1, 20);
  assert.equal(s.ef, 1.3);
  assert.ok(s.ivl >= 11);
});

test('interval labels', () => {
  assert.equal(Core.intervalLabel(0), 'now');
  assert.equal(Core.intervalLabel(3), '3d');
  assert.equal(Core.intervalLabel(21), '3w');
  assert.equal(Core.intervalLabel(90), '3mo');
  assert.equal(Core.intervalLabel(730), '2y');
});

test('dayOf starts the day at 4 am local time', () => {
  const late = new Date(2026, 11, 10, 2, 0).getTime();
  const evening = new Date(2026, 11, 9, 22, 0).getTime();
  const morning = new Date(2026, 11, 10, 9, 0).getTime();
  assert.equal(Core.dayOf(late), Core.dayOf(evening));
  assert.equal(Core.dayOf(morning), Core.dayOf(evening) + 1);
  assert.equal(Core.dayKey(Core.dayOf(morning)), '2026-12-10');
});

test('typed answers: accents, case, articles, typos, alternatives', () => {
  assert.equal(Core.check('brasilia', 'Brasília'), 'exact');
  assert.equal(Core.check('  OTTAWA ', 'Ottawa'), 'exact');
  assert.equal(Core.check('copenhagan', 'Copenhagen'), 'close');
  assert.equal(Core.check('copenhagan', 'Copenhagen', true), 'wrong');
  assert.equal(Core.check('Paris', 'Rome'), 'wrong');
  assert.equal(Core.check('eat', 'to eat'), 'exact');
  assert.equal(Core.check('thanks', 'thank you / thanks'), 'exact');
  assert.equal(Core.check('cape town', 'Pretoria; Cape Town; Bloemfontein'), 'exact');
  assert.equal(Core.check('ctrl + shift + z', 'Ctrl+Y / Ctrl+Shift+Z'), 'exact');
  assert.equal(Core.check('be', 'to be'), 'exact');
  assert.equal(Core.check('', 'x'), 'wrong');
});

test('numbers and short answers must be exact', () => {
  assert.equal(Core.check('56', '56'), 'exact');
  assert.equal(Core.check('54', '56'), 'wrong');
  assert.equal(Core.check('.-.', '.-'), 'wrong');
  assert.equal(Core.check('cat', 'car'), 'wrong');
});

test('parseText handles tabs, CSV quotes, dashes and Anki headers', () => {
  assert.deepEqual(Core.parseText('a\tb\nc\td'), [{ front: 'a', back: 'b' }, { front: 'c', back: 'd' }]);
  assert.deepEqual(Core.parseText('front,back\n"Hello, you",hola\n"say ""hi""",x'), [{ front: 'Hello, you', back: 'hola' }, { front: 'say "hi"', back: 'x' }]);
  assert.deepEqual(Core.parseText('bonjour - hello\nmerci - thank you'), [{ front: 'bonjour', back: 'hello' }, { front: 'merci', back: 'thank you' }]);
  assert.deepEqual(Core.parseText('#separator:tab\n#html:false\nq\ta\th'), [{ front: 'q', back: 'a', hint: 'h' }]);
  assert.deepEqual(Core.parseText('"multi\nline",x'), [{ front: 'multi\nline', back: 'x' }]);
  assert.deepEqual(Core.parseText('no separator here'), []);
});

test('parseImport accepts our export, a single deck, a card array and text', () => {
  const deck = { name: 'D', cards: [{ front: 'q', back: 'a' }, { front: '', back: 'skip' }] };
  const exported = Core.toJSON([deck]);
  const back = Core.parseImport(exported);
  assert.equal(back.length, 1);
  assert.equal(back[0].name, 'D');
  assert.equal(back[0].cards.length, 1);
  assert.equal(Core.parseImport(JSON.stringify(deck))[0].cards.length, 1);
  assert.equal(Core.parseImport(JSON.stringify([{ q: 'x', a: 'y' }]), 'my_cards.json')[0].name, 'my cards');
  assert.equal(Core.parseImport('a,b\nc,d', 'words.csv')[0].cards.length, 2);
  assert.throws(() => Core.parseImport('{bad'), /JSON/);
  assert.throws(() => Core.parseImport('nothing useful'), /No cards/);
});

test('CSV and Anki text export round-trip', () => {
  const deck = { name: 'X', cards: [{ id: '1', front: 'a, "b"', back: 'c\nd' }, { id: '2', front: 'e', back: 'f', hint: 'h' }] };
  const csv = Core.parseText(Core.toCSV(deck));
  assert.deepEqual(csv, [{ front: 'a, "b"', back: 'c\nd' }, { front: 'e', back: 'f', hint: 'h' }]);
  const tsv = Core.parseText(Core.toTSV(deck));
  assert.deepEqual(tsv.map(c => c.front), ['a, "b"', 'e']);
});

test('distractors are distinct and never the right answer', () => {
  const cards = DECKS[0].cards;
  for (let i = 0; i < 50; i++) {
    const card = cards[i % cards.length];
    const d = Core.distractors(cards, card, 'back', 3);
    assert.equal(d.length, 3);
    assert.equal(new Set(d.map(Core.normalize)).size, 3);
    assert.ok(!d.map(Core.normalize).includes(Core.normalize(card.back)));
  }
});

test('built-in decks are well formed and descriptions match their size', () => {
  const ids = new Set();
  for (const deck of DECKS) {
    assert.ok(deck.id && deck.name && deck.cards.length >= 20, deck.id);
    for (const c of deck.cards) {
      assert.ok(c.front && c.back, deck.id + ' ' + c.id);
      assert.ok(!ids.has(deck.id + c.id), 'duplicate id ' + c.id);
      ids.add(deck.id + c.id);
    }
    const m = /(\d+) (countries|everyday)/.exec(deck.desc);
    if (m) assert.equal(+m[1], deck.cards.length, deck.id + ' description count');
  }
  const times = DECKS.find(d => d.id === 'b-times');
  assert.equal(times.cards.find(c => c.front === '7 × 8').back, '56');
});

test('question cards: answers by letter, letters list, index or text', () => {
  const opts = ['alpha', 'beta', 'gamma', 'delta'];
  assert.deepEqual(Core.parseAnswer('B', opts), [1]);
  assert.deepEqual(Core.parseAnswer('a, c', opts), [0, 2]);
  assert.deepEqual(Core.parseAnswer('BD', opts), [1, 3]);
  assert.deepEqual(Core.parseAnswer(['D', 'A'], opts), [0, 3]);
  assert.deepEqual(Core.parseAnswer(2, opts), [2]);
  assert.deepEqual(Core.parseAnswer('Gamma', opts), [2]);
  assert.deepEqual(Core.parseAnswer('Z', opts), []);
  const c = Core.cleanCard({ question: 'Q?', options: opts, answer: ['B', 'C'], explanation: 'why', domain: 'D1' });
  assert.equal(c.type, 'mcq');
  assert.equal(c.back, 'beta; gamma');
  assert.equal(Core.letters(c), 'B, C');
  assert.equal(c.explain, 'why');
  assert.equal(Core.cleanCard({ question: 'Q', options: opts, answer: 'Z' }), null);
});

test('question table CSV import and export round-trip', () => {
  const csv = 'Question,Option A,Option B,Option C,Option D,Correct,Explanation,Topic\n"Pick, two",w,x,y,z,"A,C",because,Ops\nOne,p,q,,,B,,';
  const deck = Core.parseImport(csv, 'bank.csv')[0];
  assert.equal(deck.cards.length, 2);
  assert.deepEqual(deck.cards[0].answer, [0, 2]);
  assert.equal(deck.cards[0].front, 'Pick, two');
  assert.equal(deck.cards[0].domain, 'Ops');
  const again = Core.parseImport(Core.toCSV(deck), 'x.csv')[0];
  assert.deepEqual(again.cards.map(c => [c.front, c.answer, c.explain || '']), deck.cards.map(c => [c.front, c.answer, c.explain || '']));
  const json = Core.parseImport(Core.toJSON([Object.assign(deck, { exam: { count: 60, minutes: 90, pass: 70 }, domains: [{ name: 'Ops', weight: 50 }] })]))[0];
  assert.deepEqual(json.exam, { count: 60, minutes: 90, pass: 70 });
  assert.equal(json.domains[0].weight, 50);
  assert.deepEqual(json.cards[0].answer, [0, 2]);
});

test('AI replies wrapped in prose and code fences still import', () => {
  const reply = 'Here you go:\n```json\n{"name": "SAA", "cards": [{"question": "q", "options": ["a", "b", "c", "d"], "answer": ["D"], "explanation": "e"}]}\n```\nGood luck!';
  const d = Core.parseImport(reply)[0];
  assert.equal(d.name, 'SAA');
  assert.deepEqual(d.cards[0].answer, [3]);
});

test('pickExam spreads questions by topic weight', () => {
  const cards = [];
  for (let i = 0; i < 40; i++) cards.push({ id: 'a' + i, domain: 'A' });
  for (let i = 0; i < 40; i++) cards.push({ id: 'b' + i, domain: 'B' });
  const picked = Core.pickExam(cards, [{ name: 'A', weight: 75 }, { name: 'B', weight: 25 }], 20);
  assert.equal(picked.length, 20);
  assert.equal(picked.filter(c => c.domain === 'A').length, 15);
  assert.equal(new Set(picked.map(c => c.id)).size, 20);
  assert.equal(Core.pickExam(cards, null, 500).length, 80);
});

test('md formats a safe subset and escapes everything else', () => {
  assert.equal(Core.md('run `claude -p` **now**'), 'run <code>claude -p</code> <strong>now</strong>');
  assert.equal(Core.md('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(Core.md('`<b>`'), '<code>&lt;b&gt;</code>');
  assert.match(Core.md('- a\n- b'), /<ul><li>a<\/li><li>b<\/li><\/ul>/);
  assert.match(Core.md('```\nx = 1 * 2 * 3\n```'), /<pre><code>x = 1 \* 2 \* 3<\/code><\/pre>/);
  assert.equal(Core.md('a\nb'), 'a<br>b');
  assert.equal(Core.md('2 * 3 * 4'), '2 * 3 * 4');
});

test('certification banks are well formed with right answers spread out', () => {
  const ids = new Set(), spread = [0, 0, 0, 0, 0];
  for (const deck of BANKS) {
    assert.ok(deck.exam && deck.exam.count && deck.exam.minutes && deck.exam.pass, deck.id + ' exam');
    const names = deck.domains.map(d => d.name);
    for (const c of deck.cards) {
      assert.equal(c.type, 'mcq');
      assert.ok(!ids.has(c.id), 'duplicate ' + c.id); ids.add(c.id);
      assert.ok(c.options.length >= 4 && c.answer.length >= 1, c.id);
      assert.equal(new Set(c.options).size, c.options.length, c.id + ' duplicate options');
      assert.ok(c.answer.every(a => a < c.options.length), c.id);
      if (c.answer.length > 1) assert.match(c.front, /\b(TWO|THREE)\b/, c.id + ' says how many to choose');
      assert.ok(names.includes(c.domain), c.id + ' domain');
      assert.ok(c.explain && c.explain.length > 20, c.id + ' explanation');
      c.answer.forEach(a => spread[a]++);
    }
    for (const d of deck.domains) assert.ok(deck.cards.some(c => c.domain === d.name), deck.id + ' has questions for ' + d.name);
  }
  const total = spread.reduce((a, b) => a + b, 0);
  for (let i = 0; i < 4; i++) assert.ok(spread[i] / total > 0.15, 'answer ' + 'ABCD'[i] + ' is used: ' + spread);
});
