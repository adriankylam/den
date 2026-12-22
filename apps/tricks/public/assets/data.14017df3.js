/*!
 * Tricks Vim course content: lessons, challenges and the command reference.
 *
 * Text notation (same as the engine tests): "|" separates lines, [x] marks
 * the cursor on x, [] marks a cursor on an empty line.
 *
 * A task is done when the editor matches `goal`:
 *   - if the goal text equals the start text, only the cursor position counts;
 *   - otherwise the text must match (cursor anywhere), in Normal mode.
 * `keys` is a suggested answer: shown as a hint and on the keyboard.
 * `setup` keys run before the task starts (to give undo something to undo).
 */
(function (root) {
  'use strict';

  const lessons = [
    {
      id: 'welcome',
      title: 'Welcome to Vim',
      keys: [],
      body: `
        <p><strong>Vim</strong> is a text editor that you drive with the keyboard. Instead of reaching for the mouse, you combine short commands: <kbd>d</kbd><kbd>w</kbd> deletes a word, <kbd>c</kbd><kbd>i</kbd><kbd>"</kbd> changes the text inside quotes, <kbd>.</kbd> repeats your last change.</p>
        <p>It feels strange for an hour or two, then it feels fast. This tutorial runs a small Vim right here in your browser, so you can learn by doing.</p>
        <p>Each lesson explains a few commands, then gives you tasks to do in the editor. The keyboard under the editor lights up the next key if you get stuck. Your progress is saved in this browser.</p>`,
      tasks: [
        { prompt: 'Click the editor (or tap it on a phone), then press <kbd>Enter</kbd> to start.', start: '[W]elcome! Press Enter to begin.', goalKey: 'Enter', keys: '<Enter>' }
      ]
    },
    {
      id: 'modes',
      title: 'Normal mode and Insert mode',
      keys: ['i', 'a', 'A', 'I', 'Esc'],
      body: `
        <p>Vim has <strong>modes</strong>. It starts in <strong>Normal mode</strong>, where every key is a command. To type text, switch to <strong>Insert mode</strong>; the status line shows <code>-- INSERT --</code>. Press <kbd>Esc</kbd> to go back to Normal mode.</p>
        <table class="keys">
          <tr><td><kbd>i</kbd></td><td>insert before the cursor</td></tr>
          <tr><td><kbd>a</kbd></td><td>append after the cursor</td></tr>
          <tr><td><kbd>I</kbd></td><td>insert at the start of the line</td></tr>
          <tr><td><kbd>A</kbd></td><td>append at the end of the line</td></tr>
          <tr><td><kbd>Esc</kbd></td><td>back to Normal mode</td></tr>
        </table>
        <p class="tip">Get used to pressing <kbd>Esc</kbd> as soon as you finish typing. Normal mode is home.</p>`,
      tasks: [
        { prompt: 'Press <kbd>i</kbd>, type <code>Learning </code> (with a space), then press <kbd>Esc</kbd>.', start: '[V]im is fun.', goal: 'Learning Vim is fun.', keys: 'iLearning <Esc>' },
        { prompt: 'Press <kbd>a</kbd> to append after the cursor, type a comma, then <kbd>Esc</kbd>.', start: 'Hell[o] world', goal: 'Hello, world', keys: 'a,<Esc>' },
        { prompt: '<kbd>A</kbd> appends at the end of the line, wherever the cursor is. Add a full stop.', start: '[T]his line needs a full stop', goal: 'This line needs a full stop.', keys: 'A.<Esc>' },
        { prompt: '<kbd>I</kbd> inserts at the start of the line. Add <code>Text </code> at the start.', start: 'inserted at the star[t].', goal: 'Text inserted at the start.', keys: 'IText <Esc>' }
      ]
    },
    {
      id: 'hjkl',
      title: 'Move with h, j, k, l',
      keys: ['h', 'j', 'k', 'l'],
      body: `
        <p>In Normal mode, the four keys under your right hand move the cursor:</p>
        <table class="keys">
          <tr><td><kbd>h</kbd></td><td>left</td><td><kbd>l</kbd></td><td>right</td></tr>
          <tr><td><kbd>j</kbd></td><td>down</td><td><kbd>k</kbd></td><td>up</td></tr>
        </table>
        <p>The arrow keys work too, but <kbd>h</kbd><kbd>j</kbd><kbd>k</kbd><kbd>l</kbd> keep your hands on the home row. A trick to remember: <kbd>j</kbd> hangs down below the line.</p>
        <p class="tip">The highlighted character in the editor is your target.</p>`,
      tasks: [
        { prompt: 'Move to the <code>X</code> using <kbd>j</kbd> and <kbd>l</kbd>.', start: '[S]tart here|.....|..X..|.....', goal: 'Start here|.....|..[X]..|.....', keys: 'jjll' },
        { prompt: 'Now go back to the <code>S</code> with <kbd>k</kbd> and <kbd>h</kbd>.', start: 'Start here|.....|..[X]..|.....', goal: '[S]tart here|.....|..X..|.....', keys: 'kkhh' },
        { prompt: 'Go down to the last line.', start: '[o]ne|two|three|four', goal: 'one|two|three|[f]our', keys: 'jjj' }
      ]
    },
    {
      id: 'words',
      title: 'Move by words: w, e, b',
      keys: ['w', 'e', 'b', 'ge', 'W', 'E', 'B'],
      body: `
        <p>Moving one character at a time is slow. Move by words instead:</p>
        <table class="keys">
          <tr><td><kbd>w</kbd></td><td>start of the next word</td></tr>
          <tr><td><kbd>e</kbd></td><td>end of the word</td></tr>
          <tr><td><kbd>b</kbd></td><td>back to the start of the word</td></tr>
          <tr><td><kbd>ge</kbd></td><td>back to the end of the previous word</td></tr>
        </table>
        <p>Punctuation counts as its own word. The capital versions <kbd>W</kbd>, <kbd>E</kbd> and <kbd>B</kbd> treat anything between spaces as one word, so <code>don't-stop</code> is a single WORD.</p>`,
      tasks: [
        { prompt: 'Jump to <code>fox</code> with <kbd>w</kbd>.', start: '[T]he quick brown fox jumps over the lazy dog', goal: 'The quick brown [f]ox jumps over the lazy dog', keys: 'www' },
        { prompt: 'Move to the end of <code>jumps</code> with <kbd>e</kbd>.', start: 'The quick brown [f]ox jumps over the lazy dog', goal: 'The quick brown fox jump[s] over the lazy dog', keys: 'ee' },
        { prompt: 'Go back to <code>quick</code> with <kbd>b</kbd>.', start: 'The quick brown fox jump[s] over the lazy dog', goal: 'The [q]uick brown fox jumps over the lazy dog', keys: 'bbbb' },
        { prompt: 'Go back to the end of <code>brown</code> with <kbd>g</kbd><kbd>e</kbd>.', start: 'The quick brown [f]ox', goal: 'The quick brow[n] fox', keys: 'ge' },
        { prompt: 'Use <kbd>W</kbd> to jump over the punctuation to <code>with</code>.', start: '[s]ome-thing, with punctuation', goal: 'some-thing, [w]ith punctuation', keys: 'W' }
      ]
    },
    {
      id: 'counts',
      title: 'Counts: 3w, 5j',
      keys: ['3w', '5j', '2e'],
      body: `
        <p>Put a number before a motion to repeat it. <kbd>3</kbd><kbd>w</kbd> moves three words, <kbd>5</kbd><kbd>j</kbd> moves five lines down, <kbd>2</kbd><kbd>e</kbd> goes to the end of the second word.</p>
        <p>Counts work with almost every command in Vim, as you will see.</p>`,
      tasks: [
        { prompt: 'Jump straight to <code>five</code>.', start: '[o]ne two three four five six seven', goal: 'one two three four [f]ive six seven', keys: '4w' },
        { prompt: 'Go down to line 6 in one move.', start: '[1]|2|3|4|5|6|7|8', goal: '1|2|3|4|5|[6]|7|8', keys: '5j' },
        { prompt: 'Go to the end of <code>three</code> in one move.', start: '[o]ne two three four', goal: 'one two thre[e] four', keys: '3e' }
      ]
    },
    {
      id: 'repeat-insert',
      title: 'Insert text many times: 3iha',
      keys: ['3i', '10i'],
      body: `
        <p>A count before <kbd>i</kbd> or <kbd>a</kbd> repeats what you type. The repeat happens when you press <kbd>Esc</kbd>.</p>
        <p><kbd>3</kbd><kbd>i</kbd><code>ha</code><kbd>Esc</kbd> gives <code>hahaha</code>. <kbd>4</kbd><kbd>0</kbd><kbd>i</kbd><code>-</code><kbd>Esc</kbd> draws a line of 40 dashes.</p>`,
      tasks: [
        { prompt: 'Insert ten dashes.', start: '[]', goal: '----------', keys: '10i-<Esc>' },
        { prompt: 'Laugh three times before the <code>!</code>.', start: '[!]', goal: 'hahaha!', keys: '3iha<Esc>' },
        { prompt: 'Append <code> la</code> four times after the word with a count before <kbd>A</kbd>.', start: '[s]ing', goal: 'sing la la la la', keys: '4A la<Esc>' }
      ]
    },
    {
      id: 'find',
      title: 'Find a character: f, F, t, T',
      keys: ['f', 'F', 't', 'T', ';', ','],
      body: `
        <table class="keys">
          <tr><td><kbd>f</kbd><var>x</var></td><td>jump forward to the next <var>x</var> on the line</td></tr>
          <tr><td><kbd>F</kbd><var>x</var></td><td>jump backward to <var>x</var></td></tr>
          <tr><td><kbd>t</kbd><var>x</var></td><td>jump to just before <var>x</var> ("till")</td></tr>
          <tr><td><kbd>T</kbd><var>x</var></td><td>jump backward to just after <var>x</var></td></tr>
          <tr><td><kbd>;</kbd> <kbd>,</kbd></td><td>repeat the last find, forward or backward</td></tr>
        </table>
        <p>These are some of the most useful motions in Vim, especially with operators later (<kbd>d</kbd><kbd>t</kbd><kbd>)</kbd> deletes up to a bracket).</p>`,
      tasks: [
        { prompt: 'Jump to the <code>x</code>.', start: '[F]ind the letter x in this line', goal: 'Find the letter [x] in this line', keys: 'fx' },
        { prompt: 'Go back to the first comma: <kbd>F</kbd><kbd>,</kbd> then <kbd>;</kbd> to repeat it.', start: 'one, two, three, fou[r]', goal: 'one[,] two, three, four', keys: 'F,;;' },
        { prompt: 'Stop just before the bracket with <kbd>t</kbd>.', start: '[c]all(argument)', goal: 'cal[l](argument)', keys: 't(' }
      ]
    },
    {
      id: 'percent',
      title: 'Matching brackets: %',
      keys: ['%'],
      body: `
        <p><kbd>%</kbd> jumps between matching brackets: <code>( )</code>, <code>[ ]</code> and <code>{ }</code>. If the cursor isn't on a bracket, Vim uses the next one on the line.</p>
        <p>This is very handy in code, for example to find the end of a long block.</p>`,
      tasks: [
        { prompt: 'Jump to the bracket that closes this one.', start: 'if [(]a && (b || c)) {', goal: 'if (a && (b || c)[)] {', keys: '%' },
        { prompt: 'Press <kbd>%</kbd> again to jump back.', start: 'if (a && (b || c)[)] {', goal: 'if [(]a && (b || c)) {', keys: '%' },
        { prompt: 'Find the end of the function.', start: 'function f() [{]|  return 1;|}', goal: 'function f() {|  return 1;|[}]', keys: '%' }
      ]
    },
    {
      id: 'line-ends',
      title: 'Start and end of a line: 0, ^, $',
      keys: ['0', '^', '$'],
      body: `
        <table class="keys">
          <tr><td><kbd>0</kbd></td><td>very start of the line</td></tr>
          <tr><td><kbd>^</kbd></td><td>first non-blank character</td></tr>
          <tr><td><kbd>$</kbd></td><td>end of the line</td></tr>
        </table>
        <p>On a QWERTY keyboard, <kbd>^</kbd> is <kbd>Shift</kbd>+<kbd>6</kbd> and <kbd>$</kbd> is <kbd>Shift</kbd>+<kbd>4</kbd>.</p>`,
      tasks: [
        { prompt: 'Go to the very start of the line.', start: '    indented te[x]t here', goal: '[ ]   indented text here', keys: '0' },
        { prompt: 'Go to the first word.', start: '[ ]   indented text here', goal: '    [i]ndented text here', keys: '^' },
        { prompt: 'Go to the end of the line.', start: '    [i]ndented text here', goal: '    indented text her[e]', keys: '$' }
      ]
    },
    {
      id: 'star',
      title: 'Find the word under the cursor: * and #',
      keys: ['*', '#'],
      body: `
        <p><kbd>*</kbd> searches forward for the word under the cursor, and <kbd>#</kbd> searches backward. They match whole words only, and wrap around the end of the text.</p>`,
      tasks: [
        { prompt: 'Jump to the next <code>cat</code>.', start: 'the cat saw a [c]at and another cat', goal: 'the cat saw a cat and another [c]at', keys: '*' },
        { prompt: 'Now search backward.', start: 'the cat saw a cat and another [c]at', goal: 'the cat saw a [c]at and another cat', keys: '#' },
        { prompt: 'Once more, back to the first one.', start: 'the cat saw a [c]at and another cat', goal: 'the [c]at saw a cat and another cat', keys: '#' }
      ]
    },
    {
      id: 'goto-line',
      title: 'Go to a line: gg, G, 5G',
      keys: ['gg', 'G', '5G'],
      body: `
        <table class="keys">
          <tr><td><kbd>g</kbd><kbd>g</kbd></td><td>first line</td></tr>
          <tr><td><kbd>G</kbd></td><td>last line</td></tr>
          <tr><td><var>5</var><kbd>G</kbd></td><td>line 5 (any number works)</td></tr>
        </table>`,
      tasks: [
        { prompt: 'Go to the last line.', start: 'line 1|line 2|line 3|[l]ine 4|line 5|line 6|line 7|line 8', goal: 'line 1|line 2|line 3|line 4|line 5|line 6|line 7|[l]ine 8', keys: 'G' },
        { prompt: 'Go to the first line.', start: 'line 1|line 2|line 3|line 4|line 5|line 6|line 7|[l]ine 8', goal: '[l]ine 1|line 2|line 3|line 4|line 5|line 6|line 7|line 8', keys: 'gg' },
        { prompt: 'Go to line 5.', start: '[l]ine 1|line 2|line 3|line 4|line 5|line 6|line 7|line 8', goal: 'line 1|line 2|line 3|line 4|[l]ine 5|line 6|line 7|line 8', keys: '5G' }
      ]
    },
    {
      id: 'paragraphs',
      title: 'Jump by paragraph: { and }',
      keys: ['}', '{', 'd}'],
      body: `
        <p>A <strong>paragraph</strong> is a block of lines with a blank line before and after it. In code, that is usually a function or a group of related lines.</p>
        <table class="keys">
          <tr><td><kbd>}</kbd></td><td>to the blank line after this paragraph</td></tr>
          <tr><td><kbd>{</kbd></td><td>to the blank line before it</td></tr>
        </table>
        <p>They are fast ways to move through a long file, and they work with operators: <kbd>d</kbd><kbd>}</kbd> deletes to the end of the paragraph.</p>`,
      tasks: [
        { prompt: 'Jump to the blank line after the first paragraph.', start: '[r]oses are red|violets are blue||sugar is sweet', goal: 'roses are red|violets are blue|[]|sugar is sweet', keys: '}' },
        { prompt: 'Go down two paragraphs at once.', start: '[a]|b||c|d||e|f', goal: 'a|b||c|d|[]|e|f', keys: '2}' },
        { prompt: 'Jump back up to the blank line above this paragraph.', start: 'one|two||three|f[o]ur', goal: 'one|two|[]|three|four', keys: '{' }
      ]
    },
    {
      id: 'search',
      title: 'Search: /, ?, n, N',
      keys: ['/', '?', 'n', 'N'],
      body: `
        <p>Type <kbd>/</kbd>, some text, and <kbd>Enter</kbd> to search forward. <kbd>?</kbd> searches backward. Then:</p>
        <table class="keys">
          <tr><td><kbd>n</kbd></td><td>next match</td></tr>
          <tr><td><kbd>N</kbd></td><td>previous match</td></tr>
        </table>
        <p>Matches stay highlighted. Type <code>:noh</code> and <kbd>Enter</kbd> to clear the highlight.</p>`,
      tasks: [
        { prompt: 'Search for <code>pears</code>, then press <kbd>n</kbd> to go to the second one.', start: '[A]pples and pears.|Bananas and pears.|Cherries and pears.', goal: 'Apples and pears.|Bananas and [p]ears.|Cherries and pears.', keys: '/pears<Enter>n' },
        { prompt: 'Go back to the previous match with <kbd>N</kbd>.', start: 'Apples and pears.|Bananas and [p]ears.|Cherries and pears.', setup: '/pears<Enter>', goal: 'Apples and [p]ears.|Bananas and pears.|Cherries and pears.', keys: 'N' },
        { prompt: 'Search backward for <code>Apples</code> with <kbd>?</kbd>.', start: 'Apples and pears.|Bananas and pears.|Cherries and [p]ears.', goal: '[A]pples and pears.|Bananas and pears.|Cherries and pears.', keys: '?Apples<Enter>' }
      ]
    },
    {
      id: 'marks',
      title: 'Marks: m and `',
      keys: ['ma', '`a', "'a", '``'],
      body: `
        <p>A <strong>mark</strong> is a bookmark in the text. <kbd>m</kbd><kbd>a</kbd> drops mark <code>a</code> where the cursor is (any letter works). Later you can jump straight back:</p>
        <table class="keys">
          <tr><td><kbd>\`</kbd><kbd>a</kbd></td><td>jump to the exact spot of mark <code>a</code></td></tr>
          <tr><td><kbd>'</kbd><kbd>a</kbd></td><td>jump to the start of mark <code>a</code>'s line</td></tr>
          <tr><td><kbd>\`</kbd><kbd>\`</kbd></td><td>jump back to where you were before the last jump</td></tr>
        </table>
        <p>Marks are motions, so they work with operators: <kbd>d</kbd><kbd>'</kbd><kbd>a</kbd> deletes every line from here to mark <code>a</code>.</p>`,
      tasks: [
        { prompt: 'Mark <code>a</code> is already set on the <code>w</code> in <code>two</code>. Jump to it with <kbd>`</kbd><kbd>a</kbd>.', start: 'one|two|three|four|fi[v]e', setup: 'ggjlma', goal: 'one|t[w]o|three|four|five', keys: '`a' },
        { prompt: 'Mark this line as <code>b</code> with <kbd>m</kbd><kbd>b</kbd>, jump to the top with <kbd>g</kbd><kbd>g</kbd>, then come back to the start of the marked line with <kbd>\'</kbd><kbd>b</kbd>.', start: 'alpha|beta|gam[m]a|delta', goal: 'alpha|beta|[g]amma|delta', keys: "mbgg'b" },
        { prompt: 'Delete the three lines from <code>start</code> to <code>end</code>: mark the first line, go to the last one, then <kbd>d</kbd><kbd>\'</kbd><kbd>a</kbd>.', start: 'keep|[s]tart|middle|end|keep', goal: 'keep|keep', keys: "majjd'a" }
      ]
    },
    {
      id: 'open-line',
      title: 'Open a new line: o and O',
      keys: ['o', 'O'],
      body: `
        <p><kbd>o</kbd> opens a new line below the cursor and puts you in Insert mode. <kbd>O</kbd> opens one above. No need to go to the end of the line and press <kbd>Enter</kbd>.</p>`,
      tasks: [
        { prompt: 'Add <code>Two</code> on a new line below.', start: '[O]ne|Three', goal: 'One|Two|Three', keys: 'oTwo<Esc>' },
        { prompt: 'Add <code>Second line</code> above the cursor.', start: 'First line|[T]hird line', goal: 'First line|Second line|Third line', keys: 'OSecond line<Esc>' },
        { prompt: 'Add three lines of <code>-</code> below with a count before <kbd>o</kbd>.', start: '[t]itle', goal: 'title|-|-|-', keys: '3o-<Esc>' }
      ]
    },
    {
      id: 'x',
      title: 'Delete characters: x and X',
      keys: ['x', 'X', '3x'],
      body: `
        <p><kbd>x</kbd> deletes the character under the cursor. <kbd>X</kbd> deletes the one before it. With a count, <kbd>3</kbd><kbd>x</kbd> deletes three.</p>`,
      tasks: [
        { prompt: 'Delete the extra <code>h</code>.', start: 'T[h]his has an extra letter.', goal: 'This has an extra letter.', keys: 'x' },
        { prompt: 'Delete the two extra <code>r</code>s before the cursor with <kbd>X</kbd>.', start: 'letterr[r]s', goal: 'letters', keys: 'XX' },
        { prompt: 'Delete the three <code>x</code>s at once.', start: 'What [x]xxis this?', goal: 'What is this?', keys: '3x' }
      ]
    },
    {
      id: 'join-indent',
      title: 'Join and indent: J, >>, <<',
      keys: ['J', 'gJ', '>>', '<<'],
      body: `
        <table class="keys">
          <tr><td><kbd>J</kbd></td><td>join the next line onto this one, with a space</td></tr>
          <tr><td><kbd>g</kbd><kbd>J</kbd></td><td>join without adding a space</td></tr>
          <tr><td><kbd>&gt;</kbd><kbd>&gt;</kbd></td><td>indent the line</td></tr>
          <tr><td><kbd>&lt;</kbd><kbd>&lt;</kbd></td><td>unindent the line</td></tr>
        </table>
        <p>Counts work as usual: <kbd>3</kbd><kbd>J</kbd> joins three lines and <kbd>3</kbd><kbd>&gt;</kbd><kbd>&gt;</kbd> indents three. <kbd>&gt;</kbd> is an operator too, so <kbd>&gt;</kbd><kbd>j</kbd> indents this line and the next.</p>`,
      tasks: [
        { prompt: 'Join the two lines into one sentence.', start: '[T]his sentence was|split in two.', goal: 'This sentence was split in two.', keys: 'J' },
        { prompt: 'Join all three lines with one command.', start: '[r]ed|green|blue', goal: 'red green blue', keys: '3J' },
        { prompt: 'Indent the two lines under <code>if</code>.', start: 'if ready:|[s]tart()|finish()', goal: 'if ready:|    start()|    finish()', keys: '2>>' },
        { prompt: 'This line is indented too far. Unindent it.', start: 'def f():|        [r]eturn 1', goal: 'def f():|    return 1', keys: '<<' }
      ]
    },
    {
      id: 'replace',
      title: 'Replace: r, R and ~',
      keys: ['r', 'R', '~'],
      body: `
        <table class="keys">
          <tr><td><kbd>r</kbd><var>x</var></td><td>replace the character under the cursor with <var>x</var></td></tr>
          <tr><td><kbd>R</kbd></td><td>Replace mode: type over the text until <kbd>Esc</kbd></td></tr>
          <tr><td><kbd>~</kbd></td><td>switch upper and lower case</td></tr>
        </table>`,
      tasks: [
        { prompt: 'Capitalise <code>great</code> with <kbd>r</kbd>.', start: 'Vim is [g]reat', goal: 'Vim is Great', keys: 'rG' },
        { prompt: 'Type over <code>cats</code> with <code>dogs</code> using <kbd>R</kbd>.', start: 'I like [c]ats.', goal: 'I like dogs.', keys: 'Rdogs<Esc>' },
        { prompt: 'Make it shout with <kbd>~</kbd> (try a count).', start: '[v]im', goal: 'VIM', keys: '3~' }
      ]
    },
    {
      id: 'case',
      title: 'Change case: gU, gu, g~',
      keys: ['gU', 'gu', 'g~', 'gUU'],
      body: `
        <p><kbd>~</kbd> flips one character. To change the case of more, use the case <strong>operators</strong>, which take a motion or text object like <kbd>d</kbd> does:</p>
        <table class="keys">
          <tr><td><kbd>g</kbd><kbd>U</kbd></td><td>make uppercase</td></tr>
          <tr><td><kbd>g</kbd><kbd>u</kbd></td><td>make lowercase</td></tr>
          <tr><td><kbd>g</kbd><kbd>~</kbd></td><td>swap case</td></tr>
        </table>
        <p><kbd>g</kbd><kbd>U</kbd><kbd>i</kbd><kbd>w</kbd> uppercases the word under the cursor. Repeat the last letter for the whole line: <kbd>g</kbd><kbd>U</kbd><kbd>U</kbd>, <kbd>g</kbd><kbd>u</kbd><kbd>u</kbd>.</p>`,
      tasks: [
        { prompt: 'Uppercase the word <code>never</code>.', start: 'I will ne[v]er forget', goal: 'I will NEVER forget', keys: 'gUiw' },
        { prompt: 'Stop shouting: lowercase the whole line.', start: '[P]LEASE STOP SHOUTING', goal: 'please stop shouting', keys: 'guu' },
        { prompt: 'Swap the case of everything from the cursor to the end of the line.', start: 'hello [W]ORLD', goal: 'hello world', keys: 'g~$' }
      ]
    },
    {
      id: 'numbers',
      title: 'Add and subtract: Ctrl-a, Ctrl-x',
      keys: ['Ctrl-a', 'Ctrl-x'],
      body: `
        <p><kbd>Ctrl</kbd>+<kbd>a</kbd> adds one to the number under or after the cursor. <kbd>Ctrl</kbd>+<kbd>x</kbd> subtracts one. Give a count to add more: <kbd>5</kbd><kbd>Ctrl</kbd>+<kbd>a</kbd> adds 5.</p>
        <p>The cursor doesn't have to be on the number. Vim finds the next one on the line, which makes these great inside macros.</p>`,
      tasks: [
        { prompt: 'Add one to the version number.', start: '[v]ersion = 2', goal: 'version = 3', keys: '<C-a>' },
        { prompt: 'Make the margin 15 pixels.', start: 'margin: [1]0px;', goal: 'margin: 15px;', keys: '5<C-a>' },
        { prompt: 'Take three off the count.', start: '[l]ives: 9', goal: 'lives: 6', keys: '3<C-x>' }
      ]
    },
    {
      id: 'delete',
      title: 'Delete with d',
      keys: ['dw', 'd$', 'dd', 'd2w', 'dt,'],
      body: `
        <p><kbd>d</kbd> is an <strong>operator</strong>: it waits for a motion, then deletes the text the motion covers. This is the heart of Vim. Every motion you've learned works:</p>
        <table class="keys">
          <tr><td><kbd>d</kbd><kbd>w</kbd></td><td>delete to the next word</td></tr>
          <tr><td><kbd>d</kbd><kbd>$</kbd> or <kbd>D</kbd></td><td>delete to the end of the line</td></tr>
          <tr><td><kbd>d</kbd><kbd>d</kbd></td><td>delete the whole line</td></tr>
          <tr><td><kbd>d</kbd><kbd>2</kbd><kbd>w</kbd></td><td>delete two words</td></tr>
          <tr><td><kbd>d</kbd><kbd>t</kbd><kbd>,</kbd></td><td>delete up to the next comma</td></tr>
        </table>
        <p class="tip">Think of it as a sentence: <em>verb</em> + <em>count</em> + <em>noun</em>. Delete two words.</p>`,
      tasks: [
        { prompt: 'Delete the word <code>this</code>.', start: 'Delete [t]his word please.', goal: 'Delete word please.', keys: 'dw' },
        { prompt: 'Delete from the cursor to the end of the line.', start: 'Keep this.[ ]Remove the rest.', goal: 'Keep this.', keys: 'D' },
        { prompt: 'Delete the middle line.', start: 'Line one|[D]elete me|Line three', goal: 'Line one|Line three', keys: 'dd' },
        { prompt: 'Delete two words at once.', start: 'This is [r]eally very good', goal: 'This is good', keys: 'd2w' },
        { prompt: 'Delete everything up to the comma.', start: '[r]emove until the comma, keep this', goal: ', keep this', keys: 'dt,' }
      ]
    },
    {
      id: 'change',
      title: 'Change with c, and text objects',
      keys: ['cw', 'ciw', 'ci"', 'ci(', 'cc'],
      body: `
        <p><kbd>c</kbd> works like <kbd>d</kbd>, then puts you in Insert mode so you can type the replacement. <kbd>c</kbd><kbd>w</kbd> changes a word, <kbd>c</kbd><kbd>c</kbd> the whole line, <kbd>C</kbd> to the end of the line.</p>
        <p><strong>Text objects</strong> select a thing around the cursor, wherever the cursor is inside it. Use them after an operator:</p>
        <table class="keys">
          <tr><td><kbd>i</kbd><kbd>w</kbd> / <kbd>a</kbd><kbd>w</kbd></td><td>inner word / a word with its space</td></tr>
          <tr><td><kbd>i</kbd><kbd>"</kbd> / <kbd>a</kbd><kbd>"</kbd></td><td>inside quotes / including the quotes</td></tr>
          <tr><td><kbd>i</kbd><kbd>(</kbd> / <kbd>a</kbd><kbd>(</kbd></td><td>inside brackets / including them (also <kbd>[</kbd> <kbd>{</kbd> <kbd>&lt;</kbd>)</td></tr>
          <tr><td><kbd>i</kbd><kbd>p</kbd></td><td>a paragraph</td></tr>
        </table>`,
      tasks: [
        { prompt: 'Change <code>tea</code> to <code>coffee</code>.', start: 'I love [t]ea.', goal: 'I love coffee.', keys: 'cwcoffee<Esc>' },
        { prompt: 'The cursor is in the middle of the word. Change the whole word to <code>colour</code>.', start: 'The co[l]or is red.', goal: 'The colour is red.', keys: 'ciwcolour<Esc>' },
        { prompt: 'Change the text inside the quotes to <code>New title</code>.', start: 'title = "[O]ld title"', goal: 'title = "New title"', keys: 'ci"New title<Esc>' },
        { prompt: 'Change the text inside the brackets to <code>right</code>.', start: 'print(w[r]ong)', goal: 'print(right)', keys: 'ci(right<Esc>' },
        { prompt: 'Replace the whole middle line with <code>new line</code>.', start: 'keep|replace [t]his line|keep', goal: 'keep|new line|keep', keys: 'ccnew line<Esc>' }
      ]
    },
    {
      id: 'textobjects',
      title: 'More text objects: aw, a", ap',
      keys: ['daw', 'da"', 'dap', 'yap'],
      body: `
        <p>The <kbd>i</kbd> objects take what's <em>inside</em>. The <kbd>a</kbd> objects take <em>a</em> whole thing, including what surrounds it:</p>
        <table class="keys">
          <tr><td><kbd>a</kbd><kbd>w</kbd></td><td>a word and the space after it</td></tr>
          <tr><td><kbd>a</kbd><kbd>"</kbd></td><td>a quoted string, quotes included</td></tr>
          <tr><td><kbd>a</kbd><kbd>(</kbd></td><td>brackets and what's in them</td></tr>
          <tr><td><kbd>a</kbd><kbd>p</kbd></td><td>a paragraph and the blank line after it</td></tr>
        </table>
        <p class="tip">Use <kbd>i</kbd> with <kbd>c</kbd> (you'll type a replacement) and <kbd>a</kbd> with <kbd>d</kbd> (you want the gap closed too).</p>`,
      tasks: [
        { prompt: 'Delete the word <code>very</code> and its space, from the middle of the word.', start: 'a ve[r]y good idea', goal: 'a good idea', keys: 'daw' },
        { prompt: 'Delete the whole string, quotes and all.', start: 'print("[h]ello")', goal: 'print()', keys: 'da"' },
        { prompt: 'Delete the first paragraph and the blank line after it.', start: 'old line|[o]ld line||new line', goal: 'new line', keys: 'dap' }
      ]
    },
    {
      id: 'yank',
      title: 'Copy and paste: y and p',
      keys: ['yy', 'yw', 'p', 'P'],
      body: `
        <p>Vim calls copying <strong>yanking</strong>. <kbd>y</kbd> is an operator like <kbd>d</kbd>: <kbd>y</kbd><kbd>w</kbd> yanks a word and <kbd>y</kbd><kbd>y</kbd> yanks a line.</p>
        <p><kbd>p</kbd> puts the text after the cursor (or below the line), and <kbd>P</kbd> puts it before (or above).</p>
        <p>Deleted text is saved too, so <kbd>d</kbd><kbd>d</kbd> then <kbd>p</kbd> moves a line, and <kbd>x</kbd><kbd>p</kbd> swaps two letters.</p>`,
      tasks: [
        { prompt: 'Duplicate the line.', start: '[C]opy me', goal: 'Copy me|Copy me', keys: 'yyp' },
        { prompt: 'Move <code>Second</code> above <code>Third</code>: delete it with <kbd>d</kbd><kbd>d</kbd>, then put it above with <kbd>P</kbd>.', start: 'First|Third|[S]econd', goal: 'First|Second|Third', keys: 'ddP' },
        { prompt: 'Yank the first word and put it before itself.', start: '[r]epeat after me', goal: 'repeat repeat after me', keys: 'ywP' },
        { prompt: 'Fix the typo by swapping two letters.', start: 't[e]h', goal: 'the', keys: 'xp' }
      ]
    },
    {
      id: 'registers',
      title: 'Registers: "a, "0, "_',
      keys: ['"ayy', '"ap', '"0p', '"_d'],
      body: `
        <p>Vim has many clipboards, called <strong>registers</strong>. Every yank and delete goes into the unnamed register, which is what <kbd>p</kbd> uses. Type <kbd>"</kbd> and a register name before a command to pick another one:</p>
        <table class="keys">
          <tr><td><kbd>"</kbd><kbd>a</kbd><kbd>y</kbd><kbd>y</kbd></td><td>yank the line into register <code>a</code> (any letter a to z)</td></tr>
          <tr><td><kbd>"</kbd><kbd>a</kbd><kbd>p</kbd></td><td>put from register <code>a</code></td></tr>
          <tr><td><kbd>"</kbd><kbd>0</kbd><kbd>p</kbd></td><td>put your last <em>yank</em>, even after deleting something</td></tr>
          <tr><td><kbd>"</kbd><kbd>_</kbd><kbd>d</kbd><kbd>d</kbd></td><td>delete into the "black hole", so nothing is overwritten</td></tr>
        </table>`,
      tasks: [
        { prompt: 'Yank the first line into register <code>a</code>, go to the last line, then put it below.', start: '[h]eader|body|body', goal: 'header|body|body|header', keys: '"ayyG"ap' },
        { prompt: 'Yank the first line, delete the second, then put the yank (not the deletion) with <kbd>"</kbd><kbd>0</kbd><kbd>p</kbd>.', start: '[k]eep me|junk', goal: 'keep me|keep me', keys: 'yyjdd"0p' },
        { prompt: 'Delete the junk line into the black hole, then put the line you yanked earlier.', start: 'copy me|[j]unk|end', setup: 'kyyj', goal: 'copy me|end|copy me', keys: '"_ddp' }
      ]
    },
    {
      id: 'undo',
      title: 'Undo, redo and repeat: u, Ctrl-r, .',
      keys: ['u', 'Ctrl-r', '.'],
      body: `
        <table class="keys">
          <tr><td><kbd>u</kbd></td><td>undo</td></tr>
          <tr><td><kbd>Ctrl</kbd>+<kbd>r</kbd></td><td>redo</td></tr>
          <tr><td><kbd>.</kbd></td><td>repeat the last change</td></tr>
        </table>
        <p><kbd>.</kbd> is a small superpower. Make a change once, then move and press <kbd>.</kbd> to do it again. It repeats changes, not motions.</p>`,
      tasks: [
        { prompt: 'The word <code>this</code> was deleted by mistake. Undo it.', start: 'Oops, I deleted [t]his', setup: 'dw', goal: 'Oops, I deleted this', keys: 'u' },
        { prompt: 'You undid one change too many. Redo it with <kbd>Ctrl</kbd>+<kbd>r</kbd>.', start: '[a]bc', setup: 'xxu', goal: 'c', keys: '<C-r>' },
        { prompt: 'Delete the first word, then press <kbd>.</kbd> twice.', start: '[r]emove remove remove keep', goal: 'keep', keys: 'dw..' },
        { prompt: 'Change the first <code>cat</code> to <code>dog</code>, then move to each other cat and press <kbd>.</kbd>.', start: '[c]at and cat and cat', goal: 'dog and dog and dog', keys: 'cwdog<Esc>ww.ww.' }
      ]
    },
    {
      id: 'visual',
      title: 'Visual mode: v and V',
      keys: ['v', 'V', 'd', 'y', '>', 'U'],
      body: `
        <p>Visual mode lets you select first, then act. Press <kbd>v</kbd>, move to grow the selection, then press an operator: <kbd>d</kbd> deletes, <kbd>y</kbd> yanks, <kbd>c</kbd> changes, <kbd>&gt;</kbd> indents, <kbd>U</kbd> uppercases, <kbd>u</kbd> lowercases.</p>
        <p><kbd>V</kbd> selects whole lines. <kbd>o</kbd> jumps to the other end of the selection. <kbd>Esc</kbd> cancels.</p>`,
      tasks: [
        { prompt: 'Select <code>this part. </code> and delete it: <kbd>v</kbd>, then <kbd>f</kbd><kbd>.</kbd> and <kbd>l</kbd>, then <kbd>d</kbd>.', start: 'Remove [t]his part. Keep this.', goal: 'Remove Keep this.', keys: 'vf.ld' },
        { prompt: 'Delete the two middle lines with <kbd>V</kbd>.', start: 'keep|[d]elete|delete|keep', goal: 'keep|keep', keys: 'Vjd' },
        { prompt: 'Indent all three lines.', start: '[a]|b|c', goal: '    a|    b|    c', keys: 'Vjj>' },
        { prompt: 'Uppercase the word <code>loud</code>.', start: 'make this [l]oud', goal: 'make this LOUD', keys: 'veU' }
      ]
    },
    {
      id: 'block',
      title: 'Visual block: Ctrl-v',
      keys: ['Ctrl-v', 'I', 'A', '$A', 'd'],
      body: `
        <p><kbd>Ctrl</kbd>+<kbd>v</kbd> selects a rectangle. Then:</p>
        <table class="keys">
          <tr><td><kbd>I</kbd></td><td>insert before the block, on every line</td></tr>
          <tr><td><kbd>A</kbd></td><td>append after the block</td></tr>
          <tr><td><kbd>$</kbd><kbd>A</kbd></td><td>append at the end of every line</td></tr>
          <tr><td><kbd>d</kbd></td><td>delete the column</td></tr>
        </table>
        <p>What you type appears on the first line; the other lines get it when you press <kbd>Esc</kbd>.</p>`,
      tasks: [
        { prompt: 'Turn the lines into a list: add <code>- </code> in front of each.', start: '[a]pple|banana|cherry', goal: '- apple|- banana|- cherry', keys: '<C-v>jjI- <Esc>' },
        { prompt: 'Add a semicolon to the end of every line.', start: '[o]ne|two|three', goal: 'one;|two;|three;', keys: '<C-v>jj$A;<Esc>' },
        { prompt: 'Delete the numbers column (three characters wide).', start: '[1]. one|2. two|3. three', goal: 'one|two|three', keys: '<C-v>jjlld' }
      ]
    },
    {
      id: 'macros',
      title: 'Macros: q and @',
      keys: ['qa', 'q', '@a', '@@'],
      body: `
        <p>A macro records your keys and plays them back. <kbd>q</kbd><kbd>a</kbd> starts recording into register <code>a</code> (the status line shows <code>recording @a</code>), <kbd>q</kbd> stops. <kbd>@</kbd><kbd>a</kbd> plays it, <kbd>@</kbd><kbd>@</kbd> plays it again, and <kbd>3</kbd><kbd>@</kbd><kbd>a</kbd> plays it three times.</p>
        <p class="tip">End a macro by moving to where the next run should start, like the next line.</p>`,
      tasks: [
        { prompt: 'Add <code>!</code> to every line: record <kbd>A</kbd><code>!</code><kbd>Esc</kbd><kbd>j</kbd> into <code>q</code>, then play it three times.', start: '[x]|x|x|x', goal: 'x!|x!|x!|x!', keys: 'qqA!<Esc>jq3@q' },
        { prompt: 'Put a dot after each number. Start each run with <kbd>0</kbd> so it works on every line.', start: '[1] apple|2 banana|3 cherry|4 date', goal: '1. apple|2. banana|3. cherry|4. date', keys: 'qa0a.<Esc>jq3@a' },
        { prompt: 'Number the steps: record <kbd>y</kbd><kbd>y</kbd><kbd>p</kbd><kbd>Ctrl</kbd>+<kbd>a</kbd> into <code>w</code>, then play it twice more.', start: '[s]tep 1', goal: 'step 1|step 2|step 3|step 4', keys: 'qwyyp<C-a>q2@w' }
      ]
    },
    {
      id: 'cmdline',
      title: 'The command line: :s, :w, :q',
      keys: [':s', ':%s', ':w', ':q', ':noh'],
      body: `
        <p><kbd>:</kbd> opens the command line at the bottom. Some commands you will use every day:</p>
        <table class="keys">
          <tr><td><code>:w</code></td><td>save (write) the file</td></tr>
          <tr><td><code>:q</code></td><td>quit (<code>:q!</code> quits without saving, <code>:wq</code> saves and quits)</td></tr>
          <tr><td><code>:s/old/new/</code></td><td>replace the first <code>old</code> on this line</td></tr>
          <tr><td><code>:s/old/new/g</code></td><td>replace every <code>old</code> on this line</td></tr>
          <tr><td><code>:%s/old/new/g</code></td><td>replace in the whole file</td></tr>
          <tr><td><code>:42</code></td><td>go to line 42</td></tr>
        </table>`,
      tasks: [
        { prompt: 'Replace every <code>color</code> on the line with <code>colour</code>.', start: '[c]olor color color', goal: 'colour colour colour', keys: ':s/color/colour/g<Enter>' },
        { prompt: 'Replace <code>cat</code> with <code>dog</code> on every line.', start: '[T]he cat.|A cat here.|No cat.', goal: 'The dog.|A dog here.|No dog.', keys: ':%s/cat/dog/g<Enter>' },
        { prompt: 'Go to line 3 with the command line.', start: '[a]|b|c|d', goal: 'a|b|[c]|d', keys: ':3<Enter>' }
      ]
    },
    {
      id: 'next',
      title: 'Real Vim awaits',
      keys: [],
      final: true,
      body: `
        <p>You now know the commands that most Vim users rely on every day. The next step is the real thing:</p>
        <ul>
          <li>Install <a href="https://www.vim.org/download.php" rel="noopener">Vim</a> or <a href="https://neovim.io/" rel="noopener">Neovim</a>. On macOS and Linux, Vim is probably installed already: type <code>vim</code> in a terminal.</li>
          <li>Run <code>vimtutor</code> in your terminal for a 30-minute guided tour.</li>
          <li>Most editors have a Vim mode: VS Code, JetBrains IDEs, Zed, Obsidian and more.</li>
          <li>Inside Vim, <code>:help</code> is excellent. Try <code>:help usr_02.txt</code>.</li>
        </ul>
        <p>Keep practising here: the <a href="#/practice">Practice</a> page has a free editor with a live command reference, and <a href="#/challenges">Challenges</a> let you race for the fewest keystrokes.</p>
        <p class="tip">The engine's own tests run at <a href="#/tests">#/tests</a>.</p>`,
      tasks: []
    }
  ];

  const challenges = [
    { id: 'typo', title: 'Fix the typo', start: '[T]eh quick brown fox', target: 'The quick brown fox', solution: 'lxp' },
    { id: 'drop', title: 'Drop the middle', start: '[k]eep drop drop drop keep', target: 'keep keep', solution: 'w3dw' },
    { id: 'swap-lines', title: 'Swap two lines', start: '[S]econd|First', target: 'First|Second', solution: 'ddp' },
    { id: 'join', title: 'One line please', start: '[o]ne|two|three|four', target: 'one two three four', solution: '4J' },
    { id: 'shout', title: 'Shout one word', start: '[p]lease shout this', target: 'please SHOUT this', solution: 'wveU' },
    { id: 'quotes', title: 'Wrap it in quotes', start: '[h]ello', target: '"hello"', solution: 'i"<Esc>A"<Esc>' },
    { id: 'list', title: 'Make a bullet list', start: '[a]pple|banana|cherry|date', target: '- apple|- banana|- cherry|- date', solution: '<C-v>3jI- <Esc>' },
    { id: 'string', title: 'New message', start: '[m]sg = "hello there"', target: 'msg = "bye"', solution: 'ci"bye<Esc>' },
    { id: 'count-up', title: 'Count to three', start: '[i]tem 1', target: 'item 1|item 2|item 3', solution: 'yyp<C-a>yyp<C-a>' },
    { id: 'plus', title: 'Minus to plus', start: '[a]-b-c-d-e-f', target: 'a+b+c+d+e+f', solution: ':s/-/+/g<Enter>' },
    { id: 'comments', title: 'Strip the comments', start: '[a] = 1 # one|b = 2 # two|c = 3 # three', target: 'a = 1|b = 2|c = 3', solution: ':%s/ #.*//<Enter>' },
    { id: 'args', title: 'Swap the arguments', start: '[c]all(first, second)', target: 'call(second, first)', solution: 'f(ldt,wviwpF(p' }
  ];

  // Command reference for the help panel. modes: n = normal, v = visual, o = after an operator.
  const help = [
    ['Move', [
      ['h j k l', 'left, down, up, right'], ['w b e', 'next word, back, end of word'], ['W B E', 'same, by WORD (spaces only)'],
      ['ge', 'end of previous word'], ['0 ^ $', 'line start, first non-blank, line end'], ['gg G', 'first line, last line'],
      ['5G', 'go to line 5'], ['{ }', 'previous / next blank line'], ['%', 'matching bracket'],
      ['f F t T', 'find a character on the line'], ['; ,', 'repeat find, forward / back'], ['H M L', 'top, middle, bottom']
    ]],
    ['Search', [
      ['/text', 'search forward'], ['?text', 'search backward'], ['n N', 'next / previous match'],
      ['* #', 'word under cursor, forward / back'], [':noh', 'clear highlight']
    ]],
    ['Insert', [
      ['i a', 'insert before / after cursor'], ['I A', 'insert at line start / end'], ['o O', 'open line below / above'],
      ['3iha', 'insert text 3 times'], ['Esc', 'back to Normal mode']
    ]],
    ['Edit', [
      ['x X', 'delete character / before'], ['r R', 'replace one character / Replace mode'], ['~', 'toggle case'],
      ['J', 'join lines'], ['u', 'undo'], ['Ctrl-r', 'redo'], ['.', 'repeat last change'], ['p P', 'put after / before'],
      ['Ctrl-a Ctrl-x', 'add / subtract from a number']
    ]],
    ['Operators', [
      ['d', 'delete (d{motion}, dd)'], ['c', 'change (c{motion}, cc)'], ['y', 'yank (y{motion}, yy)'],
      ['> <', 'indent / unindent'], ['gU gu g~', 'uppercase, lowercase, toggle'], ['D C Y', 'd$, c$, yy']
    ]],
    ['Text objects', [
      ['iw aw', 'inner word, a word'], ['i" a"', 'inside / around quotes'], ['i( a(', 'inside / around brackets'],
      ['i{ i[ i<', 'other brackets'], ['ip ap', 'paragraph']
    ]],
    ['Visual', [
      ['v V', 'select characters / lines'], ['Ctrl-v', 'select a block'], ['o', 'other end of selection'],
      ['I A $A', 'block insert / append'], ['gv', 'reselect last selection']
    ]],
    ['More', [
      ['qa q', 'record macro into a / stop'], ['@a @@', 'play macro / play again'], ['ma `a \'a', 'set mark / jump to it / its line'],
      ['"a', 'use register a for the next yank or put'], [':s/a/b/g', 'replace on the line'], [':%s/a/b/g', 'replace everywhere'],
      [':42', 'go to line 42'], [':set rnu', 'relative line numbers']
    ]]
  ];

  // What can follow a pending key, for the context help.
  const pendingHelp = {
    operator: [
      ['w e b', 'words'], ['$ 0 ^', 'to line end / start'], ['d c y (again)', 'the whole line'],
      ['j k', 'this line and the next / previous'], ['G gg', 'to the end / start of the text'], ['f t F T', 'up to a character'],
      ['iw aw', 'a word'], ['i" a"', 'inside / around quotes'], ['i( a(', 'inside / around brackets'], ['ip', 'a paragraph'],
      ['/text', 'up to a search match'], ['3w', 'a count works too']
    ],
    g: [['gg', 'first line'], ['ge', 'end of previous word'], ['gU gu g~', 'case operators'], ['gJ', 'join without spaces'], ['gv', 'reselect'], ['gI', 'insert at column 0']],
    char: [['any key', 'the character to use']],
    register: [['a-z', 'a named register'], ['0', 'last yank'], ['_', 'the black hole (discard)']],
    q: [['a-z', 'register to record into']],
    '@': [['a-z', 'macro to play'], ['@', 'play the last macro again']],
    m: [['a-z', 'name of the mark']],
    '`': [['a-z', 'jump to a mark'], ['`', 'jump back']],
    "'": [['a-z', "go to a mark's line"]],
    z: [['zz zt zb', 'scroll (no effect here)']],
    '[': [['[(', 'previous unmatched ('], ['[{', 'previous unmatched {']],
    ']': [['])', 'next unmatched )'], [']}', 'next unmatched }']],
    textobj: [['w W', 'word / WORD'], ['" \' `', 'quotes'], ['( ) b', 'brackets'], ['{ } B', 'braces'], ['[ ]', 'square brackets'], ['< >', 'angle brackets'], ['p', 'paragraph'], ['s', 'sentence']]
  };

  root.OpenVim = Object.assign(root.OpenVim || {}, { lessons, challenges, help, pendingHelp });
})(typeof window !== 'undefined' ? window : globalThis);
