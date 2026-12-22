/*!
 * Command Prompt course UI: lessons, a free prompt and a cheat sheet, on the
 * Shell course's terminal (which switches to cmd style for a Cmd).
 */
(function () {
  'use strict';

  const $ = (sel, el) => (el || document).querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  window.OpenVim.registerCourse(function (ui, kit) {
    const { cmdLessons: lessons, cmdSheet: sheet, cmdFor, createTerminal } = window.OpenVim;
    const { mount, setCleanup, finePointer } = ui;
    const state = kit.stateFor('cmd');
    const base = '#/cmd';
    const TITLE = 'Command Prompt';
    const term = (opts) => createTerminal(Object.assign({ title: 'Command Prompt', sideLabel: 'Files' }, opts));

    function renderLesson(index) {
      const lesson = lessons[index];
      const page = { name: TITLE, lessons, state, index, base };
      const work = kit.lessonPage(page);
      if (lesson.final) {
        kit.markDone(page);
        kit.finalPage({ work, state, base, name: TITLE, html: kit.sheetHtml(sheet, null, ['Command', 'Does']),
          links: `<a class="btn primary" href="${base}/playground">Open the free prompt</a><a class="btn" href="#/courses">Pick another course</a>` });
        return;
      }
      let t = null; let first = true;
      kit.runTasks(Object.assign(page, {
        work, lesson,
        workspace: (changed) => {
          t = term({ onRun: (c) => changed(c) });
          return {
            el: t.el,
            load: (task) => {
              const keep = lesson.keep && !first && t.sh;
              t.load(keep ? t.sh : cmdFor(lesson, task), keep, first || !lesson.keep ? 'A fresh pretend Windows PC. Type <code>help</code> to see the commands.' : '');
              first = false;
            },
            focus: () => t.focus(), flash: () => t.flash(), destroy() {}
          };
        },
        check: (task, c) => !!c && task.check(c),
        goalHtml: (task) => `<div class="goal-preview">Done when: ${esc(task.want)}</div>`,
        answer: (task) => task.answer,
        showLabel: 'Show the command'
      }));
    }

    function renderPlayground() {
      mount(`
        <div class="page-head"><h1>Free Command Prompt</h1><p>A pretend Windows PC to try anything on. Nothing here touches your real files, and it resets when you leave the page.</p></div>
        <div class="toolbar"><span class="spacer"></span><button type="button" class="btn ghost" data-act="reset-cmd">Start over</button></div>
        <div id="cmd-play" style="margin-top:12px"></div>`);
      const t = term({ tall: true, onRun: () => {} });
      $('#cmd-play').append(t.el);
      const fresh = () => t.load(cmdFor({}, null), false, 'Microsoft Windows (pretend). Try <code>dir</code>, <code>tree /f</code> or <code>help</code>.');
      fresh();
      const onClick = (e) => { if (e.target.closest('[data-act="reset-cmd"]')) { fresh(); t.focus(); } };
      $('#main').addEventListener('click', onClick);
      if (finePointer) t.focus();
      setCleanup(() => $('#main').removeEventListener('click', onClick));
    }

    function renderSheet() {
      mount(`<div class="page-head"><h1>Command Prompt cheat sheet</h1><p>The DOS commands from the lessons. They work in cmd.exe on every version of Windows, and most of them in PowerShell too.</p>${kit.printLink('cmd')}</div>
        <div class="card md-sheet-card">${kit.sheetHtml(sheet, null, ['Command', 'Does'])}</div>`);
    }

    return {
      id: 'cmd',
      name: 'Command Prompt',
      blurb: 'The DOS commands of the Windows command line: dir, cd, copy, del and more.',
      lessons, state,
      nav: [
        { href: base, section: 'cmd-tutorial', label: 'Tutorial' },
        { href: `${base}/playground`, section: 'cmd-playground', label: 'Prompt' },
        { href: `${base}/cheatsheet`, section: 'cmd-cheatsheet', label: 'Cheat sheet' }
      ],
      titles: { 'cmd-tutorial': 'Interactive Command Prompt (DOS) tutorial', 'cmd-playground': 'Free Command Prompt', 'cmd-cheatsheet': 'Command Prompt cheat sheet' },
      route: (parts) => kit.routeCourse({ id: 'cmd', parts, lessons, state, renderLesson, pages: { playground: renderPlayground, cheatsheet: renderSheet } })
    };
  });
})();
