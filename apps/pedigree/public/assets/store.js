// Talking to the Worker, and the browser's own copy of each tree (IndexedDB), kept in step by
// "changed since" syncs. The copy only ever holds what this person may see: the server sends
// nothing else.

import { Tree } from './gedcom.js';

const listeners = new Set();
export const on = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = (what, data) => { for (const fn of listeners) { try { fn(what, data); } catch (err) { console.error(err); } } };

// The iPhone app's web view sets this so /api/v1 goes through the device token instead.
const BASE = window.PEDIGREE_API || '/api/v1';

export class ApiError extends Error {
  constructor(status, data) { super((data && data.error) || `HTTP ${status}`); this.status = status; this.code = data && data.code; this.data = data; }
}

export async function api(method, path, body, { raw = false, headers = {} } = {}) {
  const init = { method, headers: { 'x-pedigree': '1', ...headers }, credentials: 'same-origin' };
  if (body !== undefined) {
    if (body instanceof Blob || body instanceof ArrayBuffer || body instanceof Uint8Array) init.body = body;
    else { init.body = JSON.stringify(body); init.headers['content-type'] = 'application/json'; }
  }
  let res;
  try { res = await fetch(BASE + path, init); } catch (err) { emit('offline', true); throw new ApiError(0, { error: 'You\'re offline', code: 'offline' }); }
  emit('offline', false);
  if (res.redirected || (res.type === 'opaqueredirect')) { emit('signin'); throw new ApiError(401, { error: 'Sign in again', code: 'signin' }); }
  if (raw) return res;
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401) emit('signin', data);
    if (!data && res.status === 401) emit('signin');
    throw new ApiError(res.status, data);
  }
  if (!type.includes('json')) { emit('signin'); throw new ApiError(401, { error: 'Sign in again', code: 'signin' }); }
  return data;
}

export const mediaUrl = (tree, xref, { n = 0, thumb = false, v = '' } = {}) => `${BASE}/trees/${tree}/media/${encodeURIComponent(xref)}?n=${n}${thumb ? '&thumb=1' : ''}${v ? `&v=${v}` : ''}`;

