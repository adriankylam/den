// The tasks, collections, sections and filters on this device, kept in step with the server.
// Every change shows at once and is sent when there is a connection.
import { api, newId, posBetween, kvGet, kvSet, store } from './store.js';
import { toast } from './ui.js';
import { nextDue, today } from './quickadd.js';

export const COLORS = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];

class TaskStore extends EventTarget {
  constructor() {
    super();
    this.tasks = new Map();
    this.projects = new Map();
    this.sections = new Map();
    this.comments = new Map();
    this.filters = new Map();
    this.done = new Map(); // finished-task log (for history and progress)
    this.prefs = null;
    this.since = 0;
    this.outbox = [];
    this.ready = this.load();
    this.timer = 0;
    window.addEventListener('online', () => { this.flush(); this.sync(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.sync(); });
    setInterval(() => { if (!document.hidden) this.sync(); }, 60000);
  }

  async load() {
    const saved = await kvGet('tasks:list');
    if (saved) {
      this.since = saved.since || 0;
      for (const t of saved.tasks || []) this.tasks.set(t.id, t);
      for (const p of saved.projects || []) this.projects.set(p.id, p);
      for (const x of saved.sections || []) this.sections.set(x.id, x);
      for (const x of saved.comments || []) this.comments.set(x.id, x);
      for (const x of saved.filters || []) this.filters.set(x.id, x);
      for (const x of saved.done || []) this.done.set(x.id, x);
      this.prefs = saved.prefs || null;
    }
    this.outbox = (await kvGet('tasks:outbox')) || [];
    this.emit();
    this.sync();
    if (this.outbox.length) this.flush();
  }

  emit() { this.dispatchEvent(new Event('change')); }

  save() {
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => kvSet('tasks:list', { since: this.since, tasks: [...this.tasks.values()], projects: [...this.projects.values()], sections: [...this.sections.values()], comments: [...this.comments.values()], filters: [...this.filters.values()], done: [...this.done.values()], prefs: this.prefs }), 200);
  }

  // A sync unless one ran in the last few seconds (opening a task list, or the iPhone app after
  // its own New task sheet added one on the server).
  syncSoon() { if (Date.now() - (this.lastSync || 0) > 3000) this.sync(); }

  async sync() {
    if (this.syncing || !navigator.onLine) return;
    this.syncing = true;
    this.lastSync = Date.now();
    try {
      const r = await api('GET', `/api/v1/tasks?since=${this.since}`);
      if (r.full) { this.tasks.clear(); this.projects.clear(); this.sections.clear(); this.comments.clear(); this.filters.clear(); this.done.clear(); }
      // Local changes still waiting to be sent win over what the server had.
      const waiting = new Set(this.outbox.map((o) => o.id));
      for (const t of r.tasks) if (!waiting.has(t.id)) this.tasks.set(t.id, t);
      for (const p of r.projects) if (!waiting.has(p.id)) this.projects.set(p.id, p);
      for (const x of r.sections || []) if (!waiting.has(x.id)) this.sections.set(x.id, x);
      for (const x of r.comments || []) if (!waiting.has(x.id)) this.comments.set(x.id, x);
      for (const x of r.filters || []) if (!waiting.has(x.id)) this.filters.set(x.id, x);
      for (const x of r.done || []) if (!waiting.has(x.id)) this.done.set(x.id, x);
      if (r.prefs && !waiting.has('prefs')) this.prefs = r.prefs;
      for (const id of r.gone) { this.tasks.delete(id); this.projects.delete(id); this.sections.delete(id); this.comments.delete(id); this.filters.delete(id); this.done.delete(id); }
      this.since = r.now;
      this.save();
      this.emit();
    } catch { /* offline or signed out: the page list's own sync shows that */ }
    this.syncing = false;
  }

