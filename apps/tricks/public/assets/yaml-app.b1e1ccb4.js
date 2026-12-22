/*!
 * YAML & JSON course UI: lessons, a converter (playground) and a cheat sheet.
 */
(function () {
  'use strict';

  window.OpenVim.registerCourse(function (ui, kit) {
    const { Yaml: Y, yamlLessons: lessons, yamlSheet: sheet, yamlPlayground, yamlCheck } = window.OpenVim;
    const { $, esc, save, mount, setCleanup, finePointer } = ui;
    const state = kit.stateFor('yaml');
    const base = '#/yaml';
    const LANG = { yaml: 'YAML', json: 'JSON' };

    /**
     * Editor: YAML or JSON on the left (a textarea over a coloured copy), and
     * what it means on the right, or the error with its line.
     * opts: { lang, tall, onInput(text), output(parsed, lang) -> { title, html } }
     */
    function createEditor(opts) {
      let lang = opts.lang || 'yaml';
      const el = document.createElement('div');
      el.className = 'md-ed y-ed' + (opts.tall ? ' tall' : '');
      el.innerHTML = `
        <section class="md-pane md-src">
          <div class="md-pane-head"><span class="y-lang"></span><span class="spacer"></span><span class="md-count y-state" aria-hidden="true"></span></div>
          <div class="md-input">
            <pre class="md-hl" aria-hidden="true"></pre>
            <textarea spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off"></textarea>
          </div>
        </section>
        <section class="md-pane md-out">
          <div class="md-pane-head"><span class="y-out-title"></span></div>
          <div class="y-out" role="status" aria-live="polite"></div>
        </section>`;
      const ta = $('textarea', el); const hl = $('.md-hl', el); const out = $('.y-out', el);
      let raf = 0; let parsed = null;
      function paint() {
        raf = 0;
        const v = ta.value;
        parsed = lang === 'json' ? Y.parseJson(v) : Y.parse(v);
        let html = Y.highlight(v, lang);
        if (!parsed.ok && parsed.line) {
          const rows = html.split('\n');
          const k = parsed.line - 1;
          if (rows[k] !== undefined) rows[k] = `<span class="h-errline">${rows[k] || ' '}</span>`;
          html = rows.join('\n');
        }
        hl.innerHTML = html + '\n ';
        $('.y-lang', el).textContent = LANG[lang];
        $('.y-state', el).textContent = !v.trim() ? '' : parsed.ok ? '✓ valid' : '✗ error';
        el.classList.toggle('bad', !parsed.ok && !!v.trim());
        const o = opts.output(parsed, lang, v);
        $('.y-out-title', el).textContent = o.title;
        out.innerHTML = o.html;
        ta.setAttribute('aria-label', `${LANG[lang]} editor`);
        ta.style.height = 'auto';
        ta.style.height = ta.scrollHeight + 'px';
      }
      const onInput = () => { if (!raf) raf = requestAnimationFrame(paint); if (opts.onInput) opts.onInput(ta.value); };
      ta.addEventListener('input', onInput);
      // YAML wants spaces: Tab indents by two, Shift+Tab outdents, Enter keeps the
      // indent (and adds a level after a colon or an opening bracket). Esc then Tab leaves.
      let escaped = false;
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { escaped = true; return; }
        const v = ta.value; const s = ta.selectionStart; const en = ta.selectionEnd;
        const ls = v.lastIndexOf('\n', s - 1) + 1;
        if (e.key === 'Tab' && !escaped && !e.altKey && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          if (e.shiftKey) {
            const cut = /^ {1,2}/.exec(v.slice(ls)); if (!cut) return;
            ta.setRangeText('', ls, ls + cut[0].length, 'preserve');
            ta.selectionStart = ta.selectionEnd = Math.max(ls, s - cut[0].length);
          } else if (s === en) ta.setRangeText('  ', s, en, 'end');
          else ta.setRangeText(v.slice(ls, en).replace(/^/gm, '  '), ls, en, 'select');
          onInput();
          return;
        }
        if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && s === en && !e.isComposing) {
          const before = v.slice(ls, s);
          let ind = /^ */.exec(before)[0];
          if (/(:|[[{])\s*$/.test(before.replace(/\s#.*$/, ''))) ind += '  ';
          else if (lang === 'yaml' && /^\s*- /.test(before) && /:\s/.test(before)) ind += '  ';
          if (!ind) { escaped = false; return; }
          e.preventDefault();
          ta.setRangeText('\n' + ind, s, en, 'end');
          onInput();
          return;
        }
        escaped = false;
      });
      new ResizeObserver(() => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }).observe(el);
      return {
        el,
        get value() { return ta.value; },
        get parsed() { return parsed; },
        get lang() { return lang; },
        set(v, l) { if (l) lang = l; ta.value = v; paint(); },
        focus() { ta.focus({ preventScroll: true }); const n = ta.value.length; ta.setSelectionRange(n, n); },
        flash() { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); },
        destroy() { cancelAnimationFrame(raf); }
      };
    }

    const errHtml = (p) => `<div class="y-err"><b>${p.line ? `Line ${p.line}` : 'Error'}</b> ${esc(p.error)}</div>`;
    const empty = (what) => `<p class="md-empty">${what}</p>`;

    /** Lesson output: always the value as JSON, so you can see what YAML understood. */
    function asJson(p, lang, src) {
      const title = lang === 'json' ? 'What it holds' : 'As JSON';
      if (!src.trim()) return { title, html: empty(`Type some ${LANG[lang]} and its meaning shows up here.`) };
      if (!p.ok) return { title, html: errHtml(p) };
      return { title, html: `<pre class="y-json">${Y.show(p.value)}</pre>` };
    }

    /* ---------- lessons ---------- */

    function renderLesson(index) {
      const lesson = lessons[index];
      const page = { name: 'YAML & JSON', lessons, state, index, base };
      const work = kit.lessonPage(page);
      if (lesson.final) {
        kit.markDone(page);
        kit.finalPage({ work, state, base, name: 'YAML & JSON', html: kit.sheetHtml(sheet, null, ['Write', 'Means']),
          links: `<a class="btn primary" href="${base}/playground">Open the converter</a><a class="btn" href="#/courses">Pick another course</a>` });
        return;
      }
      let editor = null;
      kit.runTasks(Object.assign(page, {
        work, lesson,
        workspace: (changed) => {
          editor = createEditor({ onInput: changed, output: asJson });
          return { el: editor.el, load: (t) => editor.set(t.start, t.lang || 'yaml'), focus: () => editor.focus(), flash: () => editor.flash(), destroy: () => editor.destroy() };
        },
        check: (t, src) => yamlCheck(t, src).ok,
        goalHtml: (t) => (t.check
          ? `<div class="goal-preview">Goal: ${esc(t.goal)}</div>`
          : `<div class="goal-preview">Make it hold this:<pre class="y-json y-goal">${Y.show(t.want)}</pre></div>`),
        answer: (t) => t.answer,
        showLabel: 'Show one way to write it'
      }));
    }

    /* ---------- playground: a two-way converter ---------- */

    function renderPlayground() {
      mount(`
        <div class="page-head"><h1>YAML ⇄ JSON converter</h1><p>Write YAML to see it as JSON, or switch to JSON to turn it into YAML. Errors point at the line. Your text stays in this browser.</p></div>
        <div class="toolbar">
          <div class="seg" role="group" aria-label="Input language">
            <button type="button" class="btn" data-act="lang" data-lang="yaml">YAML in</button>
            <button type="button" class="btn" data-act="lang" data-lang="json">JSON in</button>
          </div>
          <button type="button" class="btn" data-act="copy">Copy result</button>
          <button type="button" class="btn" data-act="swap" title="Edit the result instead">Swap</button>
          <span class="spacer"></span>
          <span class="muted md-status" role="status"></span>
          <button type="button" class="btn ghost" data-act="sample">Start over</button>
        </div>
        <div id="y-play"></div>`);
      const draft = state.draft || { lang: 'yaml', text: yamlPlayground };
      let result = '';
      let saveTimer = null;
      const editor = createEditor({
        tall: true,
        onInput: (v) => { clearTimeout(saveTimer); saveTimer = setTimeout(keep, 300); void v; },
        output: (p, lang, src) => {
          const title = lang === 'json' ? 'As YAML' : 'As JSON';
          result = '';
          if (!src.trim()) return { title, html: empty(`Type some ${LANG[lang]} on the left.`) };
          if (!p.ok) return { title, html: errHtml(p) };
          if (lang === 'json') { result = Y.dump(p.value) + '\n'; return { title, html: `<pre class="y-json y-yaml">${Y.highlight(result, 'yaml')}</pre>` }; }
          result = JSON.stringify(p.value, null, 2);
          return { title, html: `<pre class="y-json">${Y.show(p.value)}</pre>` };
        }
      });
      $('#y-play').append(editor.el);
      const status = $('.md-status');
      let statusTimer = null;
      const say = (t) => { status.textContent = t; clearTimeout(statusTimer); statusTimer = setTimeout(() => { status.textContent = ''; }, 2000); };
      const isSample = () => editor.lang === 'yaml' && editor.value === yamlPlayground;
      function keep() { state.draft = isSample() ? null : { lang: editor.lang, text: editor.value }; save(); }
      function setLang(lang, text) {
        editor.set(text, lang);
        document.querySelectorAll('[data-act="lang"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
        keep();
      }
      const onClick = (e) => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        const a = b.dataset.act;
        if (a === 'lang' && b.dataset.lang !== editor.lang) {
          // Convert what's there, so switching keeps your data.
          setLang(b.dataset.lang, result || (editor.value.trim() ? editor.value : ''));
          if (!result && editor.value.trim()) say('Fix the error first to convert it');
        }
        if (a === 'swap') { if (!result) { say('Nothing to swap yet'); return; } setLang(editor.lang === 'yaml' ? 'json' : 'yaml', result); }
        if (a === 'copy') {
          if (!result) { say('Nothing to copy yet'); return; }
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(result).then(() => say(`${editor.lang === 'yaml' ? 'JSON' : 'YAML'} copied`), () => say('Could not copy'));
          else say('Copying is not available here');
        }
        if (a === 'sample') {
          if (!isSample() && editor.value.trim() && !window.confirm('Replace your text with the sample?')) return;
          setLang('yaml', yamlPlayground);
        }
        editor.focus();
      };
      $('#main').addEventListener('click', onClick);
      setLang(draft.lang, draft.text);
      if (finePointer) editor.focus();
      setCleanup(() => {
        clearTimeout(saveTimer); clearTimeout(statusTimer); keep();
        editor.destroy(); $('#main').removeEventListener('click', onClick);
      });
    }

    function renderSheet() {
      mount(`<div class="page-head"><h1>YAML &amp; JSON cheat sheet</h1><p>Everything from the lessons on one page. The YAML here follows version 1.2, which most current tools use.</p>${kit.printLink('yaml')}</div>
        <div class="card md-sheet-card">${kit.sheetHtml(sheet, null, ['Write', 'Means'])}</div>`);
    }

    return {
      id: 'yaml',
      name: 'YAML & JSON',
      blurb: 'Read and write config files and data without indentation surprises.',
      lessons, state,
      nav: [
        { href: base, section: 'yaml-tutorial', label: 'Tutorial' },
        { href: `${base}/playground`, section: 'yaml-playground', label: 'Converter' },
        { href: `${base}/cheatsheet`, section: 'yaml-cheatsheet', label: 'Cheat sheet' }
      ],
      titles: { 'yaml-tutorial': 'Interactive YAML and JSON tutorial', 'yaml-playground': 'YAML to JSON converter', 'yaml-cheatsheet': 'YAML and JSON cheat sheet' },
      route: (parts) => kit.routeCourse({ id: 'yaml', parts, lessons, state, renderLesson, pages: { playground: renderPlayground, cheatsheet: renderSheet } })
    };
  });
})();
