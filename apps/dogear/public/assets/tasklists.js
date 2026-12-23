// The smaller task pages: saved filters, Done, Progress and archived collections.
import { store } from './store.js';
import { $, h, ICONS, toast, confirmDialog } from './ui.js';
import { esc } from '/share/render.js';
import { filterLists } from './taskfilter.js';
import { progressStats, dayOf } from './taskstats.js';
import { dueLabel, today, addDays, parseDay } from './quickadd.js';
import { COLORS, tasks } from './taskstore.js';
import { mounted } from './taskrow.js';
import { openTask } from './taskdetail.js';

// ---------- Saved filters ----------
const FILTER_EXAMPLES = [
  ['Due soon, important', '(today | overdue | tomorrow) & (p1 | p2)'],
  ['Waiting on others', '@waiting'],
  ['This week at work', 'next 7 days & ##Work'],
  ['No date yet', 'no date & !subtask'],
  ['Deadlines coming', 'deadline & !deadline after: next week'],
];

export function renderFilters(el) {
  const list = tasks.filterList();
  el.innerHTML = `<div class="de-panel tk-panel">
    <header class="tk-head"><h1><span>⧩</span> Filters</h1><div class="tk-head-tools"><button type="button" class="btn primary small" data-act="newfilter">${ICONS.plus} New filter</button></div></header>
    <ul class="tk-filters">${list.map((f) => `<li><a href="#/tasks/f/${esc(f.id)}"><span class="tk-dot" data-c="${esc(f.color || 'blue')}"></span><b>${esc(f.name)}</b> <code class="muted small">${esc(f.query)}</code></a>
      <span class="muted small">${countFor(f)}</span>
      <button type="button" class="icon-btn small" data-act="favfilter" data-filter="${esc(f.id)}" aria-pressed="${!!f.fav}" title="${f.fav ? 'Remove from the sidebar' : 'Show in the sidebar'}">${f.fav ? '★' : '☆'}</button>
      <button type="button" class="icon-btn small" data-act="editfilter" data-filter="${esc(f.id)}" aria-label="Edit">✏️</button></li>`).join('') || '<li class="muted">No filters yet. Make one, or start from an example below.</li>'}</ul>
    <h2 class="tk-sec-title"><span>Examples</span></h2>
    <ul class="tk-filters">${FILTER_EXAMPLES.map(([n, q]) => `<li><span><b>${esc(n)}</b> <code class="muted small">${esc(q)}</code></span><button type="button" class="btn ghost small" data-act="usefilter" data-name="${esc(n)}" data-query="${esc(q)}">Use</button></li>`).join('')}</ul>
    <h2 class="tk-sec-title"><span>How to write one</span></h2>
    <div class="muted small tk-filter-help">
      <p><code>today</code> <code>tomorrow</code> <code>overdue</code> <code>no date</code> <code>next 7 days</code> <code>due before: fri</code> <code>due after: today</code> <code>date: 24 dec</code></p>
      <p><code>p1</code> to <code>p4</code> · <code>@label</code> (<code>@work*</code> for any starting with work) · <code>no labels</code> · <code>#Collection</code> · <code>##Collection</code> (and the ones inside it) · <code>#Inbox</code> · <code>/Section</code></p>
      <p><code>deadline</code> · <code>deadline before: next week</code> · <code>recurring</code> · <code>subtask</code> · <code>no time</code> · <code>search: invoice</code> · <code>assigned to: me</code> · <code>unassigned</code></p>
      <p>Join with <code>&amp;</code> (and), <code>|</code> (or), <code>!</code> (not) and brackets. A comma shows separate lists: <code>today, @waiting</code>.</p>
    </div></div>`;
  el.onclick = (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const f = b.dataset.filter && tasks.filters.get(b.dataset.filter);
    if (b.dataset.act === 'newfilter') filterDialog(null);
    if (b.dataset.act === 'editfilter') filterDialog(f);
    if (b.dataset.act === 'favfilter' && f) tasks.putFilter({ ...f, fav: f.fav ? 0 : 1 });
    if (b.dataset.act === 'usefilter') filterDialog(null, { name: b.dataset.name, query: b.dataset.query });
  };
}

