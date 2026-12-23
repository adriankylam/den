// The Tasks pages: the sidebar links, the list and board, their menus and dragging. The data is
// in taskstore.js, one task's row and quick add in taskrow.js, its details in taskdetail.js, and
// the smaller lists (filters, Done, Progress, archived) in tasklists.js.
import { posBetween, store } from './store.js';
import { $, h, ICONS, toast, menu, confirmDialog, promptDialog } from './ui.js';
import { esc } from '/share/render.js';
import { filterLists, FilterError } from './taskfilter.js';
import { parseQuick, dueLabel, timeLabel, today, addDays, parseDay } from './quickadd.js';
import { loadRain } from './rain.js';
import { COLORS, byPos, byDue, tasks } from './taskstore.js';
import { mounted, setMounted, SORTS, GROUPS, viewKey, viewOpts, setViewOpts, boardShown, setBoard, sortTasks, groupTasks, nestedShown, setNestedShown, quickAddHtml, chipsFor, quickAdd, rowHtml, completeWithUndo } from './taskrow.js';
import { taskMenu, openTask } from './taskdetail.js';
import { renderFilters, filterDialog, renderDone, renderProgress, renderArchived } from './tasklists.js';
import { downloadCsv, pickCsv, duplicateCollection } from './taskcopy.js';

// ---------- Views ----------
export function taskNav() {
  const c = tasks.counts();
  // Collections of the space being shown (the ones inside them follow); the main list and the
  // Inbox cover every space.
  const tree = tasks.flatTree((p) => !store.space || !p.space_id || p.space_id === store.space);
  const labels = tasks.labels();
  const openIn = (id) => tasks.open((t) => t.project_id === id).length;
  return `<section class="de-sec"><h2 class="de-sec-title">Tasks <button type="button" class="icon-btn tiny" data-act="quickadd" aria-label="Add a task" title="Add a task (Alt+T)">${ICONS.plus}</button></h2>
    <ul class="de-side-links de-task-nav">
      <li><a href="#/tasks" data-nav="tasks"><span class="tk-nav-icon tk-today">${new Date().getDate()}</span><span>My tasks</span>${c.main ? `<small>${c.main}</small>` : ''}</a></li>
      ${tasks.projectList().filter((p) => p.fav).map((p) => `<li><a href="#/tasks/p/${esc(p.id)}" data-nav="tasks/p/${esc(p.id)}" title="Favourite"><span class="tk-nav-icon">★</span><span>${esc(p.name)}</span>${openIn(p.id) ? `<small>${openIn(p.id)}</small>` : ''}</a></li>`).join('')}
      <li><a href="#/tasks/inbox" data-nav="tasks/inbox"><span class="tk-nav-icon">📥</span><span>Inbox</span>${c.inbox ? `<small>${c.inbox}</small>` : ''}</a></li>
      ${tree.map(({ p, depth }) => `<li class="tk-col" style="--depth:${depth + 1}"><a href="#/tasks/p/${esc(p.id)}" data-nav="tasks/p/${esc(p.id)}"><span class="tk-dot" data-c="${esc(p.color || 'gray')}"></span><span>${esc(p.name)}</span>${openIn(p.id) ? `<small>${openIn(p.id)}</small>` : ''}</a></li>`).join('')}
      <li class="tk-col" style="--depth:1"><a href="#/tasks/new-project" data-act="newproject" class="muted">${ICONS.plus}<span>New collection</span></a></li>
      ${tasks.filterList().filter((f) => f.fav).map((f) => `<li><a href="#/tasks/f/${esc(f.id)}" data-nav="tasks/f/${esc(f.id)}"><span class="tk-nav-icon">⧩</span><span>${esc(f.name)}</span></a></li>`).join('')}
      <li class="tk-nav-row"><a href="#/tasks/filters" data-nav="tasks/filters"><span class="tk-nav-icon">⧩</span><span>Filters</span></a><a href="#/tasks/done" data-nav="tasks/done"><span class="tk-nav-icon">✓</span><span>Done</span></a><a href="#/tasks/progress" data-nav="tasks/progress"><span class="tk-nav-icon">📈</span><span>Progress</span></a></li>
      ${tasks.projectList(true).some((p) => p.archived) ? `<li><a href="#/tasks/archived" data-nav="tasks/archived" class="muted"><span class="tk-nav-icon">🗄️</span><span>Archived collections</span><small>${tasks.projectList(true).filter((p) => p.archived).length}</small></a></li>` : ''}
      ${labels.length ? labels.map(([l, n]) => `<li><a href="#/tasks/l/${encodeURIComponent(l)}" data-nav="tasks/l/${esc(encodeURIComponent(l))}" class="tk-label-nav"><span class="tk-nav-icon">@</span><span>${esc(l)}</span><small>${n}</small></a></li>`).join('') : ''}
    </ul></section>`;
}

