// Local server for trying Howl and for the browser test: public/ as static files and the real
// Worker (src/worker.js) on an in-memory database. Nothing is ever sent to a phone from here.
//   npm run serve   -> http://localhost:8787 (signed in as me@example.com)
import { fileURLToPath } from 'node:url';
import { handle } from '../src/worker.js';
import { resetSchemaCache } from '../src/db.js';
import { FakeD1 } from '../../../packages/testing/d1.js';
import { site } from '../../../packages/testing/serve.mjs';

const { assets, serve } = site(import.meta.url, handle);
export { serve };

export function makeEnv({ signedIn = true } = {}) {
  resetSchemaCache();
  return {
    DB: new FakeD1(), ASSETS: assets, PAGER: { idFromName: () => 'pager', get: () => ({ wake: async () => {} }) },
    ...(signedIn ? { DEV_EMAIL: 'me@example.com' } : {}),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await serve(makeEnv(), Number(process.env.PORT || 8787));
  console.log(`Howl on http://localhost:${server.address().port}`);
}