function countFor(f) {
  try {
    const ctx = { projects: tasks.projects, sections: tasks.sections, me: store.user ? store.user.id : 'owner' };
    const lists = filterLists(f.query);
    const n = tasks.open((t) => lists.some((l) => l.test(t, ctx))).length;
    return `${n} task${n === 1 ? '' : 's'}`;
  } catch { return 'needs fixing'; }
}

export function filterDialog(f, preset = {}) {
  const d = h(`<dialog class="de-dialog tk-filterdlg"><form method="dialog">
    <h2>${f ? 'Edit filter' : 'New filter'}</h2>
    <label class="field">Name<input name="name" required maxlength="120"></label>
    <label class="field">Query<input name="query" required maxlength="500" placeholder="today | overdue" spellcheck="false" autocomplete="off"></label>
    <p class="small tk-filter-check muted"></p>
    <label class="field">Colour<select name="color">${COLORS.map((c) => `<option value="${c}">${c[0].toUpperCase() + c.slice(1)}</option>`).join('')}</select></label>
    <label class="de-check"><input type="checkbox" name="fav"> Show in the sidebar</label>
    <div class="de-dialog-actions">${f ? `<button type="button" class="btn danger" data-del>Delete</button>` : ''}<span style="flex:1"></span><button class="btn" value="cancel">Cancel</button><button class="btn primary" value="ok">${f ? 'Save' : 'Make filter'}</button></div>
  </form></dialog>`);
  document.body.append(d);
  const form = $('form', d);
  form.name.value = f ? f.name : preset.name || '';
  form.query.value = f ? f.query : preset.query || '';
  form.color.value = f ? f.color || 'blue' : 'blue';
  form.fav.checked = f ? !!f.fav : true;
  const check = () => {
    const out = $('.tk-filter-check', d);
    try {
      const ctx = { projects: tasks.projects, sections: tasks.sections, me: store.user ? store.user.id : 'owner' };
      const lists = filterLists(form.query.value);
      const n = tasks.open((t) => lists.some((l) => l.test(t, ctx))).length;
      out.textContent = `Matches ${n} open task${n === 1 ? '' : 's'}${lists.length > 1 ? ` in ${lists.length} lists` : ''}.`;
      out.classList.remove('tk-bad');
      return true;
    } catch (err) { out.textContent = form.query.value.trim() ? err.message : ''; out.classList.add('tk-bad'); return false; }
  };
  form.query.addEventListener('input', check);
  check();
  d.addEventListener('close', () => {
    if (d.returnValue === 'ok' && form.name.value.trim() && check()) {
      const fields = { name: form.name.value.trim(), query: form.query.value.trim(), color: form.color.value, fav: form.fav.checked ? 1 : 0 };
      const saved = f ? tasks.putFilter({ ...f, ...fields }) : tasks.addFilter(fields.name, fields.query);
      if (!f) tasks.putFilter({ ...saved, ...fields });
      location.hash = `#/tasks/f/${saved.id}`;
    }
    d.remove();
  });
  const del = $('[data-del]', d);
  if (del) del.onclick = async () => { d.close(); if (await confirmDialog(`Delete "${f.name}"?`, 'Only the filter goes; no tasks are touched.', { ok: 'Delete', danger: true })) { tasks.removeFilter(f.id); location.hash = '#/tasks/filters'; } };
  d.showModal();
  form.name.focus();
}