export async function newProject(parentId = null) {
  const parent = parentId && tasks.projects.get(parentId);
  const name = await promptDialog(parent ? `New collection inside ${parent.name}` : 'New collection', { label: 'Name', ok: 'Make collection' });
  if (!name || !name.trim()) return null;
  const p = tasks.addProject(name.trim(), parentId);
  location.hash = `#/tasks/p/${p.id}`;
  return p;
}

function titleFor(view, param) {
  if (view === 'main') return { title: 'My tasks', icon: '✅' };
  if (view === 'inbox') return { title: 'Inbox', icon: '📥' };
  if (view === 'p') { const p = tasks.projects.get(param); return { title: p ? p.name : 'Collection', icon: '', project: p }; }
  if (view === 'l') return { title: `@${param}`, icon: '🏷️' };
  if (view === 'filters') return { title: 'Filters', icon: '⧩' };
  if (view === 'f') { const f = tasks.filters.get(param); return { title: f ? f.name : 'Filter', icon: '⧩', filter: f }; }
  if (view === 'done') return { title: 'Done', icon: '✓' };
  if (view === 'archived') return { title: 'Archived collections', icon: '🗄️' };
  if (view === 'progress') return { title: 'Progress', icon: '📈' };
  return { title: 'Tasks', icon: '' };
}

// Shows a task view in `el`. Returns a function that closes it.
export function mountTasks(el, view, param) {
  // Today and Upcoming are one list now (old links still work).
  if (!view || view === 'today' || view === 'upcoming') view = 'main';
  setMounted({ el, view, param, showDone: false });
  tasks.addEventListener('change', rerender);
  render();
  loadRain(rerender);
  // Tasks added elsewhere (the iPhone app's New task sheet, a shortcut, another device) show
  // when a list opens, not only at the next minute's sync.
  tasks.syncSoon();
  return () => { tasks.removeEventListener('change', rerender); setMounted(null); };
}

function rerender() {
  if (!mounted) return;
  // Don't redraw under someone typing in the quick add or a task's title.
  const active = document.activeElement;
  if (active && mounted.el.contains(active) && active.matches('input, textarea') && !active.closest('.tk-detail')) { mounted.dirty = true; return; }
  render();
}

