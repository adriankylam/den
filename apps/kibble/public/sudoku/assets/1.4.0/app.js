'use strict';

const SAVE_KEY = 'sudoku';
const PREFS_KEY = 'sudoku:prefs';

// Options (common/options.*.js). Defaults match how Sudoku played before.
const DEFAULTS = { mistakes: 'clash', hl: true, same: true, timer: true, hints: false, pad: false, digits: 'accent', big: false, confirm: true };
const opts = window.KibbleOptions ? window.KibbleOptions.create({
  game: 'sudoku', name: 'Sudoku', prefsKey: PREFS_KEY, defaults: DEFAULTS,
  sections: [
    { title: 'Play', items: [
      { type: 'seg', key: 'mistakes', label: 'Mistakes', hint: 'Show numbers that clash in a row, column or box, or any number that is wrong.', choices: [['off', 'Off'], ['clash', 'Clashes'], ['wrong', 'Wrong']] },
      { type: 'switch', key: 'hints', label: 'Hint button', hint: 'Fills in the selected cell, or one that can be worked out.' },
      { type: 'switch', key: 'pad', label: 'Number pad', hint: 'Buttons for 1 to 9 under the board, instead of the phone keyboard.' },
      { type: 'switch', key: 'timer', label: 'Show timer', hint: 'Hide it for a relaxed game. Times still count.' },
      { type: 'switch', key: 'confirm', label: 'Ask before a new game', hint: 'Only when a game is under way.' },
    ] },
    { title: 'Helpers', items: [
      { type: 'switch', key: 'hl', label: 'Highlight row, column and box', hint: 'Shade the cells that share a group with the selected one.' },
      { type: 'switch', key: 'same', label: 'Highlight the same number', hint: 'Shade every cell holding the selected number.' },
    ] },
    { title: 'Look', items: [
      { type: 'seg', key: 'digits', label: 'Your numbers', hint: 'The colour of numbers you fill in.', choices: [['accent', 'Blue'], ['ink', 'Like the clues']] },
      { type: 'switch', key: 'big', label: 'Large numbers', hint: 'Bigger digits, easier to read.' },
    ] },
  ],
  onChange: () => applyOptions(),
  data: { prefixes: ['sudoku'] },
}) : null;
const prefs = opts ? opts.prefs : { ...DEFAULTS };

// The 27 groups (rows, columns, boxes) that must each hold 1-9 once.
const UNITS = [];
for (let n = 0; n < 9; n++) {
  const row = [], col = [], box = [];
  for (let k = 0; k < 9; k++) {
    row.push(n * 9 + k);
    col.push(k * 9 + n);
    box.push((Math.floor(n / 3) * 3 + Math.floor(k / 3)) * 9 + (n % 3) * 3 + (k % 3));
  }
  UNITS.push(row, col, box);
}

const $ = (sel) => document.querySelector(sel);
const board = $('#board');
const timer = $('#timer');
const message = $('#message');
const hintBtn = $('#hint');
const pad = $('#pad');
let lastCell = -1; // the cell the number pad and Hint act on

// { difficulty, givens: string of 81 digits, values: number[81] (0 = empty), seconds, solved }
let game = null;

const cells = [];
for (let i = 0; i < 81; i++) {
  const input = document.createElement('input');
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', `Row ${Math.floor(i / 9) + 1}, column ${(i % 9) + 1}`);
  if (i % 9 === 2 || i % 9 === 5) input.classList.add('box-right');
  if (Math.floor(i / 9) === 2 || Math.floor(i / 9) === 5) input.classList.add('box-bottom');
  input.addEventListener('input', () => onInput(i));
  input.addEventListener('keydown', (e) => onKeyDown(e, i));
  input.addEventListener('focus', () => { lastCell = i; highlight(i); });
  cells.push(input);
  board.appendChild(input);
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (saved && saved.givens.length === 81 && saved.values.length === 81) return saved;
  } catch (e) { /* missing or corrupt save: ignore it */ }
  return null;
}

function save() {
  if (game) localStorage.setItem(SAVE_KEY, JSON.stringify(game));
}

