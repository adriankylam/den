// Tests for the Markdown engine: node tools/markdown-tests.js
// Each case is [name, markdown, expected HTML]. The expected HTML matches what
// CommonMark / GitHub produce, except that links open in a new tab (links
// to "#name" on the same page don't) and raw HTML goes through a safe list.
const path = require('path'), fs = require('fs');
const dir = path.join(__dirname, '..', 'public', 'assets');
require(path.join(dir, fs.readdirSync(dir).find((f) => /^markdown\.([0-9a-f]{8}\.)?js$/.test(f))));
const { Markdown } = globalThis.OpenVim;

const A = (href, text, title) => `<a href="${href}"${title ? ` title="${title}"` : ''} target="_blank" rel="noopener noreferrer">${text}</a>`;
const cases = [
  ['paragraphs', 'one\ntwo\n\nthree', '<p>one\ntwo</p>\n<p>three</p>'],
  ['hard break, spaces', 'one  \ntwo', '<p>one<br>\ntwo</p>'],
  ['hard break, backslash', 'one\\\ntwo', '<p>one<br>\ntwo</p>'],
  ['atx headings', '# One\n### Three ###\n####### seven', '<h1 id="one">One</h1>\n<h3 id="three">Three</h3>\n<p>####### seven</p>'],
  ['heading needs a space', '#hashtag', '<p>#hashtag</p>'],
  ['setext headings', 'Title\n=====\nSub\n---', '<h1 id="title">Title</h1>\n<h2 id="sub">Sub</h2>'],
  ['emphasis', '*a* _b_ **c** __d__ ***e***', '<p><em>a</em> <em>b</em> <strong>c</strong> <strong>d</strong> <em><strong>e</strong></em></p>'],
  ['intraword underscore', 'snake_case_name and in*ter*word', '<p>snake_case_name and in<em>ter</em>word</p>'],
  ['nested emphasis', '**bold *and italic* text**', '<p><strong>bold <em>and italic</em> text</strong></p>'],
  ['unmatched star', '2 * 3 = 6', '<p>2 * 3 = 6</p>'],
  ['strikethrough', '~~gone~~ and ~one~', '<p><del>gone</del> and <del>one</del></p>'],
  ['code span', 'use `ls -la` or `` a`b ``', '<p>use <code>ls -la</code> or <code>a`b</code></p>'],
  ['no emphasis in code', '`*not*`', '<p><code>*not*</code></p>'],
  ['escapes', '\\*not italic\\* \\# \\[x\\]', '<p>*not italic* # [x]</p>'],
  ['safe inline html', '<b>hi</b> <kbd>Ctrl</kbd> <ins>new</ins>', '<p><b>hi</b> <kbd>Ctrl</kbd> <ins>new</ins></p>'],
  ['unsafe html is text', 'x <script>alert(1)</script> <iframe src=x>', '<p>x &lt;script&gt;alert(1)&lt;/script&gt; &lt;iframe src=x&gt;</p>'],
  ['event handlers dropped', '<b onclick="x()" title="t">b</b>', '<p><b title="t">b</b></p>'],
  ['html link opens in new tab', '<a href="https://x.example">x</a> <a href="javascript:bad">y</a>', '<p><a href="https://x.example" target="_blank" rel="noopener noreferrer">x</a> <a href="#">y</a></p>'],
  ['html comment hidden', 'a <!-- secret --> b', '<p>a  b</p>'],
  ['html block', '<div align="center">\n<img src="logo.png" width="80">\n</div>\n\n# Hi', '<div align="center">\n<img src="logo.png" width="80" alt="">\n</div>\n<h1 id="hi">Hi</h1>'],
  ['html block comment', '<!--\nnote to self\n-->\ntext', '\n<p>text</p>'],
  ['script block is text', '<script>\nalert(1)\n</script>', '&lt;script&gt;\nalert(1)\n&lt;/script&gt;'],
  ['safe style kept', '<span style="color: red; background: url(x)">r</span>', '<p><span style="color: red">r</span></p>'],
  ['details', '<details>\n<summary>More</summary>\n\nHidden **text**\n\n</details>', '<details>\n<summary>More</summary>\n<p>Hidden <strong>text</strong></p>\n</details>'],
  ['entities', '&copy; 2026 &amp; &#169; &#x2192; &nope;', '<p>© 2026 &amp; © → &amp;nope;</p>'],
  ['emoji', 'Ship it :rocket: :tada: :not_an_emoji:', '<p>Ship it 🚀 🎉 :not_an_emoji:</p>'],
  ['highlight', 'a ==marked== b', '<p>a <mark>marked</mark> b</p>'],
  ['sub and sup', 'H~2~O and X^2^ and E=mc^2^', '<p>H<sub>2</sub>O and X<sup>2</sup> and E=mc<sup>2</sup></p>'],
  ['heading id', '### My heading {#custom}\n## Hello, World!\n## Hello, World!', '<h3 id="custom">My heading</h3>\n<h2 id="hello-world">Hello, World!</h2>\n<h2 id="hello-world-1">Hello, World!</h2>'],
  ['link to heading', '[Jump](#custom)', '<p><a href="#custom">Jump</a></p>'],
  ['footnotes', 'One[^a] two[^b] again[^a].\n\n[^b]: Second.\n[^a]: First\n    with more.', '<p>One<sup class="fnref"><a href="#fn-1" id="fnref-1">1</a></sup> two<sup class="fnref"><a href="#fn-2" id="fnref-2">2</a></sup> again<sup class="fnref"><a href="#fn-1" id="fnref-1-2">1</a></sup>.</p>\n<section class="footnotes"><hr><ol><li id="fn-1"><p>First\nwith more. <a href="#fnref-1" class="fn-back" aria-label="Back to text">↩</a> <a href="#fnref-1-2" class="fn-back" aria-label="Back to text">↩<sup>2</sup></a></p></li><li id="fn-2"><p>Second. <a href="#fnref-2" class="fn-back" aria-label="Back to text">↩</a></p></li></ol></section>'],
  ['undefined footnote is text', 'x[^none]', '<p>x[^none]</p>'],
  ['definition list', 'Term\n: Meaning one\n: Meaning two\n\nOther\n: Def', '<dl><dt>Term</dt><dd>Meaning one</dd><dd>Meaning two</dd><dt>Other</dt><dd>Def</dd></dl>'],
  ['alert', '> [!WARNING]\n> Be careful.', '<blockquote class="alert alert-warning"><p class="alert-title">Warning</p><p>Be careful.</p></blockquote>'],
  ['escaped autolink', 'https\\://example.com and `https://x.example`', '<p>https://example.com and <code>https://x.example</code></p>'],
  ['bullet list', '- a\n- b\n* c', '<ul><li>a</li><li>b</li></ul>\n<ul><li>c</li></ul>'],
  ['ordered list', '3. three\n4. four', '<ol start="3"><li>three</li><li>four</li></ol>'],
  ['nested list', '- a\n  - b\n    - c\n- d', '<ul><li>a\n<ul><li>b\n<ul><li>c</li></ul></li></ul></li><li>d</li></ul>'],
  ['nested ordered in bullet', '1. one\n   - x\n2. two', '<ol><li>one\n<ul><li>x</li></ul></li><li>two</li></ol>'],
  ['loose list', '- a\n\n- b', '<ul><li><p>a</p></li><li><p>b</p></li></ul>'],
  ['task list', '- [ ] todo\n- [x] done', '<ul class="task-list"><li class="task-item"><input type="checkbox" disabled> todo</li><li class="task-item"><input type="checkbox" disabled checked> done</li></ul>'],
  ['list after paragraph', 'Text\n- a', '<p>Text</p>\n<ul><li>a</li></ul>'],
  ['ordered not 1 cannot interrupt', 'The year\n2024. was good', '<p>The year\n2024. was good</p>'],
  ['inline link', '[site](https://example.com "Title")', `<p>${A('https://example.com', 'site', 'Title')}</p>`],
  ['link with parens', '[w](https://en.wikipedia.org/wiki/Vim_(text_editor))', `<p>${A('https://en.wikipedia.org/wiki/Vim_(text_editor)', 'w')}</p>`],
  ['reference links', '[one][a] [Two] [three][]\n\n[a]: https://a.example\n[two]: <https://b.example> "B"\n[Three]: /c', `<p>${A('https://a.example', 'one')} ${A('https://b.example', 'Two', 'B')} ${A('/c', 'three')}</p>`],
  ['missing reference', '[nope][x]', '<p>[nope][x]</p>'],
  ['autolink', '<https://example.com> and <me@example.com>', `<p>${A('https://example.com', 'https://example.com')} and ${A('mailto:me@example.com', 'me@example.com')}</p>`],
  ['bare link', 'See https://example.com/a. Or www.example.com!', `<p>See ${A('https://example.com/a', 'https://example.com/a')}. Or ${A('http://www.example.com', 'www.example.com')}!</p>`],
  ['image', '![A dog](/dog.png "Good")', '<p><img src="/dog.png" alt="A dog" title="Good"></p>'],
  ['linked image', '[![alt](i.png)](https://x.example)', `<p>${A('https://x.example', '<img src="i.png" alt="alt">')}</p>`],
  ['unsafe link', '[x](javascript:alert(1))', '<p><a href="#">x</a></p>'],
  ['blockquote', '> quoted\nlazy\n>\n> second', '<blockquote><p>quoted\nlazy</p>\n<p>second</p></blockquote>'],
  ['nested quote', '> a\n>> b', '<blockquote><p>a</p>\n<blockquote><p>b</p></blockquote></blockquote>'],
  ['fenced code', '```js\nlet a = 1;\n\n*x*\n```', '<pre data-lang="js"><code class="language-js">let a = 1;\n\n*x*</code></pre>'],
  ['tilde fence', '~~~\ncode\n~~~', '<pre><code>code</code></pre>'],
  ['indented code', '    line 1\n    line 2', '<pre><code>line 1\nline 2</code></pre>'],
  ['indent does not interrupt paragraph', 'para\n    more', '<p>para\nmore</p>'],
  ['code in list', '- a\n\n  ```\n  x\n  ```', '<ul><li><p>a</p>\n<pre><code>x</code></pre></li></ul>'],
  ['thematic breaks', '***\n- - -\n___', '<hr>\n<hr>\n<hr>'],
  ['table', '| A | B |\n|:--|--:|\n| 1 | **2** |\n| 3 |', '<table><thead><tr><th style="text-align:left">A</th><th style="text-align:right">B</th></tr></thead><tbody><tr><td style="text-align:left">1</td><td style="text-align:right"><strong>2</strong></td></tr><tr><td style="text-align:left">3</td><td style="text-align:right"></td></tr></tbody></table>'],
  ['table without outer pipes', 'a | b\n--- | :-:\nc | d', '<table><thead><tr><th>a</th><th style="text-align:center">b</th></tr></thead><tbody><tr><td>c</td><td style="text-align:center">d</td></tr></tbody></table>'],
  ['escaped pipe in table', '| a |\n|---|\n| x \\| y |', '<table><thead><tr><th>a</th></tr></thead><tbody><tr><td>x | y</td></tr></tbody></table>'],
];