function render() {
  const { el, view, param } = mounted;
  const info = titleFor(view, param);
  document.title = `${info.title} · Dogear`;
  if (view === 'filters') { renderFilters(el); return; }
  if (view === 'done') { renderDone(el, render); return; }
  if (view === 'archived') { renderArchived(el); return; }
  if (view === 'progress') { renderProgress(el); return; }
  const d = today();
  const sections = [];
  const showDone = mounted.showDone;
  const here = view === 'p' ? param : null;
  const opts = viewOpts(viewKey(view, param));
  const board = (view === 'p' || view === 'inbox') && opts.group === 'section' && boardShown(here);
  if (view === 'main') {
    // One list: overdue, today, then the days coming up that have something, then later.
    // Drag a task onto another day to move it there.
    // A task with only a deadline shows on its deadline day.
    const when = (t) => t.due || t.deadline;
    const overdue = tasks.open((t) => when(t) && when(t) < d && !t.parent_id).sort(byDue);
    if (overdue.length) sections.push({ title: 'Overdue', tasks: overdue, action: '<button type="button" class="btn ghost small" data-act="reschedule">Move to today</button>', overdue: true });
    const dayLabel = (day) => parseDay(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
    const todays = tasks.open((t) => when(t) === d && !t.parent_id).sort(byDue);
    const undated = tasks.goals().undated || 'inbox';
    const restTest = (t) => !t.due && !t.deadline && !t.parent_id && (undated === 'all' || !t.project_id);
    const inboxN = undated === 'none' ? 0 : tasks.open(restTest).length;
    sections.push({ title: `Today · ${dayLabel(d)}`, tasks: todays, add: { due: d }, addIn: true, zone: { due: d },
      note: todays.length || overdue.length ? '' : `Nothing due today.${inboxN ? (undated === 'all' ? ' Your other tasks are below.' : ' Your Inbox is below.') : ''}` });
    for (let i = 1; i < 14; i++) {
      const day = addDays(d, i);
      const list = tasks.open((t) => when(t) === day && !t.parent_id).sort(byDue);
      if (list.length) sections.push({ title: i === 1 ? `Tomorrow · ${dayLabel(day)}` : dayLabel(day), tasks: list, add: { due: day }, addIn: true, compact: !list.length, zone: { due: day } });
    }
    const later = tasks.open((t) => when(t) && when(t) >= addDays(d, 14) && !t.parent_id).sort(byDue);
    if (later.length) sections.push({ title: 'Later', tasks: later });
    // A clear day: show everything else too (tasks with no date), Inbox first, then by collection.
    if (!todays.length && !overdue.length && inboxN) {
      const order = new Map(tasks.flatTree().map(({ p }, i) => [p.id, i]));
      const rest = tasks.open(restTest)
        .sort((a, b) => ((a.project_id ? order.get(a.project_id) ?? 1e6 : -1) - (b.project_id ? order.get(b.project_id) ?? 1e6 : -1)) || byPos(a, b));
      sections.push({ title: undated === 'all' ? 'No date' : 'Inbox', link: null, tasks: rest });
    }
  } else if (view === 'inbox' || view === 'p') {
    const base = here ? { project_id: here } : {};
    // Who can be given tasks here (for +name in quick add and the "Given to" menu).
    const hereSpace = here && tasks.projects.get(here)?.space_id;
    if (hereSpace && tasks.isShared(hereSpace)) tasks.people(hereSpace);
    const own = tasks.list((t) => (t.project_id || null) === here && !t.parent_id && (showDone || !t.done_at));
    if (opts.group === 'section') {
      // Tasks outside any section first, then each section. Drag works when sorted by hand.
      const known = new Set(tasks.sectionsOf(here).map((x) => x.id));
      const drag = opts.sort === 'manual';
      sections.push({ title: '', tasks: sortTasks(own.filter((t) => !t.section_id || !known.has(t.section_id)), opts.sort), add: base, tree: true, drag, zone: { project_id: here, section_id: null }, addIn: board });
      for (const sec of tasks.sectionsOf(here)) {
        sections.push({ title: sec.name, sectionId: sec.id, tasks: sortTasks(own.filter((t) => t.section_id === sec.id), opts.sort), add: { ...base, section_id: sec.id }, addIn: true, tree: true, drag, zone: { project_id: here, section_id: sec.id } });
      }
    } else {
      sections.push(...groupTasks(own, opts.group, opts.sort, base));
    }
    // Tasks of the collections inside this one: hidden unless turned on (remembered per collection).
    if (nestedShown(here) && !board) {
      const inside = here ? tasks.below(here).slice(1).map((id) => tasks.projects.get(id)).filter((p) => p && !p.archived)
        : tasks.flatTree((p) => !store.space || !p.space_id || p.space_id === store.space).map((x) => x.p);
      for (const c of inside) {
        const list = sortTasks(tasks.list((t) => t.project_id === c.id && !t.parent_id && (showDone || !t.done_at)), opts.sort);
        if (list.length) sections.push({ title: tasks.pathLabel(c.id, here), link: c.id, tasks: list, tree: true, nested: true });
      }
    }
  } else if (view === 'f') {
    // A saved filter: one list per comma part, open tasks only, by date.
    const f = info.filter;
    let lists = [];
    try { lists = f ? filterLists(f.query, d) : []; } catch (err) { mounted.filterError = err instanceof FilterError ? err.message : String(err); }
    const ctx = { projects: tasks.projects, sections: tasks.sections, me: store.user ? store.user.id : 'owner' };
    for (const l of lists) sections.push({ title: lists.length > 1 ? l.title : '', tasks: sortTasks(tasks.open((t) => l.test(t, ctx)), opts.sort === 'manual' ? 'date' : opts.sort) });
  } else if (view === 'l') {
    const own = tasks.open((t) => (t.labels || []).includes(param));
    if (opts.group === 'section') sections.push({ title: '', tasks: sortTasks(own, opts.sort === 'manual' ? 'date' : opts.sort), add: { labels: [param] } });
    else sections.push(...groupTasks(own, opts.group, opts.sort, { labels: [param] }));
  }
  const total = sections.reduce((n, s) => n + s.tasks.length, 0);
  const hasInside = view === 'inbox' ? tasks.projectList().length > 0 : view === 'p' ? tasks.children(param).length > 0 : false;
  const defaults = sections.find((s) => s.add)?.add || {};
  // Collections inside this one, as rows (phones and the iPhone app have no sidebar).
  const kidsHere = view === 'inbox' ? tasks.children(null) : view === 'p' ? tasks.children(param) : [];
  const p = info.project;
  const secHtml = (s, i) => `<section class="tk-sec${s.compact ? ' compact' : ''}${board ? ' tk-column' : ''}" data-sec="${i}">
        ${s.title || (board && i === 0) ? `<h2 class="tk-sec-title${s.overdue ? ' overdue' : ''}">${s.link ? `<a href="#/tasks/p/${esc(s.link)}"><span class="tk-dot" data-c="${esc(tasks.projects.get(s.link)?.color || 'gray')}"></span> ${esc(s.title)}</a>` : `<span>${esc(s.title || (board ? 'No section' : ''))}</span>`}${s.action || ''}${s.sectionId ? `<button type="button" class="icon-btn small" data-act="secmenu" data-section="${esc(s.sectionId)}" aria-label="Section options">${ICONS.dots}</button>` : ''}</h2>` : ''}
        ${s.note ? `<p class="muted small tk-note">${s.note}</p>` : ''}
        <ul class="tk-list"${s.zone ? ` data-zone="${esc(JSON.stringify(s.zone))}"` : ''}>${s.tasks.map((t) => rowHtml(t, { view: s.nested ? 'p' : view, tree: s.tree, drag: !!(s.zone && (s.drag !== false)) })).join('')}</ul>
        ${s.addIn ? `<button type="button" class="tk-addday" data-act="addin" data-defaults="${esc(JSON.stringify(s.add))}">${ICONS.plus} Add task</button>` : ''}
      </section>`;
  const canSection = (view === 'p' || view === 'inbox') && opts.group === 'section';
  el.innerHTML = `<div class="de-panel tk-panel${board ? ' tk-wide' : ''}">
      ${view === 'p' && p ? (() => { const up = p.parent_id && tasks.projects.get(p.parent_id); return `<a class="tk-up" href="#/tasks/${up ? `p/${esc(up.id)}` : 'inbox'}">‹ ${esc(up ? up.name : 'Inbox')}</a>`; })() : ''}
      <header class="tk-head"><h1>${info.icon ? `<span>${info.icon}</span> ` : p ? `<span class="tk-dot big" data-c="${esc(p.color || 'gray')}"></span> ` : ''}${esc(info.title)}</h1>
        <div class="tk-head-tools">
          ${hasInside && !board ? `<button type="button" class="btn ghost small" data-act="nested" aria-pressed="${nestedShown(here)}" title="Show the tasks of the collections inside this one">${nestedShown(here) ? 'Hide sub-collection tasks' : 'Show sub-collection tasks'}</button>` : ''}
          ${view === 'inbox' || view === 'p' ? `<button type="button" class="btn ghost small" data-act="showdone">${showDone ? 'Hide done' : 'Show done'}</button>` : ''}
          ${view !== 'main' ? `<button type="button" class="btn ghost small" data-act="viewmenu" aria-haspopup="menu">View ▾</button>` : ''}
          ${p ? `<button type="button" class="icon-btn small" data-act="projectmenu" aria-label="Collection options">${ICONS.dots}</button>` : ''}
          <button type="button" class="icon-btn small tk-phone-more" data-act="phonemenu" aria-label="View options" aria-haspopup="menu"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg></button>
          ${info.filter ? `<button type="button" class="btn ghost small" data-act="editfilter" data-filter="${esc(info.filter.id)}">Edit filter</button>` : ''}
        </div></header>
      ${quickAddHtml(defaults)}
      ${view === 'main' && store.isOwner && document.documentElement.dataset.shell === 'ios' ? `<a class="tk-inbox-row" href="#/tasks/inbox"><span>📥</span><span>Inbox</span><small>${tasks.counts().inbox || ''}</small><span class="tk-inbox-go">›</span></a>` : ''}
      ${board ? `<div class="tk-board">${sections.map(secHtml).join('')}<section class="tk-column tk-newcol"><button type="button" class="tk-addday" data-act="addsection">${ICONS.plus} Add section</button></section></div>`
        : `${sections.map(secHtml).join('')}${canSection ? `<button type="button" class="tk-addday tk-addsection" data-act="addsection">${ICONS.plus} Add section</button>` : ''}`}
      ${(view === 'inbox' || view === 'p') && !board && kidsHere.length ? `<section class="tk-sec tk-subcols"><h2 class="tk-sec-title"><span>Collections</span></h2><ul class="tk-list">${kidsHere.map((c) => `<li class="tk-item"><a class="tk-subcol" href="#/tasks/p/${esc(c.id)}"><span class="tk-dot" data-c="${esc(c.color || 'gray')}"></span><span>${esc(c.name)}</span><small>${tasks.open((t) => t.project_id === c.id).length || ''}</small></a></li>`).join('')}</ul></section>` : ''}
      ${view === 'f' && info.filter ? `<p class="muted small tk-filter-q"><code>${esc(info.filter.query)}</code>${mounted.filterError ? ` · <span class="tk-bad">${esc(mounted.filterError)}</span>` : ''}</p>` : ''}
      ${!total && view !== 'main' && !board && !tasks.sectionsOf(here).length ? `<div class="tk-empty muted">No tasks here yet. Type one above: try <i>Call the bank tomorrow 10am p1</i>.</div>` : ''}
    </div>`;
  mounted.sections = sections;
  mounted.dirty = false;
  wire(el);
}

// ----- View options: sort, group, list or board (per view, on this device; a collection's board
function wire(el) {
  const form = $('.tk-quick', el);
  const input = $('.tk-quick-input', form);
  const chips = $('.tk-quick-chips', form);
  const defaults = JSON.parse(form.dataset.defaults || '{}');
  input.addEventListener('input', () => { chips.innerHTML = chipsFor(parseQuick(input.value, { projects: tasks.projectList(true) })); });
  input.addEventListener('blur', () => { if (mounted && mounted.dirty) setTimeout(() => { if (document.activeElement !== input) render(); }, 0); });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = quickAdd(input.value, defaults);
    if (!t) return;
    input.value = '';
    chips.innerHTML = '';
    render();
    $('.tk-quick-input', mounted.el).focus();
  });
  el.onclick = (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || e.target.closest('a[href^="http"]')) return;
    const li = btn.closest('.tk-item');
    const id = li && li.dataset.id;
    const act = btn.dataset.act;
    if (act === 'check' && id) completeWithUndo(id);
    if (act === 'open' && id) openTask(id);
    if (act === 'more' && id) taskMenu(btn, id);
    if (act === 'showdone') { mounted.showDone = !mounted.showDone; render(); }
    if (act === 'nested') { const id = mounted.view === 'p' ? mounted.param : null; setNestedShown(id, !nestedShown(id)); render(); }
    if (act === 'reschedule') {
      const d = today();
      for (const t of tasks.open((x) => (x.due || x.deadline) && (x.due || x.deadline) < d)) tasks.update(t.id, { due: d });
      toast('Moved to today');
    }
    if (act === 'addin') {
      const add = JSON.parse(btn.dataset.defaults || '{}');
      const sec = add.section_id && tasks.sections.get(add.section_id);
      const f = h(`<form class="tk-quick inline" autocomplete="off"><input class="tk-quick-input" placeholder="${esc(add.due ? `Task for ${dueLabel(add.due)}` : sec ? `Task in ${sec.name}` : 'New task')}" aria-label="New task"></form>`);
      btn.replaceWith(f);
      const i = $('input', f);
      i.focus();
      f.addEventListener('submit', (ev) => {
        ev.preventDefault();
        if (!quickAdd(i.value, add)) return;
        // Show the new task at once (the list doesn't redraw while a box has the cursor), then
        // open the same box again for the next one.
        const sec = f.closest('[data-sec]')?.dataset.sec;
        render();
        const again = sec != null && $(`[data-sec="${sec}"] [data-act="addin"]`, mounted.el);
        if (again) again.click();
      });
      i.addEventListener('blur', () => { if (!i.value) render(); });
    }
    if (act === 'addsection') {
      promptDialog('New section', { label: 'Name', ok: 'Add section' }).then((name) => { if (name && name.trim()) tasks.addSection(mounted.view === 'p' ? mounted.param : null, name.trim()); });
    }
    if (act === 'secmenu') sectionMenu(btn, btn.dataset.section);
    if (act === 'viewmenu') viewMenu(btn);
    if (act === 'phonemenu') phoneMenu(btn, el);
    if (act === 'editfilter') filterDialog(tasks.filters.get(btn.dataset.filter));
    if (act === 'projectmenu') projectMenu(btn, mounted.param);
  };
  el.onpointerdown = (e) => {
    const grip = e.target.closest('[data-grip]');
    if (grip && e.button === 0) { startDrag(e, grip.closest('.tk-item')); return; }
    // On a touch screen, press and hold a task to pick it up (the handles are hidden there).
    const li = e.pointerType === 'touch' && !e.target.closest('button') && e.target.closest('.tk-item');
    if (li && li.querySelector(':scope > [data-grip]')) holdToDrag(e, li);
  };
  el.onkeydown = (e) => {
    if (e.target.matches('.tk-body') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openTask(e.target.closest('.tk-item').dataset.id); }
  };
}

