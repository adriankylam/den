import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PedigreeHome } from '../src/worker.js';
import { freshEnv, sampleTree } from './helpers.js';

test('Kennel asks over the entrypoint: people, trees and changes to review', async () => {
  const env = freshEnv();
  assert.deepEqual(await new PedigreeHome({}, env).today(), { people: 0, trees: 0, pending: 0 });
  await sampleTree(env);
  const r = await new PedigreeHome({}, env).today();
  assert.equal(r.trees, 1);
  assert.ok(r.people > 0);
  assert.equal(r.pending, 0);
});
