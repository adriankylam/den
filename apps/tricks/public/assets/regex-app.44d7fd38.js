/*!
 * Regex course UI: lessons, a live tester (playground) and a cheat sheet.
 */
(function () {
  'use strict';

  window.OpenVim.registerCourse(function (ui, kit) {
    const { Rx, regexLessons: lessons, regexSheet: sheet, regexPlayground } = window.OpenVim;
    const { $, esc, save, mount, setCleanup, finePointer } = ui;
    const state = kit.stateFor('regex');
    const base = '#/regex';

    /** Text with every match wrapped in <mark>, alternating two colours. */
    function markHtml(text, matches) {
      let out = ''; let last = 0;
      matches.forEach((m, i) => {
        out += esc(text.slice(last, m.index));
        out += `<mark class="rx-m${i % 2}">${esc(m.text)}</mark>`;
        last = m.index + m.text.length;
      });
      return out + esc(text.slice(last));
    }
    const chips = (list) => (list.length ? list.map((t) => `<code class="rx-chip">${esc(t).replace(/\n/g, '↵') || '∅'}</code>`).join('') : '<span class="muted">nothing</span>');

    /** The pattern bar: /pattern/flags, and an optional replacement. */
    function createTester(opts) {
      const el = document.createElement('div');
      el.className = 'rx';
      el.innerHTML = `
        <div class="rx-bar">
          <label class="rx-field rx-pat-field"><span class="rx-slash" aria-hidden="true">/</span><input class="rx-pat" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" aria-label="Pattern" placeholder="pattern"><span class="rx-slash" aria-hidden="true">/</span><input class="rx-flags" spellcheck="false" autocapitalize="off" autocomplete="off" maxlength="6" aria-label="Flags" placeholder="flags"></label>
          <label class="rx-field rx-rep-field" hidden><span class="rx-rep-label">Replace with</span><input class="rx-rep" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" aria-label="Replace with"></label>
          <div class="rx-err" role="status"></div>
        </div>
        <div class="rx-out"></div>`;
      const pat = $('.rx-pat', el); const flags = $('.rx-flags', el); const rep = $('.rx-rep', el);
      const value = () => ({ pattern: pat.value, flags: flags.value, replacement: rep.value });
      const fire = () => opts.onInput(value());
      [pat, flags, rep].forEach((i) => i.addEventListener('input', fire));
      return {
        el, value,
        out: $('.rx-out', el), err: $('.rx-err', el),
        set(v, withReplace) {
          pat.value = v.pattern || ''; flags.value = v.flags || ''; rep.value = v.replacement || '';
          $('.rx-rep-field', el).hidden = !withReplace;
          fire();
        },
        focus() { pat.focus({ preventScroll: true }); },
        flash() { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
      };
    }

    /* ---------- lessons ---------- */

    function showTask(t, task, input) {
      const r = Rx.check(task, input);
      t.err.textContent = r.error ? `Not a valid pattern: ${r.error}` : '';
      t.el.classList.toggle('bad', !!r.error);
      const re = r.re || null;
      if (task.matches) {
        const text = task.matches.text;
        const ms = re ? Rx.run(re, text) : [];
        t.out.innerHTML = `<pre class="rx-text">${markHtml(text, ms)}</pre>
          <div class="rx-found"><span>Your matches</span> ${re ? chips(ms.map((m) => m.text)) : '<span class="muted">type a pattern</span>'}</div>`;
      } else if (task.lines) {
        const rows = r.rows || task.lines.match.map((line) => ({ line, want: true, got: null })).concat(task.lines.skip.map((line) => ({ line, want: false, got: null })));
        t.out.innerHTML = `<ul class="rx-lines">${rows.map((row) => {
          const ms = re ? Rx.run(re, row.line) : [];
          const good = row.got === null ? null : row.got === row.want;
          return `<li class="${good === null ? '' : good ? 'good' : 'wrong'}"><span class="rx-want">${row.want ? 'Match' : 'Skip'}</span><code>${markHtml(row.line, ms)}</code><span class="rx-tick" aria-label="${good ? 'correct' : 'not yet'}">${good === null ? '' : good ? '✓' : '✗'}</span></li>`;
        }).join('')}</ul>`;
      } else if (task.replace) {
        const text = task.replace.text;
        const ms = re ? Rx.run(re, text) : [];
        t.out.innerHTML = `<div class="rx-split"><div><h4>Text</h4><pre class="rx-text">${markHtml(text, ms)}</pre></div>
          <div><h4>Result</h4><pre class="rx-text rx-result${r.ok ? ' ok' : ''}">${esc(r.out != null ? r.out : text)}</pre></div></div>`;
      }
      return r.ok;
    }

    function goalHtml(task) {
      if (task.matches) return `<div class="goal-preview">Find exactly: ${chips(task.matches.want)}</div>`;
      if (task.lines) return '<div class="goal-preview">Match every line marked <b>Match</b> and none marked <b>Skip</b>.</div>';
      return `<div class="goal-preview">Make the result read:<pre>${esc(task.replace.result)}</pre></div>`;
    }

    function answerText(task) {
      const a = task.answer;
      return `/${a.pattern}/${a.flags || ''}` + (task.replace ? `\nReplace with: ${a.replacement}` : '');
    }

    function renderLesson(index) {
      const lesson = lessons[index];
      const page = { name: 'Regex', lessons, state, index, base };
      const work = kit.lessonPage(page);
      if (lesson.final) {
        kit.markDone(page);
        kit.finalPage({ work, state, base, name: 'Regex', html: kit.sheetHtml(sheet, null, ['Pattern', 'Means']),
          links: `<a class="btn primary" href="${base}/playground">Open the tester</a><a class="btn" href="#/courses">Pick another course</a>` });
        return;
      }
      let current = null;
      kit.runTasks(Object.assign(page, {
        work, lesson,
        workspace: (changed) => {
          const t = createTester({ onInput: (v) => { if (current) showTask(t, current, v); changed(v); } });
          return { el: t.el, load: (task) => { current = task; t.set({}, !!task.replace); }, focus: () => t.focus(), flash: () => t.flash(), destroy() {} };
        },
        check: (task, v) => Rx.check(task, v).ok,
        goalHtml,
        answer: answerText,
        showLabel: 'Show a solution'
      }));
    }

    /* ---------- playground: a live tester ---------- */

    function renderPlayground() {
      if (!state.play) state.play = Object.assign({}, regexPlayground);
      const play = state.play;
      mount(`
        <div class="page-head"><h1>Regex tester</h1><p>Try a pattern on any text. Matches and groups update as you type, and your work stays in this browser.</p></div>
        <div id="rx-play"></div>
        <div class="rx-play-grid">
          <section><h3 class="md-sheet-h">Text</h3><div class="rx-textbox"><pre class="rx-hl" aria-hidden="true"></pre><textarea class="rx-subject" spellcheck="false" aria-label="Text to search"></textarea></div></section>
          <section><h3 class="md-sheet-h">Matches</h3><div class="rx-groups card"></div><h3 class="md-sheet-h">Replace result</h3><pre class="rx-text rx-result rx-play-out"></pre></section>
        </div>`);
      const t = createTester({ onInput: () => paint() });
      $('#rx-play').append(t.el);
      const subject = $('.rx-subject'); const hl = $('.rx-hl');
      let saveTimer = null;
      function paint() {
        const v = t.value();
        Object.assign(play, v, { text: subject.value });
        clearTimeout(saveTimer); saveTimer = setTimeout(save, 300);
        const c = v.pattern ? Rx.compile(v.pattern, v.flags) : {};
        t.err.textContent = c.error ? `Not a valid pattern: ${c.error}` : '';
        const ms = c.re ? Rx.run(c.re, subject.value) : [];
        hl.innerHTML = markHtml(subject.value, ms) + '\n ';
        subject.style.height = 'auto'; subject.style.height = subject.scrollHeight + 'px';
        $('.rx-groups').innerHTML = ms.length ? `<ol>${ms.slice(0, 200).map((m) => {
          c.re.lastIndex = m.index; const full = c.re.exec(subject.value);
          const named = full && full.groups ? Object.entries(full.groups) : [];
          const groups = named.length ? named.map(([k, g]) => `<span><b>${esc(k)}</b> ${g == null ? '∅' : esc(g)}</span>`) : m.groups.map((g, i) => `<span><b>$${i + 1}</b> ${g == null ? '∅' : esc(g)}</span>`);
          return `<li><code>${esc(m.text)}</code> <span class="muted">at ${m.index}</span>${groups.length ? `<div class="rx-gs">${groups.join('')}</div>` : ''}</li>`;
        }).join('')}</ol><p class="muted">${ms.length} match${ms.length === 1 ? '' : 'es'}</p>` : `<p class="muted">${v.pattern ? 'No matches.' : 'Type a pattern above.'}</p>`;
        $('.rx-play-out').textContent = c.re && v.replacement ? subject.value.replace(c.re, v.replacement) : (v.replacement ? '' : 'Add a replacement above to see it here.');
      }
      subject.addEventListener('input', paint);
      subject.value = play.text;
      t.set(play, true);
      if (finePointer) t.focus();
      setCleanup(() => { clearTimeout(saveTimer); save(); });
    }

    function renderSheet() {
      mount(`<div class="page-head"><h1>Regex cheat sheet</h1><p>The syntax from the lessons, as JavaScript writes it. Most languages (Python, Java, Go, grep -E) use nearly the same.</p>${kit.printLink('regex')}</div>
        <div class="card md-sheet-card">${kit.sheetHtml(sheet, null, ['Pattern', 'Means'])}</div>`);
    }

    return {
      id: 'regex',
      name: 'Regex',
      blurb: 'Find, check and rewrite text with regular expressions.',
      lessons, state,
      nav: [
        { href: base, section: 'regex-tutorial', label: 'Tutorial' },
        { href: `${base}/playground`, section: 'regex-playground', label: 'Tester' },
        { href: `${base}/cheatsheet`, section: 'regex-cheatsheet', label: 'Cheat sheet' }
      ],
      titles: { 'regex-tutorial': 'Interactive regex tutorial', 'regex-playground': 'Regex tester', 'regex-cheatsheet': 'Regex cheat sheet' },
      route: (parts) => kit.routeCourse({ id: 'regex', parts, lessons, state, renderLesson, pages: { playground: renderPlayground, cheatsheet: renderSheet } })
    };
  });
})();
