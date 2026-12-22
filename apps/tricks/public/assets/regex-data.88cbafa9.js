/*!
 * Regex course: lessons, cheat sheet and the checker. No DOM code.
 *
 * A task gives the learner a pattern box (and flags) and one of:
 *   matches: { text, want: [...] }   all matches (found with g) must be exactly `want`
 *   lines:   { match: [...], skip: [...] }   the pattern must match (even an empty match) every
 *            `match` line and nothing in any `skip` line
 *   replace: { text, result }   text.replace(pattern with g, replacement) must give `result`
 * `answer` is one solution { pattern, flags, replacement }, checked by tools/check-lessons.js.
 */
(function (root) {
  'use strict';

  /** Compile a pattern; always global so every match is found. */
  function compile(pattern, flags) {
    const f = Array.from(new Set(('g' + (flags || '').replace(/[^imsuy]/g, '')).split(''))).join('');
    try { return { re: new RegExp(pattern, f) }; } catch (e) { return { error: e.message.replace(/^Invalid regular expression: /, '') }; }
  }

  /** All matches of re in text: [{ index, text, groups: [...] }]. Empty matches are skipped. */
  function run(re, text) {
    const out = [];
    re.lastIndex = 0;
    let m; let guard = 0;
    while ((m = re.exec(text)) && guard++ < 5000) {
      if (m[0] === '') { re.lastIndex++; continue; }
      out.push({ index: m.index, text: m[0], groups: m.slice(1) });
    }
    return out;
  }

  /** Evaluate the learner's input against a task. */
  function check(task, input) {
    const pattern = input.pattern || '';
    if (!pattern) return { ok: false, empty: true };
    const c = compile(pattern, input.flags);
    if (c.error) return { ok: false, error: c.error };
    const re = c.re;
    if (task.matches) {
      const found = run(re, task.matches.text).map((m) => m.text);
      return { ok: JSON.stringify(found) === JSON.stringify(task.matches.want), found, re };
    }
    if (task.lines) {
      const rows = [];
      for (const line of task.lines.match) { re.lastIndex = 0; rows.push({ line, want: true, got: re.test(line) }); }
      for (const line of task.lines.skip) { re.lastIndex = 0; rows.push({ line, want: false, got: re.test(line) }); }
      return { ok: rows.every((r) => r.want === r.got), rows, re };
    }
    if (task.replace) {
      re.lastIndex = 0;
      const out = task.replace.text.replace(re, input.replacement || '');
      return { ok: out === task.replace.result, out, re };
    }
    return { ok: false };
  }

  const lessons = [
    {
      id: 'rx-welcome',
      title: 'What a regex is',
      syntax: ['cat'],
      body: `
        <p>A <strong>regular expression</strong> (regex) is a small pattern that describes text. Search tools, code editors, form validators and almost every programming language use them to find, check and change text.</p>
        <p>The simplest pattern is plain text: <code>cat</code> finds every <em>cat</em>, including the one inside <em>concatenate</em>. Type a pattern between the slashes and the matches light up as you type.</p>`,
      tasks: [
        { prompt: 'Find every <em>cat</em>.', matches: { text: 'The cat sat on the mat next to another cat.', want: ['cat', 'cat'] }, answer: { pattern: 'cat' } },
        { prompt: 'Find the word <em>2026</em> wherever it appears.', matches: { text: 'Plans for 2026: launch in March 2026, review in 2027.', want: ['2026', '2026'] }, answer: { pattern: '2026' } }
      ]
    },
    {
      id: 'rx-flags',
      title: 'Ignoring case with flags',
      syntax: ['i', 'g'],
      body: `
        <p>Patterns are case-sensitive: <code>hello</code> doesn't find <em>Hello</em>. <strong>Flags</strong> change how the whole pattern works. Type them in the small box after the closing slash.</p>
        <table class="keys"><tr><td><code>i</code></td><td>ignore case</td></tr><tr><td><code>g</code></td><td>global: find every match, not just the first (always on here)</td></tr><tr><td><code>m</code></td><td>multiline: <code>^</code> and <code>$</code> work per line (lesson 8)</td></tr><tr><td><code>s</code></td><td>lets <code>.</code> match line breaks too</td></tr></table>`,
      tasks: [
        { prompt: 'Find every <em>hello</em>, whatever its case.', matches: { text: 'Hello! hello? HELLO... hElLo.', want: ['Hello', 'hello', 'HELLO', 'hElLo'] }, answer: { pattern: 'hello', flags: 'i' } }
      ]
    },
    {
      id: 'rx-dot',
      title: 'Any character, and escaping',
      syntax: ['.', '\\.'],
      body: `
        <p>A dot <code>.</code> matches <strong>any one character</strong> (except a line break). <code>c.t</code> finds <em>cat</em>, <em>cot</em>, <em>c7t</em> and <em>c t</em>.</p>
        <p>Some characters have special meanings: <code>. * + ? ^ $ ( ) [ ] { } | \\ /</code>. To match one literally, put a backslash before it: <code>\\.</code> matches a real full stop.</p>`,
      tasks: [
        { prompt: 'Find <em>bat</em>, <em>bet</em>, <em>bit</em> and <em>but</em> with one pattern.', matches: { text: 'bat bet bit but', want: ['bat', 'bet', 'bit', 'but'] }, answer: { pattern: 'b.t' } },
        { prompt: 'Find every <em>.js</em> file extension, and nothing else. The dot must be a real dot.', matches: { text: 'app.js, tests.js, ajs.txt, main.css', want: ['.js', '.js'] }, answer: { pattern: '\\.js' } },
        { prompt: 'Find the price including its dollar sign: <em>$5</em>.', matches: { text: 'It costs $5 today.', want: ['$5'] }, answer: { pattern: '\\$5' } }
      ]
    },
    {
      id: 'rx-classes',
      title: 'Character classes',
      syntax: ['[abc]', '[a-z]', '[^abc]'],
      body: `
        <p>Square brackets match <strong>one character from a set</strong>. <code>gr[ae]y</code> finds both <em>gray</em> and <em>grey</em>.</p>
        <p>A hyphen makes a range: <code>[a-z]</code> is any lowercase letter, <code>[0-9]</code> any digit, <code>[A-Za-z]</code> any letter. A caret first <strong>negates</strong> the set: <code>[^0-9]</code> is anything that isn't a digit.</p>
        <p class="tip">Inside brackets most special characters lose their meaning, so <code>[.?]</code> means a real dot or question mark.</p>`,
      tasks: [
        { prompt: 'Find both spellings: <em>gray</em> and <em>grey</em>, but not <em>groy</em>.', matches: { text: 'gray grey groy', want: ['gray', 'grey'] }, answer: { pattern: 'gr[ae]y' } },
        { prompt: 'Find every vowel.', matches: { text: 'regex', want: ['e', 'e'] }, answer: { pattern: '[aeiou]' } },
        { prompt: 'Match the lines with a version from v1 to v5, and skip the others.', lines: { match: ['v1', 'v3', 'v5'], skip: ['v6', 'v9', 'vx'] }, answer: { pattern: 'v[1-5]' } },
        { prompt: 'Find every character that is not a letter or a space.', matches: { text: 'Hi, you 2!', want: [',', '2', '!'] }, answer: { pattern: '[^A-Za-z ]' } }
      ]
    },
    {
      id: 'rx-shorthand',
      title: 'Digits, word characters and spaces',
      syntax: ['\\d', '\\w', '\\s'],
      body: `
        <p>Some sets are so common they have shortcuts:</p>
        <table class="keys">
          <tr><td><code>\\d</code></td><td>a digit, like <code>[0-9]</code></td></tr>
          <tr><td><code>\\w</code></td><td>a word character: letter, digit or underscore</td></tr>
          <tr><td><code>\\s</code></td><td>whitespace: space, tab or line break</td></tr>
          <tr><td><code>\\D \\W \\S</code></td><td>the opposite of each</td></tr>
        </table>`,
      tasks: [
        { prompt: 'Find every digit.', matches: { text: 'Room 12, floor 3', want: ['1', '2', '3'] }, answer: { pattern: '\\d' } },
        { prompt: 'Find each time like <em>9:30</em> or <em>4:15</em> (one digit, a colon, two digits).', matches: { text: 'Open 9:30 to 4:15, lunch at 1:00.', want: ['9:30', '4:15', '1:00'] }, answer: { pattern: '\\d:\\d\\d' } },
        { prompt: 'Find every character that isn\'t whitespace and isn\'t a word character.', matches: { text: 'a-b c.d!', want: ['-', '.', '!'] }, answer: { pattern: '[^\\w\\s]' } }
      ]
    },
    {
      id: 'rx-quantifiers',
      title: 'Repeating: * + ?',
      syntax: ['*', '+', '?'],
      body: `
        <p>A <strong>quantifier</strong> after something says how many times it can repeat:</p>
        <table class="keys">
          <tr><td><code>+</code></td><td>one or more: <code>\\d+</code> is a whole number</td></tr>
          <tr><td><code>*</code></td><td>zero or more</td></tr>
          <tr><td><code>?</code></td><td>zero or one, so optional: <code>colou?r</code></td></tr>
        </table>`,
      tasks: [
        { prompt: 'Find each whole number.', matches: { text: 'I have 3 cats, 12 fish and 150 ants.', want: ['3', '12', '150'] }, answer: { pattern: '\\d+' } },
        { prompt: 'Find both <em>color</em> and <em>colour</em>.', matches: { text: 'color, colour, colr', want: ['color', 'colour'] }, answer: { pattern: 'colou?r' } },
        { prompt: 'Match a laugh: <em>ha</em> then any number of extra <em>a</em>s. Skip the others.', lines: { match: ['ha', 'haa', 'haaaaa'], skip: ['h', 'hah', 'aha'] }, answer: { pattern: '^ha+$' } },
        { prompt: 'Find each word (one or more word characters).', matches: { text: 'Hello, big world!', want: ['Hello', 'big', 'world'] }, answer: { pattern: '\\w+' } }
      ]
    },
    {
      id: 'rx-counts',
      title: 'Exact counts',
      syntax: ['{3}', '{2,4}', '{2,}'],
      body: `
        <p>Curly braces give an exact count: <code>\\d{4}</code> is four digits. <code>{2,4}</code> means two to four, and <code>{2,}</code> means two or more.</p>`,
      tasks: [
        { prompt: 'Find each four-digit year.', matches: { text: 'Born 1990, moved 2004, room 12, flat 7.', want: ['1990', '2004'] }, answer: { pattern: '\\d{4}' } },
        { prompt: 'Find the hex colours: a <code>#</code> and exactly six characters from 0-9 and a-f.', matches: { text: 'Use #1d7f45 or #fff or #e7e5df.', want: ['#1d7f45', '#e7e5df'] }, answer: { pattern: '#[0-9a-f]{6}', flags: 'i' } }
      ]
    },
    {
      id: 'rx-anchors',
      title: 'Start and end: ^ and $',
      syntax: ['^', '$', 'm'],
      body: `
        <p><code>^</code> matches the <strong>start</strong> of the text and <code>$</code> the <strong>end</strong>. They don't match characters, just positions. <code>^\\d+$</code> means "nothing but digits".</p>
        <p>With the <code>m</code> flag they match at the start and end of <strong>every line</strong> instead.</p>`,
      tasks: [
        { prompt: 'Match lines that are only digits.', lines: { match: ['123', '7', '2026'], skip: ['12a', 'a12', '1 2'] }, answer: { pattern: '^\\d+$' } },
        { prompt: 'Match lines that start with <em>ERROR</em>.', lines: { match: ['ERROR disk full', 'ERROR: timeout'], skip: ['No ERROR here', 'error lower'] }, answer: { pattern: '^ERROR' } },
        { prompt: 'Find the first word of every line. You\'ll need the <code>m</code> flag.', matches: { text: 'alpha one\nbeta two\ngamma three', want: ['alpha', 'beta', 'gamma'] }, answer: { pattern: '^\\w+', flags: 'm' } }
      ]
    },
    {
      id: 'rx-boundaries',
      title: 'Word boundaries',
      syntax: ['\\b'],
      body: `
        <p><code>\\b</code> matches a <strong>word boundary</strong>: the point between a word character and anything else. <code>\\bcat\\b</code> finds <em>cat</em> on its own, but not inside <em>concatenate</em> or <em>cats</em>.</p>`,
      tasks: [
        { prompt: 'Find <em>cat</em> only as a whole word.', matches: { text: 'cat concatenate cats bobcat cat.', want: ['cat', 'cat'] }, answer: { pattern: '\\bcat\\b' } },
        { prompt: 'Find words that start with <em>re</em>.', matches: { text: 'redo, care, rerun, more, read', want: ['redo', 'rerun', 'read'] }, answer: { pattern: '\\bre\\w*' } }
      ]
    },
    {
      id: 'rx-alternation',
      title: 'Either-or and groups',
      syntax: ['a|b', '( )'],
      body: `
        <p>A pipe <code>|</code> means <strong>or</strong>: <code>cat|dog</code> finds either. It splits the whole pattern, so use <strong>brackets</strong> to keep it local: <code>I like (cats|dogs)</code>.</p>
        <p>Brackets also let a quantifier repeat a group: <code>(ha)+</code> finds <em>hahaha</em>.</p>`,
      tasks: [
        { prompt: 'Find every <em>cat</em> or <em>dog</em>.', matches: { text: 'cat, bird, dog, fish, cat', want: ['cat', 'dog', 'cat'] }, answer: { pattern: 'cat|dog' } },
        { prompt: 'Match the image file names (ending in .png, .jpg or .gif). Skip the rest.', lines: { match: ['photo.jpg', 'icon.png', 'anim.gif'], skip: ['notes.txt', 'png.doc', 'jpg'] }, answer: { pattern: '\\.(png|jpg|gif)$' } },
        { prompt: 'Find each run of repeated <em>ha</em>.', matches: { text: 'hahaha, ha, hah', want: ['hahaha', 'ha', 'ha'] }, answer: { pattern: '(ha)+' } }
      ]
    },
    {
      id: 'rx-replace',
      title: 'Capture groups and replacing',
      syntax: ['( )', '$1', '$&'],
      body: `
        <p>Each pair of brackets <strong>captures</strong> the text it matched. In a replacement, <code>$1</code> is the first group, <code>$2</code> the second, and <code>$&amp;</code> the whole match.</p>
        <pre class="md-sample">Pattern:  (\\w+) (\\w+)\nReplace:  $2 $1\n"Ada Lovelace" → "Lovelace Ada"</pre>
        <p>These tasks have a <strong>Replace with</strong> box. Every match is replaced.</p>`,
      tasks: [
        { prompt: 'Replace every <em>colour</em> with <em>color</em>.', replace: { text: 'colour me, colourful colours', result: 'color me, colorful colors' }, answer: { pattern: 'colour', replacement: 'color' } },
        { prompt: 'Swap first and last names.', replace: { text: 'Ada Lovelace\nGrace Hopper', result: 'Lovelace Ada\nHopper Grace' }, answer: { pattern: '(\\w+) (\\w+)', replacement: '$2 $1' } },
        { prompt: 'Change dates from <em>2026-12-09</em> to <em>09/12/2026</em>.', replace: { text: 'Due 2026-12-09, paid 2027-01-15', result: 'Due 09/12/2026, paid 15/01/2027' }, answer: { pattern: '(\\d{4})-(\\d{2})-(\\d{2})', replacement: '$3/$2/$1' } },
        { prompt: 'Wrap every number in square brackets.', replace: { text: 'Steps 1, 22 and 333', result: 'Steps [1], [22] and [333]' }, answer: { pattern: '\\d+', replacement: '[$&]' } }
      ]
    },
    {
      id: 'rx-named',
      title: 'Named groups and non-capturing groups',
      syntax: ['(?<name>)', '$<name>', '(?:)'],
      body: `
        <p>Numbers get confusing in long patterns, so you can name a group: <code>(?&lt;year&gt;\\d{4})</code>. Use it in a replacement as <code>$&lt;year&gt;</code>, and in code as <code>match.groups.year</code>.</p>
        <p>When you need brackets only for grouping, <code>(?:...)</code> groups without capturing, so it doesn't use up a number.</p>`,
      tasks: [
        { prompt: 'Turn <em>key=value</em> pairs into <em>value: key</em> using named groups <code>key</code> and <code>value</code>.', replace: { text: 'name=Ada\nrole=engineer', result: 'Ada: name\nengineer: role' }, answer: { pattern: '(?<key>\\w+)=(?<value>\\w+)', replacement: '$<value>: $<key>' } },
        { prompt: 'Swap the words around <em>and</em>, using <code>(?:…)</code> for the part you don\'t need to keep.', replace: { text: 'salt and pepper\nfish and chips', result: 'pepper and salt\nchips and fish' }, answer: { pattern: '(\\w+)(?: and )(\\w+)', replacement: '$2 and $1' } }
      ]
    },
    {
      id: 'rx-lazy',
      title: 'Greedy and lazy',
      syntax: ['.*', '.*?', '+?'],
      body: `
        <p>Quantifiers are <strong>greedy</strong>: they take as much as they can. On <em>&lt;b&gt;hi&lt;/b&gt;</em>, the pattern <code>&lt;.+&gt;</code> matches the whole thing, not just <em>&lt;b&gt;</em>.</p>
        <p>Add <code>?</code> after a quantifier to make it <strong>lazy</strong>, taking as little as it can: <code>&lt;.+?&gt;</code> matches each tag separately. Often a negated class is clearer still: <code>&lt;[^&gt;]+&gt;</code>.</p>`,
      tasks: [
        { prompt: 'Find each HTML tag separately.', matches: { text: '<b>bold</b> and <i>it</i>', want: ['<b>', '</b>', '<i>', '</i>'] }, answer: { pattern: '<.+?>' } },
        { prompt: 'Find each quoted string, including its quotes.', matches: { text: 'say "hi" then "bye" now', want: ['"hi"', '"bye"'] }, answer: { pattern: '".*?"' } }
      ]
    },
    {
      id: 'rx-lookaround',
      title: 'Lookahead and lookbehind',
      syntax: ['(?=)', '(?!)', '(?<=)', '(?<!)'],
      body: `
        <p>Lookarounds check what comes before or after a match <strong>without including it</strong>:</p>
        <table class="keys">
          <tr><td><code>x(?=y)</code></td><td>x, if y follows</td></tr>
          <tr><td><code>x(?!y)</code></td><td>x, if y doesn't follow</td></tr>
          <tr><td><code>(?&lt;=y)x</code></td><td>x, if y comes before</td></tr>
          <tr><td><code>(?&lt;!y)x</code></td><td>x, if y doesn't come before</td></tr>
        </table>`,
      tasks: [
        { prompt: 'Find the amounts after a dollar sign, without the dollar sign.', matches: { text: 'Pay $30 now, $5 later, 7 points', want: ['30', '5'] }, answer: { pattern: '(?<=\\$)\\d+' } },
        { prompt: 'Find each number that is followed by <em>px</em>, without the <em>px</em>.', matches: { text: 'width: 120px; height: 50%; gap: 8px', want: ['120', '8'] }, answer: { pattern: '\\d+(?=px)' } },
        { prompt: 'Match passwords that contain at least one digit, using a lookahead at the start.', lines: { match: ['abc1', '9lives', 'pass2word'], skip: ['abc', 'password', 'nine'] }, answer: { pattern: '^(?=.*\\d)' } }
      ]
    },
    {
      id: 'rx-backrefs',
      title: 'Backreferences',
      syntax: ['\\1', '\\k<name>'],
      body: `
        <p>Inside a pattern, <code>\\1</code> means "the same text group 1 matched". <code>(\\w)\\1</code> finds a doubled letter, and <code>\\b(\\w+) \\1\\b</code> finds a word typed twice.</p>`,
      tasks: [
        { prompt: 'Find each doubled letter.', matches: { text: 'bookkeeper', want: ['oo', 'kk', 'ee'] }, answer: { pattern: '(\\w)\\1' } },
        { prompt: 'Fix the repeated words: replace each doubled word with one copy.', replace: { text: 'This is is a test of the the editor.', result: 'This is a test of the editor.' }, answer: { pattern: '\\b(\\w+) \\1\\b', replacement: '$1' } }
      ]
    },
    {
      id: 'rx-real',
      title: 'Real-world patterns',
      syntax: [],
      body: `
        <p>Time to put it together. Real patterns are built up from the same small parts, one piece at a time. Don't try to be perfect: a pattern only needs to handle the text you'll actually feed it.</p>
        <p class="tip">For email addresses in real code, a simple check like <code>^\\S+@\\S+\\.\\S+$</code> plus a confirmation email beats a giant "complete" regex.</p>`,
      tasks: [
        { prompt: 'Find each email address.', matches: { text: 'Mail ada@example.com or grace.h@navy.mil today.', want: ['ada@example.com', 'grace.h@navy.mil'] }, answer: { pattern: '[\\w.]+@\\w+\\.\\w+' } },
        { prompt: 'Match the valid Australian mobile numbers: <em>04</em> then eight digits, with optional spaces after the 4th and 7th digits.', lines: { match: ['0412345678', '0412 345 678'], skip: ['0312345678', '041234567', '0412-345-678'] }, answer: { pattern: '^04\\d{2} ?\\d{3} ?\\d{3}$' } },
        { prompt: 'Pull the level and message out of each log line: <em>[WARN] Disk low</em> becomes <em>WARN: Disk low</em>.', replace: { text: '[WARN] Disk low\n[ERROR] Out of memory', result: 'WARN: Disk low\nERROR: Out of memory' }, answer: { pattern: '\\[(\\w+)\\] (.*)', replacement: '$1: $2' } }
      ]
    },
    {
      id: 'rx-done',
      title: 'Cheat sheet',
      syntax: [],
      final: true,
      body: '<p>That covers the regex you\'ll use day to day. Here it all is on one page. Try anything in the playground.</p>'
    }
  ];

  const sheet = [
    ['Characters', [['abc', 'The text abc'], ['.', 'Any character except a line break'], ['\\. \\* \\\\', 'A literal . * or \\'], ['\\n \\t', 'Line break, tab']]],
    ['Sets', [['[abc]', 'a, b or c'], ['[a-z0-9]', 'A lowercase letter or digit'], ['[^abc]', 'Anything except a, b or c'], ['\\d \\w \\s', 'Digit, word character, whitespace'], ['\\D \\W \\S', 'Not a digit, word character, whitespace']]],
    ['Repeats', [['a* a+ a?', 'Zero or more, one or more, optional'], ['a{3} a{2,4} a{2,}', 'Exactly 3, 2 to 4, 2 or more'], ['a+? a*?', 'Lazy: as few as possible']]],
    ['Positions', [['^ $', 'Start and end (of each line with m)'], ['\\b \\B', 'Word boundary, not a boundary'], ['x(?=y) x(?!y)', 'x followed by y, not followed by y'], ['(?<=y)x (?<!y)x', 'x after y, not after y']]],
    ['Groups', [['a|b', 'a or b'], ['(abc)', 'Group and capture'], ['(?<name>abc)', 'Named group'], ['(?:abc)', 'Group without capturing'], ['\\1 \\k<name>', 'The same text again']]],
    ['Replacing', [['$1 $<name>', 'A captured group'], ['$&', 'The whole match'], ['$$', 'A literal $']]],
    ['Flags', [['i', 'Ignore case'], ['g', 'Every match'], ['m', '^ and $ per line'], ['s', '. matches line breaks too'], ['u', 'Unicode']]]
  ];

  const playground = {
    pattern: '(?<user>[\\w.]+)@(?<domain>[\\w.]+)',
    flags: 'g',
    text: 'Contact ada@example.com or grace.hopper@navy.mil.\nNot an email: @handle, or user@.\n\nTry your own pattern above, and paste any text here.'
  };

  root.OpenVim = Object.assign(root.OpenVim || {}, { Rx: { compile, run, check }, regexLessons: lessons, regexSheet: sheet, regexPlayground: playground });
})(typeof window !== 'undefined' ? window : globalThis);
