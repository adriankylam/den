// One task's details and menu, and the quick add dialog (Alt+T).
import { store } from './store.js';
import { $, h, ICONS, toast, menu } from './ui.js';
import { esc } from '/share/render.js';
import { parseQuick, dueLabel, repeatLabel, today, addDays, parseDay } from './quickadd.js';
import { PRIORITY, chipsFor, quickAdd, rowHtml, durationLabel, reminderLabel, linkify, completeWithUndo } from './taskrow.js';
import { tasks } from './taskstore.js';

const REPEATS = ['every day', 'every weekday', 'every week', 'every 2 weeks', 'every month', 'every year'];

const REMINDER_CHOICES = [0, 5, 10, 15, 30, 60, 120, 1440];
const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];

export function taskMenu(anchor, id) {
  const t = tasks.tasks.get(id);
  const d = today();
  menu(anchor, [
    { label: 'Today', icon: '📅', onClick: () => tasks.update(id, { due: d }) },
    { label: 'Tomorrow', icon: '🌅', onClick: () => tasks.update(id, { due: addDays(d, 1) }) },
    { label: 'Next week', icon: '➡️', onClick: () => tasks.update(id, { due: addDays(d, 7 - ((parseDay(d).getDay() + 6) % 7)) }) },
    { label: 'No date', icon: '⊘', onClick: () => tasks.update(id, { due: null, time: null, repeat: null }) },
    '-',
    { label: 'Priority', icon: '🚩', submenu: () => [1, 2, 3, 4].map((n) => ({ label: PRIORITY[n], checked: t.priority === n, onClick: () => tasks.update(id, { priority: n }) })) },
    { label: 'Move to', icon: '#', submenu: () => [{ label: 'Inbox', checked: !t.project_id, onClick: () => moveTask(id, null) },
      ...tasks.flatTree().map(({ p, depth }) => ({ label: `${'\u2003'.repeat(depth)}${p.name}`, checked: t.project_id === p.id, onClick: () => moveTask(id, p.id) }))] },
    { label: 'Add subtask', icon: ICONS.plus, onClick: () => openTask(id, { focusSub: true }) },
    { label: 'Duplicate', icon: ICONS.copy, onClick: () => tasks.add({ ...t, id: undefined, done_at: null, pos: undefined, created_at: Date.now() }) },
    '-',
    { label: 'Delete', icon: ICONS.trash, danger: true, onClick: () => deleteWithUndo(id) },
  ]);
}

// A task and its subtasks go to another collection together.
function moveTask(id, projectId) {
  tasks.update(id, { project_id: projectId });
  for (const k of tasks.subtasks(id, true)) tasks.update(k.id, { project_id: projectId });
}

function deleteWithUndo(id) {
  const removed = tasks.remove(id);
  closeDetail();
  toast(removed.length > 1 ? `Deleted with ${removed.length - 1} subtask(s)` : 'Task deleted', { action: 'Undo', onAction: () => tasks.restore(removed), ms: 6000 });
}

let detail = null;

function closeDetail() {
  if (!detail) return;
  const d = detail;
  detail = null;
  d.save();
  d.el.close();
}

