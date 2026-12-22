/*!
 * Course kit: the lesson page and task runner shared by the text courses
 * (Markdown, Regex, Shell, Git, YAML and JSON). Each course registers itself
 * with OpenVim.registerCourse(factory); app.js calls factory(ui, kit) and
 * routes #/<course id>/... to it.
 */
(function () {
  'use strict';

  const O = window.OpenVim = window.OpenVim || {};
  O.courseFactories = O.courseFactories || [];
  O.registerCourse = (factory) => O.courseFactories.push(factory);

  O.makeKit = function (ui) {
    const { $, esc, store, save, mount, setCleanup, finePointer } = ui;

    /** Saved progress for a course: { done: {lessonId: true}, lesson: index, ... }. */
    function stateFor(id) {
      if (!store[id] || typeof store[id] !== 'object') store[id] = {};
      const s = store[id];
      if (!s.done) s.done = {};
      if (typeof s.lesson !== 'number') s.lesson = 0;
      return s;
    }

    /**
     * Render a lesson page: lesson list, title, syntax chips, body, a work area
     * and previous/next links. Returns the work element.
     */
    function lessonPage({ name, lessons, state, index, base }) {
      const lesson = lessons[index];
      state.lesson = index; save();
      const total = lessons.length;
      const doneCount = lessons.filter((l) => state.done[l.id]).length;
      const list = lessons.map((l, i) => `<li><a href="${base}/lesson/${i + 1}" class="${state.done[l.id] ? 'done' : ''}"${i === index ? ' aria-current="page"' : ''}>${esc(l.title)}</a></li>`).join('');
      mount(`
        <div class="tutorial">
          <details class="lesson-nav" ${window.innerWidth > 900 ? 'open' : ''}>
            <summary><div class="progress-head"><strong>Lessons</strong><span>${doneCount} of ${total} done <span class="toggle">▾</span></span></div></summary>
            <div class="bar" role="progressbar" aria-label="Lessons done" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${doneCount}"><i style="width:${(doneCount / total) * 100}%"></i></div>
            <ol class="lesson-list">${list}</ol>
          </details>
          <article>
            <p class="eyebrow">${esc(name)} · Lesson ${index + 1} of ${total}</p>
            <div class="lesson-head"><h1>${esc(lesson.title)}</h1></div>
            ${lesson.syntax && lesson.syntax.length ? `<div class="chips">${lesson.syntax.map((k) => `<code class="chip">${esc(k)}</code>`).join('')}</div>` : ''}
            <div class="lesson-body">${lesson.body}</div>
            <div id="lesson-work"></div>
            <div class="lesson-foot">
              ${index > 0 ? `<a class="btn" href="${base}/lesson/${index}">← <span class="long">${esc(lessons[index - 1].title)}</span><span class="short">Previous</span></a>` : ''}
              <span class="spacer"></span>
              ${index < total - 1 ? `<a class="btn" href="${base}/lesson/${index + 2}"><span class="long">${esc(lessons[index + 1].title)}</span><span class="short">Next</span> →</a>` : ''}
            </div>
          </article>
        </div>`);
      return $('#lesson-work');
    }

    function markDone({ lessons, state, index, base }) {
      if (!state.done[lessons[index].id] && window.MiniStats) window.MiniStats.event('lesson_done', base.replace(/^#\//, '') + '/' + (index + 1));
      state.done[lessons[index].id] = true; save();
      const doneCount = lessons.filter((l) => state.done[l.id]).length;
      const link = document.querySelector(`.lesson-list a[href="${base}/lesson/${index + 1}"]`);
      if (link) link.classList.add('done');
      const bar = $('.bar > i'); if (bar) bar.style.width = (doneCount / lessons.length) * 100 + '%';
      const head = $('.progress-head span'); if (head) head.innerHTML = `${doneCount} of ${lessons.length} done <span class="toggle">▾</span>`;
    }

    /**
     * Run a lesson's tasks in a work area.
     *   workspace(changed) -> { el, load(task), focus(), flash(), destroy() }
     *     calls changed(value) whenever the learner's work changes.
     *   check(task, value) -> true when the task is done
     *   goalHtml(task) -> what to aim for, shown under the prompt
     *   answer(task) -> one way to do it (text), behind "Show one way"
     */
    function runTasks(opts) {
      const { work, lesson, lessons, index, base, state } = opts;
      work.innerHTML = '<div class="task" id="task"></div>';
      const taskEl = $('#task', work);
      let taskIdx = 0; let task = null; let solved = false; let timer = null;
      const ws = opts.workspace((value) => check(value));
      work.append(ws.el);
      const showLabel = opts.showLabel || 'Show one way to do it';

      const dots = () => lesson.tasks.map((_, i) => `<i class="${i < taskIdx || (i === taskIdx && solved) ? 'done' : i === taskIdx ? 'now' : ''}"></i>`).join('');

      function loadTask(i) {
        clearTimeout(timer);
        taskIdx = i; task = lesson.tasks[i]; solved = false;
        taskEl.className = 'task';
        const answer = opts.answer(task);
        taskEl.innerHTML = `
          <div class="task-top"><span>Task ${i + 1} of ${lesson.tasks.length}</span><span class="dots">${dots()}</span><span class="solved-badge">✓ Done</span><span class="spacer"></span>
            <button type="button" class="btn ghost" data-act="reset" title="Start this task again">Reset</button>
            ${i < lesson.tasks.length - 1 ? '<button type="button" class="btn ghost" data-act="skip">Skip</button>' : ''}</div>
          <div class="task-prompt">${task.prompt}</div>
          ${opts.goalHtml(task)}
          ${answer ? `<div class="hint"><button type="button" class="linkish" data-act="answer" aria-expanded="false">${esc(showLabel)}</button></div>
          <pre class="md-answer" hidden>${esc(answer)}</pre>` : ''}`;
        ws.load(task);
        if (finePointer) ws.focus();
      }

      function finishLesson() {
        markDone(opts);
        const next = lessons[index + 1];
        taskEl.className = 'complete';
        taskEl.innerHTML = `<strong>Lesson complete.</strong><span class="spacer"></span>
          <button type="button" class="btn ghost" data-act="again">Do it again</button>
          ${next ? `<a class="btn primary" href="${base}/lesson/${index + 2}">Next: ${esc(next.title)} →</a>` : ''}`;
      }

      function check(value) {
        if (solved || !task || !opts.check(task, value)) return;
        solved = true;
        taskEl.classList.add('solved');
        const d = $('.dots', taskEl); if (d) d.innerHTML = dots();
        ws.flash();
        timer = setTimeout(() => {
          if (taskIdx < lesson.tasks.length - 1) loadTask(taskIdx + 1); else finishLesson();
        }, opts.delay || 1100);
      }

      taskEl.addEventListener('click', (e) => {
        const act = e.target.closest('[data-act]');
        if (!act) return;
        const a = act.dataset.act;
        if (a === 'answer') {
          const pre = $('.md-answer', taskEl); pre.hidden = !pre.hidden;
          act.setAttribute('aria-expanded', String(!pre.hidden));
          act.textContent = pre.hidden ? showLabel : 'Hide the answer';
          return;
        }
        if (a === 'reset') loadTask(taskIdx);
        if (a === 'skip') loadTask(taskIdx + 1);
        if (a === 'again') { clearTimeout(timer); ws.destroy(); runTasks(opts); return; }
        ws.focus();
      });

      loadTask(0);
      setCleanup(() => { clearTimeout(timer); ws.destroy(); });
    }

    /** The last lesson of a course: a summary card and a reset button. */
    function finalPage({ work, html, state, base, name, links }) {
      work.innerHTML = `
        <div class="card md-sheet-card">${html}</div>
        <div class="row" style="margin-top:16px">
          ${links || ''}
          <span class="spacer"></span>
          <button type="button" class="btn ghost" data-act="reset-course">Reset my ${esc(name)} progress</button>
        </div>`;
      $('[data-act="reset-course"]', work).addEventListener('click', () => {
        if (!window.confirm(`Clear your ${name} lesson progress in this browser?`)) return;
        state.done = {}; state.lesson = 0; save();
        location.hash = `${base}/lesson/1`;
      });
    }

    /** A reference table: groups of [example, what it does, rendered html?]. */
    function sheetHtml(groups, render, heads) {
      return groups.map(([group, rows]) => `
        <h2 class="md-sheet-h">${esc(group)}</h2>
        <table class="md-sheet">
          <thead><tr><th>${esc((heads || [])[0] || 'Type this')}</th><th>${esc((heads || [])[1] || 'To get')}</th></tr></thead>
          <tbody>${rows.map(([src, what]) => `<tr><td><pre>${esc(src)}</pre>${render ? `<span class="md-sheet-what">${esc(what)}</span>` : ''}</td><td${render ? ' class="md-prose"' : ''}>${render ? render(src) : esc(what)}</td></tr>`).join('')}</tbody>
        </table>`).join('');
    }

    /** A link to the course's printable one-page sheet (/sheets/). */
    function printLink(id) {
      return `<p class="sheet-link"><a class="btn" href="/sheets/?c=${id}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V3h10v6M7 18H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/></svg>Print / Save as PDF</a></p>`;
    }

    /**
     * Standard course routes: lesson/N, plus extra pages by name.
     * pages: { name: () => void }. Returns the nav section.
     */
    function routeCourse({ id, parts, lessons, state, pages, renderLesson }) {
      if (parts[0] && pages[parts[0]]) { pages[parts[0]](parts.slice(1)); return `${id}-${parts[0]}`; }
      const n = parts[0] === 'lesson' && parts[1] ? parseInt(parts[1], 10) - 1 : state.lesson;
      renderLesson(Math.max(0, Math.min(lessons.length - 1, n || 0)));
      return `${id}-tutorial`;
    }

    return { stateFor, lessonPage, runTasks, markDone, finalPage, sheetHtml, printLink, routeCourse, esc, $, mount, setCleanup, finePointer, save, store };
  };
})();
