/*!
 * Printable cheat sheets (/sheets/): one page per course, built from the same
 * cheat-sheet data the courses show (no copy to keep in step). ?c=<course id>
 * shows one sheet with a "Print / Save as PDF" button; no ?c lists them all.
 * The print layout (A4 or Letter, one page) is in sheets.css.
 */
(function () {
  'use strict';

  const O = window.OpenVim || {};
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${esc(text)}</a>`;

  // Vim's sheet is the Practice page's command reference, plus saving and quitting.
  const vimGroups = () => (O.help || []).concat([['Save and quit', [[':w', 'save'], [':q', 'quit'], [':wq ZZ', 'save and quit'], [':q!', 'quit without saving']]]]);

  // id, name, data, column heads (split: two spaces separate commands in a row; wide: long examples get more room), the line under the title, and any credit
  // the sheet must carry (third-party material keeps its licence notice).
  const COURSES = [
    { id: 'vim', name: 'Vim', groups: vimGroups, heads: ['Keys', 'Does'],
      intro: 'The commands from the lessons. Keys work in Normal mode unless they say otherwise.',
      credit: `Every Vim command, in 40 languages: tricks.adrianlam.com/#/cheatsheet. The Vim course is based on the original OpenVim by Henrik Huttunen (MIT).` },
    { id: 'markdown', wide: true, name: 'Markdown', groups: () => O.mdCheatsheet, heads: ['Type this', 'To get'],
      intro: 'Everything from the lessons: CommonMark, plus GitHub\'s tables, task lists, alerts and footnotes, and the common extended syntax.',
      credit: `The extended syntax and HTML lessons draw on ${link('https://www.markdownguide.org', 'The Markdown Guide')} by Matt Cone, licensed ${link('https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA 4.0')}, retold in our own words.` },
    { id: 'regex', split: true, name: 'Regex', groups: () => O.regexSheet, heads: ['Pattern', 'Means'],
      intro: 'The syntax from the lessons, as JavaScript writes it. Most languages (Python, Java, Go, grep -E) use nearly the same.' },
    { id: 'shell', split: true, name: 'Shell', groups: () => O.shellSheet, heads: ['Command', 'Does'],
      intro: 'The everyday commands from the lessons. They work the same in macOS Terminal, Linux, and Windows with WSL or Git Bash.' },
    { id: 'cmd', split: true, name: 'Command Prompt', groups: () => O.cmdSheet, heads: ['Command', 'Does'],
      intro: 'The DOS commands from the lessons. They work in cmd.exe on every version of Windows, and most of them in PowerShell too.' },
    { id: 'git', split: true, name: 'Git', groups: () => O.gitSheet, heads: ['Command', 'Does'],
      intro: 'The everyday commands from the lessons.' },
    { id: 'yaml', name: 'YAML & JSON', groups: () => O.yamlSheet, heads: ['Write', 'Means'],
      intro: 'Everything from the lessons. The YAML here follows version 1.2, which most current tools use.' },
    { id: 'docker', split: true, name: 'Docker', groups: () => O.dockerSheet, heads: ['Command', 'Does'],
      intro: 'The everyday commands from the lessons.',
      credit: `The course's full reference (tricks.adrianlam.com/#/docker/reference) is adapted from ${link('https://github.com/wsargent/docker-cheat-sheet', 'docker-cheat-sheet')} by Will Sargent and its contributors, under ${link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}.` }
  ];

  const main = document.getElementById('main');
  const id = new URLSearchParams(location.search).get('c');
  const course = COURSES.find((c) => c.id === id);

  const printIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V3h10v6M7 18H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/></svg>';

  function picker(current) {
    return `<nav class="sheet-pick" aria-label="Cheat sheets">${COURSES.map((c) =>
      `<a href="?c=${c.id}"${c === current ? ' aria-current="page"' : ''}>${esc(c.name)}</a>`).join('')}</nav>`;
  }

  // Shorter sheets print in bigger type, so every sheet fills about one page.
  function size(groups) {
    const lines = groups.reduce((n, g) => n + 2 + g[1].reduce((m, [src]) => m + String(src).split('\n').length, 0), 0);
    return lines <= 44 ? 'l' : lines <= 60 ? 'm' : lines <= 74 ? 's' : 'xs';
  }

  function sheetHtml(c) {
    const groups = c.groups() || [];
    const body = groups.map(([group, rows]) => `
      <section class="sheet-group">
        <h2>${esc(group)}</h2>
        <table>
          <thead class="sr-only"><tr><th>${esc(c.heads[0])}</th><th>${esc(c.heads[1])}</th></tr></thead>
          <tbody>${rows.map(([src, what]) => `<tr><td>${(c.split ? String(src).split(/ {2,}/) : [src]).map((k) => `<code>${esc(k)}</code>`).join(' ')}</td><td>${esc(what)}</td></tr>`).join('')}</tbody>
        </table>
      </section>`).join('');
    return `
      <article class="sheet" data-course="${c.id}" data-size="${size(groups)}"${c.wide ? ' data-wide' : ''}>
        <header class="sheet-head">
          <div><h1>${esc(c.name)} cheat sheet</h1><p>${esc(c.intro)}</p></div>
          <p class="sheet-brand"><img src="/icons/icon.v7.svg" alt="" width="20" height="20"><span><strong>Tricks</strong><br>tricks.adrianlam.com/#/${c.id}</span></p>
        </header>
        <div class="sheet-cols">${body}</div>
        <footer class="sheet-foot">
          <p>Try every one of these in the hands-on lessons at tricks.adrianlam.com/#/${c.id}.${c.credit ? ' ' + c.credit : ''}</p>
        </footer>
      </article>`;
  }

  if (course) {
    document.title = `${course.name} cheat sheet · Tricks`;
    main.innerHTML = `
      <div class="sheet-tools">
        <div class="sheet-tools-row">
          <a class="btn ghost" href="/#/${course.id}">← ${esc(course.name)} course</a>
          <span class="spacer"></span>
          <button type="button" class="btn primary sheet-print">${printIcon}<span>Print / Save as PDF</span></button>
        </div>
        ${picker(course)}
        <p class="muted sheet-tip">Fits on one A4 or Letter page. To get a PDF, pick <strong>Save as PDF</strong> as the printer.</p>
      </div>
      <div class="sheet-paper">${sheetHtml(course)}</div>`;
    main.querySelector('.sheet-print').addEventListener('click', () => {
      if (window.MiniStats) window.MiniStats.event('sheet_print', course.id);
      window.print();
    });
  } else {
    main.innerHTML = `
      <div class="page-head"><h1>Printable cheat sheets</h1><p>One page for each course, built from the lessons. Open one, then print it or save it as a PDF.</p></div>
      <div class="sheet-list">${COURSES.map((c) => {
        const rows = (c.groups() || []).reduce((n, g) => n + g[1].length, 0);
        return `<a class="card sheet-card" href="?c=${c.id}"><strong>${esc(c.name)}</strong><span class="muted">${rows} commands on one page</span></a>`;
      }).join('')}</div>`;
  }

  window.TricksSheets = { courses: COURSES };
})();
