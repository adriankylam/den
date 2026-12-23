// One task in a list, the quick add box, and how a list is sorted and grouped. Also which task
// page is being shown (mounted), because a row looks different on some of them.
import { store } from './store.js';
import { ICONS, toast } from './ui.js';
import { esc } from '/share/render.js';
import { parseQuick, dueLabel, timeLabel, repeatLabel, today, addDays, parseDay } from './quickadd.js';
import { rainFor } from './rain.js';
import { byPos, byDue, tasks } from './taskstore.js';

export const PRIORITY = { 1: 'Priority 1', 2: 'Priority 2', 3: 'Priority 3', 4: 'No priority' };

export let mounted = null; // { el, view, param }: the task page being shown
export function setMounted(m) { mounted = m; }

// ----- View options: sort, group, list or board (per view, on this device; a collection's board
// choice is saved with the collection so it follows to other devices) -----
export const SORTS = { manual: 'By hand', date: 'Date', priority: 'Priority', name: 'Name', added: 'Date added' };
export const GROUPS = { section: 'Sections', none: 'None', date: 'Date', priority: 'Priority', label: 'Label' };
export function viewKey(view, param) { return view === 'p' || view === 'l' || view === 'f' ? `${view}:${param}` : view; }
export function viewOpts(key) {
  let o = {};
  try { o = JSON.parse(localStorage.getItem(`dogear:tk-view:${key}`) || '{}'); } catch { /* defaults */ }
  return { sort: SORTS[o.sort] ? o.sort : 'manual', group: GROUPS[o.group] ? o.group : 'section' };
}
export function setViewOpts(key, o) { try { localStorage.setItem(`dogear:tk-view:${key}`, JSON.stringify(o)); } catch { /* private mode */ } }
// On a phone (and in the iPhone app) collections open as a list. The board picked for a
// collection on a big screen syncs everywhere, so phones keep their own choice instead.
const PHONE = () => { try { return matchMedia('(max-width: 640px)').matches; } catch { return false; } };
export function boardShown(projectId) {
  try {
    if (PHONE()) return localStorage.getItem(`dogear:tk-board-phone:${projectId || 'inbox'}`) === '1';
    if (projectId) return tasks.projects.get(projectId)?.view === 'board';
    return localStorage.getItem('dogear:tk-board:inbox') === '1';
  } catch { return false; }
}
export function setBoard(projectId, on) {
  try {
    if (PHONE()) { localStorage.setItem(`dogear:tk-board-phone:${projectId || 'inbox'}`, on ? '1' : '0'); return; }
    if (projectId) { const p = tasks.projects.get(projectId); if (p && (p.view === 'board') !== on) tasks.putProject({ ...p, view: on ? 'board' : 'list' }); return; }
    localStorage.setItem('dogear:tk-board:inbox', on ? '1' : '0');
  } catch { /* private mode */ }
}

export function sortTasks(list, sort) {
  const by = {
    manual: byPos,
    date: byDue,
    priority: (a, b) => a.priority - b.priority || byDue(a, b),
    name: (a, b) => String(a.title).localeCompare(String(b.title), undefined, { sensitivity: 'base' }) || byPos(a, b),
    added: (a, b) => (b.created_at || 0) - (a.created_at || 0),
  }[sort] || byPos;
  return [...list].sort(by);
}

export function groupTasks(list, group, sort, add = {}) {
  const d = today();
  const buckets = new Map();
  const put = (key, title, t, order) => { if (!buckets.has(key)) buckets.set(key, { title, order, tasks: [] }); buckets.get(key).tasks.push(t); };
  for (const t of list) {
    if (group === 'none') put('all', '', t, 0);
    else if (group === 'priority') put(`p${t.priority}`, PRIORITY[t.priority], t, t.priority);
    else if (group === 'label') {
      if (!(t.labels || []).length) put('~', 'No label', t, '~');
      for (const l of t.labels || []) put(`@${l}`, `@${l}`, t, l.toLowerCase());
    } else if (group === 'date') {
      if (!t.due) put('~', 'No date', t, '9999');
      else if (t.due < d && !t.done_at) put('0', 'Overdue', t, '0');
      else put(t.due, `${dueLabel(t.due, d)}${t.due > addDays(d, 1) ? '' : ` · ${parseDay(t.due).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}`}`, t, t.due);
    }
  }
  return [...buckets.values()].sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
    .map((b) => ({ title: b.title, tasks: sortTasks(b.tasks, sort), add, overdue: b.title === 'Overdue' }));
}

// Whether a collection's view (or the Inbox's, null) shows the tasks of the collections inside it.
export function nestedShown(id) { try { return localStorage.getItem(`dogear:tk-nested:${id || 'inbox'}`) === '1'; } catch { return false; } }
export function setNestedShown(id, on) { try { localStorage.setItem(`dogear:tk-nested:${id || 'inbox'}`, on ? '1' : '0'); } catch { /* private mode */ } }

