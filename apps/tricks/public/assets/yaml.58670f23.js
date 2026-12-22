/*!
 * YAML and JSON helpers for the YAML & JSON course: a YAML parser for the
 * parts people actually use (mappings, lists, scalars with YAML 1.2 types,
 * quotes, comments, block scalars | and >, flow [..] {..}, anchors, aliases
 * and << merges), friendly JSON errors, deep comparison and colouring.
 * No DOM code, so it runs in Node too.
 */
(function (root) {
  'use strict';

  class YamlError extends Error { constructor(msg, line) { super(msg); this.line = line; } }

  /* ---------- scalars ---------- */

  function typed(s) {
    if (/^(null|Null|NULL|~)?$/.test(s)) return null;
    if (/^(true|True|TRUE)$/.test(s)) return true;
    if (/^(false|False|FALSE)$/.test(s)) return false;
    if (/^[-+]?[0-9]+$/.test(s)) return parseInt(s, 10);
    if (/^0x[0-9a-fA-F]+$/.test(s)) return parseInt(s, 16);
    if (/^0o[0-7]+$/.test(s)) return parseInt(s.slice(2), 8);
    if (/^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/.test(s)) return parseFloat(s);
    if (/^[-+]?\.(inf|Inf|INF)$/.test(s)) return s[0] === '-' ? -Infinity : Infinity;
    if (/^\.(nan|NaN|NAN)$/.test(s)) return NaN;
    return s;
  }

  function unquoteDouble(s, line) {
    return s.replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (m, c) => {
      if (c[0] === 'u' || c[0] === 'x') return String.fromCharCode(parseInt(c.slice(1), 16));
      const map = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\', '/': '/', 0: '\0', ' ': ' ', e: '\x1b', b: '\b' };
      if (!(c in map)) throw new YamlError(`Unknown escape \\${c} in a double-quoted string`, line);
      return map[c];
    });
  }

  /** Remove a trailing comment (a # after a space, outside quotes). */
  function stripComment(text) {
    let q = null;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '\\' && q === '"') i++; else if (c === q) { if (q === "'" && text[i + 1] === "'") i++; else q = null; } continue; }
      if ((c === '"' || c === "'") && (i === 0 || /[\s[{,:-]/.test(text[i - 1]))) q = c;
      else if (c === '#' && (i === 0 || /\s/.test(text[i - 1]))) return text.slice(0, i).replace(/\s+$/, '');
    }
    return text.replace(/\s+$/, '');
  }

  /* ---------- flow collections: [a, b] {a: 1} ---------- */

  function parseFlow(s, line, anchors) {
    let i = 0;
    const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
    function value(inMap) {
      ws();
      const c = s[i];
      if (c === '[') {
        i++; const arr = [];
        for (;;) {
          ws(); if (s[i] === ']') { i++; return arr; }
          arr.push(value(false)); ws();
          if (s[i] === ',') { i++; continue; }
          if (s[i] === ']') { i++; return arr; }
          throw new YamlError(`Expected , or ] in a [list]`, line);
        }
      }
      if (c === '{') {
        i++; const obj = {};
        for (;;) {
          ws(); if (s[i] === '}') { i++; return obj; }
          const k = value(true); ws();
          if (s[i] !== ':') throw new YamlError('Expected : after a key in a {mapping}', line);
          i++;
          const v = (ws(), s[i] === ',' || s[i] === '}') ? null : value(false);
          obj[String(k)] = v; ws();
          if (s[i] === ',') { i++; continue; }
          if (s[i] === '}') { i++; return obj; }
          throw new YamlError('Expected , or } in a {mapping}', line);
        }
      }
      if (c === '"') { const j = findClose(s, i, '"'); const v = unquoteDouble(s.slice(i + 1, j), line); i = j + 1; return v; }
      if (c === "'") { const j = findClose(s, i, "'"); const v = s.slice(i + 1, j).replace(/''/g, "'"); i = j + 1; return v; }
      if (c === '*') { const m = /^\*([^\s,\]}]+)/.exec(s.slice(i)); i += m[0].length; if (!(m[1] in anchors)) throw new YamlError(`Unknown alias *${m[1]}`, line); return clone(anchors[m[1]]); }
      const st = i;
      while (i < s.length && !(s[i] === ',' || s[i] === ']' || s[i] === '}' || (inMap && s[i] === ':' && (i + 1 >= s.length || /[\s,\]}]/.test(s[i + 1]))))) i++;
      return typed(s.slice(st, i).trim());
    }
    const v = value(false);
    ws();
    if (i < s.length) throw new YamlError(`Unexpected "${s.slice(i, i + 10)}" after a flow collection`, line);
    return v;
  }
  function findClose(s, i, q) {
    for (let j = i + 1; j < s.length; j++) {
      if (q === '"' && s[j] === '\\') { j++; continue; }
      if (s[j] === q) { if (q === "'" && s[j + 1] === "'") { j++; continue; } return j; }
    }
    return -1;
  }
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v, (k, x) => (Number.isNaN(x) ? 'NaN' : x))));

  /* ---------- block structure ---------- */

  const KEY_RE = /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([^\s#&*!|>'"%@`,[\]{}?:-][^#]*?|-[^\s#][^#]*?|\?\s[^#]*?)):(?:\s+|$)/;

  function parse(src) {
    const raw = String(src).replace(/\r\n?/g, '\n').split('\n');
    const lines = [];
    raw.forEach((l, n) => {
      if (/^\s*(#.*)?$/.test(l)) return;
      if (/^---\s*(#.*)?$/.test(l) || /^\.\.\.\s*$/.test(l)) { if (lines.length) throw new YamlError('Only one document is supported here (a second --- was found)', n + 1); return; }
      const m = /^([ \t]*)/.exec(l)[1];
      if (m.includes('\t')) throw new YamlError("Tabs aren't allowed for indentation in YAML. Use spaces", n + 1);
      lines.push({ indent: m.length, text: l.slice(m.length), raw: l, n: n + 1 });
    });
    const anchors = {};
    let i = 0;

    function blockScalar(header, parentIndent, lineNo) {
      const style = header[0];
      const chomp = header.includes('-') ? 'strip' : header.includes('+') ? 'keep' : 'clip';
      // Block scalars read the raw lines, including blank ones, until a line indented at or below the parent.
      let rawIdx = lineNo; // index into raw (0-based) of the next line
      const body = []; let ind = null;
      while (rawIdx < raw.length) {
        const l = raw[rawIdx];
        if (/^\s*$/.test(l)) { body.push(''); rawIdx++; continue; }
        const li = /^ */.exec(l)[0].length;
        if (li <= parentIndent) break;
        if (ind === null) ind = li;
        if (li < ind) break;
        body.push(l.slice(ind)); rawIdx++;
      }
      // Skip the structured lines we consumed.
      while (i < lines.length && lines[i].n <= rawIdx) i++;
      let trailing = 0;
      while (body.length && body[body.length - 1] === '') { body.pop(); trailing++; }
      let text;
      if (style === '|') text = body.join('\n');
      else {
        text = '';
        body.forEach((l, k) => {
          if (k === 0) { text = l; return; }
          const prev = body[k - 1];
          if (l === '') text += '\n';
          else if (prev === '' || /^\s/.test(l) || /^\s/.test(prev)) text += (prev === '' ? '' : '\n') + l;
          else text += ' ' + l;
        });
      }
      if (!body.length) return '';
      if (chomp === 'clip') text += '\n';
      if (chomp === 'keep') text += '\n'.repeat(trailing + 1);
      return text;
    }

    function inlineValue(rest, indent, lineNo) {
      let anchor = null;
      let m = /^&([^\s]+)\s*/.exec(rest);
      if (m) { anchor = m[1]; rest = rest.slice(m[0].length); }
      m = /^!!?[\w/:.-]*\s*/.exec(rest);
      let tag = null;
      if (m && rest.startsWith('!')) { tag = m[0].trim(); rest = rest.slice(m[0].length); }
      let v;
      if (rest === '') { v = nested(indent, lineNo); }
      else if (rest[0] === '|' || rest[0] === '>') {
        if (!/^[|>][-+0-9]*$/.test(rest)) throw new YamlError(`Nothing may follow ${rest[0]} on the same line`, lineNo);
        v = blockScalar(rest, indent, lineNo);
      } else if (rest[0] === '*') {
        const name = rest.slice(1).trim();
        if (!(name in anchors)) throw new YamlError(`Unknown alias *${name}. Define it first with &${name}`, lineNo);
        v = clone(anchors[name]);
      } else if (rest[0] === '[' || rest[0] === '{') {
        // A flow collection may continue over several lines.
        let s = rest; let depth = 0; const count = () => { depth = 0; let q = null; for (let k = 0; k < s.length; k++) { const c = s[k]; if (q) { if (c === q) q = null; continue; } if (c === '"' || c === "'") q = c; else if (c === '[' || c === '{') depth++; else if (c === ']' || c === '}') depth--; } };
        count();
        while (depth > 0 && i < lines.length) { s += ' ' + stripComment(lines[i].text); i++; count(); }
        if (depth > 0) throw new YamlError(`A ${rest[0]} is never closed`, lineNo);
        v = parseFlow(s, lineNo, anchors);
      } else if (rest[0] === '"' || rest[0] === "'") {
        const q = rest[0]; let s = rest; let j = findClose(s, 0, q);
        while (j < 0 && i < lines.length) { s += ' ' + lines[i].text.trim(); i++; j = findClose(s, 0, q); }
        if (j < 0) throw new YamlError(`This ${q === '"' ? 'double' : 'single'}-quoted string is never closed`, lineNo);
        if (s.slice(j + 1).trim()) throw new YamlError(`Unexpected text after the closing quote: "${s.slice(j + 1).trim()}"`, lineNo);
        v = q === '"' ? unquoteDouble(s.slice(1, j), lineNo) : s.slice(1, j).replace(/''/g, "'");
      } else {
        // Plain scalar, possibly continued on more-indented lines.
        let s = rest;
        while (i < lines.length && lines[i].indent > indent && !KEY_RE.test(lines[i].text) && !/^-(\s|$)/.test(lines[i].text)) { s += ' ' + stripComment(lines[i].text); i++; }
        if (/:\s/.test(s) && !/^https?:/.test(s)) throw new YamlError(`A value can't contain ": " unless it's quoted. Put quotes around it, or check the indentation`, lineNo);
        v = tag === '!!str' ? s : typed(s);
      }
      if (tag === '!!str' && v !== null && typeof v !== 'object') v = String(v);
      if (anchor) anchors[anchor] = clone(v);
      return v;
    }

    /** The value on the following lines, indented more than `indent`. */
    function nested(indent, lineNo) {
      if (i >= lines.length) return null;
      const l = lines[i];
      if (l.indent > indent) return block(l.indent);
      // A list may sit at the same indent as its key.
      if (l.indent === indent && /^-(\s|$)/.test(l.text) && parentIsMap) return block(l.indent);
      void lineNo;
      return null;
    }
    let parentIsMap = false;
    const stack = [];
    /** The indent of the block that holds the current one (-1 at the top). */
    const parentIndentOf = () => (stack.length > 1 ? stack[stack.length - 2] : -1);

    function block(indent) {
      const l = lines[i];
      const text = stripComment(l.text);
      if (/^-(\s|$)/.test(text)) return sequence(indent);
      if (KEY_RE.test(text)) return mapping(indent);
      i++;
      return inlineValue(text, indent - 1, l.n);
    }

    function sequence(indent) {
      const arr = []; stack.push(indent);
      while (i < lines.length && lines[i].indent === indent && /^-(\s|$)/.test(lines[i].text)) {
        const l = lines[i];
        const after = l.text.slice(1);
        const pad = /^\s*/.exec(after)[0].length;
        const content = stripComment(after.slice(pad));
        if (!content) { i++; parentIsMap = false; arr.push(nested(indent, l.n)); continue; }
        if (KEY_RE.test(content) || /^-(\s|$)/.test(content)) {
          // "- key: value" starts a mapping (or list) indented at the content's column.
          lines[i] = { indent: indent + 1 + pad, text: content, raw: l.raw, n: l.n };
          arr.push(block(indent + 1 + pad));
          continue;
        }
        i++;
        arr.push(inlineValue(content, indent, l.n));
      }
      if (i < lines.length && lines[i].indent === indent && parentIndentOf(indent) < indent) throw new YamlError("This line lines up with the list's dashes but isn't an item. Indent it to belong to the item above, or start it with a dash", lines[i].n);
      if (i < lines.length && lines[i].indent > indent) throw new YamlError('This line is indented more than the list above it expects', lines[i].n);
      stack.pop();
      return arr;
    }

    function mapping(indent) {
      const obj = {}; const merged = new Set(); stack.push(indent);
      while (i < lines.length && lines[i].indent === indent) {
        const l = lines[i];
        const text = stripComment(l.text);
        const m = KEY_RE.exec(text);
        if (!m) {
          if (/^-(\s|$)/.test(text)) throw new YamlError('A list item can\'t go here: this level is a mapping (key: value). Check the indentation', l.n);
          throw new YamlError(`Expected "key: value" here${text.includes(':') ? ' (is there a space after the colon?)' : ''}`, l.n);
        }
        const key = m[1] !== undefined ? unquoteDouble(m[1], l.n) : m[2] !== undefined ? m[2].replace(/''/g, "'") : m[3].trim();
        const rest = text.slice(m[0].length);
        i++;
        parentIsMap = true;
        const v = inlineValue(rest, indent, l.n);
        parentIsMap = false;
        if (key === '<<') {
          const srcs = Array.isArray(v) ? v : [v];
          for (const s of srcs) { if (!s || typeof s !== 'object') throw new YamlError('<< needs a mapping to merge (an alias like *defaults)', l.n); for (const [k, x] of Object.entries(s)) if (!(k in obj)) { obj[k] = x; merged.add(k); } }
          continue;
        }
        if (Object.prototype.hasOwnProperty.call(obj, key) && !merged.has(key)) throw new YamlError(`The key "${key}" appears twice in the same mapping`, l.n);
        obj[key] = v; merged.delete(key);
      }
      if (i < lines.length && lines[i].indent > indent) throw new YamlError('This line is indented more than expected. Check it lines up with the keys above', lines[i].n);
      stack.pop();
      return obj;
    }

    if (!lines.length) return null;
    const first = lines[0];
    const value = block(first.indent);
    if (i < lines.length) throw new YamlError(lines[i].indent < first.indent ? 'This line is indented less than the first line' : 'Unexpected content here. Check the indentation', lines[i].n);
    return value;
  }

  function parseYaml(src) {
    try { return { ok: true, value: parse(src) }; } catch (e) { if (e instanceof YamlError) return { ok: false, error: e.message, line: e.line }; throw e; }
  }

  /* ---------- JSON with friendly errors ---------- */

  function parseJson(src) {
    try { return { ok: true, value: JSON.parse(src) }; } catch (e) {
      const s = String(src);
      let pos = null;
      const m = /position (\d+)/.exec(e.message);
      if (m) pos = parseInt(m[1], 10);
      const lc = /line (\d+) column (\d+)/.exec(e.message);
      let line = lc ? parseInt(lc[1], 10) : pos != null ? s.slice(0, pos).split('\n').length : null;
      let hint = '';
      if (!s.trim()) return { ok: false, error: 'Empty: type some JSON', line: 1 };
      if (/,\s*[}\]]/.test(s)) { hint = 'There\'s a comma before a closing } or ]. JSON doesn\'t allow trailing commas'; const k = s.search(/,\s*[}\]]/); line = s.slice(0, k).split('\n').length; }
      else if (/(^|[\s{,[])'/.test(s)) { hint = 'JSON strings and keys need "double quotes", not \'single\''; line = s.slice(0, s.search(/(^|[\s{,[])'/) + 1).split('\n').length; }
      else if (/\/\/|\/\*/.test(s.replace(/"(?:[^"\\]|\\.)*"/g, '""'))) { hint = 'JSON doesn\'t allow comments'; }
      else if (/[{,]\s*[A-Za-z_$][\w$]*\s*:/.test(s)) { hint = 'Keys need "double quotes" in JSON'; line = s.slice(0, s.search(/[{,]\s*[A-Za-z_$][\w$]*\s*:/) + 1).split('\n').length; }
      const msg = e.message.replace(/^JSON\.parse: /, '').replace(/ in JSON at position \d+( \(line \d+ column \d+\))?/, '').replace(/^Unexpected token '(.)', .*$/, 'Unexpected $1');
      return { ok: false, error: hint || msg, line };
    }
  }

  /* ---------- writing YAML ---------- */

  /** Does a string need quotes to stay a string in YAML? */
  function needsQuotes(s) {
    if (s === '') return true;
    if (typed(s) !== s) return true; // would read as a number, bool or null
    if (/^(yes|no|on|off|y|n)$/i.test(s)) return true; // YAML 1.1 readers turn these into booleans
    if (/^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(s) || /\s$/.test(s)) return true;
    if (/: |\s#|:$|[\n\t\\]/.test(s)) return true;
    return false;
  }
  const scalar = (v) => (v === null ? 'null' : typeof v === 'string' ? (needsQuotes(v) ? JSON.stringify(v) : v) : typeof v === 'number' ? (Number.isNaN(v) ? '.nan' : v === Infinity ? '.inf' : v === -Infinity ? '-.inf' : String(v)) : String(v));

  /** A value as block-style YAML. */
  function dump(v, ind) {
    ind = ind || '';
    const isObj = (x) => x && typeof x === 'object';
    const empty = (x) => (Array.isArray(x) ? '[]' : '{}');
    const isEmpty = (x) => (Array.isArray(x) ? !x.length : !Object.keys(x).length);
    if (!isObj(v)) {
      if (typeof v === 'string' && v.includes('\n') && !/^\s|\s\n|[\t]/.test(v)) {
        const body = v.replace(/\n$/, '');
        return (v.endsWith('\n') ? '|' : '|-') + '\n' + body.split('\n').map((l) => (l ? ind + '  ' + l : '')).join('\n');
      }
      return scalar(v);
    }
    if (isEmpty(v)) return empty(v);
    if (Array.isArray(v)) {
      return v.map((x) => {
        if (isObj(x) && !isEmpty(x)) {
          const inner = dump(x, ind + '  ');
          return ind + '- ' + inner.slice(ind.length + 2);
        }
        return ind + '- ' + dump(x, ind + '  ');
      }).join('\n');
    }
    return Object.keys(v).map((k) => {
      const key = needsQuotes(k) ? JSON.stringify(k) : k;
      const x = v[k];
      if (isObj(x) && !isEmpty(x)) return `${ind}${key}:\n${dump(x, ind + '  ')}`;
      return `${ind}${key}: ${dump(x, ind)}`;
    }).join('\n');
  }

  /* ---------- comparing and showing values ---------- */

  function equal(a, b) {
    if (Number.isNaN(a) && Number.isNaN(b)) return true;
    if (a === b) return true;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) return a.length === b.length && a.every((x, k) => equal(x, b[k]));
    const ka = Object.keys(a); const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && equal(a[k], b[k]));
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** A value as coloured, indented JSON (HTML). */
  function show(v, ind) {
    ind = ind || '';
    if (v === null) return '<span class="j-null">null</span>';
    if (typeof v === 'boolean') return `<span class="j-bool">${v}</span>`;
    if (typeof v === 'number') return `<span class="j-num">${Number.isNaN(v) ? 'NaN' : v === Infinity ? 'Infinity' : v === -Infinity ? '-Infinity' : v}</span>`;
    if (typeof v === 'string') return `<span class="j-str">${esc(JSON.stringify(v))}</span>`;
    const inner = ind + '  ';
    // Short collections of plain values stay on one line.
    const vals = Array.isArray(v) ? v : Object.values(v);
    if (vals.every((x) => x === null || typeof x !== 'object')) {
      const flat = Array.isArray(v) ? `[${v.map((x) => show(x)).join(', ')}]` : `{${Object.keys(v).map((k) => `<span class="j-key">${esc(JSON.stringify(k))}</span>: ${show(v[k])}`).join(', ')}}`;
      if (flat.replace(/<[^>]+>/g, '').length + ind.length <= 44 && (Array.isArray(v) || Object.keys(v).length <= 2)) return flat;
    }
    if (Array.isArray(v)) return v.length ? `[\n${v.map((x) => inner + show(x, inner)).join(',\n')}\n${ind}]` : '[]';
    const ks = Object.keys(v);
    return ks.length ? `{\n${ks.map((k) => `${inner}<span class="j-key">${esc(JSON.stringify(k))}</span>: ${show(v[k], inner)}`).join(',\n')}\n${ind}}` : '{}';
  }

  /** Editor colouring for YAML or JSON source (keeps the text exactly). */
  function highlight(src, lang) {
    return String(src).split('\n').map((line) => {
      if (lang === 'json') {
        return esc(line).replace(/(&quot;(?:[^&\\]|\\.|&(?!quot;))*?&quot;)(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)/g, (m, str, colon, kw, num) => {
          if (str) return colon ? `<span class="h-key">${str}</span>${colon}` : `<span class="h-str">${str}</span>`;
          if (kw) return `<span class="h-kw">${kw}</span>`;
          return `<span class="h-num">${num}</span>`;
        });
      }
      const m = /^(\s*)(- )?((?:"[^"]*"|'[^']*'|[^\s#'"][^#:]*?)(?=:(?:\s|$)))?(:)?(.*)$/.exec(line);
      let rest = m[5]; let comment = '';
      const ci = rest.search(/(^|\s)#/);
      if (ci >= 0 && !/^\s*["'][^"']*#/.test(rest)) { comment = rest.slice(ci); rest = rest.slice(0, ci); }
      const valHtml = rest.replace(/^(\s*)(.*)$/, (x, sp, v) => {
        if (!v) return esc(x);
        let cls = 'h-str';
        if (/^(true|false|null|~|yes|no|on|off)$/i.test(v)) cls = 'h-kw';
        else if (/^[-+]?(\d+(\.\d*)?([eE][-+]?\d+)?|\.\d+|0x[\da-fA-F]+|0o[0-7]+)$/.test(v)) cls = 'h-num';
        else if (/^[|>&*!]/.test(v)) cls = 'h-mark';
        else if (/^["']/.test(v)) cls = 'h-str';
        else if (/^[[{]/.test(v)) cls = 'h-flow';
        return esc(sp) + `<span class="${cls}">${esc(v)}</span>`;
      });
      return esc(m[1]) + (m[2] ? '<span class="h-mark">- </span>' : '') + (m[3] ? `<span class="h-key">${esc(m[3])}</span>` : '') + (m[4] ? '<span class="h-mark">:</span>' : '') + valHtml + (comment ? `<span class="h-comment">${esc(comment)}</span>` : '');
    }).join('\n');
  }

  root.OpenVim = Object.assign(root.OpenVim || {}, { Yaml: { parse: parseYaml, parseJson, equal, show, highlight, dump } });
})(typeof window !== 'undefined' ? window : globalThis);