// ---------- IndexedDB ----------
let dbp = null;
function idb() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open('pedigree', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('trees'); req.result.createObjectStore('kv'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
async function idbGet(store, key) {
  try {
    const db = await idb();
    return await new Promise((resolve, reject) => { const r = db.transaction(store).objectStore(store).get(key); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  } catch { return undefined; }
}
async function idbPut(store, key, value) {
  try {
    const db = await idb();
    await new Promise((resolve, reject) => { const t = db.transaction(store, 'readwrite'); t.objectStore(store).put(value, key); t.oncomplete = resolve; t.onerror = () => reject(t.error); });
  } catch (err) { console.warn('could not keep the offline copy', err); }
}
export async function forgetAll() {
  try { const db = await idb(); for (const s of ['trees', 'kv']) await new Promise((r) => { const t = db.transaction(s, 'readwrite'); t.objectStore(s).clear(); t.oncomplete = r; t.onerror = r; }); } catch { /* nothing kept */ }
}
export const kvGet = (k) => idbGet('kv', k);
export const kvPut = (k, v) => idbPut('kv', k, v);

// ---------- One open tree ----------
export const state = { me: null, treeId: null, info: null, tree: null, rev: 0, epoch: 0, vh: '', syncing: false, pending: 0, loaded: false };

// Who is signed in and their trees. Kept on the device too, because without it the kept trees
// can't be opened offline. Only a missing connection uses the kept one: any answer from the
// server (signed out, no longer invited) wins, and "not invited" also drops it.
export async function loadMe() {
  try {
    state.me = await api('GET', '/me');
    await kvPut('me', state.me);
  } catch (err) {
    if (err.code === 'not_invited') await kvPut('me', null);
    const kept = err.code === 'offline' ? state.me || await kvGet('me') : null;
    if (!kept) throw err;
    state.me = kept;
  }
  emit('me', state.me);
  return state.me;
}

function keyFor(id) { return `${id}:${state.me ? state.me.email : ''}`; }

async function save() {
  const recs = [];
  for (const r of state.tree.recs.values()) recs.push({ xref: r.xref, type: r.type, rev: r.rev, gedcom: r.gedcom, stub: r.stub || 0 });
  await idbPut('trees', keyFor(state.treeId), { rev: state.rev, epoch: state.epoch, vh: state.vh, recs, at: Date.now() });
}

export async function openTree(id) {
  if (state.treeId === id && state.tree) return state.tree;
  state.treeId = id;
  state.info = state.me ? state.me.trees.find((t) => t.id === id) || null : null;
  state.loaded = false;
  const kept = await idbGet('trees', keyFor(id));
  if (kept && kept.recs) {
    state.tree = new Tree(kept.recs);
    state.rev = kept.rev; state.epoch = kept.epoch; state.vh = kept.vh;
    state.loaded = true;
    emit('tree', { from: 'copy' });
  } else {
    state.tree = new Tree([]);
    state.rev = 0; state.epoch = 0; state.vh = '';
  }
  await sync().catch((err) => { if (!state.loaded) throw err; console.warn('sync failed', err); });
  return state.tree;
}

let syncing = null;
export function sync() {
  if (syncing) return syncing;
  syncing = (async () => {
    const id = state.treeId;
    state.syncing = true;
    emit('syncing', true);
    try {
      let since = state.rev;
      let after = '';
      let changed = false;
      for (let page = 0; page < 200; page++) {
        const q = new URLSearchParams({ since: String(since), epoch: String(state.epoch), vh: state.vh || '' });
        if (after) q.set('after', after);
        const d = await api('GET', `/trees/${id}/sync?${q}`);
        if (id !== state.treeId) return;
        if (d.reset || (since === 0 && !after && state.tree.recs.size)) { state.tree = new Tree([]); changed = true; }
        for (const r of d.records) { state.tree.set({ xref: r.xref, type: r.type, rev: r.rev, gedcom: r.gedcom, stub: r.stub || 0 }); changed = true; }
        for (const x of d.gone) { if (state.tree.has(x)) { state.tree.delete(x); changed = true; } }
        if (d.visible) changed = (await catchUp(id, d.visible)) || changed;
        state.epoch = d.epoch; state.vh = d.vh;
        if (d.more) {
          if (since === 0) after = d.next; else since = d.next;
          continue;
        }
        state.rev = d.rev;
        break;
      }
      state.loaded = true;
      if (changed) emit('tree', { from: 'sync' });
      await save();
    } finally {
      state.syncing = false;
      emit('syncing', false);
      syncing = null;
    }
  })();
  return syncing;
}

// The server says exactly what this person may now see: drop the rest, fetch what's missing.
async function catchUp(id, visible) {
  let changed = false;
  for (const x of [...state.tree.recs.keys()]) if (!visible[x]) { state.tree.delete(x); changed = true; }
  const need = [];
  for (const [x, s] of Object.entries(visible)) {
    const have = state.tree.get(x);
    if (!have || (s === 'f') === !!have.stub) need.push(x);
  }
  for (let i = 0; i < need.length; i += 500) {
    const d = await api('POST', `/trees/${id}/fetch`, { xrefs: need.slice(i, i + 500) });
    for (const r of d.records) state.tree.set({ xref: r.xref, type: r.type, rev: r.rev, gedcom: r.gedcom, stub: r.stub || 0 });
    changed = true;
  }
  return changed;
}

// Send a set of record changes ({ op, xref, gedcom, base }); returns the server's answer and
// syncs if it went live.
export async function change(ops, note = '') {
  const res = await api('POST', `/trees/${state.treeId}/changes`, { ops, note });
  if (res.status === 'accepted') await sync();
  emit('changed', res);
  return res;
}

// Re-check every few minutes and when the tab comes back.
let timer = null;
export function startPolling() {
  clearInterval(timer);
  timer = setInterval(() => { if (document.visibilityState === 'visible' && state.treeId) sync().catch(() => {}); }, 5 * 60e3);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.treeId) sync().catch(() => {}); });
}

export function role() { return state.info ? state.info.role : 'viewer'; }
const RANK = ['viewer', 'member', 'editor', 'reviewer', 'manager'];
export const atLeast = (r) => RANK.indexOf(role()) >= RANK.indexOf(r);
export const canPublish = () => atLeast('reviewer') || (atLeast('editor') && state.info && state.info.trusted);
