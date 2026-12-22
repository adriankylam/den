// Browser UI: rendering, input, and saving. The rules live in game.js.
(function () {
  "use strict";

  const SAVE_KEY = "2048:game";
  const BEST_KEY = "2048:best"; // the 4×4 best; other sizes use "2048:best:<n>"
  const PREFS_KEY = "2048:prefs";
  const SPEEDS = { normal: 120, fast: 60, off: 0 };

  // Options (common/options.*.js): board size, motion, helpers, tile colours.
  const DEFAULTS = { size: 4, anim: "normal", bump: true, undo: true, tiles: "blue", confirm: true, swipe: "normal" };
  const opts = window.KibbleOptions ? window.KibbleOptions.create({
    game: "2048", name: "2048", prefsKey: PREFS_KEY, defaults: DEFAULTS,
    sections: [
      { title: "Game", items: [
        { type: "seg", key: "size", label: "Board size", hint: "Bigger boards are easier and longer. Each size keeps its own best score.", choices: [[3, "3×3"], [4, "4×4"], [5, "5×5"], [6, "6×6"]] },
        { type: "switch", key: "undo", label: "Undo", hint: "Take back your last move (U or Z)." },
        { type: "switch", key: "confirm", label: "Ask before a new game", hint: "So a stray tap doesn't throw away a good run." },
        { type: "seg", key: "swipe", label: "Swipe distance", hint: "How far a finger has to move to count as a swipe.", choices: [["short", "Short"], ["normal", "Normal"], ["long", "Long"]] },
      ] },
      { title: "Look and motion", items: [
        { type: "seg", key: "tiles", label: "Tile colours", hint: "Contrast uses bold, colour-blind-friendly steps.", choices: [["blue", "Blue"], ["warm", "Warm"], ["contrast", "Contrast"]] },
        { type: "seg", key: "anim", label: "Animations", hint: "How fast tiles slide and merge.", choices: [["normal", "Normal"], ["fast", "Fast"], ["off", "Off"]] },
        { type: "switch", key: "bump", label: "Show points gained", hint: "A +N pops up by the score after each merge." },
      ] },
    ],
    onChange: (key) => onOption(key),
    data: { prefixes: ["2048"], stats: ["2048:best*"], statsLabel: "Reset best scores", statsHint: "Set the best score for every board size back to 0.", statsConfirm: "Reset your best 2048 scores?" },
  }) : null;
  const prefs = opts ? opts.prefs : { ...DEFAULTS };
  let slideMs = SPEEDS[prefs.anim] ?? 120;

  const board = document.getElementById("board");
  const tileLayer = document.getElementById("tiles");
  const scoreEl = document.getElementById("score");
  const bestEl = document.getElementById("best");
  const bumpEl = document.getElementById("bump");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const continueBtn = document.getElementById("continue");
  const announcer = document.getElementById("announcer");

  const storage = (() => {
    try {
      const s = window.localStorage;
      s.setItem("2048:test", "1");
      s.removeItem("2048:test");
      return s;
    } catch (e) {
      return null; // Private mode or storage disabled: play without saving.
    }
  })();

  let state = load() || Game.newGame(Math.random, sizeOf(prefs.size));
  // A saved game keeps its own size.
  if (state.size !== prefs.size && opts) { prefs.size = state.size; opts.save(); opts.refresh(); }
  let best = Math.max(readBest(), state.score);
  let prev = null; // the state before the last move, for Undo
  const elements = new Map(); // tile id -> element
  const undoBtn = document.getElementById("undo");

  function sizeOf(n) { return [3, 4, 5, 6].includes(n) ? n : 4; }
  function bestKey() { return state && state.size !== 4 ? BEST_KEY + ":" + state.size : BEST_KEY; }

  // --- Storage ---

  function load() {
    if (!storage) return null;
    try {
      return Game.validate(JSON.parse(storage.getItem(SAVE_KEY)));
    } catch (e) {
      return null;
    }
  }

  function readBest() {
    const value = storage ? Number(storage.getItem(bestKey())) : 0;
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  function save() {
    if (!storage) return;
    storage.setItem(SAVE_KEY, JSON.stringify(state));
    storage.setItem(bestKey(), String(best));
  }

  // --- Rendering ---

  function place(el, tile) {
    el.style.setProperty("--r", tile.r);
    el.style.setProperty("--c", tile.c);
  }

  function createTile(tile, animate) {
    const el = document.createElement("div");
    el.className = "tile";
    el.textContent = tile.value;
    el.dataset.value = tile.value > Game.WIN_VALUE ? "super" : tile.value;
    el.dataset.digits = String(tile.value).length;
    if (animate && tile.merged) el.classList.add("merged");
    if (animate && tile.isNew) el.classList.add("new");
    place(el, tile);
    tileLayer.appendChild(el);
    return el;
  }

  function render(removed, animate) {
    // Tiles that merged away slide into their target, then disappear.
    for (const tile of removed) {
      const el = elements.get(tile.id);
      if (!el) continue;
      elements.delete(tile.id);
      el.style.zIndex = 0;
      place(el, tile);
      setTimeout(() => el.remove(), slideMs);
    }

    for (const tile of state.tiles) {
      const el = elements.get(tile.id);
      if (el) place(el, tile);
      else elements.set(tile.id, createTile(tile, animate));
    }

    undoBtn.hidden = !prefs.undo;
    undoBtn.disabled = !prev;
    scoreEl.textContent = state.score;
    bestEl.textContent = best;
    board.setAttribute("aria-label", describeBoard());
    renderOverlay();
  }

  var lastStatus = null; // var: render() can run before this line

  function renderOverlay() {
    const s = Game.status(state);
    // Count a win or a loss when it happens, not when a finished game is reopened.
    if (lastStatus !== null && s !== lastStatus && s !== "playing" && window.MiniStats) {
      window.MiniStats.event(s === "won" ? "game_won" : "game_lost", "2048");
    }
    lastStatus = s;
    overlay.hidden = s === "playing";
    if (s === "won") {
      overlayTitle.textContent = "You made 2048!";
      continueBtn.hidden = state.over; // Nothing to continue if no moves remain.
      announcer.textContent = "You made 2048! Final score " + state.score;
    } else if (s === "over") {
      overlayTitle.textContent = "No more moves";
      continueBtn.hidden = true;
      announcer.textContent = "Game over. Final score " + state.score;
    }
  }

  function describeBoard() {
    const rows = [];
    for (let r = 0; r < state.size; r++) {
      const row = [];
      for (let c = 0; c < state.size; c++) {
        const tile = state.tiles.find((t) => t.r === r && t.c === c);
        row.push(tile ? tile.value : "empty");
      }
      rows.push(row.join(", "));
    }
    return "Game board. " + rows.join("; ");
  }

  function showBump(gained) {
    if (!gained || !prefs.bump) return;
    bumpEl.textContent = "+" + gained;
    bumpEl.classList.remove("show");
    void bumpEl.offsetWidth; // Restart the animation.
    bumpEl.classList.add("show");
  }

  // --- Actions ---

  function move(direction) {
    const result = Game.move(state, direction);
    if (!result.moved) return;
    prev = { state, best };
    state = result.state;
    best = Math.max(best, state.score);
    save();
    render(result.removed, true);
    showBump(result.gained);
  }

  function inProgress() {
    return state.score > 0 && Game.status(state) === "playing";
  }

  function restart(ask = true) {
    if (ask && prefs.confirm && inProgress() && !confirm("Start a new game? This one will be lost.")) return false;
    clearTiles();
    prev = null;
    state = Game.newGame(Math.random, sizeOf(prefs.size));
    best = Math.max(readBest(), 0);
    layout();
    save();
    render([], true);
    announcer.textContent = "New game";
    return true;
  }

  function clearTiles() {
    for (const el of elements.values()) el.remove();
    elements.clear();
  }

  function undo() {
    if (!prev || !prefs.undo) return;
    state = prev.state;
    best = prev.best;
    prev = null;
    clearTiles();
    save();
    render([], false);
    announcer.textContent = "Move undone";
  }

  // The grid of empty cells and the size and speed CSS needs.
  function layout() {
    const n = state.size;
    board.style.setProperty("--n", n);
    const cells = board.querySelector(".cells");
    if (cells.children.length !== n * n) cells.innerHTML = "<div></div>".repeat(n * n);
    const root = document.documentElement;
    root.style.setProperty("--slide", slideMs + "ms");
    root.dataset.tiles = prefs.tiles;
    root.classList.toggle("no-anim", prefs.anim === "off");
  }

  function onOption(key) {
    if (key === "anim") slideMs = SPEEDS[prefs.anim] ?? 120;
    if (key === "size" && prefs.size !== state.size) {
      if (!restart()) { prefs.size = state.size; opts.save(); opts.refresh(); }
      return;
    }
    layout();
    render([], false);
  }

  function keepGoing() {
    state = Game.keepPlaying(state);
    save();
    renderOverlay();
    board.focus();
  }

  // --- Input ---

  const KEYS = {
    ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  };
  // Physical key positions, so WASD works on any keyboard layout.
  const CODES = { KeyW: "up", KeyS: "down", KeyA: "left", KeyD: "right" };

  document.addEventListener("keydown", (event) => {
    if (event.target.closest && event.target.closest("dialog")) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === "KeyZ") { event.preventDefault(); undo(); return; }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if ((event.code === "KeyU" || event.code === "KeyZ") && !(event.target.closest && event.target.closest("input, select, textarea"))) { event.preventDefault(); undo(); return; }
    if (event.target.closest && event.target.closest("button, a")) {
      if (!KEYS[event.key]) return; // Let Enter/Space activate buttons.
    }
    const direction = KEYS[event.key] || CODES[event.code];
    if (!direction) return;
    event.preventDefault();
    move(direction);
  });

  // Swipe with a finger, pen, or mouse drag on the board.
  let start = null;
  board.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.target.closest("button")) return;
    start = { x: event.clientX, y: event.clientY };
  });
  board.addEventListener("pointerup", (event) => {
    if (!start || !event.isPrimary) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    start = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < ({ short: 14, normal: 24, long: 44 }[prefs.swipe] || 24)) return;
    if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? "right" : "left");
    else move(dy > 0 ? "down" : "up");
  });
  board.addEventListener("pointercancel", () => { start = null; });

  document.getElementById("new-game").addEventListener("click", () => restart());
  document.getElementById("retry").addEventListener("click", () => restart(false));
  undoBtn.addEventListener("click", undo);
  continueBtn.addEventListener("click", keepGoing);

  layout();
  render([], false);
})();

