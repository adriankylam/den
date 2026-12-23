import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as worker from '../src/worker.js';

test('tasks for other apps and the reminder clock live in dogear-tasks, not here', () => {
  const c = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  assert.equal(c.durable_objects.bindings.find((b) => b.name === 'REMINDERS').script_name, 'dogear-tasks');
  assert.equal(worker.Reminders, undefined);
  assert.equal(worker.DogearTasks, undefined);
  // Every class made here and not deleted since is still exported.
  const made = new Set();
  for (const m of c.migrations) { (m.new_sqlite_classes || []).forEach((n) => made.add(n)); (m.deleted_classes || []).forEach((n) => made.delete(n)); }
  for (const n of made) assert.equal(typeof worker[n], 'function', n);
});