export function openTask(id, { focusSub = false } = {}) {
  const t = tasks.tasks.get(id);
  if (!t) return;
  if (detail) closeDetail();
  const el = h(`<dialog class="de-dialog tk-detail" aria-label="Task">
    <div class="tk-detail-top">
      <button type="button" class="tk-check p${t.priority}" data-act="check" aria-label="Complete">${ICONS.check}</button>
      <textarea class="tk-d-title" rows="1" maxlength="1000" aria-label="Task"></textarea>
      <button type="button" class="icon-btn small" data-act="close" aria-label="Close">${ICONS.close}</button>
    </div>
    <textarea class="tk-d-notes" rows="3" placeholder="Notes" aria-label="Notes"></textarea>
    <div class="tk-d-grid">
      <label>Date<input type="date" class="tk-d-due"></label>
      <label>Time<input type="time" class="tk-d-time"></label>
      <label>Repeat<select class="tk-d-repeat"><option value="">Doesn't repeat</option>${REPEATS.map((r) => `<option value="${r}">${repeatLabel(r)}</option>`).join('')}</select></label>
      <label>Priority<select class="tk-d-priority">${[1, 2, 3, 4].map((n) => `<option value="${n}">${PRIORITY[n]}</option>`).join('')}</select></label>
      <label>Collection<select class="tk-d-project"><option value="">📥 Inbox</option>${tasks.flatTree().map(({ p, depth }) => `<option value="${esc(p.id)}">${'\u00a0\u00a0\u00a0'.repeat(depth)}${esc(p.name)}</option>`).join('')}</select></label>
      <label>Labels<input class="tk-d-labels" placeholder="shops, work"></label>
      <label class="tk-d-whowrap" hidden>Given to<select class="tk-d-who"></select></label>
      <label>Deadline<input type="date" class="tk-d-deadline"></label>
      <label>Takes<select class="tk-d-duration"><option value="">No set time</option>${DURATIONS.map((m) => `<option value="${m}">${durationLabel(m)}</option>`).join('')}</select></label>
    </div>
    <div class="tk-d-remind"><span class="muted small">Reminders</span><span class="tk-d-remind-chips"></span></div>
    <h3 class="tk-d-h">Subtasks</h3>
    <ul class="tk-list tk-d-subs"></ul>
    <form class="tk-quick inline tk-d-addsub" autocomplete="off"><span class="tk-quick-plus">${ICONS.plus}</span><input placeholder="Add a subtask" aria-label="Add a subtask"></form>
    <h3 class="tk-d-h">Comments</h3>
    <ul class="tk-comments"></ul>
    <form class="tk-d-addcomment" autocomplete="off"><textarea rows="2" placeholder="Add a comment" aria-label="Add a comment"></textarea><button class="btn small" type="submit">Comment</button></form>
    <div class="tk-d-foot muted small"><span class="tk-d-when"></span><button type="button" class="btn small danger" data-act="delete">${ICONS.trash} Delete</button></div>
  </dialog>`);
  document.body.append(el);
  const q = (s) => $(s, el);
  const fill = () => {
    const cur = tasks.tasks.get(id);
    if (!cur) { closeDetail(); return; }
    if (document.activeElement !== q('.tk-d-title')) q('.tk-d-title').value = cur.title;
    if (document.activeElement !== q('.tk-d-notes')) q('.tk-d-notes').value = cur.notes || '';
    q('.tk-d-due').value = cur.due || '';
    q('.tk-d-time').value = cur.time || '';
    q('.tk-d-time').disabled = !cur.due;
    const rep = q('.tk-d-repeat');
    if (cur.repeat && !REPEATS.includes(cur.repeat) && !rep.querySelector(`option[value="${cur.repeat}"]`)) rep.append(h(`<option value="${esc(cur.repeat)}">${esc(repeatLabel(cur.repeat))}</option>`));
    rep.value = cur.repeat || '';
    q('.tk-d-priority').value = String(cur.priority);
    q('.tk-d-project').value = cur.project_id || '';
    q('.tk-d-deadline').value = cur.deadline || '';
    const sp = tasks.spaceOfTask(cur);
    const shared = tasks.isShared(sp);
    q('.tk-d-whowrap').hidden = !shared;
    if (shared) {
      const people = tasks.people(sp) || [];
      const me = store.user ? store.user.id : 'owner';
      const opts = [{ id: '', name: 'Nobody' }, ...people.map((x) => ({ ...x, name: x.id === me ? `Me (${x.name})` : x.name }))];
      if (cur.assignee && !opts.some((x) => x.id === cur.assignee)) opts.push({ id: cur.assignee, name: 'Someone' });
      q('.tk-d-who').innerHTML = opts.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
      q('.tk-d-who').value = cur.assignee || '';
    }
    const dur = q('.tk-d-duration');
    if (cur.duration && !dur.querySelector(`option[value="${cur.duration}"]`)) dur.append(h(`<option value="${cur.duration}">${esc(durationLabel(cur.duration))}</option>`));
    dur.value = cur.duration ? String(cur.duration) : '';
    const mins = Array.isArray(cur.reminders) ? cur.reminders : [0];
    q('.tk-d-remind-chips').innerHTML = cur.time
      ? [...new Set([...REMINDER_CHOICES, ...mins])].sort((a, b) => a - b).map((m) => `<button type="button" class="tk-chip tk-remind${mins.includes(m) ? ' on' : ''}" data-act="remind" data-remind="${m}" aria-pressed="${mins.includes(m)}">${esc(reminderLabel(m))}</button>`).join('')
      : '<span class="muted small">Give the task a time to get reminders.</span>';
    const me = store.user ? store.user.id : 'owner';
    const owner = store.isOwner !== false;
    q('.tk-comments').innerHTML = tasks.commentsOf(id).map((c) => `<li data-comment="${esc(c.id)}"><div class="tk-c-head"><b>${esc(c.user_id === me ? 'You' : c.author || 'Someone')}</b> <span class="muted small">${esc(new Date(c.created_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}</span>${c.user_id === me || owner ? `<button type="button" class="icon-btn tiny" data-act="delcomment" aria-label="Delete comment">${ICONS.trash}</button>` : ''}</div><div class="tk-c-body">${linkify(c.body).replace(/\n/g, '<br>')}</div></li>`).join('');
    if (document.activeElement !== q('.tk-d-labels')) q('.tk-d-labels').value = (cur.labels || []).join(', ');
    const top = q('.tk-detail-top .tk-check');
    top.className = `tk-check p${cur.priority}`;
    top.setAttribute('aria-pressed', String(!!cur.done_at));
    el.classList.toggle('done', !!cur.done_at);
    q('.tk-d-subs').innerHTML = tasks.subtasks(id).map((k) => rowHtml(k, { view: 'sub' })).join('');
    q('.tk-d-when').textContent = `Added ${new Date(cur.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}${cur.done_at ? ` · done ${new Date(cur.done_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ''}`;
    autosize(q('.tk-d-title'));
  };
  const save = () => {
    const cur = tasks.tasks.get(id);
    if (!cur) return;
    const title = q('.tk-d-title').value.replace(/\n/g, ' ').trim();
    const notes = q('.tk-d-notes').value;
    const labels = [...new Set(q('.tk-d-labels').value.split(',').map((x) => x.trim().replace(/^@/, '')).filter(Boolean))];
    if (title !== cur.title || notes !== (cur.notes || '') || labels.join(',') !== (cur.labels || []).join(',')) tasks.update(id, { title: title || cur.title, notes, labels });
  };
  detail = { el, id, save, fill };
  const onChange = () => { if (detail && detail.id === id) fill(); };
  tasks.addEventListener('change', onChange);
  el.addEventListener('close', () => { tasks.removeEventListener('change', onChange); save(); el.remove(); if (detail && detail.id === id) detail = null; });
  el.addEventListener('change', (e) => {
    const cur = tasks.tasks.get(id);
    if (!cur) return;
    if (e.target.matches('.tk-d-due')) {
      const due = e.target.value || null;
      tasks.update(id, { due, ...(due ? {} : { time: null, repeat: null }) });
    }
    if (e.target.matches('.tk-d-time')) tasks.update(id, { time: e.target.value || null });
    if (e.target.matches('.tk-d-repeat')) tasks.update(id, { repeat: e.target.value || null, due: cur.due || (e.target.value ? today() : null) });
    if (e.target.matches('.tk-d-priority')) tasks.update(id, { priority: Number(e.target.value) });
    if (e.target.matches('.tk-d-deadline')) tasks.update(id, { deadline: e.target.value || null });
    if (e.target.matches('.tk-d-who')) tasks.update(id, { assignee: e.target.value || null });
    if (e.target.matches('.tk-d-duration')) tasks.update(id, { duration: e.target.value ? Number(e.target.value) : null });
    if (e.target.matches('.tk-d-project')) {
      const project_id = e.target.value || null;
      tasks.update(id, { project_id });
      for (const k of tasks.subtasks(id, true)) tasks.update(k.id, { project_id });
    }
    if (e.target.matches('.tk-d-labels, .tk-d-title, .tk-d-notes')) save();
  });
  q('.tk-d-title').addEventListener('input', (e) => autosize(e.target));
  q('.tk-d-title').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); q('.tk-d-notes').focus(); } });
  q('.tk-d-addcomment').addEventListener('submit', (e) => {
    e.preventDefault();
    const ta = $('textarea', e.target);
    if (ta.value.trim()) { tasks.addComment(id, ta.value.trim()); ta.value = ''; }
  });
  q('.tk-d-addcomment textarea').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); q('.tk-d-addcomment').requestSubmit(); } });
  q('.tk-d-addsub').addEventListener('submit', (e) => {
    e.preventDefault();
    const i = $('input', e.target);
    const cur = tasks.tasks.get(id);
    if (quickAdd(i.value, { parent_id: id, project_id: cur.project_id })) i.value = '';
  });
  el.addEventListener('click', (e) => {
    if (e.target === el) { closeDetail(); return; } // the backdrop
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const sub = btn.closest('.tk-item');
    if (btn.dataset.act === 'close') closeDetail();
    if (btn.dataset.remind != null) {
      const cur = tasks.tasks.get(id);
      const m = Number(btn.dataset.remind);
      const now = Array.isArray(cur.reminders) ? cur.reminders : [0];
      const next = now.includes(m) ? now.filter((x) => x !== m) : [...now, m].sort((a, b) => a - b).slice(-5);
      tasks.update(id, { reminders: next });
    }
    if (btn.dataset.act === 'delcomment') { const li = btn.closest('[data-comment]'); if (li) tasks.removeComment(li.dataset.comment); }
    if (btn.dataset.act === 'delete' && !sub) deleteWithUndo(id);
    if (btn.dataset.act === 'check') completeWithUndo(sub ? sub.dataset.id : id);
    if (btn.dataset.act === 'open' && sub) openTask(sub.dataset.id);
    if (btn.dataset.act === 'more' && sub) taskMenu(btn, sub.dataset.id);
  });
  fill();
  el.showModal();
  autosize(q('.tk-d-title'));
  if (focusSub) $('input', q('.tk-d-addsub')).focus();
  else q('.tk-d-title').focus();
}

function autosize(t) { if (!t.isConnected || !t.offsetParent) return; t.style.height = 'auto'; t.style.height = `${Math.max(28, t.scrollHeight)}px`; }

// Alt+T from anywhere: a small quick-add box.
export function quickAddDialog(defaults = {}) {
  const el = h(`<dialog class="de-dialog tk-quickdlg" aria-label="Add a task"><form class="tk-quick" autocomplete="off">
    <span class="tk-quick-plus">${ICONS.plus}</span><input class="tk-quick-input" placeholder="Buy milk tomorrow 5pm #Home @shops p1" aria-label="Add a task" enterkeyhint="done">
    <div class="tk-quick-chips"></div></form><p class="muted small">Enter adds it. Dates, times, <b>#project</b>, <b>@label</b>, <b>p1</b> to <b>p4</b> and <b>every week</b> are read from the text.</p></dialog>`);
  document.body.append(el);
  const input = $('input', el);
  const chips = $('.tk-quick-chips', el);
  input.addEventListener('input', () => { chips.innerHTML = chipsFor(parseQuick(input.value, { projects: tasks.projectList(true) })); });
  $('form', el).addEventListener('submit', (e) => {
    e.preventDefault();
    const t = quickAdd(input.value, defaults);
    if (!t) return;
    el.close();
    toast(`Added to ${t.project_id ? tasks.pathLabel(t.project_id) || 'a collection' : 'Inbox'}${t.due ? `, ${dueLabel(t.due)}` : ''}`, { action: 'Open', onAction: () => openTask(t.id) });
  });
  el.addEventListener('click', (e) => { if (e.target === el) el.close(); });
  el.addEventListener('close', () => el.remove());
  el.showModal();
  input.focus();
}
