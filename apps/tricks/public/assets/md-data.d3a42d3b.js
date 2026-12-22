/*!
 * Markdown course content: lessons and the cheat sheet.
 *
 * A task starts with `start` in the editor. It is done when the editor
 * renders the same document as `goal` (Markdown.same: the spacing and which
 * marker you used don't matter), or, for open tasks, when `check(src, M)`
 * returns true; those give `answer` so tools/check-lessons.js can test them.
 * `want` describes an open task's goal in words, shown instead of a preview.
 */
(function (root) {
  'use strict';

  const has = (src, M, type, pred) => M.find(src, (n) => n.type === type && (!pred || pred(n))).length > 0;

  const lessons = [
    {
      id: 'md-welcome',
      title: 'What Markdown is',
      syntax: [],
      body: `
        <p><strong>Markdown</strong> is a way to format text using plain characters you can type anywhere. Put <code>**</code> around a word and it turns bold; start a line with <code>#</code> and it becomes a heading. The text stays readable as it is, and a program turns it into a formatted page.</p>
        <p>You'll find it in READMEs on GitHub, notes apps like Obsidian, chat apps like Slack and Discord, and most documentation sites.</p>
        <p>Each lesson has tasks. Type in the editor on the left (or on top, on a phone) and watch the preview. When your preview matches the goal, the task ticks off and the next one starts.</p>`,
      tasks: [
        { prompt: 'Replace <em>world</em> with your name. Any change that keeps it a single line of text counts.', start: 'Hello, world!', want: 'A greeting that no longer says "world".', check: (src) => !/world/i.test(src) && src.trim().length > 0 && !src.includes('\n\n'), answer: 'Hello, Adrian!' }
      ]
    },
    {
      id: 'md-paragraphs',
      title: 'Paragraphs and line breaks',
      syntax: ['blank line', 'two spaces', '\\'],
      body: `
        <p>A <strong>blank line</strong> starts a new paragraph. A single line break on its own does nothing: the lines are joined into one paragraph, which lets you wrap long lines in your editor without changing the result.</p>
        <p>To force a line break inside a paragraph, end the line with <strong>two spaces</strong> or a <strong>backslash</strong> <code>\\</code>. The backslash is easier to see.</p>
        <p class="tip">Extra spaces between words are ignored too. Markdown cares about the structure, not the exact spacing.</p>`,
      tasks: [
        { prompt: 'Split this into two paragraphs.', start: 'Roses are red.\nViolets are blue.', goal: 'Roses are red.\n\nViolets are blue.' },
        { prompt: 'Keep it one paragraph, but break the line after <em>Street</em>. Use a backslash at the end of the line.', start: '42 Wallaby Street\nSydney', goal: '42 Wallaby Street\\\nSydney' },
        { prompt: 'These lines should read as one paragraph. Remove the blank line.', start: 'Markdown was created in 2004\n\nby John Gruber and Aaron Swartz.', goal: 'Markdown was created in 2004 by John Gruber and Aaron Swartz.' }
      ]
    },
    {
      id: 'md-headings',
      title: 'Headings',
      syntax: ['#', '##', '###'],
      body: `
        <p>Start a line with <code>#</code> and a space to make a heading. More <code>#</code> signs make a smaller heading, down to <code>######</code> for level 6.</p>
        <pre class="md-sample"># Title\n## Section\n### Subsection</pre>
        <p>The space after the <code>#</code> matters: <code>#hashtag</code> stays plain text.</p>
        <p class="tip">There's an older style too: underline a line with <code>===</code> for level 1 or <code>---</code> for level 2. You'll see it in older READMEs.</p>`,
      tasks: [
        { prompt: 'Turn the first line into a level 1 heading.', start: 'Packing list\nThings to bring on the trip.', goal: '# Packing list\n\nThings to bring on the trip.' },
        { prompt: 'Make <em>Clothes</em> a level 2 heading and <em>Shoes</em> a level 3 heading.', start: '# Packing list\n\nClothes\n\nShoes', goal: '# Packing list\n\n## Clothes\n\n### Shoes' },
        { prompt: 'This heading isn\'t working. Fix it.', start: '##Getting started\n\nRun the installer.', goal: '## Getting started\n\nRun the installer.' }
      ]
    },
    {
      id: 'md-emphasis',
      title: 'Bold and italic',
      syntax: ['*italic*', '**bold**', '***both***'],
      body: `
        <p>Wrap text in one asterisk for <em>italic</em> and two for <strong>bold</strong>. Three gives you <strong><em>both</em></strong>. Underscores work the same way: <code>_italic_</code> and <code>__bold__</code>.</p>
        <pre class="md-sample">*italic*  **bold**  ***bold italic***\n_italic_  __bold__</pre>
        <p class="tip">Underscores inside a word are left alone, so <code>snake_case_name</code> stays as it is. Asterisks work inside words: <code>un*frigging*believable</code>.</p>`,
      tasks: [
        { prompt: 'Make <em>really</em> italic.', start: 'I really like this.', goal: 'I *really* like this.' },
        { prompt: 'Make <em>Warning:</em> bold.', start: 'Warning: the floor is wet.', goal: '**Warning:** the floor is wet.' },
        { prompt: 'Make <em>never</em> bold and italic at once.', start: 'Never ever skip leg day.', goal: '***Never*** ever skip leg day.' },
        { prompt: 'Make the whole sentence bold, and keep <em>very</em> italic inside it.', start: 'This is *very* important.', goal: '**This is *very* important.**' }
      ]
    },
    {
      id: 'md-code-strike',
      title: 'Inline code and strikethrough',
      syntax: ['`code`', '~~strike~~'],
      body: `
        <p>Put <strong>backticks</strong> around code, file names and commands: <code>\`npm install\`</code>. Text inside backticks is shown exactly as typed in a fixed-width font, and no other formatting happens inside it.</p>
        <p>If the code itself has a backtick, wrap it in two: <code>\`\` a\`b \`\`</code>.</p>
        <p>Two tildes on each side <del>strike text out</del>: <code>~~old price~~</code>. Strikethrough is a GitHub addition, but most Markdown apps support it.</p>`,
      tasks: [
        { prompt: 'Format <em>git status</em> as code.', start: 'Run git status to see what changed.', goal: 'Run `git status` to see what changed.' },
        { prompt: 'Format the file name as code. The asterisks should show up as typed, not make italics.', start: 'Delete the *.tmp files.', goal: 'Delete the `*.tmp` files.' },
        { prompt: 'Strike out the old price.', start: 'Now $20 $15!', goal: 'Now ~~$20~~ $15!' }
      ]
    },
    {
      id: 'md-escaping',
      title: 'Escaping special characters',
      syntax: ['\\*', '\\#', '\\_'],
      body: `
        <p>Sometimes you want a literal <code>*</code>, <code>#</code> or <code>_</code> without it formatting anything. Put a <strong>backslash</strong> before it.</p>
        <pre class="md-sample">\\*not italic\\*\n\\# not a heading\n1986\\. A great year</pre>
        <p>You can escape any punctuation character this way: <code>\\\` \\* \\_ \\{ \\} \\[ \\] \\( \\) \\# \\+ \\- \\. \\! \\|</code>.</p>`,
      tasks: [
        { prompt: 'This should show the asterisks, not italics. Escape them.', start: 'Rated *5 stars* by critics.', goal: 'Rated \\*5 stars\\* by critics.' },
        { prompt: 'This line became a heading by accident. Make it a normal paragraph that starts with the <code>#</code> sign.', start: '# 1 rule: be kind.', goal: '\\# 1 rule: be kind.' },
        { prompt: 'A year followed by a full stop starts a numbered list. Escape the full stop so it stays a sentence.', start: '1984. What a year.', goal: '1984\\. What a year.' }
      ]
    },
    {
      id: 'md-bullets',
      title: 'Bulleted lists',
      syntax: ['-', '*', '+'],
      body: `
        <p>Start each line with <code>-</code>, <code>*</code> or <code>+</code> and a space to make a bulleted list. Pick one and stick with it: switching markers starts a new list.</p>
        <pre class="md-sample">- Milk\n- Eggs\n- Bread</pre>
        <p class="tip">A list can follow a paragraph straight away, without a blank line.</p>`,
      tasks: [
        { prompt: 'Turn these lines into a bulleted list.', start: 'Milk\nEggs\nBread', goal: '- Milk\n- Eggs\n- Bread' },
        { prompt: 'Add <em>Butter</em> as a fourth item.', start: 'Shopping:\n- Milk\n- Eggs\n- Bread', goal: 'Shopping:\n- Milk\n- Eggs\n- Bread\n- Butter' },
        { prompt: 'The last item broke off into its own list. Make it one list of three.', start: '- Red\n- Green\n+ Blue', goal: '- Red\n- Green\n- Blue' }
      ]
    },
    {
      id: 'md-numbered',
      title: 'Numbered lists',
      syntax: ['1.', '2.', '1)'],
      body: `
        <p>Start lines with a number and a full stop (or a closing bracket) for a numbered list.</p>
        <pre class="md-sample">1. Preheat the oven\n2. Mix the batter\n3. Bake for 20 minutes</pre>
        <p>Only the first number counts: the rest are numbered in order whatever you type. Many people write <code>1.</code> on every line so reordering is easy. Starting at a number other than 1 starts the list there.</p>`,
      tasks: [
        { prompt: 'Make these steps a numbered list.', start: 'Open the lid\nAdd water\nPress start', goal: '1. Open the lid\n2. Add water\n3. Press start' },
        { prompt: 'Make the list count from 1, 2, 3. You only need to change one number.', start: '3. Wake up\n4. Make coffee\n5. Check messages', goal: '1. Wake up\n2. Make coffee\n3. Check messages' }
      ]
    },
    {
      id: 'md-nested',
      title: 'Nested lists',
      syntax: ['indent'],
      body: `
        <p>To put a list inside a list item, indent it so it lines up with the <strong>text</strong> of the item above: two spaces under <code>- </code>, three under <code>1. </code>.</p>
        <pre class="md-sample">- Fruit\n  - Apples\n  - Pears\n- Vegetables\n\n1. Prepare\n   - Wash the rice\n2. Cook</pre>
        <p>Indent a paragraph the same way to keep it inside the item.</p>`,
      tasks: [
        { prompt: 'Nest <em>Apples</em> and <em>Pears</em> under <em>Fruit</em>.', start: '- Fruit\n- Apples\n- Pears\n- Vegetables', goal: '- Fruit\n  - Apples\n  - Pears\n- Vegetables' },
        { prompt: 'Put a bulleted list with <em>Flour</em> and <em>Eggs</em> under step 1.', start: '1. Get ingredients\n2. Mix', goal: '1. Get ingredients\n   - Flour\n   - Eggs\n2. Mix' }
      ]
    },
    {
      id: 'md-tasks',
      title: 'Task lists',
      syntax: ['- [ ]', '- [x]'],
      body: `
        <p>Add <code>[ ]</code> after a list marker for a checkbox, and <code>[x]</code> for a ticked one. GitHub, Obsidian and many notes apps let you tick them by clicking.</p>
        <pre class="md-sample">- [x] Write the code\n- [ ] Write the tests\n- [ ] Ship it</pre>`,
      tasks: [
        { prompt: 'Make these a task list with nothing ticked yet.', start: '- Book flights\n- Pack bags\n- Water plants', goal: '- [ ] Book flights\n- [ ] Pack bags\n- [ ] Water plants' },
        { prompt: 'You booked the flights. Tick that one off.', start: '- [ ] Book flights\n- [ ] Pack bags\n- [ ] Water plants', goal: '- [x] Book flights\n- [ ] Pack bags\n- [ ] Water plants' }
      ]
    },
    {
      id: 'md-links',
      title: 'Links',
      syntax: ['[text](url)', '<url>'],
      body: `
        <p>Put the link text in square brackets and the address straight after it in round brackets:</p>
        <pre class="md-sample">[adrianlam.com](https://adrianlam.com)\n[Docs](https://example.com/docs "Read the docs")</pre>
        <p>The quoted part is an optional <strong>title</strong>, shown when you hover. To show the address itself as a link, wrap it in angle brackets: <code>&lt;https://example.com&gt;</code>. GitHub also links bare addresses that start with <code>https://</code> or <code>www.</code>.</p>`,
      tasks: [
        { prompt: 'Make <em>Wikipedia</em> a link to <code>https://wikipedia.org</code>.', start: 'Look it up on Wikipedia.', goal: 'Look it up on [Wikipedia](https://wikipedia.org).' },
        { prompt: 'Give the link the title <em>Home page</em>.', start: 'Visit [my site](https://adrianlam.com).', goal: 'Visit [my site](https://adrianlam.com "Home page").' },
        { prompt: 'Replace the address with a link that shows the full address, <code>https://example.com/help</code>, as its text. Use angle brackets.', start: 'Stuck? Go to example.com/help', goal: 'Stuck? Go to <https://example.com/help>' },
        { prompt: 'This link is broken: there\'s a space between the brackets. Fix it.', start: 'Read [the guide] (https://example.com/guide).', goal: 'Read [the guide](https://example.com/guide).' }
      ]
    },
    {
      id: 'md-ref-links',
      title: 'Reference links',
      syntax: ['[text][id]', '[id]: url'],
      body: `
        <p>Long addresses make a paragraph hard to read. A <strong>reference link</strong> puts a short label in the text and the address on its own line, anywhere in the document (usually at the end):</p>
        <pre class="md-sample">Built with [Vim][1] and [Markdown].\n\n[1]: https://www.vim.org\n[markdown]: https://commonmark.org</pre>
        <p>Labels ignore upper and lower case. <code>[Markdown]</code> on its own uses its text as the label. The definition lines don't appear in the result.</p>`,
      tasks: [
        { prompt: 'Make <em>CommonMark</em> a reference link with the label <code>cm</code>, pointing to <code>https://commonmark.org</code>.', start: 'The rules come from CommonMark.\n\n[cm]: https://commonmark.org', goal: 'The rules come from [CommonMark][cm].\n\n[cm]: https://commonmark.org' },
        { prompt: 'The link has no address yet. Add a definition for <code>docs</code> pointing to <code>https://example.com/docs</code>.', start: 'See [the docs][docs] for more.', goal: 'See [the docs](https://example.com/docs) for more.' }
      ]
    },
    {
      id: 'md-images',
      title: 'Images',
      syntax: ['![alt](src)'],
      body: `
        <p>An image looks like a link with an exclamation mark in front. The text in brackets is the <strong>alt text</strong>, read out by screen readers and shown if the image can't load, so describe what's in it.</p>
        <pre class="md-sample">![A sleepy dog](/dog.png "Our dog")</pre>
        <p>Wrap an image in a link to make it clickable: <code>[![alt](image.png)](https://example.com)</code>.</p>`,
      tasks: [
        { prompt: 'Show the image <code>/dog.png</code> with the alt text <em>A dog</em>.', start: 'Meet the mascot:\n\n', goal: 'Meet the mascot:\n\n![A dog](/dog.png)' },
        { prompt: 'This image has no alt text. Describe it as <em>Dog logo</em>.', start: '![](/dog.png)', goal: '![Dog logo](/dog.png)' },
        { prompt: 'Make the image a link to <code>https://adrianlam.com</code>.', start: '![A dog](/dog.png)', goal: '[![A dog](/dog.png)](https://adrianlam.com)' }
      ]
    },
    {
      id: 'md-quotes',
      title: 'Blockquotes',
      syntax: ['>', '>>'],
      body: `
        <p>Start a line with <code>&gt;</code> to quote it. Every line of the quote can have one, or just the first line of each paragraph. A <code>&gt;</code> on an empty line keeps two paragraphs in the same quote.</p>
        <pre class="md-sample">&gt; The best way to predict the future\n&gt; is to invent it.\n&gt;\n&gt; Alan Kay</pre>
        <p>Quotes can hold any other Markdown, including lists and more quotes: <code>&gt;&gt;</code> nests one inside another, which is how email replies look.</p>`,
      tasks: [
        { prompt: 'Make this a blockquote.', start: 'Simplicity is prerequisite for reliability.', goal: '> Simplicity is prerequisite for reliability.' },
        { prompt: 'Put both paragraphs in one quote.', start: '> Be yourself.\n\nEveryone else is already taken.', goal: '> Be yourself.\n>\n> Everyone else is already taken.' },
        { prompt: 'Make <em>Sounds good!</em> a quote nested inside the outer quote.', start: '> Lunch on Friday?\n>\n> Sounds good!', goal: '> Lunch on Friday?\n>\n>> Sounds good!' }
      ]
    },
    {
      id: 'md-code-blocks',
      title: 'Code blocks',
      syntax: ['```', '```js', '4 spaces'],
      body: `
        <p>For several lines of code, put a line of three backticks above and below. Everything between them is shown exactly as typed.</p>
        <pre class="md-sample">\`\`\`js\nconst greeting = 'hi';\nconsole.log(greeting);\n\`\`\`</pre>
        <p>The word after the opening backticks names the <strong>language</strong>, which GitHub and most sites use for syntax colours. Indenting every line by four spaces also makes a code block, but fences are clearer and can name a language.</p>
        <p class="tip">Three tildes <code>~~~</code> work as a fence too, handy when the code itself contains backticks.</p>`,
      tasks: [
        { prompt: 'Put the command in a code block.', start: 'Install it with:\n\nnpm install --save left-pad', goal: 'Install it with:\n\n```\nnpm install --save left-pad\n```' },
        { prompt: 'Mark the code block as <code>python</code>.', start: '```\nprint("hello")\n```', goal: '```python\nprint("hello")\n```' },
        { prompt: 'The asterisks are being read as Markdown. Put the two lines in a code block so they show as typed.', start: 'let x = 2 * y;\nlet z = x * 3;', goal: '```\nlet x = 2 * y;\nlet z = x * 3;\n```' }
      ]
    },
    {
      id: 'md-rules',
      title: 'Horizontal rules',
      syntax: ['---', '***', '___'],
      body: `
        <p>Three or more hyphens, asterisks or underscores on a line of their own draw a horizontal rule, a line across the page that separates sections.</p>
        <pre class="md-sample">Chapter one ends here.\n\n---\n\nChapter two.</pre>
        <p class="tip">Leave a blank line above <code>---</code>. Straight under a line of text, it turns that line into a level 2 heading instead.</p>`,
      tasks: [
        { prompt: 'Separate the two parts with a horizontal rule.', start: 'Part one.\n\nPart two.', goal: 'Part one.\n\n---\n\nPart two.' },
        { prompt: 'The rule turned <em>The end</em> into a heading. Make it a paragraph followed by a rule.', start: 'The end\n---', goal: 'The end\n\n---' }
      ]
    },
    {
      id: 'md-tables',
      title: 'Tables',
      syntax: ['|', '---', ':--:'],
      body: `
        <p>Separate columns with pipes <code>|</code>. The second line, made of hyphens, splits the header from the rows. Colons in it align the column: <code>:--</code> left, <code>:-:</code> centre, <code>--:</code> right.</p>
        <pre class="md-sample">| Fruit  | Price |\n| :----- | ----: |\n| Apple  | $1.20 |\n| Banana | $0.50 |</pre>
        <p>The columns don't have to line up in the source; the pipes at the start and end of each line are optional. Tables are a GitHub addition, supported almost everywhere.</p>`,
      tasks: [
        { prompt: 'Add the line under the header that makes this a table.', start: '| Name | Role |\n| Ada | Engineer |', goal: '| Name | Role |\n| --- | --- |\n| Ada | Engineer |' },
        { prompt: 'Add a row for <em>Grace</em>, whose role is <em>Admiral</em>.', start: '| Name | Role |\n| --- | --- |\n| Ada | Engineer |', goal: '| Name | Role |\n| --- | --- |\n| Ada | Engineer |\n| Grace | Admiral |' },
        { prompt: 'Right-align the <em>Price</em> column.', start: '| Item | Price |\n| --- | --- |\n| Tea | $4 |\n| Cake | $6.50 |', goal: '| Item | Price |\n| --- | ---: |\n| Tea | $4 |\n| Cake | $6.50 |' }
      ]
    },
    {
      id: 'md-readme',
      title: 'Putting it together: a README',
      syntax: [],
      body: `
        <p>A README is the front page of a project, and the place you'll write Markdown most. Time to use what you've learned in one document.</p>
        <p>This lesson's tasks build one up step by step. Each one keeps what you did in the last.</p>`,
      tasks: [
        { prompt: 'Make the first line a level 1 heading and put <em>tiny</em> in italics.', start: 'Weatherly\nA tiny weather app for your terminal.', goal: '# Weatherly\n\nA *tiny* weather app for your terminal.' },
        { prompt: 'Add a level 2 heading <em>Install</em>, then a code block with <code>npm install -g weatherly</code>.', start: '# Weatherly\n\nA *tiny* weather app for your terminal.\n', goal: '# Weatherly\n\nA *tiny* weather app for your terminal.\n\n## Install\n\n```\nnpm install -g weatherly\n```' },
        { prompt: 'Add a level 2 heading <em>Features</em> with a bulleted list: <em>Hourly forecast</em>, <em>Rain alerts</em>.', start: '# Weatherly\n\nA *tiny* weather app for your terminal.\n\n## Install\n\n```\nnpm install -g weatherly\n```\n', goal: '# Weatherly\n\nA *tiny* weather app for your terminal.\n\n## Install\n\n```\nnpm install -g weatherly\n```\n\n## Features\n\n- Hourly forecast\n- Rain alerts' },
        { prompt: 'Finish with a line that says <em>MIT licence</em>, where <em>MIT</em> links to <code>LICENSE</code>.', start: '# Weatherly\n\nA *tiny* weather app for your terminal.\n\n## Install\n\n```\nnpm install -g weatherly\n```\n\n## Features\n\n- Hourly forecast\n- Rain alerts\n', goal: '# Weatherly\n\nA *tiny* weather app for your terminal.\n\n## Install\n\n```\nnpm install -g weatherly\n```\n\n## Features\n\n- Hourly forecast\n- Rain alerts\n\n[MIT](LICENSE) licence' }
      ]
    },
    {
      id: 'md-extended',
      title: 'Flavours, highlight, H₂O and x²',
      syntax: ['==', '~', '^'],
      body: `
        <p>Markdown started in 2004 as a short description and a script, and it left many details open. So each app filled the gaps its own way, and those versions are called <strong>flavours</strong>.</p>
        <ul>
          <li><strong>CommonMark</strong> pins down the basics you've learned so far, so they work the same everywhere.</li>
          <li><strong>GitHub Flavored Markdown</strong> adds tables, task lists, strikethrough, bare links, footnotes and alerts.</li>
          <li>Many other apps (Obsidian, Typora, MkDocs, Pandoc and others) add more <strong>extended syntax</strong>, like the marks in this lesson. Support varies, so check your app before you rely on one.</li>
        </ul>
        <p>Three small ones: <code>==text==</code> <mark>highlights</mark> it, a tilde on each side lowers text (<code>H~2~O</code> gives H<sub>2</sub>O) and a caret on each side raises it (<code>x^2^</code> gives x<sup>2</sup>). Neither may contain a space.</p>
        <p class="tip">Here a tilde pair only lowers text when it follows a letter or digit, like H~2~O. With a space in front, <code>~word~</code> is struck through, as on GitHub. GitHub has no highlight, subscript or superscript marks, but its HTML tags <code>&lt;mark&gt;</code>, <code>&lt;sub&gt;</code> and <code>&lt;sup&gt;</code> work (more on HTML soon).</p>`,
      tasks: [
        { prompt: 'Highlight <em>before Friday</em>.', start: 'Send the report before Friday.', goal: 'Send the report ==before Friday==.' },
        { prompt: 'Lower the <em>2</em> so this reads as the formula for carbon dioxide.', start: 'Plants take in CO2.', goal: 'Plants take in CO~2~.' },
        { prompt: 'Raise the <em>2</em> so it reads "metres squared".', start: 'The room is 12 m2.', goal: 'The room is 12 m^2^.' }
      ]
    },
    {
      id: 'md-emoji',
      title: 'Emoji and special characters',
      syntax: [':name:', '&copy;'],
      body: `
        <p>Many apps, GitHub and Slack among them, turn a name between colons into an emoji: <code>:rocket:</code> becomes 🚀 and <code>:white_check_mark:</code> becomes ✅. You can also paste the emoji itself, which works everywhere.</p>
        <p>For symbols that are hard to type, use an HTML <strong>entity</strong>: an ampersand, a name and a semicolon. <code>&amp;copy;</code> gives ©, <code>&amp;rarr;</code> gives →, <code>&amp;deg;</code> gives ° and <code>&amp;nbsp;</code> is a space that never breaks across lines. Numbers work too: <code>&amp;#9731;</code> gives ☃.</p>
        <p class="tip">Common names here: smile, tada, rocket, fire, bug, warning, bulb, memo, heart, +1, eyes, sparkles, white_check_mark and x. The full list differs by app.</p>`,
      tasks: [
        { prompt: 'Replace <em>(party)</em> with the <code>:tada:</code> emoji code.', start: 'We shipped version 2! (party)', goal: 'We shipped version 2! :tada:' },
        { prompt: 'Replace <em>(c)</em> with the copyright sign, using <code>&amp;copy;</code>.', start: '(c) 2026 Weatherly', goal: '&copy; 2026 Weatherly' },
        { prompt: 'Put an arrow between the two words with <code>&amp;rarr;</code>.', start: 'Draft Published', goal: 'Draft &rarr; Published' }
      ]
    },
    {
      id: 'md-footnotes',
      title: 'Footnotes',
      syntax: ['[^1]', '[^1]:'],
      body: `
        <p>A footnote keeps a side note out of the way. Put a marker like <code>[^1]</code> where the note belongs, and the note itself on its own line anywhere in the document, starting with the same marker and a colon:</p>
        <pre class="md-sample">Vim was released in 1991.[^1]\n\n[^1]: It grew out of an earlier editor called Stevie.</pre>
        <p>The notes are gathered at the bottom, numbered in the order they're used, with links both ways. The label can be a word too (<code>[^source]</code>); it never shows, so pick whatever helps you keep track.</p>
        <p class="tip">Indent the lines that follow a note to give it more than one paragraph. A marker with no matching note stays as plain text.</p>`,
      tasks: [
        { prompt: 'Add a footnote <code>[^1]</code> after <em>1991.</em> whose text is <em>Bram Moolenaar wrote it.</em>', start: 'Vim was released in 1991.', goal: 'Vim was released in 1991.[^1]\n\n[^1]: Bram Moolenaar wrote it.' },
        { prompt: 'Add a second footnote after <em>Neovim</em>: <em>A fork from 2014.</em>', start: 'Vim was released in 1991.[^1] Today many people use Neovim.\n\n[^1]: Bram Moolenaar wrote it.', goal: 'Vim was released in 1991.[^1] Today many people use Neovim.[^2]\n\n[^1]: Bram Moolenaar wrote it.\n[^2]: A fork from 2014.' },
        { prompt: 'The marker uses a word, but its note is missing. Add the note: <em>Survey from 2025.</em>', start: 'Most developers use Markdown every week.[^survey]', goal: 'Most developers use Markdown every week.[^survey]\n\n[^survey]: Survey from 2025.' }
      ]
    },
    {
      id: 'md-heading-ids',
      title: 'Heading IDs and a table of contents',
      syntax: ['{#id}', '(#id)'],
      body: `
        <p>Most apps give every heading an <strong>ID</strong> so you can link to it. GitHub makes one from the text: lower case, punctuation dropped, spaces turned into hyphens. <code>## Getting Started!</code> gets <code>getting-started</code>. A second heading with the same text gets <code>-1</code> on the end.</p>
        <p>Link to a heading with <code>#</code> and its ID: <code>[Jump to setup](#getting-started)</code>. A list of those links makes a <strong>table of contents</strong>.</p>
        <p>Some apps let you choose the ID yourself by adding <code>{#my-id}</code> after the heading text. GitHub doesn't, but this preview does. Click a link in the preview to try it.</p>
        <p class="tip">GitHub also builds a table of contents for you: the outline button at the top of a README lists every heading.</p>`,
      tasks: [
        { prompt: 'Give the heading the custom ID <code>setup</code>.', start: '## Installing on Windows', goal: '## Installing on Windows {#setup}' },
        { prompt: 'Make <em>Skip to the FAQ</em> a link to the heading below, using the ID GitHub would give it.', start: 'Skip to the FAQ\n\n## Questions & Answers', goal: '[Skip to the FAQ](#questions--answers)\n\n## Questions & Answers' },
        { prompt: 'Turn the list into a table of contents: link each item to its heading.', start: '- Install\n- Usage\n\n## Install\n\n## Usage', goal: '- [Install](#install)\n- [Usage](#usage)\n\n## Install\n\n## Usage' }
      ]
    },
    {
      id: 'md-deflists',
      title: 'Definition lists',
      syntax: [': '],
      body: `
        <p>A <strong>definition list</strong> pairs terms with what they mean, like a glossary. Write the term on one line and the meaning on the next, starting with a colon and a space:</p>
        <pre class="md-sample">Commit\n: A saved snapshot of your files.\n\nBranch\n: A line of work that can split off and join back.</pre>
        <p>A term can have more than one definition: give each its own <code>: </code> line. Many extended flavours support this; GitHub doesn't, so there you'd use bold text and a paragraph instead.</p>`,
      tasks: [
        { prompt: 'Make <em>Repository</em> a term and the next line its definition.', start: 'Repository\nA folder that Git keeps track of.', goal: 'Repository\n: A folder that Git keeps track of.' },
        { prompt: 'Give <em>Merge</em> a second definition: <em>The commit that joins them.</em>', start: 'Merge\n: Joining two branches.', goal: 'Merge\n: Joining two branches.\n: The commit that joins them.' }
      ]
    },
    {
      id: 'md-alerts',
      title: 'Callouts',
      syntax: ['> [!NOTE]'],
      body: `
        <p>GitHub turns a blockquote into a coloured <strong>callout</strong> (it calls them alerts) when its first line is one of five labels:</p>
        <pre class="md-sample">> [!NOTE]\n> Useful to know, even when skimming.</pre>
        <p>The labels are <code>[!NOTE]</code>, <code>[!TIP]</code>, <code>[!IMPORTANT]</code>, <code>[!WARNING]</code> and <code>[!CAUTION]</code>. Put the label on a line of its own; the text goes on the lines after it.</p>
        <p class="tip">Use them sparingly. A page full of warnings trains people to skip them. Obsidian and some docs sites have similar callouts with their own labels.</p>`,
      tasks: [
        { prompt: 'Turn this quote into a <em>NOTE</em> callout.', start: '> The free plan allows three projects.', goal: '> [!NOTE]\n> The free plan allows three projects.' },
        { prompt: 'This should be a <em>WARNING</em>, not a tip.', start: '> [!TIP]\n> Deleting a project cannot be undone.', goal: '> [!WARNING]\n> Deleting a project cannot be undone.' }
      ]
    },
    {
      id: 'md-autolinks',
      title: 'Stopping links and pipes in tables',
      syntax: ['`url`', 'https\\:', '\\|'],
      body: `
        <p>GitHub and many other apps turn a bare web address into a link. When you want it as plain text, say for an example address, wrap it in backticks to show it as code, or escape the colon with a backslash: <code>https\\://example.com</code>.</p>
        <p>In a table, a pipe <code>|</code> starts a new cell. To show a real pipe inside a cell, escape it as <code>\\|</code>. That works inside code in a cell too: <code>\`a \\| b\`</code>.</p>`,
      tasks: [
        { prompt: 'Stop the address from becoming a link. Keep the address in the text.', start: 'Replace https://example.com with your own site.', want: 'The text still shows https://example.com, but not as a link.', check: (src, M) => !has(src, M, 'link') && M.plain(M.parse(src).children.flatMap((b) => b.children || [])).includes('https://example.com'), answer: 'Replace `https://example.com` with your own site.' },
        { prompt: 'The <em>Or</em> cell should show <code>a | b</code>, but the pipe makes an extra cell. Escape it.', start: '| Operator | Example |\n| --- | --- |\n| Or | a | b |', goal: '| Operator | Example |\n| --- | --- |\n| Or | a \\| b |' }
      ]
    },
    {
      id: 'md-html',
      title: 'HTML in Markdown',
      syntax: ['<kbd>', '<ins>', '<details>'],
      body: `
        <p>When Markdown has no syntax for something, you can write <strong>HTML</strong> straight into the text. Inline tags work in the middle of a line: <code>&lt;kbd&gt;Ctrl&lt;/kbd&gt;</code> shows a key, <code>&lt;ins&gt;</code> underlines, and <code>&lt;sub&gt;</code>, <code>&lt;sup&gt;</code> and <code>&lt;mark&gt;</code> lower, raise and highlight.</p>
        <p>A block tag such as <code>&lt;div&gt;</code> or <code>&lt;details&gt;</code> must start its own line, and Markdown inside it only works after a blank line. <code>&lt;details&gt;</code> with a <code>&lt;summary&gt;</code> makes a section that opens when clicked:</p>
        <pre class="md-sample">&lt;details&gt;\n&lt;summary&gt;Show the answer&lt;/summary&gt;\n\nIt's **42**.\n\n&lt;/details&gt;</pre>
        <p class="tip">For safety, sites keep only a short list of tags and remove scripts, forms, iframes, event handlers and most styles. GitHub's list is strict; this preview's is similar. Anything removed here is shown as text so you can see it.</p>`,
      tasks: [
        { prompt: 'Show <em>Ctrl</em> and <em>C</em> as keys, each in its own <code>&lt;kbd&gt;</code> tag.', start: 'Press Ctrl+C to copy.', goal: 'Press <kbd>Ctrl</kbd>+<kbd>C</kbd> to copy.' },
        { prompt: 'Underline <em>not</em> with <code>&lt;ins&gt;</code>.', start: 'Please do not feed the dog.', goal: 'Please do <ins>not</ins> feed the dog.' },
        { prompt: 'Make the hint fold away: wrap it in <code>&lt;details&gt;</code>, with <code>&lt;summary&gt;Hint&lt;/summary&gt;</code> as the first line inside.', start: 'Look under the mat.', goal: '<details>\n<summary>Hint</summary>\n\nLook under the mat.\n\n</details>' }
      ]
    },
    {
      id: 'md-html-tricks',
      title: 'Handy HTML tricks',
      syntax: ['<!-- -->', 'align', 'width', '<br>'],
      body: `
        <p>A few things people reach for HTML to do:</p>
        <ul>
          <li><strong>Comments</strong>: <code>&lt;!-- like this --&gt;</code> never show in the result. Handy for notes to yourself.</li>
          <li><strong>Centring</strong>: <code>&lt;p align="center"&gt;</code> or <code>&lt;div align="center"&gt;</code>. Old, but it's what works on GitHub, where CSS is removed.</li>
          <li><strong>Image size</strong>: <code>&lt;img src="logo.png" width="120"&gt;</code>. Markdown's image syntax has no size.</li>
          <li><strong>Captions</strong>: wrap an image in <code>&lt;figure&gt;</code> and add <code>&lt;figcaption&gt;</code>.</li>
          <li><strong>Line breaks and lists in table cells</strong>: a cell must stay on one line, so use <code>&lt;br&gt;</code>, or <code>&lt;ul&gt;&lt;li&gt;…&lt;/li&gt;&lt;/ul&gt;</code> written on that line.</li>
          <li><strong>Colour</strong>: <code>&lt;span style="color: teal"&gt;</code> works in many apps (and here), but GitHub strips it.</li>
          <li><strong>Opening a link in a new tab</strong>: Markdown can't ask for that; <code>&lt;a href="…" target="_blank"&gt;</code> can, where it's allowed. This site opens outside links in a new tab anyway.</li>
          <li><strong>Videos</strong>: few sites allow players, so link a thumbnail image to the video instead: <code>[![Watch](thumb.jpg)](https://…)</code>.</li>
        </ul>`,
      tasks: [
        { prompt: 'Hide the reminder from the preview by turning it into an HTML comment, but keep it in the text.', start: 'Welcome to the docs.\n\nTODO: add screenshots', want: 'The preview shows only the welcome line; the TODO stays in the source as a comment.', check: (src, M) => /<!--[\s\S]*TODO[\s\S]*-->/.test(src) && !M.toHtml(src).includes('TODO') && M.toHtml(src).includes('Welcome'), answer: 'Welcome to the docs.\n\n<!-- TODO: add screenshots -->' },
        { prompt: 'Centre the title with <code>align="center"</code> on the <code>&lt;p&gt;</code>.', start: '<p>Weatherly</p>', goal: '<p align="center">Weatherly</p>' },
        { prompt: 'Make the image 100 pixels wide with a <code>width</code> attribute.', start: '<img src="/icons/icon-192.v7.png" alt="Logo">', goal: '<img src="/icons/icon-192.v7.png" alt="Logo" width="100">' },
        { prompt: 'Put <em>Mon–Fri</em> and <em>9 to 5</em> on two lines inside the one cell, using <code>&lt;br&gt;</code>.', start: '| Day | Hours |\n| --- | --- |\n| Open | Mon–Fri 9 to 5 |', goal: '| Day | Hours |\n| --- | --- |\n| Open | Mon–Fri<br>9 to 5 |' }
      ]
    },
    {
      id: 'md-done',
      title: 'Cheat sheet',
      syntax: [],
      final: true,
      body: '<p>You\'ve covered the Markdown that people use every day, plus the extended syntax and HTML for when you need more. Here it all is on one page. Try anything in the playground.</p><p class="muted">The extended syntax and HTML lessons draw on <a href="https://www.markdownguide.org" target="_blank" rel="noopener">The Markdown Guide</a> by Matt Cone, licensed <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>. The lessons are written in our own words.</p>'
    }
  ];

  // [Markdown source, what it's for]. Shown with the rendered result.
  const cheatsheet = [
    ['Text', [
      ['*italic* or _italic_', 'Italic'],
      ['**bold** or __bold__', 'Bold'],
      ['***bold italic***', 'Both'],
      ['~~struck~~', 'Strikethrough'],
      ['`code`', 'Inline code'],
      ['\\*not italic\\*', 'Escape a character'],
      ['Line one\\\nline two', 'Line break']
    ]],
    ['Headings', [
      ['# Title', 'Level 1'],
      ['## Section', 'Level 2'],
      ['### Subsection', 'Level 3, down to ######']
    ]],
    ['Lists', [
      ['- One\n- Two', 'Bullets (- * or +)'],
      ['1. One\n2. Two', 'Numbered'],
      ['- Fruit\n  - Apple', 'Nested (indent to the text)'],
      ['- [x] Done\n- [ ] To do', 'Task list']
    ]],
    ['Links and images', [
      ['[text](https://example.com)', 'Link'],
      ['[text](https://example.com "Title")', 'Link with a title'],
      ['<https://example.com>', 'Address as a link'],
      ['[text][id]\n\n[id]: https://example.com', 'Reference link'],
      ['![Alt text](/dog.png)', 'Image']
    ]],
    ['Blocks', [
      ['> Quoted text', 'Blockquote'],
      ['```js\nlet a = 1;\n```', 'Code block with a language'],
      ['---', 'Horizontal rule'],
      ['| A | B |\n| :-- | --: |\n| 1 | 2 |', 'Table, aligned left and right'],
      ['> [!TIP]\n> Try the playground.', 'Callout (also NOTE, IMPORTANT, WARNING, CAUTION)']
    ]],
    ['Extended syntax', [
      ['==highlight==', 'Highlight'],
      ['H~2~O and x^2^', 'Subscript and superscript'],
      [':tada: &copy; &rarr;', 'Emoji code and entities'],
      ['Text.[^1]\n\n[^1]: The note.', 'Footnote'],
      ['## Setup {#setup}\n\n[Go to setup](#setup)', 'Heading ID and a link to it'],
      ['Term\n: Its meaning', 'Definition list'],
      ['`https://example.com`', 'Address that isn\'t a link'],
      ['| a \\| b |\n| --- |', 'Pipe inside a table cell']
    ]],
    ['HTML', [
      ['<kbd>Ctrl</kbd>+<kbd>C</kbd>', 'Keys'],
      ['<ins>underlined</ins>', 'Underline'],
      ['<!-- hidden note -->', 'Comment, never shown'],
      ['<p align="center">Centred</p>', 'Centre (works on GitHub)'],
      ['<img src="/icons/icon-192.v7.png" alt="Logo" width="48">', 'Image with a size'],
      ['<details>\n<summary>More</summary>\n\nHidden text.\n\n</details>', 'Section that opens on click'],
      ['| Cell |\n| --- |\n| One<br>Two |', 'Line break in a table cell']
    ]]
  ];

  const playgroundText = [
    '# Markdown playground',
    '',
    'Type on this side and the preview updates as you go. Your text is **saved in this browser**.',
    '',
    '## Try some things',
    '',
    '- *Italic*, **bold** and ~~strikethrough~~',
    '- `inline code` and [a link](https://adrianlam.com)',
    '- [x] A ticked task',
    '- [ ] One still to do',
    '',
    '> A quote, for good measure.',
    '',
    '```js',
    "console.log('Code blocks too');",
    '```',
    '',
    '| Left | Centre | Right |',
    '| :--- | :----: | ----: |',
    '| a    |   b    |     c |',
    '',
    '## Extras',
    '',
    'Some apps also know ==highlight==, H~2~O, x^2^ and :tada: emoji codes.[^1]',
    '',
    '> [!TIP]',
    '> <kbd>Ctrl</kbd>+<kbd>A</kbd> selects everything in the editor.',
    '',
    '[^1]: Footnotes like this one are gathered at the bottom.',
    ''
  ].join('\n');

  root.OpenVim = Object.assign(root.OpenVim || {}, { mdLessons: lessons, mdCheatsheet: cheatsheet, mdPlaygroundText: playgroundText, mdHas: has });
})(typeof window !== 'undefined' ? window : globalThis);
