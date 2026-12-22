/*!
 * A small pretend Git for the Git course, added to the pretend shell as the
 * `git` command. The working tree is the shell's files; commits, the staging
 * area, branches, stashes and a pretend "origin" remote live in memory.
 * No DOM code, so it runs in Node too.
 */
(function (root) {
  'use strict';

  const { Shell } = root.OpenVim;
  const flagsOf = Shell.flags;

  /* ---------- helpers ---------- */

  function hash(s) {
    let h1 = 0x811c9dc5; let h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
    return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).slice(0, 7);
  }
  const same = (a, b) => JSON.stringify(sortObj(a)) === JSON.stringify(sortObj(b));
  function sortObj(o) { const r = {}; Object.keys(o || {}).sort().forEach((k) => { r[k] = o[k]; }); return r; }
  const lines = (s) => { const l = String(s).split('\n'); if (l[l.length - 1] === '') l.pop(); return l; };

  /** Unified-ish line diff using an LCS table (files here are small). */
  function diffLines(a, b) {
    const A = lines(a); const B = lines(b);
    const n = A.length; const m = B.length;
    const t = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = A[i] === B[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    const out = []; let i = 0; let j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { out.push(' ' + A[i]); i++; j++; } else if (t[i + 1][j] >= t[i][j + 1]) out.push('-' + A[i++]); else out.push('+' + B[j++]);
    }
    while (i < n) out.push('-' + A[i++]);
    while (j < m) out.push('+' + B[j++]);
    return out;
  }

  function globMatch(pattern, path) {
    const p = pattern.replace(/^\//, '').replace(/\/$/, '');
    const re = Shell.globToRe(p);
    const parts = path.split('/');
    if (p.includes('/')) return re.test(path) || path.startsWith(p + '/');
    return parts.some((seg, i) => re.test(seg) && (i < parts.length - 1 || !pattern.endsWith('/')));
  }

  /* ---------- the repository ---------- */

  class Repo {
    constructor(sh, rootPath) {
      this.sh = sh; this.root = rootPath;
      this.commits = {}; this.branches = { main: null }; this.head = { branch: 'main' };
      this.index = {}; this.n = 0; this.stash = []; this.merging = null;
      this.remote = null; // { url, branches: {}, commits shared via this.commits }
      this.upstream = {};
    }

    /* files */
    work() {
      const out = {};
      const walk = (abs, rel) => {
        for (const name of this.sh.list(abs)) {
          if (name === '.git') continue;
          const a = abs + '/' + name; const r = rel ? rel + '/' + name : name;
          if (this.sh.isDir(a)) walk(a, r); else out[r] = this.sh.read(a);
        }
      };
      walk(this.root, '');
      return out;
    }
    ignored(path) {
      const gi = this.sh.read(this.root + '/.gitignore');
      if (!gi) return false;
      let ig = false;
      for (const raw of lines(gi)) {
        const l = raw.trim();
        if (!l || l.startsWith('#')) continue;
        if (l.startsWith('!')) { if (globMatch(l.slice(1), path)) ig = false; } else if (globMatch(l, path)) ig = true;
      }
      return ig;
    }
    writeFile(rel, content) {
      const parts = rel.split('/'); let dir = this.root;
      for (const p of parts.slice(0, -1)) { dir += '/' + p; if (!this.sh.isDir(dir)) this.sh.run(`mkdir -p '${dir}'`); }
      const { dir: d, name } = this.sh.parentOf(this.root + '/' + rel);
      d.children[name] = { type: 'file', content };
    }
    removeFile(rel) {
      const { dir, name } = this.sh.parentOf(this.root + '/' + rel);
      if (dir && dir.children[name]) delete dir.children[name];
      // Drop folders left empty.
      let parts = rel.split('/').slice(0, -1);
      while (parts.length) { const p = this.root + '/' + parts.join('/'); if (this.sh.list(p).length === 0 && this.sh.isDir(p)) { const q = this.sh.parentOf(p); delete q.dir.children[q.name]; } parts = parts.slice(0, -1); }
    }

    /* refs */
    headId() { return this.head.branch ? this.branches[this.head.branch] : this.head.detached; }
    headTree() { const id = this.headId(); return id ? this.commits[id].tree : {}; }
    resolve(rev) {
      if (!rev || rev === 'HEAD' || rev === '@') return this.headId();
      let m = /^(.+?)((?:[~^]\d*)+)$/.exec(rev);
      if (m) {
        let id = this.resolve(m[1]);
        for (const step of m[2].match(/[~^]\d*/g)) {
          const k = step.length > 1 ? parseInt(step.slice(1), 10) : 1;
          if (step[0] === '~') for (let i = 0; i < k && id; i++) id = (this.commits[id].parents[0]) || null;
          else id = id ? this.commits[id].parents[k - 1] || null : null;
        }
        return id;
      }
      if (Object.prototype.hasOwnProperty.call(this.branches, rev)) return this.branches[rev];
      if (this.remote && rev.startsWith('origin/') && this.remote.branches[rev.slice(7)] !== undefined) return this.remote.branches[rev.slice(7)];
      const hits = Object.keys(this.commits).filter((id) => rev.length >= 4 && id.startsWith(rev));
      return hits.length === 1 ? hits[0] : undefined;
    }
    ancestors(id) {
      const seen = new Set(); const stack = id ? [id] : [];
      while (stack.length) { const c = stack.pop(); if (!c || seen.has(c)) continue; seen.add(c); stack.push(...this.commits[c].parents); }
      return seen;
    }
    isAncestor(a, b) { return !a || this.ancestors(b).has(a); }
    mergeBase(a, b) {
      const anc = this.ancestors(a);
      const queue = [b]; const seen = new Set();
      while (queue.length) { const c = queue.shift(); if (!c || seen.has(c)) continue; seen.add(c); if (anc.has(c)) return c; queue.push(...this.commits[c].parents); }
      return null;
    }
    makeCommit(msg, parents, tree, author) {
      this.n++;
      const id = hash(msg + parents.join() + JSON.stringify(sortObj(tree)) + this.n);
      this.commits[id] = { id, msg, parents: parents.filter(Boolean), tree: Object.assign({}, tree), n: this.n, author: author || 'Ada <ada@example.com>' };
      return id;
    }
    moveHead(id) { if (this.head.branch) this.branches[this.head.branch] = id; else this.head.detached = id; }
    /** Replace tracked files with a commit's tree. */
    checkoutTree(newTree) {
      const old = this.headTree();
      for (const p of Object.keys(old)) if (!(p in newTree)) this.removeFile(p);
      for (const [p, c] of Object.entries(newTree)) this.writeFile(p, c);
      this.index = Object.assign({}, newTree);
    }
    changes() {
      const head = this.headTree(); const idx = this.index; const work = this.work();
      const staged = []; const unstaged = []; const untracked = [];
      const all = new Set([...Object.keys(head), ...Object.keys(idx)]);
      for (const p of [...all].sort()) {
        if (!(p in head)) staged.push(['new file', p]); else if (!(p in idx)) staged.push(['deleted', p]); else if (head[p] !== idx[p]) staged.push(['modified', p]);
      }
      for (const p of Object.keys(idx).sort()) { if (!(p in work)) unstaged.push(['deleted', p]); else if (work[p] !== idx[p]) unstaged.push(['modified', p]); }
      for (const p of Object.keys(work).sort()) if (!(p in idx) && !this.ignored(p)) untracked.push(p);
      return { staged, unstaged, untracked };
    }
    dirty() { const c = this.changes(); return c.staged.length + c.unstaged.length > 0; }
    decorate(id) {
      const names = [];
      if (this.head.branch && this.branches[this.head.branch] === id) names.push(`HEAD -> ${this.head.branch}`);
      else if (!this.head.branch && this.head.detached === id) names.push('HEAD');
      for (const [b, c] of Object.entries(this.branches)) if (c === id && b !== this.head.branch) names.push(b);
      if (this.remote) for (const [b, c] of Object.entries(this.remote.branches)) if (c === id) names.push(`origin/${b}`);
      return names;
    }
    /** Commits newest first (by creation), reachable from the given tips. */
    history(tips) {
      const seen = new Set();
      for (const t of tips) for (const id of this.ancestors(t)) seen.add(id);
      return [...seen].map((id) => this.commits[id]).sort((a, b) => b.n - a.n);
    }
  }

  function findRepo(sh) {
    if (!sh.gitRepos) return null;
    let p = sh.cwd;
    for (;;) { if (sh.gitRepos[p] && sh.isDir(p + '/.git')) return sh.gitRepos[p]; if (p === '/') return null; p = p.slice(0, p.lastIndexOf('/')) || '/'; }
  }

  /* ---------- commands ---------- */

  const statusText = (repo, short) => {
    const c = repo.changes();
    if (short) return c.staged.map(([k, p]) => `${k[0].toUpperCase()}  ${p}`).concat(c.unstaged.map(([k, p]) => ` ${k[0].toUpperCase()} ${p}`), c.untracked.map((p) => `?? ${p}`)).join('\n') + (c.staged.length + c.unstaged.length + c.untracked.length ? '\n' : '');
    let out = repo.head.branch ? `On branch ${repo.head.branch}\n` : `HEAD detached at ${repo.head.detached}\n`;
    if (repo.merging) out += `You are in the middle of a merge. Fix conflicts, then run "git add" and "git commit".\n`;
    if (!repo.headId()) out += '\nNo commits yet\n';
    if (repo.remote && repo.head.branch && repo.upstream[repo.head.branch]) {
      const local = repo.headId(); const remote = repo.remote.branches[repo.head.branch];
      if (local !== remote) {
        const ahead = [...repo.ancestors(local)].filter((x) => !repo.ancestors(remote).has(x)).length;
        const behind = [...repo.ancestors(remote)].filter((x) => !repo.ancestors(local).has(x)).length;
        if (ahead && !behind) out += `Your branch is ahead of 'origin/${repo.head.branch}' by ${ahead} commit${ahead > 1 ? 's' : ''}.\n`;
        else if (behind && !ahead) out += `Your branch is behind 'origin/${repo.head.branch}' by ${behind} commit${behind > 1 ? 's' : ''}.\n`;
      } else out += `Your branch is up to date with 'origin/${repo.head.branch}'.\n`;
    }
    const pad = (k) => (k + ':').padEnd(12);
    if (c.staged.length) out += '\nChanges to be committed:\n  (use "git restore --staged <file>..." to unstage)\n' + c.staged.map(([k, p]) => `\t${pad(k)}${p}`).join('\n') + '\n';
    if (repo.merging) {
      const left = repo.merging.conflicts.filter((p) => !repo.merging.staged.has(p));
      if (left.length) out += '\nUnmerged paths:\n  (use "git add <file>..." to mark resolution)\n' + left.map((p) => `\tboth modified:   ${p}`).join('\n') + '\n';
      c.unstaged = c.unstaged.filter(([, p]) => !left.includes(p));
    }
    if (c.unstaged.length) out += '\nChanges not staged for commit:\n  (use "git add <file>..." to stage, "git restore <file>..." to discard)\n' + c.unstaged.map(([k, p]) => `\t${pad(k)}${p}`).join('\n') + '\n';
    if (c.untracked.length) out += '\nUntracked files:\n  (use "git add <file>..." to include in what will be committed)\n' + c.untracked.map((p) => `\t${p}`).join('\n') + '\n';
    if (!c.staged.length && !c.unstaged.length && !repo.merging) out += c.untracked.length ? '\nnothing added to commit but untracked files present (use "git add" to track)\n' : '\nnothing to commit, working tree clean\n';
    return out;
  };

  function relPaths(sh, repo, args) {
    // Turn shell paths into repo-relative paths (prefixes).
    return args.map((a) => {
      const abs = sh.abs(a);
      if (abs === repo.root) return '';
      if (!abs.startsWith(repo.root + '/')) return null;
      return abs.slice(repo.root.length + 1);
    });
  }
  const under = (p, prefix) => prefix === '' || p === prefix || p.startsWith(prefix + '/');

  function mergeInto(repo, theirsId, theirsName) {
    const ours = repo.headId();
    if (repo.isAncestor(theirsId, ours)) return { out: 'Already up to date.\n' };
    if (repo.dirty()) return { err: 'error: Your local changes would be overwritten by merge.\nPlease commit your changes or stash them before you merge.\nAborting\n' };
    if (!ours || repo.isAncestor(ours, theirsId)) {
      repo.checkoutTree(repo.commits[theirsId].tree);
      repo.moveHead(theirsId);
      return { out: `Updating ${ours ? ours : '0000000'}..${theirsId}\nFast-forward\n` };
    }
    const base = repo.mergeBase(ours, theirsId);
    const B = base ? repo.commits[base].tree : {}; const O = repo.commits[ours].tree; const T = repo.commits[theirsId].tree;
    const result = {}; const conflicts = [];
    for (const p of new Set([...Object.keys(B), ...Object.keys(O), ...Object.keys(T)])) {
      const b = B[p]; const o = O[p]; const t = T[p];
      if (o === t) { if (o !== undefined) result[p] = o; continue; }
      if (o === b) { if (t !== undefined) result[p] = t; continue; }
      if (t === b) { if (o !== undefined) result[p] = o; continue; }
      conflicts.push(p);
      result[p] = `<<<<<<< HEAD\n${o || ''}${o && !o.endsWith('\n') ? '\n' : ''}=======\n${t || ''}${t && !t.endsWith('\n') ? '\n' : ''}>>>>>>> ${theirsName}\n`;
    }
    const msg = `Merge branch '${theirsName}'`;
    if (conflicts.length) {
      for (const p of Object.keys(O)) if (!(p in result)) repo.removeFile(p);
      for (const [p, c] of Object.entries(result)) repo.writeFile(p, c);
      const idx = Object.assign({}, result); for (const p of conflicts) { if (O[p] !== undefined) idx[p] = O[p]; else delete idx[p]; }
      repo.index = idx;
      repo.merging = { theirs: theirsId, conflicts, msg, staged: new Set() };
      return { out: conflicts.map((p) => `Auto-merging ${p}\nCONFLICT (content): Merge conflict in ${p}`).join('\n') + '\nAutomatic merge failed; fix conflicts and then commit the result.\n', ok: false, err: ' ' };
    }
    repo.checkoutTree(result);
    const id = repo.makeCommit(msg, [ours, theirsId], result);
    repo.moveHead(id);
    return { out: `Merge made by the 'ort' strategy.\n` };
  }

  const SUB = {
    init(sh, args) {
      const dir = args[0] ? sh.abs(args[0]) : sh.cwd;
      if (args[0]) sh.run(`mkdir -p '${dir}'`);
      sh.gitRepos = sh.gitRepos || {};
      const existed = !!sh.gitRepos[dir] && sh.isDir(dir + '/.git');
      if (!existed) { sh.gitRepos[dir] = new Repo(sh, dir); sh.run(`mkdir -p '${dir}/.git'`); }
      return { out: `${existed ? 'Reinitialized existing' : 'Initialized empty'} Git repository in ${dir}/.git/\n` };
    },
    status(sh, args, repo) { const { f } = flagsOf(args); return { out: statusText(repo, f.s || f.short) }; },
    add(sh, args, repo) {
      const { f, rest } = flagsOf(args);
      if (!rest.length && !f.A && !f.all) return { err: 'Nothing specified, nothing added.\nhint: Maybe you wanted to say \'git add .\'?\n' };
      const prefixes = f.A || f.all ? [''] : relPaths(sh, repo, rest);
      const work = repo.work(); let err = '';
      prefixes.forEach((pre, i) => {
        if (pre === null) { err += `fatal: '${rest[i]}' is outside repository\n`; return; }
        const hits = Object.keys(work).filter((p) => under(p, pre) && (!repo.ignored(p) || p === pre));
        const gone = Object.keys(repo.index).filter((p) => under(p, pre) && !(p in work));
        if (!hits.length && !gone.length) { if (!(pre in work)) err += `fatal: pathspec '${rest[i] || pre}' did not match any files\n`; return; }
        hits.forEach((p) => { repo.index[p] = work[p]; if (repo.merging) repo.merging.staged.add(p); });
        gone.forEach((p) => { delete repo.index[p]; });
      });
      return { err };
    },
    rm(sh, args, repo) {
      const { f, rest } = flagsOf(args);
      relPaths(sh, repo, rest).forEach((p) => { if (p != null) { delete repo.index[p]; if (!f.cached) repo.removeFile(p); } });
      return {};
    },
    commit(sh, args, repo) {
      const { f, rest } = flagsOf(args, 'm');
      void rest;
      if (f.a || f.am) { const work = repo.work(); for (const p of Object.keys(repo.index)) { if (p in work) repo.index[p] = work[p]; else delete repo.index[p]; } }
      if (f.am) f.m = rest[0];
      if (repo.merging) {
        const left = repo.merging.conflicts.filter((p) => !repo.merging.staged.has(p));
        if (left.length) return { err: `error: Committing is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add <file>'\n${left.map((p) => `U\t${p}`).join('\n')}\n` };
        const id = repo.makeCommit(f.m || repo.merging.msg, [repo.headId(), repo.merging.theirs], repo.index);
        repo.moveHead(id); repo.merging = null;
        return { out: `[${repo.head.branch || 'detached HEAD'} ${id}] ${repo.commits[id].msg}\n` };
      }
      if (f.m === undefined || f.m === true) return { err: 'error: give your commit a message with -m "message"\n' };
      if (!f.m.trim()) return { err: 'Aborting commit due to empty commit message.\n' };
      if (same(repo.index, repo.headTree()) && !f['allow-empty']) return { out: statusText(repo).replace(/\nnothing added to commit/, '\nnothing added to commit'), ok: false, err: ' ' };
      const before = repo.headTree();
      const changed = new Set([...Object.keys(before), ...Object.keys(repo.index)].filter((p) => before[p] !== repo.index[p])).size;
      const first = !repo.headId();
      const id = repo.makeCommit(f.m, [repo.headId()], repo.index);
      repo.moveHead(id);
      return { out: `[${repo.head.branch || 'detached HEAD'}${first ? ' (root-commit)' : ''} ${id}] ${f.m}\n ${changed} file${changed === 1 ? '' : 's'} changed\n` };
    },
    log(sh, args, repo) {
      const { f, rest } = flagsOf(args, 'n');
      const tips = f.all ? Object.values(repo.branches).concat(repo.remote ? Object.values(repo.remote.branches) : []).filter(Boolean) : [rest[0] ? repo.resolve(rest[0]) : repo.headId()];
      if (!tips[0]) return { err: repo.headId() ? `fatal: bad revision '${rest[0]}'\n` : `fatal: your current branch '${repo.head.branch}' does not have any commits yet\n` };
      let list = repo.history(tips);
      if (f.n) list = list.slice(0, parseInt(f.n, 10));
      const dec = (c) => { const d = repo.decorate(c.id); return d.length ? ` (${d.join(', ')})` : ''; };
      if (f.oneline) return { out: list.map((c) => `${f.graph ? (c.parents.length > 1 ? '*   ' : '* ') : ''}${c.id}${dec(c)} ${c.msg}`).join('\n') + '\n' };
      return { out: list.map((c) => `commit ${c.id}${dec(c)}\n${c.parents.length > 1 ? `Merge: ${c.parents.join(' ')}\n` : ''}Author: ${c.author}\n\n    ${c.msg}\n`).join('\n') };
    },
    show(sh, args, repo) {
      const id = repo.resolve(args[0] || 'HEAD');
      if (!id) return { err: `fatal: bad revision '${args[0]}'\n` };
      const c = repo.commits[id]; const p = c.parents[0] ? repo.commits[c.parents[0]].tree : {};
      return { out: `commit ${id}\nAuthor: ${c.author}\n\n    ${c.msg}\n\n` + treeDiff(p, c.tree) };
    },
    diff(sh, args, repo) {
      const { f, rest } = flagsOf(args);
      const prefixes = rest.length ? relPaths(sh, repo, rest) : [''];
      const pick = (t) => { const r = {}; for (const [p, c] of Object.entries(t)) if (prefixes.some((pre) => pre !== null && under(p, pre))) r[p] = c; return r; };
      if (f.staged || f.cached) return { out: treeDiff(pick(repo.headTree()), pick(repo.index)) };
      const work = repo.work(); const tracked = {};
      for (const p of Object.keys(repo.index)) if (p in work) tracked[p] = work[p];
      // Deleted tracked files show as removed.
      const w = Object.assign({}, tracked);
      return { out: treeDiff(pick(repo.index), pick(w), Object.keys(repo.index).filter((p) => !(p in work))) };
    },
    branch(sh, args, repo) {
      const { f, rest } = flagsOf(args);
      if (f.d || f.D) {
        const name = rest[0];
        if (!(name in repo.branches)) return { err: `error: branch '${name}' not found\n` };
        if (name === repo.head.branch) return { err: `error: cannot delete branch '${name}' used by worktree at '${repo.root}'\n` };
        if (f.d && !repo.isAncestor(repo.branches[name], repo.headId())) return { err: `error: the branch '${name}' is not fully merged.\nIf you are sure you want to delete it, run 'git branch -D ${name}'\n` };
        const id = repo.branches[name]; delete repo.branches[name];
        return { out: `Deleted branch ${name} (was ${id}).\n` };
      }
      if (f.m && rest.length) { const [a, b] = rest.length > 1 ? rest : [repo.head.branch, rest[0]]; repo.branches[b] = repo.branches[a]; delete repo.branches[a]; if (repo.head.branch === a) repo.head.branch = b; return {}; }
      if (rest.length) {
        const name = rest[0];
        if (!/^[\w./-]+$/.test(name) || name.startsWith('-')) return { err: `fatal: '${name}' is not a valid branch name\n` };
        if (name in repo.branches) return { err: `fatal: a branch named '${name}' already exists\n` };
        const at = rest[1] ? repo.resolve(rest[1]) : repo.headId();
        if (!at) return { err: `fatal: not a valid object name: '${rest[1] || repo.head.branch}'\n` };
        repo.branches[name] = at; return {};
      }
      const names = Object.keys(repo.branches).filter((b) => repo.branches[b] || b === repo.head.branch).sort();
      return { out: names.map((b) => (b === repo.head.branch ? `* ${b}` : `  ${b}`)).join('\n') + (f.a && repo.remote ? '\n' + Object.keys(repo.remote.branches).map((b) => `  remotes/origin/${b}`).join('\n') : '') + '\n' };
    },
    switch(sh, args, repo) {
      const { f, rest } = flagsOf(args);
      const create = f.c || f.b;
      const name = rest[0];
      if (!name) return { err: 'fatal: missing branch or commit argument\n' };
      if (create) {
        if (name in repo.branches && repo.branches[name] !== null) return { err: `fatal: a branch named '${name}' already exists\n` };
        repo.branches[name] = repo.headId(); repo.head = { branch: name };
        return { out: `Switched to a new branch '${name}'\n` };
      }
      let target = Object.prototype.hasOwnProperty.call(repo.branches, name) ? repo.branches[name] : undefined;
      if (target === undefined && repo.remote && repo.remote.branches[name] !== undefined) { repo.branches[name] = repo.remote.branches[name]; repo.upstream[name] = true; target = repo.branches[name]; }
      if (target === undefined) {
        const id = args.cmd === 'checkout' ? repo.resolve(name) : undefined;
        if (!id) return { err: args.cmd === 'checkout' ? `error: pathspec '${name}' did not match any file(s) known to git\n` : `fatal: invalid reference: ${name}\n` };
        if (repo.dirty()) return { err: 'error: Your local changes would be overwritten by checkout.\nPlease commit your changes or stash them before you switch branches.\n' };
        repo.checkoutTree(repo.commits[id].tree); repo.head = { detached: id };
        return { out: `Note: switching to '${name}'.\nYou are in 'detached HEAD' state.\nHEAD is now at ${id} ${repo.commits[id].msg}\n` };
      }
      if (name === repo.head.branch) return { out: `Already on '${name}'\n` };
      if (repo.dirty() && target !== repo.headId()) return { err: 'error: Your local changes would be overwritten by checkout.\nPlease commit your changes or stash them before you switch branches.\nAborting\n' };
      if (target !== repo.headId()) repo.checkoutTree(target ? repo.commits[target].tree : {});
      repo.head = { branch: name };
      return { out: `Switched to branch '${name}'\n` };
    },
    checkout(sh, args, repo) {
      const { rest } = flagsOf(args);
      if (args[0] === '--' || (rest[0] && !(rest[0] in repo.branches) && repo.resolve(rest[0]) === undefined && sh.node(rest[0]))) return SUB.restore(sh, args.filter((a) => a !== '--'), repo);
      const a = args.slice(); a.cmd = 'checkout';
      return SUB.switch(sh, a, repo);
    },
    restore(sh, args, repo) {
      const { f, rest } = flagsOf(args);
      if (!rest.length) return { err: 'fatal: you must specify path(s) to restore\n' };
      let err = '';
      relPaths(sh, repo, rest).forEach((pre, i) => {
        if (pre === null) return;
        if (f.staged || f.S) {
          const head = repo.headTree();
          const keys = new Set([...Object.keys(repo.index), ...Object.keys(head)].filter((p) => under(p, pre)));
          if (!keys.size) err += `error: pathspec '${rest[i]}' did not match any file(s) known to git\n`;
          keys.forEach((p) => { if (p in head) repo.index[p] = head[p]; else delete repo.index[p]; });
        } else {
          const keys = Object.keys(repo.index).filter((p) => under(p, pre));
          if (!keys.length) err += `error: pathspec '${rest[i]}' did not match any file(s) known to git\n`;
          keys.forEach((p) => repo.writeFile(p, repo.index[p]));
        }
      });
      return { err };
    },
    reset(sh, args, repo) {
      const { f, rest } = flagsOf(args);
      const id = repo.resolve(rest[0] || 'HEAD');
      if (!id) return { err: `fatal: ambiguous argument '${rest[0]}': unknown revision\n` };
      const tree = repo.commits[id].tree;
      if (f.hard) {
        const before = repo.headTree();
        for (const p of Object.keys(Object.assign({}, before, repo.index))) if (!(p in tree)) repo.removeFile(p);
        for (const [p, c] of Object.entries(tree)) repo.writeFile(p, c);
        repo.index = Object.assign({}, tree); repo.moveHead(id); repo.merging = null;
        return { out: `HEAD is now at ${id} ${repo.commits[id].msg}\n` };
      }
      repo.moveHead(id);
      if (!f.soft) repo.index = Object.assign({}, tree);
      repo.merging = null;
      return { out: f.soft ? '' : 'Unstaged changes after reset:\n' + repo.changes().unstaged.map(([k, p]) => `${k[0].toUpperCase()}\t${p}`).join('\n') + '\n' };
    },
    revert(sh, args, repo) {
      const id = repo.resolve(args.find((a) => !a.startsWith('-')) || 'HEAD');
      if (!id) return { err: 'fatal: bad revision\n' };
      if (repo.dirty()) return { err: 'error: your local changes would be overwritten by revert.\nhint: commit your changes or stash them to proceed.\n' };
      const c = repo.commits[id]; const parent = c.parents[0] ? repo.commits[c.parents[0]].tree : {};
      const tree = Object.assign({}, repo.headTree());
      for (const p of new Set([...Object.keys(parent), ...Object.keys(c.tree)])) {
        if (parent[p] === c.tree[p]) continue;
        if (parent[p] === undefined) delete tree[p]; else tree[p] = parent[p];
      }
      repo.checkoutTree(tree);
      const nid = repo.makeCommit(`Revert "${c.msg}"`, [repo.headId()], tree);
      repo.moveHead(nid);
      return { out: `[${repo.head.branch} ${nid}] Revert "${c.msg}"\n` };
    },
    merge(sh, args, repo) {
      const { f, rest } = flagsOf(args);
      if (f.abort) {
        if (!repo.merging) return { err: 'fatal: There is no merge to abort (MERGE_HEAD missing).\n' };
        const tree = repo.headTree(); const work = repo.work();
        for (const p of Object.keys(work)) if (!(p in tree) && repo.merging) repo.removeFile(p);
        repo.merging = null; repo.checkoutTree(tree); return {};
      }
      if (repo.merging) return { err: 'error: Merging is not possible because you have unmerged files.\n' };
      const name = rest[0];
      const id = name ? repo.resolve(name) : undefined;
      if (!id) return { err: `merge: ${name || ''} - not something we can merge\n` };
      return mergeInto(repo, id, name);
    },
    stash(sh, args, repo) {
      const sub = args[0] || 'push';
      if (sub === 'push' || sub === 'save' || sub === '-m') {
        if (!repo.dirty()) return { out: 'No local changes to save\n' };
        const work = repo.work(); const tracked = {};
        for (const p of new Set([...Object.keys(repo.index), ...Object.keys(repo.headTree())])) if (p in work) tracked[p] = work[p];
        repo.stash.unshift({ index: Object.assign({}, repo.index), work: tracked, on: repo.head.branch });
        const tree = repo.headTree();
        for (const p of Object.keys(tracked)) if (!(p in tree)) repo.removeFile(p);
        for (const [p, c] of Object.entries(tree)) repo.writeFile(p, c);
        repo.index = Object.assign({}, tree);
        return { out: `Saved working directory and index state WIP on ${repo.head.branch}: ${repo.headId()} ${repo.commits[repo.headId()].msg}\n` };
      }
      if (sub === 'list') return { out: repo.stash.map((s, i) => `stash@{${i}}: WIP on ${s.on}`).join('\n') + (repo.stash.length ? '\n' : '') };
      if (sub === 'pop' || sub === 'apply') {
        const s = repo.stash[0];
        if (!s) return { err: 'No stash entries found.\n' };
        for (const [p, c] of Object.entries(s.work)) repo.writeFile(p, c);
        for (const [p, c] of Object.entries(s.index)) if (!(p in repo.index) || repo.headTree()[p] === repo.index[p]) repo.index[p] = c;
        if (sub === 'pop') repo.stash.shift();
        return { out: statusText(repo) + (sub === 'pop' ? 'Dropped refs/stash@{0}\n' : '') };
      }
      if (sub === 'drop') { repo.stash.shift(); return { out: 'Dropped refs/stash@{0}\n' }; }
      return { err: `error: unknown subcommand: ${sub}\n` };
    },
    remote(sh, args, repo) {
      if (args[0] === 'add') { repo.remote = repo.remote || { branches: {} }; repo.remote.url = args[2]; return {}; }
      if (!repo.remote) return {};
      return { out: args[0] === '-v' ? `origin\t${repo.remote.url} (fetch)\norigin\t${repo.remote.url} (push)\n` : 'origin\n' };
    },
    push(sh, args, repo) {
      const { f, rest } = flagsOf(args);
      if (!repo.remote) return { err: "fatal: No configured push destination.\nUse 'git remote add origin <url>' first.\n" };
      const branch = rest[1] || repo.head.branch;
      (repo.remote.pending || []).forEach((fn) => fn(repo, true)); repo.remote.pending = [];
      if (rest[0] && rest[0] !== 'origin') return { err: `fatal: '${rest[0]}' does not appear to be a git repository\n` };
      if (!rest[1] && !repo.upstream[branch] && !(f.u || f['set-upstream'])) return { err: `fatal: The current branch ${branch} has no upstream branch.\nTo push the current branch and set the remote as upstream, use\n\n    git push -u origin ${branch}\n` };
      const local = repo.branches[branch];
      if (!local) return { err: `error: src refspec ${branch} does not match any\n` };
      const remote = repo.remote.branches[branch];
      if (remote && !repo.isAncestor(remote, local)) return { err: ` ! [rejected]        ${branch} -> ${branch} (fetch first)\nerror: failed to push some refs\nhint: Updates were rejected because the remote contains work that you do not\nhint: have locally. Use 'git pull' to get it, then push again.\n` };
      if (f.u || f['set-upstream']) repo.upstream[branch] = true;
      if (remote === local) return { out: 'Everything up-to-date\n' };
      repo.remote.branches[branch] = local;
      return { out: `To ${repo.remote.url}\n   ${remote ? `${remote}..${local}` : '* [new branch]     '}  ${branch} -> ${branch}\n` + (f.u ? `branch '${branch}' set up to track 'origin/${branch}'.\n` : '') };
    },
    fetch(sh, args, repo) {
      if (!repo.remote) return { err: "fatal: 'origin' does not appear to be a git repository\n" };
      const incoming = repo.remote.pending || [];
      incoming.forEach((fn) => fn(repo)); repo.remote.pending = [];
      return { out: incoming.length ? `From ${repo.remote.url}\n` : '' };
    },
    pull(sh, args, repo) {
      const r = SUB.fetch(sh, args, repo);
      if (r.err) return r;
      const branch = repo.head.branch;
      const remote = repo.remote.branches[branch];
      if (!remote) return { err: `There is no tracking information for the current branch.\n` };
      const m = mergeInto(repo, remote, `origin/${branch}`);
      return { out: (r.out || '') + (m.out || ''), err: m.err, ok: m.ok };
    },
    config() { return {}; },
    help() { return { out: 'Git commands here: init status add commit log show diff branch switch checkout restore reset revert merge stash remote push pull fetch rm\n' }; },
    clone(sh) { void sh; return { err: 'clone: not available in this pretend computer. The lessons set up remotes for you.\n' }; }
  };

  function treeDiff(a, b, deleted) {
    let out = '';
    for (const p of [...new Set([...Object.keys(a), ...Object.keys(b), ...(deleted || [])])].sort()) {
      const x = a[p]; const y = (deleted || []).includes(p) ? undefined : b[p];
      if (x === y) continue;
      out += `diff --git a/${p} b/${p}\n${x === undefined ? 'new file\n' : y === undefined ? 'deleted file\n' : ''}--- ${x === undefined ? '/dev/null' : 'a/' + p}\n+++ ${y === undefined ? '/dev/null' : 'b/' + p}\n`;
      out += diffLines(x || '', y || '').filter((l, i, arr) => l[0] !== ' ' || (arr[i - 1] && arr[i - 1][0] !== ' ') || (arr[i + 1] && arr[i + 1][0] !== ' ')).join('\n') + '\n';
    }
    return out;
  }

  Shell.addCommand('git', function (args) {
    const sub = args[0];
    if (!sub || sub === '--help' || sub === '-h') return SUB.help();
    if (sub === '--version' || sub === 'version') return { out: 'git version 2.47.0 (pretend)\n' };
    const fn = Object.prototype.hasOwnProperty.call(SUB, sub) ? SUB[sub] : null;
    if (!fn) return { err: `git: '${sub}' is not a git command. See 'git help'.\n` };
    const repo = sub === 'init' || sub === 'clone' || sub === 'config' || sub === 'help' ? null : findRepo(this);
    if (!repo && fn !== SUB.init && fn !== SUB.clone && fn !== SUB.config && fn !== SUB.help) return { err: 'fatal: not a git repository (or any of the parent directories): .git\n' };
    const r = fn(this, args.slice(1), repo) || {};
    if (r.err === ' ') r.err = ''; // a "soft" failure: stop && chains but print nothing extra
    return r;
  });

  /** For lessons: build a repository with history in a shell. */
  function setupRepo(sh, dir, steps) {
    sh.run(`mkdir -p '${dir}'`); const cwd = sh.cwd; sh.cwd = sh.abs(dir);
    sh.run('git init');
    for (const s of steps || []) sh.run(s);
    sh.cwd = cwd; sh.history = []; sh.last = null;
    return findRepo({ gitRepos: sh.gitRepos, cwd: sh.abs(dir), isDir: (p) => sh.isDir(p) });
  }

  root.OpenVim = Object.assign(root.OpenVim || {}, { Git: { findRepo, setupRepo, diffLines, Repo } });
})(typeof window !== 'undefined' ? window : globalThis);
