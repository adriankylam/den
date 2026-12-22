// Run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../public/letters/assets/1.3.1/letters.js');

test('every daily wheel has a full-wheel word and 15 to 45 answers', () => {
  for (let n = 1; n <= L.WHEELS.length; n += 37) {
    const w = L.daily(n);
    assert.equal(w.outer.length, 6);
    assert.ok(w.answers.length >= 15 && w.answers.length <= 45, `day ${n}: ${w.answers.length}`);
    assert.ok(w.answers.includes(w.seed), `day ${n} is missing its seed word`);
    for (const a of w.answers) assert.ok(a.includes(w.hub) && a.length >= 4 && a.length <= 7);
  }
});

test('the same day always gets the same wheel and layout', () => {
  assert.deepEqual(L.daily(343).outer, L.daily(343).outer);
  assert.notEqual(L.daily(343).code, L.daily(344).code);
});

test('guesses are checked against the rules', () => {
  const w = L.wheel('playing:i', 1); // letters p l a y i n g, middle i
  assert.equal(L.check(w, 'pin').code, 'short');
  assert.equal(L.check(w, 'plan').code, 'middle');
  assert.equal(L.check(w, 'pilling').code, 'letters'); // only one l and one i
  assert.equal(L.check(w, 'ping').ok, true);
  assert.equal(L.check(w, 'ping', ['ping']).code, 'found');
  assert.equal(L.check(w, 'playing').code, 'wheel');
  assert.equal(L.check(w, 'playing').points, 8);
  assert.equal(L.check(w, 'gnipa').code, 'unknown');
});

test('a letter on two tiles can be used twice', () => {
  const w = L.wheel('balloon:b', 1);
  assert.equal(L.check(w, 'ball').ok, true);
  assert.equal(L.check(w, 'boon').ok, true);
});

test('ranks climb with points and Top dog needs every word', () => {
  const w = L.wheel('playing:i', 1);
  assert.equal(L.rank(w, []).name, 'Pup');
  assert.equal(L.rank(w, w.answers.slice()).name, 'Top dog');
  assert.equal(L.rank(w, w.answers.slice(1)).name === 'Top dog', false);
});

test('blocked words never appear', () => {
  for (const bad of ['shit', 'cunt', 'fuck', 'piss', 'slut']) assert.equal(L.isWord(bad), false, bad);
});
