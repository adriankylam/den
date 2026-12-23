// Pages as every screen uses them: finding, naming and making them, templates and file uploads.
import { store, api, newId, posBetween } from './store.js';
import { toast } from './ui.js';
import { defaultSchema, schemaOf } from './dbview.js';
import { starterBlocks } from './templates.js';
import { openSet, saveOpen, recent, openPage } from './shell.js';

export const lookup = (id) => store.get(id) || null;
export const titleOf = (p) => (p && p.title) || (p && p.kind === 'db' ? 'Untitled database' : 'Untitled');
export const iconOf = (p) => (p && p.icon) || (p && p.kind === 'db' ? '▤' : '📄');
export const isRow = (p) => store.isRow(p);
export function pathOf(p) { return store.ancestors(p.id).map(titleOf).join(' / '); }

// Title search over the page list on this device (no server reads).
export function findPages(q, limit = 10, { rows = true } = {}) {
  q = (q || '').trim().toLowerCase();
  const out = [];
  for (const p of store.pages.values()) {
    if (p.trashed_at || (p.template && !q)) continue;
    if (!rows && isRow(p)) continue;
    const t = titleOf(p).toLowerCase();
    let score = -1;
    if (!q) score = 1;
    else if (t === q) score = 100;
    else if (t.startsWith(q)) score = 50;
    else if (t.includes(q)) score = 20;
    else if (q.split(/\s+/).every((w) => t.includes(w))) score = 10;
    if (score < 0) continue;
    const r = recent.indexOf(p.id);
    if (r >= 0) score += 5 - r / 4;
    out.push({ p, score });
  }
  return out.sort((a, b) => b.score - a.score || b.p.updated_at - a.p.updated_at).slice(0, limit).map((x) => ({ ...x.p, path: pathOf(x.p) }));
}

export function newPage({ parent = null, kind = 'page', title = '', content, schema, icon, open = true, template = false } = {}) {
  const fields = { parent_id: parent, kind, title, icon: icon || null, template };
  if (content) fields.content = content;
  if (kind === 'db') fields.schema = schema || defaultSchema();
  const p = store.create(fields);
  if (parent) { openSet.add(parent); saveOpen(); }
  if (open) openPage(p.id, { focusTitle: !title });
  return p;
}

export async function uploadFile(file, pageId) {
  if (file.size > 20 * 1024 * 1024) throw new Error('Files can be up to 20 MB');
  const data = await api('POST', `/api/v1/files?page=${encodeURIComponent(pageId)}&name=${encodeURIComponent(file.name || 'file')}`, file, { raw: true, headers: { 'content-type': file.type || 'application/octet-stream' } });
  return data.file;
}
export const fileUrl = (key) => `/api/v1/files/${encodeURIComponent(key)}`;

export function useStarter(s, parent = null) {
  if (s.kind === 'db') {
    const db = newPage({ parent, kind: 'db', title: s.title, icon: s.icon, schema: s.schema(), open: false });
    const rows = s.rows ? s.rows(db.schema) : [];
    if (rows.length) store.createMany(rows.map((r, i) => ({ parent_id: db.id, pos: posBetween('', '') + i, ...r })));
    openPage(db.id);
    return db;
  }
  return newPage({ parent, title: s.title, icon: s.icon, content: starterBlocks(s) });
}

export async function fromTemplate(t, parent = null) {
  let content = [];
  try { content = (await store.content(t.id)).content; } catch { toast('That template is not available offline'); return; }
  const fresh = content.map((b) => ({ ...b, id: newId().slice(0, 10) }));
  const title = t.title && /\{date\}/i.test(t.title) ? t.title.replace(/\{date\}/ig, new Date().toLocaleDateString()) : t.title;
  if (t.kind === 'db') return newPage({ parent, kind: 'db', title, icon: t.icon, schema: schemaOf(t) });
  return newPage({ parent, title, icon: t.icon, content: fresh });
}
