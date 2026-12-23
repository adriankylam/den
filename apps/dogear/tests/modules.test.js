// How the page code in public/assets is laid out: many small files, one per screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../public/assets/', import.meta.url);
// Shared files (alerts.js) are copied in from packages/web by `npm run web`, so may not be here yet.
const shared = readdirSync(new URL('../../../packages/web/public/assets/', import.meta.url));
const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
const imports = new Map(files.map((f) => {
  const code = readFileSync(new URL(f, dir), 'utf8');
  return [f, [...code.matchAll(/^(?:import|export)\b[^;]*?from '\.\/([^']+)'|^import '\.\/([^']+)'/gm)].map((m) => m[1] || m[2])];
}));

test('every imported page file exists', () => {
  for (const [f, list] of imports) for (const to of list) assert.ok(files.includes(to) || shared.includes(to), `${f} imports ${to}, which is not in public/assets or packages/web`);
});

test('nothing imports app.js, which starts the app', () => {
  for (const [f, list] of imports) assert.ok(!list.includes('app.js'), `${f} imports app.js: put what it needs in shell.js or its own file`);
});

test('page files never import each other in a circle', () => {
  const done = new Set();
  const visit = (f, path) => {
    assert.ok(!path.includes(f), `circle: ${[...path.slice(path.indexOf(f)), f].join(' -> ')}`);
    if (done.has(f)) return;
    for (const to of imports.get(f) || []) visit(to, [...path, f]);
    done.add(f);
  };
  for (const f of files) visit(f, []);
  assert.ok(imports.get('app.js').length > 10, 'the imports of app.js were read');
});
