/*!
 * Tricks (formerly Caret, Vimbo and OpenVim) Vim engine: a small Vim emulator with no dependencies.
 * Keeps the text model apart from any view. MIT licensed.
 *
 * Usage:
 *   const vim = new OpenVim.Vim('Hello world');
 *   vim.feed('w'); vim.feed('d'); vim.feed('w');
 *   vim.text(); // "Hello "
 *
 * Keys are strings: single characters ("a", "$", "ä"), or names:
 * Esc, Enter, Backspace, Delete, Tab, ArrowLeft/Right/Up/Down, Home, End,
 * and ctrl-x for Ctrl combinations (ctrl-v, ctrl-r, ctrl-d, ctrl-u, ctrl-w...).
 */
(function (root) {
  'use strict';

  const WORD_RE = /[\p{L}\p{N}_]/u;
  const SHIFTWIDTH = 4;
  const HALF_PAGE = 10;
  const OPERATORS = ['d', 'c', 'y', '>', '<', 'g~', 'gu', 'gU', '='];
  const ARG_MOTIONS = ['f', 'F', 't', 'T', '`', "'"];
  const PAIRS = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<' };
  const OPENERS = '([{<';

  function charClass(ch, big) {
    if (ch === undefined || ch === ' ' || ch === '\t' || ch === '\n') return 0;
    if (big) return 1;
    return WORD_RE.test(ch) ? 1 : 2;
  }

  function isDigit(k) { return typeof k === 'string' && k.length === 1 && k >= '0' && k <= '9'; }
  function isPrintable(k) { return typeof k === 'string' && [...k].length === 1; }
  function cmpPos(a, b) { return a.row - b.row || a.col - b.col; }
  function firstNonBlank(line) { const m = /\S/.exec(line); return m ? m.index : Math.max(0, line.length - 1); }
  function lastNonBlank(line) { const m = /\S\s*$/.exec(line); return m ? m.index : 0; }

  /** Turn a Vim (magic) pattern into a JS RegExp. Returns null if invalid. */
  function vimRegex(pat, smart) {
    let out = '';
    let ignore = false;
    let force = false;
    for (let i = 0; i < pat.length; i++) {
      const ch = pat[i];
      if (ch === '\\' && i + 1 < pat.length) {
        const n = pat[++i];
        if (n === '<' || n === '>') out += '\\b';
        else if ('(|)+?{}'.includes(n)) out += n;
        else if (n === '=') out += '?';
        else if (n === 'c') ignore = true;
        else if (n === 'C') force = true;
        else if ('sSdDwWntaA'.includes(n)) out += n === 'a' ? '[A-Za-z]' : n === 'A' ? '[^A-Za-z]' : '\\' + n;
        else out += '\\' + n;
      } else if ('()|+?{}'.includes(ch)) {
        out += '\\' + ch;
      } else {
        out += ch;
      }
    }
    if (smart && !force && !/[A-Z]/.test(pat)) ignore = true;
    try { return new RegExp(out, ignore ? 'gi' : 'g'); } catch (e) { return null; }
  }

  /** Convert a Vim replacement string to a JS replacement string. */
  function vimReplacement(rep) {
    let out = '';
    for (let i = 0; i < rep.length; i++) {
      const ch = rep[i];
      if (ch === '\\' && i + 1 < rep.length) {
        const n = rep[++i];
        if (isDigit(n)) out += n === '0' ? '$&' : '$' + n;
        else if (n === 'n' || n === 'r') out += '\n';
        else if (n === 't') out += '\t';
        else if (n === '$') out += '$$';
        else out += n;
      } else if (ch === '&') out += '$&';
      else if (ch === '$') out += '$$';
      else out += ch;
    }
    return out;
  }

  class Vim {
    constructor(text, options) {
      this.options = Object.assign({ smartcase: true }, options || {});
      this.listeners = [];
      this.registers = {};
      this.macros = {};
      this.reset(text || '');
    }

    /* ---------- public API ---------- */

    reset(text, row, col) {
      this.lines = String(text).replace(/\r\n?/g, '\n').split('\n');
      this.row = 0; this.col = 0;
      this.mode = 'normal';
      this.pending = [];
      this.undoStack = []; this.redoStack = [];
      this.marks = {};
      this.lastFind = null;
      this.lastSearch = null;
      this.hlsearch = false;
      this.lastChange = null;
      this.dotRec = null;
      this.recording = null; this.macroBuf = []; this.lastMacro = null;
      this.message = ''; this.messageType = 'info';
      this.anchor = null; this.wantCol = 0;
      this.cmdline = null;
      this.session = null;
      this.replaceBackup = null;
      this.lastVisual = null;
      this.keyCount = 0;
      this.depth = 0;
      this._pre = null;
      if (row !== undefined) this.setCursor(row, col || 0);
      this.emit();
    }

    text() { return this.lines.join('\n'); }

    setCursor(row, col) {
      this.row = Math.max(0, Math.min(row, this.lines.length - 1));
      this.col = Math.max(0, col);
      this.clampCol();
      this.wantCol = this.col;
    }

    on(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter(f => f !== fn); }; }
    emit() { for (const fn of this.listeners) fn(this); }

    isNormal() { return this.mode === 'normal'; }
    isInsert() { return this.mode === 'insert'; }
    isVisual() { return this.mode === 'visual' || this.mode === 'vline' || this.mode === 'vblock'; }

    feed(key) {
      if (Array.isArray(key)) { key.forEach(k => this.feed(k)); return; }
      if (!key) return;
      this.keyCount++;
      if (this.recording) this.macroBuf.push(key);
      this.message = '';
      this.key(key);
      this.emit();
    }

    /** Feed a string of characters, one key per character. */
    type(str) { for (const ch of str) this.feed(ch); }

    modeLabel() {
      switch (this.mode) {
        case 'insert': return this.session && this.session.block ? '-- INSERT --' : '-- INSERT --';
        case 'replace': return '-- REPLACE --';
        case 'visual': return '-- VISUAL --';
        case 'vline': return '-- VISUAL LINE --';
        case 'vblock': return '-- VISUAL BLOCK --';
        default: return '';
      }
    }

    /** Pending keys, for a "showcmd" display. */
    showcmd() { return this.pending.join('').replace(/ctrl-(\w)/g, '^$1'); }

    /** Visual selection, as one range per row: [{row, start, end}] with end exclusive. */
    selection() {
      if (!this.isVisual()) return [];
      const r = this.visualRange();
      const out = [];
      for (let row = r.start.row; row <= r.end.row; row++) {
        const len = this.lines[row].length;
        if (r.type === 'line') out.push({ row, start: 0, end: len + 1 });
        else if (r.type === 'block') {
          const end = r.toEol ? len + 1 : Math.min(r.c2 + 1, len + 1);
          out.push({ row, start: Math.min(r.c1, len), end: Math.max(Math.min(r.c1, len), end) });
        } else {
          const s = row === r.start.row ? r.start.col : 0;
          const e = row === r.end.row ? r.end.col + 1 : len + 1;
          out.push({ row, start: s, end: e });
        }
      }
      return out;
    }

    /** Search matches for highlighting: [{row, start, end}]. */
    matches() {
      if (!this.hlsearch || !this.lastSearch) return [];
      const re = vimRegex(this.lastSearch.pattern, this.options.smartcase);
      if (!re) return [];
      const out = [];
      this.lines.forEach((line, row) => {
        re.lastIndex = 0; let m;
        while ((m = re.exec(line))) {
          if (m[0].length === 0) { re.lastIndex++; continue; }
          out.push({ row, start: m.index, end: m.index + m[0].length });
        }
      });
      return out;
    }

    /* ---------- dispatch ---------- */

    key(k) {
      if (k === 'ctrl-[' || k === 'ctrl-c') k = 'Esc';
      const resting = this.mode === 'normal' || this.isVisual();
      if (resting && !this._pre && this.depth === 0) this._pre = this.snapshot();

      switch (this.mode) {
        case 'insert': case 'replace': this.insertKey(k); break;
        case 'cmdline': this.cmdlineKey(k); break;
        default: this.normalKey(k);
      }

      if (this.depth === 0 && (this.mode === 'normal' || this.isVisual()) && this.pending.length === 0) {
        if (this._pre && !this._skipUndo && this._pre.text !== this.text()) {
          this.undoStack.push(this._pre);
          if (this.undoStack.length > 500) this.undoStack.shift();
          this.redoStack = [];
        }
        this._pre = null; this._skipUndo = false;
      }
    }

    snapshot() { return { text: this.text(), row: this.row, col: this.col }; }
    restore(s) { this.lines = s.text.split('\n'); this.row = s.row; this.col = s.col; this.clampRow(); this.clampCol(); }

    say(msg, type) { this.message = msg; this.messageType = type || 'info'; }
    fail(msg) { if (msg) this.say(msg, 'error'); return false; }

    /* ---------- normal & visual mode ---------- */

    normalKey(k) {
      if (k === 'Esc') {
        if (this.pending.length) { this.pending = []; return; }
        if (this.isVisual()) { this.exitVisual(); return; }
        return;
      }
      this.pending.push(k);
      const res = this.parse(this.pending);
      if (res.status === 'incomplete') return;
      const keys = this.pending.slice();
      this.pending = [];
      if (res.status === 'invalid') return;
      this.run(res.cmd, keys);
    }

    /** Parse pending keys into a command. */
    parse(keys) {
      const visual = this.isVisual();
      let i = 0;
      const cmd = { reg: null, count: 0, count2: 0 };
      const more = () => ({ status: 'incomplete' });
      const bad = () => ({ status: 'invalid' });
      if (keys[i] === '"') {
        if (i + 1 >= keys.length) return more();
        if (!/^[a-zA-Z0-9"\-_+*.:/]$/.test(keys[i + 1])) return bad();
        cmd.reg = keys[i + 1]; i += 2;
      }
      let n = '';
      while (i < keys.length && isDigit(keys[i]) && (n !== '' || keys[i] !== '0')) n += keys[i++];
      cmd.count = n ? parseInt(n, 10) : 0;
      if (i >= keys.length) return more();
      cmd.countKeysEnd = i;

      let k = keys[i];
      // Two-key prefixes
      if (k === 'g' || k === 'z' || k === '[' || k === ']' || k === 'Z') {
        if (i + 1 >= keys.length) return more();
        k = k + keys[i + 1];
        i++;
      }

      // Operators
      if (OPERATORS.includes(k) && !(visual)) {
        cmd.type = 'op'; cmd.op = k; i++;
        let n2 = '';
        while (i < keys.length && isDigit(keys[i]) && (n2 !== '' || keys[i] !== '0')) n2 += keys[i++];
        cmd.count2 = n2 ? parseInt(n2, 10) : 0;
        if (i >= keys.length) return more();
        let m = keys[i];
        // doubled operator: dd, cc, yy, >>, <<, g~~, guu, gUU, g~g~
        const last = k[k.length - 1];
        if (m === last || (k.length === 2 && m === 'g' && keys[i + 1] === last) || (k.length === 2 && m === 'g' && i + 1 >= keys.length)) {
          if (m === 'g' && k.length === 2 && i + 1 >= keys.length) return more();
          cmd.motion = { name: '_line' };
          return { status: 'done', cmd };
        }
        if (m === 'i' || m === 'a') {
          if (i + 1 >= keys.length) return more();
          cmd.object = { kind: m, ch: keys[i + 1] };
          return { status: 'done', cmd };
        }
        const mr = this.parseMotion(keys, i);
        if (mr.status !== 'done') return mr;
        cmd.motion = mr.motion;
        return { status: 'done', cmd };
      }

      // Visual-mode text objects
      if (visual && (k === 'i' || k === 'a') && this.mode !== 'vblock') {
        if (i + 1 >= keys.length) return more();
        cmd.type = 'vobject'; cmd.object = { kind: k, ch: keys[i + 1] };
        return { status: 'done', cmd };
      }

      // Plain motions
      const mr = this.parseMotion(keys, i, k);
      if (mr.status === 'done') { cmd.type = 'motion'; cmd.motion = mr.motion; return { status: 'done', cmd }; }
      if (mr.status === 'incomplete') return mr;

      // Commands that take a character argument
      if (['r', 'm', 'q', '@'].includes(k) && !(k === 'q' && this.recording)) {
        if (i + 1 >= keys.length) return more();
        cmd.type = 'cmd'; cmd.name = k; cmd.arg = keys[i + 1];
        return { status: 'done', cmd };
      }
      cmd.type = 'cmd'; cmd.name = k;
      return { status: 'done', cmd };
    }

    parseMotion(keys, i, pre) {
      let k = pre || keys[i];
      if (!pre && (k === 'g' || k === '[' || k === ']')) {
        if (i + 1 >= keys.length) return { status: 'incomplete' };
        k = k + keys[i + 1];
      }
      const simple = ['h', 'j', 'k', 'l', 'w', 'W', 'b', 'B', 'e', 'E', '0', '^', '$', 'G', 'H', 'M', 'L',
        ';', ',', '%', 'n', 'N', '*', '#', '{', '}', '|', '_', '-', '+', 'Enter', 'Backspace', ' ',
        'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'ctrl-d', 'ctrl-u',
        'gg', 'ge', 'gE', 'g_', 'g0', 'g$', 'gj', 'gk', '[(', '[{', '])', ']}'];
      if (simple.includes(k)) return { status: 'done', motion: { name: k } };
      const argIdx = i;
      if (ARG_MOTIONS.includes(k)) {
        if (argIdx + 1 >= keys.length) return { status: 'incomplete' };
        const arg = keys[argIdx + 1];
        if (!isPrintable(arg) && arg !== 'Enter') return { status: 'invalid' };
        return { status: 'done', motion: { name: k, arg } };
      }
      if (k === '/' || k === '?') return { status: 'done', motion: { name: k } };
      return { status: 'nomotion' };
    }

    /* ---------- running commands ---------- */

    run(cmd, keys) {
      const count = cmd.count || 0;
      if (cmd.type === 'motion') {
        const m = cmd.motion;
        if (m.name === '/' || m.name === '?') { this.openCmdline(m.name); return; }
        if (this.isVisual() && this.mode === 'vblock' && m.name === '$') {
          this.blockEol = true;
        } else if (this.isVisual() && this.mode === 'vblock' && m.name !== 'j' && m.name !== 'k') {
          this.blockEol = false;
        }
        const target = this.motion(m, count, false);
        if (!target) return;
        if (target.jump) this.marks["'"] = { row: this.row, col: this.col };
        this.row = target.row; this.col = target.col;
        this.clampCol();
        if (!target.keepWant) this.wantCol = target.wantCol !== undefined ? target.wantCol : this.col;
        return;
      }
      if (cmd.type === 'op') { this.runOperator(cmd, keys); return; }
      if (cmd.type === 'vobject') { this.visualObject(cmd.object, count); return; }
      if (this.isVisual()) { this.runVisual(cmd, keys); return; }
      this.runCommand(cmd, keys);
    }

    /** Remember a change for the . command. */
    recordChange(cmd, keys) {
      if (this.depth > 0 && this.replayingDot) return;
      const body = keys.slice(cmd.countKeysEnd || 0);
      const rec = { reg: cmd.reg, count: cmd.count, keys: body };
      if (this.mode === 'insert' || this.mode === 'replace') { this.dotRec = rec; rec.insert = []; }
      else this.lastChange = rec;
    }

    runCommand(cmd, keys) {
      const c = cmd.count || 0;
      const n = c || 1;
      const line = this.lines[this.row];
      switch (cmd.name) {
        case 'i': this.startInsert(n, 'i'); break;
        case 'a': if (line.length) this.col++; this.startInsert(n, 'a'); break;
        case 'I': this.col = /\S/.test(line) ? firstNonBlank(line) : line.length; this.startInsert(n, 'I'); break;
        case 'gI': this.col = 0; this.startInsert(n, 'I'); break;
        case 'A': this.col = line.length; this.startInsert(n, 'A'); break;
        case 'o': this.openLine(1); this.startInsert(n, 'o'); break;
        case 'O': this.openLine(0); this.startInsert(n, 'O'); break;
        case 'R': this.replaceBackup = []; this.mode = 'replace'; this.session = { count: n, kind: 'R', keys: [] }; break;
        case 'v': case 'V': case 'ctrl-v': this.enterVisual(cmd.name, c); return;
        case 'gv': if (this.lastVisual) { this.mode = this.lastVisual.mode; this.anchor = { ...this.lastVisual.anchor }; this.row = this.lastVisual.row; this.col = this.lastVisual.col; this.clampRow(); this.clampCol(); } return;
        case 'x': if (!line.length) return; this.opOnMotion('d', { name: 'l' }, n, cmd.reg); break;
        case 'Delete': if (!line.length) return; this.opOnMotion('d', { name: 'l' }, n, cmd.reg); break;
        case 'X': if (this.col === 0) return; this.opOnMotion('d', { name: 'h' }, n, cmd.reg); break;
        case 'D': this.opOnMotion('d', { name: '$' }, n, cmd.reg); break;
        case 'C': this.opOnMotion('c', { name: '$' }, n, cmd.reg); break;
        case 's': if (!line.length) { this.startInsert(1, 'i'); break; } this.opOnMotion('c', { name: 'l' }, n, cmd.reg); break;
        case 'S': this.opOnMotion('c', { name: '_line' }, n, cmd.reg); break;
        case 'Y': this.opOnMotion('y', { name: '_line' }, n, cmd.reg); return;
        case 'p': case 'P': case 'gp': case 'gP': this.put(cmd.name, n, cmd.reg); break;
        case 'J': case 'gJ': if (!this.join(this.row, Math.max(2, n), cmd.name === 'J')) return; break;
        case 'r': if (!this.replaceChars(cmd.arg, n)) return; break;
        case '~': this.tildeChars(n); break;
        case 'u': this.undo(n); this._skipUndo = true; return;
        case 'ctrl-r': this.redo(n); this._skipUndo = true; return;
        case 'U': this.say('U (undo line) is not supported here; use u.'); return;
        case '.': this.repeatDot(c); return;
        case 'q':
          if (this.recording) { this.stopRecording(); return; }
          if (!/^[a-zA-Z0-9"]$/.test(cmd.arg)) return;
          this.recording = cmd.arg; this.macroBuf = []; return;
        case '@': this.playMacro(cmd.arg, n); return;
        case 'm': if (/^[a-zA-Z]$/.test(cmd.arg)) this.marks[cmd.arg] = { row: this.row, col: this.col }; return;
        case ':': this.openCmdline(':', c ? '.,.+' + (c - 1) : ''); return;
        case 'zz': case 'zt': case 'zb': case 'ctrl-e': case 'ctrl-y': case 'ctrl-l': return;
        case 'ZZ': case 'ZQ': this.say('In real Vim, ' + cmd.name + ' saves/quits. Here there is nothing to quit.'); return;
        case 'ctrl-a': case 'ctrl-x': if (!this.increment(cmd.name === 'ctrl-a' ? n : -n)) return; break;
        default: return;
      }
      this.recordChange(cmd, keys);
    }

    /* ---------- motions ---------- */

    lineLen(r) { return this.lines[r].length; }
    lastRow() { return this.lines.length - 1; }
    clampRow() { this.row = Math.max(0, Math.min(this.row, this.lastRow())); }
    clampCol() {
      const len = this.lineLen(this.row);
      const max = (this.mode === 'insert' || this.mode === 'replace' || (this.isVisual())) ? len : Math.max(0, len - 1);
      if (this.isVisual() && len > 0) { this.col = Math.max(0, Math.min(this.col, len - 1)); return; }
      this.col = Math.max(0, Math.min(this.col, max));
    }

    nextPos(p) {
      if (p.col < this.lineLen(p.row)) return { row: p.row, col: p.col + 1 };
      if (p.row < this.lastRow()) return { row: p.row + 1, col: 0 };
      return null;
    }
    prevPos(p) {
      if (p.col > 0) return { row: p.row, col: p.col - 1 };
      if (p.row > 0) return { row: p.row - 1, col: this.lineLen(p.row - 1) };
      return null;
    }
    cls(p, big) {
      const line = this.lines[p.row];
      if (p.col >= line.length) return line.length === 0 ? 3 : 0;
      return charClass(line[p.col], big);
    }

    wordForward(start, count, big, forOp) {
      let p = { ...start };
      for (let n = 0; n < count; n++) {
        const lastIter = n === count - 1;
        const c = this.cls(p, big);
        if (c !== 0) {
          for (;;) {
            const q = this.nextPos(p);
            if (!q) return { ...p, col: this.lineLen(p.row), end: true };
            p = q;
            if (c === 3 || this.cls(p, big) !== c) break;
          }
        }
        while (this.cls(p, big) === 0) {
          if (forOp && lastIter && p.col >= this.lineLen(p.row) && p.row < this.lastRow()) return p;
          const q = this.nextPos(p);
          if (!q) return { ...p, end: true };
          p = q;
        }
      }
      return p;
    }

    wordEnd(start, count, big, noFirstStep) {
      let p = { ...start };
      for (let n = 0; n < count; n++) {
        if (!(noFirstStep && n === 0)) {
          const q = this.nextPos(p);
          if (!q) return p;
          p = q;
          while (this.cls(p, big) === 0 || this.cls(p, big) === 3) {
            const r = this.nextPos(p);
            if (!r) return p;
            p = r;
          }
        }
        const c = this.cls(p, big);
        for (;;) {
          const q = this.nextPos(p);
          if (!q || this.cls(q, big) !== c) break;
          p = q;
        }
      }
      return p;
    }

    wordBack(start, count, big) {
      let p = { ...start };
      for (let n = 0; n < count; n++) {
        let q = this.prevPos(p);
        if (!q) return p;
        p = q;
        while (this.cls(p, big) === 0) {
          q = this.prevPos(p);
          if (!q) return p;
          p = q;
        }
        const c = this.cls(p, big);
        if (c === 3) continue;
        for (;;) {
          q = this.prevPos(p);
          if (!q || this.cls(q, big) !== c) break;
          p = q;
        }
      }
      return p;
    }

    wordEndBack(start, count, big) {
      let p = { ...start };
      for (let n = 0; n < count; n++) {
        const c = this.cls(p, big);
        if (c === 1 || c === 2) {
          for (;;) {
            const q = this.prevPos(p);
            if (!q) return { row: 0, col: 0 };
            p = q;
            if (this.cls(p, big) !== c) break;
          }
        } else {
          const q = this.prevPos(p);
          if (!q) return { row: 0, col: 0 };
          p = q;
        }
        while (this.cls(p, big) === 0) {
          const q = this.prevPos(p);
          if (!q) return { row: 0, col: 0 };
          p = q;
        }
      }
      return p;
    }

    findChar(kind, ch, count, repeat) {
      const line = this.lines[this.row];
      let col = this.col;
      const fwd = kind === 'f' || kind === 't';
      for (let n = 0; n < count; n++) {
        let start = fwd ? col + 1 : col - 1;
        if (repeat && n === 0 && (kind === 't' || kind === 'T')) start = fwd ? col + 2 : col - 2;
        let found = -1;
        if (fwd) found = line.indexOf(ch, start);
        else if (start >= 0) found = line.lastIndexOf(ch, start);
        if (found < 0) return null;
        col = found;
      }
      if (kind === 't') col--;
      if (kind === 'T') col++;
      return col;
    }

    matchPair(p) {
      const line = this.lines[p.row];
      let col = p.col;
      while (col < line.length && !'()[]{}'.includes(line[col])) col++;
      if (col >= line.length) return null;
      const ch = line[col];
      const other = PAIRS[ch];
      const fwd = OPENERS.includes(ch);
      let depth = 0;
      let q = { row: p.row, col };
      for (;;) {
        const c = this.lines[q.row][q.col];
        if (c === ch) depth++;
        else if (c === other) { depth--; if (depth === 0) return q; }
        q = fwd ? this.nextPos(q) : this.prevPos(q);
        if (!q) return null;
      }
    }

    unmatched(open, fwd) {
      const close = PAIRS[open];
      const target = fwd ? close : open;
      const opposite = fwd ? open : close;
      let depth = 0;
      let q = { row: this.row, col: this.col };
      for (;;) {
        q = fwd ? this.nextPos(q) : this.prevPos(q);
        if (!q) return null;
        const c = this.lines[q.row][q.col];
        if (c === opposite) depth++;
        else if (c === target) { if (depth === 0) return q; depth--; }
      }
    }

    wordUnderCursor() {
      const line = this.lines[this.row];
      let s = this.col;
      while (s < line.length && charClass(line[s]) !== 1) s++;
      if (s >= line.length) return null;
      let e = s;
      while (s > 0 && charClass(line[s - 1]) === 1) s--;
      while (e + 1 < line.length && charClass(line[e + 1]) === 1) e++;
      return { word: line.slice(s, e + 1), start: s };
    }

    searchFrom(pattern, fwd, from, count) {
      const re = vimRegex(pattern, this.options.smartcase);
      if (!re) return this.fail('E486: Invalid pattern: ' + pattern) && null;
      let p = { ...from };
      let wrapped = false;
      for (let n = 0; n < count; n++) {
        const r = this.searchOnce(re, fwd, p);
        if (!r) { this.say('E486: Pattern not found: ' + pattern, 'error'); return null; }
        if (r.wrapped) wrapped = true;
        p = r;
      }
      if (wrapped) this.say(fwd ? 'search hit BOTTOM, continuing at TOP' : 'search hit TOP, continuing at BOTTOM', 'warn');
      else this.say((fwd ? '/' : '?') + pattern);
      return { row: p.row, col: p.col };
    }

    searchOnce(re, fwd, from) {
      const total = this.lines.length;
      const matchesIn = (row) => {
        const line = this.lines[row]; const out = [];
        re.lastIndex = 0; let m;
        while ((m = re.exec(line))) { out.push(m.index); if (m[0].length === 0) re.lastIndex++; }
        return out;
      };
      for (let i = 0; i <= total; i++) {
        const row = fwd ? (from.row + i) % total : ((from.row - i) % total + total) % total;
        const ms = matchesIn(row);
        let hit;
        if (i === 0) hit = fwd ? ms.find(c => c > from.col) : [...ms].reverse().find(c => c < from.col);
        else if (i === total) hit = fwd ? ms.find(c => c <= from.col) : [...ms].reverse().find(c => c >= from.col);
        else hit = fwd ? ms[0] : ms[ms.length - 1];
        if (hit !== undefined) {
          const wrapped = fwd ? (row < from.row || (row === from.row && i > 0)) : (row > from.row || (row === from.row && i > 0));
          return { row, col: hit, wrapped };
        }
      }
      return null;
    }

    /**
     * Evaluate a motion. Returns {row, col, linewise, inclusive} or null on failure.
     */
    motion(m, count, forOp) {
      const n = count || 1;
      const r = this.row;
      const line = this.lines[r];
      const pos = { row: this.row, col: this.col };
      const ex = (row, col, extra) => Object.assign({ row, col, linewise: false, inclusive: false }, extra || {});
      const inc = (row, col, extra) => Object.assign({ row, col, linewise: false, inclusive: true }, extra || {});
      const lw = (row, col, extra) => Object.assign({ row, col, linewise: true, inclusive: true }, extra || {});
      switch (m.name) {
        case 'h': case 'ArrowLeft': case 'Backspace':
          if (this.col === 0) return null;
          return ex(r, Math.max(0, this.col - n));
        case 'l': case 'ArrowRight': case ' ': {
          const max = forOp ? line.length : Math.max(0, line.length - 1);
          if (this.col >= max) return null;
          return ex(r, Math.min(max, this.col + n));
        }
        case 'j': case 'ArrowDown': case 'gj': case 'ctrl-d': {
          const step = m.name === 'ctrl-d' ? HALF_PAGE : n;
          if (r >= this.lastRow()) return null;
          const row = Math.min(this.lastRow(), r + step);
          return lw(row, this.colFor(row), { keepWant: true });
        }
        case 'k': case 'ArrowUp': case 'gk': case 'ctrl-u': {
          const step = m.name === 'ctrl-u' ? HALF_PAGE : n;
          if (r === 0) return null;
          const row = Math.max(0, r - step);
          return lw(row, this.colFor(row), { keepWant: true });
        }
        case 'w': case 'W': {
          const p = this.wordForward(pos, n, m.name === 'W', forOp);
          if (!forOp && p.end) return ex(p.row, Math.max(0, this.lineLen(p.row) - 1));
          return ex(p.row, p.col);
        }
        case 'e': case 'E': { const p = this.wordEnd(pos, n, m.name === 'E'); return inc(p.row, p.col); }
        case 'b': case 'B': { const p = this.wordBack(pos, n, m.name === 'B'); if (!cmpPos(p, pos)) return null; return ex(p.row, p.col); }
        case 'ge': case 'gE': { const p = this.wordEndBack(pos, n, m.name === 'gE'); return inc(p.row, p.col); }
        case '0': case 'Home': case 'g0': return ex(r, 0);
        case '^': return ex(r, firstNonBlank(line));
        case '$': case 'End': case 'g$': {
          const row = Math.min(this.lastRow(), r + n - 1);
          return inc(row, Math.max(0, this.lineLen(row) - 1), { wantCol: Infinity, emptyOk: true });
        }
        case 'g_': { const row = Math.min(this.lastRow(), r + n - 1); return inc(row, lastNonBlank(this.lines[row])); }
        case '|': return ex(r, Math.min(n - 1, Math.max(0, line.length - 1)));
        case 'f': case 'F': case 't': case 'T': {
          this.lastFind = { kind: m.name, ch: m.arg };
          const col = this.findChar(m.name, m.arg, n);
          if (col === null) return null;
          return (m.name === 'f' || m.name === 't') ? inc(r, col) : ex(r, col);
        }
        case ';': case ',': {
          if (!this.lastFind) return null;
          let kind = this.lastFind.kind;
          if (m.name === ',') kind = { f: 'F', F: 'f', t: 'T', T: 't' }[kind];
          const col = this.findChar(kind, this.lastFind.ch, n, true);
          if (col === null) return null;
          return (kind === 'f' || kind === 't') ? inc(r, col) : ex(r, col);
        }
        case '%': {
          if (count) { const row = Math.min(this.lastRow(), Math.ceil(count * this.lines.length / 100) - 1); return lw(row, firstNonBlank(this.lines[row]), { jump: true }); }
          const q = this.matchPair(pos);
          if (!q) return null;
          return inc(q.row, q.col, { jump: true });
        }
        case '[(': case '[{': case '])': case ']}': {
          const open = m.name[1] === '(' || m.name[1] === ')' ? '(' : '{';
          let q = null; let p0 = { ...pos };
          for (let i = 0; i < n; i++) { q = this.unmatched(open, m.name[0] === ']'); if (!q) break; this.row = q.row; this.col = q.col; }
          this.row = p0.row; this.col = p0.col;
          if (!q) return null;
          return ex(q.row, q.col, { jump: true });
        }
        case 'gg': case 'G': {
          let row;
          if (count) row = Math.min(this.lastRow(), count - 1);
          else row = m.name === 'gg' ? 0 : this.lastRow();
          return lw(row, firstNonBlank(this.lines[row]), { jump: true });
        }
        case 'H': return lw(Math.min(this.lastRow(), n - 1), firstNonBlank(this.lines[Math.min(this.lastRow(), n - 1)]), { jump: true });
        case 'L': { const row = Math.max(0, this.lastRow() - n + 1); return lw(row, firstNonBlank(this.lines[row]), { jump: true }); }
        case 'M': { const row = Math.floor(this.lastRow() / 2); return lw(row, firstNonBlank(this.lines[row]), { jump: true }); }
        case 'Enter': case '+': case '_': case '-': {
          let row = r;
          if (m.name === '-') { if (r - n < 0) return null; row = r - n; }
          else if (m.name === '_') row = Math.min(this.lastRow(), r + n - 1);
          else { if (r + n > this.lastRow()) return null; row = r + n; }
          return lw(row, firstNonBlank(this.lines[row]));
        }
        case '{': case '}': {
          let row = r;
          const fwd = m.name === '}';
          for (let i = 0; i < n; i++) {
            while ((fwd ? row < this.lastRow() : row > 0) && this.lines[row].trim() === '') row += fwd ? 1 : -1;
            while ((fwd ? row < this.lastRow() : row > 0) && this.lines[row].trim() !== '') row += fwd ? 1 : -1;
          }
          if (row === r) return null;
          const col = (fwd && row === this.lastRow() && this.lines[row].trim() !== '') ? Math.max(0, this.lineLen(row) - (forOp ? 0 : 1)) : 0;
          return ex(row, col, { jump: true });
        }
        case 'n': case 'N': {
          if (!this.lastSearch) return this.fail('E35: No previous regular expression') || null;
          this.hlsearch = true;
          const fwd = this.lastSearch.fwd === (m.name === 'n');
          const q = this.searchFrom(this.lastSearch.pattern, fwd, pos, n);
          return q ? ex(q.row, q.col, { jump: true }) : null;
        }
        case '*': case '#': {
          const w = this.wordUnderCursor();
          if (!w) return this.fail('E348: No string under cursor') || null;
          const pattern = '\\<' + w.word.replace(/[.*[\]^$\\/~]/g, '\\$&') + '\\>';
          this.lastSearch = { pattern, fwd: m.name === '*' };
          this.hlsearch = true;
          const from = { row: r, col: w.start };
          const q = this.searchFrom(pattern, m.name === '*', from, n);
          if (q) this.say((m.name === '*' ? '/' : '?') + pattern, this.messageType === 'warn' ? 'warn' : 'info');
          return q ? ex(q.row, q.col, { jump: true }) : null;
        }
        case '`': case "'": {
          const mark = this.marks[m.arg === '`' ? "'" : m.arg];
          if (!mark) return this.fail('E20: Mark not set') || null;
          const row = Math.min(mark.row, this.lastRow());
          if (m.name === "'") return lw(row, firstNonBlank(this.lines[row]), { jump: true });
          return ex(row, Math.min(mark.col, Math.max(0, this.lineLen(row) - 1)), { jump: true });
        }
        case '_line': {
          const row = Math.min(this.lastRow(), r + n - 1);
          return lw(row, this.col);
        }
        default: return null;
      }
    }

    colFor(row) {
      const len = this.lineLen(row);
      if (this.wantCol === Infinity) return Math.max(0, len - 1);
      return Math.max(0, Math.min(this.wantCol, len - 1));
    }

    /* ---------- text objects ---------- */

    textObject(obj, count) {
      const { kind, ch } = obj;
      const n = count || 1;
      if ('wW'.includes(ch)) return this.wordObject(kind === 'a', ch === 'W', n);
      if ('([{<)]}>bB'.includes(ch)) {
        const open = ch === 'b' ? '(' : ch === 'B' ? '{' : OPENERS.includes(ch) ? ch : PAIRS[ch];
        return this.bracketObject(open, kind === 'a', n);
      }
      if ('"\'`'.includes(ch)) return this.quoteObject(ch, kind === 'a');
      if (ch === 'p') return this.paragraphObject(kind === 'a');
      if (ch === 's') return this.sentenceObject(kind === 'a');
      return null;
    }

    wordObject(around, big, n) {
      const line = this.lines[this.row];
      if (!line.length) return null;
      const r = this.row;
      const cl = (i) => charClass(line[i], big);
      let s = this.col; let e = this.col;
      for (let k = 0; k < n; k++) {
        if (k > 0) { if (e + 1 >= line.length) break; e++; }
        const c = cl(e);
        while (k === 0 && s > 0 && cl(s - 1) === c) s--;
        while (e + 1 < line.length && cl(e + 1) === c) e++;
        if (around) {
          if (c !== 0) {
            if (e + 1 < line.length && cl(e + 1) === 0) { while (e + 1 < line.length && cl(e + 1) === 0) e++; }
            else if (k === 0) { while (s > 0 && cl(s - 1) === 0) s--; }
          } else if (e + 1 < line.length) {
            e++; const c2 = cl(e);
            while (e + 1 < line.length && cl(e + 1) === c2) e++;
          }
        }
      }
      return { start: { row: r, col: s }, end: { row: r, col: e }, type: 'char' };
    }

    bracketObject(open, around, n) {
      const close = PAIRS[open];
      const save = { row: this.row, col: this.col };
      let start = null;
      const cur = this.lines[this.row][this.col];
      if (cur === open) start = { row: this.row, col: this.col };
      else if (cur === close) { const m = this.matchPair({ row: this.row, col: this.col }); start = m; }
      else start = this.unmatched(open, false);
      for (let k = 1; k < n && start; k++) { this.row = start.row; this.col = start.col; start = this.unmatched(open, false); }
      this.row = save.row; this.col = save.col;
      if (!start) return null;
      const end = this.matchPair(start);
      if (!end) return null;
      if (around) return { start, end, type: 'char' };
      let s = this.nextPos(start);
      let e = this.prevPos(end);
      if (cmpPos(s, end) === 0) return { start: end, end: { row: end.row, col: end.col - 1 }, type: 'char', empty: true };
      // Inner block spanning lines: skip the line break after "(" and before ")".
      if (s.col >= this.lineLen(s.row) && s.row < end.row) s = { row: s.row + 1, col: 0 };
      if (end.col === 0 || /^\s*$/.test(this.lines[end.row].slice(0, end.col))) {
        if (end.row > s.row) { e = { row: end.row - 1, col: this.lineLen(end.row - 1) - 1 }; return { start: { row: s.row, col: 0 }, end: e, type: 'line', rows: [s.row, end.row - 1] }; }
      }
      return { start: s, end: e, type: 'char' };
    }

    quoteObject(q, around) {
      const line = this.lines[this.row];
      const idx = [];
      for (let i = 0; i < line.length; i++) if (line[i] === q && line[i - 1] !== '\\') idx.push(i);
      let a = -1; let b = -1;
      for (let i = 0; i + 1 < idx.length; i += 2) {
        if (this.col >= idx[i] && this.col <= idx[i + 1]) { a = idx[i]; b = idx[i + 1]; break; }
      }
      if (a < 0) {
        // Cursor between pairs or before the first quote: use the next pair on the line.
        const after = idx.filter(i => i > this.col);
        if (after.length >= 2) { a = after[0]; b = after[1]; } else return null;
      }
      if (!around) {
        if (b === a + 1) return { start: { row: this.row, col: b }, end: { row: this.row, col: a }, type: 'char', empty: true };
        return { start: { row: this.row, col: a + 1 }, end: { row: this.row, col: b - 1 }, type: 'char' };
      }
      let s = a; let e = b;
      if (/\s/.test(line[e + 1] || '')) { while (/\s/.test(line[e + 1] || '')) e++; }
      else { while (s > 0 && /\s/.test(line[s - 1])) s--; }
      return { start: { row: this.row, col: s }, end: { row: this.row, col: e }, type: 'char' };
    }

    paragraphObject(around) {
      const blank = (r) => this.lines[r].trim() === '';
      const b = blank(this.row);
      let s = this.row; let e = this.row;
      while (s > 0 && blank(s - 1) === b) s--;
      while (e < this.lastRow() && blank(e + 1) === b) e++;
      if (around) { while (e < this.lastRow() && blank(e + 1) !== b) e++; }
      return { start: { row: s, col: 0 }, end: { row: e, col: 0 }, type: 'line', rows: [s, e] };
    }

    sentenceObject(around) {
      const line = this.lines[this.row];
      let s = this.col; let e = this.col;
      while (s > 0 && !/[.!?]\s/.test(line.slice(s - 2, s))) s--;
      while (s < line.length && /\s/.test(line[s])) s++;
      while (e < line.length - 1 && !/[.!?]/.test(line[e])) e++;
      if (around) while (e + 1 < line.length && /\s/.test(line[e + 1])) e++;
      return { start: { row: this.row, col: s }, end: { row: this.row, col: e }, type: 'char' };
    }

    /* ---------- operators ---------- */

    runOperator(cmd, keys) {
      if (cmd.motion && (cmd.motion.name === '/' || cmd.motion.name === '?')) {
        this.pendingSearchOp = { op: cmd.op, reg: cmd.reg };
        this.openCmdline(cmd.motion.name);
        return;
      }
      const count = (cmd.count || 1) * (cmd.count2 || 1);
      const hasCount = cmd.count || cmd.count2;
      let range;
      if (cmd.object) {
        const o = this.textObject(cmd.object, hasCount ? count : 0);
        if (!o) return;
        range = this.objectToRange(o);
      } else {
        range = this.motionRange(cmd.op, cmd.motion, hasCount ? count : 0);
        if (!range) return;
      }
      if (!this.applyOperator(cmd.op, range, cmd.reg)) return;
      if (cmd.op !== 'y') this.recordChange(cmd, keys);
    }

    objectToRange(o) {
      if (o.type === 'line') return { type: 'line', r1: o.rows[0], r2: o.rows[1] };
      if (o.empty) return { type: 'char', start: o.start, end: o.end, empty: true };
      return { type: 'char', start: o.start, end: o.end };
    }

    opOnMotion(op, motion, count, reg) {
      const range = this.motionRange(op, motion, count);
      if (!range) return false;
      return this.applyOperator(op, range, reg);
    }

    motionRange(op, motion, count) {
      const start = { row: this.row, col: this.col };
      let t;
      if (op === 'c' && (motion.name === 'w' || motion.name === 'W') && this.cls(start, motion.name === 'W') !== 0 && this.cls(start) !== 3) {
        const p = this.wordEnd(start, count || 1, motion.name === 'W', true);
        t = { row: p.row, col: p.col, inclusive: true, linewise: false };
      } else {
        t = this.motion(motion, count, true);
      }
      if (!t) return null;
      if (motion.name === '/' || motion.name === '?') return null;
      if (t.linewise) {
        return { type: 'line', r1: Math.min(start.row, t.row), r2: Math.max(start.row, t.row), cursorAfter: t.jump ? { row: t.row, col: t.col } : null };
      }
      let a = start; let b = { row: t.row, col: t.col };
      if (cmpPos(b, a) < 0) { const tmp = a; a = b; b = tmp; }
      if (t.inclusive) {
        if (t.emptyOk && this.lineLen(b.row) === 0 && cmpPos(a, b) === 0) return { type: 'char', start: a, end: { row: a.row, col: a.col - 1 }, empty: true };
        return { type: 'char', start: a, end: b };
      }
      // Exclusive motion.
      if (b.col === 0 && b.row > a.row && motion.name !== '_line') {
        // Ends at start of a line: move end back to the end of the previous line (:help exclusive).
        const prevRow = b.row - 1;
        if (a.col <= firstNonBlank(this.lines[a.row]) && /^\s*$/.test(this.lines[a.row].slice(0, a.col)) && motion.name !== 'w' && motion.name !== 'W') {
          return { type: 'line', r1: a.row, r2: prevRow };
        }
        b = { row: prevRow, col: this.lineLen(prevRow) };
      }
      const end = this.prevCharPos(b);
      if (cmpPos(end, a) < 0) return { type: 'char', start: a, end: { row: a.row, col: a.col - 1 }, empty: true };
      return { type: 'char', start: a, end };
    }

    /** Position of the last character before p (inclusive end of an exclusive range). */
    prevCharPos(p) {
      if (p.col > 0) return { row: p.row, col: p.col - 1 };
      if (p.row > 0) return { row: p.row - 1, col: this.lineLen(p.row - 1) };
      return { row: 0, col: -1 };
    }

    extract(range) {
      if (range.type === 'line') return { text: this.lines.slice(range.r1, range.r2 + 1).join('\n'), linewise: true };
      if (range.type === 'block') return { text: this.blockRows(range).map(x => x.text).join('\n'), block: true };
      if (range.empty) return { text: '', linewise: false };
      const { start: s, end: e } = range;
      if (s.row === e.row) return { text: this.lines[s.row].slice(s.col, e.col + 1), linewise: false };
      const parts = [this.lines[s.row].slice(s.col)];
      for (let r = s.row + 1; r < e.row; r++) parts.push(this.lines[r]);
      parts.push(this.lines[e.row].slice(0, e.col + 1));
      let text = parts.join('\n');
      if (e.col >= this.lineLen(e.row) && e.row < this.lastRow()) text += '\n';
      return { text, linewise: false };
    }

    blockRows(range) {
      const out = [];
      for (let r = range.r1; r <= range.r2; r++) {
        const line = this.lines[r];
        const end = range.toEol ? line.length : Math.min(line.length, range.c2 + 1);
        const s = Math.min(range.c1, line.length);
        out.push({ row: r, s, e: Math.max(s, end), text: line.slice(s, Math.max(s, end)) });
      }
      return out;
    }

    setRegister(reg, value, kind) {
      if (reg === '_') return;
      if (reg && /^[A-Z]$/.test(reg)) {
        const low = reg.toLowerCase();
        const old = this.registers[low];
        if (old) {
          const joined = old.linewise || value.linewise ? { text: old.text + '\n' + value.text, linewise: true } : { text: old.text + value.text, linewise: false };
          this.registers[low] = joined; this.registers['"'] = joined; return;
        }
        reg = low;
      }
      if (reg && reg !== '"' && reg !== '+' && reg !== '*') { this.registers[reg] = value; this.registers['"'] = value; return; }
      this.registers['"'] = value;
      if (kind === 'y') this.registers['0'] = value;
      else if (value.linewise || value.text.includes('\n')) {
        for (let i = 9; i > 1; i--) if (this.registers[String(i - 1)]) this.registers[String(i)] = this.registers[String(i - 1)];
        this.registers['1'] = value;
      } else this.registers['-'] = value;
    }

    applyOperator(op, range, reg) {
      switch (op) {
        case 'y': {
          const v = this.extract(range);
          if (range.type === 'block') v.text = this.blockRows(range).map(x => x.text).join('\n');
          this.setRegister(reg, v, 'y');
          if (range.type === 'line') {
            const lines = range.r2 - range.r1 + 1;
            if (lines > 2) this.say(lines + ' lines yanked');
            if (this.isVisual() || range.r1 < this.row) { this.row = range.r1; if (this.isVisual()) this.col = Math.min(this.col, Math.max(0, this.lineLen(this.row) - 1)); }
          } else if (range.type === 'block') { this.row = range.r1; this.col = range.c1; }
          else if (!range.empty) { this.row = range.start.row; this.col = range.start.col; }
          return true;
        }
        case 'd': return this.deleteRange(range, reg, false);
        case 'c': return this.deleteRange(range, reg, true);
        case '>': case '<': {
          const [r1, r2] = range.type === 'line' || range.type === 'block' ? [range.r1, range.r2] : [range.start.row, range.end.row];
          for (let r = r1; r <= r2; r++) {
            if (op === '>') { if (this.lines[r].length) this.lines[r] = ' '.repeat(SHIFTWIDTH) + this.lines[r]; }
            else this.lines[r] = this.lines[r].replace(new RegExp('^ {1,' + SHIFTWIDTH + '}|^\\t'), '');
          }
          this.row = r1; this.col = firstNonBlank(this.lines[r1]);
          const cnt = r2 - r1 + 1;
          if (cnt > 2) this.say(cnt + ' lines ' + op + 'ed 1 time');
          return true;
        }
        case '=': {
          const [r1] = range.type === 'line' ? [range.r1] : [range.start.row];
          this.row = r1; this.col = firstNonBlank(this.lines[r1]);
          return true;
        }
        case 'g~': case 'gu': case 'gU': case '~': case 'u': case 'U': {
          const f = (s) => op.endsWith('u') ? s.toLowerCase() : op.endsWith('U') ? s.toUpperCase() : [...s].map(c => c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()).join('');
          this.mapRange(range, f);
          if (range.type === 'line') { this.row = range.r1; }
          else if (range.type === 'block') { this.row = range.r1; this.col = range.c1; }
          else if (!range.empty) { this.row = range.start.row; this.col = range.start.col; }
          this.clampCol();
          return true;
        }
        default: return false;
      }
    }

    mapRange(range, f) {
      if (range.type === 'line') { for (let r = range.r1; r <= range.r2; r++) this.lines[r] = f(this.lines[r]); return; }
      if (range.type === 'block') { for (const x of this.blockRows(range)) { const l = this.lines[x.row]; this.lines[x.row] = l.slice(0, x.s) + f(x.text) + l.slice(x.e); } return; }
      if (range.empty) return;
      const { start: s, end: e } = range;
      for (let r = s.row; r <= e.row; r++) {
        const l = this.lines[r];
        const a = r === s.row ? s.col : 0;
        const b = r === e.row ? e.col + 1 : l.length;
        this.lines[r] = l.slice(0, a) + f(l.slice(a, b)) + l.slice(b);
      }
    }

    deleteRange(range, reg, change) {
      const v = this.extract(range);
      if (range.type === 'line') {
        this.setRegister(reg, v, 'd');
        const cnt = range.r2 - range.r1 + 1;
        if (change) {
          const indent = '';
          this.lines.splice(range.r1, cnt, indent);
          this.row = range.r1; this.col = 0;
          this.startInsert(1, 'c');
          return true;
        }
        this.lines.splice(range.r1, cnt);
        if (!this.lines.length) this.lines = [''];
        this.row = Math.min(range.r1, this.lastRow());
        this.col = firstNonBlank(this.lines[this.row]);
        this.wantCol = this.col;
        if (cnt > 2) this.say(cnt + ' fewer lines');
        return true;
      }
      if (range.type === 'block') {
        const rows = this.blockRows(range);
        this.setRegister(reg, { text: rows.map(x => x.text).join('\n'), block: true, width: range.toEol ? null : range.c2 - range.c1 + 1 }, 'd');
        for (const x of rows) { const l = this.lines[x.row]; this.lines[x.row] = l.slice(0, x.s) + l.slice(x.e); }
        this.row = range.r1; this.col = range.c1;
        if (change) { this.startInsert(1, 'c'); this.session.block = { r1: range.r1, r2: range.r2, col: range.c1, append: false }; return true; }
        this.clampCol();
        return true;
      }
      if (range.empty) {
        this.row = range.start.row; this.col = range.start.col;
        if (change) { this.startInsert(1, 'c'); return true; }
        return false;
      }
      this.setRegister(reg, v, 'd');
      const { start: s, end: e } = range;
      let tail;
      let endRow = e.row;
      if (e.col >= this.lineLen(e.row) && e.row < this.lastRow()) { endRow = e.row + 1; tail = this.lines[endRow]; }
      else tail = this.lines[e.row].slice(e.col + 1);
      const head = this.lines[s.row].slice(0, s.col);
      this.lines.splice(s.row, endRow - s.row + 1, head + tail);
      this.row = s.row; this.col = s.col;
      if (change) { this.startInsert(1, 'c'); return true; }
      this.clampCol();
      this.wantCol = this.col;
      return true;
    }

    /* ---------- simple edits ---------- */

    put(kind, count, reg) {
      const v = this.registers[reg && reg !== '+' && reg !== '*' ? reg.toLowerCase() : '"'];
      if (!v) return this.fail('E353: Nothing in register ' + (reg || '"'));
      const before = kind === 'P' || kind === 'gP';
      const g = kind[0] === 'g';
      if (v.linewise) {
        const block = v.text.split('\n');
        let all = [];
        for (let i = 0; i < count; i++) all = all.concat(block);
        const at = before ? this.row : this.row + 1;
        this.lines.splice(at, 0, ...all);
        if (g) { this.row = Math.min(at + all.length, this.lastRow()); this.col = 0; }
        else { this.row = at; this.col = firstNonBlank(this.lines[at]); }
        if (all.length > 2) this.say(all.length + ' more lines');
        return true;
      }
      if (v.block) {
        const rows = v.text.split('\n');
        const width = Math.max(...rows.map(x => x.length));
        const col = before || !this.lineLen(this.row) ? this.col : this.col + 1;
        rows.forEach((txt, i) => {
          const r = this.row + i;
          if (r > this.lastRow()) this.lines.push('');
          let l = this.lines[r];
          if (l.length < col) l = l + ' '.repeat(col - l.length);
          const piece = (txt + ' '.repeat(width - txt.length)).repeat(count);
          const rest = l.slice(col);
          this.lines[r] = l.slice(0, col) + (rest.length ? piece : piece.replace(/\s+$/, '')) + rest;
        });
        this.col = col;
        return true;
      }
      const text = v.text.repeat(count);
      const line = this.lines[this.row];
      const at = before || !line.length ? this.col : this.col + 1;
      const parts = text.split('\n');
      const head = line.slice(0, at); const tail = line.slice(at);
      if (parts.length === 1) {
        this.lines[this.row] = head + text + tail;
        this.col = g ? at + text.length : at + text.length - 1;
      } else {
        const newLines = [head + parts[0], ...parts.slice(1, -1), parts[parts.length - 1] + tail];
        this.lines.splice(this.row, 1, ...newLines);
        if (g) { this.row += parts.length - 1; this.col = parts[parts.length - 1].length; }
        else this.col = at;
      }
      this.clampCol();
      return true;
    }

    join(row, count, spaces) {
      if (row >= this.lastRow()) return false;
      const times = Math.min(count - 1, this.lastRow() - row);
      let col = 0;
      for (let i = 0; i < times; i++) {
        let a = this.lines[row];
        let b = this.lines[row + 1];
        if (spaces) {
          b = b.replace(/^\s+/, '');
          a = a.replace(/\s+$/, '');
          const sep = (!a.length || !b.length || b[0] === ')') ? '' : ' ';
          col = a.length;
          this.lines.splice(row, 2, a + sep + b);
        } else {
          col = a.length;
          this.lines.splice(row, 2, a + b);
        }
      }
      this.row = row; this.col = col;
      this.clampCol();
      return true;
    }

    replaceChars(ch, count) {
      const line = this.lines[this.row];
      if (this.col + count > line.length) return false;
      if (ch === 'Enter') {
        this.lines.splice(this.row, 1, line.slice(0, this.col), line.slice(this.col + count).replace(/^\s+/, ''));
        this.row++; this.col = 0;
        return true;
      }
      if (!isPrintable(ch)) return false;
      this.lines[this.row] = line.slice(0, this.col) + ch.repeat(count) + line.slice(this.col + count);
      this.col += count - 1;
      return true;
    }

    tildeChars(count) {
      const line = this.lines[this.row];
      if (!line.length) return;
      const end = Math.min(line.length, this.col + count);
      const seg = [...line.slice(this.col, end)].map(c => c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()).join('');
      this.lines[this.row] = line.slice(0, this.col) + seg + line.slice(end);
      this.col = Math.min(end, line.length - 1);
    }

    increment(delta) {
      const line = this.lines[this.row];
      const re = /-?\d+/g; let m;
      while ((m = re.exec(line))) {
        if (m.index + m[0].length > this.col) {
          const val = String(parseInt(m[0], 10) + delta);
          this.lines[this.row] = line.slice(0, m.index) + val + line.slice(m.index + m[0].length);
          this.col = m.index + val.length - 1;
          return true;
        }
      }
      return false;
    }

    openLine(below) {
      const indent = /^\s*/.exec(this.lines[this.row])[0];
      const at = below ? this.row + 1 : this.row;
      this.lines.splice(at, 0, indent);
      this.row = at; this.col = indent.length;
    }

    /* ---------- insert mode ---------- */

    startInsert(count, kind) {
      this.mode = 'insert';
      this.session = { count: count || 1, kind, keys: [], row: this.row, col: this.col };
      this.clampCol();
    }

    insertKey(k) {
      const s = this.session;
      if (this.dotRec && this.dotRec.insert && !(this.replayingDot)) this.dotRec.insert.push(k);
      if (k === 'Esc') { this.finishInsert(); return; }
      if (s && !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(k)) s.keys.push(k);
      this.insertOne(k);
    }

    insertOne(k) {
      const line = this.lines[this.row];
      const replace = this.mode === 'replace';
      switch (k) {
        case 'Enter': {
          const indent = '';
          this.lines.splice(this.row, 1, line.slice(0, this.col), indent + line.slice(this.col));
          this.row++; this.col = indent.length;
          if (replace) this.replaceBackup.push(null);
          return;
        }
        case 'Backspace': case 'ctrl-h': {
          if (replace) {
            if (!this.replaceBackup.length) { if (this.col > 0) this.col--; return; }
            const old = this.replaceBackup.pop();
            this.col--;
            const l = this.lines[this.row];
            this.lines[this.row] = old === undefined ? l.slice(0, this.col) + l.slice(this.col + 1) : old === null ? l : l.slice(0, this.col) + old + l.slice(this.col + 1);
            return;
          }
          if (this.col > 0) { this.lines[this.row] = line.slice(0, this.col - 1) + line.slice(this.col); this.col--; }
          else if (this.row > 0) {
            const prev = this.lines[this.row - 1];
            this.lines.splice(this.row - 1, 2, prev + line);
            this.row--; this.col = prev.length;
          }
          return;
        }
        case 'Delete':
          if (this.col < line.length) this.lines[this.row] = line.slice(0, this.col) + line.slice(this.col + 1);
          else if (this.row < this.lastRow()) this.lines.splice(this.row, 2, line + this.lines[this.row + 1]);
          return;
        case 'ctrl-w': {
          let c = this.col;
          while (c > 0 && /\s/.test(line[c - 1])) c--;
          const cl = charClass(line[c - 1]);
          while (c > 0 && charClass(line[c - 1]) === cl && cl !== 0) c--;
          this.lines[this.row] = line.slice(0, c) + line.slice(this.col); this.col = c; return;
        }
        case 'ctrl-u': this.lines[this.row] = line.slice(this.col); this.col = 0; return;
        case 'Tab': this.insertText(' '.repeat(SHIFTWIDTH)); return;
        case 'ArrowLeft': if (this.col > 0) this.col--; return;
        case 'ArrowRight': if (this.col < line.length) this.col++; return;
        case 'ArrowUp': if (this.row > 0) { this.row--; this.col = Math.min(this.col, this.lineLen(this.row)); } return;
        case 'ArrowDown': if (this.row < this.lastRow()) { this.row++; this.col = Math.min(this.col, this.lineLen(this.row)); } return;
        case 'Home': this.col = 0; return;
        case 'End': this.col = line.length; return;
        default:
          if (!isPrintable(k)) return;
          if (replace) {
            this.replaceBackup.push(this.col < line.length ? line[this.col] : undefined);
            this.lines[this.row] = line.slice(0, this.col) + k + line.slice(this.col + 1);
            this.col++;
            return;
          }
          this.insertText(k);
      }
    }

    insertText(t) {
      const line = this.lines[this.row];
      this.lines[this.row] = line.slice(0, this.col) + t + line.slice(this.col);
      this.col += t.length;
    }

    finishInsert() {
      const s = this.session;
      if (s) {
        for (let i = 1; i < s.count; i++) {
          if (s.kind === 'o') this.openLine(1);
          else if (s.kind === 'O') this.openLine(1);
          for (const k of s.keys) this.insertOne(k);
        }
        if (s.block) this.finishBlockInsert(s);
      }
      this.mode = 'normal';
      this.session = null;
      this.replaceBackup = null;
      if (this.col > 0) this.col--;
      this.clampCol();
      this.wantCol = this.col;
      if (this.dotRec) {
        if (!this.replayingDot) { this.lastChange = this.dotRec; this.lastChange.insert.push('Esc'); }
        this.dotRec = null;
      }
    }

    finishBlockInsert(s) {
      const b = s.block;
      if (this.row !== b.r1) return;
      const line = this.lines[b.r1];
      const startCol = b.append === 'eol' ? b.eolStart : b.col;
      const inserted = line.slice(startCol, this.col);
      if (!inserted || inserted.includes('\n')) return;
      for (let r = b.r1 + 1; r <= b.r2; r++) {
        let l = this.lines[r];
        if (b.append === 'eol') { this.lines[r] = l + inserted; continue; }
        if (l.length < b.col) {
          if (!b.append) continue;
          l = l + ' '.repeat(b.col - l.length);
        }
        this.lines[r] = l.slice(0, b.col) + inserted + l.slice(b.col);
      }
      this.row = b.r1; this.col = (b.cursorCol !== undefined ? b.cursorCol : b.col) + 1;
    }

    /* ---------- visual mode ---------- */

    enterVisual(kind, count) {
      const map = { v: 'visual', V: 'vline', 'ctrl-v': 'vblock' };
      this.mode = map[kind];
      this.anchor = { row: this.row, col: this.col };
      this.blockEol = false;
      if (count > 1 && kind === 'v') { this.col = Math.min(this.col + count - 1, Math.max(0, this.lineLen(this.row) - 1)); }
    }

    exitVisual() {
      this.lastVisual = { mode: this.mode, anchor: { ...this.anchor }, row: this.row, col: this.col };
      const r = this.visualRange();
      this.marks['<'] = r.type === 'line' ? { row: r.r1, col: 0 } : { ...r.start };
      this.marks['>'] = r.type === 'line' ? { row: r.r2, col: this.lineLen(r.r2) } : { ...r.end };
      this.mode = 'normal'; this.anchor = null;
      this.clampCol();
    }

    visualRange() {
      let a = this.anchor; let b = { row: this.row, col: this.col };
      if (this.mode === 'vline') {
        const r1 = Math.min(a.row, b.row); const r2 = Math.max(a.row, b.row);
        return { type: 'line', r1, r2, start: { row: r1, col: 0 }, end: { row: r2, col: 0 } };
      }
      if (this.mode === 'vblock') {
        const r1 = Math.min(a.row, b.row); const r2 = Math.max(a.row, b.row);
        const c1 = Math.min(a.col, b.col); const c2 = Math.max(a.col, b.col);
        return { type: 'block', r1, r2, c1, c2, toEol: !!this.blockEol, start: { row: r1, col: c1 }, end: { row: r2, col: c2 } };
      }
      if (cmpPos(b, a) < 0) { const t = a; a = b; b = t; }
      const end = { row: b.row, col: Math.min(b.col, Math.max(0, this.lineLen(b.row) - 1)) };
      if (this.lineLen(b.row) === 0) end.col = 0;
      return { type: 'char', start: { ...a }, end, startIsEmpty: this.lineLen(a.row) === 0 };
    }

    visualObject(obj, count) {
      const o = this.textObject(obj, count);
      if (!o) return;
      if (o.type === 'line') { this.mode = 'vline'; this.anchor = { row: o.rows[0], col: 0 }; this.row = o.rows[1]; return; }
      if (o.empty) return;
      const sameAsCursor = cmpPos(this.anchor, { row: this.row, col: this.col }) === 0;
      if (sameAsCursor || cmpPos(o.start, this.anchor) < 0) this.anchor = { ...o.start };
      this.row = o.end.row; this.col = o.end.col;
    }

    visualCharRange() {
      const r = this.visualRange();
      if (r.type !== 'char') return r;
      // Selecting the end of a line in visual mode includes the line break.
      if (this.lineLen(r.end.row) === 0 && r.end.row < this.lastRow()) return { type: 'char', start: r.start, end: { row: r.end.row, col: 0 } };
      return r;
    }

    runVisual(cmd, keys) {
      const name = cmd.name;
      const reg = cmd.reg;
      const r = this.visualCharRange();
      const type = r.type;
      const done = () => { this.lastVisual = { mode: this.mode, anchor: { ...this.anchor }, row: this.row, col: this.col }; if (this.mode !== 'insert') this.mode = 'normal'; this.anchor = null; this.clampCol(); };
      const asLines = () => ({ type: 'line', r1: r.type === 'char' ? r.start.row : r.r1, r2: r.type === 'char' ? r.end.row : r.r2 });
      switch (name) {
        case 'g~': case 'gu': case 'gU': this.runVisual(Object.assign({}, cmd, { name: name === 'g~' ? '~' : name[1] }), keys); return;
        case 'v': case 'V': case 'ctrl-v': {
          const map = { v: 'visual', V: 'vline', 'ctrl-v': 'vblock' };
          if (this.mode === map[name]) { this.exitVisual(); return; }
          this.mode = map[name]; return;
        }
        case 'o': case 'O': { const t = this.anchor; this.anchor = { row: this.row, col: this.col }; this.row = t.row; this.col = t.col; return; }
        case 'd': case 'x': case 'Delete': this.saveVisualMarks(); this.mode = 'normal'; this.deleteRange(this.blockFix(r), reg, false); done(); return;
        case 'D': case 'X': this.saveVisualMarks(); this.mode = 'normal'; this.deleteRange(type === 'block' ? { ...r, toEol: true } : asLines(), reg, false); done(); return;
        case 'y': this.saveVisualMarks(); this.applyOperator('y', r, reg); done(); return;
        case 'Y': this.saveVisualMarks(); this.applyOperator('y', type === 'block' ? { ...r, toEol: true } : asLines(), reg); done(); return;
        case 'c': case 's': this.saveVisualMarks(); this.mode = 'normal'; this.anchor = null; this.deleteRange(this.blockFix(r), reg, true); return;
        case 'C': case 'S': case 'R': this.saveVisualMarks(); this.mode = 'normal'; this.anchor = null; this.deleteRange(asLines(), reg, true); return;
        case '>': case '<': this.saveVisualMarks(); this.applyOperator(name, asLines(), reg); if (cmd.count > 1) for (let i = 1; i < cmd.count; i++) this.applyOperator(name, asLines(), reg); done(); return;
        case '~': case 'u': case 'U': this.saveVisualMarks(); this.mode = 'normal'; this.applyOperator(name, r, reg); done(); return;
        case 'J': case 'gJ': { this.saveVisualMarks(); const l = asLines(); this.mode = 'normal'; this.join(l.r1, Math.max(2, l.r2 - l.r1 + 1), name === 'J'); done(); return; }
        case 'r': {
          if (!isPrintable(cmd.arg)) return;
          this.saveVisualMarks(); this.mode = 'normal';
          this.mapRange(r, s => s.replace(/./g, cmd.arg));
          if (type === 'line') { this.row = r.r1; this.col = 0; } else if (type === 'block') { this.row = r.r1; this.col = r.c1; } else { this.row = r.start.row; this.col = r.start.col; }
          done(); return;
        }
        case 'p': case 'P': {
          const v = this.registers[reg ? reg.toLowerCase() : '"'];
          if (!v) return;
          const saved = { ...v };
          const replaced = this.extract(type === 'line' ? asLines() : r);
          const selToEol = type === 'char' && r.end.col >= this.lineLen(r.end.row) - 1;
          this.saveVisualMarks(); this.mode = 'normal';
          this.deleteRange(this.blockFix(type === 'line' ? asLines() : r), '_', false);
          if (type === 'line' && !saved.linewise) { this.lines.splice(this.row, 0, ''); this.col = 0; this.registers['"'] = saved; this.put('P', 1, '"'); }
          else if (saved.linewise && type !== 'line') { this.registers['"'] = saved; const line = this.lines[this.row]; this.lines.splice(this.row, 1, line.slice(0, this.col), line.slice(this.col)); this.row++; this.put('P', 1, '"'); }
          else {
            this.registers['"'] = saved;
            const atEnd = selToEol && this.lineLen(this.row) > 0 && this.col >= this.lineLen(this.row) - 1 && r.start.col > 0;
            this.put(atEnd ? 'p' : 'P', 1, '"');
          }
          if (!reg || reg === '"') this.registers['"'] = replaced;
          done(); return;
        }
        case 'I': case 'A': {
          if (type !== 'block') {
            this.saveVisualMarks();
            const pos = name === 'I' ? (type === 'line' ? { row: r.r1, col: firstNonBlank(this.lines[r.r1]) } : r.start) : (type === 'line' ? { row: r.r2, col: this.lineLen(r.r2) } : { row: r.end.row, col: r.end.col + 1 });
            this.mode = 'normal'; this.anchor = null;
            this.row = pos.row; this.col = pos.col;
            this.startInsert(1, 'i'); return;
          }
          this.saveVisualMarks();
          this.mode = 'normal'; this.anchor = null;
          if (name === 'A' && r.toEol) {
            this.row = r.r1; this.col = this.lineLen(r.r1);
            this.startInsert(1, 'A');
            this.session.block = { r1: r.r1, r2: r.r2, col: this.col, append: 'eol', eolStart: this.col, cursorCol: r.c1 };
            return;
          }
          const col = name === 'I' ? r.c1 : r.c2 + 1;
          this.row = r.r1;
          let l = this.lines[r.r1];
          if (l.length < col) { this.lines[r.r1] = l + ' '.repeat(col - l.length); }
          this.col = col;
          this.startInsert(1, name);
          this.session.block = { r1: r.r1, r2: r.r2, col, append: name === 'A', cursorCol: r.c1 };
          return;
        }
        case ':': this.saveVisualMarks(); this.mode = 'normal'; this.anchor = null; this.openCmdline(':', "'<,'>"); return;
        case '$': if (this.mode === 'vblock') { this.blockEol = true; this.col = Math.max(0, this.lineLen(this.row) - 1); } return;
        default: return;
      }
    }

    blockFix(r) { return r; }

    saveVisualMarks() {
      const r = this.visualRange();
      this.lastVisual = { mode: this.mode, anchor: { ...this.anchor }, row: this.row, col: this.col };
      this.marks['<'] = r.type === 'line' ? { row: r.r1, col: 0 } : { ...r.start };
      this.marks['>'] = r.type === 'line' ? { row: r.r2, col: this.lineLen(r.r2) } : { ...r.end };
    }

    /* ---------- undo, repeat, macros ---------- */

    undo(n) {
      let done = 0;
      for (let i = 0; i < n && this.undoStack.length; i++) {
        this.redoStack.push(this.snapshot());
        const s = this.undoStack.pop();
        this.restore(s);
        done++;
      }
      if (!done) this.say('Already at oldest change');
      else this.say(done + (done === 1 ? ' change' : ' changes') + ' undone');
      this.wantCol = this.col;
    }

    redo(n) {
      let done = 0;
      for (let i = 0; i < n && this.redoStack.length; i++) {
        this.undoStack.push(this.snapshot());
        this.restore(this.redoStack.pop());
        done++;
      }
      if (!done) this.say('Already at newest change');
      else this.say(done + (done === 1 ? ' change' : ' changes') + ' redone');
    }

    repeatDot(count) {
      const ch = this.lastChange;
      if (!ch) return;
      const keys = [];
      if (ch.reg) keys.push('"', ch.reg);
      const c = count || ch.count;
      if (c) keys.push(...String(c));
      keys.push(...ch.keys);
      if (ch.insert) keys.push(...ch.insert);
      this.depth++;
      const saved = this.lastChange;
      try { for (const k of keys) this.key(k); }
      finally { this.depth--; }
      this.lastChange = Object.assign({}, saved, { count: c });
    }

    stopRecording() {
      const keys = this.macroBuf.slice(0, -1); // drop the q that ended recording
      // also drop the "q" that started? It was consumed before recording began.
      this.macros[this.recording] = keys;
      this.registers[this.recording] = { text: keys.join(''), linewise: false };
      this.recording = null; this.macroBuf = [];
    }

    playMacro(reg, count) {
      if (reg === '@') reg = this.lastMacro;
      if (reg === ':') { if (this.lastEx) this.exCommand(this.lastEx); return; }
      if (!reg) return;
      const keys = this.macros[reg] || (this.registers[reg] ? [...this.registers[reg].text] : null);
      if (!keys) return this.fail('Register ' + reg + ' is empty');
      this.lastMacro = reg;
      if (this.depth > 50) return;
      this.depth++;
      try { for (let i = 0; i < count; i++) for (const k of keys) this.key(k); }
      finally { this.depth--; }
    }

    /* ---------- command line ---------- */

    openCmdline(prompt, initial) {
      this.cmdline = { prompt, text: initial || '', from: { row: this.row, col: this.col }, prevMode: this.mode };
      this.mode = 'cmdline';
    }

    cmdlineKey(k) {
      const c = this.cmdline;
      if (k === 'Esc') { this.mode = 'normal'; this.cmdline = null; return; }
      if (k === 'Backspace' || k === 'ctrl-h') {
        if (!c.text.length) { this.mode = 'normal'; this.cmdline = null; return; }
        c.text = c.text.slice(0, -1); return;
      }
      if (k === 'ctrl-u') { c.text = ''; return; }
      if (k === 'ctrl-w') { c.text = c.text.replace(/\S*\s*$/, ''); return; }
      if (k === 'Enter') {
        this.mode = 'normal'; this.cmdline = null;
        if (c.prompt === ':') { this.lastEx = c.text; this.exCommand(c.text); }
        else this.doSearch(c.text, c.prompt === '/', c.from);
        return;
      }
      if (k === 'Tab') { c.text += ' '; return; }
      if (isPrintable(k)) c.text += k;
    }

    doSearch(pattern, fwd, from) {
      if (!pattern) { if (!this.lastSearch) return; pattern = this.lastSearch.pattern; }
      this.lastSearch = { pattern, fwd };
      this.hlsearch = true;
      const q = this.searchFrom(pattern, fwd, from, 1);
      if (!q) return;
      this.marks["'"] = { ...from };
      this.row = q.row; this.col = q.col; this.wantCol = this.col;
      // If a search was the motion of an operator (d/foo), apply it.
      if (this.pendingSearchOp) {
        const op = this.pendingSearchOp; this.pendingSearchOp = null;
        const target = { row: q.row, col: q.col };
        this.row = from.row; this.col = from.col;
        let a = from; let b = target;
        if (cmpPos(b, a) < 0) { const t = a; a = b; b = t; }
        const end = this.prevCharPos(b);
        if (cmpPos(end, a) >= 0) this.applyOperator(op.op, { type: 'char', start: a, end }, op.reg);
      }
    }

    parseRange(spec) {
      const cur = this.row;
      const last = this.lastRow();
      if (spec === '%') return [0, last];
      const addr = (s) => {
        let m = /^(\.|\$|\d+|'[a-z<>])?([+-]\d*)*$/.exec(s);
        if (!m) return null;
        let base = cur; let rest = s;
        if (s.startsWith('.')) { base = cur; rest = s.slice(1); }
        else if (s.startsWith('$')) { base = last; rest = s.slice(1); }
        else if (/^\d/.test(s)) { const d = /^\d+/.exec(s)[0]; base = parseInt(d, 10) - 1; rest = s.slice(d.length); }
        else if (s.startsWith("'")) { const mk = this.marks[s[1]]; if (!mk) return null; base = mk.row; rest = s.slice(2); }
        const offs = rest.match(/[+-]\d*/g) || [];
        for (const o of offs) base += (o.length === 1 ? 1 : parseInt(o.slice(1), 10)) * (o[0] === '-' ? -1 : 1);
        return base;
      };
      const parts = spec.split(',');
      const a = addr(parts[0] || '.');
      const b = parts.length > 1 ? addr(parts[1] || '.') : a;
      if (a === null || b === null) return null;
      return [Math.max(0, Math.min(a, b)), Math.min(last, Math.max(a, b))];
    }

    exCommand(input) {
      const line = input.trim();
      if (!line) return;
      const m = /^((?:%|[.$\d'][^a-zA-Z!&]*|'[<>a-z][^a-zA-Z!&]*)?)\s*([a-zA-Z]*!?|&)(.*)$/.exec(line);
      if (!m) return this.fail('E492: Not an editor command: ' + line);
      let [, rangeSpec, name, rest] = m;
      // allow "'<,'>" style ranges that the regex split oddly
      const range = rangeSpec ? this.parseRange(rangeSpec.trim()) : null;
      if (rangeSpec && !range) return this.fail('E16: Invalid range');
      if (!name && range && /^\s*[<>]+\s*$/.test(rest)) {
        const op = rest.trim()[0];
        for (let i = 0; i < rest.trim().length; i++) this.applyOperator(op, { type: 'line', r1: range[0], r2: range[1] }, null);
        return;
      }
      if (!name && range) {
        this.marks["'"] = { row: this.row, col: this.col };
        this.row = range[1]; this.col = firstNonBlank(this.lines[this.row]); this.wantCol = this.col;
        return;
      }
      switch (name) {
        case 'w': case 'write': case 'up': case 'update':
          return this.say('"buffer" written (pretend: this is a browser, so nothing was saved)');
        case 'q': case 'quit': case 'q!': case 'quit!': case 'qa': case 'qa!':
          return this.say('In real Vim this quits. Here you can just close the tab.');
        case 'wq': case 'x': case 'xit': case 'wq!': case 'x!':
          return this.say('In real Vim this saves and quits. Nothing to save here.');
        case 'noh': case 'nohlsearch': case 'nohl': this.hlsearch = false; return;
        case 'u': case 'undo': this.undo(1); this._skipUndo = true; return;
        case 'red': case 'redo': this.redo(1); this._skipUndo = true; return;
        case 'd': case 'delete': {
          const [r1, r2] = range || [this.row, this.row];
          return void this.deleteRange({ type: 'line', r1, r2 }, null, false);
        }
        case 'y': case 'yank': {
          const [r1, r2] = range || [this.row, this.row];
          this.setRegister(null, { text: this.lines.slice(r1, r2 + 1).join('\n'), linewise: true }, 'y');
          return;
        }
        case 'j': case 'join': {
          const [r1, r2] = range || [this.row, this.row + 1];
          this.join(r1, Math.max(2, r2 - r1 + 1), true); return;
        }
        case 's': case 'substitute': case '&':
          return this.substitute(range || [this.row, this.row], name === '&' ? '' : rest);
        case 'set': case 'se': return this.setOption(rest.trim());
        case 'h': case 'help': return this.say('Tip: in real Vim, :help opens the manual. Try :help usr_01.txt there.');
        case 'e': case 'edit': case 'e!': return this.say('There is only one buffer here.');
        case 'reg': case 'registers': case 'di': case 'display': {
          const names = Object.keys(this.registers).sort();
          return this.say(names.length ? names.map(k => '"' + k + ' ' + JSON.stringify(this.registers[k].text).slice(1, -1).slice(0, 20)).join('   ') : 'No registers yet');
        }
        case 'marks': {
          const names = Object.keys(this.marks).filter(k => /[a-z]/.test(k)).sort();
          return this.say(names.length ? names.map(k => k + ' ' + (this.marks[k].row + 1) + ':' + this.marks[k].col).join('   ') : 'No marks set');
        }
        case '>': case '<': break;
        default: break;
      }
      if (/^[<>]+$/.test(line.replace(/^[^<>]*/, '')) && range) {
        const op = line.trim().slice(-1);
        this.applyOperator(op, { type: 'line', r1: range[0], r2: range[1] }, null); return;
      }
      if (/^\d+$/.test(line)) return;
      return this.fail('E492: Not an editor command: ' + line);
    }

    setOption(opt) {
      const known = { nu: 'number', number: 'number', nonu: 'number', nonumber: 'number', rnu: 'relativenumber', relativenumber: 'relativenumber', nornu: 'relativenumber', norelativenumber: 'relativenumber', ic: 'ignorecase', ignorecase: 'ignorecase', noic: 'ignorecase', noignorecase: 'ignorecase', hls: 'hlsearch', hlsearch: 'hlsearch', nohls: 'hlsearch', nohlsearch: 'hlsearch' };
      if (!known[opt]) return this.fail('E518: Unknown option: ' + opt);
      const on = !opt.startsWith('no');
      const name = known[opt];
      if (name === 'hlsearch') { this.hlsearch = on; return; }
      if (name === 'ignorecase') { this.options.smartcase = on; return; }
      this.options[name] = on;
    }

    substitute(range, rest) {
      let pattern; let rep; let flags = '';
      if (!rest) {
        if (!this.lastSub) return this.fail('E35: No previous regular expression');
        ({ pattern, rep } = this.lastSub);
      } else {
        const sep = rest[0];
        if (/[\w\s\\"|]/.test(sep)) return this.fail('E146: Regular expressions can\'t be delimited by letters');
        const parts = []; let cur = '';
        for (let i = 1; i < rest.length; i++) {
          if (rest[i] === '\\' && rest[i + 1] === sep) { cur += sep; i++; continue; }
          if (rest[i] === '\\') { cur += rest[i] + (rest[i + 1] || ''); i++; continue; }
          if (rest[i] === sep && parts.length < 2) { parts.push(cur); cur = ''; continue; }
          cur += rest[i];
        }
        parts.push(cur);
        pattern = parts[0] || (this.lastSearch && this.lastSearch.pattern) || '';
        rep = parts[1] || '';
        flags = parts[2] || '';
        this.lastSub = { pattern, rep };
      }
      let re = vimRegex(pattern, this.options.smartcase && !flags.includes('I'));
      if (!re) return this.fail('E486: Invalid pattern: ' + pattern);
      if (flags.includes('i')) re = new RegExp(re.source, 'gi');
      if (!flags.includes('g')) re = new RegExp(re.source, re.flags.replace('g', ''));
      const jsRep = vimReplacement(rep);
      let subs = 0; let linesChanged = 0; let lastRow = -1;
      const newLines = [];
      for (let r = 0; r < this.lines.length; r++) {
        if (r < range[0] || r > range[1]) { newLines.push(this.lines[r]); continue; }
        const line = this.lines[r];
        let n = 0;
        const counter = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
        const all = line.match(counter);
        if (all) n = re.flags.includes('g') ? all.length : 1;
        if (n) {
          subs += n; linesChanged++; lastRow = newLines.length;
          newLines.push(...line.replace(re, jsRep).split('\n'));
        } else newLines.push(line);
      }
      if (!subs) return this.fail('E486: Pattern not found: ' + pattern);
      this.lines = newLines;
      this.lastSearch = { pattern, fwd: true };
      this.row = lastRow; this.col = firstNonBlank(this.lines[lastRow]); this.wantCol = this.col;
      if (subs > 1 || linesChanged > 1) this.say(subs + ' substitution' + (subs > 1 ? 's' : '') + ' on ' + linesChanged + ' line' + (linesChanged > 1 ? 's' : ''));
    }
  }

  /* ---------- helpers for tests and lessons ---------- */

  /**
   * Parse "Hel[l]o|world" notation: "|" separates lines, [x] marks the
   * cursor on character x, and [] marks a cursor with no character under it
   * (empty line, or end of line in insert mode).
   */
  function parseMarked(s) {
    const lines = s.split('|');
    let row = 0; let col = 0; let found = false;
    const clean = lines.map((l, r) => {
      const i = l.indexOf('[');
      if (i >= 0 && !found) {
        const j = l.indexOf(']', i);
        if (j === i + 1 || j === i + 2) {
          found = true; row = r; col = i;
          return l.slice(0, i) + l.slice(i + 1, j) + l.slice(j + 1);
        }
      }
      return l;
    });
    return { text: clean.join('\n'), row, col, hasCursor: found };
  }

  function formatMarked(vim) {
    return vim.lines.map((l, r) => {
      if (r !== vim.row) return l;
      if (vim.col >= l.length) return l + '[]';
      return l.slice(0, vim.col) + '[' + l[vim.col] + ']' + l.slice(vim.col + 1);
    }).join('|');
  }

  /** Split a key string like "3dw<Esc>ihello<Enter>" into keys. */
  function keysFrom(str) {
    const out = [];
    const re = /<([A-Za-z]+(?:-[A-Za-z[\]]+)?)>|([\s\S])/gu;
    let m;
    while ((m = re.exec(str))) {
      if (m[1]) {
        const name = m[1];
        const c = /^[Cc]-(.+)$/.exec(name);
        if (c) out.push('ctrl-' + c[1].toLowerCase());
        else if (name === 'Space') out.push(' ');
        else if (name === 'BS') out.push('Backspace');
        else if (name === 'CR') out.push('Enter');
        else if (name === 'lt') out.push('<');
        else out.push(name);
      } else out.push(m[2]);
    }
    return out;
  }

  root.OpenVim = Object.assign(root.OpenVim || {}, { Vim, parseMarked, formatMarked, keysFrom, vimRegex });
})(typeof window !== 'undefined' ? window : globalThis);
