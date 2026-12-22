/*!
 * Shell course content: lessons and the cheat sheet.
 *
 * Each task starts a fresh pretend computer from `files` (the lesson's, or
 * the task's own) in folder `cwd`, and is done when `check(sh)` is true after
 * a command. `answer` is one way to do it, one command per line, played by
 * tools/check-lessons.js. `want` says what done looks like.
 */
(function (root) {
  'use strict';

  const ran = (sh, name) => !!sh.last && sh.last.cmds.some((c) => c[0] === name);
  const out = (sh) => (sh.last ? sh.last.out : '');
  const outLines = (sh) => out(sh).split('\n').filter(Boolean);
  const noErr = (sh) => !!sh.last && !sh.last.err;

  const LOG = [
    '09:00 INFO server started', '09:01 INFO listening on port 8080', '09:05 WARN slow response 1200ms', '09:07 ERROR database timeout',
    '09:08 INFO retrying', '09:09 INFO connected', '09:15 ERROR disk almost full', '09:20 INFO backup done', '09:31 WARN cache miss rate high',
    '09:40 error lowercase from an old module', '09:42 INFO user ada logged in', '09:50 ERROR payment failed'
  ].join('\n') + '\n';

  const HOME = () => ({
    'todo.txt': 'buy milk\ncall mum\nwrite report\n',
    '.bashrc': 'alias ll="ls -l"\n',
    projects: {
      website: { 'index.html': '<h1>Hello</h1>\n', 'style.css': 'body { margin: 0; }\n' },
      'notes.md': '# Ideas\n- a game\n- a blog\n'
    },
    photos: { 'beach.jpg': '', 'cat.jpg': '', 'cat.png': '' },
    'log.txt': LOG
  });

  const lessons = [
    {
      id: 'sh-welcome',
      title: 'The terminal',
      syntax: ['pwd'],
      body: `
        <p>The <strong>terminal</strong> (or command line, or shell) is a way to drive a computer by typing commands. It's how developers install tools, run programs, manage servers and move files around quickly, and once you know a few commands it's often faster than clicking.</p>
        <p>This is a pretend computer, safe to experiment with: nothing you type here touches your real files. Type a command after the <code>$</code> and press <kbd>Enter</kbd>.</p>
        <p>The prompt shows where you are: <code>~</code> means your <strong>home folder</strong>. <code>pwd</code> (print working directory) prints its full path.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Type <code>pwd</code> and press <kbd>Enter</kbd> to see which folder you\'re in.', want: 'The terminal prints /home/ada.', check: (sh) => ran(sh, 'pwd') && out(sh) === '/home/ada\n', answer: 'pwd' },
        { prompt: 'Ask the computer who you are with <code>whoami</code>.', want: 'It prints ada.', check: (sh) => ran(sh, 'whoami'), answer: 'whoami' }
      ]
    },
    {
      id: 'sh-ls',
      title: 'Looking around: ls',
      syntax: ['ls', 'ls -a', 'ls -l'],
      body: `
        <p><code>ls</code> lists what's in a folder: the current one, or any folder you name after it.</p>
        <p>Commands take <strong>options</strong> (flags) that start with a dash. <code>ls -a</code> shows <strong>all</strong> files, including hidden ones whose names start with a dot. <code>ls -l</code> shows a <strong>long</strong> list with sizes. You can combine them: <code>ls -la</code>.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'List the files in your home folder.', want: 'You see todo.txt, projects, photos and log.txt.', check: (sh) => ran(sh, 'ls') && out(sh).includes('projects') && out(sh).includes('todo.txt'), answer: 'ls' },
        { prompt: 'List what\'s inside the <code>photos</code> folder, without going into it.', want: 'You see the three photos.', check: (sh) => ran(sh, 'ls') && out(sh).includes('cat.png') && !out(sh).includes('todo.txt'), answer: 'ls photos' },
        { prompt: 'There\'s a hidden settings file here. List all files, including hidden ones.', want: 'You see .bashrc in the list.', check: (sh) => ran(sh, 'ls') && out(sh).includes('.bashrc'), answer: 'ls -a' }
      ]
    },
    {
      id: 'sh-cd',
      title: 'Moving around: cd',
      syntax: ['cd', 'cd ..', 'cd ~', 'cd -'],
      body: `
        <p><code>cd</code> (change directory) moves you into a folder. The prompt changes to show where you are.</p>
        <table class="keys">
          <tr><td><code>cd projects</code></td><td>into a folder inside this one</td></tr>
          <tr><td><code>cd projects/website</code></td><td>several levels at once</td></tr>
          <tr><td><code>cd ..</code></td><td>up one level, to the parent folder</td></tr>
          <tr><td><code>cd</code> or <code>cd ~</code></td><td>back home</td></tr>
          <tr><td><code>cd /</code></td><td>to the very top, the root</td></tr>
        </table>
        <p class="tip">Press <kbd>Tab</kbd> while typing a name and the terminal finishes it for you. Press <kbd>↑</kbd> to bring back earlier commands.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Go into the <code>projects</code> folder.', want: 'The prompt shows ~/projects.', check: (sh) => sh.cwd === '/home/ada/projects', answer: 'cd projects' },
        { prompt: 'Go straight into <code>website</code>, which is inside <code>projects</code>, with one command.', want: 'The prompt shows ~/projects/website.', check: (sh) => sh.cwd === '/home/ada/projects/website' && sh.last.cmds.length === 1 && (sh.last.cmds[0][1] || '').includes('/'), answer: 'cd projects/website' },
        { prompt: 'You\'re deep inside <code>website</code>. Go up one level.', cwd: '~/projects/website', want: 'The prompt shows ~/projects.', check: (sh) => sh.cwd === '/home/ada/projects', answer: 'cd ..' },
        { prompt: 'You\'re lost in <code>/var/log</code>. Go back home.', cwd: '/var/log', want: 'The prompt shows ~.', check: (sh) => sh.cwd === '/home/ada', answer: 'cd' }
      ]
    },
    {
      id: 'sh-create',
      title: 'Making folders and files',
      syntax: ['mkdir', 'mkdir -p', 'touch'],
      body: `
        <p><code>mkdir</code> makes a folder (a directory). <code>mkdir -p a/b/c</code> makes the whole path at once, including any folders that don't exist yet.</p>
        <p><code>touch</code> creates an empty file (or updates the date of one that exists). You can name several at once: <code>touch a.txt b.txt</code>.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Make a folder called <code>music</code>.', want: 'A music folder in your home folder.', check: (sh) => sh.isDir('~/music'), answer: 'mkdir music' },
        { prompt: 'Create an empty file called <code>ideas.txt</code> inside <code>projects</code>.', want: 'projects/ideas.txt exists.', check: (sh) => sh.isFile('~/projects/ideas.txt'), answer: 'touch projects/ideas.txt' },
        { prompt: 'Make <code>archive/2026/december</code> in one command. None of those folders exist yet.', want: 'All three nested folders exist.', check: (sh) => sh.isDir('~/archive/2026/december'), answer: 'mkdir -p archive/2026/december' }
      ]
    },
    {
      id: 'sh-read',
      title: 'Reading files: cat, head, tail',
      syntax: ['cat', 'head', 'tail', '-n'],
      body: `
        <p><code>cat</code> prints a whole file. For long files, <code>head</code> shows the first 10 lines and <code>tail</code> the last 10. Pick a different number with <code>-n</code>: <code>head -n 3 log.txt</code>.</p>
        <p class="tip"><code>tail</code> is the classic way to see the newest lines of a log file.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Print the contents of <code>todo.txt</code>.', want: 'The three to-do items appear.', check: (sh) => ran(sh, 'cat') && out(sh) === 'buy milk\ncall mum\nwrite report\n', answer: 'cat todo.txt' },
        { prompt: 'Show just the first 3 lines of <code>log.txt</code>.', want: 'The first three log lines, from 09:00 to 09:05.', check: (sh) => out(sh) === LOG.split('\n').slice(0, 3).join('\n') + '\n', answer: 'head -n 3 log.txt' },
        { prompt: 'Show the last 2 lines of <code>log.txt</code>.', want: 'The two newest log lines.', check: (sh) => out(sh) === LOG.split('\n').slice(-3, -1).join('\n') + '\n', answer: 'tail -n 2 log.txt' }
      ]
    },
    {
      id: 'sh-redirect',
      title: 'Writing to files: echo, > and >>',
      syntax: ['echo', '>', '>>'],
      body: `
        <p><code>echo</code> prints whatever you give it. On its own that's not very useful, but you can <strong>redirect</strong> any command's output into a file:</p>
        <table class="keys">
          <tr><td><code>echo hi &gt; file.txt</code></td><td>write to the file, replacing what was there</td></tr>
          <tr><td><code>echo hi &gt;&gt; file.txt</code></td><td>add to the end of the file</td></tr>
        </table>
        <p>Put text with spaces or special characters in quotes: <code>echo "hello, world" &gt; hi.txt</code>.</p>
        <p class="tip">Careful: a single <code>&gt;</code> wipes the file first. Use <code>&gt;&gt;</code> when you want to add.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Create <code>greeting.txt</code> containing the word <code>hello</code>.', want: 'greeting.txt contains hello.', check: (sh) => sh.read('~/greeting.txt') === 'hello\n', answer: 'echo hello > greeting.txt' },
        { prompt: 'Add <code>feed the cat</code> as a new last line of <code>todo.txt</code>, keeping the other items.', want: 'todo.txt has four items, ending with feed the cat.', check: (sh) => sh.read('~/todo.txt') === 'buy milk\ncall mum\nwrite report\nfeed the cat\n', answer: 'echo "feed the cat" >> todo.txt' },
        { prompt: 'Save the list of files in <code>photos</code> into a file called <code>photo-list.txt</code>.', want: 'photo-list.txt lists the three photos.', check: (sh) => (sh.read('~/photo-list.txt') || '').trim().split(/\s+/).join(' ') === 'beach.jpg cat.jpg cat.png', answer: 'ls photos > photo-list.txt' }
      ]
    },
    {
      id: 'sh-copy-move',
      title: 'Copying, moving and renaming',
      syntax: ['cp', 'cp -r', 'mv'],
      body: `
        <p><code>cp source target</code> copies a file. To copy a folder and everything in it, add <code>-r</code> (recursive).</p>
        <p><code>mv source target</code> moves a file or folder. There's no separate rename command: renaming is moving to a new name in the same place. If the target is a folder, the file goes inside it.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Make a copy of <code>todo.txt</code> called <code>todo-backup.txt</code>.', want: 'Both files exist with the same contents.', check: (sh) => sh.read('~/todo-backup.txt') === sh.read('~/todo.txt') && sh.isFile('~/todo.txt'), answer: 'cp todo.txt todo-backup.txt' },
        { prompt: 'Rename <code>projects/notes.md</code> to <code>projects/ideas.md</code>.', want: 'ideas.md exists and notes.md doesn\'t.', check: (sh) => sh.isFile('~/projects/ideas.md') && !sh.node('~/projects/notes.md'), answer: 'mv projects/notes.md projects/ideas.md' },
        { prompt: 'Move <code>cat.png</code> out of <code>photos</code> and into <code>projects</code>.', want: 'projects/cat.png exists; photos has only the two jpgs.', check: (sh) => sh.isFile('~/projects/cat.png') && !sh.node('~/photos/cat.png'), answer: 'mv photos/cat.png projects' },
        { prompt: 'Copy the whole <code>website</code> folder (inside projects) to <code>projects/website-old</code>.', want: 'website-old has its own index.html and style.css.', check: (sh) => sh.isFile('~/projects/website-old/index.html') && sh.isFile('~/projects/website/index.html'), answer: 'cp -r projects/website projects/website-old' }
      ]
    },
    {
      id: 'sh-remove',
      title: 'Deleting: rm',
      syntax: ['rm', 'rmdir', 'rm -r'],
      body: `
        <p><code>rm</code> removes files. <code>rmdir</code> removes an <em>empty</em> folder, and <code>rm -r</code> removes a folder and <strong>everything</strong> in it.</p>
        <p class="tip">There's no recycle bin in the terminal: <code>rm</code> is permanent on a real computer. Check with <code>ls</code> first, and be very careful with <code>rm -r</code> and wildcards.</p>`,
      files: () => Object.assign(HOME(), { 'old-todo.txt': 'stale\n', empty: {}, 'old-site': { 'index.html': '', css: { 'main.css': '' } } }),
      tasks: [
        { prompt: 'Delete <code>old-todo.txt</code>.', want: 'old-todo.txt is gone.', check: (sh) => !sh.node('~/old-todo.txt'), answer: 'rm old-todo.txt' },
        { prompt: 'Remove the empty folder called <code>empty</code>.', want: 'The empty folder is gone.', check: (sh) => !sh.node('~/empty') && sh.isDir('~/projects'), answer: 'rmdir empty' },
        { prompt: 'Delete <code>old-site</code> and everything in it.', want: 'old-site is gone, and nothing else.', check: (sh) => !sh.node('~/old-site') && sh.isDir('~/projects') && sh.isFile('~/todo.txt'), answer: 'rm -r old-site' }
      ]
    },
    {
      id: 'sh-wildcards',
      title: 'Wildcards',
      syntax: ['*', '?'],
      body: `
        <p>Wildcards let one command work on many files. The shell expands them into matching names before the command runs.</p>
        <table class="keys">
          <tr><td><code>*</code></td><td>any number of characters: <code>*.jpg</code> is every name ending in .jpg</td></tr>
          <tr><td><code>?</code></td><td>exactly one character: <code>cat.???</code></td></tr>
        </table>
        <p>Try <code>echo *.txt</code> to see what a wildcard expands to.</p>`,
      files: () => Object.assign(HOME(), { 'a.tmp': '', 'b.tmp': '', 'keep.txt': 'keep\n' }),
      tasks: [
        { prompt: 'List only the <code>.jpg</code> files in <code>photos</code>.', want: 'beach.jpg and cat.jpg, but not cat.png.', check: (sh) => ran(sh, 'ls') && out(sh).includes('beach.jpg') && out(sh).includes('cat.jpg') && !out(sh).includes('cat.png'), answer: 'ls photos/*.jpg' },
        { prompt: 'Delete every <code>.tmp</code> file in your home folder with one command.', want: 'a.tmp and b.tmp are gone; keep.txt stays.', check: (sh) => !sh.node('~/a.tmp') && !sh.node('~/b.tmp') && sh.isFile('~/keep.txt'), answer: 'rm *.tmp' },
        { prompt: 'Make a folder <code>photos/jpgs</code>, then move every <code>.jpg</code> photo into it.', want: 'Both jpgs are in photos/jpgs; cat.png stays in photos.', check: (sh) => sh.isFile('~/photos/jpgs/beach.jpg') && sh.isFile('~/photos/jpgs/cat.jpg') && sh.isFile('~/photos/cat.png'), answer: 'mkdir photos/jpgs\nmv photos/*.jpg photos/jpgs' }
      ]
    },
    {
      id: 'sh-grep',
      title: 'Searching inside files: grep',
      syntax: ['grep', '-i', '-n', '-r', '-v'],
      body: `
        <p><code>grep pattern file</code> prints every line of the file that contains the pattern. The pattern is a regular expression, so everything from the Regex course works here.</p>
        <table class="keys">
          <tr><td><code>-i</code></td><td>ignore case</td></tr>
          <tr><td><code>-n</code></td><td>show line numbers</td></tr>
          <tr><td><code>-r</code></td><td>search every file in a folder, and the folders inside it</td></tr>
          <tr><td><code>-v</code></td><td>show lines that <em>don't</em> match</td></tr>
          <tr><td><code>-c</code></td><td>just count the matching lines</td></tr>
        </table>`,
      files: () => Object.assign(HOME(), { src: { 'app.js': 'start();\n// TODO handle errors\nrender();\n', lib: { 'util.js': 'export {};\n// TODO tests\n' } } }),
      tasks: [
        { prompt: 'Show the lines of <code>log.txt</code> that contain <code>ERROR</code>.', want: 'The three ERROR lines.', check: (sh) => ran(sh, 'grep') && outLines(sh).length === 3 && outLines(sh).every((l) => l.includes('ERROR')), answer: 'grep ERROR log.txt' },
        { prompt: 'Same again, but also catch the lowercase <code>error</code> line.', want: 'Four lines.', check: (sh) => ran(sh, 'grep') && outLines(sh).length === 4 && outLines(sh).every((l) => /error/i.test(l)), answer: 'grep -i error log.txt' },
        { prompt: 'Find every <code>TODO</code> in all the files under <code>src</code>, with line numbers.', want: 'Two results, each like src/app.js:2:// TODO…', check: (sh) => ran(sh, 'grep') && outLines(sh).length === 2 && outLines(sh).every((l) => /^src\/[\w/.]+:\d+:.*TODO/.test(l)), answer: 'grep -rn TODO src' }
      ]
    },
    {
      id: 'sh-pipes',
      title: 'Pipes: sort, uniq, wc',
      syntax: ['|', 'sort', 'uniq', 'wc -l'],
      body: `
        <p>A <strong>pipe</strong> <code>|</code> sends one command's output into the next command, so small tools combine into powerful ones:</p>
        <pre class="md-sample">grep ERROR log.txt | wc -l       # how many errors?\nsort names.txt | uniq             # names without duplicates\nsort names.txt | uniq -c | sort -rn | head -3   # top three</pre>
        <table class="keys">
          <tr><td><code>sort</code></td><td>sort lines (<code>-r</code> reverse, <code>-n</code> by number)</td></tr>
          <tr><td><code>uniq</code></td><td>drop repeated neighbouring lines (<code>-c</code> counts them), so sort first</td></tr>
          <tr><td><code>wc -l</code></td><td>count lines (<code>-w</code> words)</td></tr>
        </table>`,
      files: () => Object.assign(HOME(), { 'votes.txt': 'pizza\ntacos\npizza\nsushi\ntacos\npizza\nramen\n' }),
      tasks: [
        { prompt: 'Count how many lines in <code>log.txt</code> contain <code>ERROR</code>. Use grep and a pipe.', want: 'The terminal prints 3.', check: (sh) => ran(sh, 'wc') && out(sh).trim() === '3', answer: 'grep ERROR log.txt | wc -l' },
        { prompt: 'Print the options in <code>votes.txt</code> sorted, each only once.', want: 'pizza, ramen, sushi, tacos.', check: (sh) => out(sh) === 'pizza\nramen\nsushi\ntacos\n', answer: 'sort votes.txt | uniq' },
        { prompt: 'Show how many votes each option got, most popular first.', want: 'pizza (3) first, then tacos (2).', check: (sh) => { const l = outLines(sh).map((x) => x.trim()); return l[0] === '3 pizza' && l[1] === '2 tacos' && l.length === 4; }, answer: 'sort votes.txt | uniq -c | sort -rn' }
      ]
    },
    {
      id: 'sh-find',
      title: 'Finding files: find',
      syntax: ['find', '-name', '-type'],
      body: `
        <p><code>find</code> walks through a folder and everything inside it. <code>find . -name "*.md"</code> finds Markdown files from here down (the dot means "this folder"). <code>-type f</code> finds only files, <code>-type d</code> only folders.</p>
        <p class="tip">Quote the pattern, so the shell passes the <code>*</code> to find instead of expanding it first.</p>`,
      files: () => Object.assign(HOME(), { work: { 'README.md': '', docs: { 'guide.md': '', 'api.md': '', test: {} }, test: { 'a.test.js': '' } } }),
      tasks: [
        { prompt: 'Find every <code>.md</code> file inside <code>work</code>.', want: 'README.md, guide.md and api.md, with their paths.', check: (sh) => ran(sh, 'find') && outLines(sh).length === 3 && outLines(sh).every((l) => l.endsWith('.md')), answer: 'find work -name "*.md"' },
        { prompt: 'Find the folders called <code>test</code> anywhere in your home folder.', want: 'work/docs/test and work/test.', check: (sh) => ran(sh, 'find') && outLines(sh).length === 2 && outLines(sh).every((l) => l.endsWith('/test')), answer: 'find . -type d -name test' }
      ]
    },
    {
      id: 'sh-chain',
      title: 'Chaining commands',
      syntax: ['&&', ';', '||'],
      body: `
        <p>Run several commands on one line:</p>
        <table class="keys">
          <tr><td><code>a &amp;&amp; b</code></td><td>run b only if a worked</td></tr>
          <tr><td><code>a ; b</code></td><td>run b either way</td></tr>
          <tr><td><code>a || b</code></td><td>run b only if a failed</td></tr>
        </table>
        <p><code>&amp;&amp;</code> is the one you'll use most: <code>mkdir build &amp;&amp; cd build</code> won't try to go into a folder that couldn't be made.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'In one line, make a folder called <code>build</code> and go into it.', want: 'You\'re in ~/build, from a single command line.', check: (sh) => sh.cwd === '/home/ada/build' && sh.last.cmds.length >= 2, answer: 'mkdir build && cd build' },
        { prompt: 'In one line: go into <code>projects</code> and, if that worked, list what\'s there.', want: 'You\'re in ~/projects and see website and notes.md.', check: (sh) => sh.cwd === '/home/ada/projects' && out(sh).includes('notes.md') && sh.last.cmds.length >= 2, answer: 'cd projects && ls' }
      ]
    },
    {
      id: 'sh-together',
      title: 'Putting it together',
      syntax: [],
      body: `
        <p>A real task: you're starting a new project. Each step keeps what you did in the last one, so this is one continuous session.</p>`,
      files: HOME,
      keep: true,
      tasks: [
        { prompt: 'Make a folder <code>blog</code> with folders <code>posts</code> and <code>images</code> inside it.', want: 'blog/posts and blog/images exist.', check: (sh) => sh.isDir('~/blog/posts') && sh.isDir('~/blog/images'), answer: 'mkdir -p blog/posts blog/images' },
        { prompt: 'Go into <code>blog</code> and create <code>posts/hello.md</code> containing <code># Hello</code>.', want: 'You\'re in ~/blog and posts/hello.md says # Hello.', check: (sh) => sh.cwd === '/home/ada/blog' && sh.read('~/blog/posts/hello.md') === '# Hello\n', answer: 'cd blog\necho "# Hello" > posts/hello.md' },
        { prompt: 'Copy the beach photo from <code>~/photos</code> into the blog\'s <code>images</code> folder.', want: 'blog/images/beach.jpg exists.', check: (sh) => sh.isFile('~/blog/images/beach.jpg'), answer: 'cp ~/photos/beach.jpg images' },
        { prompt: 'Check your work: show the whole blog folder as a tree with <code>tree</code>.', want: 'A tree with posts/hello.md and images/beach.jpg.', check: (sh) => ran(sh, 'tree') && out(sh).includes('hello.md') && out(sh).includes('beach.jpg'), answer: 'tree' }
      ]
    },
    {
      id: 'sh-done',
      title: 'Cheat sheet',
      syntax: [],
      final: true,
      body: '<p>Those are the commands you\'ll reach for every day, on Mac, Linux and Windows (in WSL or Git Bash). Keep this page handy, or practise in the free terminal.</p>'
    }
  ];

  const sheet = [
    ['Where am I', [['pwd', 'Print the current folder'], ['ls  ls -la', 'List files (all, long)'], ['cd dir  cd ..  cd', 'Go into dir, up, home'], ['tree', 'Show folders as a tree']]],
    ['Files and folders', [['mkdir -p a/b', 'Make folders'], ['touch file', 'Make an empty file'], ['cp a b  cp -r dir copy', 'Copy a file, a folder'], ['mv a b', 'Move or rename'], ['rm file  rm -r dir', 'Delete (for good)']]],
    ['Reading', [['cat file', 'Print a file'], ['head -n 5 file', 'First lines'], ['tail -n 5 file', 'Last lines'], ['wc -l file', 'Count lines']]],
    ['Searching', [['grep -in text file', 'Lines containing text'], ['grep -rn text dir', 'Search a whole folder'], ['find . -name "*.md"', 'Find files by name']]],
    ['Combining', [['cmd > file', 'Save output (replace)'], ['cmd >> file', 'Save output (add)'], ['a | b', 'Send a\'s output to b'], ['sort | uniq -c', 'Count repeats'], ['a && b', 'b only if a worked'], ['*.txt  file?.md', 'Wildcards']]],
    ['Handy keys', [['Tab', 'Finish a name'], ['↑ ↓', 'Earlier commands'], ['clear', 'Clear the screen'], ['history', 'Everything you typed']]]
  ];

  /** A fresh pretend computer for a task. */
  function shellFor(lesson, task) {
    const files = (task && task.files) || lesson.files || HOME;
    return new root.OpenVim.Shell({
      files: typeof files === 'function' ? files() : files,
      extra: { etc: { hostname: 'laptop\n' }, tmp: {}, var: { log: { 'syslog': 'boot ok\n' } } },
      cwd: (task && task.cwd) || '~'
    });
  }

  root.OpenVim = Object.assign(root.OpenVim || {}, { shellLessons: lessons, shellSheet: sheet, shellHome: HOME, shellFor });
})(typeof window !== 'undefined' ? window : globalThis);
