/*!
 * Docker course UI: the shell course's terminal with a live Docker panel
 * beside it, lessons, a sandbox, a cheat sheet and the full
 * docker-cheat-sheet reference in five languages.
 */
(function () {
  'use strict';

  const $ = (sel, el) => (el || document).querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  window.OpenVim.registerCourse(function (ui, kit) {
    const { dockerLessons: lessons, dockerSheet: sheet, dockerFor, Docker, createTerminal, Markdown, dockerRef } = window.OpenVim;
    const { mount, setCleanup, finePointer, store, save } = ui;
    const state = kit.stateFor('docker');
    const base = '#/docker';

    /** The panel beside the terminal: containers, images, volumes, networks. */
    function panelHtml(sh) {
      const s = Docker.summary(sh);
      const dot = (st) => `<span class="dk-dot dk-${st}" title="${esc(st)}"></span>`;
      const inside = s.inside ? `<div class="dk-inside">Inside <b>${esc(s.inside)}</b>. Type <code>exit</code> to leave.</div>` : '';
      const ctrs = s.containers.length
        ? s.containers.map((c) => `<li>${dot(c.state)}<span class="dk-name">${esc(c.name)}</span><span class="dk-meta">${esc(c.image)}${c.ports ? ' · ' + esc(c.ports) : ''}</span><span class="dk-status">${esc(c.status)}</span></li>`).join('')
        : '<li class="muted">None yet</li>';
      const imgs = s.images.length ? s.images.map((i) => `<li><span class="dk-name">${esc(i.name)}</span><span class="dk-meta">${esc(i.size)}</span></li>`).join('') : '<li class="muted">None yet</li>';
      const extra = (title, list) => (list.length ? `<div class="dk-h">${title}</div><ul class="dk-list">${list.map((v) => `<li><span class="dk-name">${esc(v)}</span></li>`).join('')}</ul>` : '');
      return `${inside}<div class="dk-h">Containers</div><ul class="dk-list">${ctrs}</ul><div class="dk-h">Images</div><ul class="dk-list">${imgs}</ul>${extra('Volumes', s.volumes)}${extra('Networks', s.networks)}`;
    }

    function makeTerminal(onRun, tall) {
      const t = createTerminal({
        tall, onRun, sideLabel: 'Docker',
        side: (sh, aside) => {
          let box = aside.querySelector('.dk-wrap');
          if (!box) { box = document.createElement('div'); box.className = 'dk-wrap'; aside.querySelector('pre').replaceWith(box); }
          box.innerHTML = panelHtml(sh);
        }
      });
      t.el.classList.add('docker');
      return t;
    }

    /* ---------- lessons ---------- */

    function renderLesson(index) {
      const lesson = lessons[index];
      const page = { name: 'Docker', lessons, state, index, base };
      const work = kit.lessonPage(page);
      if (lesson.final) {
        kit.markDone(page);
        kit.finalPage({ work, state, base, name: 'Docker', html: kit.sheetHtml(sheet, null, ['Command', 'Does']),
          links: `<a class="btn primary" href="${base}/playground">Open the sandbox</a><a class="btn" href="${base}/reference">Full reference</a><a class="btn" href="#/courses">Pick another course</a>` });
        return;
      }
      let term = null; let first = true;
      kit.runTasks(Object.assign(page, {
        work, lesson,
        workspace: (changed) => {
          term = makeTerminal((sh) => changed(sh));
          return {
            el: term.el,
            load: (t) => {
              const keep = lesson.keep && !first && term.sh;
              const where = lesson.cwd ? ` Your project is in <code>${esc(lesson.cwd)}</code>.` : '';
              term.load(keep ? term.sh : dockerFor(lesson, t), keep, keep ? '' : `A pretend computer with Docker installed.${where} Shell commands like <code>ls</code> and <code>cat</code> work too.`);
              first = false;
            },
            focus: () => term.focus(), flash: () => term.flash(), destroy() {}
          };
        },
        check: (t, sh) => !!sh && !!t.check(Docker.engine(sh), sh),
        goalHtml: (t) => `<div class="goal-preview">Done when: ${esc(t.want)}</div>`,
        answer: (t) => t.answer,
        showLabel: 'Show the commands'
      }));
    }

    /* ---------- sandbox ---------- */

    function sandboxFiles() {
      const all = {};
      for (const l of lessons) if (l.files) Object.assign(all, l.files());
      return all;
    }
    function renderPlayground() {
      mount(`
        <div class="page-head"><h1>Docker sandbox</h1><p>A pretend computer with Docker and a few projects: <code>hello</code> and <code>shop</code> (Node.js apps with Dockerfiles), <code>site</code> (a web page) and <code>stack</code> (a compose file). Try anything; it resets when you leave.</p></div>
        <div class="toolbar"><span class="spacer"></span><button type="button" class="btn ghost" data-act="reset-docker">Start over</button></div>
        <div id="docker-play" style="margin-top:12px"></div>`);
      const term = makeTerminal(() => {}, true);
      $('#docker-play').append(term.el);
      const fresh = () => term.load(dockerFor({ files: sandboxFiles }, null), false, 'Nothing downloaded yet. Try <code>docker run hello-world</code>, <code>cd hello &amp;&amp; docker build -t hello .</code> or <code>cd stack &amp;&amp; docker compose up -d</code>.');
      fresh();
      const onClick = (e) => { if (e.target.closest('[data-act="reset-docker"]')) { fresh(); term.focus(); } };
      $('#main').addEventListener('click', onClick);
      if (finePointer) term.focus();
      setCleanup(() => $('#main').removeEventListener('click', onClick));
    }

    function renderSheet() {
      mount(`<div class="page-head"><h1>Docker cheat sheet</h1><p>The everyday commands from the lessons. For everything else, see the <a href="${base}/reference">full reference</a>.</p>${kit.printLink('docker')}</div>
        <div class="card md-sheet-card">${kit.sheetHtml(sheet, null, ['Command', 'Does'])}</div>`);
    }

    /* ---------- the docker-cheat-sheet reference ---------- */

    const slug = (s) => s.toLowerCase().replace(/<[^>]*>/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
    function renderReference() {
      const langs = dockerRef.langs;
      mount(`
        <div class="page-head"><h1>Docker reference</h1><p>The complete docker-cheat-sheet: installation, containers, images, networks, registries, Dockerfiles, volumes, Compose, security and many tips. Most commands work in the <a href="${base}/playground">sandbox</a>.</p></div>
        <div class="toolbar vs-bar">
          <span class="spacer"></span>
          <label class="vs-lang-label"><span>Language</span>
            <select class="vs-lang">${langs.map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('')}</select></label>
        </div>
        <article class="card md-prose dk-ref" id="dk-ref"><p class="muted">Loading…</p></article>
        <p class="vs-credit muted">Adapted from <a href="https://github.com/wsargent/docker-cheat-sheet" target="_blank" rel="noopener">docker-cheat-sheet</a> by Will Sargent and its contributors and translators, under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. Changes: the section on contributing to that repository is left out. Some of it predates current Docker (for example <code>docker-compose</code> is now <code>docker compose</code>).</p>`);
      const box = $('#dk-ref'); const select = $('.vs-lang');
      const cache = {};
      function show(id, md) {
        box.innerHTML = Markdown.toHtml(md);
        box.lang = id; box.dir = 'ltr';
        const seen = {};
        box.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h) => { let s = slug(h.textContent); if (seen[s] != null) { seen[s]++; s += '-' + seen[s]; } else seen[s] = 0; h.id = 'ref-' + s; });
        // Section links: by anchor, or (for translations that kept the English
        // anchors) by the section's position in the English table of contents.
        const h2s = [...box.querySelectorAll('h2')];
        const toc = box.querySelector('ul'); const tocLinks = toc ? [...toc.querySelectorAll('a[href^="#"]')] : [];
        const byPos = {};
        dockerRef.toc.forEach((s, i) => { if (h2s[i + 1]) byPos[s] = h2s[i + 1].id; });
        tocLinks.forEach((a, i) => { if (h2s[i + 1]) byPos[decodeURIComponent(a.getAttribute('href').slice(1))] = h2s[i + 1].id; });
        box.querySelectorAll('a[href^="#"]').forEach((a) => {
          const ref = decodeURIComponent(a.getAttribute('href').slice(1));
          const hit = document.getElementById('ref-' + slug(ref)) || document.getElementById('ref-' + ref);
          a.removeAttribute('target'); a.removeAttribute('rel');
          a.dataset.target = hit ? hit.id : byPos[ref] || byPos[slug(ref)] || '';
          if (a.dataset.target) a.setAttribute('href', `${base}/reference`); else a.removeAttribute('href');
        });
      }
      function load(id) {
        store.dockerRefLang = id; save();
        if (cache[id]) { show(id, cache[id]); return; }
        box.innerHTML = '<p class="muted">Loading…</p>';
        fetch(dockerRef.base + id + '.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
          .then((d) => { cache[id] = d.md; if (select.value === id) show(id, d.md); })
          .catch(() => { box.innerHTML = '<p class="muted">Couldn\'t load this language. Check your connection and try again.</p>'; });
      }
      const onClick = (e) => {
        const a = e.target.closest('a[data-target]'); if (!a) return;
        e.preventDefault();
        const el = a.dataset.target && document.getElementById(a.dataset.target);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
      box.addEventListener('click', onClick);
      select.addEventListener('change', () => load(select.value));
      const pick = langs.some(([id]) => id === store.dockerRefLang) ? store.dockerRefLang : 'en';
      select.value = pick; load(pick);
    }

    return {
      id: 'docker',
      name: 'Docker',
      blurb: 'Run containers, build images with a Dockerfile, and wire up apps with Compose.',
      lessons, state,
      nav: [
        { href: base, section: 'docker-tutorial', label: 'Tutorial' },
        { href: `${base}/playground`, section: 'docker-playground', label: 'Sandbox' },
        { href: `${base}/cheatsheet`, section: 'docker-cheatsheet', label: 'Cheat sheet' },
        { href: `${base}/reference`, section: 'docker-reference', label: 'Reference' }
      ],
      titles: { 'docker-tutorial': 'Interactive Docker tutorial', 'docker-playground': 'Docker sandbox', 'docker-cheatsheet': 'Docker cheat sheet', 'docker-reference': 'Docker reference' },
      route: (parts) => kit.routeCourse({ id: 'docker', parts, lessons, state, renderLesson, pages: { playground: renderPlayground, cheatsheet: renderSheet, reference: renderReference } })
    };
  });
})();