export function quickAddHtml(defaults) {
  return `<form class="tk-quick" autocomplete="off" data-defaults="${esc(JSON.stringify(defaults))}">
    <span class="tk-quick-plus">${ICONS.plus}</span>
    <input class="tk-quick-input" placeholder="Add a task: Buy milk tomorrow 5pm #Home @shops p1" aria-label="Add a task" enterkeyhint="done">
    <div class="tk-quick-chips" aria-live="polite"></div>
  </form>`;
}

export function chipsFor(parsed) {
  const out = [];
  if (parsed.due) out.push(`<span class="tk-chip due${parsed.due < today() ? ' overdue' : ''}">${ICONS.calendar}${esc(dueLabel(parsed.due))}${parsed.time ? ` ${esc(timeLabel(parsed.time))}` : ''}</span>`);
  if (parsed.repeat) out.push(`<span class="tk-chip">🔁 ${esc(repeatLabel(parsed.repeat))}</span>`);
  if (parsed.deadline) out.push(`<span class="tk-chip">⚑ ${esc(dueLabel(parsed.deadline))}</span>`);
  if (parsed.duration) out.push(`<span class="tk-chip">⏱ ${esc(durationLabel(parsed.duration))}</span>`);
  if (parsed.reminders) out.push(`<span class="tk-chip">🔔 ${esc(parsed.reminders.map(reminderLabel).join(', '))}</span>`);
  if (parsed.section) out.push(`<span class="tk-chip">/ ${esc(parsed.section)}</span>`);
  if (parsed.person) out.push(`<span class="tk-chip">👤 ${esc(parsed.person)}</span>`);
  if (parsed.project) out.push(`<span class="tk-chip"># ${esc(typeof parsed.project === 'string' ? tasks.projects.get(parsed.project)?.name || '' : `${parsed.project.name} (new)`)}</span>`);
  for (const l of parsed.labels) out.push(`<span class="tk-chip">@${esc(l)}</span>`);
  if (parsed.priority < 4) out.push(`<span class="tk-chip p${parsed.priority}">P${parsed.priority}</span>`);
  return out.join('');
}

// Adds a task from quick-add text. Returns the task or null.
export function quickAdd(text, defaults = {}) {
  const parsed = parseQuick(text, { projects: tasks.projectList(true) });
  if (!parsed.title) return null;
  let project = defaults.project_id || null;
  if (parsed.project) project = typeof parsed.project === 'string' ? parsed.project : tasks.addProject(parsed.project.name).id;
  // "/Name" puts it in that section of its collection (made if it isn't there yet).
  let section = project === (defaults.project_id || null) ? defaults.section_id || null : null;
  if (parsed.section) {
    const want = parsed.section.toLowerCase();
    const hit = tasks.sectionsOf(project).find((x) => x.name.toLowerCase() === want || x.name.toLowerCase().replace(/\s+/g, '') === want.replace(/\s+/g, ''));
    section = (hit || tasks.addSection(project, parsed.section)).id;
  }
  let assignee = defaults.assignee || null;
  let title = parsed.title;
  if (parsed.person) {
    const sp = project ? tasks.projects.get(project)?.space_id : null;
    const want = parsed.person.toLowerCase();
    const hit = sp && tasks.isShared(sp) && (want === 'me' ? { id: store.user ? store.user.id : 'owner' } : (tasks.people(sp) || []).find((x) => x.name.toLowerCase().startsWith(want) || (x.email || '').toLowerCase().startsWith(want)));
    if (hit) assignee = hit.id; else title = `${title} +${parsed.person}`; // not someone here: keep the words
  }
  const t = tasks.add({
    title,
    assignee,
    deadline: parsed.deadline || defaults.deadline || null,
    duration: parsed.duration || null,
    ...(parsed.reminders ? { reminders: parsed.reminders } : {}),
    due: parsed.due || defaults.due || null,
    time: parsed.time,
    repeat: parsed.repeat,
    priority: parsed.priority,
    labels: [...new Set([...(defaults.labels || []), ...parsed.labels])],
    project_id: project,
    section_id: section,
    parent_id: defaults.parent_id || null,
  });
  return t;
}

