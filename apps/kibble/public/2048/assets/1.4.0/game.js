// Game rules for 2048. Pure functions with no DOM access, so they can be
// tested in Node (see test/game.test.js) and used by app.js in the browser.
(function (root) {
  "use strict";

  const SIZE = 4;
  const WIN_VALUE = 2048;
  const VECTORS = {
    up: [-1, 0],
    down: [1, 0],
    left: [0, -1],
    right: [0, 1],
  };

  // A state is a plain object, safe to JSON.stringify:
  // { size, tiles: [{ id, value, r, c }], score, won, keepPlaying, over, nextId }
  function newGame(rng = Math.random, size = SIZE) {
    let state = {
      size,
      tiles: [],
      score: 0,
      won: false,
      keepPlaying: false,
      over: false,
      nextId: 1,
    };
    state = spawnTile(state, rng);
    state = spawnTile(state, rng);
    return state;
  }

  function toGrid(state) {
    const grid = Array.from({ length: state.size }, () =>
      Array(state.size).fill(null)
    );
    for (const tile of state.tiles) grid[tile.r][tile.c] = tile;
    return grid;
  }

  function emptyCells(state) {
    const grid = toGrid(state);
    const cells = [];
    for (let r = 0; r < state.size; r++) {
      for (let c = 0; c < state.size; c++) {
        if (!grid[r][c]) cells.push([r, c]);
      }
    }
    return cells;
  }

  // Adds a 2 (90%) or a 4 (10%) to a random empty cell.
  function spawnTile(state, rng = Math.random) {
    const cells = emptyCells(state);
    if (!cells.length) return state;
    const [r, c] = cells[Math.floor(rng() * cells.length)];
    const tile = { id: state.nextId, value: rng() < 0.9 ? 2 : 4, r, c, isNew: true };
    return { ...state, tiles: [...state.tiles, tile], nextId: state.nextId + 1 };
  }

  function hasMoves(state) {
    if (state.tiles.length < state.size * state.size) return true;
    const grid = toGrid(state);
    for (let r = 0; r < state.size; r++) {
      for (let c = 0; c < state.size; c++) {
        const value = grid[r][c].value;
        if (c + 1 < state.size && grid[r][c + 1].value === value) return true;
        if (r + 1 < state.size && grid[r + 1][c].value === value) return true;
      }
    }
    return false;
  }

  // "won" shows the win screen (once), "over" the game-over screen.
  // Reaching 2048 on the final move counts as a win, not a loss.
  function status(state) {
    if (state.won && !state.keepPlaying) return "won";
    if (state.over) return "over";
    return "playing";
  }

  // Slides every tile in a direction. Returns the new state, whether anything
  // moved, the points gained, and the tiles that were merged away (with the
  // cell they slid into) so the UI can animate them before removing them.
  function move(state, direction, rng = Math.random) {
    const vector = VECTORS[direction];
    if (!vector || status(state) !== "playing") {
      return { state, moved: false, gained: 0, removed: [] };
    }

    const n = state.size;
    const grid = toGrid(state);
    const forward = vector[0] + vector[1] > 0;
    const tiles = [];
    const removed = [];
    let nextId = state.nextId;
    let gained = 0;
    let won = state.won;
    let moved = false;

    for (let line = 0; line < n; line++) {
      // Cells of this row or column, starting at the edge tiles move towards.
      const cells = [];
      for (let i = 0; i < n; i++) {
        const k = forward ? n - 1 - i : i;
        cells.push(vector[0] !== 0 ? [k, line] : [line, k]);
      }
      const lineTiles = cells.map(([r, c]) => grid[r][c]).filter(Boolean);

      let target = 0;
      for (let i = 0; i < lineTiles.length; i++) {
        const [r, c] = cells[target++];
        const a = lineTiles[i];
        const b = lineTiles[i + 1];

        if (b && b.value === a.value) {
          // Each tile merges at most once per move.
          const value = a.value * 2;
          gained += value;
          if (value === WIN_VALUE) won = true;
          removed.push({ ...a, r, c }, { ...b, r, c });
          tiles.push({ id: nextId++, value, r, c, merged: true });
          moved = true;
          i++;
        } else {
          if (a.r !== r || a.c !== c) moved = true;
          tiles.push({ id: a.id, value: a.value, r, c });
        }
      }
    }

    if (!moved) return { state, moved: false, gained: 0, removed: [] };

    let next = {
      ...state,
      tiles,
      score: state.score + gained,
      won,
      nextId,
    };
    next = spawnTile(next, rng);
    next.over = !hasMoves(next);
    return { state: next, moved: true, gained, removed };
  }

  function keepPlaying(state) {
    return { ...state, keepPlaying: true };
  }

  // Checks a state loaded from storage. Returns null for anything malformed,
  // so a corrupt or outdated save starts a new game instead of breaking.
  function validate(data) {
    try {
      if (!data || typeof data !== "object") return null;
      const { size, tiles, score, nextId } = data;
      if (!Number.isInteger(size) || size < 2 || size > 8) return null;
      if (!Array.isArray(tiles) || !Number.isInteger(score) || score < 0) return null;
      if (!Number.isInteger(nextId)) return null;
      const seen = new Set();
      const ids = new Set();
      for (const t of tiles) {
        const ok =
          t && Number.isInteger(t.id) && t.id < nextId && !ids.has(t.id) &&
          Number.isInteger(t.r) && t.r >= 0 && t.r < size &&
          Number.isInteger(t.c) && t.c >= 0 && t.c < size &&
          Number.isInteger(t.value) && t.value >= 2 && (t.value & (t.value - 1)) === 0;
        if (!ok || seen.has(t.r * size + t.c)) return null;
        seen.add(t.r * size + t.c);
        ids.add(t.id);
      }
      return {
        size,
        tiles: tiles.map(({ id, value, r, c }) => ({ id, value, r, c })),
        score,
        won: data.won === true,
        keepPlaying: data.keepPlaying === true,
        over: data.over === true,
        nextId,
      };
    } catch (e) {
      return null;
    }
  }

  const api = { SIZE, WIN_VALUE, newGame, move, keepPlaying, status, hasMoves, spawnTile, validate };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Game = api;
})(this);
