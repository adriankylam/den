/*!
 * A small pretend Unix shell for the Shell course: an in-memory file system
 * and the everyday commands, with pipes, redirection, && and ; and wildcards.
 * Nothing touches a real computer. No DOM code, so it runs in Node too.
 *
 *   const sh = new Shell({ files: { 'notes.txt': 'hi\n', src: { 'a.js': '' } }, cwd: '~' });
 *   sh.run('ls -a | wc -l')   // -> { out, err }
 */
(function (root) {
  'use strict';

  const HOME = '/home/ada';
  const isDir = (n) => n && n.type === 'dir';
  const mkdir = () => ({ type: 'dir', children: {} });
  const mkfile = (content) => ({ type: 'file', content: content || '' });

  /** Build a tree from a plain object: strings are files, objects are folders. */
  function build(obj) {
    const d = mkdir();
    for (const [k, v] of Object.entries(obj || {})) d.children[k] = typeof v === 'string' ? mkfile(v) : build(v);
    return d;
  }
  function clone(n) {
    if (!isDir(n)) return mkfile(n.content);
    const d = mkdir();
    for (const [k, v] of Object.entries(n.children)) d.children[k] = clone(v);
    return d;
  }

  function globToRe(g) {
    return new RegExp('^' + g.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\[!/g, '[^') + '$');
  }

  /** Split a line into words and operators, keeping track of what was quoted. */
  function tokenize(line) {
    const toks = []; let cur = null; let i = 0;
    const push = () => { if (cur) { toks.push(cur); cur = null; } };
    const word = () => (cur = cur || { w: '', quoted: false, glob: false });
    while (i < line.length) {
      const c = line[i];
      if (c === ' ' || c === '\t') { push(); i++; continue; }
      if (c === '#' && !cur) break;
      if (c === '|' && line[i + 1] === '|') { push(); toks.push({ op: '||' }); i += 2; continue; }
      if (c === '&' && line[i + 1] === '&') { push(); toks.push({ op: '&&' }); i += 2; continue; }
      if (c === '>' && line[i + 1] === '>') { push(); toks.push({ op: '>>' }); i += 2; continue; }
      if (c === '|' || c === ';' || c === '>' || c === '<') { push(); toks.push({ op: c }); i++; continue; }
      if (c === "'") { const j = line.indexOf("'", i + 1); if (j < 0) throw new Error('unexpected end of line: missing closing \''); word().w += line.slice(i + 1, j); cur.quoted = true; i = j + 1; continue; }
      if (c === '"') {
        let j = i + 1; let s = '';
        while (j < line.length && line[j] !== '"') { if (line[j] === '\\' && /["\\$`]/.test(line[j + 1] || '')) { s += line[j + 1]; j += 2; } else s += line[j++]; }
        if (j >= line.length) throw new Error('unexpected end of line: missing closing "');
        word().w += s; cur.quoted = true; i = j + 1; continue;
      }
      if (c === '\\' && i + 1 < line.length) { word().w += line[i + 1]; i += 2; continue; }
      word();
      if ((c === '*' || c === '?') ) cur.glob = true;
      if (c === '~' && cur.w === '' && (line[i + 1] === undefined || line[i + 1] === '/' || line[i + 1] === ' ')) { cur.w += HOME; i++; continue; }
      cur.w += c; i++;
    }
    push();
    return toks;
  }

  class Shell {
    constructor(opts) {
      opts = opts || {};
      this.root = mkdir();
      this.root.children.home = mkdir();
      this.root.children.home.children.ada = build(opts.files);
      if (opts.extra) for (const [k, v] of Object.entries(opts.extra)) this.root.children[k] = typeof v === 'string' ? mkfile(v) : build(v);
      this.cwd = this.abs(opts.cwd || '~');
      this.prev = this.cwd;
      this.history = [];
      this.last = null; // { line, cmds: [[name, ...args]], out, err }
      this.tty = true;
    }

    /* ---------- paths ---------- */

    abs(p) {
      if (p === '~' || p.startsWith('~/')) p = HOME + p.slice(1);
      const parts = (p.startsWith('/') ? p : (this.cwd || HOME) + '/' + p).split('/');
      const out = [];
      for (const s of parts) { if (!s || s === '.') continue; if (s === '..') out.pop(); else out.push(s); }
      return '/' + out.join('/');
    }
    node(p) {
      const a = this.abs(p);
      let n = this.root;
      for (const s of a.split('/').filter(Boolean)) { if (!isDir(n) || !n.children[s]) return null; n = n.children[s]; }
      return n;
    }
    parentOf(p) { const a = this.abs(p); const i = a.lastIndexOf('/'); return { dir: this.node(a.slice(0, i) || '/'), name: a.slice(i + 1), path: a }; }
    pretty(a) { return a === HOME ? '~' : a.startsWith(HOME + '/') ? '~' + a.slice(HOME.length) : a; }
    /** Is p a file / a folder? (used by lesson checks) */
    isFile(p) { const n = this.node(p); return !!n && n.type === 'file'; }
    isDir(p) { return isDir(this.node(p)); }
    read(p) { const n = this.node(p); return n && n.type === 'file' ? n.content : null; }
    list(p) { const n = this.node(p || '.'); return isDir(n) ? Object.keys(n.children).sort() : []; }
    get home() { return HOME; }

    glob(word) {
      const a = word.startsWith('/') ? word : word;
      const slash = a.lastIndexOf('/');
      const dirPart = slash >= 0 ? a.slice(0, slash + 1) : '';
      const pat = a.slice(slash + 1);
      if (/[*?]/.test(dirPart)) return [word];
      const dir = this.node(dirPart || '.');
      if (!isDir(dir)) return [word];
      const re = globToRe(pat);
      const hits = Object.keys(dir.children).filter((n) => re.test(n) && (pat.startsWith('.') || !n.startsWith('.'))).sort();
      return hits.length ? hits.map((h) => dirPart + h) : [word];
    }

    /* ---------- running ---------- */

    run(line) {
      line = String(line);
      if (line.trim()) this.history.push(line);
      let toks;
      try { toks = tokenize(line); } catch (e) { this.last = { line, cmds: [], out: '', err: 'shell: ' + e.message }; return this.last; }
      // Split into && / || / ; chains of pipelines.
      const chain = []; let cur = [];
      for (const t of toks) {
        if (t.op === '&&' || t.op === '||' || t.op === ';') { chain.push({ pipe: cur, then: t.op }); cur = []; } else cur.push(t);
      }
      chain.push({ pipe: cur, then: null });
      let out = ''; let err = ''; let ok = true; let skip = null; const cmds = [];
      for (const step of chain) {
        if (skip === '&&' && !ok) { skip = step.then; continue; }
        if (skip === '||' && ok) { skip = step.then; continue; }
        if (!step.pipe.length) { skip = step.then; continue; }
        const r = this.pipeline(step.pipe, cmds);
        out += r.out; err += r.err; ok = r.ok;
        skip = step.then;
      }
      this.last = { line, cmds, out, err };
      return this.last;
    }

    pipeline(toks, cmds) {
      // Split on |, then pull redirections out of each command.
      const stages = [[]];
      for (const t of toks) { if (t.op === '|') stages.push([]); else stages[stages.length - 1].push(t); }
      let input = null; let ok = true; let err = '';
      for (let s = 0; s < stages.length; s++) {
        const words = []; let redirect = null; let from = null;
        const st = stages[s];
        for (let i = 0; i < st.length; i++) {
          const t = st[i];
          if (t.op === '>' || t.op === '>>' || t.op === '<') {
            const target = st[i + 1];
            if (!target || target.op) return { out: '', err: 'shell: syntax error near unexpected token `newline\'\n', ok: false };
            if (t.op === '<') from = target.w; else redirect = { file: target.w, append: t.op === '>>' };
            i++; continue;
          }
          if (t.op) return { out: '', err: `shell: syntax error near unexpected token \`${t.op}'\n`, ok: false };
          if (t.glob && !t.quoted) words.push(...this.glob(t.w)); else words.push(t.w);
        }
        if (!words.length) return { out: '', err: 'shell: syntax error\n', ok: false };
        if (from !== null) {
          const n = this.node(from);
          if (!n) { err += `shell: ${from}: No such file or directory\n`; ok = false; input = ''; } else input = n.content;
        }
        cmds.push(words);
        this.tty = !redirect && s === stages.length - 1;
        const r = this.exec(words[0], words.slice(1), input);
        this.tty = true;
        err += r.err || '';
        ok = !r.err || r.ok === true;
        let out = r.out || '';
        if (redirect) {
          const { dir, name, path } = this.parentOf(redirect.file);
          if (!isDir(dir)) { err += `shell: ${redirect.file}: No such file or directory\n`; ok = false; out = ''; }
          else if (isDir(dir.children[name])) { err += `shell: ${redirect.file}: Is a directory\n`; ok = false; out = ''; }
          else {
            const prev = dir.children[name];
            dir.children[name] = mkfile((redirect.append && prev ? prev.content : '') + out);
            void path; out = '';
          }
        }
        input = out;
      }
      return { out: input || '', err, ok };
    }

    exec(name, args, stdin) {
      const fn = Object.prototype.hasOwnProperty.call(COMMANDS, name) ? COMMANDS[name] : null;
      if (!fn) return { err: `${name}: command not found\n` };
      try { return fn.call(this, args, stdin) || {}; } catch (e) { return { err: `${name}: ${e.message}\n` }; }
    }
  }

  /* ---------- commands ---------- */

  /** Split leading -flags from arguments: "-la" -> { l: true, a: true }. */
  function flags(args, withValue) {
    const f = {}; const rest = []; let done = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (done || !a.startsWith('-') || a === '-') { rest.push(a); continue; }
      if (a === '--') { done = true; continue; }
      if (/^-\d+$/.test(a)) { f.n = a.slice(1); continue; }
      if (a.startsWith('--')) { f[a.slice(2)] = true; continue; }
      for (let k = 1; k < a.length; k++) {
        const c = a[k];
        if (withValue && withValue.includes(c)) { f[c] = a.slice(k + 1) || args[++i]; break; }
        f[c] = true;
      }
    }
    return { f, rest };
  }
  const lines = (s) => { const l = s.split('\n'); if (l[l.length - 1] === '') l.pop(); return l; };
  const joinLines = (l) => (l.length ? l.join('\n') + '\n' : '');
  const noFile = (cmd, p) => `${cmd}: ${p}: No such file or directory\n`;

  function readInputs(sh, cmd, files, stdin) {
    if (!files.length) return { text: stdin || '', err: '' };
    let text = ''; let err = '';
    for (const p of files) {
      const n = sh.node(p);
      if (!n) err += noFile(cmd, p);
      else if (isDir(n)) err += `${cmd}: ${p}: Is a directory\n`;
      else text += n.content;
    }
    return { text, err };
  }

  function copyInto(sh, cmd, srcs, dest, move, recursive) {
    let err = '';
    const destNode = sh.node(dest);
    if (srcs.length > 1 && !isDir(destNode)) return { err: `${cmd}: target '${dest}' is not a directory\n` };
    for (const src of srcs) {
      const n = sh.node(src);
      if (!n) { err += `${cmd}: cannot stat '${src}': No such file or directory\n`; continue; }
      if (isDir(n) && !move && !recursive) { err += `${cmd}: -r not specified; omitting directory '${src}'\n`; continue; }
      const srcAbs = sh.abs(src);
      let target = isDir(destNode) ? sh.abs(dest) + '/' + srcAbs.split('/').pop() : sh.abs(dest);
      if (isDir(n) && (target + '/').startsWith(srcAbs + '/')) { err += `${cmd}: cannot ${move ? 'move' : 'copy'} '${src}' into itself\n`; continue; }
      const { dir, name } = sh.parentOf(target);
      if (!isDir(dir)) { err += `${cmd}: cannot create '${dest}': No such file or directory\n`; continue; }
      dir.children[name] = move ? n : clone(n);
      if (move) { const p = sh.parentOf(src); delete p.dir.children[p.name]; }
    }
    return { err };
  }

  const COMMANDS = {
    pwd() { return { out: this.cwd + '\n' }; },
    cd(args) {
      let to = args[0] || HOME;
      if (to === '-') to = this.prev;
      const n = this.node(to);
      if (!n) return { err: `cd: ${args[0]}: No such file or directory\n` };
      if (!isDir(n)) return { err: `cd: ${args[0]}: Not a directory\n` };
      this.prev = this.cwd; this.cwd = this.abs(to);
      return {};
    },
    ls(args) {
      const { f, rest } = flags(args);
      const targets = rest.length ? rest : ['.'];
      let out = ''; let err = '';
      const fmt = (name, n) => (f.l ? `${isDir(n) ? 'drwxr-xr-x' : '-rw-r--r--'} ada ${String(isDir(n) ? 4096 : n.content.length).padStart(5)} ${name}${f.F && isDir(n) ? '/' : ''}` : name + (f.F && isDir(n) ? '/' : ''));
      const files = []; const dirs = [];
      for (const t of targets) { const n = this.node(t); if (!n) err += `ls: cannot access '${t}': No such file or directory\n`; else if (isDir(n)) dirs.push([t, n]); else files.push(fmt(t, n)); }
      const sep = f.l || f['1'] || this.tty === false ? '\n' : '  ';
      if (files.length) out += files.join(sep) + '\n';
      dirs.forEach(([t, n], i) => {
        if (targets.length > 1) out += (out ? '\n' : '') + t + ':\n';
        let names = Object.keys(n.children).sort();
        if (!f.a && !f.A) names = names.filter((x) => !x.startsWith('.'));
        if (f.a) names = ['.', '..'].concat(names);
        if (f.r) names.reverse();
        const rows = names.map((x) => fmt(x, x === '.' || x === '..' ? mkdir() : n.children[x]));
        if (rows.length) out += rows.join(sep) + '\n';
        void i;
      });
      return { out, err };
    },
    mkdir(args) {
      const { f, rest } = flags(args);
      if (!rest.length) return { err: 'mkdir: missing operand\n' };
      let err = '';
      for (const p of rest) {
        if (f.p) {
          let n = this.root; let bad = false;
          for (const s of this.abs(p).split('/').filter(Boolean)) { if (!n.children[s]) n.children[s] = mkdir(); else if (!isDir(n.children[s])) { bad = true; break; } n = n.children[s]; }
          if (bad) err += `mkdir: cannot create directory '${p}': Not a directory\n`;
          continue;
        }
        const { dir, name } = this.parentOf(p);
        if (!isDir(dir)) err += `mkdir: cannot create directory '${p}': No such file or directory\n`;
        else if (dir.children[name]) err += `mkdir: cannot create directory '${p}': File exists\n`;
        else dir.children[name] = mkdir();
      }
      return { err };
    },
    touch(args) {
      if (!args.length) return { err: 'touch: missing file operand\n' };
      let err = '';
      for (const p of args) {
        const { dir, name } = this.parentOf(p);
        if (!isDir(dir)) err += `touch: cannot touch '${p}': No such file or directory\n`;
        else if (!dir.children[name]) dir.children[name] = mkfile('');
      }
      return { err };
    },
    cat(args, stdin) { const { f, rest } = flags(args); const r = readInputs(this, 'cat', rest, stdin); return { out: f.n ? joinLines(lines(r.text).map((l, i) => `${String(i + 1).padStart(6)}  ${l}`)) : r.text, err: r.err }; },
    echo(args) { const { f, rest } = flags(args); return { out: rest.join(' ') + (f.n ? '' : '\n') }; },
    head(args, stdin) { const { f, rest } = flags(args, 'n'); const r = readInputs(this, 'head', rest, stdin); return { out: joinLines(lines(r.text).slice(0, parseInt(f.n || 10, 10))), err: r.err }; },
    tail(args, stdin) { const { f, rest } = flags(args, 'n'); const r = readInputs(this, 'tail', rest, stdin); const n = parseInt(f.n || 10, 10); return { out: joinLines(n ? lines(r.text).slice(-n) : []), err: r.err }; },
    wc(args, stdin) {
      const { f, rest } = flags(args);
      const count = (t) => [lines(t).length, (t.match(/\S+/g) || []).length, t.length];
      const pick = (c) => (f.l ? [c[0]] : f.w ? [c[1]] : f.c ? [c[2]] : c);
      if (!rest.length) return { out: pick(count(stdin || '')).join(' ') + '\n' };
      let out = ''; let err = '';
      for (const p of rest) { const n = this.node(p); if (!n) err += noFile('wc', p); else if (isDir(n)) err += `wc: ${p}: Is a directory\n`; else out += pick(count(n.content)).join(' ') + ' ' + p + '\n'; }
      return { out, err };
    },
    cp(args) { const { f, rest } = flags(args); if (rest.length < 2) return { err: 'cp: missing destination file operand\n' }; return copyInto(this, 'cp', rest.slice(0, -1), rest[rest.length - 1], false, f.r || f.R); },
    mv(args) { const { rest } = flags(args); if (rest.length < 2) return { err: 'mv: missing destination file operand\n' }; return copyInto(this, 'mv', rest.slice(0, -1), rest[rest.length - 1], true, true); },
    rm(args) {
      const { f, rest } = flags(args);
      if (!rest.length) return { err: 'rm: missing operand\n' };
      let err = '';
      for (const p of rest) {
        const n = this.node(p);
        if (!n) { if (!f.f) err += `rm: cannot remove '${p}': No such file or directory\n`; continue; }
        if (isDir(n) && !(f.r || f.R)) { err += `rm: cannot remove '${p}': Is a directory\n`; continue; }
        const a = this.abs(p);
        if (a === '/' || (this.cwd + '/').startsWith(a + '/')) { err += `rm: refusing to remove '${p}'\n`; continue; }
        const { dir, name } = this.parentOf(p); delete dir.children[name];
      }
      return { err };
    },
    rmdir(args) {
      let err = '';
      for (const p of args) {
        const n = this.node(p);
        if (!n) err += `rmdir: failed to remove '${p}': No such file or directory\n`;
        else if (!isDir(n)) err += `rmdir: failed to remove '${p}': Not a directory\n`;
        else if (Object.keys(n.children).length) err += `rmdir: failed to remove '${p}': Directory not empty\n`;
        else { const { dir, name } = this.parentOf(p); delete dir.children[name]; }
      }
      return { err };
    },
    grep(args, stdin) {
      const { f, rest } = flags(args, 'e');
      const pattern = f.e != null ? f.e : rest.shift();
      if (pattern == null) return { err: 'usage: grep [-inrvcl] pattern [file...]\n' };
      let re;
      try { re = new RegExp(pattern.replace(/\\([|(){}+?])/g, '$1'), f.i ? 'i' : ''); } catch (e) { return { err: `grep: invalid pattern '${pattern}'\n` }; }
      const sources = [];
      let err = '';
      const walk = (p, n) => { if (isDir(n)) Object.keys(n.children).sort().forEach((k) => walk(p === '.' ? k : `${p}/${k}`, n.children[k])); else sources.push([p, n.content]); };
      if (!rest.length) { if (f.r) walk('.', this.node('.')); else sources.push([null, stdin || '']); }
      for (const p of rest) { const n = this.node(p); if (!n) err += noFile('grep', p); else if (isDir(n)) { if (f.r) walk(p, n); else err += `grep: ${p}: Is a directory\n`; } else sources.push([p, n.content]); }
      const many = sources.length > 1 || f.r;
      let out = ''; let any = false;
      for (const [p, text] of sources) {
        const hits = lines(text).map((l, i) => [l, i + 1]).filter(([l]) => re.test(l) !== !!f.v);
        if (hits.length) any = true;
        if (f.l) { if (hits.length) out += p + '\n'; continue; }
        if (f.c) { out += (many ? p + ':' : '') + hits.length + '\n'; continue; }
        for (const [l, n] of hits) out += (many ? p + ':' : '') + (f.n ? n + ':' : '') + l + '\n';
      }
      return { out, err, ok: any && !err };
    },
    sort(args, stdin) {
      const { f, rest } = flags(args);
      const r = readInputs(this, 'sort', rest, stdin);
      let l = lines(r.text);
      l.sort(f.n ? (a, b) => parseFloat(a) - parseFloat(b) || (a < b ? -1 : a > b ? 1 : 0) : (a, b) => (a < b ? -1 : a > b ? 1 : 0));
      if (f.r) l.reverse();
      if (f.u) l = l.filter((x, i) => i === 0 || x !== l[i - 1]);
      return { out: joinLines(l), err: r.err };
    },
    uniq(args, stdin) {
      const { f, rest } = flags(args);
      const r = readInputs(this, 'uniq', rest, stdin);
      const out = [];
      for (const l of lines(r.text)) { const last = out[out.length - 1]; if (last && last[0] === l) last[1]++; else out.push([l, 1]); }
      return { out: joinLines(out.map(([l, n]) => (f.c ? `${String(n).padStart(7)} ${l}` : l))), err: r.err };
    },
    find(args) {
      let start = '.'; let i = 0;
      if (args[0] && !args[0].startsWith('-')) { start = args[0]; i = 1; }
      let name = null; let type = null; let iname = false;
      for (; i < args.length; i++) {
        if (args[i] === '-name' || args[i] === '-iname') { iname = args[i] === '-iname'; name = args[++i]; } else if (args[i] === '-type') type = args[++i];
        else return { err: `find: unknown predicate '${args[i]}'\n` };
      }
      const n = this.node(start);
      if (!n) return { err: `find: '${start}': No such file or directory\n` };
      const re = name ? new RegExp(globToRe(name).source, iname ? 'i' : '') : null;
      const out = [];
      const walk = (p, node, base) => {
        if ((!re || re.test(base)) && (!type || (type === 'd') === isDir(node))) out.push(p);
        if (isDir(node)) Object.keys(node.children).sort().forEach((k) => walk(`${p}/${k}`, node.children[k], k));
      };
      walk(start.replace(/\/$/, '') || '/', n, start.split('/').filter(Boolean).pop() || start);
      return { out: joinLines(out) };
    },
    tree(args) {
      const start = args[0] || '.';
      const n = this.node(start);
      if (!isDir(n)) return { err: `tree: ${start}: not a directory\n` };
      const out = [start]; let dirs = 0; let files = 0;
      const walk = (node, prefix) => {
        const names = Object.keys(node.children).filter((k) => !k.startsWith('.')).sort();
        names.forEach((k, i) => {
          const last = i === names.length - 1; const c = node.children[k];
          out.push(prefix + (last ? '└── ' : '├── ') + k);
          if (isDir(c)) { dirs++; walk(c, prefix + (last ? '    ' : '│   ')); } else files++;
        });
      };
      walk(n, '');
      out.push('', `${dirs} director${dirs === 1 ? 'y' : 'ies'}, ${files} file${files === 1 ? '' : 's'}`);
      return { out: joinLines(out) };
    },
    history() { return { out: joinLines(this.history.map((h, i) => `${String(i + 1).padStart(5)}  ${h}`)) }; },
    whoami() { return { out: 'ada\n' }; },
    date() { return { out: new Date().toString().replace(/ \(.*\)$/, '') + '\n' }; },
    help() { return { out: 'Commands: ' + Object.keys(COMMANDS).filter((c) => c !== 'help').sort().join(' ') + '\nAlso: | pipes, > and >> to save output, && and ; to chain, * and ? wildcards.\n' }; },
    clear() { return { clear: true }; },
    man(args) { return { out: `No manual here, but ${args[0] ? `"${args[0]}"` : 'every command'} is in the cheat sheet. Most real commands also take --help.\n` }; }
  };

  /** Add a command to every shell (the Git course adds git). fn(args, stdin) runs with this = the shell. */
  Shell.addCommand = (name, fn) => { COMMANDS[name] = fn; };
  Shell.flags = flags;
  Shell.globToRe = globToRe;

  root.OpenVim = Object.assign(root.OpenVim || {}, { Shell, shellTokenize: tokenize });
})(typeof window !== 'undefined' ? window : globalThis);