function sectionMenu(anchor, id) {
  const sec = tasks.sections.get(id);
  if (!sec) return;
  const list = tasks.sectionsOf(sec.project_id);
  const i = list.findIndex((x) => x.id === id);
  const swap = (j) => {
    // Moves the section one place up or down.
    const other = list[j];
    if (!other) return;
    const [a, b] = j < i ? [list[j - 1], other] : [other, list[j + 1]];
    tasks.putSection({ ...sec, pos: posBetween(a ? a.pos : '', b ? b.pos : '') });
  };
  menu(anchor, [
    { label: 'Rename…', icon: '✏️', onClick: async () => { const name = await promptDialog('Rename section', { value: sec.name }); if (name && name.trim()) tasks.putSection({ ...sec, name: name.trim() }); } },
    { label: 'Add section below…', icon: ICONS.plus, onClick: async () => { const name = await promptDialog('New section', { label: 'Name', ok: 'Add section' }); if (name && name.trim()) tasks.addSection(sec.project_id, name.trim(), id); } },
    ...(i > 0 ? [{ label: 'Move up', icon: '↑', onClick: () => swap(i - 1) }] : []),
    ...(i < list.length - 1 ? [{ label: 'Move down', icon: '↓', onClick: () => swap(i + 1) }] : []),
    '-',
    { label: 'Delete section…', icon: ICONS.trash, danger: true, onClick: async () => {
      const n = tasks.list((t) => t.section_id === id).length;
      if (!(await confirmDialog(`Delete "${sec.name}"?`, n ? `Its ${n} task(s) are deleted too. This can't be undone.` : 'This can\'t be undone.', { ok: 'Delete', danger: true }))) return;
      tasks.removeSection(id);
    } },
  ]);
}

