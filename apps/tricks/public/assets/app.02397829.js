/*!
 * App: the page, saved state and router, plus the Vim course (tutorial,
 * practice and challenges). The Markdown course lives in md-app.js. Plain JS, no dependencies.
 */
(function () {
  'use strict';

  const { Vim, parseMarked, formatMarked, keysFrom, lessons, challenges, help, pendingHelp } = window.OpenVim;
  const $ = (sel, el) => (el || document).querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const finePointer = window.matchMedia('(pointer: fine)').matches;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- saved state ---------- */

  const STORE_KEY = 'openvim:v1';
  const store = Object.assign(
    { done: {}, lesson: 0, theme: 'auto', keyboard: true, layout: 'qwerty', best: {} },
    (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; } })()
  );
  const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* private mode */ } };

  /* ---------- theme ---------- */

  const THEME_ICONS = {
    auto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 3v18" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>',
    light: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    dark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'
  };
  // The theme itself is handled by the shared mini-apps script (MiniTheme), which
  // also migrated the old store.theme setting. This button is the phone-sized
  // toggle; on wider screens the site bar has one.
  function applyTheme() {
    const mode = window.MiniTheme ? { system: 'auto', light: 'light', dark: 'dark' }[MiniTheme.get()] : 'auto';
    const btn = $('#theme-toggle');
    if (btn) {
      btn.innerHTML = THEME_ICONS[mode];
      const label = { auto: 'Theme: automatic', light: 'Theme: light', dark: 'Theme: dark' }[mode];
      btn.title = label; btn.setAttribute('aria-label', label + '. Click to change.');
    }
  }

  /* ---------- key display helpers ---------- */

  const KEY_NAMES = { ' ': 'Space', Esc: 'Esc', Enter: 'Enter', Backspace: '⌫', Tab: 'Tab' };
  function keyName(k) {
    if (KEY_NAMES[k]) return KEY_NAMES[k];
    const m = /^ctrl-(.)$/.exec(k);
    if (m) return 'Ctrl-' + m[1];
    return k;
  }
  /** Render a key sequence: special keys as <kbd>, typed runs as one code span. */
  function seqHtml(str) {
    const keys = keysFrom(str);
    let out = ''; let run = '';
    const flush = () => { if (run) { out += '<code class="seq">' + esc(run).replace(/ /g, '␣') + '</code>'; run = ''; } };
    for (const k of keys) {
      if (k.length === 1 && k !== ' ') run += k;
      else if (k === ' ' && run) run += ' ';
      else { flush(); out += '<kbd>' + esc(keyName(k)) + '</kbd>'; }
    }
    flush();
    return out;
  }

  /* ---------- editor view ---------- */

  function createEditor(vim, opts) {
    opts = opts || {};
    const el = document.createElement('div');
    el.className = 'editor' + (opts.tall ? ' tall' : '');
    el.innerHTML = `
      <div class="buffer" aria-hidden="true"></div>
      <div class="statusline"><span class="st-left"></span><span class="st-cmd"></span><span class="st-pos"></span></div>
      <div class="touchbar" role="toolbar" aria-label="Extra keys">
        <button type="button" data-key="Esc">Esc</button>
        <button type="button" data-ctrl aria-pressed="false">Ctrl</button>
        <button type="button" data-key="ArrowLeft" aria-label="Left">←</button>
        <button type="button" data-key="ArrowDown" aria-label="Down">↓</button>
        <button type="button" data-key="ArrowUp" aria-label="Up">↑</button>
        <button type="button" data-key="ArrowRight" aria-label="Right">→</button>
        <button type="button" data-key=":">:</button>
        <button type="button" data-key="/">/</button>
        <button type="button" data-key="$">$</button>
        <button type="button" data-key="0">0</button>
      </div>
      <textarea class="capture" aria-label="Vim editor. Type Vim commands here." autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="enter"></textarea>
      <div class="focus-hint">Click or tap to type</div>
      <div class="sr-only" aria-live="polite"></div>`;
    const buffer = $('.buffer', el);
    const ta = $('.capture', el);
    const live = $('.sr-only', el);
    const stLeft = $('.st-left', el); const stCmd = $('.st-cmd', el); const stPos = $('.st-pos', el);
    let targets = [];
    let stickyCtrl = false;
    let composing = false; let lastComposed = null;
    const keyListeners = [];

    function classesFor(row, len) {
      // Per-column class lists for selection, search matches and targets.
      const cls = new Array(len + 1).fill('');
      const add = (s, e, c) => { for (let i = Math.max(0, s); i < Math.min(e, len + 1); i++) cls[i] += ' ' + c; };
      for (const m of vim.matches()) if (m.row === row) add(m.start, m.end, 'hl');
      for (const s of vim.selection()) if (s.row === row) add(s.start, s.end, 'sel');
      for (const t of targets) if (t.row === row) add(t.col, t.col + 1, 'tgt');
      return cls;
    }

    function render() {
      const rel = vim.options.relativenumber;
      const showNum = vim.options.number !== false;
      let html = '';
      const lines = vim.lines;
      const cursorRow = vim.mode === 'cmdline' && vim.cmdline ? vim.cmdline.from.row : vim.row;
      const cursorCol = vim.mode === 'cmdline' && vim.cmdline ? vim.cmdline.from.col : vim.col;
      for (let r = 0; r < lines.length; r++) {
        const line = lines[r];
        const len = line.length;
        const cls = classesFor(r, len);
        let tx = '';
        let i = 0;
        while (i < len) {
          const isCur = r === cursorRow && i === cursorCol;
          let j = i + 1;
          if (!isCur) while (j < len && cls[j] === cls[i] && !(r === cursorRow && j === cursorCol)) j++;
          const c = (cls[i] + (isCur ? ' cur' : '')).trim();
          const text = esc(line.slice(i, j));
          tx += c ? `<span class="${c}">${text}</span>` : text;
          i = j;
        }
        const curAtEnd = r === cursorRow && cursorCol >= len;
        const endCls = cls[len] ? cls[len].trim() : '';
        if (curAtEnd) tx += `<span class="cur ${endCls}"> </span>`;
        else if (endCls) tx += `<span class="${endCls}"> </span>`;
        else if (!len) tx += '​';
        const num = rel ? (r === vim.row ? r + 1 : Math.abs(r - vim.row)) : r + 1;
        html += `<div class="ln${r === cursorRow ? ' current' : ''}" data-r="${r}">${showNum ? `<span class="num">${num}</span>` : ''}<span class="tx">${tx}</span></div>`;
      }
      buffer.innerHTML = html;

      el.className = el.className.replace(/\bmode-\S+|\bpending\b/g, '').trim() + ' mode-' + vim.mode + (vim.pending.length ? ' pending' : '');
      // Status line
      let left = '';
      if (vim.mode === 'cmdline' && vim.cmdline) left = esc(vim.cmdline.prompt + vim.cmdline.text) + '<span class="caret"></span>';
      else if (vim.message) left = `<span class="msg-${vim.messageType}">${esc(vim.message)}</span>`;
      else if (vim.modeLabel()) left = `<span class="mode">${esc(vim.modeLabel())}</span>`;
      if (vim.recording) left += `<span class="rec">recording @${esc(vim.recording)}</span>`;
      stLeft.innerHTML = left || '&nbsp;';
      stCmd.textContent = vim.showcmd();
      stPos.textContent = (vim.row + 1) + ',' + (vim.col + 1);
      if (vim.message) live.textContent = vim.message;

      // Keep the cursor in view.
      const cur = $('.cur', buffer);
      if (cur) {
        const b = buffer.getBoundingClientRect(); const c = cur.getBoundingClientRect();
        if (c.top < b.top + 8) buffer.scrollTop -= (b.top + 8 - c.top);
        else if (c.bottom > b.bottom - 8) buffer.scrollTop += (c.bottom - b.bottom + 8);
      }
      restartBlink();
    }

    let blinkTimer = null;
    function restartBlink() {
      el.classList.remove('blink');
      clearTimeout(blinkTimer);
      if (!reducedMotion) blinkTimer = setTimeout(() => el.classList.add('blink'), 600);
    }

    function send(key) {
      if (stickyCtrl && key.length === 1) { key = 'ctrl-' + key.toLowerCase(); setCtrl(false); }
      for (const fn of keyListeners) if (fn(key) === false) return;
      vim.feed(key);
    }
    function setCtrl(on) { stickyCtrl = on; const b = $('[data-ctrl]', el); if (b) b.setAttribute('aria-pressed', String(on)); }

    const NAMED = { Escape: 'Esc', Enter: 'Enter', Backspace: 'Backspace', Tab: 'Tab', Delete: 'Delete', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', Home: 'Home', End: 'End' };
    ta.addEventListener('keydown', (e) => {
      if (e.isComposing || composing || e.key === 'Dead' || e.key === 'Process' || e.key === 'Unidentified') return;
      lastComposed = null;
      if (e.metaKey) return; // leave Cmd shortcuts to the browser
      let key = e.key;
      if (NAMED[key]) key = NAMED[key];
      else if (key.length !== 1 && [...key].length !== 1) return; // Shift, Control, F-keys...
      else if (e.ctrlKey && !e.altKey) key = key === '[' ? 'Esc' : 'ctrl-' + key.toLowerCase();
      if (e.ctrlKey && !e.altKey && NAMED[e.key] && key !== 'Esc') return;
      e.preventDefault();
      send(key);
    });
    ta.addEventListener('compositionstart', () => { composing = true; });
    ta.addEventListener('compositionend', (e) => {
      composing = false;
      if (e.data) { for (const ch of e.data) send(ch); lastComposed = e.data; }
      ta.value = '';
    });
    ta.addEventListener('input', (e) => {
      if (composing || e.isComposing) return;
      const type = e.inputType || '';
      if (type === 'deleteContentBackward') send('Backspace');
      else if (type === 'insertLineBreak' || type === 'insertParagraph') send('Enter');
      else {
        const data = e.data != null ? e.data : ta.value.trim();
        if (data && data !== lastComposed) for (const ch of data) send(ch);
      }
      lastComposed = null;
      ta.value = ' '; // a character for Backspace to delete on phones
      ta.setSelectionRange(1, 1);
    });
    ta.addEventListener('focus', () => { el.classList.add('focused'); ta.value = ' '; ta.setSelectionRange(1, 1); render(); });
    ta.addEventListener('blur', () => { el.classList.remove('focused'); render(); });

    el.addEventListener('mousedown', (e) => {
      if (e.target.closest('.touchbar')) return;
      e.preventDefault();
      focus();
      const pos = posFromPoint(e.clientX, e.clientY);
      if (pos && vim.mode !== 'cmdline') {
        vim.pending = [];
        if (vim.mode === 'insert' || vim.mode === 'replace') { vim.row = pos.row; vim.col = Math.min(pos.col, vim.lines[pos.row].length); }
        else vim.setCursor(pos.row, pos.col);
        vim.emit();
      }
    });
    el.addEventListener('touchend', (e) => { if (!e.target.closest('.touchbar')) focus(); });
    $('.touchbar', el).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-ctrl')) setCtrl(!stickyCtrl);
      else send(b.dataset.key);
      focus();
    });

    function posFromPoint(x, y) {
      let node = null; let offset = 0;
      if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); if (p) { node = p.offsetNode; offset = p.offset; } }
      else if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); if (r) { node = r.startContainer; offset = r.startOffset; } }
      if (!node) return null;
      const lineEl = (node.nodeType === 1 ? node : node.parentElement).closest('.ln');
      if (!lineEl || !buffer.contains(lineEl)) return null;
      const tx = $('.tx', lineEl);
      if (!tx || !tx.contains(node)) return { row: +lineEl.dataset.r, col: 0 };
      let col = 0;
      const walker = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        if (n === node) { col += offset; break; }
        col += n.textContent.length;
      }
      return { row: +lineEl.dataset.r, col };
    }

    function focus() {
      if (document.activeElement !== ta) ta.focus({ preventScroll: true });
    }

    const off = vim.on(render);
    render();
    return {
      el, render, focus,
      onKey(fn) { keyListeners.push(fn); },
      setTargets(t) { targets = t || []; render(); },
      flash() { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); },
      destroy() { off(); }
    };
  }

  /* ---------- on-screen keyboard ---------- */

  const LAYOUTS = {
    qwerty: { name: 'QWERTY', rows: [['`1234567890-=', '~!@#$%^&*()_+'], ['qwertyuiop[]\\', 'QWERTYUIOP{}|'], ["asdfghjkl;'", 'ASDFGHJKL:"'], ['zxcvbnm,./', 'ZXCVBNM<>?']] },
    dvorak: { name: 'Dvorak', rows: [['`1234567890[]', '~!@#$%^&*(){}'], ["',.pyfgcrl/=\\", '"<>PYFGCRL?+|'], ['aoeuidhtns-', 'AOEUIDHTNS_'], [';qjkxbmwvz', ':QJKXBMWVZ']] },
    colemak: { name: 'Colemak', rows: [['`1234567890-=', '~!@#$%^&*()_+'], ['qwfpgjluy;[]\\', 'QWFPGJLUY:{}|'], ["arstdhneio'", 'ARSTDHNEIO"'], ['zxcvbkm,./', 'ZXCVBKM<>?']] },
    qwertz: { name: 'QWERTZ (letters only)', rows: [['`1234567890-=', '~!@#$%^&*()_+'], ['qwertzuiop[]\\', 'QWERTZUIOP{}|'], ["asdfghjkl;'", 'ASDFGHJKL:"'], ['yxcvbnm,./', 'YXCVBNM<>?']] },
    azerty: { name: 'AZERTY (letters only)', rows: [['`1234567890-=', '~!@#$%^&*()_+'], ['azertyuiop[]\\', 'AZERTYUIOP{}|'], ["qsdfghjklm'", 'QSDFGHJKLM"'], ['wxcvbn,./;', 'WXCVBN<>?:']] }
  };

  function createKeyboard(opts) {
    opts = opts || {};
    const wrap = document.createElement('div');
    wrap.className = 'kb-wrap';
    let current = null;

    function build() {
      const layout = LAYOUTS[store.layout] || LAYOUTS.qwerty;
      const opts = Object.entries(LAYOUTS).map(([id, l]) => `<option value="${id}"${id === store.layout ? ' selected' : ''}>${l.name}</option>`).join('');
      let html = `<div class="kb-bar"><span class="kb-desc">${opts.practice ? 'Keys light up as you press them.' : 'The highlighted key is the next one to press on your keyboard.'}</span><span class="spacer"></span>
        <label>Layout <select class="kb-layout">${opts}</select></label>
        <button type="button" class="btn ghost kb-toggle">${store.keyboard ? 'Hide keyboard' : 'Show keyboard'}</button></div>`;
      if (store.keyboard) {
        const k = (id, label, cls, small) => `<div class="key ${cls || ''}" data-k="${esc(id)}">${small ? `<small>${esc(small)}</small>` : ''}${esc(label)}</div>`;
        const rows = layout.rows;
        html += '<div class="keyboard" aria-hidden="true">';
        html += `<div class="kb-row">${k('Esc', 'Esc', 'label')}${'<div class="key" style="visibility:hidden"></div>'.repeat(13)}</div>`;
        const charKeys = (row) => [...row[0]].map((c, i) => {
          const s = row[1][i];
          const letter = /[a-z]/.test(c);
          return k(c, letter ? s : c, '', letter ? '' : s);
        }).join('');
        html += `<div class="kb-row">${charKeys(rows[0])}${k('Backspace', '⌫', 'label w15')}</div>`;
        html += `<div class="kb-row">${k('Tab', 'Tab', 'label w15')}${charKeys(rows[1])}</div>`;
        html += `<div class="kb-row">${k('Caps', 'Caps', 'label w175')}${charKeys(rows[2])}${k('Enter', 'Enter', 'label w2')}</div>`;
        html += `<div class="kb-row">${k('Shift', 'Shift', 'label w2')}${charKeys(rows[3])}${k('Shift', 'Shift', 'label w2')}</div>`;
        html += `<div class="kb-row">${k('Ctrl', 'Ctrl', 'label w15')}${k('Alt', 'Alt', 'label')}${k(' ', 'Space', 'label w6')}${k('Alt', 'Alt', 'label')}${k('Ctrl', 'Ctrl', 'label w15')}</div>`;
        html += '</div>';
      }
      wrap.innerHTML = html;
      $('.kb-layout', wrap).addEventListener('change', (e) => { store.layout = e.target.value; save(); build(); highlight(current); });
      $('.kb-toggle', wrap).addEventListener('click', () => { store.keyboard = !store.keyboard; save(); build(); highlight(current); });
    }

    function idsFor(key) {
      if (!key) return [];
      if (key === 'Esc' || key === 'Enter' || key === 'Backspace' || key === 'Tab' || key === ' ') return [key];
      const m = /^ctrl-(.)$/.exec(key);
      if (m) return ['Ctrl'].concat(idsFor(m[1]));
      const layout = LAYOUTS[store.layout] || LAYOUTS.qwerty;
      for (const row of layout.rows) {
        const i = row[0].indexOf(key); if (i >= 0) return [key];
        const j = row[1].indexOf(key); if (j >= 0) return [row[0][j], 'Shift'];
      }
      return [];
    }

    function highlight(key) {
      current = key;
      wrap.querySelectorAll('.key.next').forEach((e) => e.classList.remove('next'));
      for (const id of idsFor(key)) wrap.querySelectorAll(`.key[data-k="${CSS.escape(id)}"]`).forEach((e) => e.classList.add('next'));
    }

    function press(key) {
      for (const id of idsFor(key)) wrap.querySelectorAll(`.key[data-k="${CSS.escape(id)}"]`).forEach((e) => {
        e.classList.add('pressed'); setTimeout(() => e.classList.remove('pressed'), 140);
      });
    }

    build();
    return { el: wrap, highlight, press };
  }

  /* ---------- views ---------- */

  const main = $('#main');
  let cleanup = null;
  function mount(html) {
    if (cleanup) { cleanup(); cleanup = null; }
    main.innerHTML = html;
    window.scrollTo(0, 0);
  }

  function lessonIndexFrom(n) { return Math.max(0, Math.min(lessons.length - 1, n)); }

  function previewHtml(marked, withCursor) {
    const p = parseMarked(marked);
    if (!withCursor) return esc(p.text);
    return p.text.split('\n').map((line, r) => {
      if (r !== p.row) return esc(line);
      return esc(line.slice(0, p.col)) + '<mark>' + esc(line[p.col] || ' ') + '</mark>' + esc(line.slice(p.col + 1));
    }).join('\n');
  }

  function renderTutorial(index) {
    const lesson = lessons[index];
    store.lesson = index; save();
    const doneCount = lessons.filter((l) => store.done[l.id]).length;
    const total = lessons.length;
    const list = lessons.map((l, i) => `<li><a href="#/lesson/${i + 1}" class="${store.done[l.id] ? 'done' : ''}"${i === index ? ' aria-current="page"' : ''}>${esc(l.title)}</a></li>`).join('');
    mount(`
      <div class="tutorial">
        <details class="lesson-nav" ${window.innerWidth > 900 ? 'open' : ''}>
          <summary><div class="progress-head"><strong>Lessons</strong><span>${doneCount} of ${total} done <span class="toggle">▾</span></span></div></summary>
          <div class="bar" role="progressbar" aria-label="Lessons done" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${doneCount}"><i style="width:${(doneCount / total) * 100}%"></i></div>
          <ol class="lesson-list">${list}</ol>
        </details>
        <article>
          <p class="eyebrow">Vim · Lesson ${index + 1} of ${total}</p>
          <div class="lesson-head"><h1>${esc(lesson.title)}</h1></div>
          ${lesson.keys.length ? `<div class="chips">${lesson.keys.map((k) => `<kbd>${esc(k)}</kbd>`).join('')}</div>` : ''}
          <div class="lesson-body">${lesson.body}</div>
          <div id="lesson-work"></div>
          <div class="lesson-foot">
            ${index > 0 ? `<a class="btn" href="#/lesson/${index}">← <span class="long">${esc(lessons[index - 1].title)}</span><span class="short">Previous</span></a>` : ''}
            <span class="spacer"></span>
            ${index < total - 1 ? `<a class="btn" href="#/lesson/${index + 2}"><span class="long">${esc(lessons[index + 1].title)}</span><span class="short">Next</span> →</a>` : ''}
          </div>
        </article>
      </div>`);
    const work = $('#lesson-work');
    if (lesson.final) { if (!store.done[lesson.id]) { store.done[lesson.id] = true; save(); } renderFinal(work); return; }
    runLesson(work, lesson, index);
  }

  function renderFinal(work) {
    work.innerHTML = `
      <div class="card" style="padding:18px 20px;margin-top:18px">
        <h2 style="margin-top:0;font-size:1.15rem">Everything you learned, on one page</h2>
        <div class="help-panel" style="position:static;padding:0;max-height:none;box-shadow:none;border:0">${helpGroupsHtml(help)}</div>
      </div>
      <div class="row" style="margin-top:16px">
        <a class="btn primary" href="#/practice">Open the practice editor</a>
        <a class="btn" href="#/challenges">Try the challenges</a>
        <a class="btn" href="#/courses">Pick another course</a>
        <span class="spacer"></span>
        <button type="button" class="btn ghost" id="reset-progress">Reset my progress</button>
      </div>`;
    $('#reset-progress').addEventListener('click', () => {
      if (!window.confirm('Clear your lesson progress and challenge scores in this browser?')) return;
      store.done = {}; store.best = {}; store.lesson = 0; save();
      location.hash = '#/lesson/1';
    });
  }

  function runLesson(work, lesson, index) {
    const vim = new Vim('');
    const editor = createEditor(vim);
    const keyboard = createKeyboard();
    work.innerHTML = '<div class="task" id="task"></div>';
    work.append(editor.el, keyboard.el);
    const taskEl = $('#task', work);
    let taskIdx = 0; let task = null; let startState = null; let cursorOnly = false;
    let hint = []; let hintPos = 0; let solved = false; let lessonDone = false; let timer = null;

    function dots() {
      return lesson.tasks.map((_, i) => `<i class="${i < taskIdx || (i === taskIdx && solved) ? 'done' : i === taskIdx ? 'now' : ''}"></i>`).join('');
    }

    function loadTask(i) {
      clearTimeout(timer);
      taskIdx = i; task = lesson.tasks[i]; solved = false; lessonDone = false;
      const st = parseMarked(task.start);
      vim.reset(st.text, st.row, st.col);
      if (task.setup) { vim.feed(keysFrom(task.setup)); vim.setCursor(st.row, st.col); }
      vim.message = ''; vim.keyCount = 0;
      startState = formatMarked(vim);
      cursorOnly = !task.goalKey && parseMarked(task.goal).text === vim.text();
      editor.setTargets(cursorOnly ? [{ row: parseMarked(task.goal).row, col: parseMarked(task.goal).col }] : []);
      hint = keysFrom(task.keys || ''); hintPos = 0;
      keyboard.highlight(hint[0]);
      const goal = task.goalKey ? '' : cursorOnly
        ? '<div class="goal-preview">Move the cursor to the highlighted character.</div>'
        : `<div class="goal-preview">Make it look like this:<pre>${esc(parseMarked(task.goal).text)}</pre></div>`;
      taskEl.className = 'task';
      taskEl.innerHTML = `
        <div class="task-top"><span>Task ${i + 1} of ${lesson.tasks.length}</span><span class="dots">${dots()}</span><span class="solved-badge">✓ Done</span><span class="spacer"></span>
          <button type="button" class="btn ghost" data-act="reset" title="Start this task again">Reset</button>
          ${i < lesson.tasks.length - 1 ? '<button type="button" class="btn ghost" data-act="skip">Skip</button>' : ''}</div>
        <div class="task-prompt">${task.prompt}</div>
        ${goal}
        ${task.keys ? `<div class="hint">One way to do it: ${seqHtml(task.keys)}</div>` : ''}`;
      if (finePointer) editor.focus();
    }

    function finishLesson() {
      lessonDone = true;
      if (!store.done[lesson.id] && window.MiniStats) window.MiniStats.event('lesson_done', 'vim/' + (index + 1));
      store.done[lesson.id] = true; save();
      const next = lessons[index + 1];
      keyboard.highlight(next ? 'Enter' : null);
      taskEl.className = 'complete';
      taskEl.innerHTML = `<strong>Lesson complete.</strong><span class="muted">${next ? 'Press Enter in the editor, or click, to go on.' : ''}</span><span class="spacer"></span>
        <button type="button" class="btn ghost" data-act="again">Do it again</button>
        ${next ? `<a class="btn primary" href="#/lesson/${index + 2}">Next: ${esc(next.title)} →</a>` : ''}`;
      // Update the sidebar tick without a full re-render.
      const link = document.querySelector(`.lesson-list a[href="#/lesson/${index + 1}"]`);
      if (link) link.classList.add('done');
      const doneCount = lessons.filter((l) => store.done[l.id]).length;
      const bar = $('.bar > i'); if (bar) bar.style.width = (doneCount / lessons.length) * 100 + '%';
      const head = $('.progress-head span'); if (head) head.innerHTML = `${doneCount} of ${lessons.length} done <span class="toggle">▾</span>`;
    }

    function complete() {
      if (solved) return;
      solved = true;
      taskEl.classList.add('solved');
      const d = $('.dots', taskEl); if (d) d.innerHTML = dots();
      keyboard.highlight(null);
      editor.flash();
      timer = setTimeout(() => {
        if (taskIdx < lesson.tasks.length - 1) loadTask(taskIdx + 1);
        else finishLesson();
      }, 900);
    }

    function check() {
      if (solved || lessonDone || !task || task.goalKey) return;
      if (vim.mode !== 'normal' || vim.pending.length) return;
      const g = parseMarked(task.goal);
      if (cursorOnly) { if (vim.text() === g.text && vim.row === g.row && vim.col === g.col) complete(); }
      else if (vim.text() === g.text) complete();
    }

    editor.onKey((key) => {
      keyboard.press(key);
      if (lessonDone) {
        if (key === 'Enter' && lessons[index + 1]) { location.hash = `#/lesson/${index + 2}`; }
        return false;
      }
      if (solved) return false;
      if (task && task.goalKey === key) { complete(); return false; }
      if (hint.length) {
        if (hint[hintPos] === key) hintPos++;
        else hintPos = hint[0] === key ? 1 : 0;
        keyboard.highlight(hint[hintPos] || null);
      }
      return true;
    });
    const off = vim.on(check);

    taskEl.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]');
      if (!act) return;
      if (act.dataset.act === 'reset') loadTask(taskIdx);
      if (act.dataset.act === 'skip') loadTask(taskIdx + 1);
      if (act.dataset.act === 'again') loadTask(0);
      editor.focus();
    });

    loadTask(0);
    cleanup = () => { clearTimeout(timer); off(); editor.destroy(); };
  }

  /* ---------- command reference ---------- */

  function helpGroupsHtml(groups) {
    return groups.map(([title, items]) => `
      <div class="help-group"><h3>${esc(title)}</h3><dl>${items.map(([k, d]) => `<dt>${esc(k)}</dt><dd>${esc(d)}</dd>`).join('')}</dl></div>`).join('');
  }

  function contextHelp(vim) {
    const OPS = ['d', 'c', 'y', '>', '<', '='];
    if (vim.mode === 'cmdline') {
      return { title: vim.cmdline.prompt === ':' ? 'Command line' : 'Searching', sub: 'Enter runs it, Esc cancels.', groups: vim.cmdline.prompt === ':'
        ? [['Commands', [['s/a/b/', 'replace first a with b on this line'], ['s/a/b/g', 'replace all on this line'], ['%s/a/b/g', 'replace everywhere'], ['42', 'go to line 42'], ['d', 'delete this line'], ['noh', 'clear search highlight'], ['set rnu', 'relative line numbers'], ['set nu / nonu', 'line numbers on / off'], ['w q wq', 'save, quit (pretend)']]]]
        : [['Patterns', [['text', 'plain text'], ['\\<word\\>', 'whole word'], ['.', 'any character'], ['*', 'repeat the previous item'], ['^ $', 'start / end of line'], ['\\c', 'ignore case']]]] };
    }
    if (vim.mode === 'insert' || vim.mode === 'replace') {
      return { title: vim.mode === 'insert' ? 'Insert mode' : 'Replace mode', sub: 'Type text. Esc goes back to Normal mode.', groups: [['Keys', [['Esc', 'back to Normal mode'], ['Backspace', 'delete before the cursor'], ['Ctrl-w', 'delete the word before the cursor'], ['Ctrl-u', 'delete to the start of the line'], ['Enter', 'new line'], ['Arrows', 'move without leaving Insert mode']]]] };
    }
    // Strip register and count from the pending keys.
    let p = vim.pending.slice();
    if (p[0] === '"' && p.length >= 2) p = p.slice(2);
    while (p.length && /^[0-9]$/.test(p[0]) && !(p[0] === '0' && p.length === 1 && false)) p = p.slice(1);
    const last = p[p.length - 1];
    const joined = p.join('');
    if (vim.pending[0] === '"' && vim.pending.length === 1) return { title: 'Register', sub: 'Choose a register.', groups: [['Registers', pendingHelp.register]] };
    if (p.length) {
      const opMatch = OPS.includes(p[0]) || ['g~', 'gu', 'gU'].includes(p.slice(0, 2).join(''));
      if (opMatch && (last === 'i' || last === 'a')) return { title: `${joined}: which text object?`, sub: last === 'i' ? 'i = inside' : 'a = around', groups: [['Objects', pendingHelp.textobj]] };
      if (opMatch && ['f', 'F', 't', 'T'].includes(last)) return { title: `${joined}: which character?`, sub: 'Type the character to find.', groups: [['Next key', pendingHelp.char]] };
      if (opMatch) return { title: `${joined}: now a motion`, sub: 'Say what to ' + ({ d: 'delete', c: 'change', y: 'yank', '>': 'indent', '<': 'unindent' }[p[0]] || 'change') + '.', groups: [['Motions and objects', pendingHelp.operator]] };
      if (['f', 'F', 't', 'T', 'r'].includes(last)) return { title: `${joined}: which character?`, sub: last === 'r' ? 'The replacement character.' : 'The character to find on this line.', groups: [['Next key', pendingHelp.char]] };
      if (pendingHelp[last]) return { title: `After ${keyName(last)}`, sub: 'What comes next:', groups: [['Next key', pendingHelp[last]]] };
      if (vim.isVisual() && (last === 'i' || last === 'a')) return { title: 'Select a text object', sub: '', groups: [['Objects', pendingHelp.textobj]] };
    }
    if (vim.isVisual()) {
      return { title: vim.modeLabel().replace(/-/g, '').trim().toLowerCase().replace(/^./, (c) => c.toUpperCase()), sub: 'Move to grow the selection, then act on it.', groups: [['Act on the selection', [['d x', 'delete'], ['y', 'yank'], ['c', 'change'], ['> <', 'indent / unindent'], ['U u ~', 'upper, lower, toggle case'], ['J', 'join lines'], ['r', 'replace every character'], ['p', 'replace with the register'], ['I A', 'block insert / append'], ['o', 'go to the other end'], ['Esc', 'cancel']]], help[0]] };
    }
    return { title: 'Command reference', sub: 'This list follows what you type. Try pressing d.', groups: help };
  }

  /* ---------- practice ---------- */

  const PRACTICE_TEXT = [
    'Welcome to the practice editor. Everything you type here is real Vim.',
    '',
    'The quick brown fox jumps over the lazy dog.',
    'Try: dw, ciw, 3x, yyp, ~, ., u and Ctrl-r.',
    '',
    'function greet(name) {',
    '  const message = "Hello, " + name + "!";',
    '  console.log(message);',
    '  return message;',
    '}',
    '',
    'shopping list:',
    'apples',
    'bread',
    'coffee',
    '',
    'Search with /fox, replace with :%s/dog/cat/g, record a macro with qa.'
  ].join('\n');

  function renderPractice() {
    mount(`
      <div class="page-head"><h1>Practice</h1><p>A free Vim editor with a command reference that follows what you type. Nothing is saved; reset whenever you like.</p></div>
      <div class="practice">
        <div>
          <div id="practice-editor"></div>
          <div class="toolbar">
            <button type="button" class="btn" data-act="reset">Reset text</button>
            <button type="button" class="btn" data-act="clear">Empty editor</button>
            <button type="button" class="btn ghost" data-act="rnu" aria-pressed="false">Relative line numbers</button>
          </div>
          <div id="practice-kb"></div>
        </div>
        <aside class="help-panel card" aria-live="polite"></aside>
      </div>`);
    const vim = new Vim(PRACTICE_TEXT);
    const editor = createEditor(vim, { tall: true });
    $('#practice-editor').append(editor.el);
    const keyboard = createKeyboard({ practice: true });
    keyboard.highlight(null);
    $('#practice-kb').append(keyboard.el);
    editor.onKey((k) => { keyboard.press(k); return true; });
    const panel = $('.help-panel');
    let lastKey = '';
    const updateHelp = () => {
      const c = contextHelp(vim);
      const sig = c.title + c.groups.length;
      if (sig === lastKey) return;
      lastKey = sig;
      panel.innerHTML = `<h2>${esc(c.title)}</h2>${c.sub ? `<p class="help-sub">${esc(c.sub)}</p>` : ''}${helpGroupsHtml(c.groups)}`;
    };
    const off = vim.on(updateHelp);
    updateHelp();
    const rnuBtn = $('[data-act="rnu"]');
    const syncRnu = () => rnuBtn.setAttribute('aria-pressed', String(!!vim.options.relativenumber));
    vim.on(syncRnu);
    main.querySelector('.toolbar').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      if (b.dataset.act === 'reset') vim.reset(PRACTICE_TEXT);
      if (b.dataset.act === 'clear') vim.reset('');
      if (b.dataset.act === 'rnu') { vim.options.relativenumber = !vim.options.relativenumber; vim.emit(); }
      editor.focus();
    });
    if (finePointer) editor.focus();
    cleanup = () => { off(); editor.destroy(); };
  }

  /* ---------- challenges ---------- */

  const par = (c) => keysFrom(c.solution).length;

  function renderChallenges() {
    const cards = challenges.map((c, i) => {
      const best = store.best[c.id];
      return `<a class="challenge-card card" href="#/challenges/${c.id}">
        <span class="num">CHALLENGE ${i + 1}</span>
        <h2>${esc(c.title)}</h2>
        <span class="meta"><span>Par ${par(c)}</span>${best ? `<span class="best">Best ${best}${best <= par(c) ? ' <span class="star">★</span>' : ''}</span>` : '<span>Not solved yet</span>'}</span>
      </a>`;
    }).join('');
    const solvedCount = challenges.filter((c) => store.best[c.id]).length;
    mount(`
      <div class="page-head"><h1>Challenges</h1><p>Turn the start text into the target using as few keystrokes as you can. Par is the number of keys in our solution. Beat it or match it for a star. ${solvedCount ? `You have solved ${solvedCount} of ${challenges.length}.` : ''}</p></div>
      <div class="challenge-grid">${cards}</div>`);
  }

  function renderChallenge(id) {
    const idx = challenges.findIndex((c) => c.id === id);
    if (idx < 0) { renderChallenges(); return; }
    const c = challenges[idx];
    const next = challenges[idx + 1];
    mount(`
      <div class="page-head"><p class="eyebrow">Challenge ${idx + 1} of ${challenges.length}</p><h1>${esc(c.title)}</h1></div>
      <div class="vs">
        <div><h3>Start</h3><pre>${esc(parseMarked(c.start).text)}</pre></div>
        <div><h3>Target</h3><pre>${esc(c.target.split('|').join('\n'))}</pre></div>
      </div>
      <div id="ch-editor"></div>
      <div class="score"><span>Keystrokes <b id="ch-count">0</b></span><span>Par <b>${par(c)}</b></span><span>Your best <b id="ch-best">${store.best[c.id] || '–'}</b></span></div>
      <div id="ch-banner"></div>
      <div class="row">
        <button type="button" class="btn" data-act="restart">Restart</button>
        <button type="button" class="btn ghost" data-act="solution">Show a solution</button>
        <span class="spacer"></span>
        <a class="btn ghost" href="#/challenges">All challenges</a>
        ${next ? `<a class="btn" href="#/challenges/${next.id}">Next →</a>` : ''}
      </div>
      <p class="solution" id="ch-solution" hidden>One solution: ${seqHtml(c.solution)}</p>`);
    const vim = new Vim('');
    const editor = createEditor(vim);
    $('#ch-editor').append(editor.el);
    const target = c.target.split('|').join('\n');
    let solved = false;
    const start = () => {
      const st = parseMarked(c.start);
      vim.reset(st.text, st.row, st.col);
      solved = false; $('#ch-banner').innerHTML = ''; $('#ch-count').textContent = '0';
    };
    const off = vim.on(() => {
      $('#ch-count').textContent = vim.keyCount;
      if (solved || vim.mode !== 'normal' || vim.pending.length || vim.text() !== target) return;
      solved = true;
      const n = vim.keyCount;
      const prev = store.best[c.id];
      if (!prev || n < prev) { store.best[c.id] = n; save(); $('#ch-best').textContent = n; }
      const p = par(c);
      const verdict = n < p ? 'Under par. Impressive!' : n === p ? 'Right on par.' : `Par is ${p}. Can you do it in fewer?`;
      $('#ch-banner').innerHTML = `<div class="banner"><strong>Solved in ${n} keystrokes.</strong> <span>${verdict}</span><span class="spacer"></span>
        <button type="button" class="btn" data-act="restart">Try again</button>${next ? `<a class="btn primary" href="#/challenges/${next.id}">Next challenge →</a>` : ''}</div>`;
      editor.flash();
    });
    main.addEventListener('click', onClick);
    function onClick(e) {
      const b = e.target.closest('[data-act]'); if (!b) return;
      if (b.dataset.act === 'restart') { start(); editor.focus(); }
      if (b.dataset.act === 'solution') { $('#ch-solution').hidden = false; b.remove(); }
    }
    start();
    if (finePointer) editor.focus();
    cleanup = () => { off(); editor.destroy(); main.removeEventListener('click', onClick); };
  }

  /* ---------- engine tests ---------- */

  /* ---------- cheat sheet (from rtorr/vim-cheat-sheet, MIT) ---------- */

  function renderSheet() {
    const sheet = window.OpenVim.vimSheet;
    const langs = sheet.langs;
    mount(`
      <div class="page-head"><h1>Vim cheat sheet</h1><p>Every common Vim command on one page, in ${langs.length} languages. Type to filter. Try any of them in <a href="#/practice">Practice</a>.</p><p class="sheet-link"><a class="btn" href="/sheets/?c=vim"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V3h10v6M7 18H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/></svg>Print / Save as PDF</a></p></div>
      <div class="toolbar vs-bar">
        <input type="search" class="vs-filter" placeholder="Filter, e.g. paste or :w" aria-label="Filter commands" autocomplete="off" spellcheck="false">
        <span class="spacer"></span>
        <label class="vs-lang-label"><span>Language</span>
          <select class="vs-lang">${langs.map(([id, , name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('')}</select></label>
      </div>
      <div class="vsheet" id="vs"></div>
      <p class="vs-empty muted" hidden>No commands match.</p>
      <p class="vs-credit muted">From <a href="https://github.com/rtorr/vim-cheat-sheet" target="_blank" rel="noopener">vim-cheat-sheet</a> by Richard Torruellas and its contributors and translators, used under the MIT licence.</p>`);
    const box = $('#vs'); const filter = $('.vs-filter'); const select = $('.vs-lang');
    let loading = 0;
    function apply() {
      const q = filter.value.trim().toLowerCase();
      let shown = 0;
      box.querySelectorAll('section').forEach((sec) => {
        let any = false;
        sec.querySelectorAll('li').forEach((li) => { const hit = !q || li.textContent.toLowerCase().includes(q); li.hidden = !hit; if (hit) any = true; });
        sec.querySelectorAll('.vs-tip').forEach((tip) => { tip.hidden = !!q; });
        const titleHit = q && $('h2', sec).textContent.toLowerCase().includes(q);
        if (titleHit) { sec.querySelectorAll('li').forEach((li) => { li.hidden = false; }); any = true; }
        sec.hidden = !any; if (any) shown++;
      });
      $('.vs-empty').hidden = shown > 0;
    }
    function show(data) {
      box.innerHTML = data.html;
      box.dir = data.dir; box.lang = data.tag;
      apply();
    }
    function load(id) {
      const n = ++loading;
      if (id === 'en_us') { show(sheet.en); return; }
      box.setAttribute('aria-busy', 'true');
      fetch(sheet.base + id + '.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then((d) => { if (n === loading) show(d); })
        .catch(() => { if (n === loading) { show(sheet.en); select.value = 'en_us'; } })
        .finally(() => box.removeAttribute('aria-busy'));
    }
    const pick = langs.some(([id]) => id === store.sheetLang) ? store.sheetLang : 'en_us';
    select.value = pick;
    load(pick);
    select.addEventListener('change', () => { store.sheetLang = select.value === 'en_us' ? undefined : select.value; save(); load(select.value); });
    filter.addEventListener('input', apply);
    if (finePointer) filter.focus({ preventScroll: true });
  }

  function renderTests() {
    mount('<div class="page-head"><h1>Engine tests</h1><p>Runs the Vim engine test suite in your browser. Each test starts from a text, presses keys, and compares the result with what real Vim does.</p></div><div id="tests-out"><p class="muted">Running…</p></div>');
    const run = () => {
      const results = window.OpenVim.runTests(Vim, parseMarked, formatMarked, keysFrom);
      const failed = results.filter((r) => !r.pass);
      $('#tests-out').innerHTML = `
        <p class="test-summary ${failed.length ? 'bad' : 'ok'}"><b>${results.length - failed.length} of ${results.length}</b> tests pass.</p>
        <ul class="test-list">${[...failed, ...results.filter((r) => r.pass)].map((r) => `
          <li class="${r.pass ? '' : 'fail'}">${esc(r.name)}${r.pass ? '' : `<pre>${esc(r.log.map((l) => `start ${r.start}\nkeys  ${l.keys}\nwant  ${l.expect}\ngot   ${l.got} (${l.mode})`).join('\n\n') + (r.error ? '\n' + r.error : ''))}</pre>`}</li>`).join('')}</ul>`;
    };
    if (window.OpenVim.runTests) { run(); return; }
    const s = document.createElement('script');
    s.src = $('script[data-tests]').dataset.tests;
    s.onload = run;
    s.onerror = () => { $('#tests-out').innerHTML = '<p>Could not load the tests.</p>'; };
    document.body.append(s);
  }

  /* ---------- router ---------- */

  // Courses share the page. Vim is built in (#/vim, #/lesson/3, #/practice,
  // #/challenges); the others register through the course kit and live at
  // #/<id>/... A bare visit opens the course used last, or the course list.
  const SITE = document.documentElement.dataset.site || 'Tricks';
  const ui = { $, esc, store, save, mount, finePointer, setCleanup: (fn) => { cleanup = fn; } };
  const kit = window.OpenVim.makeKit(ui);
  const vimCourse = {
    id: 'vim',
    name: 'Vim',
    blurb: 'Edit text at the speed of thought with the keyboard-driven editor.',
    lessons, state: store,
    nav: [
      { href: '#/vim', section: 'tutorial', label: 'Tutorial' },
      { href: '#/practice', section: 'practice', label: 'Practice' },
      { href: '#/challenges', section: 'challenges', label: 'Challenges' },
      { href: '#/cheatsheet', section: 'cheatsheet', label: 'Cheat sheet' }
    ],
    titles: { tutorial: 'Interactive Vim tutorial', practice: 'Practice Vim', challenges: 'Vim challenges', cheatsheet: 'Vim cheat sheet', tests: 'Engine tests' }
  };
  const courses = [vimCourse].concat((window.OpenVim.courseFactories || []).map((f) => f(ui, kit)));
  const VIM_ROUTES = ['vim', 'lesson', 'practice', 'challenges', 'cheatsheet', 'tests'];
  let navCourse;

  function courseProgress(c) {
    const real = c.lessons.filter((l) => !l.final);
    return { done: real.filter((l) => c.state.done && c.state.done[l.id]).length, total: real.length };
  }

  // #/courses: every course.
  function renderCourses() {
    const cards = courses.map((c) => {
      const p = courseProgress(c);
      const started = p.done > 0;
      return `<a class="course-card card" href="#/${c.id}">
        <span class="course-name">${esc(c.name)}</span>
        <span class="course-blurb">${esc(c.blurb)}</span>
        <span class="course-meta"><span class="bar"><i style="width:${(p.done / p.total) * 100}%"></i></span><span>${p.done ? `${p.done} of ${p.total} lessons` : `${p.total} lessons`}</span></span>
        <span class="course-go">${started ? 'Continue' : 'Start'} →</span>
      </a>`;
    }).join('');
    mount(`
      <div class="page-head home-head"><h1>Learn the plain-text tools</h1><p>Short, hands-on lessons that check your work as you type. Everything runs in your browser and your progress stays here.</p></div>
      <div class="course-grid">${cards}</div>`);
  }

  // #/home: the three sections of Tricks.
  function renderHome() {
    const done = courses.reduce((n, c) => n + courseProgress(c).done, 0);
    const total = courses.reduce((n, c) => n + courseProgress(c).total, 0);
    const meta = { courses: `${courses.length} courses · ${done ? `${done} of ${total} lessons done` : `${total} lessons`}` };
    mount(`
      <div class="page-head home-head"><h1>Learn by doing</h1><p>Hands-on courses, flashcards and typing practice. Everything runs in your browser and your progress stays here.</p></div>
      <div class="course-grid section-grid">${window.TricksSections.sections.map((x) => `<a class="course-card card section-card" href="${x.id === 'courses' ? '#/courses' : x.href}">
        <span class="course-name">${esc(x.name)}</span>
        <span class="course-blurb">${esc(x.blurb)}</span>
        ${meta[x.id] ? `<span class="course-meta"><span>${esc(meta[x.id])}</span></span>` : ''}
        <span class="course-go">Open ${esc(x.name)} →</span>
      </a>`).join('')}</div>`);
  }

  // The section picker (assets/sections.*.js) is shared with Study and
  // Typing; the course picker only shows inside Courses.
  function buildMenu(course, page) {
    const inCourses = !!course || page === 'courses';
    window.TricksSections.render($('.section-menu-wrap'), { current: inCourses ? 'courses' : null });
    const wrap = $('.course-menu-wrap');
    if (!inCourses) { wrap.replaceChildren(); return; }
    window.TricksSections.renderCourses(wrap, {
      current: course ? course.id : null,
      courses: courses.map((c) => { const p = courseProgress(c); return { id: c.id, name: c.name, note: p.done ? `${p.done}/${p.total} done` : `${p.total} lessons` }; })
    });
  }

  function route() {
    const hash = location.hash.replace(/^#\/?/, '');
    const parts = hash.split('/');
    if (!hash) {
      const last = courses.find((c) => c.id === store.course) || (Object.keys(store.done).length ? vimCourse : null);
      history.replaceState(null, '', last ? '#/' + last.id : '#/home');
      route(); return;
    }
    let course = courses.find((c) => c !== vimCourse && c.id === parts[0]) || null;
    let section = 'home';
    if (course) section = course.route(parts.slice(1));
    else if (VIM_ROUTES.includes(parts[0])) {
      course = vimCourse; section = 'tutorial';
      if (parts[0] === 'practice') { section = 'practice'; renderPractice(); }
      else if (parts[0] === 'challenges') { section = 'challenges'; if (parts[1]) renderChallenge(parts[1]); else renderChallenges(); }
      else if (parts[0] === 'cheatsheet') { section = 'cheatsheet'; renderSheet(); }
      else if (parts[0] === 'tests') { section = 'tests'; renderTests(); }
      else if (parts[0] === 'lesson' && parts[1]) renderTutorial(lessonIndexFrom(parseInt(parts[1], 10) - 1));
      else renderTutorial(lessonIndexFrom(store.lesson || 0));
    } else if (parts[0] === 'courses') { section = 'courses'; renderCourses(); }
    else renderHome();
    if (course && store.course !== course.id) { store.course = course.id; save(); }
    buildMenu(course, section);
    if (navCourse !== course) {
      navCourse = course;
      $('.nav').innerHTML = course ? course.nav.map((n) => `<a href="${n.href}" data-section="${n.section}">${n.label}</a>`).join('') : '';
      document.documentElement.dataset.course = course ? course.id : 'home';
    }
    document.querySelectorAll('.nav a').forEach((a) => {
      if (a.dataset.section === section) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = course ? `${course.titles[section]} · ${SITE}` : section === 'courses' ? `Courses · ${SITE}` : `${SITE}: learn by doing, with courses, flashcards and typing practice`;
  }

  // Old URLs (/sandbox, /tests...) redirect to /?view=..., turned into a hash route here.
  const params = new URLSearchParams(location.search);
  // ?solo shows one course on its own (for linking or embedding): no site bar,
  // logo or course menu, just the course's own tabs. Hash links keep the query.
  if (params.has('solo')) document.documentElement.classList.add('solo');
  if (params.has('view')) {
    const view = params.get('view');
    history.replaceState(null, '', location.pathname + (['practice', 'challenges', 'tests'].includes(view) ? '#/' + view : ''));
  }

  $('#theme-toggle').addEventListener('click', () => { if (window.MiniTheme) MiniTheme.cycle(); });
  document.addEventListener('mini:theme', applyTheme);
  applyTheme();
  window.addEventListener('hashchange', route);
  route();
})();
