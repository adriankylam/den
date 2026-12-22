/*!
 * Markdown course UI: lessons, playground and cheat sheet, on the course kit.
 */
(function () {
  'use strict';

  window.OpenVim.registerCourse(function (ui, kit) {
    const { Markdown: M, mdLessons: lessons, mdCheatsheet: cheatsheet, mdPlaygroundText } = window.OpenVim;
    const { $, esc, save, mount, setCleanup, finePointer } = ui;
    const md = kit.stateFor('markdown');
    const base = '#/markdown';

    /* ---------- editor: textarea with a coloured copy behind it, and a preview ---------- */

    function createEditor(opts) {
      const el = document.createElement('div');
      el.className = 'md-ed' + (opts.tall ? ' tall' : '');
      el.innerHTML = `
        <section class="md-pane md-src">
          <div class="md-pane-head"><span>Markdown</span><span class="spacer"></span><span class="md-count" aria-hidden="true"></span></div>
          <div class="md-input">
            <pre class="md-hl" aria-hidden="true"></pre>
            <textarea spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" aria-label="Markdown editor"></textarea>
          </div>
        </section>
        <section class="md-pane md-out" aria-label="Preview">
          <div class="md-pane-head"><span>Preview</span></div>
          <div class="md-preview md-prose" data-idp="md-"></div>
        </section>`;
      const ta = $('textarea', el); const hl = $('.md-hl', el); const out = $('.md-preview', el); const count = $('.md-count', el);
      let raf = 0;
      function paint() {
        raf = 0;
        const v = ta.value;
        hl.innerHTML = M.highlight(v) + '\n ';
        const html = M.toHtml(v, { idPrefix: 'md-' });
        out.innerHTML = html || '<p class="md-empty">The preview shows up here.</p>';
        const words = (v.match(/\S+/g) || []).length;
        count.textContent = words === 1 ? '1 word' : `${words} words`;
        ta.style.height = 'auto';
        ta.style.height = ta.scrollHeight + 'px';
      }
      const onInput = () => { if (!raf) raf = requestAnimationFrame(paint); if (opts.onInput) opts.onInput(ta.value); };
      ta.addEventListener('input', onInput);
      // Tab indents (for nested lists); Shift+Tab outdents. Esc then Tab leaves the editor.
      let escaped = false;
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { escaped = true; return; }
        if (e.key === 'Tab' && !escaped && !e.altKey && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          const v = ta.value; const s = ta.selectionStart; const en = ta.selectionEnd;
          const ls = v.lastIndexOf('\n', s - 1) + 1;
          if (e.shiftKey) {
            const cut = /^ {1,2}/.exec(v.slice(ls)); if (!cut) return;
            ta.setRangeText('', ls, ls + cut[0].length, 'preserve');
            ta.selectionStart = ta.selectionEnd = Math.max(ls, s - cut[0].length);
          } else if (s === en) ta.setRangeText('  ', s, en, 'end');
          else {
            const block = v.slice(ls, en).replace(/^/gm, '  ');
            ta.setRangeText(block, ls, en, 'select');
          }
          onInput();
          return;
        }
        escaped = false;
      });
      new ResizeObserver(() => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }).observe(el);
      return {
        el,
        get value() { return ta.value; },
        set(v) { ta.value = v; paint(); },
        focus() { ta.focus({ preventScroll: true }); const n = ta.value.length; ta.setSelectionRange(n, n); },
        flash() { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); },
        destroy() { cancelAnimationFrame(raf); }
      };
    }

    /* ---------- lessons ---------- */

    function renderLesson(index) {
      const lesson = lessons[index];
      const page = { name: 'Markdown', lessons, state: md, index, base };
      const work = kit.lessonPage(page);
      if (lesson.final) {
        kit.markDone(page);
        kit.finalPage({ work, state: md, base, name: 'Markdown', html: sheetHtml(),
          links: `<a class="btn primary" href="${base}/playground">Open the playground</a><a class="btn" href="#/courses">Pick another course</a>` });
        return;
      }
      let editor = null;
      kit.runTasks(Object.assign(page, {
        work, lesson,
        workspace: (changed) => {
          editor = createEditor({ onInput: changed });
          return { el: editor.el, load: (t) => editor.set(t.start), focus: () => editor.focus(), flash: () => editor.flash(), destroy: () => editor.destroy() };
        },
        check: (t, src) => (t.check ? t.check(src, M) : M.same(src, t.goal)),
        goalHtml: (t) => (t.check
          ? `<div class="goal-preview">Goal: ${esc(t.want)}</div>`
          : `<div class="goal-preview">Make the preview look like this:<div class="md-goal md-prose" data-idp="mdg-">${M.toHtml(t.goal, { idPrefix: 'mdg-' })}</div></div>`),
        answer: (t) => (t.check ? t.answer : t.goal),
        showLabel: 'Show one way to write it'
      }));
    }

    /* ---------- cheat sheet ---------- */

    const sheetHtml = () => { let k = 0; return kit.sheetHtml(cheatsheet, (src) => { const p = `mds${++k}-`; return `<div data-idp="${p}">${M.toHtml(src, { idPrefix: p })}</div>`; }); };

    /* Links to "#name" inside a rendered preview jump within that preview
       (every preview puts its own prefix on ids), instead of changing the page. */
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href^="#"]');
      if (!a || a.getAttribute('href').startsWith('#/')) return;
      const box = a.closest('[data-idp]'); if (!box) return;
      e.preventDefault();
      let name = a.getAttribute('href').slice(1);
      try { name = decodeURIComponent(name); } catch (_) { /* keep it as typed */ }
      const id = box.dataset.idp + name;
      const target = [...box.querySelectorAll('[id],[name]')].find((n) => n.id === id || n.getAttribute('name') === id);
      if (!target) return;
      target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      target.classList.remove('md-jump'); void target.offsetWidth; target.classList.add('md-jump');
    });

    function renderSheet() {
      mount(`
        <div class="page-head"><h1>Markdown cheat sheet</h1><p>Everything from the lessons, with what each one turns into. It follows <a href="https://commonmark.org" target="_blank" rel="noopener">CommonMark</a> plus GitHub's tables, task lists, strikethrough, alerts and footnotes, and the common extended syntax. The extended lessons draw on <a href="https://www.markdownguide.org" target="_blank" rel="noopener">The Markdown Guide</a> by Matt Cone (CC BY-SA 4.0), retold in our own words.</p>${kit.printLink('markdown')}</div>
        <div class="card md-sheet-card">${sheetHtml()}</div>`);
    }

    /* ---------- playground ---------- */

    function renderPlayground() {
      mount(`
        <div class="page-head"><h1>Markdown playground</h1><p>Write anything and see it rendered as you type. Your text stays in this browser.</p></div>
        <div class="toolbar">
          <button type="button" class="btn" data-act="copy-md">Copy Markdown</button>
          <button type="button" class="btn" data-act="copy-html">Copy HTML</button>
          <span class="spacer"></span>
          <span class="muted md-status" role="status"></span>
          <button type="button" class="btn ghost" data-act="sample">Start over</button>
        </div>
        <div id="md-play"></div>`);
      let saveTimer = null;
      const editor = createEditor({
        tall: true,
        onInput: (v) => { clearTimeout(saveTimer); saveTimer = setTimeout(() => { md.draft = v; save(); }, 300); }
      });
      $('#md-play').append(editor.el);
      editor.set(md.draft != null ? md.draft : mdPlaygroundText);
      const status = $('.md-status');
      let statusTimer = null;
      const say = (t) => { status.textContent = t; clearTimeout(statusTimer); statusTimer = setTimeout(() => { status.textContent = ''; }, 2000); };
      const copy = (text, what) => {
        const done = () => say(`${what} copied`);
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => say('Could not copy'));
        else say('Copying is not available here');
      };
      const onClick = (e) => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        if (b.dataset.act === 'copy-md') copy(editor.value, 'Markdown');
        if (b.dataset.act === 'copy-html') copy(M.toHtml(editor.value), 'HTML');
        if (b.dataset.act === 'sample') {
          if (editor.value !== mdPlaygroundText && !window.confirm('Replace your text with the sample?')) return;
          editor.set(mdPlaygroundText); md.draft = null; save(); editor.focus();
        }
      };
      $('#main').addEventListener('click', onClick);
      if (finePointer) editor.focus();
      setCleanup(() => {
        clearTimeout(saveTimer); clearTimeout(statusTimer);
        md.draft = editor.value === mdPlaygroundText ? null : editor.value; save();
        editor.destroy(); $('#main').removeEventListener('click', onClick);
      });
    }

    /* ---------- routes ---------- */

    return {
      id: 'markdown',
      name: 'Markdown',
      blurb: 'Format text for READMEs, notes and docs, with a live preview.',
      lessons, state: md,
      nav: [
        { href: `${base}`, section: 'markdown-tutorial', label: 'Tutorial' },
        { href: `${base}/playground`, section: 'markdown-playground', label: 'Playground' },
        { href: `${base}/cheatsheet`, section: 'markdown-cheatsheet', label: 'Cheat sheet' }
      ],
      titles: { 'markdown-tutorial': 'Interactive Markdown tutorial', 'markdown-playground': 'Markdown playground', 'markdown-cheatsheet': 'Markdown cheat sheet' },
      route: (parts) => kit.routeCourse({ id: 'markdown', parts, lessons, state: md, renderLesson, pages: { playground: renderPlayground, cheatsheet: renderSheet } })
    };
  });
})();
