/*!
 * Shell course UI: a pretend terminal with a live file tree (also used by the
 * Git course), lessons, a free terminal (playground) and a cheat sheet.
 */
(function () {
  'use strict';

  const $ = (sel, el) => (el || document).querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** A terminal bound to a Shell. opts.onRun(sh) after each command. */
  function createTerminal(opts) {
    const el = document.createElement('div');
    el.className = 'term-wrap' + (opts.tall ? ' tall' : '');
    el.innerHTML = `
      <section class="term" aria-label="Terminal">
        <div class="term-head"><span class="term-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="term-title">${opts.title || 'ada@laptop'}</span></div>
        <div class="term-body" role="log" aria-live="polite"></div>
        <form class="term-line"><label class="term-prompt"></label><input class="term-input" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" aria-label="Command"><button type="submit" class="term-enter" aria-label="Run">⏎</button></form>
      </section>
      <aside class="term-tree card" aria-label="${opts.sideLabel || 'Files'}"><div class="term-tree-head">${opts.sideLabel || 'Files'}</div><pre></pre></aside>`;
    const body = $('.term-body', el); const input = $('.term-input', el); const prompt = $('.term-prompt', el); const tree = $('.term-tree pre', el);
    let sh = null; let hist = []; let hp = 0;
    const promptText = () => (sh.promptHtml && sh.promptHtml(esc)) || (sh.isCmd ? `<span class="tp-dir">${esc(sh.cwd)}</span>&gt;` : `<span class="tp-user">ada@laptop:</span><span class="tp-dir">${esc(sh.pretty(sh.cwd))}</span>$`);
    const sep = () => (sh.isCmd ? '\\' : '/');

    function drawTree() {
      const lines = [];
      const walk = (path, prefix) => {
        const names = sh.list(path).filter((n) => (sh.isCmd ? !sh.hidden(path + sep() + n) : !n.startsWith('.')));
        names.forEach((n, i) => {
          const p = path + sep() + n; const last = i === names.length - 1; const dir = sh.isDir(p);
          const here = dir && sh.abs(p) === sh.cwd;
          lines.push(`${prefix}${last ? '└─ ' : '├─ '}<span class="${dir ? 'tt-dir' : 'tt-file'}${here ? ' tt-here' : ''}">${esc(n)}${dir ? sep() : ''}</span>`);
          if (dir) walk(p, prefix + (last ? '   ' : '│  '));
        });
      };
      walk(sh.home, '');
      tree.innerHTML = `<span class="tt-dir${sh.cwd === sh.home ? ' tt-here' : ''}">${sh.isCmd ? esc(sh.home) + '\\' : '~/'}</span>\n` + lines.join('\n') + (sh.cwd.startsWith(sh.home) ? '' : `\n\n<span class="muted">You're in ${esc(sh.cwd)}</span>`);
    }
    function print(html) { body.insertAdjacentHTML('beforeend', html); body.scrollTop = body.scrollHeight; }
    function refresh() { prompt.innerHTML = promptText(); if (opts.side) opts.side(sh, $('.term-tree', el)); else drawTree(); }

    el.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const line = input.value;
      input.value = '';
      if (line.trim()) { hist.push(line); }
      hp = hist.length;
      print(`<div class="tl-cmd">${promptText()} ${esc(line)}</div>`);
      if (sh.isCmd ? /^\s*cls\s*$/i.test(line) : line.trim() === 'clear') { body.innerHTML = ''; sh.run('clear'); refresh(); opts.onRun(sh); return; }
      const r = sh.run(line);
      if (r.out) print(`<pre class="tl-out">${esc(r.out.replace(/\n$/, ''))}</pre>`);
      if (r.err) print(`<pre class="tl-err">${esc(r.err.replace(/\n$/, ''))}</pre>`);
      refresh();
      opts.onRun(sh);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') { if (hp > 0) { hp--; input.value = hist[hp]; } e.preventDefault(); }
      else if (e.key === 'ArrowDown') { if (hp < hist.length) { hp++; input.value = hist[hp] || ''; } e.preventDefault(); }
      else if (e.key === 'Tab') {
        // Complete the last word as a path.
        const v = input.value; const m = /(\S*)$/.exec(v); const word = m[1];
        if (!word && !v) return;
        e.preventDefault();
        const slash = Math.max(word.lastIndexOf('/'), sh.isCmd ? word.lastIndexOf('\\') : -1);
        const dirPart = word.slice(0, slash + 1); const start = word.slice(slash + 1);
        const fsh = sh.inside ? sh.inside.ctr.sh : sh; // inside a Docker container, complete its files
        const names = fsh.list(dirPart || '.').filter((n) => (sh.isCmd ? n.toLowerCase().startsWith(start.toLowerCase()) : n.startsWith(start) && (start.startsWith('.') || !n.startsWith('.'))));
        if (!names.length) return;
        let common = names[0];
        for (const n of names) while (!(sh.isCmd ? n.toLowerCase().startsWith(common.toLowerCase()) : n.startsWith(common))) common = common.slice(0, -1);
        let done = dirPart + common;
        if (names.length === 1) done += fsh.isDir(dirPart + names[0]) ? sep() : ' ';
        else if (common === start) print(`<pre class="tl-out">${esc(names.join('  '))}</pre>`);
        input.value = v.slice(0, v.length - word.length) + done;
      } else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); body.innerHTML = ''; }
    });
    el.addEventListener('click', (e) => { if (!e.target.closest('a, button, input') && !window.getSelection().toString()) input.focus({ preventScroll: true }); });

    return {
      el,
      get sh() { return sh; },
      load(newSh, keep, greeting) {
        if (!keep) { body.innerHTML = greeting ? `<div class="tl-note">${greeting}</div>` : ''; hist = []; hp = 0; }
        sh = newSh; refresh();
      },
      focus() { input.focus({ preventScroll: true }); },
      flash() { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
    };
  }

  // The Git course reuses this terminal.
  window.OpenVim.createTerminal = createTerminal;

  window.OpenVim.registerCourse(function (ui, kit) {
    const { shellLessons: lessons, shellSheet: sheet, shellFor } = window.OpenVim;
    const { mount, setCleanup, finePointer } = ui;
    const state = kit.stateFor('shell');
    const base = '#/shell';

    /* ---------- lessons ---------- */

    function renderLesson(index) {
      const lesson = lessons[index];
      const page = { name: 'Shell', lessons, state, index, base };
      const work = kit.lessonPage(page);
      if (lesson.final) {
        kit.markDone(page);
        kit.finalPage({ work, state, base, name: 'Shell', html: kit.sheetHtml(sheet, null, ['Command', 'Does']),
          links: `<a class="btn primary" href="${base}/playground">Open the free terminal</a><a class="btn" href="#/courses">Pick another course</a>` });
        return;
      }
      let term = null; let first = true;
      kit.runTasks(Object.assign(page, {
        work, lesson,
        workspace: (changed) => {
          term = createTerminal({ onRun: (sh) => changed(sh) });
          return {
            el: term.el,
            load: (t) => {
              const keep = lesson.keep && !first && term.sh;
              term.load(keep ? term.sh : shellFor(lesson, t), keep, first || !lesson.keep ? 'A fresh pretend computer. Type <code>help</code> to see the commands.' : '');
              first = false;
            },
            focus: () => term.focus(), flash: () => term.flash(), destroy() {}
          };
        },
        check: (t, sh) => !!sh && t.check(sh),
        goalHtml: (t) => `<div class="goal-preview">Done when: ${esc(t.want)}</div>`,
        answer: (t) => t.answer,
        showLabel: 'Show the command'
      }));
    }

    /* ---------- playground ---------- */

    function renderPlayground() {
      mount(`
        <div class="page-head"><h1>Free terminal</h1><p>A pretend computer to try anything on. Nothing here touches your real files, and it resets when you leave the page.</p></div>
        <div class="toolbar"><span class="spacer"></span><button type="button" class="btn ghost" data-act="reset-sh">Start over</button></div>
        <div id="sh-play" style="margin-top:12px"></div>`);
      const term = createTerminal({ tall: true, onRun: () => {} });
      $('#sh-play').append(term.el);
      const fresh = () => term.load(shellFor({}, null), false, 'Welcome. Try <code>ls</code>, <code>tree</code> or <code>help</code>.');
      fresh();
      const onClick = (e) => { if (e.target.closest('[data-act="reset-sh"]')) { fresh(); term.focus(); } };
      $('#main').addEventListener('click', onClick);
      if (finePointer) term.focus();
      setCleanup(() => $('#main').removeEventListener('click', onClick));
    }

    function renderSheet() {
      mount(`<div class="page-head"><h1>Shell cheat sheet</h1><p>The everyday commands from the lessons. They work the same in macOS Terminal, Linux, and Windows with WSL or Git Bash.</p>${kit.printLink('shell')}</div>
        <div class="card md-sheet-card">${kit.sheetHtml(sheet, null, ['Command', 'Does'])}</div>`);
    }

    return {
      id: 'shell',
      name: 'Shell',
      blurb: 'Move around, manage files and chain commands in the terminal.',
      lessons, state,
      nav: [
        { href: base, section: 'shell-tutorial', label: 'Tutorial' },
        { href: `${base}/playground`, section: 'shell-playground', label: 'Terminal' },
        { href: `${base}/cheatsheet`, section: 'shell-cheatsheet', label: 'Cheat sheet' }
      ],
      titles: { 'shell-tutorial': 'Interactive shell tutorial', 'shell-playground': 'Free terminal', 'shell-cheatsheet': 'Shell cheat sheet' },
      route: (parts) => kit.routeCourse({ id: 'shell', parts, lessons, state, renderLesson, pages: { playground: renderPlayground, cheatsheet: renderSheet } })
    };
  });
})();
