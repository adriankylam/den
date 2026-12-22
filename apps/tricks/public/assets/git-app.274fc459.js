/*!
 * Git course UI: the shell course's terminal with a live commit graph beside
 * it, lessons, a sandbox and a cheat sheet.
 */
(function () {
  'use strict';

  window.OpenVim.registerCourse(function (ui, kit) {
    const { gitLessons: lessons, gitSheet: sheet, gitFor, Git, createTerminal } = window.OpenVim;
    const { $, esc, mount, setCleanup, finePointer } = ui;
    const state = kit.stateFor('git');
    const base = '#/git';

    /** Lay commits out in lanes, newest first, and draw them as SVG + labels. */
    function graphHtml(repo) {
      if (!repo) return '<p class="muted">Not a Git repository yet.<br>Run <code>git init</code> to start one.</p>';
      const c = repo.changes();
      const summary = `<div class="gg-status"><span>On <b>${esc(repo.head.branch || 'detached HEAD')}</b></span>${repo.merging ? '<span class="gg-warn">merging</span>' : ''}${c.staged.length ? `<span class="gg-staged">${c.staged.length} staged</span>` : ''}${c.unstaged.length ? `<span class="gg-changed">${c.unstaged.length} changed</span>` : ''}${c.untracked.length ? `<span class="gg-new">${c.untracked.length} untracked</span>` : ''}${repo.stash.length ? `<span>${repo.stash.length} stashed</span>` : ''}</div>`;
      const tips = Object.values(repo.branches).concat(repo.remote ? Object.values(repo.remote.branches) : [], repo.head.detached ? [repo.head.detached] : []).filter(Boolean);
      if (!tips.length) return summary + '<p class="muted">No commits yet.</p>';
      const list = repo.history(tips);
      const lanes = []; const pos = {};
      list.forEach((cm, row) => {
        let col = lanes.indexOf(cm.id);
        if (col < 0) { col = lanes.indexOf(null); if (col < 0) col = lanes.length; }
        // Free any other lanes waiting for this commit.
        for (let k = 0; k < lanes.length; k++) if (lanes[k] === cm.id && k !== col) lanes[k] = null;
        lanes[col] = cm.parents[0] || null;
        cm.parents.slice(1).forEach((p) => { if (!lanes.includes(p)) { const free = lanes.indexOf(null); if (free >= 0) lanes[free] = p; else lanes.push(p); } });
        pos[cm.id] = { row, col };
      });
      const W = 16; const H = 30; const R = 5;
      const width = (Math.max(...Object.values(pos).map((p) => p.col)) + 1) * W + 8;
      const x = (col) => col * W + 10; const y = (row) => row * H + H / 2;
      const colors = ['var(--accent)', '#6c9cff', '#e0a84a', '#d36ba8', '#4fb8b0'];
      let paths = '';
      list.forEach((cm) => {
        const a = pos[cm.id];
        cm.parents.forEach((p) => {
          const b = pos[p]; if (!b) return;
          const col = b.col !== a.col && cm.parents.indexOf(p) === 0 ? a.col : b.col;
          paths += `<path d="M${x(a.col)} ${y(a.row)} C${x(a.col)} ${y(a.row) + H * 0.6} ${x(b.col)} ${y(b.row) - H * 0.6} ${x(b.col)} ${y(b.row)}" stroke="${colors[col % colors.length]}" />`;
        });
      });
      const dots = list.map((cm) => { const p = pos[cm.id]; const isHead = cm.id === repo.headId(); return `<circle cx="${x(p.col)}" cy="${y(p.row)}" r="${isHead ? R + 1.5 : R}" fill="${isHead ? colors[p.col % colors.length] : 'var(--surface)'}" stroke="${colors[p.col % colors.length]}" />`; }).join('');
      const rows = list.map((cm) => {
        const labels = repo.decorate(cm.id).map((d) => `<span class="gg-ref${d.startsWith('HEAD') ? ' head' : d.startsWith('origin/') ? ' remote' : ''}">${esc(d.replace('HEAD -> ', '➜ '))}</span>`).join('');
        return `<div class="gg-row" style="height:${H}px"><code class="gg-id">${esc(cm.id)}</code>${labels}<span class="gg-msg" title="${esc(cm.msg)}">${esc(cm.msg)}</span></div>`;
      }).join('');
      return `${summary}<div class="gg"><svg class="gg-svg" width="${width}" height="${list.length * H}" aria-hidden="true">${paths}${dots}</svg><div class="gg-rows">${rows}</div></div>`;
    }

    function makeTerminal(onRun, tall) {
      return createTerminal({
        tall, onRun, sideLabel: 'Commits',
        side: (sh, aside) => {
          let box = aside.querySelector('.gg-wrap');
          if (!box) { box = document.createElement('div'); box.className = 'gg-wrap'; aside.querySelector('pre').replaceWith(box); }
          box.innerHTML = graphHtml(Git.findRepo(sh));
        }
      });
    }

    /* ---------- lessons ---------- */

    function renderLesson(index) {
      const lesson = lessons[index];
      const page = { name: 'Git', lessons, state, index, base };
      const work = kit.lessonPage(page);
      if (lesson.final) {
        kit.markDone(page);
        kit.finalPage({ work, state, base, name: 'Git', html: kit.sheetHtml(sheet, null, ['Command', 'Does']),
          links: `<a class="btn primary" href="${base}/playground">Open the sandbox</a><a class="btn" href="#/courses">Pick another course</a>` });
        return;
      }
      let term = null; let first = true;
      kit.runTasks(Object.assign(page, {
        work, lesson,
        workspace: (changed) => {
          term = makeTerminal((sh) => changed(sh));
          term.el.classList.add('git');
          return {
            el: term.el,
            load: (t) => {
              const keep = lesson.keep && !first && term.sh;
              term.load(keep ? term.sh : gitFor(lesson, t), keep, keep ? '' : 'Your project is in <code>~/project</code>. Shell commands work too: <code>ls</code>, <code>cat</code>, <code>echo</code>.');
              first = false;
            },
            focus: () => term.focus(), flash: () => term.flash(), destroy() {}
          };
        },
        check: (t, sh) => !!sh && !!t.check(Git.findRepo(sh), sh),
        goalHtml: (t) => `<div class="goal-preview">Done when: ${esc(t.want)}</div>`,
        answer: (t) => t.answer,
        showLabel: 'Show the commands'
      }));
    }

    /* ---------- sandbox ---------- */

    function renderPlayground() {
      mount(`
        <div class="page-head"><h1>Git sandbox</h1><p>A pretend project with a pretend GitHub remote, to try anything on. Branch, merge, reset, break things: it resets when you leave.</p></div>
        <div class="toolbar"><span class="spacer"></span><button type="button" class="btn ghost" data-act="reset-git">Start over</button></div>
        <div id="git-play" style="margin-top:12px"></div>`);
      const term = makeTerminal(() => {}, true);
      term.el.classList.add('git');
      $('#git-play').append(term.el);
      const sandbox = { setup: ['git add .', 'git commit -m "First version"', 'git remote add origin https://github.com/ada/my-site.git', 'git push -u origin main'] };
      const fresh = () => term.load(gitFor(sandbox, null), false, 'A repo with one commit, pushed to origin. Try <code>git switch -c idea</code>.');
      fresh();
      const onClick = (e) => { if (e.target.closest('[data-act="reset-git"]')) { fresh(); term.focus(); } };
      $('#main').addEventListener('click', onClick);
      if (finePointer) term.focus();
      setCleanup(() => $('#main').removeEventListener('click', onClick));
    }

    function renderSheet() {
      mount(`<div class="page-head"><h1>Git cheat sheet</h1><p>The everyday commands from the lessons.</p>${kit.printLink('git')}</div>
        <div class="card md-sheet-card">${kit.sheetHtml(sheet, null, ['Command', 'Does'])}</div>`);
    }

    return {
      id: 'git',
      name: 'Git',
      blurb: 'Save history, branch, merge and share code with Git.',
      lessons, state,
      nav: [
        { href: base, section: 'git-tutorial', label: 'Tutorial' },
        { href: `${base}/playground`, section: 'git-playground', label: 'Sandbox' },
        { href: `${base}/cheatsheet`, section: 'git-cheatsheet', label: 'Cheat sheet' }
      ],
      titles: { 'git-tutorial': 'Interactive Git tutorial', 'git-playground': 'Git sandbox', 'git-cheatsheet': 'Git cheat sheet' },
      route: (parts) => kit.routeCourse({ id: 'git', parts, lessons, state, renderLesson, pages: { playground: renderPlayground, cheatsheet: renderSheet } })
    };
  });
})();
