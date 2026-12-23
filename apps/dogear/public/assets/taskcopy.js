// Duplicates a collection, or moves it in and out as CSV (the format is in taskcsv.js).
import { h, toast } from './ui.js';
import { byPos, tasks } from './taskstore.js';

function collectionRows(id) {
  const rows = [];
  const walk = (list, indent) => {
    for (const t of list) {
      rows.push({ type: 'task', ...t, indent });
      if (indent < 5) walk(tasks.subtasks(t.id).filter((k) => !k.done_at), indent + 1);
    }
  };
  const known = new Set(tasks.sectionsOf(id).map((x) => x.id));
  walk(tasks.list((t) => t.project_id === id && !t.parent_id && !t.done_at && (!t.section_id || !known.has(t.section_id))).sort(byPos), 1);
  for (const sec of tasks.sectionsOf(id)) {
    rows.push({ type: 'section', title: sec.name });
    walk(tasks.list((t) => t.project_id === id && !t.parent_id && !t.done_at && t.section_id === sec.id).sort(byPos), 1);
  }
  return rows;
}

export async function downloadCsv(id) {
  const p = tasks.projects.get(id);
  const { toCsv } = await import('./taskcsv.js');
  const blob = new Blob([toCsv(collectionRows(id))], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(p ? p.name : 'collection').replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'collection'}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// Adds rows (from CSV or a copy) to a collection: sections in order, subtasks under the task above.
function addRows(id, rows) {
  let section = null;
  const stack = [];
  let n = 0;
  for (const r of rows) {
    if (r.type === 'section') { section = tasks.addSection(id, r.title).id; stack.length = 0; continue; }
    const parent = r.indent > 1 ? stack[Math.min(r.indent, stack.length + 1) - 2] : null;
    const t = tasks.add({
      title: r.title, notes: r.notes || '', priority: r.priority || 4, due: r.due || null, time: r.time || null, repeat: r.repeat || null,
      deadline: r.deadline || null, duration: r.duration || null, labels: r.labels || [], project_id: id, section_id: section, parent_id: parent || null,
      ...(Array.isArray(r.reminders) ? { reminders: r.reminders } : {}),
    });
    stack.length = Math.max(0, r.indent - 1);
    stack[r.indent - 1] = t.id;
    n++;
  }
  return n;
}

export function pickCsv(id) {
  const input = h('<input type="file" accept=".csv,text/csv" hidden>');
  document.body.append(input);
  input.onchange = async () => {
    const file = input.files[0];
    input.remove();
    if (!file) return;
    try {
      const { fromCsv } = await import('./taskcsv.js');
      const n = addRows(id, fromCsv(await file.text()));
      toast(`Added ${n} task${n === 1 ? '' : 's'} from ${file.name}`);
    } catch (err) { toast(`Not imported: ${err.message}`, { ms: 8000 }); }
  };
  input.click();
}

// A copy of a collection with its sections and open tasks (dates and all), next to it.
export function duplicateCollection(id) {
  const p = tasks.projects.get(id);
  if (!p) return null;
  const copy = tasks.addProject(`${p.name} (copy)`, p.parent_id || null);
  tasks.putProject({ ...copy, color: p.color, view: p.view, ...(p.space_id ? { space_id: p.space_id } : {}) });
  addRows(copy.id, collectionRows(id));
  toast(`Made ${copy.name}`);
  return copy.id;
}
