/* Core logic with no DOM: spaced repetition, answer checking, deck import and export.
   Loaded by the page as window.StudyCore and by the unit tests through require(). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StudyCore = factory();
})(this, function () {
  'use strict';

  // ---------- Days ----------
  // A "day" is a whole local calendar day, counted from 1 Jan 1970. A new day
  // starts at 4 am so a late-night session still counts for the evening.
  function dayOf(date) {
    var d = new Date(date === undefined ? Date.now() : date);
    d.setHours(d.getHours() - 4);
    return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
  }
  function dayKey(day) { return new Date(day * 864e5).toISOString().slice(0, 10); }

  // ---------- Spaced repetition ----------
  // A variant of SM-2 with four grades: 0 again, 1 hard, 2 good, 3 easy.
  // state: { ivl: days, ef: ease, reps: successful reviews in a row, lapses, due: day, seen: day }
  var MIN_EF = 1.3;

  function fresh() { return { ivl: 0, ef: 2.5, reps: 0, lapses: 0, due: 0, seen: 0 }; }

  function nextInterval(s, grade) {
    if (grade === 0) return 0;
    if (s.reps === 0) return [0, 1, 1, 4][grade];
    if (s.reps === 1) return [0, 2, 3, 6][grade];
    var mult = grade === 1 ? 1.2 : grade === 2 ? s.ef : s.ef * 1.3;
    return Math.max(s.ivl + 1, Math.round(s.ivl * mult));
  }

  function review(state, grade, today) {
    var s = Object.assign(fresh(), state || {});
    var out = { ivl: nextInterval(s, grade), ef: s.ef, reps: s.reps, lapses: s.lapses, seen: today };
    if (grade === 0) {
      if (s.reps > 0) out.lapses++;
      out.reps = 0;
      out.ef = Math.max(MIN_EF, s.ef - 0.2);
    } else {
      out.reps = s.reps + 1;
      out.ef = Math.max(MIN_EF, s.ef + [0, -0.15, 0, 0.15][grade]);
    }
    out.ef = Math.round(out.ef * 100) / 100;
    out.due = today + out.ivl;
    return out;
  }

  // Short label for what a grade would do: "now", "1d", "3w", "4mo", "1.2y".
  function intervalLabel(days) {
    if (days <= 0) return 'now';
    if (days < 14) return days + 'd';
    if (days < 60) return Math.round(days / 7) + 'w';
    if (days < 365) return Math.round(days / 30) + 'mo';
    return (Math.round(days / 36.5) / 10) + 'y';
  }

  // new: never reviewed; learning: missed last time or seen once; young: under 21 days; mature: 21 days or more
  function stage(s) {
    if (!s || !s.seen) return 'new';
    if (s.reps < 2) return 'learning';
    return s.ivl >= 21 ? 'mature' : 'young';
  }

  // ---------- Answer checking ----------
  function normalize(text) {
    return String(text)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[‘’]/g, "'")
      .replace(/[^\p{L}\p{N}+\-*/=.' ]+/gu, ' ')
      .replace(/^(the|a|an|to|el|la|los|las|le|les|un|una) /, '')
      .replace(/\s*\+\s*/g, '+')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function distance(a, b) {
    if (a === b) return 0;
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length];
  }

  // A back like "Canberra" or "to eat / comer; tomar" can hold several accepted answers.
  function answers(back) {
    return String(back).split(/\s*[;/|]\s*|\s+or\s+/i).map(function (x) { return x.replace(/\(.*?\)/g, '').trim(); }).filter(Boolean);
  }

  // Returns 'exact', 'close' (a small typo, counted right) or 'wrong'.
  function check(given, back, strict) {
    var g = normalize(given);
    if (!g) return 'wrong';
    var full = normalize(back);
    var list = answers(back).map(normalize).concat(full);
    for (var i = 0; i < list.length; i++) if (list[i] === g) return 'exact';
    if (strict) return 'wrong';
    for (i = 0; i < list.length; i++) {
      var a = list[i];
      if (!a || /^[\d.\-+*/= ]+$/.test(a)) continue; // numbers must be exact
      var allow = a.length <= 3 ? 0 : a.length <= 7 ? 1 : 2;
      if (distance(a, g) <= allow) return 'close';
    }
    return 'wrong';
  }

  // ---------- Import and export ----------
  function uid() { return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4); }

  function parseCSVLine(line, sep) {
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"' && cur.trim() === '') { q = true; cur = ''; }
      else if (c === sep) { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out.map(function (x) { return x.trim(); });
  }

  // Split text into records, keeping newlines that sit inside quotes.
  function records(text) {
    var out = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (c === '"') q = !q;
      if ((c === '\n' || c === '\r') && !q) {
        if (c === '\r' && text[i + 1] === '\n') i++;
        out.push(cur); cur = '';
      } else cur += c;
    }
    out.push(cur);
    return out;
  }

  // Lines of "front<TAB>back", "front,back" (CSV with quotes), "front ; back" or "front - back".
  // Anki text exports work too: lines starting with # are skipped.
  function parseText(text) {
    var lines = records(String(text).replace(/^﻿/, '')).filter(function (l) { return l.trim() && !/^#/.test(l); });
    if (!lines.length) return [];
    var sep = lines.some(function (l) { return l.indexOf('\t') >= 0; }) ? '\t'
      : lines.every(function (l) { return / [-–=:] /.test(l) || l.indexOf(',') < 0; }) && lines.some(function (l) { return / [-–=:] /.test(l); }) ? 'dash'
      : lines.some(function (l) { return l.indexOf(';') >= 0; }) && !lines.some(function (l) { return l.indexOf(',') >= 0; }) ? ';'
      : ',';
    var cards = [];
    lines.forEach(function (l, i) {
      var parts;
      if (sep === 'dash') { var m = /^(.*?)\s+[-–=:]\s+(.*)$/.exec(l); parts = m ? [m[1], m[2]] : [l]; }
      else parts = parseCSVLine(l, sep);
      if (parts.length < 2 || !parts[0] || !parts[1]) return;
      if (i === 0 && /^(front|question|term|word)$/i.test(parts[0]) && /^(back|answer|definition|meaning)$/i.test(parts[1])) return;
      var card = { front: parts[0], back: parts[1] };
      if (parts[2]) card.hint = parts[2];
      cards.push(card);
    });
    return cards;
  }

  // ---------- Card types ----------
  // A basic card has a front and a back. A question card ("mcq") has a stem in
  // front, its own options and one or more right answers (indices into options);
  // its back is the right option text, so every view can still show a back.
  // Either kind can carry an explanation and a topic area (domain).
  var LETTERS = 'ABCDEFGH';
  function isQ(c) { return !!c && c.type === 'mcq'; }

  function parseAnswer(ans, options) {
    var n = options.length, out = [];
    var add = function (i) { if (i >= 0 && i < n && out.indexOf(i) < 0) out.push(i); };
    var one = function (a) {
      if (typeof a === 'number') return add(Math.floor(a));
      a = String(a == null ? '' : a).trim();
      if (!a) return;
      if (/^[A-Ha-h]$/.test(a)) return add(LETTERS.indexOf(a.toUpperCase()));
      if (/^\d+$/.test(a) && +a < n) return add(+a);
      var k = normalize(a);
      options.forEach(function (o, i) { if (normalize(o) === k) add(i); });
    };
    if (Array.isArray(ans)) ans.forEach(one);
    else if (typeof ans === 'string' && /^\s*[A-Ha-h](\s*[,;&/ ]\s*[A-Ha-h])+\s*$/.test(ans)) ans.match(/[A-Ha-h]/g).forEach(one);
    else if (typeof ans === 'string' && /^[A-H]{2,8}$/.test(ans.trim())) ans.trim().split('').forEach(one);
    else one(ans);
    return out.sort(function (a, b) { return a - b; });
  }

  function answerText(c) { return c.answer.map(function (i) { return c.options[i]; }).join('; '); }
  function letters(c) { return c.answer.map(function (i) { return LETTERS[i]; }).join(', '); }

  function cleanCard(c) {
    if (!c || typeof c !== 'object') return null;
    var clip = function (v, n) { return String(v == null ? '' : v).trim().slice(0, n); };
    var out;
    var options = Array.isArray(c.options) ? c.options : Array.isArray(c.choices) ? c.choices : null;
    if (options) {
      options = options.map(function (o) { return clip(o && typeof o === 'object' ? o.text : o, 1000); }).filter(Boolean).slice(0, 8);
      var stem = clip(c.front != null ? c.front : c.question || c.q || c.stem || c.prompt, 4000);
      var answer = parseAnswer(c.answer != null ? c.answer : c.correct != null ? c.correct : c.answers, options);
      if (!stem || options.length < 2 || !answer.length) return null;
      out = { id: '', type: 'mcq', front: stem, options: options, answer: answer };
      out.back = answerText(out);
    } else {
      var front = clip(c.front == null ? (c.q || c.question || c.term || '') : c.front, 4000);
      var back = clip(c.back == null ? (c.a || c.answer || c.definition || '') : c.back, 4000);
      if (!front || !back) return null;
      out = { id: '', front: front, back: back };
      if (c.hint) out.hint = clip(c.hint, 500);
    }
    out.id = typeof c.id === 'string' && c.id ? c.id : uid();
    var explain = c.explain || c.explanation || c.rationale;
    if (explain) out.explain = clip(explain, 4000);
    var domain = c.domain || c.topic || c.section;
    if (domain) out.domain = clip(domain, 80);
    return out;
  }

  // A table with a header row: question, A, B, C, D (up to H), answer, explanation, domain.
  // A row with a "back" and no options is a basic card.
  function parseQuestionTable(text) {
    var rows = records(String(text).replace(/^﻿/, '')).filter(function (l) { return l.trim() && !/^#/.test(l); });
    if (rows.length < 2) return null;
    var sep = rows[0].indexOf('\t') >= 0 ? '\t' : rows[0].indexOf(';') >= 0 && rows[0].indexOf(',') < 0 ? ';' : ',';
    var head = parseCSVLine(rows[0], sep).map(function (h) { return h.toLowerCase().replace(/[^a-z ]/g, '').trim(); });
    var col = function (re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return -1; };
    var q = col(/^(question|q|stem|prompt|front)$/), ans = col(/^(answer|answers|correct|correct answers?|key)$/);
    var opts = [];
    head.forEach(function (h, i) { var m = /^(?:option|choice|answer)? ?([a-h])$/.exec(h); if (m) opts[LETTERS.indexOf(m[1].toUpperCase())] = i; });
    opts = opts.filter(function (i) { return i !== undefined; });
    if (q < 0 || (opts.length < 2 && col(/^back$/) < 0)) return null;
    var ex = col(/explan|rationale|why/), dom = col(/^(domain|topic|section|category|area)$/), back = col(/^back$/);
    return rows.slice(1).map(function (r) {
      var f = parseCSVLine(r, sep), get = function (i) { return i >= 0 ? f[i] || '' : ''; };
      var o = opts.map(get).filter(Boolean);
      var card = o.length >= 2 ? { question: get(q), options: o, answer: get(ans) } : { front: get(q), back: get(back) };
      card.explanation = get(ex); card.domain = get(dom);
      return card;
    });
  }

  function cleanDeck(d, fallbackName) {
    var cards = (Array.isArray(d.cards) ? d.cards : Array.isArray(d.questions) ? d.questions : []).map(cleanCard).filter(Boolean);
    if (Array.isArray(d.cards) && Array.isArray(d.questions)) cards = cards.concat(d.questions.map(cleanCard).filter(Boolean));
    var seen = {};
    cards.forEach(function (c) { while (seen[c.id]) c.id = uid(); seen[c.id] = 1; });
    var out = {
      id: uid(),
      name: String(d.name || d.title || fallbackName || 'Imported deck').slice(0, 80),
      desc: String(d.desc || d.description || '').slice(0, 300),
      color: /^[a-z]+$/.test(d.color || '') ? d.color : 'violet',
      cards: cards,
      created: Date.now()
    };
    if (Array.isArray(d.domains)) {
      out.domains = d.domains.map(function (x) {
        return typeof x === 'string' ? { name: x.slice(0, 80) } : x && x.name ? { name: String(x.name).slice(0, 80), weight: +x.weight > 0 ? +x.weight : undefined } : null;
      }).filter(Boolean).slice(0, 30);
    }
    if (d.exam && typeof d.exam === 'object') {
      var e = d.exam, num = function (v, lo, hi) { v = +v; return v >= lo && v <= hi ? Math.round(v) : undefined; };
      out.exam = { count: num(e.count || e.questions, 1, 500), minutes: num(e.minutes || e.time, 1, 600), pass: num(e.pass || e.passMark, 1, 100) };
    }
    return out;
  }

  // Accepts this app's export ({ decks: [...] }), a single deck ({ name, cards }),
  // a bare array of cards, or delimited text. Returns a list of decks.
  function parseImport(text, fileName) {
    var base = String(fileName || '').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
    var trimmed = String(text).trim().replace(/^```(?:json)?\s*\n?|\n?\s*```$/gi, '').trim();
    if (!/^[\[{]/.test(trimmed) && /\{[\s\S]*"(cards|questions)"[\s\S]*\}/.test(trimmed)) trimmed = trimmed.slice(trimmed.indexOf('{'), trimmed.lastIndexOf('}') + 1);
    if (/^[\[{]/.test(trimmed)) {
      var data;
      try { data = JSON.parse(trimmed); } catch (e) { throw new Error('That JSON couldn’t be read.'); }
      var list = Array.isArray(data) ? (data.length && data[0] && data[0].cards ? data : [{ name: base, cards: data }])
        : Array.isArray(data.decks) ? data.decks : [data];
      var decks = list.map(function (d) { return cleanDeck(d || {}, base); }).filter(function (d) { return d.cards.length; });
      if (!decks.length) throw new Error('No cards with both a front and a back were found.');
      return decks;
    }
    var table = parseQuestionTable(text);
    var cards = (table || parseText(text)).map(cleanCard).filter(Boolean);
    if (!cards.length) throw new Error('No cards found. Put one card per line, with the front and back separated by a tab, a comma or " - ".');
    return [cleanDeck({ name: base, cards: cards })];
  }

  function csvField(s) { s = String(s); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

  function toCSV(deck) {
    if (deck.cards.some(isQ)) {
      var width = Math.max(4, Math.max.apply(null, deck.cards.map(function (c) { return isQ(c) ? c.options.length : 0; })));
      var head = ['question'].concat(LETTERS.slice(0, width).split(''), ['answer', 'explanation', 'domain', 'back']);
      return head.join(',') + '\n' + deck.cards.map(function (c) {
        var opts = []; for (var i = 0; i < width; i++) opts.push(isQ(c) ? c.options[i] || '' : '');
        return [c.front].concat(opts, [isQ(c) ? letters(c).replace(/ /g, '') : '', c.explain || '', c.domain || '', isQ(c) ? '' : c.back]).map(csvField).join(',');
      }).join('\n') + '\n';
    }
    return 'front,back,hint\n' + deck.cards.map(function (c) { return [c.front, c.back, c.hint || ''].map(csvField).join(','); }).join('\n') + '\n';
  }
  function toTSV(deck) {
    var clean = function (s) { return String(s || '').replace(/[\t\r\n]+/g, ' '); };
    return '#separator:tab\n#html:false\n' + deck.cards.map(function (c) {
      if (isQ(c)) {
        var front = c.front + ' ' + c.options.map(function (o, i) { return '(' + LETTERS[i] + ') ' + o; }).join(' ');
        return clean(front) + '\t' + clean(letters(c) + ': ' + c.back + (c.explain ? ' — ' + c.explain : ''));
      }
      return clean(c.front) + '\t' + clean(c.back);
    }).join('\n') + '\n';
  }
  function toJSON(decks) {
    return JSON.stringify({ app: 'cramble', version: 1, decks: decks.map(function (d) {
      var out = { name: d.name, desc: d.desc || '', color: d.color };
      if (d.domains) out.domains = d.domains;
      if (d.exam) out.exam = d.exam;
      out.cards = d.cards.map(function (c) {
        var o = isQ(c) ? { question: c.front, options: c.options, answer: c.answer.map(function (i) { return LETTERS[i]; }) } : { front: c.front, back: c.back };
        if (c.hint) o.hint = c.hint;
        if (c.explain) o.explanation = c.explain;
        if (c.domain) o.domain = c.domain;
        return o;
      });
      return out;
    }) }, null, 2);
  }

  // ---------- Exams ----------
  // Pick n cards, spread across topic areas by weight when the deck has weights.
  function pickExam(cards, domains, n, rand) {
    var pool = shuffle(cards.slice(), rand);
    n = Math.min(n || pool.length, pool.length);
    var weighted = (domains || []).filter(function (d) { return d.weight > 0; });
    if (!weighted.length) return pool.slice(0, n);
    var total = weighted.reduce(function (a, d) { return a + d.weight; }, 0), out = [], used = {};
    weighted.forEach(function (d) {
      var want = Math.round(d.weight / total * n);
      pool.forEach(function (c) { if (want > 0 && c.domain === d.name && !used[c.id] && out.length < n) { out.push(c); used[c.id] = 1; want--; } });
    });
    pool.forEach(function (c) { if (out.length < n && !used[c.id]) { out.push(c); used[c.id] = 1; } });
    return shuffle(out, rand);
  }

  function sameSet(a, b) { return a.length === b.length && a.slice().sort().join() === b.slice().sort().join(); }

  // ---------- Formatting ----------
  // A small, safe subset of Markdown for card text: `code`, ```code blocks```,
  // **bold**, *italic*, "- " and "1. " lists, and line breaks. Everything else is escaped.
  function escHTML(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function md(src) {
    var keep = [];
    var hold = function (html) { keep.push(html); return '\u0000' + (keep.length - 1) + '\u0000'; };
    var s = String(src == null ? '' : src).replace(/\r\n?/g, '\n');
    s = s.replace(/```[\w+-]*[ \t]*\n?([\s\S]*?)\n?```/g, function (_, code) { return '\n' + hold('<pre><code>' + escHTML(code) + '</code></pre>') + '\n'; });
    s = s.replace(/`([^`\n]+)`/g, function (_, code) { return hold('<code>' + escHTML(code) + '</code>'); });
    s = escHTML(s)
      .replace(/\*\*(?=\S)([^*\n]*?\S)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?![*\w])/g, '$1<em>$2</em>');
    var out = [], list = '';
    s.split('\n').forEach(function (line) {
      var m = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/.exec(line);
      var kind = m ? (m[1] ? 'ol' : 'ul') : '';
      if (list && kind !== list) { out.push('</' + list + '>'); list = ''; }
      if (m) { if (!list) { out.push('<' + kind + '>'); list = kind; } out.push('<li>' + m[2] + '</li>'); }
      else out.push(line + '\n');
    });
    if (list) out.push('</' + list + '>');
    s = out.join('').replace(/\n+$/, '').replace(/\n*(\u0000\d+\u0000)\n*/g, '$1').replace(/\n/g, '<br>');
    return s.replace(/\u0000(\d+)\u0000/g, function (_, i) { return keep[+i]; });
  }

  // ---------- Helpers ----------
  function shuffle(a, rand) {
    rand = rand || Math.random;
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  // Up to n wrong options for a multiple-choice question, unlike the right answer and each other.
  function distractors(cards, card, field, n, rand) {
    var right = normalize(card[field]);
    var seen = {}; seen[right] = 1;
    var pool = shuffle(cards.slice(), rand), out = [];
    for (var i = 0; i < pool.length && out.length < n; i++) {
      var k = normalize(pool[i][field]);
      if (seen[k]) continue;
      seen[k] = 1; out.push(pool[i][field]);
    }
    return out;
  }

  return {
    dayOf: dayOf, dayKey: dayKey,
    fresh: fresh, review: review, nextInterval: nextInterval, intervalLabel: intervalLabel, stage: stage,
    normalize: normalize, distance: distance, answers: answers, check: check,
    uid: uid, parseText: parseText, parseImport: parseImport, cleanCard: cleanCard, cleanDeck: cleanDeck, toCSV: toCSV, toTSV: toTSV, toJSON: toJSON,
    shuffle: shuffle, distractors: distractors,
    LETTERS: LETTERS, isQ: isQ, parseAnswer: parseAnswer, letters: letters, pickExam: pickExam, sameSet: sameSet, md: md, escHTML: escHTML
  };
});
