import test from 'node:test';
import assert from 'node:assert/strict';
import { summary } from '../src/summary.js';

const status = (over = {}) => ({
  now: 2, at: 1, offline: false, problems: [], events: [{ at: 1, kind: 'problem', title: 'old', text: '' }],
  report: { sources: {}, hosts: [{ name: 'A', online: true, stats: { cpu: 1 }, stacks: [] }, { name: 'B', online: null, stats: null, stacks: [] }], checks: [{ name: 'Radarr', state: 'up' }], downloads: null },
  ...over,
});

test('all good: servers and no problems, and nothing else from the report', () => {
  assert.deepEqual(summary(status()), { at: 1, offline: false, problems: [], certs: [], hosts: [{ name: 'A', online: true }, { name: 'B', online: null }] });
});

test('an app that is down counts, but not while home is offline', () => {
  const s = status();
  s.report.checks[0].state = 'down';
  assert.deepEqual(summary(s).problems.map((p) => p.title), ['Radarr is down']);
  const off = summary({ ...s, offline: true, problems: [{ key: 'home', since: 1, level: 'high', title: 'Home is offline', text: 'x', notified: true }] });
  assert.deepEqual(off.problems, [{ title: 'Home is offline', text: 'x', since: 1 }]);
  assert.ok(off.hosts.every((h) => h.online === null));
});

test('before the first report', () => {
  assert.deepEqual(summary({ now: 1, at: null, offline: null, report: null, problems: [], events: [] }), { at: null, offline: null, problems: [], certs: [], hosts: [] });
});

test('certificates are passed on, also while home is offline', () => {
  const s = status({ offline: true });
  s.report.certs = [{ name: 'Names at home', expires: 5, trusted: true, extra: 'x' }];
  assert.deepEqual(summary(s).certs, [{ name: 'Names at home', expires: 5, trusted: true }]);
});
