import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CollarGuard } from '../src/worker.js';
import { guardPaused, resetGuardCache } from '../../../packages/kit/guard.js';

const kv = (value) => ({ get: async (key) => (key === 'guard:flags' ? value : assert.fail(`read ${key}`)) });
const guard = (SETTINGS) => new CollarGuard({}, { SETTINGS });

test('pause flags: live and by-hand pauses are passed on, ended ones are not', async () => {
  const later = new Date(Date.now() + 3600e3).toISOString();
  const flags = await guard(kv({
    'paws:fetch': { until: later, reason: 'D1 rows read at 82%', by: 'auto' },
    'park:uploads': { until: null, reason: 'Paused in Kennel', by: 'manual' },
    'kibble:sync': { until: new Date(Date.now() - 1000).toISOString(), reason: 'over', by: 'auto' },
  })).flags();
  assert.deepEqual(Object.keys(flags).sort(), ['park:uploads', 'paws:fetch']);
  resetGuardCache();
  const p = await guardPaused({ GUARD: { flags: async () => flags } }, 'paws:fetch');
  assert.deepEqual(p, { until: later, reason: 'D1 rows read at 82%', by: 'auto' });
});

test('pause flags: nothing is paused when the store is empty, broken or missing', async () => {
  assert.deepEqual(await guard(kv(null)).flags(), {});
  assert.deepEqual(await guard(kv('nonsense')).flags(), {});
  assert.deepEqual(await guard(kv({ x: null, y: {} })).flags(), {});
  assert.deepEqual(await guard({ get: async () => { throw new Error('KV is down'); } }).flags(), {});
  assert.deepEqual(await guard(undefined).flags(), {});
});
