/*!
 * Tricks Vim engine tests. Ported from the original OpenVim test suite, with
 * expectations corrected to match real Vim, plus new cases.
 *
 * Notation: "|" separates lines, [x] marks the cursor on x, [] marks a cursor
 * with no character under it (empty line, or end of line in insert mode).
 * In insert mode the cursor sits *before* the marked character.
 * Keys: plain characters, plus <Esc>, <CR>, <BS>, <C-v>, <C-r>, <Space> ...
 */
(function (root) {
  'use strict';
  const T = [];
  // t(name, start, keys, expected, mode?)
  const t = (name, start, keys, expect, mode) => T.push({ name, steps: [[start, null]], start, keys, expect, mode });
  // s(name, start, [[keys, expected, mode?], ...])
  const s = (name, start, steps) => T.push({ name, start, steps });

  /* ---- Visual mode ---- */
  s('Visual mode: yank and paste a word', 'Hello, [t]his is really nice.', [
    ['vw', 'Hello, this [i]s really nice.'],
    ['y', 'Hello, [t]his is really nice.'],
    ['2w', 'Hello, this is [r]eally nice.'],
    ['p', 'Hello, this is rthis [i]eally nice.']
  ]);
  s('Visual mode: yank and paste more than a line', 'He[l]lo, this is|really nice.', [
    ['vj', 'Hello, this is|re[a]lly nice.'],
    ['y', 'He[l]lo, this is|really nice.'],
    ['p', 'Hel[l]lo, this is|realo, this is|really nice.']
  ]);
  t('Visual mode: delete word', 'Hello, [t]his is really nice.', 'vwd', 'Hello, [s] really nice.');
  t('Visual mode: delete two words', 'Hello, [t]his is really nice.', 'vwwd', 'Hello, [e]ally nice.');
  t("Visual mode: find next 'n' and delete", 'Hello, [t]his is really nice.', 'vfnd', 'Hello, [i]ce.');
  t('Visual line mode: delete two lines', 'one|t[w]o|three|four', 'Vjd', 'one|[f]our');
  t('Visual mode: change selection', 'a [b]ig cat', 'vecsmall<Esc>', 'a smal[l] cat');
  t('Visual mode: o swaps ends', 'ab[c]def', 'vllohd', 'a[f]');
  t('Visual mode: uppercase selection', '[h]ello world', 'veU', '[H]ELLO world');
  t('Visual mode: select inside parentheses', 'call(f[o]o, bar)', 'vi(d', 'call([)]');
  t('Visual mode: indent lines', '[a]|b|c', 'Vj>', '    [a]|    b|c');

  /* ---- Visual block mode ---- */
  t('Visual block: add prefix to lines', 'Zero|[F]irst|Second|Third|Fourth', '<C-v>jjI- <Esc>', 'Zero|[-] First|- Second|- Third|Fourth');
  t('Visual block: other motions are allowed', 'Zero|First|Second|[T]hird|Fourth', '<C-v>bjjI- <Esc>', 'Zero|First|Second|[-] Third|- Fourth');
  t('Visual block: append to ends of lines', 'Zero|Firs[t]|SecondLongIsThis|Third|Fourth', '<C-v>jj$A?!<Esc>', 'Zero|Firs[t]?!|SecondLongIsThis?!|Third?!|Fourth');
  t('Visual block: append after block, padding short lines', 'Zero|12[3]|1|12345|Fourth', '<C-v>jjA?!<Esc>', 'Zero|12[3]?!|1  ?!|123?!45|Fourth');
  t('Visual block: delete a column', 'a[b]c|def|ghi', '<C-v>jjd', 'a[c]|df|gi');
  t('Visual block: change a column', '[a]bc|def', '<C-v>jcX<Esc>', '[X]bc|Xef');

  /* ---- Counts and insert ---- */
  t('Insert 3 times given text', 'Fooba[r]?', '3iHey!<Esc>', 'FoobaHey!Hey!Hey[!]r?');
  t('Repeating insert goes back to normal mode', 'a[b]c', '3id<Esc>', 'add[d]bc', 'normal');
  t('3o opens three lines', '[a]|b', '3ox<Esc>', 'a|x|x|[x]|b');

  /* ---- Find ---- */
  s('Repeat last find with ;', '[T]his is a nice sentence.', [
    ['fs', 'Thi[s] is a nice sentence.'], [';', 'This i[s] a nice sentence.'], [';', 'This is a nice [s]entence.']
  ]);
  s('Repeat last find in opposite direction', '[T]his is a nice sentence.', [
    ['fsfsfs', 'This is a nice [s]entence.'], [',', 'This i[s] a nice sentence.'], [',', 'Thi[s] is a nice sentence.']
  ]);
  s('Repeat last backward find', 'This is a nice sentenc[e].', [
    ['Fs', 'This is a nice [s]entence.'], [';', 'This i[s] a nice sentence.'], [';', 'Thi[s] is a nice sentence.']
  ]);
  s('Repeat last backward find in opposite direction', 'This [i]s a nice sentence.', [
    ['Fs', 'Thi[s] is a nice sentence.'], [',', 'This i[s] a nice sentence.'], [',', 'This is a nice [s]entence.']
  ]);
  t('t stops before the character', '[a]bc,def', 't,', 'ab[c],def');
  t('; after t moves on to the next one', '[a],b,c', 't,;', 'a,[b],c');
  t('dt deletes up to a character', '[f]oo(bar)', 'dt(', '[(]bar)');
  t('Find the 3rd occurrence of a', 'Fo[o] bar har nar', '3fa', 'Foo bar har n[a]r');
  t('Find next given character', 'f[i]nd the char4cter', 'f4', 'find the char[4]cter');
  t('Find backwards with F', 'find the ch4racter, backwar[d]s', 'F4', 'find the ch[4]racter, backwards');

  /* ---- Search ---- */
  s('Search for pattern: simple text', 'h[e]llo. what is up. what is?', [
    ['/what<CR>', 'hello. [w]hat is up. what is?'], ['n', 'hello. what is up. [w]hat is?'], ['N', 'hello. [w]hat is up. what is?']
  ]);
  s('Search for pattern: two words (with a space)', 'h[e]llo. what is up. what is?', [
    ['/what is<CR>', 'hello. [w]hat is up. what is?'], ['n', 'hello. what is up. [w]hat is?'], ['N', 'hello. [w]hat is up. what is?']
  ]);
  t('Search wraps around the end', 'one [t]wo one', '/one<CR>n', '[o]ne two one');
  t('Backward search with ?', 'one two [o]ne', '?two<CR>', 'one [t]wo one');
  t('Search across lines', '[a]|b|target', '/target<CR>', 'a|b|[t]arget');
  t('Delete up to a search match', '[o]ne two three', 'd/thr<CR>', '[t]hree');
  s('Search next occurrence of word under cursor', 'Here is a wo[r]d that is searched word is.', [['*', 'Here is a word that is searched [w]ord is.']]);
  t('* wraps to the start of the buffer', 'A rabbit goes down a rabb[i]t hole.', '*', 'A [r]abbit goes down a rabbit hole.');
  t('* searches to the right first', 'A rabbit goes rabbit down a rabb[i]t hole.', '*', 'A [r]abbit goes rabbit down a rabbit hole.');
  t('# searches backwards', 'Here is a word that is searched w[o]rd is.', '#', 'Here is a [w]ord that is searched word is.');
  t('# wraps to the end of the buffer', 'A rabb[i]t goes down a rabbit hole.', '#', 'A rabbit goes down a [r]abbit hole.');
  t('# searches left first', 'A rabb[i]t goes down rabbit a rabbit hole.', '#', 'A rabbit goes down rabbit a [r]abbit hole.');
  t('* matches whole words only', '[c]at concat cat', '*', 'cat concat [c]at');

  /* ---- Word motions ---- */
  t("ge: previous word's last character", 'This is not n[i]ce', 'ge', 'This is no[t] nice');
  t('ge: start of buffer if no previous word', 'Th[i]s is', 'ge', '[T]his is');
  t('ge from the first character of a word', 'This is not [n]ice', 'ge', 'This is no[t] nice');
  t('W skips punctuation', 'Hel[l]o, what\'s up.', 'W', 'Hello, [w]hat\'s up.');
  t('B skips punctuation', 'Hello, [w]hat\'s up.', 'B', '[H]ello, what\'s up.');
  t('E skips punctuation', 'He[l]lo, nice.', 'E', 'Hello[,] nice.');
  t('w stops at punctuation', 'Hel[l]o, world', 'w', 'Hello[,] world');
  t('w moves to the next word', '[h]ello world!', 'w', 'hello [w]orld!');
  t('w crosses lines', 'one t[w]o|three', 'w', 'one two|[t]hree');
  t('w stops at an empty line', 'o[n]e||two', 'w', 'one|[]|two');
  t('b moves to the start of the word', 'hello wo[r]ld', 'b', 'hello [w]orld');
  t('b moves to the previous word', 'hello [w]orld', 'b', '[h]ello world');
  t('e moves to the end of the word', 'he[l]lo world', 'e', 'hell[o] world');
  t('e moves to the end of the next word', 'hell[o] world', 'e', 'hello worl[d]');
  t('3w jumps three words', 'H[e]llo this is fun, yea?', '3w', 'Hello this is [f]un, yea?');
  t('w on the last word goes to the end', 'one [t]wo', 'w', 'one tw[o]');
  t('Words with accented letters', '[k]äyttäjä ja', 'w', 'käyttäjä [j]a');

  /* ---- Brackets ---- */
  t(']) goes to the next unmatched )', 'He[r]e|is ), right.', '])', 'Here|is [)], right.');
  t('[( goes to the previous unmatched (', 'Here is a(b,|ri[g]ht.', '[(', 'Here is a[(]b,|right.');
  t(']} goes to the next unmatched }', 'He[r]e is }, right.', ']}', 'Here is [}], right.');
  t('% to the matching (, skipping one pair', 'Foo ( bar ( | zet ) [)]', '%', 'Foo [(] bar ( | zet ) )');
  t('% to the matching ), skipping one pair', 'Foo bar [(] ( ) )', '%', 'Foo bar ( ( ) [)]');
  t('% to the matching )', 'Foo bar [(] )', '%', 'Foo bar ( [)]');
  t('% to the matching {', 'Foo bar { ( ) [}]', '%', 'Foo bar [{] ( ) }');
  t('% to the matching }', 'Foo bar [{] ( ) }', '%', 'Foo bar { ( ) [}]');
  t('% finds the next bracket on the line', '[i]f (a) {', '%', 'if (a[)] {');
  t('d% deletes a bracketed block', 'x [(]a b) y', 'd%', 'x [ ]y');

  /* ---- Line motions ---- */
  t('I goes to the first non-blank and inserts', '  Hey, this is c[o]ol.', 'I', '  [H]ey, this is cool.', 'insert');
  t('I on a line starting with a non-blank', 'Hey, nic[e]', 'I', '[H]ey, nice', 'insert');
  t('I on a blank line goes to the end', ' [ ]     ', 'I', '       []', 'insert');
  t('^ goes to the first non-blank', '  Hey, this is [c]ool.', '^', '  [H]ey, this is cool.');
  t('0 goes to the start of the line', 'This is a se[n]tence.', '0', '[T]his is a sentence.');
  t('$ goes to the end of the line', 'This [i]s a sentence.', '$', 'This is a sentence[.]');
  t('j keeps the column', 'ab[c]d|x|abcd', 'jj', 'abcd|x|ab[c]d');
  t('$ then j stays at the end', 'a[b]|abcd', '$j', 'ab|abc[d]');
  t('gg goes to the first line', 'First line|Second [l]ine', 'gg', '[F]irst line|Second line');
  t('G goes to the last line', 'First li[n]e|Second line', 'G', 'First line|[S]econd line');
  t('3G goes to line 3', 'F[i]rst|second|third|fourth', '3G', 'First|second|[t]hird|fourth');
  t('22G stops at the last line', '[F]irst|second|third|fourth', '22G', 'First|second|third|[f]ourth');
  t('} goes to the next blank line', '[a]|b||c', '}', 'a|b|[]|c');
  t('{ goes to the previous blank line', 'a||b|[c]', '{', 'a|[]|b|c');
  t('h moves left', 'foo[b]ar', 'h', 'fo[o]bar');
  t('l moves right', 'foo[b]ar', 'l', 'foob[a]r');
  t('2l moves two right', 'foo[b]ar', '2l', 'fooba[r]');
  t('l stops at the end of the line', 'foo[b]ar', '3l', 'fooba[r]');

  /* ---- Marks ---- */
  s('Mark with ma and jump back with `a', 'Hi the[r]e. This is great.', [
    ['ma$mb', 'Hi there. This is great[.]'],
    ['`a', 'Hi the[r]e. This is great.'],
    ['`b', 'Hi there. This is great[.]'],
    ['db0', '[H]i there. This is .'],
    ['`b', 'Hi there. This is [.]']
  ]);
  s("Mark and jump to the line with 'a", 'First|Hi the[r]e.|This is great.', [
    ['magg', '[F]irst|Hi there.|This is great.'],
    ["'a", 'First|[H]i there.|This is great.']
  ]);

  /* ---- Delete ---- */
  t('dl deletes one character', '[N]ow it is', 'dl', '[o]w it is');
  t('x deletes the character under the cursor', 'foo[b]ar', 'x', 'foo[a]r');
  t('x at the end of the line', 'fooba[r]', 'x', 'foob[a]');
  t('x on an empty line does nothing', '[]', 'x', '[]');
  t('X deletes before the cursor', 'ab[c]', 'X', 'a[c]');
  t('dw on the only word', '[a]bc', 'dw', '[]');
  t('dw from the second character', 'a[b]c', 'dw', '[a]');
  t('dw on the last word of a line stays on that line', 'one [t]wo|three', 'dw', 'one[ ]|three');
  t('d2w deletes two words', 'one t[w]o three four', 'd2w', 'one t[f]our');
  t('2dw deletes two words', 'one [t]wo three four', '2dw', 'one [f]our');
  t('d2e', 'first foo[b]ar barfoo last', 'd2e', 'first foo[ ]last');
  t('d2b deletes back two words', 'foo bar z[i]p zap', 'd2b', 'foo [i]p zap');
  t('d$ deletes to the end of the line', 'abc [d]ef', 'd$', 'abc[ ]');
  t('D deletes to the end of the line', 'abc [d]ef', 'D', 'abc[ ]');
  t('d0 deletes to the start of the line', 'abc [d]ef', 'd0', '[d]ef');
  t('dd deletes the line', 'First line|Second [l]ine|Third line', 'dd', 'First line|[T]hird line');
  t('dd on the last line moves up', 'one|tw[o]', 'dd', '[o]ne');
  t('3dd deletes three lines', '[a]|b|c|d', '3dd', '[d]');
  t('dj deletes this line and the next', 'fir[s]t|second|third|fourth', 'dj', '[t]hird|fourth');
  t('d2j deletes three lines', 'fir[s]t|second|third|fourth|fifth', 'd2j', '[f]ourth|fifth');
  t('dk deletes this line and the one above', 'first|second|th[i]rd|fourth', 'dk', 'first|[f]ourth');
  t('d2k deletes three lines', 'first|second|third|fo[u]rth|fifth', 'd2k', 'first|[f]ifth');
  t('dk on the first line does nothing', '[f]irst|second', 'dk', '[f]irst|second');
  t('dj on the last line does nothing', 'first|[s]econd', 'dj', 'first|[s]econd');
  t('d9j stops at the last line', 'first|s[e]cond|third', 'd9j', '[f]irst');
  t('d9k stops at the first line', 'first|second|th[i]rd|fourth', 'd9k', '[f]ourth');
  t('d9j can delete everything', 'fi[r]st|second|third', 'd9j', '[]');
  t('d9k can delete everything', 'first|second|t[h]ird', 'd9k', '[]');
  t('dG deletes to the end', 'a|[b]|c', 'dG', '[a]');
  t('dgg deletes to the start', 'a|[b]|c', 'dgg', '[c]');
  t('diw deletes a word', 'one t[w]o three', 'diw', 'one [ ]three');
  t('daw deletes a word and a space', 'one t[w]o three', 'daw', 'one [t]hree');
  t('di" deletes inside quotes', 'say "h[e]llo" now', 'di"', 'say "["] now');
  t('da" deletes the quotes too', 'say "h[e]llo" now', 'da"', 'say [n]ow');
  t('ci" works before the quotes', '[s]ay "hello"', 'ci"bye<Esc>', 'say "by[e]"');
  t('dap deletes a paragraph', 'a|[b]||c', 'dap', '[c]');
  t('dfx deletes through x', '[a]bcxd', 'dfx', '[d]');

  /* ---- Change ---- */
  t('cw changes to the end of the word', 'one [t]wo three', 'cwsix<Esc>', 'one si[x] three');
  t('cw on the last character of a word', 'on[e] two', 'cwx<Esc>', 'on[x] two');
  t('ciw changes inside a word', 'Hello, D[o]rian Gray!', 'ciwMaster', 'Hello, Master[ ]Gray!', 'insert');
  t('ci( changes inside parentheses', 'Hello, (cr[i]es) it is a nice day!', 'ci(smiles', 'Hello, (smiles[)] it is a nice day!', 'insert');
  t('ci( on empty parentheses', 'f[(])', 'ci(x<Esc>', 'f([x])');
  t('cc changes the whole line', 'one|t[w]o|three', 'ccnew<Esc>', 'one|ne[w]|three');
  t('C changes to the end of the line', 'abc [d]ef', 'Cxyz<Esc>', 'abc xy[z]');
  t('s substitutes a character', 'a[b]c', 'sXY<Esc>', 'aX[Y]c');
  t('S clears the line', 'First line|Current [l]ine|Third line', 'S', 'First line|[]|Third line', 'insert');
  t('S on an empty buffer', '[]', 'S', '[]', 'insert');
  t('c$ then . repeats', '[a]bc|def', 'c$X<Esc>j0.', 'X|[X]');

  /* ---- Replace & case ---- */
  t('r replaces one character', 'h[e]llo', 'ra', 'h[a]llo');
  t('3r replaces three characters', '[a]bcdef', '3rx', 'xx[x]def');
  t('R overwrites text', '[a]bcdef', 'RXY<Esc>', 'X[Y]cdef');
  t('R and Backspace restore text', '[a]bcdef', 'RXY<BS><Esc>', '[X]bcdef');
  t('~ toggles case and moves on', '[a]bc', '~~', 'AB[c]');
  t('gUiw uppercases a word', 'say [h]ello', 'gUiw', 'say [H]ELLO');
  t('guu lowercases the line', 'A[B]C', 'guu', 'a[b]c');
  t('Ctrl-a increments a number', 'x = [4]1', '<C-a>', 'x = 4[2]');

  /* ---- Insert mode ---- */
  t('i sets insert mode', '[a]', 'i', '[a]', 'insert');
  t('Typing in insert mode', 'ab[c]', 'it', 'abt[c]', 'insert');
  t('i alone does not change text', 'bl[a]h', 'i', 'bl[a]h', 'insert');
  t('a inserts after the cursor', 'F[o]o is bar', 'a', 'Fo[o] is bar', 'insert');
  t('a then Esc', 'F[o]o is bar', 'at<Esc>', 'Fo[t]o is bar', 'normal');
  t('A goes to the end of the line', 'F[o]o is bar', 'A', 'Foo is bar[]', 'insert');
  t('A then typing', 'F[o]o is bar', 'Aista', 'Foo is barista[]', 'insert');
  t('A, typing, Esc', 'F[o]o is bar', 'Aista<Esc>', 'Foo is barist[a]');
  t('I in a later line', 'Not this|Foobar is [r].', 'I', 'Not this|[F]oobar is r.', 'insert');
  t('Enter splits the line (at a space)', 'F[ ]oobar hello', 'i<CR>', 'F|[ ]oobar hello', 'insert');
  t('Enter splits the line', 'Foo[b]ar', 'i<CR>', 'Foo|[b]ar', 'insert');
  t('Enter at the end of a word', 'Fooba[r]', 'i<CR>', 'Fooba|[r]', 'insert');
  t('Backspace joins lines at column 0', 'ab|[c]d', 'i<BS><Esc>', 'a[b]cd');
  t('Non-ASCII text can be typed', '[x]', 'iäö€<Esc>', 'äö[€]x');
  t('o opens a line below', '[a]|c', 'ob<Esc>', 'a|[b]|c');
  t('O opens a line above', 'a|[c]', 'Ob<Esc>', 'a|[b]|c');
  t('o keeps indentation', '  [a]', 'ob<Esc>', '  a|  [b]');
  t('Ctrl-w deletes a word in insert mode', 'x', 'A foo bar<C-w><Esc>', 'x foo[ ]');

  /* ---- Yank & put ---- */
  t('yy and p', 'Foo[b]ar|Another', 'yyp', 'Foobar|[F]oobar|Another');
  t('yy and pp', 'Foo[b]ar|Another', 'yypp', 'Foobar|Foobar|[F]oobar|Another');
  t('yy and P', 'a|[b]', 'yyP', 'a|[b]|b');
  t('yw and P', '[o]ne two', 'ywP', 'one[ ]one two');
  t('yiw and p', '[o]ne two', 'yiw$p', 'one twoon[e]');
  t('dd then p moves a line', '[a]|b', 'ddp', 'b|[a]');
  t('xp swaps two characters', '[a]b', 'xp', 'b[a]');
  t('Named register "a', '[o]ne two', '"ayiww"ap', 'one ton[e]wo');
  t('Yank does not overwrite "0 on delete', '[a] b', 'yiwwdiw"0P', 'a[a] ');
  t('3p puts three times', '[a]', 'yl3p', 'aaa[a]');

  /* ---- Join ---- */
  t('J joins two lines', 'Fl[o]oba|Bar', 'J', 'Flooba[ ]Bar');
  t('J removes leading space', 'a|   [b]', 'kJ', 'a[ ]b');
  t('3J joins three lines', '[a]|b|c', '3J', 'a b[ ]c');
  t('gJ joins without a space', '[a]|b', 'gJ', 'a[b]');
  t('J on the last line does nothing', 'a|[b]', 'J', 'a|[b]');

  /* ---- Undo, redo, repeat ---- */
  s('Undo restores the state before the last change', '[a]bc', [['de', '[]'], ['u', '[a]bc']]);
  s('Redo with Ctrl-r', '[a]bc', [['x', '[b]c'], ['u', '[a]bc'], ['<C-r>', '[b]c']]);
  t('Undo an insert in one step', '[a]', 'ixyz<Esc>u', '[a]');
  t('Undo twice', '[a]bc', 'xxuu', '[a]bc');
  t('Repeat x with a count', '[a]bcdef', 'x3.', '[e]f');
  t('Repeat delete word', 'Fo[o] bar cue right', 'de.', 'Fo[ ]right');
  t('Repeat dd', 'First|Sec[o]nd|Third', 'dd.', '[F]irst');
  t('Repeat an insert', '[a]', 'ix<Esc>.', '[x]xa');
  t('Repeat cw on the next word', '[o]ne two', 'cwX<Esc>w.', 'X [X]');
  t('Repeat A', '[a]|b', 'A!<Esc>j.', 'a!|b[!]');
  t('. does not repeat motions', 'Fo[o] bar cue', 'w.', 'Foo [b]ar cue');
  t('; repeats f', 'F[o]o bar cue all', 'fa;', 'Foo bar cue [a]ll');

  /* ---- Macros ---- */
  s('Record and replay a macro', '[f]oobar taaperi lamppu sumppi', [
    ['qawq', 'foobar [t]aaperi lamppu sumppi'],
    ['0@a@a@a', 'foobar taaperi lamppu [s]umppi']
  ]);
  t('Macro with a count', '[1]|2|3|4', 'qaA.<Esc>jq3@a', '1.|2.|3.|4[.]');
  t('@@ replays the last macro', '[a] b c d', 'qqxwq@q@@', '   [d]');

  /* ---- Command line ---- */
  t(':s replaces the first match', '[a]a aa', ':s/a/b/<CR>', '[b]a aa');
  t(':s with g replaces all on the line', '[a]a aa', ':s/a/b/g<CR>', '[b]b bb');
  t(':%s replaces in every line', '[c]at|cat cat', ':%s/cat/dog/g<CR>', 'dog|[d]og dog');
  t(':s with a group', '[J]ohn Smith', ':s/\\(\\w\\+\\) \\(\\w\\+\\)/\\2 \\1/<CR>', '[S]mith John');
  t(':3 goes to line 3', '[a]|b|c', ':3<CR>', 'a|b|[c]');
  t(":'<,'> works after visual mode", '[a]|a|a', 'Vj:s/a/b/<CR>', 'b|[b]|a');
  t(':d deletes the line', 'a|[b]|c', ':d<CR>', 'a|[c]');
  t(':2,3d deletes a range', 'a|b|c|[d]', ':2,3d<CR>', 'a|[d]');
  t('Esc cancels the command line', '[a]', ':s/a/b/<Esc>', '[a]');

  /* ---- Engine runner ---- */
  function runTests(Vim, parseMarked, formatMarked, keysFrom) {
    const results = [];
    for (const test of T) {
      const start = parseMarked(test.start);
      const vim = new Vim(start.text);
      vim.setCursor(start.row, start.col);
      const steps = test.keys !== undefined ? [[test.keys, test.expect, test.mode]] : test.steps;
      let ok = true; const log = [];
      let error = null;
      try {
        for (const [keys, expect, mode] of steps) {
          vim.feed(keysFrom(keys));
          const got = formatMarked(vim);
          const want = parseMarked(expect);
          const wantStr = expect;
          const modeOk = mode ? vim.mode === mode : true;
          const pass = got === wantStr && modeOk && want.text === vim.text();
          log.push({ keys, expect, got, mode: vim.mode, pass });
          if (!pass) { ok = false; break; }
        }
      } catch (e) { ok = false; error = String(e && e.stack || e); }
      results.push({ name: test.name, start: test.start, pass: ok, log, error });
    }
    return results;
  }

  root.OpenVim = Object.assign(root.OpenVim || {}, { tests: T, runTests });
})(typeof window !== 'undefined' ? window : globalThis);