export function rowHtml(t, { view, tree, depth = 0, drag = false } = {}) {
  const d = today();
  const kids = tasks.subtasks(t.id);
  const openKids = kids.filter((k) => !k.done_at);
  const proj = t.project_id && tasks.projects.get(t.project_id);
  const meta = [];
  if (t.due) meta.push(`<span class="tk-due${t.due < d && !t.done_at ? ' overdue' : t.due === d ? ' today' : ''}">${ICONS.calendar}${esc(dueLabel(t.due, d))}${t.time ? ` ${esc(timeLabel(t.time))}${t.duration ? `–${esc(timeLabel(endTime(t.time, t.duration)))}` : ''}` : ''}</span>`);
  const wet = rainFor(t);
  if (wet) meta.push(`<span class="tk-rain" title="${esc(`${wet.rain}% chance of rain${wet.text ? ` · ${wet.text}` : ''} (BOM model) · outdoor task`)}">☔ ${wet.rain}%</span>`);
  if (t.duration && !t.time) meta.push(`<span title="Takes ${esc(durationLabel(t.duration))}">⏱ ${esc(durationLabel(t.duration))}</span>`);
  if (t.deadline) meta.push(`<span class="tk-deadline${t.deadline < d && !t.done_at ? ' overdue' : t.deadline === d ? ' today' : ''}" title="Deadline">⚑ ${esc(dueLabel(t.deadline, d))}</span>`);
  if (t.time && Array.isArray(t.reminders) && (t.reminders.length > 1 || t.reminders[0] > 0)) meta.push(`<span title="${esc(t.reminders.map(reminderLabel).join(', '))}">🔔${t.reminders.length > 1 ? ` ${t.reminders.length}` : ''}</span>`);
  if (t.assignee) meta.push(`<span class="tk-who" title="Given to ${esc(tasks.personName(tasks.spaceOfTask(t), t.assignee))}">👤 ${esc(tasks.personName(tasks.spaceOfTask(t), t.assignee))}</span>`);
  const nComments = tasks.commentsOf(t.id).length;
  if (nComments) meta.push(`<span title="Comments">💬 ${nComments}</span>`);
  if (t.repeat) meta.push(`<span title="${esc(repeatLabel(t.repeat))}">🔁</span>`);
  if (kids.length) meta.push(`<span>☑ ${kids.length - openKids.length}/${kids.length}</span>`);
  if (t.notes) meta.push('<span title="Has notes">📝</span>');
  for (const l of t.labels || []) meta.push(`<span class="tk-lab">@${esc(l)}</span>`);
  if (proj && view !== 'p') meta.push(`<span class="tk-proj" title="${esc(`Inbox › ${tasks.pathLabel(proj.id)}`)}"><span class="tk-dot" data-c="${esc(proj.color || 'gray')}"></span>${esc(tasks.pathLabel(proj.id))}</span>`);
  else if (!t.project_id && (view === 'main' || view === 'l')) meta.push('<span class="tk-proj">📥 Inbox</span>');
  const row = `<li class="tk-item${t.done_at ? ' done' : ''}" data-id="${esc(t.id)}" data-depth="${depth}" style="--depth:${depth}">
    ${drag && depth === 0 ? `<span class="tk-grip" data-grip title="Drag to move" aria-hidden="true">${ICONS.grip}</span>` : ''}
    <button type="button" class="tk-check p${t.priority}" data-act="check" aria-label="${t.done_at ? 'Mark not done' : 'Complete'}" aria-pressed="${!!t.done_at}">${ICONS.check}</button>
    <div class="tk-body" data-act="open" tabindex="0" role="button">
      <div class="tk-title">${linkify(t.title) || '<span class="muted">Untitled</span>'}</div>
      ${meta.length ? `<div class="tk-meta">${meta.join('')}</div>` : ''}
    </div>
    <button type="button" class="icon-btn small tk-more" data-act="more" aria-label="More">${ICONS.dots}</button>
  </li>`;
  if (!tree || !kids.length || depth > 4) return row;
  const show = kids.filter((k) => mounted.showDone || !k.done_at);
  return row + show.map((k) => rowHtml(k, { view, tree, depth: depth + 1, drag })).join('');
}

function endTime(time, mins) {
  const [hh, mm] = time.split(':').map(Number);
  const m = (hh * 60 + mm + mins) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
export function durationLabel(m) { return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`; }
export function reminderLabel(m) { return m === 0 ? 'At the time' : m % 1440 === 0 ? `${m / 1440} day${m === 1440 ? '' : 's'} before` : m % 60 === 0 ? `${m / 60} h before` : `${m} min before`; }

export function linkify(text) {
  return esc(text).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)"']/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 40)}</a>`);
}

export function completeWithUndo(id) {
  const t = tasks.tasks.get(id);
  if (!t) return;
  if (t.done_at) { tasks.complete(id, false); return; }
  if (navigator.vibrate) navigator.vibrate(10);
  const res = tasks.complete(id, true);
  const msg = res.moved ? `Next: ${dueLabel(res.moved)}` : 'Done';
  toast(msg, { action: 'Undo', onAction: () => { tasks.put({ ...res.before }); if (res.log) tasks.unlog(res.log); }, ms: 5000 });
}