// True once the player has filled in a cell of an unsolved game.
function inProgress() {
  return game !== null && !game.solved && game.values.some((v, i) => v !== Number(game.givens[i]));
}

function startGame(state) {
  game = state;
  solution = null;
  render();
}

function newGame(difficulty, focus = true) {
  if (prefs.confirm && inProgress() && !confirm('Start a new game? Your saved game will be lost.')) return;
  solution = null;
  const list = BOARDS[difficulty];
  const givens = list[Math.floor(Math.random() * list.length)];
  startGame({ difficulty, givens, values: [...givens].map(Number), seconds: 0, solved: false });
  save();
  if (focus) cells[game.values.indexOf(0)].focus();
}

function conflicts() {
  const bad = new Set();
  for (const unit of UNITS) {
    const seen = new Map();
    for (const i of unit) {
      const v = game.values[i];
      if (!v) continue;
      if (seen.has(v)) bad.add(i).add(seen.get(v));
      else seen.set(v, i);
    }
  }
  return bad;
}

// The answer, worked out once per board (every board has exactly one).
let solution = null;
function solve(givens) {
  const v = [...givens].map(Number);
  const rows = Array(9).fill(0), cols = Array(9).fill(0), boxes = Array(9).fill(0);
  const bx = (i) => Math.floor(Math.floor(i / 9) / 3) * 3 + Math.floor((i % 9) / 3);
  v.forEach((d, i) => { if (d) { const b = 1 << d; rows[Math.floor(i / 9)] |= b; cols[i % 9] |= b; boxes[bx(i)] |= b; } });
  function go() {
    // The empty cell with the fewest options first.
    let best = -1, bestMask = 0, bestCount = 10;
    for (let i = 0; i < 81; i++) {
      if (v[i]) continue;
      const mask = ~(rows[Math.floor(i / 9)] | cols[i % 9] | boxes[bx(i)]) & 0x3fe;
      let n = 0; for (let m = mask; m; m &= m - 1) n++;
      if (n < bestCount) { best = i; bestMask = mask; bestCount = n; if (n <= 1) break; }
    }
    if (best < 0) return true;
    for (let d = 1; d <= 9; d++) {
      if (!(bestMask & (1 << d))) continue;
      const b = 1 << d, r = Math.floor(best / 9), c = best % 9, x = bx(best);
      v[best] = d; rows[r] |= b; cols[c] |= b; boxes[x] |= b;
      if (go()) return true;
      v[best] = 0; rows[r] &= ~b; cols[c] &= ~b; boxes[x] &= ~b;
    }
    return false;
  }
  return go() ? v : null;
}
function answer() {
  if (!solution) solution = solve(game.givens);
  return solution;
}

// Numbers shown in red: clashes, wrong answers or none, as chosen.
function mistakes() {
  if (prefs.mistakes === 'off') return new Set();
  if (prefs.mistakes === 'wrong' && answer()) {
    const a = answer(), bad = new Set();
    game.values.forEach((v, i) => { if (v && v !== a[i]) bad.add(i); });
    return bad;
  }
  return conflicts();
}

