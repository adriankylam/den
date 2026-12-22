// Check the content: play every lesson task's suggested keys and every
// challenge's solution through the engine and confirm they reach the goal,
// and that a task doesn't complete before its last key.
//   node tools/check-lessons.js
const path = require('path'), fs = require('fs');
const dir = path.join(__dirname, '..', 'public', 'assets');
const find = (p) => fs.readdirSync(dir).find(f => f.startsWith(p) && f.endsWith('.js'));
require(path.join(dir, find('engine'))); require(path.join(dir, find('data')));
const { Vim, parseMarked, formatMarked, keysFrom, lessons, challenges } = globalThis.OpenVim;
let bad = 0, tasks = 0;
lessons.forEach((l, li) => l.tasks.forEach((t, ti) => {
  tasks++;
  if (t.goalKey) return;
  const st = parseMarked(t.start); const vim = new Vim(); vim.reset(st.text, st.row, st.col);
  if (t.setup) { vim.feed(keysFrom(t.setup)); vim.setCursor(st.row, st.col); }
  const g = parseMarked(t.goal); const cursorOnly = g.text === vim.text();
  const keys = keysFrom(t.keys || '');
  let doneAt = -1;
  keys.forEach((k, i) => { vim.feed([k]); if (doneAt < 0 && vim.mode === 'normal' && !vim.pending.length && vim.text() === g.text && (!cursorOnly || (vim.row === g.row && vim.col === g.col))) doneAt = i; });
  const ok = doneAt === keys.length - 1;
  if (!ok) { bad++; console.log(`FAIL L${li + 1} ${l.id} task ${ti + 1}: doneAt ${doneAt}/${keys.length - 1} got ${JSON.stringify(formatMarked(vim))} mode ${vim.mode} want ${JSON.stringify(t.goal)}`); }
}));
challenges.forEach((c) => {
  const st = parseMarked(c.start); const vim = new Vim(); vim.reset(st.text, st.row, st.col);
  vim.feed(keysFrom(c.solution));
  const want = parseMarked(c.target).text;
  if (vim.text() !== want) { bad++; console.log(`FAIL challenge ${c.id}: got ${JSON.stringify(vim.text())} want ${JSON.stringify(want)}`); }
});
// Markdown course: each task's start must not pass, and its goal (or answer) must.
const mdFile = (p) => fs.readdirSync(dir).find(f => new RegExp('^' + p + '\\.([0-9a-f]{8}\\.)?js$').test(f));
require(path.join(dir, mdFile('markdown'))); require(path.join(dir, mdFile('md-data')));
const { Markdown, mdLessons } = globalThis.OpenVim;
let mdTasks = 0;
const mdDone = (t, src) => (t.check ? t.check(src, Markdown) : Markdown.same(src, t.goal));
mdLessons.forEach((l, li) => (l.tasks || []).forEach((t, ti) => {
  mdTasks++;
  const where = `markdown L${li + 1} ${l.id} task ${ti + 1}`;
  if (t.check && !t.answer) { bad++; console.log(`FAIL ${where}: open task without an answer`); }
  if (!t.check && !t.goal) { bad++; console.log(`FAIL ${where}: no goal`); }
  if (mdDone(t, t.start)) { bad++; console.log(`FAIL ${where}: already done at the start`); }
  if (!mdDone(t, t.check ? t.answer : t.goal)) { bad++; console.log(`FAIL ${where}: the answer doesn't pass`); }
}));
// Regex course: every solution passes, and an empty pattern doesn't.
require(path.join(dir, mdFile('regex-data')));
const { Rx, regexLessons } = globalThis.OpenVim;
let rxTasks = 0;
regexLessons.forEach((l, li) => (l.tasks || []).forEach((t, ti) => {
  rxTasks++;
  const where = `regex L${li + 1} ${l.id} task ${ti + 1}`;
  const r = Rx.check(t, t.answer);
  if (!r.ok) { bad++; console.log(`FAIL ${where}: the solution doesn't pass`, r.error || r.found || r.out || JSON.stringify(r.rows)); }
  if (Rx.check(t, { pattern: '' }).ok) { bad++; console.log(`FAIL ${where}: passes with no pattern`); }
  if (!t.replace && Rx.check(t, { pattern: '.' }).ok) { bad++; console.log(`FAIL ${where}: passes with just .`); }
}));
console.log(`Regex: ${regexLessons.length} lessons, ${rxTasks} tasks`);

// Shell course: each task isn't done at the start, and its answer finishes it
// on the last command. "keep" lessons carry one computer through all tasks.
require(path.join(dir, mdFile('shell'))); require(path.join(dir, mdFile('shell-data')));
const { shellLessons, shellFor } = globalThis.OpenVim;
let shTasks = 0;
shellLessons.forEach((l, li) => {
  let sh = null;
  (l.tasks || []).forEach((t, ti) => {
    shTasks++;
    const where = `shell L${li + 1} ${l.id} task ${ti + 1}`;
    if (!l.keep || !sh) sh = shellFor(l, t);
    if (!l.keep) sh.history = [];
    if (t.check(sh)) { bad++; console.log(`FAIL ${where}: already done at the start`); }
    const cmds = t.answer.split('\n');
    cmds.forEach((c, i) => {
      sh.run(c);
      if (sh.last.err) { bad++; console.log(`FAIL ${where}: "${c}" said ${JSON.stringify(sh.last.err)}`); }
      if (i < cmds.length - 1 && t.check(sh)) { bad++; console.log(`FAIL ${where}: done before the last command`); }
    });
    if (!t.check(sh)) { bad++; console.log(`FAIL ${where}: the answer doesn't finish it; got ${JSON.stringify(sh.last.out)} in ${sh.cwd}`); }
  });
});
console.log(`Shell: ${shellLessons.length} lessons, ${shTasks} tasks`);

