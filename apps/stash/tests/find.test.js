import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StashSubs } from '../src/worker.js';
import { freshEnv, client } from './helpers.js';

test('find: bills by name, transactions newest first, and never an amount', async () => {
  const env = freshEnv();
  const api = client(env);
  const a = (await api('POST', '/api/v1/accounts', { name: 'Everyday', kind: 'bank' })).data;
  const account = (a.account || a).id;
  for (const [date, payee, description] of [['2026-12-01', 'Bunnings', 'Paint'], ['2026-12-09', 'Bunnings', 'Timber'], ['2026-12-10', 'Coles', 'Food']]) {
    const r = await api('POST', '/api/v1/transactions', { date, kind: 'expense', account_id: account, amount: 98765, payee, description });
    assert.ok(r.status < 300, JSON.stringify(r.data));
  }
  await env.DB.prepare(`INSERT INTO bills (id, name, amount_min, amount_max, anchor, created_at, updated_at) VALUES ('b1', 'Bunnings PowerPass', 98765, 98765, '2026-12-01', 1, 1)`).run();
  const r = await new StashSubs({}, env).search({ q: 'bunn' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.results.map((x) => [x.kind, x.title, x.text]), [['Bill', 'Bunnings PowerPass', ''], ['Transaction', 'Bunnings', '2026-12-09 · Timber'], ['Transaction', 'Bunnings', '2026-12-01 · Paint']]);
  assert.equal(r.results[1].url, 'https://stash.adrianlam.com/#/tx?q=bunn');
  assert.doesNotMatch(JSON.stringify(r), /987|amount|balance/);
  assert.deepEqual((await new StashSubs({}, env).search({ q: '"* OR' })).results, []);
});
