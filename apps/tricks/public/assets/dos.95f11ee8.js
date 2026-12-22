/*!
 * A small pretend Windows Command Prompt (cmd.exe) for the Command Prompt
 * course: a C: drive in memory and the classic DOS commands (dir, cd, md, rd,
 * type, copy, move, ren, del, find, findstr, sort, tree, attrib, set...), with
 * pipes, redirection, & && || and * ? wildcards. Names are case-insensitive,
 * as on Windows. Nothing touches a real computer. No DOM code.
 *
 *   const c = new Cmd({ files: { 'notes.txt': 'hi\n', Documents: {} } });
 *   c.run('dir /b | sort')   // -> { out, err }
 */
(function (root) {
  'use strict';

  const HOME = 'C:\\Users\\ada';
  const isDir = (n) => !!n && n.type === 'dir';
  const mkdir = () => ({ type: 'dir', children: {} });
  const mkfile = (content) => ({ type: 'file', content: content || '' });
  const STAMP = '12/10/2026  09:00 AM';
  const SERIAL = '1A2B-3C4D';
  const NOT_FOUND = 'The system cannot find the file specified.\n';
  const NO_PATH = 'The system cannot find the path specified.\n';
  const SYNTAX = 'The syntax of the command is incorrect.\n';

  function build(obj) {
    const d = mkdir();
    for (const [k, v] of Object.entries(obj || {})) {
      const hidden = k.startsWith('!');
      const name = hidden ? k.slice(1) : k;
      d.children[name] = typeof v === 'string' ? mkfile(v) : build(v);
      if (hidden) d.children[name].hidden = true;
    }
    return d;
  }
  function clone(n) {
    if (!isDir(n)) return Object.assign(mkfile(n.content), n.hidden ? { hidden: true } : {});
    const d = mkdir();
    for (const [k, v] of Object.entries(n.children)) d.children[k] = clone(v);
    return d;
  }
  /** Find a child by name, ignoring case. Returns the stored name or null. */
  const findName = (dir, name) => (isDir(dir) ? Object.keys(dir.children).find((k) => k.toLowerCase() === String(name).toLowerCase()) || null : null);
  const sortNames = (names) => names.slice().sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  const wildRe = (pat) => new RegExp('^' + pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
  const hasWild = (s) => /[*?]/.test(s);
  const size = (n) => (isDir(n) ? 0 : n.content.length);
  const commas = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const pad = (s, w) => (String(s).length >= w ? String(s) : ' '.repeat(w - String(s).length) + s);

  /** Words and operators. Quotes group words; ^ escapes the next character. */
  function tokenize(line) {
    const toks = []; let cur = null; let i = 0;
    const push = () => { if (cur) { toks.push(cur); cur = null; } };
    const word = () => (cur = cur || { w: '', quoted: false });
    while (i < line.length) {
      const c = line[i];
      if (c === ' ' || c === '\t') { push(); i++; continue; }
      if (c === '^' && i + 1 < line.length) { word().w += line[i + 1]; i += 2; continue; }
      if (c === '"') { const j = line.indexOf('"', i + 1); const end = j < 0 ? line.length : j; word().w += line.slice(i + 1, end); cur.quoted = true; i = end + 1; continue; }
      if (c === '&' && line[i + 1] === '&') { push(); toks.push({ op: '&&' }); i += 2; continue; }
      if (c === '|' && line[i + 1] === '|') { push(); toks.push({ op: '||' }); i += 2; continue; }
      if (c === '2' && line[i + 1] === '>' && !cur) { push(); const app = line[i + 2] === '>'; toks.push({ op: app ? '2>>' : '2>' }); i += app ? 3 : 2; continue; }
      if (c === '>' && line[i + 1] === '>') { push(); toks.push({ op: '>>' }); i += 2; continue; }
      if (c === '&' || c === '|' || c === '>' || c === '<') { push(); toks.push({ op: c }); i++; continue; }
      // "/x" right after a word starts a new word (dir/b, cd/d), as cmd does.
      if (c === '/' && cur && !cur.quoted && i > 0 && line[i - 1] !== ' ' && /^[A-Za-z]+$/.test(cur.w) && toks.length === 0) { push(); }
      word().w += c; i++;
    }
    push();
    return toks;
  }

  class Cmd {
    constructor(opts) {
      opts = opts || {};
      this.drive = mkdir();
      this.drive.children.Users = mkdir();
      this.drive.children.Users.children.ada = build(opts.files);
      this.drive.children.Windows = build({ System32: { 'drivers': { etc: { hosts: '127.0.0.1 localhost\n' } } }, 'win.ini': '; for 16-bit app support\n' });
      if (opts.extra) for (const [k, v] of Object.entries(opts.extra)) this.drive.children[k] = typeof v === 'string' ? mkfile(v) : build(v);
      this.env = { USERNAME: 'ada', USERPROFILE: HOME, COMPUTERNAME: 'LAPTOP', OS: 'Windows_NT', TEMP: HOME + '\\AppData\\Local\\Temp', PATH: 'C:\\Windows\\system32;C:\\Windows', HOMEDRIVE: 'C:', SYSTEMROOT: 'C:\\Windows' };
      this.cwd = this.abs(opts.cwd || HOME);
      this.history = [];
      this.last = null; // { line, cmds: [[name, ...args]], out, err }
      this.isCmd = true;
    }

    /* ---------- paths ---------- */

    /** A full path like C:\Users\ada, with the real letter case where it exists. */
    abs(p) {
      p = String(p == null ? '.' : p).replace(/\//g, '\\');
      if (/^[a-z]:/i.test(p)) { if (p[0].toUpperCase() !== 'C') return null; p = p.slice(2); if (!p.startsWith('\\')) p = this.cwd.slice(2) + '\\' + p; }
      const parts = (p.startsWith('\\') ? p : this.cwd.slice(2) + '\\' + p).split('\\');
      const out = []; let n = this.drive;
      for (const s of parts) {
        if (!s || s === '.') continue;
        if (s === '..') { out.pop(); n = this.walk(out); continue; }
        const real = n ? findName(n, s) : null;
        out.push(real || s);
        n = real ? n.children[real] : null;
      }
      return 'C:\\' + out.join('\\');
    }
    walk(parts) { let n = this.drive; for (const s of parts) { const k = findName(n, s); if (!k) return null; n = n.children[k]; } return n; }
    node(p) { const a = this.abs(p); return a ? this.walk(a.slice(3).split('\\').filter(Boolean)) : null; }
    parentOf(p) {
      const a = this.abs(p); if (!a) return { dir: null, name: '', path: p };
      const i = a.lastIndexOf('\\'); const dirPath = i <= 2 ? 'C:\\' : a.slice(0, i);
      return { dir: this.node(dirPath), dirPath, name: a.slice(i + 1), path: a };
    }
    pretty(a) { return a; }
    isFile(p) { const n = this.node(p); return !!n && n.type === 'file'; }
    isDir(p) { return isDir(this.node(p)); }
    read(p) { const n = this.node(p); return n && n.type === 'file' ? n.content : null; }
    /** Names in a folder (hidden ones too), for checks and the file tree. */
    list(p) { const n = this.node(p || '.'); return isDir(n) ? sortNames(Object.keys(n.children)) : []; }
    hidden(p) { const n = this.node(p); return !!n && !!n.hidden; }
    get home() { return HOME; }

    /** Files and folders matching a path that may end in * or ?. */
    match(p, opts) {
      opts = opts || {};
      const w = String(p).replace(/\//g, '\\');
      const i = w.lastIndexOf('\\');
      const dirPart = i >= 0 ? w.slice(0, i + 1) : (/^[a-z]:/i.test(w) ? w.slice(0, 2) : '');
      let pat = w.slice(dirPart.length);
      const dir = this.node(dirPart || '.');
      if (!isDir(dir)) return { dir: null, hits: [] };
      if (pat === '*.*') pat = '*';
      const re = wildRe(pat);
      const hits = sortNames(Object.keys(dir.children)).filter((k) => re.test(k) && (opts.hidden || !dir.children[k].hidden));
      return { dir, dirPath: this.abs(dirPart || '.'), hits };
    }

    /* ---------- running ---------- */

    expand(line) {
      return line.replace(/%([A-Za-z_][\w]*)%/g, (m, k) => {
        const key = Object.keys(this.env).find((e) => e.toLowerCase() === k.toLowerCase());
        if (key) return this.env[key];
        if (k.toLowerCase() === 'cd') return this.cwd;
        if (k.toLowerCase() === 'date') return 'Thu 12/10/2026';
        if (k.toLowerCase() === 'time') return '9:00:00.00';
        return m;
      });
    }

    run(line) {
      line = String(line);
      if (line.trim()) this.history.push(line);
      let toks;
      try { toks = tokenize(this.expand(line)); } catch (e) { this.last = { line, cmds: [], out: '', err: e.message + '\n' }; return this.last; }
      const chain = []; let cur = [];
      for (const t of toks) {
        if (t.op === '&&' || t.op === '||' || t.op === '&') { chain.push({ pipe: cur, then: t.op }); cur = []; } else cur.push(t);
      }
      chain.push({ pipe: cur, then: null });
      let out = ''; let err = ''; let ok = true; let skip = null; const cmds = [];
      for (const step of chain) {
        if (skip === '&&' && !ok) { skip = step.then; continue; }
        if (skip === '||' && ok) { skip = step.then; continue; }
        if (!step.pipe.length) { if (step.then) { err += `${step.then} was unexpected at this time.\n`; ok = false; break; } skip = step.then; continue; }
        const r = this.pipeline(step.pipe, cmds);
        out += r.out; err += r.err; ok = r.ok;
        skip = step.then;
      }
      this.last = { line, cmds, out, err };
      return this.last;
    }

    writeFile(target, text, append) {
      if (/^nul$/i.test(target)) return '';
      const { dir, name } = this.parentOf(target);
      if (!isDir(dir) || !name) return NO_PATH;
      const k = findName(dir, name);
      if (k && isDir(dir.children[k])) return 'Access is denied.\n';
      const prev = k ? dir.children[k] : null;
      const hidden = prev && prev.hidden;
      if (k && k !== name) delete dir.children[k];
      dir.children[k || name] = mkfile((append && prev ? prev.content : '') + text);
      if (hidden) dir.children[k || name].hidden = true;
      return '';
    }

    pipeline(toks, cmds) {
      const stages = [[]];
      for (const t of toks) { if (t.op === '|') stages.push([]); else stages[stages.length - 1].push(t); }
      let input = null; let ok = true; let err = '';
      for (let s = 0; s < stages.length; s++) {
        const words = []; let redirect = null; let from = null; let errTo = null;
        const st = stages[s];
        for (let i = 0; i < st.length; i++) {
          const t = st[i];
          if (t.op === '>' || t.op === '>>' || t.op === '<' || t.op === '2>' || t.op === '2>>') {
            const target = st[i + 1];
            if (!target || target.op) return { out: '', err: SYNTAX, ok: false };
            if (t.op === '<') from = target.w; else if (t.op[0] === '2') errTo = target.w; else redirect = { file: target.w, append: t.op === '>>' };
            i++; continue;
          }
          if (t.op) return { out: '', err: `${t.op} was unexpected at this time.\n`, ok: false };
          words.push(t.w);
        }
        if (!words.length) return { out: '', err: s ? 'The syntax of the command is incorrect.\n' : '', ok: !s };
        if (from !== null) {
          const n = /^nul$/i.test(from) ? mkfile('') : this.node(from);
          if (!n || isDir(n)) { err += NOT_FOUND; ok = false; input = ''; } else input = n.content;
        }
        // "cd.." and "dir\" work in cmd: split the name off at the first . \ or /.
        const m = /^([A-Za-z][\w-]*)([.\\/].*)$/.exec(words[0]);
        if (m && !/\.(exe|bat|cmd|com)$/i.test(words[0])) words.splice(0, 1, m[1], m[2]);
        const name = words[0].toLowerCase();
        const args = words.slice(1);
        cmds.push([name, ...args]);
        const r = this.exec(name, args, input, words[0]);
        let out = r.out || '';
        if (r.err) { if (errTo === null) err += r.err; else if (!/^nul$/i.test(errTo)) this.writeFile(errTo, r.err, false); }
        ok = !r.err || r.ok === true;
        if (redirect) {
          const e = this.writeFile(redirect.file, out, redirect.append);
          if (e) { err += e; ok = false; }
          out = '';
        }
        input = out;
      }
      return { out: input || '', err, ok };
    }

    exec(name, args, stdin, typed) {
      const fn = Object.prototype.hasOwnProperty.call(COMMANDS, name) ? COMMANDS[ALIAS[name] || name] : null;
      if (!fn) return { err: `'${typed}' is not recognized as an internal or external command,\noperable program or batch file.\n` };
      if (args.includes('/?')) return { out: (HELP[ALIAS[name] || name] || 'No help for this command here.') + '\n' };
      try { return fn.call(this, args, stdin) || {}; } catch (e) { return { err: e.message + '\n' }; }
    }
  }

  /** Split /switches (case-insensitive) from arguments. "/a:-d" -> { a: ':-d' } */
  function switches(args) {
    const sw = {}; const rest = [];
    for (const a of args) {
      const m = /^\/([a-z?])(.*)$/i.exec(a);
      if (m && !/[\\]/.test(a.slice(1))) sw[m[1].toLowerCase()] = m[2] === '' ? true : m[2].replace(/^:/, '');
      else rest.push(a);
    }
    return { sw, rest };
  }

  const ALIAS = { chdir: 'cd', mkdir: 'md', rmdir: 'rd', erase: 'del', rename: 'ren' };

  const HELP = {
    cd: 'Displays the name of or changes the current directory.\n\nCD [path]\nCD ..     Goes up one folder.\nCD \\      Goes to the top of the drive.',
    dir: 'Displays a list of files and subdirectories in a directory.\n\nDIR [path] [/A] [/B] [/S] [/W]\n  /A  Show hidden files too (/AD folders only, /A-D files only)\n  /B  Bare format: names only\n  /S  Include all subfolders\n  /W  Wide list',
    md: 'Creates a directory.\n\nMD path   (creates any missing folders on the way)',
    rd: 'Removes a directory.\n\nRD path [/S] [/Q]\n  /S  Remove everything inside too\n  /Q  Don\'t ask to confirm',
    type: 'Displays the contents of a text file.\n\nTYPE file',
    copy: 'Copies one or more files to another location.\n\nCOPY source [destination]\nCOPY a.txt+b.txt both.txt   joins files',
    move: 'Moves files and renames files and directories.\n\nMOVE source destination',
    ren: 'Renames a file or files.\n\nREN old new   (wildcards work: REN *.txt *.bak)',
    del: 'Deletes one or more files.\n\nDEL files [/Q] [/S]\n  /Q  Quiet: don\'t ask about wildcards\n  /S  Also from all subfolders',
    echo: 'Displays messages.\n\nECHO text\nECHO.   prints an empty line',
    find: 'Searches for a text string in a file or files.\n\nFIND [/I] [/C] [/V] [/N] "string" [file...]\n  /I  Ignore case   /C  Count matching lines\n  /V  Lines that do NOT match   /N  Show line numbers',
    findstr: 'Searches for strings in files.\n\nFINDSTR [/I] [/S] [/N] [/C:"phrase"] words [files]\n  Several words match a line with ANY of them.\n  /I  Ignore case   /S  Search subfolders   /N  Line numbers\n  /C:"a b"  Search for the exact phrase',
    sort: 'Sorts input.\n\nSORT [/R] [file]\n  /R  Reverse order',
    more: 'Displays output one screen at a time.\n\ncommand | MORE   or   MORE < file',
    tree: 'Graphically displays the folder structure.\n\nTREE [path] [/F]\n  /F  Show the files in each folder',
    attrib: 'Displays or changes file attributes.\n\nATTRIB [+H | -H] [file]\n  +H  Hide a file   -H  Unhide it',
    set: 'Displays or sets environment variables.\n\nSET          show all\nSET NAME=value\nUse a variable as %NAME%',
    cls: 'Clears the screen.',
    ver: 'Displays the Windows version.',
    help: 'Lists the commands. HELP command shows help for one (same as command /?).'
  };

  /** The dir listing for one folder. */
  function dirListing(c, dirPath, dir, names, sw) {
    const files = names.filter((k) => !isDir(dir.children[k]));
    const dirs = names.filter((k) => isDir(dir.children[k]));
    if (sw.b) return names.map((k) => (sw.s ? dirPath.replace(/\\$/, '') + '\\' + k : k)).join('\n') + (names.length ? '\n' : '');
    let out = ` Directory of ${dirPath}\n\n`;
    if (sw.w) {
      const cells = names.map((k) => (isDir(dir.children[k]) ? `[${k}]` : k));
      const width = Math.max(...cells.map((x) => x.length), 1) + 2;
      for (let i = 0; i < cells.length; i += 4) out += cells.slice(i, i + 4).map((x) => x.padEnd(width)).join('').trimEnd() + '\n';
    } else {
      const showDots = dirPath !== 'C:\\' && sw._all && sw._pat === '*';
      if (showDots) out += `${STAMP}    <DIR>          .\n${STAMP}    <DIR>          ..\n`;
      for (const k of names) {
        const n = dir.children[k];
        out += isDir(n) ? `${STAMP}    <DIR>          ${k}\n` : `${STAMP}    ${pad(commas(size(n)), 14)} ${k}\n`;
      }
    }
    const bytes = files.reduce((s, k) => s + size(dir.children[k]), 0);
    out += `${pad(files.length, 16)} File(s) ${pad(commas(bytes), 14)} bytes\n`;
    return { text: out, files: files.length, dirs: dirs.length + (sw._all && sw._pat === '*' && dirPath !== 'C:\\' ? 2 : 0), bytes };
  }

  const COMMANDS = {
    help() {
      return { out: 'For more information on a specific command, type HELP command-name\n' + Object.keys(HELP).sort().map((k) => k.toUpperCase().padEnd(10) + HELP[k].split('\n')[0]).join('\n') + '\n' };
    },
    ver() { return { out: '\nMicrosoft Windows [Version 10.0.26100]\n' }; },
    whoami() { return { out: 'laptop\\ada\n' }; },
    hostname() { return { out: 'LAPTOP\n' }; },
    cls() { return {}; },
    title() { return {}; },
    date(args) { return args.some((a) => /^\/t$/i.test(a)) ? { out: 'Thu 12/10/2026\n' } : { out: 'The current date is: Thu 12/10/2026\n' }; },
    time(args) { return args.some((a) => /^\/t$/i.test(a)) ? { out: '09:00 AM\n' } : { out: 'The current time is:  9:00:00.00\n' }; },
    exit() { return { out: '(This pretend prompt stays open. In a real window, exit closes it.)\n' }; },
    echo(args) {
      if (!args.length) return { out: 'ECHO is on.\n' };
      const text = args.join(' ');
      if (/^\.$/.test(args[0]) && args.length === 1) return { out: '\n' };
      if (/^(on|off)$/i.test(text)) return {};
      return { out: text.replace(/^\./, '') + '\n' };
    },
    cd(args) {
      const { rest } = switches(args);
      const p = rest.join(' ');
      if (!p) return { out: this.cwd + '\n' };
      if (/^[a-z]:$/i.test(p)) return p[0].toUpperCase() === 'C' ? { out: this.cwd + '\n' } : { err: NO_PATH };
      const a = this.abs(p);
      if (!a || !this.isDir(a)) return { err: this.isFile(a || '') ? 'The directory name is invalid.\n' : NO_PATH };
      this.cwd = a;
      return {};
    },
    dir(args) {
      const { sw, rest } = switches(args);
      const a = typeof sw.a === 'string' ? sw.a.toLowerCase() : sw.a ? '' : null;
      const keep = (n) => (a === null ? !n.hidden : a.includes('-d') ? !isDir(n) : a.includes('d') ? isDir(n) : a.includes('h') ? !!n.hidden : true);
      const target = rest.join(' ') || '.';
      sw._all = a === '' || a === null;
      let header = sw.b ? '' : ` Volume in drive C has no label.\n Volume Serial Number is ${SERIAL}\n\n`;
      let out = ''; let total = { files: 0, dirs: 0, bytes: 0, n: 0 };
      const visit = (dirPath, pat) => {
        const res = this.match(dirPath.replace(/\\$/, '') + '\\' + pat, { hidden: true });
        if (!res.dir) return;
        const names = res.hits.filter((k) => keep(res.dir.children[k]));
        if (names.length || !sw.s) {
          const r = dirListing(this, res.dirPath, res.dir, names, sw);
          if (typeof r === 'string') out += r;
          else { out += (out && !sw.b ? '\n' : '') + r.text; total.files += r.files; total.dirs += r.dirs; total.bytes += r.bytes; total.n += names.length; }
        }
        if (sw.s) for (const k of sortNames(Object.keys(res.dir.children))) if (isDir(res.dir.children[k]) && (a !== null || !res.dir.children[k].hidden)) visit(res.dirPath.replace(/\\$/, '') + '\\' + k, pat);
      };
      let start = target; let pat = '*';
      const setPat = () => { sw._pat = pat === '*.*' ? '*' : pat; };
      const n = this.node(target);
      if (!isDir(n)) {
        const w = target.replace(/\//g, '\\'); const i = w.lastIndexOf('\\');
        start = i >= 0 ? (w.slice(0, i) || '\\') : '.'; pat = w.slice(i + 1) || '*';
        if (!this.isDir(start)) return { err: sw.b ? 'File Not Found\n' : header + NO_PATH.replace(/\n$/, '') + '\n' };
      }
      setPat();
      visit(this.abs(start), pat);
      if (sw.b) return out ? { out } : { err: 'File Not Found\n' };
      const matched = sw.s ? total.n : (this.match(this.abs(start).replace(/\\$/, '') + '\\' + pat, { hidden: true }).hits.filter((k) => keep(this.node(this.abs(start) + '\\' + k))).length);
      if (!matched && !isDir(n)) return { out: header + ` Directory of ${this.abs(start)}\n\n`, err: 'File Not Found\n' };
      if (sw.s) out += `\n     Total Files Listed:\n${pad(total.files, 16)} File(s) ${pad(commas(total.bytes), 14)} bytes\n`;
      out += `${pad(total.dirs, 16)} Dir(s)  12,345,678,912 bytes free\n`;
      return { out: header + out };
    },
    md(args) {
      if (!args.length) return { err: SYNTAX };
      let err = '';
      for (const p of args) {
        const a = this.abs(p); if (!a) { err += NO_PATH; continue; }
        if (this.node(a)) { err += `A subdirectory or file ${p} already exists.\n`; continue; }
        let n = this.drive;
        for (const s of a.slice(3).split('\\').filter(Boolean)) {
          const k = findName(n, s);
          if (k && !isDir(n.children[k])) { err += NO_PATH; break; }
          if (!k) n.children[s] = mkdir();
          n = n.children[k || s];
        }
      }
      return { err };
    },
    rd(args) {
      const { sw, rest } = switches(args);
      if (!rest.length) return { err: SYNTAX };
      let err = '';
      for (const p of rest) {
        const { dir, name } = this.parentOf(p);
        const k = findName(dir, name);
        const n = k ? dir.children[k] : null;
        if (!n) { err += NOT_FOUND; continue; }
        if (!isDir(n)) { err += 'The directory name is invalid.\n'; continue; }
        if (Object.keys(n.children).length && !sw.s) { err += 'The directory is not empty.\n'; continue; }
        if ((this.cwd + '\\').toLowerCase().startsWith(this.abs(p).toLowerCase() + '\\')) { err += 'The process cannot access the file because it is being used by another process.\n'; continue; }
        delete dir.children[k];
      }
      return { err };
    },
    type(args) {
      if (!args.length) return { err: SYNTAX };
      let out = ''; let err = '';
      for (const p of args) {
        const res = hasWild(p) ? this.match(p) : null;
        const list = res ? res.hits.filter((k) => !isDir(res.dir.children[k])).map((k) => res.dirPath.replace(/\\$/, '') + '\\' + k) : [p];
        if (!list.length) { err += NOT_FOUND; continue; }
        for (const f of list) {
          if (/^nul$/i.test(f)) continue;
          const n = this.node(f);
          if (!n) err += NOT_FOUND;
          else if (isDir(n)) err += 'Access is denied.\n';
          else { if (list.length > 1 || args.length > 1) out += `\n${f.split('\\').pop()}\n\n\n`; out += n.content; }
        }
      }
      return { out, err };
    },
    more(args, stdin) {
      if (args.length) { const n = this.node(args[0]); if (!n || isDir(n)) return { err: `Cannot access file ${this.abs(args[0])}\n` }; return { out: n.content }; }
      return { out: stdin || '' };
    },
    copy(args) {
      const { sw, rest } = switches(args);
      void sw;
      if (!rest.length) return { err: SYNTAX };
      const srcArg = rest[0]; const dest = rest[1];
      // copy a+b c joins files.
      if (srcArg.includes('+')) {
        const parts = srcArg.split('+').filter(Boolean);
        let text = '';
        for (const p of parts) { const n = this.node(p); if (!n || isDir(n)) return { err: NOT_FOUND + '        0 file(s) copied.\n' }; text += n.content; }
        const e = this.writeFile(dest || parts[0], text, false);
        return e ? { err: e } : { out: parts.map((p) => p).join('\n') + '\n        1 file(s) copied.\n' };
      }
      const res = this.match(srcArg);
      let sources = res.dir ? res.hits.filter((k) => !isDir(res.dir.children[k])) : [];
      if (!hasWild(srcArg)) {
        const n = this.node(srcArg);
        if (isDir(n)) { const r2 = this.match(srcArg.replace(/[\\/]$/, '') + '\\*'); res.dir = r2.dir; res.dirPath = r2.dirPath; sources = r2.hits.filter((k) => !isDir(r2.dir.children[k])); }
        else if (!n) sources = [];
      }
      if (!sources.length) return { err: NOT_FOUND + '        0 file(s) copied.\n' };
      const destNode = dest ? this.node(dest) : this.node('.');
      const intoDir = isDir(destNode);
      if (!intoDir && sources.length > 1 && !hasWild(dest || '')) {
        // Several files into one file: joined, like cmd.
        const text = sources.map((k) => res.dir.children[k].content).join('');
        const e = this.writeFile(dest, text, false); if (e) return { err: e };
        return { out: sources.join('\n') + '\n        1 file(s) copied.\n' };
      }
      let count = 0;
      for (const k of sources) {
        let target;
        if (intoDir) target = (dest ? this.abs(dest) : this.cwd).replace(/\\$/, '') + '\\' + k;
        else if (hasWild(dest)) target = this.abs(dest.replace(/[^\\/]*$/, '') + renameWild(k, dest.split(/[\\/]/).pop()));
        else target = dest;
        if (this.abs(target).toLowerCase() === (res.dirPath.replace(/\\$/, '') + '\\' + k).toLowerCase()) return { err: 'The file cannot be copied onto itself.\n        0 file(s) copied.\n' };
        const e = this.writeFile(target, res.dir.children[k].content, false);
        if (e) return { err: e };
        count++;
      }
      return { out: (sources.length > 1 ? sources.join('\n') + '\n' : '') + `        ${count} file(s) copied.\n` };
    },
    move(args) {
      const { rest } = switches(args);
      if (rest.length < 2) return { err: SYNTAX };
      const [srcArg, dest] = rest;
      const res = this.match(srcArg, { hidden: true });
      const names = hasWild(srcArg) ? res.hits.filter((k) => !isDir(res.dir.children[k])) : res.hits;
      if (!res.dir || !names.length) return { err: NOT_FOUND };
      const destNode = this.node(dest);
      if (names.length > 1 && !isDir(destNode)) return { err: 'Cannot move multiple files to a single file.\n' };
      for (const k of names) {
        const n = res.dir.children[k];
        let toDir; let toName;
        if (isDir(destNode)) { toDir = destNode; toName = k; }
        else { const p = this.parentOf(dest); if (!isDir(p.dir)) return { err: NO_PATH }; toDir = p.dir; toName = p.name; }
        const existing = findName(toDir, toName);
        if (existing && toDir.children[existing] !== n) { if (isDir(toDir.children[existing]) || isDir(n)) return { err: 'Access is denied.\n' }; delete toDir.children[existing]; }
        if (isDir(n) && (this.abs(dest) + '\\').toLowerCase().startsWith((res.dirPath.replace(/\\$/, '') + '\\' + k + '\\').toLowerCase())) return { err: 'The process cannot access the file because it is being used by another process.\n' };
        delete res.dir.children[k];
        toDir.children[toName] = n;
      }
      const dirs = names.length === 1 && isDir(this.node(isDir(this.node(dest)) ? this.abs(dest) + '\\' + names[0] : dest));
      return { out: `        ${names.length} ${dirs ? 'dir(s)' : 'file(s)'} moved.\n` };
    },
    ren(args) {
      if (args.length !== 2) return { err: SYNTAX };
      const [from, to] = args;
      if (/[\\/]/.test(to)) return { err: SYNTAX };
      const res = this.match(from, { hidden: true });
      if (!res.dir || !res.hits.length) return { err: NOT_FOUND };
      for (const k of res.hits) {
        const newName = hasWild(to) ? renameWild(k, to) : to;
        const clash = findName(res.dir, newName);
        if (clash && clash !== k) return { err: 'A duplicate file name exists, or the file\ncannot be found.\n' };
        const n = res.dir.children[k];
        delete res.dir.children[k];
        res.dir.children[newName] = n;
      }
      return {};
    },
    del(args) {
      const { sw, rest } = switches(args);
      if (!rest.length) return { err: SYNTAX };
      let err = ''; let out = '';
      const one = (p, quietMissing) => {
        const n = hasWild(p) ? null : this.node(p);
        if (isDir(n)) { const r = this.match(p.replace(/[\\/]$/, '') + '\\*'); r.hits.filter((k) => !isDir(r.dir.children[k])).forEach((k) => delete r.dir.children[k]); return; }
        const res = this.match(p);
        const files = res.dir ? res.hits.filter((k) => !isDir(res.dir.children[k])) : [];
        if (!files.length) { if (!quietMissing) err += `Could Not Find ${this.abs(p)}\n`; return; }
        for (const k of files) { delete res.dir.children[k]; if (sw.s) out += `Deleted file - ${res.dirPath.replace(/\\$/, '')}\\${k}\n`; }
      };
      for (const p of rest) {
        if (sw.s) {
          const w = p.replace(/\//g, '\\'); const i = w.lastIndexOf('\\');
          const base = i >= 0 ? w.slice(0, i) : '.'; const pat = w.slice(i + 1);
          const before = err;
          const walk = (dirPath) => { one(dirPath + '\\' + pat, true); for (const k of this.list(dirPath)) if (this.isDir(dirPath + '\\' + k)) walk(this.abs(dirPath + '\\' + k)); };
          walk(this.abs(base));
          if (!out && err === before) err += `Could Not Find ${this.abs(p)}\n`;
        } else one(p, false);
      }
      return { out, err };
    },
    attrib(args) {
      const plus = args.filter((a) => /^[+-][a-z]$/i.test(a));
      const files = args.filter((a) => !/^[+-][a-z]$/i.test(a) && !/^\//.test(a));
      const res = this.match(files[0] || '*', { hidden: true });
      if (!res.dir || !res.hits.length) return { err: `File not found - ${files[0] || '*'}\n` };
      if (!plus.length) return { out: res.hits.filter((k) => !isDir(res.dir.children[k]) || files.length).map((k) => `${(res.dir.children[k].hidden ? 'A   H' : 'A    ').padEnd(21)}${res.dirPath.replace(/\\$/, '')}\\${k}`).join('\n') + '\n' };
      for (const k of res.hits) for (const f of plus) if (/h/i.test(f[1])) res.dir.children[k].hidden = f[0] === '+';
      return {};
    },
    set(args) {
      const s = args.join(' ');
      if (!s) return { out: Object.keys(this.env).sort().map((k) => `${k}=${this.env[k]}`).join('\n') + '\n' };
      const eq = s.indexOf('=');
      if (eq < 0) {
        const hits = Object.keys(this.env).filter((k) => k.toLowerCase().startsWith(s.toLowerCase())).sort();
        return hits.length ? { out: hits.map((k) => `${k}=${this.env[k]}`).join('\n') + '\n' } : { err: `Environment variable ${s} not defined\n` };
      }
      const key = s.slice(0, eq).trim(); const value = s.slice(eq + 1);
      const existing = Object.keys(this.env).find((k) => k.toLowerCase() === key.toLowerCase());
      if (existing) delete this.env[existing];
      if (value !== '') this.env[existing || key] = value;
      return {};
    },
    sort(args, stdin) {
      const { sw, rest } = switches(args);
      let text = stdin || '';
      if (rest.length) { const n = this.node(rest[0]); if (!n || isDir(n)) return { err: NOT_FOUND }; text = n.content; }
      const lines = text.split('\n'); if (lines[lines.length - 1] === '') lines.pop();
      lines.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
      if (sw.r) lines.reverse();
      return { out: lines.length ? lines.join('\n') + '\n' : '' };
    },
    find(args, stdin) {
      const { sw, rest } = switches(args);
      if (!rest.length) return { err: 'FIND: Parameter format not correct\n' };
      const needle = rest[0]; const files = rest.slice(1);
      const test = (line) => { const hit = sw.i ? line.toLowerCase().includes(needle.toLowerCase()) : line.includes(needle); return sw.v ? !hit : hit; };
      const scan = (text) => {
        const lines = text.split('\n'); if (lines[lines.length - 1] === '') lines.pop();
        const hits = []; lines.forEach((l, i) => { if (test(l)) hits.push(sw.n ? `[${i + 1}]${l}` : l); });
        return hits;
      };
      if (!files.length) {
        const hits = scan(stdin || '');
        return { out: sw.c ? hits.length + '\n' : hits.map((l) => l + '\n').join(''), err: '', ok: hits.length > 0 || undefined, ...(hits.length ? {} : { ok: false }) };
      }
      let out = ''; let err = ''; let any = false;
      for (const f of files) {
        const res = hasWild(f) ? this.match(f) : null;
        const list = res ? res.hits.filter((k) => !isDir(res.dir.children[k])).map((k) => res.dirPath.replace(/\\$/, '') + '\\' + k) : [f];
        if (!list.length) { err += `File not found - ${f.toUpperCase()}\n`; continue; }
        for (const p of list) {
          const n = this.node(p);
          if (!n || isDir(n)) { err += `File not found - ${p.toUpperCase()}\n`; continue; }
          const hits = scan(n.content); if (hits.length) any = true;
          const label = `---------- ${p.split('\\').pop().toUpperCase()}`;
          out += sw.c ? `\n${label}: ${hits.length}\n` : `\n${label}\n` + hits.map((l) => l + '\n').join('');
        }
      }
      return { out, err, ok: any && !err };
    },
    findstr(args, stdin) {
      const { sw, rest } = switches(args);
      let words; let files;
      if (typeof sw.c === 'string') { words = [sw.c]; files = rest; } else { if (!rest.length) return { err: 'FINDSTR: Bad command line\n' }; words = rest[0].split(/\s+/).filter(Boolean); files = rest.slice(1); }
      const test = (line) => { const hit = words.some((w) => (sw.i ? line.toLowerCase().includes(w.toLowerCase()) : line.includes(w))); return sw.v ? !hit : hit; };
      const scan = (text, prefix) => {
        const lines = text.split('\n'); if (lines[lines.length - 1] === '') lines.pop();
        return lines.map((l, i) => (test(l) ? `${prefix}${sw.n ? `${i + 1}:` : ''}${l}\n` : '')).join('');
      };
      if (!files.length) { const out = scan(stdin || '', ''); return out ? { out } : { ok: false, err: '' }; }
      let out = '';
      const many = files.length > 1 || files.some(hasWild) || sw.s;
      for (const f of files) {
        const targets = [];
        const collect = (dirPath, pat) => {
          const res = this.match(dirPath.replace(/\\$/, '') + '\\' + pat);
          if (res.dir) res.hits.filter((k) => !isDir(res.dir.children[k])).forEach((k) => targets.push(res.dirPath.replace(/\\$/, '') + '\\' + k));
          if (sw.s) for (const k of this.list(dirPath)) if (this.isDir(dirPath + '\\' + k) && !this.node(dirPath + '\\' + k).hidden) collect(this.abs(dirPath + '\\' + k), pat);
        };
        const w = f.replace(/\//g, '\\'); const i = w.lastIndexOf('\\');
        collect(this.abs(i >= 0 ? w.slice(0, i) || '\\' : '.'), w.slice(i + 1));
        if (!targets.length && !sw.s) return { err: `FINDSTR: Cannot open ${f}\n` };
        for (const p of targets) {
          const rel = p.toLowerCase().startsWith(this.cwd.toLowerCase() + '\\') ? p.slice(this.cwd.length + 1) : p;
          out += scan(this.node(p).content, many ? rel + ':' : '');
        }
      }
      return out ? { out } : { ok: false, err: '' };
    },
    tree(args) {
      const { sw, rest } = switches(args);
      const start = this.abs(rest[0] || '.');
      if (!this.isDir(start)) return { err: `Invalid path - ${rest[0]}\nNo subfolders exist\n` };
      let out = `Folder PATH listing\nVolume serial number is ${SERIAL}\n${start.toUpperCase()}\n`;
      const walk = (p, prefix) => {
        const n = this.node(p);
        const names = sortNames(Object.keys(n.children)).filter((k) => !n.children[k].hidden);
        const dirs = names.filter((k) => isDir(n.children[k]));
        if (sw.f) {
          const files = names.filter((k) => !isDir(n.children[k]));
          files.forEach((k) => { out += `${prefix}${dirs.length ? '│   ' : '    '}${k}\n`; });
          if (files.length) out += `${prefix}${dirs.length ? '│' : ''}\n`;
        }
        dirs.forEach((k, i) => {
          const last = i === dirs.length - 1;
          out += `${prefix}${last ? '└───' : '├───'}${k}\n`;
          walk(p + '\\' + k, prefix + (last ? '    ' : '│   '));
        });
      };
      walk(start, '');
      if (out.split('\n').length <= 4) out += 'No subfolders exist\n';
      return { out: out.split('\n').map((l) => l.trimEnd()).join('\n') };
    },
    fc(args) {
      const files = args.filter((a) => !a.startsWith('/'));
      if (files.length !== 2) return { err: 'FC: Insufficient number of file specifications\n' };
      const [a, b] = files.map((f) => this.node(f));
      if (!a || isDir(a)) return { err: `FC: cannot open ${files[0].toUpperCase()} - No such file or folder\n` };
      if (!b || isDir(b)) return { err: `FC: cannot open ${files[1].toUpperCase()} - No such file or folder\n` };
      const head = `Comparing files ${files[0]} and ${files[1].toUpperCase()}\n`;
      if (a.content === b.content) return { out: head + 'FC: no differences encountered\n\n' };
      const la = a.content.replace(/\n$/, '').split('\n'); const lb = b.content.replace(/\n$/, '').split('\n');
      let i = 0; while (i < la.length && la[i] === lb[i]) i++;
      return { out: head + `***** ${files[0].toUpperCase()}\n${la.slice(i).join('\n').trimEnd()}\n***** ${files[1].toUpperCase()}\n${lb.slice(i).join('\n').trimEnd()}\n*****\n\n` };
    },
    where(args) {
      const known = { notepad: 'C:\\Windows\\System32\\notepad.exe', cmd: 'C:\\Windows\\System32\\cmd.exe', ping: 'C:\\Windows\\System32\\PING.EXE' };
      const k = (args[0] || '').toLowerCase().replace(/\.exe$/, '');
      return known[k] ? { out: known[k] + '\n' } : { err: 'INFO: Could not find files for the given pattern(s).\n' };
    },
    notepad() { return { out: '(Notepad would open here. In this pretend prompt, use echo text > file to write files.)\n' }; },
    start() { return { out: '(start opens a new window or program. Not in this pretend prompt.)\n' }; }
  };
  for (const k of Object.keys(ALIAS)) COMMANDS[k] = COMMANDS[ALIAS[k]];

  /** REN/COPY wildcard renaming: "*.bak" applied to "notes.txt" gives "notes.bak". */
  function renameWild(name, pat) {
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name; const ext = dot > 0 ? name.slice(dot + 1) : '';
    const pdot = pat.lastIndexOf('.');
    const pb = pdot >= 0 ? pat.slice(0, pdot) : pat; const pe = pdot >= 0 ? pat.slice(pdot + 1) : null;
    const apply = (p, src) => { let out = ''; for (let i = 0; i < p.length; i++) { if (p[i] === '*') return out + src.slice(i); out += p[i] === '?' ? (src[i] || '') : p[i]; } return out; };
    const nb = apply(pb, base);
    if (pe === null) return nb;
    const ne = apply(pe, ext);
    return ne ? nb + '.' + ne : nb;
  }

  Cmd.HOME = HOME;
  Cmd.clone = clone;
  root.OpenVim = Object.assign(root.OpenVim || {}, { Cmd });
})(typeof window !== 'undefined' ? window : globalThis);