// Git course: same idea, with the repository found from the shell.
require(path.join(dir, mdFile('git'))); require(path.join(dir, mdFile('git-data')));
const { gitLessons, gitFor, Git } = globalThis.OpenVim;
let gitTasks = 0;
gitLessons.forEach((l, li) => {
  let sh = null;
  (l.tasks || []).forEach((t, ti) => {
    gitTasks++;
    const where = `git L${li + 1} ${l.id} task ${ti + 1}`;
    if (!l.keep || !sh) sh = gitFor(l, t);
    const done = () => t.check(Git.findRepo(sh), sh);
    if (done()) { bad++; console.log(`FAIL ${where}: already done at the start`); }
    const cmds = t.answer.split('\n');
    cmds.forEach((c, i) => {
      sh.run(c);
      if (sh.last.err) { bad++; console.log(`FAIL ${where}: "${c}" said ${JSON.stringify(sh.last.err)}`); }
      if (i < cmds.length - 1 && done()) { bad++; console.log(`FAIL ${where}: done before the last command`); }
    });
    if (!done()) { bad++; console.log(`FAIL ${where}: the answer doesn't finish it; got ${JSON.stringify(sh.last.out)}`); }
  });
});
console.log(`Git: ${gitLessons.length} lessons, ${gitTasks} tasks`);

// YAML & JSON course: the start isn't done (it may not even parse), the answer is.
require(path.join(dir, mdFile('yaml'))); require(path.join(dir, mdFile('yaml-data')));
const { yamlLessons, yamlCheck } = globalThis.OpenVim;
let yTasks = 0;
yamlLessons.forEach((l, li) => (l.tasks || []).forEach((t, ti) => {
  yTasks++;
  const where = `yaml L${li + 1} ${l.id} task ${ti + 1}`;
  if (!t.answer || !(t.want !== undefined || t.check)) { bad++; console.log(`FAIL ${where}: needs an answer and want or check`); }
  if (yamlCheck(t, t.start).ok) { bad++; console.log(`FAIL ${where}: already done at the start`); }
  const r = yamlCheck(t, t.answer);
  if (!r.ok) { bad++; console.log(`FAIL ${where}: the answer doesn't pass`, JSON.stringify(r.parsed)); }
}));
console.log(`YAML & JSON: ${yamlLessons.length} lessons, ${yTasks} tasks`);

// Command Prompt course: same idea as the shell, on the pretend cmd.exe.
require(path.join(dir, mdFile('dos'))); require(path.join(dir, mdFile('dos-data')));
const { cmdLessons, cmdFor } = globalThis.OpenVim;
let cmdTasks = 0;
cmdLessons.forEach((l, li) => {
  let c = null;
  (l.tasks || []).forEach((t, ti) => {
    cmdTasks++;
    const where = `cmd L${li + 1} ${l.id} task ${ti + 1}`;
    if (!l.keep || !c) c = cmdFor(l, t);
    let pre = false; try { pre = t.check(c); } catch (e) { pre = false; }
    if (pre) { bad++; console.log(`FAIL ${where}: already done at the start`); }
    const lines = t.answer.split('\n');
    lines.forEach((x, i) => {
      c.run(x);
      if (c.last.err && !t.expectErr) { bad++; console.log(`FAIL ${where}: "${x}" said ${JSON.stringify(c.last.err)}`); }
      if (i < lines.length - 1 && t.check(c)) { bad++; console.log(`FAIL ${where}: done before the last command`); }
    });
    if (!t.check(c)) { bad++; console.log(`FAIL ${where}: the answer doesn't finish it; got ${JSON.stringify(c.last.out)}`); }
  });
});
console.log(`Command Prompt: ${cmdLessons.length} lessons, ${cmdTasks} tasks`);

// Docker course: the pretend docker runs on the pretend shell; checks look at the engine.
require(path.join(dir, mdFile('docker'))); require(path.join(dir, mdFile('docker-data')));
const { dockerLessons, dockerFor, Docker } = globalThis.OpenVim;
let dkTasks = 0;
dockerLessons.forEach((l, li) => {
  let sh = null;
  (l.tasks || []).forEach((t, ti) => {
    dkTasks++;
    const where = `docker L${li + 1} ${l.id} task ${ti + 1}`;
    if (!l.keep || !sh) sh = dockerFor(l, t);
    const done = () => t.check(Docker.engine(sh), sh);
    if (done()) { bad++; console.log(`FAIL ${where}: already done at the start`); }
    const cmds = t.answer.split('\n');
    cmds.forEach((c, i) => {
      sh.run(c);
      if (sh.last.err && !t.expectErr) { bad++; console.log(`FAIL ${where}: "${c}" said ${JSON.stringify(sh.last.err)}`); }
      if (i < cmds.length - 1 && done()) { bad++; console.log(`FAIL ${where}: done before the last command`); }
    });
    if (!done()) { bad++; console.log(`FAIL ${where}: the answer doesn't finish it; got ${JSON.stringify(sh.last.out.slice(0, 400))}`); }
  });
});
console.log(`Docker: ${dockerLessons.length} lessons, ${dkTasks} tasks`);

const ids = [lessons, mdLessons, regexLessons, shellLessons, gitLessons, yamlLessons, dockerLessons, cmdLessons].flat().map((l) => l.id);
if (new Set(ids).size !== ids.length) { bad++; console.log('FAIL duplicate lesson ids'); }
console.log(`Markdown: ${mdLessons.length} lessons, ${mdTasks} tasks`);
console.log(`${lessons.length} lessons, ${tasks} tasks, ${challenges.length} challenges, ${bad} failing`);
process.exit(bad ? 1 : 0);