function render() {
  const bad = mistakes();
  cells.forEach((input, i) => {
    const given = game.givens[i] !== '0';
    input.value = game.values[i] || '';
    input.readOnly = given || game.solved;
    input.classList.toggle('given', given);
    input.classList.toggle('conflict', bad.has(i));
  });
    board.classList.toggle('solved', game.solved);
  document.querySelectorAll('[data-difficulty]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.difficulty === game.difficulty)));
  message.hidden = !game.solved;
  const h = game.hints || 0;
  message.textContent = game.solved ? `Solved in ${formatTime(game.seconds)}${h ? ` with ${h} hint${h === 1 ? '' : 's'}` : ''}!` : '';
  hintBtn.disabled = game.solved;
  timer.textContent = formatTime(game.seconds);
  const focused = cells.indexOf(document.activeElement);
  highlight(focused);
}

// Shade the focused cell's row, column and box, and cells holding the same number.
function highlight(i) {
  const peers = prefs.hl ? new Set(UNITS.filter((unit) => unit.includes(i)).flat()) : new Set();
  const v = i >= 0 && prefs.same ? game.values[i] : 0;
  cells.forEach((input, k) => {
    input.classList.toggle('peer', peers.has(k));
    input.classList.toggle('same', v !== 0 && game.values[k] === v);
  });
}

// Put a digit (0 clears) in a cell, as if typed.
function fill(i, digit) {
  if (i < 0 || cells[i].readOnly) return;
  cells[i].value = digit ? String(digit) : '';
  onInput(i);
}

// Hint: the selected cell if it is empty or wrong, else the empty cell with
// the fewest candidates (one a player could work out next).
function hint() {
  const a = answer();
  if (!a || game.solved) return;
  let i = lastCell >= 0 && !cells[lastCell].readOnly && game.values[lastCell] !== a[lastCell] ? lastCell : -1;
  if (i < 0) {
    let fewest = 10;
    game.values.forEach((v, k) => {
      if (v && v === a[k]) return;
      const seen = new Set(UNITS.filter((u) => u.includes(k)).flat().map((x) => game.values[x]));
      const n = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !seen.has(d)).length;
      if (n < fewest) { fewest = n; i = k; }
    });
  }
  if (i < 0) return;
  game.hints = (game.hints || 0) + 1;
  cells[i].focus();
  fill(i, a[i]);
  cells[i].classList.add('hinted');
  setTimeout(() => cells[i].classList.remove('hinted'), 900);
}

function applyOptions() {
  const root = document.documentElement;
  root.classList.toggle('sd-big', prefs.big);
  root.classList.toggle('sd-ink', prefs.digits === 'ink');
  timer.hidden = !prefs.timer;
  hintBtn.hidden = !prefs.hints;
  pad.hidden = !prefs.pad;
  cells.forEach((c) => { c.inputMode = prefs.pad ? 'none' : 'numeric'; });
  if (game) render();
}

function onInput(i) {
  const input = cells[i];
  if (input.readOnly) return;
  // Keep only the last digit typed, so typing over a cell replaces it.
  const digit = input.value.replace(/[^1-9]/g, '').slice(-1);
  game.values[i] = digit ? Number(digit) : 0;
  // Every board has one solution, so a full grid with no conflicts is solved.
  const wasSolved = game.solved;
  game.solved = !game.values.includes(0) && conflicts().size === 0;
  if (game.solved && !wasSolved && window.MiniStats) window.MiniStats.event('game_won', 'sudoku/' + game.difficulty);
  render();
  save();
}

function onKeyDown(e, i) {
  const moves = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 };
  if (e.key in moves) {
    e.preventDefault();
    const next = i + moves[e.key];
    if (next >= 0 && next < 81) cells[next].focus();
  } else if ((e.key === 'Backspace' || e.key === 'Delete') && !cells[i].readOnly) {
    e.preventDefault();
    cells[i].value = '';
    onInput(i);
  }
}

function formatTime(total) {
  const h = Math.floor(total / 3600);
  const m = Math.floor(total / 60) % 60;
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

// Count only while a game is open, unsolved and the tab is visible.
setInterval(() => {
  if (game && !game.solved && document.visibilityState === 'visible') {
    game.seconds++;
    timer.textContent = formatTime(game.seconds);
  }
}, 1000);

document.addEventListener('visibilitychange', save);
window.addEventListener('pagehide', save);

hintBtn.addEventListener('click', hint);
// The pad's buttons keep focus on the board so they act on the selected cell.
pad.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
pad.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-digit]');
  if (!b) return;
  if (lastCell < 0) { const k = game.values.indexOf(0); if (k >= 0) cells[k].focus(); }
  fill(lastCell, Number(b.dataset.digit));
  if (lastCell >= 0) cells[lastCell].focus();
});

document.querySelectorAll('[data-difficulty]').forEach((b) => {
  b.addEventListener('click', () => newGame(b.dataset.difficulty));
});
$('#new').addEventListener('click', () => newGame(game.difficulty));

// Pick up the saved game, or start an easy one.
applyOptions();
const saved = load();
if (saved && BOARDS[saved.difficulty]) startGame(saved);
else newGame('easy', false);