function viewMenu(anchor) {
  const { view, param } = mounted;
  const key = viewKey(view, param);
  const o = viewOpts(key);
  const here = view === 'p' ? param : null;
  const canBoard = view === 'p' || view === 'inbox';
  if (view === 'f') {
    menu(anchor, [{ label: 'Sort by', icon: '↕', submenu: () => Object.entries(SORTS).filter(([k]) => k !== 'manual').map(([k, label]) => ({ label, checked: (o.sort === 'manual' ? 'date' : o.sort) === k, onClick: () => { setViewOpts(key, { ...o, sort: k }); render(); } })) }]);
    return;
  }
  menu(anchor, [
    ...(canBoard ? [
      { label: 'List', icon: '☰', checked: !boardShown(here), onClick: () => { setBoard(here, false); render(); } },
      { label: 'Board', icon: '▦', checked: boardShown(here), onClick: () => { setBoard(here, true); setViewOpts(key, { ...o, group: 'section' }); render(); } },
      '-',
    ] : []),
    { label: 'Sort by', icon: '↕', submenu: () => Object.entries(SORTS).filter(([k]) => view !== 'l' || k !== 'manual').map(([k, label]) => ({ label, checked: o.sort === k, onClick: () => { setViewOpts(key, { ...o, sort: k }); render(); } })) },
    { label: 'Group by', icon: '▤', submenu: () => Object.entries(GROUPS).filter(([k]) => view !== 'l' || k !== 'section').map(([k, label]) => ({ label: k === 'section' && view === 'l' ? 'None' : label, checked: o.group === k, onClick: () => { setViewOpts(key, { ...o, group: k }); if (k !== 'section') setBoard(here, false); render(); } })) },
  ]);
}

