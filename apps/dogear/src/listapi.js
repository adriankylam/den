// One to-do list (a collection) for another app, such as Home Assistant: read it, and add,
// change, tick off and delete its items. Reached only at /api/ext/v1/list with a 'list' API key,
// which is made for one collection (src/keys.js): every route here takes the collection from the
// key, never from the request, so the key can't see or touch anything else. Collections inside
// it are not included. Everyone's items show, whoever they are given to.
//
// Made to be polled: a read is the collection's rows only (the tasks_project index), and items
// ticked off more than a day ago are left out.
import { json, error } from '../../../packages/kit/http.js';
import { cleanTask } from './tasks.js';
import { addTask, completeTask, localToMs, kick, HOME_TZ } from './taskapi.js';
import { access } from './roles.js';

const ID = /^[A-Za-z0-9_-]{8,40}$/;
const DONE_FOR = 24 * 3600e3;
const MAX_ITEMS = 500;
const reply = (res, status = 200) => (res.err ? error(...res.err) : json(res, { status }));
async function body(req) { try { const b = await req.json(); return b && typeof b === 'object' ? b : null; } catch { return null; } }
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

const show = (r) => ({
  id: r.id, title: r.title, notes: r.notes || '', due: r.due, time: r.time, repeat: r.repeat, priority: r.priority,
  parent_id: r.parent_id || null, done: !!r.done_at, done_at: r.done_at ? new Date(r.done_at).toISOString() : null,
});

// The key's collection, or an error when it is gone (deleted or archived) or no longer editable.
async function listOf(env, ctx) {
  if (!ctx || !ctx.listId) return { err: error(403, 'wrong_key', 'This needs an API key made for one list') };
  const p = await env.DB.prepare('SELECT id, name, space_id FROM projects WHERE id = ? AND archived = 0').bind(ctx.listId).first();
  const a = await access(env, ctx);
  if (!p || !a.can(p.space_id, 'editor')) return { err: error(404, 'list_gone', 'The list this key was made for is gone. Make a new key in Dogear.') };
  return { list: p, a };
}
async function itemOf(env, list, id) {
  const r = ID.test(String(id)) ? await env.DB.prepare('SELECT * FROM tasks WHERE id = ? AND project_id = ?').bind(id, list.id).first() : null;
  return r || null;
}
const noItem = () => error(404, 'not_found', 'No such item on this list');

export const listApiRoutes = {
  'GET /api/v1/quick/list': async (req, env, ctx) => {
    const { list, err } = await listOf(env, ctx);
    if (err) return err;
    const { results } = await env.DB.prepare(`SELECT id, title, notes, due, time, repeat, priority, parent_id, done_at FROM tasks
      WHERE project_id = ? AND (done_at IS NULL OR done_at > ?) ORDER BY done_at IS NOT NULL, pos LIMIT ${MAX_ITEMS}`).bind(list.id, Date.now() - DONE_FOR).all();
    return json({ list: { id: list.id, name: list.name }, items: results.map(show) });
  },

  // { title, notes, due: 'YYYY-MM-DD', time: 'HH:MM' }. The title is kept as it is written.
  'POST /api/v1/quick/list/items': async (req, env, ctx) => {
    const { list, err } = await listOf(env, ctx);
    if (err) return err;
    const b = await body(req);
    if (!b) return error(400, 'bad_request', 'Send JSON, like { "title": "Milk" }');
    const r = await addTask(env, { title: b.title, notes: b.notes, due: b.due, time: b.time, project: list.id }, { ctx });
    if (r.err) return reply(r);
    return json({ item: show(await itemOf(env, list, r.task.id)) }, { status: 201 });
  },

  // Only the fields sent are changed. done: true ticks it off (a repeating one moves on).
  'PATCH /api/v1/quick/list/items/:id': async (req, env, ctx, { id }) => {
    const { list, err } = await listOf(env, ctx);
    if (err) return err;
    const r = await itemOf(env, list, id);
    if (!r) return noItem();
    const b = await body(req);
    if (!b) return error(400, 'bad_request', 'Send a JSON object');
    const now = Date.now();
    const next = { ...r, labels: parse(r.labels) || [], reminders: parse(r.reminders), remind_times: parse(r.remind_times) };
    for (const k of ['title', 'notes', 'due', 'time']) if (k in b) next[k] = b[k] === '' && k !== 'notes' ? null : b[k];
    if ('title' in b && !String(next.title || '').trim()) return error(400, 'bad_request', 'An item needs a title');
    if (!next.due) { next.time = null; next.repeat = null; }
    const moved = next.due !== r.due || next.time !== r.time;
    if (moved) {
      // Reminders move with the date, as in completeTask.
      next.remind_times = null;
      next.remind_at = null;
    }
    const { row, err: bad } = cleanTask(next, now);
    if (bad) return error(400, 'bad_request', bad);
    if (moved && row.due && row.time && !row.done_at) {
      const at = localToMs(row.due, row.time, HOME_TZ);
      const times = (next.reminders || []).map((m) => at - m * 60000).sort((x, y) => x - y);
      row.remind_times = times.length ? JSON.stringify(times) : null;
      row.remind_at = times.length ? times.find((x) => x > now) ?? times[times.length - 1] : at;
    }
    if (['title', 'notes', 'due', 'time'].some((k) => k in b)) {
      await env.DB.prepare('UPDATE tasks SET title = ?, notes = ?, due = ?, time = ?, repeat = ?, remind_at = ?, remind_times = ?, updated_at = ? WHERE id = ? AND project_id = ?')
        .bind(row.title, row.notes, row.due, row.time, row.repeat, row.remind_at, row.remind_times, now, id, list.id).run();
      if (moved) await kick(env, ctx);
    }
    if (typeof b.done === 'boolean' && b.done !== !!r.done_at) {
      const c = await completeTask(env, id, { ctx, reopen: !b.done, list: list.id });
      if (c.err) return reply(c);
    }
    return json({ item: show(await itemOf(env, list, id)) });
  },

  // Deletes the item and what is under it, like the page does.
  'DELETE /api/v1/quick/list/items/:id': async (req, env, ctx, { id }) => {
    const { list, err } = await listOf(env, ctx);
    if (err) return err;
    const r = await itemOf(env, list, id);
    if (!r) return noItem();
    const t = Date.now();
    const under = `WITH RECURSIVE under(id) AS (SELECT id FROM tasks WHERE id = ? UNION SELECT t.id FROM tasks t JOIN under u ON t.parent_id = u.id)`;
    const { results } = await env.DB.prepare(`${under} SELECT id FROM under LIMIT 500`).bind(id).all();
    const ids = JSON.stringify(results.map((x) => x.id));
    await env.DB.batch([
      env.DB.prepare('INSERT INTO gone (id, at, space_id) SELECT value, ?, ? FROM json_each(?) WHERE true ON CONFLICT(id) DO UPDATE SET at = excluded.at, space_id = excluded.space_id').bind(t, r.space_id, ids),
      env.DB.prepare('DELETE FROM tasks WHERE id IN (SELECT value FROM json_each(?))').bind(ids),
    ]);
    await kick(env, ctx);
    return json({ ok: true });
  },
};
