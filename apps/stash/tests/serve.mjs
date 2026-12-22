// Local server for trying Stash: public/ as static files and the real Worker (src/worker.js)
// on an in-memory database and file store. No outside network.
//   npm run dev            -> http://localhost:8787 (signed in as me@example.com)
//   DEMO=1 npm run dev     -> with made-up demo data (tests/demo.js)
import { fileURLToPath } from 'node:url';
import { handle } from '../src/worker.js';
import { resetSchemaCache } from '../src/db.js';
import { FakeD1 } from '../../../packages/testing/d1.js';
import { fakeR2 } from './helpers.js';
import { site } from '../../../packages/testing/serve.mjs';

const { assets, serve } = site(import.meta.url, handle);
export { serve };

export function makeEnv({ signedIn = true } = {}) {
  resetSchemaCache();
  return { DB: new FakeD1(), FILES: fakeR2(), ASSETS: assets, ...(signedIn ? { DEV_EMAIL: 'me@example.com' } : {}) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = makeEnv({ signedIn: !process.env.SIGNED_OUT });
  if (process.env.DEMO) await (await import('./demo.js')).seed(env);
  const server = await serve(env, Number(process.env.PORT || 8787));
  console.log(`Stash on http://localhost:${server.address().port}`);
}