// On a phone the header buttons fold into one menu, like the view options in phone to-do apps.
function phoneMenu(anchor, el) {
  const items = [...el.querySelectorAll('.tk-head-tools > .btn')].map((b) => ({
    label: b.dataset.act === 'viewmenu' ? 'View, sort and group…' : b.textContent.replace('▾', '').trim(),
    onClick: () => setTimeout(() => (b.dataset.act === 'viewmenu' ? viewMenu(anchor) : b.click())),
  }));
  if (items.length) menu(anchor, items);
}

function holdToDrag(e, li) {
  const x0 = e.clientX, y0 = e.clientY;
  let last = e;
  const stop = () => {
    clearTimeout(timer);
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', stop);
    removeEventListener('pointercancel', stop);
    removeEventListener('scroll', stop, true);
  };
  const move = (ev) => { last = ev; if (Math.abs(ev.clientX - x0) > 8 || Math.abs(ev.clientY - y0) > 8) stop(); };
  const timer = setTimeout(() => {
    stop();
    if (navigator.vibrate) navigator.vibrate(10);
    // The finger lifting after the drag must not also open the task.
    const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    addEventListener('pointerup', () => {
      addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', swallow, true), 400);
    }, { once: true });
    startDrag({ clientX: last.clientX, clientY: last.clientY, preventDefault() {} }, li);
  }, 420);
  addEventListener('pointermove', move);
  addEventListener('pointerup', stop);
  addEventListener('pointercancel', stop);
  addEventListener('scroll', stop, true);
}

