// Local server for trying Pedigree and for the smoke test: public/ as static files and the
// real Worker (src/worker.js) on an in-memory database and file store. No outside network.
//   npm run dev                      -> http://localhost:8787 (signed in as owner@example.com;
//                                        send an x-dev-email header to be someone else)
//   SIGNED_OUT=1 npm run dev
import { fileURLToPath } from 'node:url';
import { handle } from '../src/worker.js';
import { resetSchemaCache } from '../src/db.js';
import { FakeD1 } from '../../../packages/testing/d1.js';
import { fakeR2 } from './helpers.js';
import { fakeCollar } from './fake-collar.js';
import { site } from '../../../packages/testing/serve.mjs';

const { assets, serve } = site(import.meta.url, handle);
export { serve };

export function makeEnv({ signedIn = true } = {}) {
  resetSchemaCache();
  return { DB: new FakeD1(), FILES: fakeR2(), COLLAR: fakeCollar(), ASSETS: assets, ...(signedIn ? { DEV_EMAIL: 'owner@example.com' } : {}) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await serve(makeEnv({ signedIn: !process.env.SIGNED_OUT }), Number(process.env.PORT || 8787));
  console.log(`Pedigree on http://localhost:${server.address().port}`);
}