const sameCases = [
  ['star and underscore', '*a* and **b**', '_a_ and __b__', true],
  ['atx and setext', '# Hi', 'Hi\n==', true],
  ['bullet markers', '- a\n- b', '* a\n* b', true],
  ['spacing', 'one   two', 'one\ntwo', true],
  ['tight and loose', '- a\n- b', '- a\n\n- b', true],
  ['fence and indent', '```\nx\n```', '    x', true],
  ['italic is not bold', '*a*', '**a**', false],
  ['h1 is not h2', '# a', '## a', false],
  ['ordered start', '1. a', '2. a', false],
  ['checked', '- [ ] a', '- [x] a', false],
  ['emoji code and emoji', 'Hi :wave:', 'Hi 👋', true],
  ['entity and character', '&copy; me', '© me', true],
  ['mark is not plain', '==a==', 'a', false],
  ['footnote label does not matter', 'x[^1]\n\n[^1]: n', 'x[^note]\n\n[^note]: n', true],
  ['footnote text matters', 'x[^1]\n\n[^1]: n', 'x[^1]\n\n[^1]: m', false],
];

let failed = 0;
for (const [name, md, want] of cases) {
  const got = Markdown.toHtml(md);
  if (got !== want) { failed++; console.log(`FAIL ${name}\n  md   ${JSON.stringify(md)}\n  want ${want}\n  got  ${got}`); }
}
for (const [name, a, b, want] of sameCases) {
  if (Markdown.same(a, b) !== want) { failed++; console.log(`FAIL same: ${name} (want ${want})`); }
}
// The highlighter must keep the text exactly (the overlay lines up with the textarea).
const strip = (h) => h.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
for (const [name, md] of cases) {
  if (strip(Markdown.highlight(md)) !== md) { failed++; console.log(`FAIL highlight keeps text: ${name}`); }
}
const total = cases.length * 2 + sameCases.length;
console.log(`${total - failed}/${total} markdown tests passed`);
process.exit(failed ? 1 : 0);
