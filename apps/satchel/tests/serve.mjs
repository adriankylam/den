// Local server for trying Satchel and for the smoke test: public/ as static files and the real
// Worker (src/worker.js) on an in-memory database and file store. No outside network.
//   npm run serve   -> http://localhost:8787
//   (signed in as owner@example.com; send an x-dev-email header to be someone else)
//   SEED=1 adds a few sample recipes, a plan and a list.
import { fileURLToPath } from 'node:url';
import { handle } from '../src/worker.js';
import { freshEnv } from './helpers.js';
import { site } from '../../../packages/testing/serve.mjs';

const { assets, serve } = site(import.meta.url, handle);
export { serve };

export function makeEnv() { return freshEnv({ ASSETS: assets, ...(process.env.VERSION ? { VERSION: { id: process.env.VERSION } } : {}) }); }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await serve(makeEnv(), Number(process.env.PORT || 8787));
  console.log(`Satchel on http://localhost:${server.address().port}`);
}
