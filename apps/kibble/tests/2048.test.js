// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const Game = require("../public/2048/assets/1.4.0/game.js");

// Builds a state from rows of values (0 = empty).
function fromRows(rows, extra = {}) {
  const tiles = [];
  let id = 1;
  rows.forEach((row, r) =>
    row.forEach((value, c) => {
      if (value) tiles.push({ id: id++, value, r, c });
    })
  );
  return {
    size: rows.length, tiles, score: 0, won: false, keepPlaying: false,
    over: false, nextId: id, ...extra,
  };
}

function toRows(state) {
  const rows = Array.from({ length: state.size }, () => Array(state.size).fill(0));
  for (const t of state.tiles) rows[t.r][t.c] = t.value;
  return rows;
}

// Always spawns into the first empty cell, as a 2.
const firstCell2 = () => 0;

test("new game has two tiles", () => {
  const state = Game.newGame();
  assert.equal(state.tiles.length, 2);
  assert.equal(state.score, 0);
  assert.equal(Game.status(state), "playing");
});

test("tiles slide and merge once per move", () => {
  const state = fromRows([
    [2, 2, 2, 2],
    [4, 4, 8, 0],
    [2, 0, 2, 4],
    [0, 0, 0, 2],
  ]);
  // rng 0.99 spawns a 4 in the last empty cell.
  const { state: next, moved, gained } = Game.move(state, "left", () => 0.99);
  assert.ok(moved);
  assert.equal(gained, 4 + 4 + 8 + 4);
  assert.equal(next.score, 20);
  const rows = toRows(next);
  assert.deepEqual(rows[0], [4, 4, 0, 0]);
  assert.deepEqual(rows[1], [8, 8, 0, 0]);
  assert.deepEqual(rows[2], [4, 4, 0, 0]);
  assert.deepEqual(rows[3], [2, 0, 0, 4]);
  assert.equal(next.tiles.length, 8); // 7 after merges + 1 spawned
});

test("merging happens towards the direction of travel", () => {
  const state = fromRows([
    [2, 2, 2, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const right = toRows(Game.move(state, "right", () => 0.99).state);
  assert.deepEqual(right[0], [0, 0, 2, 4]);
});

test("vertical moves work", () => {
  const state = fromRows([
    [2, 0, 0, 0],
    [2, 0, 0, 0],
    [4, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const down = toRows(Game.move(state, "down", () => 0.99).state);
  assert.deepEqual(down.map((r) => r[0]), [0, 0, 4, 4]);
  const up = toRows(Game.move(state, "up", () => 0.99).state);
  assert.deepEqual(up.map((r) => r[0]).slice(0, 2), [4, 4]);
});

test("a move that changes nothing is ignored", () => {
  const state = fromRows([
    [2, 4, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const result = Game.move(state, "left");
  assert.equal(result.moved, false);
  assert.equal(result.state, state);
});

test("merged-away tiles are reported with their target cell", () => {
  const state = fromRows([
    [0, 0, 2, 2],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const { removed, state: next } = Game.move(state, "left", () => 0.99);
  assert.deepEqual(removed.map((t) => [t.id, t.r, t.c]), [[1, 0, 0], [2, 0, 0]]);
  assert.ok(next.tiles.some((t) => t.merged && t.value === 4 && t.c === 0));
});

test("reaching 2048 wins, even if it is also the last move", () => {
  const state = fromRows([
    [1024, 1024, 2, 4],
    [2, 4, 8, 16],
    [4, 8, 16, 32],
    [8, 16, 32, 64],
  ]);
  const { state: next } = Game.move(state, "left", firstCell2);
  assert.equal(next.won, true);
  assert.equal(next.over, true);
  assert.equal(Game.status(next), "won");
});

test("keep playing after a win, then lose", () => {
  let state = fromRows(
    [
      [2048, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
    { won: true }
  );
  assert.equal(Game.status(state), "won");
  assert.equal(Game.move(state, "right").moved, false); // Blocked by win screen.
  state = Game.keepPlaying(state);
  assert.equal(Game.status(state), "playing");
  assert.equal(Game.move(state, "right").moved, true);
});

test("game over when the board fills up with no merges", () => {
  const state = fromRows([
    [2, 4, 2, 4],
    [4, 2, 4, 2],
    [2, 4, 2, 4],
    [0, 8, 2, 4],
  ]);
  const { state: next } = Game.move(state, "left", firstCell2);
  assert.deepEqual(toRows(next)[3], [8, 2, 4, 2]);
  assert.equal(next.over, true);
  assert.equal(Game.status(next), "over");
  assert.equal(Game.move(next, "up").moved, false);
});

test("spawns a 4 about 10% of the time", () => {
  const values = [0.95, 0.5].map(
    (roll) => Game.spawnTile(fromRows([[0, 0], [0, 0]]), () => roll).tiles[0].value
  );
  assert.deepEqual(values, [4, 2]);
});

test("validate accepts a saved game and rejects bad data", () => {
  const state = Game.move(Game.newGame(), "left").state;
  const saved = JSON.parse(JSON.stringify(state));
  assert.ok(Game.validate(saved));
  assert.equal(Game.validate(null), null);
  assert.equal(Game.validate("nope"), null);
  assert.equal(Game.validate({ score: 5 }), null); // Old or partial format
  assert.equal(Game.validate({ ...saved, tiles: [{ id: 1, value: 3, r: 0, c: 0 }] }), null);
  const clash = [{ id: 1, value: 2, r: 0, c: 0 }, { id: 2, value: 2, r: 0, c: 0 }];
  assert.equal(Game.validate({ ...saved, tiles: clash, nextId: 3 }), null);
  const outside = [{ id: 1, value: 2, r: 9, c: 0 }];
  assert.equal(Game.validate({ ...saved, tiles: outside, nextId: 2 }), null);
});
