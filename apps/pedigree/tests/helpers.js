import { FakeD1 } from '../../../packages/testing/d1.js';
import { resetSchemaCache } from '../src/db.js';
import { clearGraphCache } from '../src/graph.js';
import { handle } from '../src/worker.js';
import { clearCollarCache } from '../../../packages/kit/collar.js';
import { fakeCollar } from './fake-collar.js';
import { readFileSync } from 'node:fs';
import { splitRecords } from '../public/assets/gedcom.js';

// A stand-in R2 bucket in memory.
export function fakeR2() {
  const store = new Map();
  return {
    store,
    async put(key, buf, opts = {}) {
      const bytes = typeof buf === 'string' ? new TextEncoder().encode(buf) : new Uint8Array(buf instanceof ArrayBuffer ? buf : buf.buffer ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) : buf);
      store.set(key, { buf: bytes, type: opts.httpMetadata && opts.httpMetadata.contentType });
    },
    async get(key) {
      const o = store.get(key);
      return o ? { body: o.buf, httpMetadata: { contentType: o.type }, arrayBuffer: async () => o.buf.slice().buffer } : null;
    },
    async delete(keys) { for (const k of [].concat(keys)) store.delete(k); },
    async list({ prefix = '' } = {}) { return { objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }; },
  };
}

export function freshEnv(extra = {}) {
  resetSchemaCache();
  clearGraphCache();
  clearCollarCache();
  return { DB: new FakeD1(), FILES: fakeR2(), COLLAR: fakeCollar(), ASSETS: { fetch: async () => new Response('asset') }, DEV_EMAIL: 'owner@example.com', ...extra };
}

// Calls the Worker from localhost as `as` (default: the owner).
export function client(env, as) {
  return async (method, path, body, headers = {}) => {
    const init = { method, headers: { 'x-pedigree': '1', origin: 'http://localhost', ...(as ? { 'x-dev-email': as } : {}), ...headers } };
    if (body !== undefined) {
      if (body instanceof Uint8Array) init.body = body;
      else { init.body = JSON.stringify(body); init.headers['content-type'] = 'application/json'; }
    }
    const res = await handle(new Request('http://localhost' + path, init), env, { waitUntil: (p) => p });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
}

export const SAMPLE = readFileSync(new URL('./fixtures/sample.ged', import.meta.url), 'utf8');

// Makes a tree and imports the sample file. Returns the tree id.
export async function sampleTree(env) {
  const api = client(env);
  const t = await api('POST', '/api/v1/trees', { name: 'Hartley family' });
  const id = t.data.id;
  await api('POST', `/api/v1/trees/${id}/import/start`, { replace: true });
  const recs = splitRecords(SAMPLE).filter((r) => r.xref);
  for (let i = 0; i < recs.length; i += 100) await api('POST', `/api/v1/trees/${id}/import/batch`, { records: recs.slice(i, i + 100).map((r) => ({ gedcom: r.gedcom })) });
  await api('POST', `/api/v1/trees/${id}/import/finish`, { head: splitRecords(SAMPLE)[0].gedcom, file: 'sample.ged' });
  return id;
}