// ---------- Done (history of finished tasks) ----------
export function renderDone(el, render) {
  const days = mounted.doneDays || 14;
  const from = addDays(today(), -(days - 1));
  const log = [...tasks.done.values()].filter((x) => dayOf(x.at) >= from).sort((a, b) => b.at - a.at);
  const byDay = new Map();
  for (const x of log) { const k = dayOf(x.at); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(x); }
  el.innerHTML = `<div class="de-panel tk-panel">
    <header class="tk-head"><h1><span>✓</span> Done</h1><div class="tk-head-tools"><a class="btn ghost small" href="#/tasks/progress">📈 Progress</a></div></header>
    ${[...byDay.entries()].map(([day, list]) => `<section class="tk-sec"><h2 class="tk-sec-title"><span>${esc(dueLabel(day))}${day >= addDays(today(), -1) ? ` · ${esc(parseDay(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' }))}` : ''}</span><span class="muted small">${list.length}</span></h2>
      <ul class="tk-list">${list.map((x) => { const p = x.project_id && tasks.projects.get(x.project_id); const live = tasks.tasks.get(x.task_id); return `<li class="tk-item done tk-doneitem"><span class="tk-check checked" aria-hidden="true">${ICONS.check}</span><div class="tk-body"${live ? ` data-open="${esc(live.id)}" role="button" tabindex="0"` : ''}><div class="tk-title">${esc(x.title || 'Untitled')}</div><div class="tk-meta"><span>${esc(new Date(x.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))}</span><span class="tk-proj">${p ? `<span class="tk-dot" data-c="${esc(p.color || 'gray')}"></span>${esc(tasks.pathLabel(p.id))}` : '📥 Inbox'}</span>${live && live.repeat ? '<span>🔁</span>' : ''}</div></div></li>`; }).join('')}</ul></section>`).join('') || '<div class="tk-empty muted">Nothing finished in this time yet.</div>'}
    ${days < 400 ? `<p><button type="button" class="btn ghost" data-act="more">Show ${days < 30 ? '30 days' : days < 90 ? '90 days' : 'the past year'}</button></p>` : ''}
  </div>`;
  el.onclick = (e) => {
    if (e.target.closest('[data-act="more"]')) { mounted.doneDays = days < 30 ? 30 : days < 90 ? 90 : 400; render(); return; }
    const o = e.target.closest('[data-open]');
    if (o) openTask(o.dataset.open);
  };
}

// ---------- Progress: goals, streaks and charts (numbers worked out in taskstats.js) ----------
function bars(items, goal, label) {
  const max = Math.max(goal || 0, ...items.map((x) => x.n), 1);
  return `<div class="tk-bars" role="img" aria-label="${esc(label)}">
    ${goal ? `<div class="tk-goal-line" style="bottom:${(goal / max) * 100}%" title="Goal ${goal}"><span>Goal ${goal}</span></div>` : ''}
    ${items.map((x) => `<div class="tk-bar-col" title="${esc(x.title)}: ${x.n}"><div class="tk-bar${goal && x.n >= goal ? ' met' : ''}${x.off ? ' off' : ''}" style="height:${(x.n / max) * 100}%"></div><span class="tk-bar-x">${esc(x.short)}</span></div>`).join('')}
  </div>
  <table class="sr-only"><caption>${esc(label)}</caption>${items.map((x) => `<tr><th>${esc(x.title)}</th><td>${x.n}</td></tr>`).join('')}</table>`;
}