  queue(op) {
    // Keep only the latest change per record.
    this.outbox = this.outbox.filter((o) => !(o.id === op.id && o.kind === op.kind));
    this.outbox.push(op);
    kvSet('tasks:outbox', this.outbox);
    this.save();
    this.emit();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 300);
  }

  async flush() {
    if (this.flushing || !this.outbox.length || !navigator.onLine) return;
    this.flushing = true;
    const batch = this.outbox.slice(0, 200);
    const body = { tasks: [], projects: [], sections: [], comments: [], filters: [], done: [], delete: [], deleteProjects: [], deleteSections: [], deleteComments: [], deleteFilters: [], undone: [] };
    for (const o of batch) {
      if (o.kind === 'task') { const t = this.tasks.get(o.id); if (t) body.tasks.push({ ...t, _restored: o.restored || undefined }); }
      if (o.kind === 'project') { const p = this.projects.get(o.id); if (p) body.projects.push(p); }
      if (o.kind === 'delete') body.delete.push(o.id);
      if (o.kind === 'deleteProject') body.deleteProjects.push(o.id);
      if (o.kind === 'section') { const x = this.sections.get(o.id); if (x) body.sections.push(x); }
      if (o.kind === 'deleteSection') body.deleteSections.push(o.id);
      if (o.kind === 'comment') { const x = this.comments.get(o.id); if (x) body.comments.push(x); }
      if (o.kind === 'deleteComment') body.deleteComments.push(o.id);
      if (o.kind === 'filter') { const x = this.filters.get(o.id); if (x) body.filters.push(x); }
      if (o.kind === 'deleteFilter') body.deleteFilters.push(o.id);
      if (o.kind === 'done') { const x = this.done.get(o.id); if (x) body.done.push(x); }
      if (o.kind === 'undone') body.undone.push(o.id);
      if (o.kind === 'prefs') body.prefs = this.prefs;
    }
    try {
      await api('POST', '/api/v1/tasks/batch', body);
      this.outbox = this.outbox.filter((o) => !batch.includes(o));
      kvSet('tasks:outbox', this.outbox);
    } catch (err) {
      if (err.status === 400 || err.status === 507) {
        // The server won't take these: drop them so the rest can go, and say why.
        this.outbox = this.outbox.filter((o) => !batch.includes(o));
        kvSet('tasks:outbox', this.outbox);
        toast(`A task change wasn't saved: ${err.message}`, { ms: 8000 });
        this.since = 0; // fetch everything again to undo the local copy
      }
    }
    this.flushing = false;
    this.emit();
    if (this.outbox.length && navigator.onLine) setTimeout(() => this.flush(), 2000);
    else this.sync();
  }

  // ----- Changes -----
  put(t, { restored = false } = {}) {
    t.updated_at = Date.now();
    // Where it sits (its collection and the ones above it), kept with the task. The server checks it.
    t.path = t.project_id ? this.pathOf(t.project_id) : [];
    // A section belongs to one collection: moving the task elsewhere takes it out of the section.
    if (t.section_id) { const sec = this.sections.get(t.section_id); if (!sec || (sec.project_id || null) !== (t.project_id || null)) t.section_id = null; }
    // Reminders at the task's time and/or some minutes before, in this device's time zone (sent by
    // the server's reminder clock). No list means one at the time; an empty list means none.
    const at = t.due && t.time && !t.done_at ? new Date(`${t.due}T${t.time}:00`).getTime() : null;
    const mins = Array.isArray(t.reminders) ? t.reminders : [0];
    t.remind_times = at ? mins.map((m) => at - m * 60000).sort((a, b) => a - b) : [];
    t.remind_at = t.remind_times.find((x) => x > Date.now()) ?? t.remind_times[t.remind_times.length - 1] ?? null;
    this.tasks.set(t.id, t);
    this.queue({ kind: 'task', id: t.id, restored });
    return t;
  }

  add(fields) {
    const siblings = this.list((t) => (t.project_id || null) === (fields.project_id || null) && (t.parent_id || null) === (fields.parent_id || null));
    const last = siblings.sort(byPos).pop();
    const t = {
      id: newId(), title: '', notes: '', due: null, time: null, repeat: null, priority: 4, labels: [],
      project_id: null, parent_id: null, page_id: null, done_at: null,
      pos: posBetween(last ? last.pos : '', ''), created_at: Date.now(), ...fields,
    };
    return this.put(t);
  }

  update(id, fields) {
    const t = this.tasks.get(id);
    if (!t) return null;
    return this.put({ ...t, ...fields });
  }

  // Ticking a repeating task moves it to its next date instead. Either way it goes in the log of
  // finished tasks (Undo takes it out again).
  complete(id, done = true) {
    const t = this.tasks.get(id);
    if (!t) return null;
    const log = done ? this.logDone(t) : null;
    if (done && t.repeat && t.due) {
      const next = nextDue(t.due, t.repeat);
      this.update(id, { due: next });
      return { moved: next, before: t, log };
    }
    this.update(id, { done_at: done ? Date.now() : null });
    if (!done) { const last = [...this.done.values()].filter((x) => x.task_id === id).sort((a, b) => b.at - a.at)[0]; if (last) this.unlog(last.id); }
    return { before: t, log };
  }
  logDone(t) {
    const x = { id: newId(), task_id: t.id, title: t.title, project_id: t.project_id || null, at: Date.now() };
    this.done.set(x.id, x);
    this.queue({ kind: 'done', id: x.id });
    return x.id;
  }
  unlog(id) { this.done.delete(id); this.queue({ kind: 'undone', id }); }

  // ----- People (for giving tasks to someone in a shared space) -----
  // The space a task is in (from the server, or its collection's for a task made here).
  spaceOfTask(t) { return t.space_id || (t.project_id && this.projects.get(t.project_id)?.space_id) || store.personal; }
  isShared(spaceId) { const sp = store.spaceInfo(spaceId); return !!sp && sp.kind !== 'personal'; }
  // [{ id, name }] for a shared space, loaded once a few minutes (null until loaded).
  people(spaceId) {
    this.peopleCache = this.peopleCache || new Map();
    const hit = this.peopleCache.get(spaceId);
    if (!hit || Date.now() - hit.at > 300000) {
      if (!hit || !hit.loading) {
        this.peopleCache.set(spaceId, { ...(hit || {}), at: hit ? hit.at : 0, loading: true });
        store.members(spaceId).then((d) => {
          const list = [{ id: 'owner', name: 'Owner of this Dogear' }, ...(d.members || []).map((m) => ({ id: m.userId, name: m.name || m.email, email: m.email }))];
          this.peopleCache.set(spaceId, { at: Date.now(), list });
          this.emit();
        }, () => this.peopleCache.set(spaceId, { at: Date.now(), list: hit ? hit.list : null }));
      }
    }
    return hit ? hit.list || null : null;
  }
  personName(spaceId, userId) {
    if (!userId) return '';
    if (store.user && userId === store.user.id) return 'Me';
    const p = (this.people(spaceId) || []).find((x) => x.id === userId);
    return p ? p.name : 'Someone';
  }

  // ----- Saved filters and goals -----
  filterList() { return [...this.filters.values()].sort(byPos); }
  putFilter(f) { f.updated_at = Date.now(); this.filters.set(f.id, f); this.queue({ kind: 'filter', id: f.id }); return f; }
  addFilter(name, query) { const last = this.filterList().pop(); return this.putFilter({ id: newId(), name, query, color: 'blue', fav: 1, pos: posBetween(last ? last.pos : '', ''), created_at: Date.now() }); }
  removeFilter(id) { this.filters.delete(id); this.queue({ kind: 'deleteFilter', id }); }
  goals() { return { daily: 5, weekly: 25, daysOff: [0, 6], vacation: false, ...(this.prefs || {}) }; }
  setGoals(p) { this.prefs = { ...this.goals(), ...p }; this.queue({ kind: 'prefs', id: 'prefs' }); }

  remove(id) {
    const gone = [id, ...this.subtasks(id, true).map((t) => t.id)];
    for (const c of [...this.comments.values()]) if (gone.includes(c.task_id)) this.comments.delete(c.id);
    const removed = gone.map((x) => this.tasks.get(x)).filter(Boolean);
    for (const x of gone) { this.tasks.delete(x); this.queue({ kind: 'delete', id: x }); }
    return removed;
  }

  restore(list) { for (const t of list) this.put({ ...t }, { restored: true }); }

  putProject(p) { p.updated_at = Date.now(); this.projects.set(p.id, p); this.queue({ kind: 'project', id: p.id }); return p; }

  // A new collection: at the top (under the Inbox) or inside another one.
  addProject(name, parentId = null) {
    const parent = parentId && this.projects.get(parentId);
    const last = this.children(parent ? parent.id : null, true).pop();
    // A top-level collection lives in the space the sidebar is showing; one inside another lives
    // in its parent's space (its tasks follow it there).
    const space = parent ? parent.space_id : store.space;
    return this.putProject({ id: newId(), name, parent_id: parent ? parent.id : null, color: parent ? parent.color : 'blue', icon: null, archived: 0, pos: posBetween(last ? last.pos : '', ''), created_at: Date.now(), ...(space ? { space_id: space } : {}) });
  }

  // Puts a collection inside another (or at the top with null). Its tasks get their new path.
  moveProject(id, parentId) {
    const p = this.projects.get(id);
    if (!p || id === parentId || (parentId && this.pathOf(parentId).includes(id))) return;
    const parent = parentId && this.projects.get(parentId);
    const last = this.children(parentId || null, true).filter((x) => x.id !== id).pop();
    this.putProject({ ...p, parent_id: parentId || null, pos: posBetween(last ? last.pos : '', ''), ...(parent && parent.space_id ? { space_id: parent.space_id } : {}) });
    const below = new Set(this.below(id));
    for (const t of this.list((x) => below.has(x.project_id))) { t.path = this.pathOf(t.project_id); }
  }

  // ----- Comments -----
  commentsOf(taskId) { return [...this.comments.values()].filter((c) => c.task_id === taskId).sort((a, b) => a.created_at - b.created_at); }
  addComment(taskId, body) {
    const c = { id: newId(), task_id: taskId, body, user_id: store.user ? store.user.id : 'owner', author: null, created_at: Date.now(), updated_at: Date.now() };
    this.comments.set(c.id, c);
    this.queue({ kind: 'comment', id: c.id });
    return c;
  }
  removeComment(id) { this.comments.delete(id); this.queue({ kind: 'deleteComment', id }); }

  // ----- Sections (inside a collection, or the Inbox with project_id null) -----
  sectionsOf(projectId) { return [...this.sections.values()].filter((x) => (x.project_id || null) === (projectId || null)).sort(byPos); }
  putSection(x) { x.updated_at = Date.now(); this.sections.set(x.id, x); this.queue({ kind: 'section', id: x.id }); return x; }
  addSection(projectId, name, after = null) {
    const list = this.sectionsOf(projectId);
    const i = after ? list.findIndex((x) => x.id === after) : list.length - 1;
    const prev = list[i];
    const next = list[i + 1];
    return this.putSection({ id: newId(), project_id: projectId || null, name, pos: posBetween(prev ? prev.pos : '', next ? next.pos : ''), created_at: Date.now() });
  }
  removeSection(id) {
    for (const t of this.list((x) => x.section_id === id)) this.tasks.delete(t.id);
    this.sections.delete(id);
    this.queue({ kind: 'deleteSection', id });
  }

  // Deleting a collection deletes the collections inside it, and all their tasks.
  removeProject(id) {
    const below = new Set(this.below(id));
    for (const t of this.list((x) => below.has(x.project_id))) this.tasks.delete(t.id);
    for (const c of below) this.projects.delete(c);
    for (const x of [...this.sections.values()]) if (below.has(x.project_id)) this.sections.delete(x.id);
    this.queue({ kind: 'deleteProject', id });
  }

  // ----- Reading -----
  list(fn) { return [...this.tasks.values()].filter(fn); }
  open(fn = () => true) { return this.list((t) => !t.done_at && fn(t)); }
  subtasks(id, deep = false) {
    const kids = this.list((t) => t.parent_id === id).sort(byPos);
    return deep ? kids.flatMap((k) => [k, ...this.subtasks(k.id, true)]) : kids;
  }
  projectList(all = false) { return [...this.projects.values()].filter((p) => all || !p.archived).sort(byPos); }
  // Collections directly inside `id` (null = the top, under the Inbox).
  children(id, all = false) {
    return this.projectList(all).filter((p) => (p.parent_id && this.projects.has(p.parent_id) ? p.parent_id : null) === (id || null));
  }
  // The collection and every one inside it (ids, nearest first).
  below(id) {
    const out = [id];
    for (let i = 0; i < out.length && out.length < 400; i++) for (const c of this.children(out[i], true)) if (!out.includes(c.id)) out.push(c.id);
    return out;
  }
  // [top, ..., id]
  pathOf(id) {
    const out = [];
    let cur = id;
    while (cur && !out.includes(cur) && out.length < 12) { out.unshift(cur); const p = this.projects.get(cur); cur = p ? p.parent_id : null; }
    return out.filter((x) => this.projects.has(x));
  }
  pathLabel(id, from = null) {
    const ids = this.pathOf(id);
    const start = from ? ids.indexOf(from) + 1 : 0;
    return ids.slice(start).map((x) => this.projects.get(x).name).join(' › ');
  }
  // Every collection as a flat list in tree order, with its depth (for menus and the sidebar).
  flatTree(filter = () => true, id = null, depth = 0, out = []) {
    if (depth > 10) return out;
    for (const p of this.children(id)) {
      if (depth === 0 && !filter(p)) continue;
      out.push({ p, depth });
      this.flatTree(filter, p.id, depth + 1, out);
    }
    return out;
  }
  labels() {
    const n = new Map();
    for (const t of this.open()) for (const l of t.labels || []) n.set(l, (n.get(l) || 0) + 1);
    return [...n.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }
  counts() {
    const d = today();
    return {
      main: this.open((t) => t.due && t.due <= d && !t.parent_id).length,
      today: this.open((t) => t.due && t.due <= d).length,
      inbox: this.open((t) => !t.project_id && !t.parent_id).length,
    };
  }
}

export const byPos = (a, b) => (a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : (a.created_at || 0) - (b.created_at || 0));
export const byDue = (a, b) => (a.due || '9') .localeCompare(b.due || '9') || (a.time || '99').localeCompare(b.time || '99') || a.priority - b.priority || byPos(a, b);

export const tasks = new TaskStore();
// The iPhone app calls this after its own New task sheet adds a task on the server.
window.dogearSyncTasks = () => tasks.sync();
