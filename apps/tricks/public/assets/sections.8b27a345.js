/* Tricks section menus, shared by every part of Tricks: Courses (/, the
   tutorials), Study (/study/, flashcards and quizzes, was Cramble) and Typing
   (/typing/, was Typefall). Each part has its own page.

     TricksSections.render(wrap, { current })        the section picker
     TricksSections.renderCourses(wrap, { current, courses })
                                                     the course picker in Courses

   Study and Typing mark their spot with <div class="section-menu-wrap"
   data-section="study">. No inline styles or scripts, so it works under their CSPs. */
(function () {
  'use strict';

  // Keep in step with the courses the main page registers (the smoke test checks).
  var COURSES = [
    { id: 'vim', name: 'Vim' },
    { id: 'markdown', name: 'Markdown' },
    { id: 'regex', name: 'Regex' },
    { id: 'shell', name: 'Shell' },
    { id: 'cmd', name: 'Command Prompt' },
    { id: 'git', name: 'Git' },
    { id: 'yaml', name: 'YAML & JSON' },
    { id: 'docker', name: 'Docker' }
  ];
  var SECTIONS = [
    { id: 'courses', name: 'Courses', note: 'Vim, Markdown, regex and more', href: '/#/courses',
      blurb: 'Short, hands-on lessons for Vim, Markdown, regex, the shell, Git, YAML, Docker and the Command Prompt.' },
    { id: 'study', name: 'Study', note: 'Flashcards and quizzes', href: '/study/',
      blurb: 'Flashcards that come back just before you forget them, quick quizzes and timed practice exams.' },
    { id: 'typing', name: 'Typing', note: 'Speed test and games', href: '/typing/',
      blurb: 'Test your typing speed, learn touch typing key by key, and survive the falling words.' }
  ];

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    (kids || []).forEach(function (c) { if (c != null) e.append(c); });
    return e;
  }
  function item(href, name, note, current, cls) {
    return el('a', { role: 'listitem', href: href, class: cls || null, 'aria-current': current ? 'true' : null },
      [el('strong', null, [name]), note ? el('small', null, [note]) : null]);
  }
  var CHEVRON = 'M3 4.5 6 7.5 9 4.5';

  function chevron() {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', CHEVRON);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.6');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
    return svg;
  }
  function menu(wrap, cls, aria, label, list) {
    var m = el('details', { class: 'course-menu ' + cls }, [
      el('summary', { 'aria-label': aria + ': ' + label }, [el('span', null, [label]), chevron()]),
      list
    ]);
    m.addEventListener('click', function (e) { if (e.target.closest('a')) m.open = false; });
    wrap.replaceChildren(m);
    return m;
  }

  // The section picker: Courses, Study, Typing. current: a section id, or null
  // on the Tricks home page.
  function render(wrap, opts) {
    var current = (opts || {}).current || null;
    var section = SECTIONS.filter(function (s) { return s.id === current; })[0];
    var list = el('div', { class: 'course-list', role: 'list' });
    SECTIONS.forEach(function (s) { list.append(item(s.href, s.name, s.note, s.id === current)); });
    list.append(item('/#/home', 'Tricks home', null, !current, 'all'));
    return menu(wrap, 'section-menu', 'Section', section ? section.name : 'Sections', list);
  }

  // The course picker inside Courses. current: a course id, or null on the
  // list of all courses. courses: [{ id, name, note }].
  function renderCourses(wrap, opts) {
    opts = opts || {};
    var courses = opts.courses || COURSES;
    var course = courses.filter(function (c) { return c.id === opts.current; })[0];
    var list = el('div', { class: 'course-list', role: 'list' });
    courses.forEach(function (c) { list.append(item('#/' + c.id, c.name, c.note, c === course)); });
    list.append(item('#/courses', 'All courses', null, !course, 'all'));
    return menu(wrap, 'course-pick', 'Course', course ? course.name : 'All courses', list);
  }

  document.addEventListener('click', function (e) {
    var m = document.querySelector('.course-menu[open]');
    if (m && !m.contains(e.target)) m.open = false;
  });
  document.addEventListener('keydown', function (e) {
    var m = document.querySelector('.course-menu[open]');
    if (m && e.key === 'Escape') { m.open = false; m.querySelector('summary').focus(); }
  });

  window.TricksSections = { courses: COURSES, sections: SECTIONS, render: render, renderCourses: renderCourses };

  // Study and Typing pages mark their menu spot with data-section.
  var spot = document.querySelector('.section-menu-wrap[data-section]');
  if (spot) render(spot, { current: spot.dataset.section });
})();