// ----- Drag and drop (mouse, pen and touch): grab a task by its handle and drop it into a
// list. Its place, section, collection or day follow where it lands. -----
function startDrag(e, li) {
  if (!li) return;
  e.preventDefault();
  const id = li.dataset.id;
  const rect = li.getBoundingClientRect();
  const offX = e.clientX - rect.left;
  const offY = e.clientY - rect.top;
  const ghost = li.cloneNode(true);
  ghost.classList.add('tk-ghost');
  Object.assign(ghost.style, { width: `${rect.width}px`, left: '0px', top: '0px', transform: `translate(${rect.left}px, ${rect.top}px)` });
  document.body.append(ghost);
  li.classList.add('tk-dragging');
  const kids = [];
  for (let n = li.nextElementSibling; n && Number(n.dataset.depth) > 0; n = n.nextElementSibling) { n.classList.add('tk-dragging'); kids.push(n); }
  const marker = h('<li class="tk-drop-marker" aria-hidden="true"></li>');
  let target = null;
  const move = (ev) => {
    ghost.style.transform = `translate(${ev.clientX - offX}px, ${ev.clientY - offY}px)`;
    const under = document.elementFromPoint(ev.clientX, ev.clientY);
    const ul = under && (under.closest('.tk-list[data-zone]') || under.closest('.tk-sec, .tk-column')?.querySelector('.tk-list[data-zone]'));
    if (!ul) { marker.remove(); target = null; return; }
    const items = [...ul.querySelectorAll(':scope > .tk-item[data-depth="0"]')].filter((x) => x !== li);
    const before = items.find((x) => { const r = x.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; }) || null;
    ul.insertBefore(marker, before);
    target = { ul, before };
    // Scroll near the edges of the window.
    if (ev.clientY < 60) window.scrollBy(0, -12); else if (ev.clientY > innerHeight - 60) window.scrollBy(0, 12);
  };
  const end = (ev) => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', end);
    removeEventListener('pointercancel', end);
    ghost.remove();
    marker.remove();
    li.classList.remove('tk-dragging');
    kids.forEach((k) => k.classList.remove('tk-dragging'));
    if (!target || ev.type === 'pointercancel') return;
    const zone = JSON.parse(target.ul.dataset.zone || '{}');
    const order = [...target.ul.querySelectorAll(':scope > .tk-item[data-depth="0"]')].filter((x) => x !== li).map((x) => tasks.tasks.get(x.dataset.id)).filter(Boolean);
    const at = target.before ? order.findIndex((t) => t.id === target.before.dataset.id) : order.length;
    const prev = order[at - 1];
    const next = order[at];
    let pos = posBetween(prev ? prev.pos : '', next ? next.pos : '');
    if (prev && next && !(prev.pos < next.pos)) pos = posBetween(prev.pos, ''); // lists sorted by date may not be in position order
    const fields = { pos };
    if ('due' in zone) fields.due = zone.due;
    if ('project_id' in zone) fields.project_id = zone.project_id;
    if ('section_id' in zone) fields.section_id = zone.section_id;
    tasks.update(id, fields);
    // Subtasks go along to the same collection and section.
    if ('project_id' in zone || 'section_id' in zone) for (const k of tasks.subtasks(id, true)) tasks.update(k.id, { project_id: fields.project_id ?? k.project_id, section_id: fields.section_id ?? null });
  };
  // Touch: keep the page from scrolling (which would cancel the drag) while a task is held.
  const still = (ev) => ev.preventDefault();
  document.addEventListener('touchmove', still, { passive: false });
  const done = () => { document.removeEventListener('touchmove', still); removeEventListener('pointerup', done); removeEventListener('pointercancel', done); };
  addEventListener('pointerup', done);
  addEventListener('pointercancel', done);
  addEventListener('pointermove', move);
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
}