export function renderProgress(el) {
  const g = tasks.goals();
  const st = progressStats([...tasks.done.values()], g);
  const fmt = (day, o) => parseDay(day).toLocaleDateString(undefined, o);
  const top = new Map();
  const since = Date.now() - 30 * 86400e3;
  for (const x of tasks.done.values()) if (x.at >= since) { const k = x.project_id || ''; top.set(k, (top.get(k) || 0) + 1); }
  const topList = [...top.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  el.innerHTML = `<div class="de-panel tk-panel">
    <header class="tk-head"><h1><span>📈</span> Progress</h1><div class="tk-head-tools"><a class="btn ghost small" href="#/tasks/done">✓ Done</a></div></header>
    <div class="tk-stats">
      <div class="tk-stat"><span class="tk-stat-n">${st.today}<small>/${g.daily}</small></span><span class="muted small">Today${st.today >= g.daily && g.daily ? ' · goal met 🎉' : ''}</span></div>
      <div class="tk-stat"><span class="tk-stat-n">${st.week}<small>/${g.weekly}</small></span><span class="muted small">This week${st.week >= g.weekly && g.weekly ? ' · goal met 🎉' : ''}</span></div>
      <div class="tk-stat"><span class="tk-stat-n">${st.streak == null ? '⏸' : st.streak}</span><span class="muted small">${st.streak == null ? 'Streak paused (time off)' : `Day streak · best ${st.longest}`}</span></div>
      <div class="tk-stat"><span class="tk-stat-n">${st.weekStreak}</span><span class="muted small">Week streak</span></div>
    </div>
    <h2 class="tk-sec-title"><span>Last 14 days</span></h2>
    ${bars(st.days.map((x) => ({ n: x.n, off: x.off, title: fmt(x.day, { weekday: 'long', day: 'numeric', month: 'short' }), short: fmt(x.day, { weekday: 'narrow' }) })), g.daily, 'Tasks finished each day, last 14 days')}
    <h2 class="tk-sec-title"><span>Last 8 weeks</span></h2>
    ${bars(st.weeks.map((x) => ({ n: x.n, title: `Week of ${fmt(x.start, { day: 'numeric', month: 'short' })}`, short: fmt(x.start, { day: 'numeric', month: 'numeric' }) })), g.weekly, 'Tasks finished each week, last 8 weeks')}
    ${topList.length ? `<h2 class="tk-sec-title"><span>Where they were, last 30 days</span></h2><ul class="tk-top">${topList.map(([id, n]) => { const p = id && tasks.projects.get(id); return `<li><span>${p ? `<span class="tk-dot" data-c="${esc(p.color || 'gray')}"></span>${esc(tasks.pathLabel(p.id))}` : id ? 'A collection that is gone' : '📥 Inbox'}</span><b>${n}</b></li>`; }).join('')}</ul>` : ''}
    <h2 class="tk-sec-title"><span>Goals</span></h2>
    <form class="tk-goals">
      <label>Tasks a day<input type="number" name="daily" min="0" max="100" value="${g.daily}"></label>
      <label>Tasks a week<input type="number" name="weekly" min="0" max="500" value="${g.weekly}"></label>
      <fieldset><legend class="small muted">Days off (they don't break a streak)</legend>${[1, 2, 3, 4, 5, 6, 0].map((i) => `<label class="de-check"><input type="checkbox" name="off" value="${i}"${g.daysOff.includes(i) ? ' checked' : ''}> ${days[i]}</label>`).join('')}</fieldset>
      <label class="de-check"><input type="checkbox" name="vacation"${g.vacation ? ' checked' : ''}> Time off (pause the streak)</label>
    </form>
    <p class="muted small">${st.total.toLocaleString()} tasks finished in the past year.</p>
  </div>`;
  el.onclick = null;
  $('.tk-goals', el).addEventListener('change', (e) => {
    const f = e.currentTarget;
    tasks.setGoals({ daily: Number(f.daily.value) || 0, weekly: Number(f.weekly.value) || 0, daysOff: [...f.querySelectorAll('[name=off]:checked')].map((x) => Number(x.value)), vacation: f.vacation.checked });
  });
}

// ---------- Archived collections ----------
export function renderArchived(el) {
  const list = tasks.projectList(true).filter((p) => p.archived);
  el.innerHTML = `<div class="de-panel tk-panel">
    <header class="tk-head"><h1><span>🗄️</span> Archived collections</h1></header>
    <ul class="tk-filters">${list.map((p) => `<li><a href="#/tasks/p/${esc(p.id)}"><span class="tk-dot" data-c="${esc(p.color || 'gray')}"></span><b>${esc(tasks.pathLabel(p.id))}</b></a>
      <span class="muted small">${tasks.list((t) => t.project_id === p.id && !t.done_at).length} open</span>
      <button type="button" class="btn ghost small" data-act="unarchive" data-id="${esc(p.id)}">Unarchive</button></li>`).join('') || '<li class="muted">Nothing archived.</li>'}</ul></div>`;
  el.onclick = (e) => {
    const b = e.target.closest('[data-act="unarchive"]');
    if (!b) return;
    const p = tasks.projects.get(b.dataset.id);
    if (p) { tasks.putProject({ ...p, archived: 0 }); toast(`${p.name} is back`); }
  };
}