function projectMenu(anchor, id) {
  const p = tasks.projects.get(id);
  if (!p) return;
  menu(anchor, [
    { label: p.fav ? 'Remove from favourites' : 'Add to favourites', icon: '★', onClick: () => tasks.putProject({ ...p, fav: p.fav ? 0 : 1 }) },
    { label: 'Add section…', icon: '▤', onClick: async () => { const name = await promptDialog('New section', { label: 'Name', ok: 'Add section' }); if (name && name.trim()) tasks.addSection(id, name.trim()); } },
    { label: 'New collection inside…', icon: ICONS.plus, onClick: () => newProject(id) },
    { label: 'Move into', icon: '↳', submenu: () => [{ label: '📥 Inbox (top level)', checked: !p.parent_id, onClick: () => tasks.moveProject(id, null) },
      ...tasks.flatTree().filter(({ p: c }) => !tasks.pathOf(c.id).includes(id)).map(({ p: c, depth }) => ({ label: `${'\u2003'.repeat(depth)}${c.name}`, checked: p.parent_id === c.id, onClick: () => tasks.moveProject(id, c.id) }))] },
    { label: 'Rename…', icon: '✏️', onClick: async () => { const name = await promptDialog('Rename collection', { value: p.name }); if (name && name.trim()) tasks.putProject({ ...p, name: name.trim() }); } },
    { label: 'Colour', icon: '🎨', submenu: () => COLORS.map((c) => ({ label: c[0].toUpperCase() + c.slice(1), icon: `<span class="tk-dot" data-c="${c}"></span>`, checked: p.color === c, onClick: () => tasks.putProject({ ...p, color: c }) })) },
    { label: 'Duplicate', icon: ICONS.copy, onClick: () => { const copy = duplicateCollection(id); if (copy) location.hash = `#/tasks/p/${copy}`; } },
    { label: 'Export as CSV', icon: '⬇', onClick: () => downloadCsv(id) },
    { label: 'Import from CSV…', icon: '⬆', onClick: () => pickCsv(id) },
    { label: p.archived ? 'Unarchive' : 'Archive', icon: '🗄️', onClick: () => { tasks.putProject({ ...p, archived: p.archived ? 0 : 1 }); if (!p.archived) location.hash = '#/tasks/inbox'; } },
    '-',
    { label: 'Delete collection…', icon: ICONS.trash, danger: true, onClick: async () => {
      const below = new Set(tasks.below(id));
      const n = tasks.list((t) => below.has(t.project_id)).length;
      const inside = below.size - 1;
      const what = [inside && `${inside} collection(s) inside it`, n && `${n} task(s)`].filter(Boolean).join(' and ');
      if (!(await confirmDialog(`Delete "${p.name}"?`, what ? `Its ${what} are deleted too. This can't be undone.` : 'This can\'t be undone.', { ok: 'Delete', danger: true }))) return;
      tasks.removeProject(id);
      location.hash = '#/tasks/inbox';
    } },
  ]);
}

// ---------- Templates: duplicate a collection, or move it in and out as CSV ----------
// The Home tab's Tasks card: overdue and today, ticked off in place.
export function homeTasks(el) {
  const draw = () => {
    if (!el.isConnected) { tasks.removeEventListener('change', draw); return; }
    const d = today();
    const list = tasks.open((t) => t.due && t.due <= d && !t.parent_id).sort((a, b) => (a.due + (a.time || '99')).localeCompare(b.due + (b.time || '99')) || (b.priority || 0) - (a.priority || 0));
    el.innerHTML = list.length ? `<ul class="hb-list hb-task-list">${list.slice(0, 12).map((t) => `<li><button type="button" class="tk-check" data-hb-done="${esc(t.id)}" aria-label="Complete"></button><a href="#/tasks" class="hb-task-title">${esc(t.title)}</a>${t.due < d ? '<small class="hb-over">overdue</small>' : t.time ? `<small class="muted">${esc(timeLabel(t.time))}</small>` : ''}</li>`).join('')}</ul>${list.length > 12 ? `<p class="small"><a href="#/tasks">${list.length - 12} more…</a></p>` : ''}`
      : '<p class="muted small">Nothing due today.</p>';
  };
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-hb-done]'); if (b) { e.preventDefault(); completeWithUndo(b.dataset.hbDone); } });
  tasks.addEventListener('change', draw);
  draw();
}
