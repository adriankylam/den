/*!
 * Command Prompt course content: lessons and the cheat sheet.
 *
 * Each task starts a fresh pretend Windows PC from `files` in folder `cwd`,
 * and is done when `check(c)` is true after a command. `answer` is one way to
 * do it, one command per line, played by tools/check-lessons.js.
 */
(function (root) {
  'use strict';

  const H = 'C:\\Users\\ada';
  const P = (rel) => H + (rel ? '\\' + rel : '');
  const ran = (c, name) => !!c.last && c.last.cmds.some((x) => x[0] === name);
  const out = (c) => (c.last ? c.last.out : '');
  const outLines = (c) => out(c).split('\n').filter(Boolean);
  const noErr = (c) => !!c.last && !c.last.err;
  const here = (c, rel) => c.cwd.toLowerCase() === P(rel).toLowerCase();

  const LOG = [
    '09:00 INFO service started', '09:01 INFO listening on port 8080', '09:05 WARN slow response', '09:07 ERROR database timeout',
    '09:08 INFO retrying', '09:09 INFO connected', '09:15 ERROR disk almost full', '09:20 INFO backup done', '09:42 error from an old module'
  ].join('\n') + '\n';

  const HOME = () => ({
    'todo.txt': 'buy milk\ncall mum\nwrite report\n',
    '!passwords.txt': 'do not keep passwords in text files!\n',
    'log.txt': LOG,
    Desktop: { 'shopping.txt': 'eggs\nbread\napples\nmilk\n' },
    Documents: {
      'report.docx': 'Quarterly report\n', 'budget.xlsx': 'rent,1200\nfood,400\n', 'notes.txt': 'Ideas\n- a game\n- a blog\n',
      Work: { 'plan.txt': 'Step 1: plan\nStep 2: build\n', 'meeting.txt': 'Monday 10am\n' }
    },
    Pictures: { 'beach.jpg': 'JPG', 'cat.jpg': 'JPG', 'cat.png': 'PNG', 'dog.jpg': 'JPG' },
    Downloads: { 'setup.exe': 'MZ', 'old.tmp': '', 'cache.tmp': '', 'song.mp3': 'ID3' }
  });

  const lessons = [
    {
      id: 'cmd-welcome',
      title: 'The Command Prompt',
      syntax: ['cd', 'ver'],
      body: `
        <p>The <strong>Command Prompt</strong> (<code>cmd.exe</code>) is Windows' classic command line. Its commands come from <strong>MS-DOS</strong>, the system PCs ran before Windows, which is why people still call them DOS commands. You'll meet it in IT support, build scripts, batch files and recovery screens. Open it on Windows by pressing <kbd>Win</kbd>+<kbd>R</kbd> and typing <code>cmd</code>.</p>
        <p>This is a pretend PC, safe to experiment with. The prompt <code>C:\\Users\\ada&gt;</code> shows the drive and the folder you're in. Type a command and press <kbd>Enter</kbd>. Commands don't care about upper or lower case: <code>DIR</code>, <code>Dir</code> and <code>dir</code> are the same.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Type <code>cd</code> on its own to print the folder you\'re in.', want: 'It prints C:\\Users\\ada.', check: (c) => ran(c, 'cd') && out(c) === P() + '\n', answer: 'cd' },
        { prompt: 'Show which version of Windows this is with <code>ver</code>.', want: 'It prints Microsoft Windows and a version number.', check: (c) => ran(c, 'ver'), answer: 'ver' },
        { prompt: 'Every command explains itself if you add <code>/?</code>. Try <code>dir /?</code>.', want: 'You see the help for dir.', check: (c) => ran(c, 'dir') && out(c).includes('Displays a list'), answer: 'dir /?' }
      ]
    },
    {
      id: 'cmd-dir',
      title: 'Listing files: dir',
      syntax: ['dir', 'dir /b', 'dir /a', 'dir /s'],
      body: `
        <p><code>dir</code> lists the files and folders in the current folder, or in any folder you name. Folders show <code>&lt;DIR&gt;</code>; files show their size.</p>
        <p>Options in cmd are called <strong>switches</strong> and start with a slash: <code>dir /b</code> shows bare names only, <code>dir /a</code> includes <strong>hidden</strong> files, <code>dir /s</code> goes through every subfolder, and <code>dir /w</code> shows a wide list.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'List what\'s in your user folder.', want: 'You see Documents, Pictures, todo.txt and more.', check: (c) => ran(c, 'dir') && out(c).includes('Documents') && out(c).includes('todo.txt'), answer: 'dir' },
        { prompt: 'List the <code>Pictures</code> folder with bare names only.', want: 'Just the four picture names.', check: (c) => ran(c, 'dir') && out(c).includes('dog.jpg') && !out(c).includes('<DIR>') && !out(c).includes('todo.txt'), answer: 'dir Pictures /b' },
        { prompt: 'There\'s a hidden file here. List all files, hidden ones included.', want: 'You see passwords.txt.', check: (c) => ran(c, 'dir') && out(c).includes('passwords.txt'), answer: 'dir /a' },
        { prompt: 'Find every file in every subfolder at once, as full paths: combine <code>/s</code> and <code>/b</code>.', want: 'A list of full paths including plan.txt.', check: (c) => ran(c, 'dir') && out(c).includes(P('Documents\\Work\\plan.txt')), answer: 'dir /s /b' }
      ]
    },
    {
      id: 'cmd-cd',
      title: 'Moving around: cd',
      syntax: ['cd folder', 'cd ..', 'cd \\', 'cd %USERPROFILE%'],
      body: `
        <p><code>cd</code> (change directory) moves you into a folder. Windows paths use <strong>backslashes</strong>: <code>cd Documents\\Work</code>.</p>
        <table class="keys"><tr><td><code>cd ..</code></td><td>up one folder (cmd also accepts <code>cd..</code>)</td></tr><tr><td><code>cd \\</code></td><td>to the top of the drive, <code>C:\\</code></td></tr><tr><td><code>cd %USERPROFILE%</code></td><td>back to your user folder</td></tr></table>
        <p>Press <kbd>Tab</kbd> to finish a folder name for you, and <kbd>↑</kbd> to bring back earlier commands.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Go into <code>Documents</code>.', want: 'The prompt shows C:\\Users\\ada\\Documents.', check: (c) => here(c, 'Documents'), answer: 'cd Documents' },
        { prompt: 'Go straight into <code>Documents\\Work</code> in one command.', want: 'You\'re in Documents\\Work.', check: (c) => here(c, 'Documents\\Work'), answer: 'cd Documents\\Work' },
        { prompt: 'You\'re deep in <code>Documents\\Work</code>. Go up one folder.', want: 'You\'re in Documents.', cwd: P('Documents\\Work'), check: (c) => here(c, 'Documents') && ran(c, 'cd'), answer: 'cd ..' },
        { prompt: 'Jump to the very top of the C: drive.', want: 'The prompt shows C:\\.', check: (c) => c.cwd === 'C:\\', answer: 'cd \\' },
        { prompt: 'You\'re in <code>C:\\Windows</code>. Get back to your user folder using the <code>%USERPROFILE%</code> variable.', want: 'You\'re home in C:\\Users\\ada.', cwd: 'C:\\Windows', check: (c) => here(c, '') && /%userprofile%/i.test(c.last.line), answer: 'cd %USERPROFILE%' }
      ]
    },
    {
      id: 'cmd-type',
      title: 'Reading files: type and more',
      syntax: ['type file', 'more file'],
      body: `
        <p><code>type</code> prints a text file. For long files, <code>more</code> shows one screen at a time (press <kbd>Space</kbd> for the next page in a real window).</p>
        <p>If a name has spaces, put it in quotes: <code>type "my notes.txt"</code>.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Print <code>todo.txt</code>.', want: 'You see the three things to do.', check: (c) => ran(c, 'type') && out(c).includes('write report'), answer: 'type todo.txt' },
        { prompt: 'Print the meeting notes in <code>Documents\\Work</code> without going there.', want: 'It says Monday 10am.', check: (c) => out(c).includes('Monday 10am') && here(c, ''), answer: 'type Documents\\Work\\meeting.txt' },
        { prompt: 'Show <code>log.txt</code> with <code>more</code>.', want: 'You see the log.', check: (c) => ran(c, 'more') && out(c).includes('backup done'), answer: 'more log.txt' }
      ]
    },
    {
      id: 'cmd-md',
      title: 'Making and removing folders',
      syntax: ['md', 'rd', 'rd /s /q'],
      body: `
        <p><code>md</code> (or <code>mkdir</code>) makes a folder, and makes any missing folders on the way: <code>md Projects\\Site\\css</code>.</p>
        <p><code>rd</code> (or <code>rmdir</code>) removes an <strong>empty</strong> folder. <code>rd /s</code> removes a folder and everything in it, and <code>/q</code> skips the "Are you sure?" question. There's no Recycle Bin here, so be careful.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Make a folder called <code>Projects</code>.', want: 'C:\\Users\\ada\\Projects exists.', check: (c) => c.isDir(P('Projects')), answer: 'md Projects' },
        { prompt: 'Make <code>Site\\css</code> and <code>Site\\js</code> in one command.', want: 'Site contains css and js.', check: (c) => c.isDir(P('Site\\css')) && c.isDir(P('Site\\js')), answer: 'md Site\\css Site\\js' },
        { prompt: 'Remove the empty <code>Old</code> folder.', want: 'Old is gone.', files: () => Object.assign(HOME(), { Old: {} }), check: (c) => !c.node(P('Old')), answer: 'rd Old' },
        { prompt: '<code>Junk</code> has files in it, so plain <code>rd</code> refuses. Remove it and everything inside, without being asked.', want: 'Junk is gone.', files: () => Object.assign(HOME(), { Junk: { 'a.txt': 'a', more: { 'b.txt': 'b' } } }), check: (c) => !c.node(P('Junk')), answer: 'rd /s /q Junk' }
      ]
    },
    {
      id: 'cmd-files',
      title: 'Creating, copying and renaming files',
      syntax: ['echo text > file', 'type nul > file', 'copy', 'ren'],
      body: `
        <p><code>echo</code> prints text, and <code>&gt;</code> sends it into a file instead of the screen: <code>echo Hello &gt; hello.txt</code>. To make an empty file, <code>type nul &gt; empty.txt</code>.</p>
        <p><code>copy a b</code> copies a file (to a new name, or into a folder). <code>ren old new</code> (or <code>rename</code>) renames a file in place.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Create <code>hello.txt</code> containing <code>Hello</code>.', want: 'hello.txt says Hello.', check: (c) => (c.read(P('hello.txt')) || '').trim() === 'Hello', answer: 'echo Hello > hello.txt' },
        { prompt: 'Make an empty file called <code>empty.txt</code>.', want: 'empty.txt exists and is empty.', check: (c) => c.read(P('empty.txt')) === '', answer: 'type nul > empty.txt' },
        { prompt: 'Make a backup: copy <code>todo.txt</code> to <code>todo-backup.txt</code>.', want: 'Both files exist with the same text.', check: (c) => c.read(P('todo-backup.txt')) === c.read(P('todo.txt')) && c.isFile(P('todo.txt')), answer: 'copy todo.txt todo-backup.txt' },
        { prompt: 'Copy <code>todo.txt</code> into the <code>Desktop</code> folder.', want: 'Desktop\\todo.txt exists.', check: (c) => c.isFile(P('Desktop\\todo.txt')), answer: 'copy todo.txt Desktop' },
        { prompt: 'Rename <code>log.txt</code> to <code>old-log.txt</code>.', want: 'Only old-log.txt is left.', check: (c) => c.isFile(P('old-log.txt')) && !c.node(P('log.txt')), answer: 'ren log.txt old-log.txt' }
      ]
    },
    {
      id: 'cmd-move-del',
      title: 'Moving and deleting files',
      syntax: ['move', 'del'],
      body: `
        <p><code>move a folder</code> moves a file into a folder. <code>move a b</code> with a new name moves and renames it, and it works on folders too.</p>
        <p><code>del</code> (or <code>erase</code>) deletes files. Deleted files <strong>don't go to the Recycle Bin</strong>: they're gone.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Move <code>todo.txt</code> into <code>Documents</code>.', want: 'todo.txt is in Documents and not here.', check: (c) => c.isFile(P('Documents\\todo.txt')) && !c.node(P('todo.txt')), answer: 'move todo.txt Documents' },
        { prompt: 'Move <code>Downloads\\song.mp3</code> into a new <code>Music</code> folder. (Make the folder first.)', want: 'Music\\song.mp3 exists.', check: (c) => c.isFile(P('Music\\song.mp3')) && !c.node(P('Downloads\\song.mp3')), answer: 'md Music\nmove Downloads\\song.mp3 Music' },
        { prompt: 'Delete <code>Downloads\\setup.exe</code>.', want: 'setup.exe is gone.', check: (c) => !c.node(P('Downloads\\setup.exe')) && c.isDir(P('Downloads')), answer: 'del Downloads\\setup.exe' }
      ]
    },
    {
      id: 'cmd-wild',
      title: 'Wildcards: * and ?',
      syntax: ['*.txt', 'cat.*', 'file?.txt'],
      body: `
        <p>A <strong>wildcard</strong> stands for many names. <code>*</code> means any characters, and <code>?</code> means exactly one. <code>*.jpg</code> is every JPG file, <code>cat.*</code> is cat with any extension, and <code>*.*</code> is everything.</p>
        <p>They work with <code>dir</code>, <code>copy</code>, <code>move</code>, <code>del</code> and <code>ren</code>. <code>ren *.txt *.bak</code> changes every .txt extension to .bak.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'List only the <code>.jpg</code> files in <code>Pictures</code>.', want: 'beach.jpg, cat.jpg and dog.jpg, but not cat.png.', check: (c) => ran(c, 'dir') && out(c).includes('dog.jpg') && !out(c).includes('cat.png'), answer: 'dir Pictures\\*.jpg' },
        { prompt: 'Delete every <code>.tmp</code> file in <code>Downloads</code> with one command.', want: 'No .tmp files are left, and song.mp3 is still there.', check: (c) => !c.node(P('Downloads\\old.tmp')) && !c.node(P('Downloads\\cache.tmp')) && c.isFile(P('Downloads\\song.mp3')), answer: 'del Downloads\\*.tmp' },
        { prompt: 'Copy every picture called <code>cat</code>, whatever its type, to the <code>Desktop</code>.', want: 'Desktop has cat.jpg and cat.png.', check: (c) => c.isFile(P('Desktop\\cat.jpg')) && c.isFile(P('Desktop\\cat.png')) && !c.node(P('Desktop\\dog.jpg')), answer: 'copy Pictures\\cat.* Desktop' },
        { prompt: 'In <code>Pictures</code>, rename every <code>.jpg</code> to <code>.jpeg</code> at once.', want: 'beach.jpeg, cat.jpeg and dog.jpeg.', cwd: P('Pictures'), check: (c) => c.isFile(P('Pictures\\dog.jpeg')) && c.isFile(P('Pictures\\beach.jpeg')) && !c.node(P('Pictures\\cat.jpg')), answer: 'ren *.jpg *.jpeg' }
      ]
    },
    {
      id: 'cmd-redirect',
      title: 'Saving output: > and >>',
      syntax: ['>', '>>', '<', '2>nul'],
      body: `
        <p>Any command's output can go into a file. <code>&gt;</code> replaces the file, and <code>&gt;&gt;</code> adds to the end of it. <code>&lt;</code> feeds a file in as the input.</p>
        <p>Error messages are a separate stream: <code>2&gt;nul</code> throws them away (<code>nul</code> is Windows' bin for output).</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Save a bare list of the <code>Pictures</code> folder into <code>pics.txt</code>.', want: 'pics.txt lists the four pictures.', check: (c) => /dog\.jpg/.test(c.read(P('pics.txt')) || '') && !/<DIR>/.test(c.read(P('pics.txt')) || ''), answer: 'dir Pictures /b > pics.txt' },
        { prompt: 'Add <code>pay bills</code> to the end of <code>todo.txt</code>, keeping what\'s there.', want: 'todo.txt has four lines, ending with pay bills.', check: (c) => /buy milk[\s\S]*pay bills\s*$/.test(c.read(P('todo.txt')) || ''), answer: 'echo pay bills >> todo.txt' },
        { prompt: 'Sort <code>Desktop\\shopping.txt</code> by feeding it into <code>sort</code> with <code>&lt;</code>.', want: 'apples, bread, eggs, milk in order.', check: (c) => ran(c, 'sort') && out(c) === 'apples\nbread\neggs\nmilk\n' && c.last.line.includes('<'), answer: 'sort < Desktop\\shopping.txt' },
        { prompt: '<code>del nothing.txt</code> complains the file doesn\'t exist. Run it again with its error thrown away.', want: 'No error is shown.', check: (c) => ran(c, 'del') && noErr(c) && /2>\s*nul/i.test(c.last.line), answer: 'del nothing.txt 2>nul' }
      ]
    },
    {
      id: 'cmd-find',
      title: 'Searching text: find and findstr',
      syntax: ['find "text" file', 'find /i /c /n', 'findstr /s /i'],
      body: `
        <p><code>find "text" file</code> prints the lines that contain the text. The text must be in quotes. <code>/i</code> ignores case, <code>/c</code> counts the lines, <code>/n</code> numbers them and <code>/v</code> shows the lines that <em>don't</em> match.</p>
        <p><code>findstr</code> is the more powerful one: no quotes needed, several words match any of them, and <code>/s</code> searches every subfolder.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Show the <code>ERROR</code> lines in <code>log.txt</code>.', want: 'The two ERROR lines.', check: (c) => ran(c, 'find') && out(c).includes('database timeout') && !out(c).includes('INFO'), answer: 'find "ERROR" log.txt' },
        { prompt: 'Some errors are in lower case. Count the error lines, ignoring case.', want: 'It counts 3.', check: (c) => ran(c, 'find') && /: 3\s*$/.test(out(c)), answer: 'find /i /c "error" log.txt' },
        { prompt: 'Which <code>.txt</code> files, anywhere under your folder, mention <code>Monday</code>? Use <code>findstr</code> with <code>/s</code>.', want: 'Documents\\Work\\meeting.txt:Monday 10am.', check: (c) => ran(c, 'findstr') && out(c).includes('meeting.txt:Monday'), answer: 'findstr /s Monday *.txt' }
      ]
    },
    {
      id: 'cmd-pipes',
      title: 'Pipes: |',
      syntax: ['a | b', '| sort', '| find', '| more'],
      body: `
        <p>The pipe <code>|</code> sends one command's output straight into another command. <code>dir /b | find "cat"</code> lists only names with cat in them. <code>type file | sort</code> prints a file in order.</p>
        <p>You can chain as many as you like: <code>type log.txt | find "INFO" | sort /r</code>.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'List the names in <code>Pictures</code> that contain <code>cat</code>, using <code>dir /b</code> and a pipe.', want: 'cat.jpg and cat.png only.', check: (c) => c.last.cmds.length >= 2 && outLines(c).length === 2 && out(c).includes('cat.png'), answer: 'dir Pictures /b | find "cat"' },
        { prompt: 'Print <code>todo.txt</code> sorted in reverse order.', want: 'write report, call mum, buy milk.', check: (c) => out(c) === 'write report\ncall mum\nbuy milk\n', answer: 'type todo.txt | sort /r' },
        { prompt: 'Count how many INFO lines the log has, with <code>type</code>, a pipe and <code>find /c</code>.', want: 'It prints 5.', check: (c) => c.last.cmds.length >= 2 && out(c).trim() === '5', answer: 'type log.txt | find /c "INFO"' }
      ]
    },
    {
      id: 'cmd-chain',
      title: 'Chaining commands and variables',
      syntax: ['a & b', 'a && b', 'a || b', 'set', '%NAME%'],
      body: `
        <table class="keys"><tr><td><code>a &amp; b</code></td><td>run a, then b</td></tr><tr><td><code>a &amp;&amp; b</code></td><td>run b only if a worked</td></tr><tr><td><code>a || b</code></td><td>run b only if a failed</td></tr></table>
        <p><strong>Environment variables</strong> hold settings. <code>set</code> lists them, <code>set NAME=value</code> makes one (no spaces around the <code>=</code>), and <code>%NAME%</code> puts its value into a command. Built-in ones include <code>%USERNAME%</code>, <code>%USERPROFILE%</code> and <code>%CD%</code>.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'In one line, make a folder <code>Build</code> and go into it only if that worked.', want: 'You\'re in Build, from one command line.', check: (c) => here(c, 'Build') && c.last.cmds.length >= 2, answer: 'md Build && cd Build' },
        { prompt: 'Try to go into a folder called <code>Nope</code>, and if that fails, print <code>no such folder</code>.', want: 'It prints no such folder.', check: (c) => out(c).includes('no such folder') && /\|\|/.test(c.last.line), answer: 'cd Nope || echo no such folder', expectErr: true },
        { prompt: 'Make a variable <code>GREETING</code> set to <code>Hello</code>.', want: 'set shows GREETING=Hello.', check: (c) => c.env.GREETING === 'Hello' || Object.keys(c.env).some((k) => k.toLowerCase() === 'greeting' && c.env[k] === 'Hello'), answer: 'set GREETING=Hello' },
        { prompt: 'Print <code>Hi ada</code> using the built-in <code>%USERNAME%</code> variable.', want: 'It prints Hi ada.', check: (c) => out(c).trim() === 'Hi ada' && /%username%/i.test(c.last.line), answer: 'echo Hi %USERNAME%' }
      ]
    },
    {
      id: 'cmd-tree',
      title: 'Seeing the big picture: tree and attrib',
      syntax: ['tree', 'tree /f', 'attrib +h'],
      body: `
        <p><code>tree</code> draws the folders under the current one, and <code>tree /f</code> adds the files.</p>
        <p><code>attrib</code> shows and changes file <strong>attributes</strong>. <code>attrib +h file</code> hides a file (it disappears from <code>dir</code> but <code>dir /a</code> still shows it), and <code>attrib -h</code> unhides it.</p>`,
      files: HOME,
      tasks: [
        { prompt: 'Draw the folders and files under <code>Documents</code>.', want: 'A tree showing Work and plan.txt.', check: (c) => ran(c, 'tree') && out(c).includes('plan.txt') && out(c).includes('Work'), answer: 'tree Documents /f' },
        { prompt: 'Hide <code>todo.txt</code>.', want: 'todo.txt has the hidden attribute.', check: (c) => c.hidden(P('todo.txt')), answer: 'attrib +h todo.txt' },
        { prompt: 'Unhide <code>passwords.txt</code>, which is hidden.', want: 'passwords.txt shows up in dir again.', check: (c) => c.isFile(P('passwords.txt')) && !c.hidden(P('passwords.txt')), answer: 'attrib -h passwords.txt' }
      ]
    },
    {
      id: 'cmd-unix',
      title: 'Command Prompt and the Unix shell',
      syntax: [],
      body: `
        <p>Mac, Linux and Windows' newer shells use different names for the same ideas. If you know one set, here's the other:</p>
        <table class="keys">
          <tr><td><code>dir</code></td><td><code>ls</code></td></tr><tr><td><code>cd</code> (alone)</td><td><code>pwd</code></td></tr><tr><td><code>type</code></td><td><code>cat</code></td></tr><tr><td><code>copy</code> / <code>move</code> / <code>ren</code></td><td><code>cp</code> / <code>mv</code></td></tr><tr><td><code>del</code> / <code>rd /s</code></td><td><code>rm</code> / <code>rm -r</code></td></tr><tr><td><code>md</code></td><td><code>mkdir -p</code></td></tr><tr><td><code>find</code> / <code>findstr</code></td><td><code>grep</code></td></tr><tr><td><code>cls</code></td><td><code>clear</code></td></tr><tr><td><code>%NAME%</code></td><td><code>$NAME</code></td></tr><tr><td><code>\\</code> and <code>/x</code> switches</td><td><code>/</code> and <code>-x</code> options</td></tr>
        </table>
        <p>PowerShell, Windows' modern shell, understands most of both: <code>dir</code>, <code>ls</code>, <code>cd</code> and <code>cls</code> all work there.</p>`,
      files: HOME,
      keep: true,
      tasks: [
        { prompt: 'Put it together. Make a folder <code>Blog</code> and, in the same line, go into it.', want: 'You\'re in Blog.', check: (c) => here(c, 'Blog'), answer: 'md Blog && cd Blog' },
        { prompt: 'Create <code>post.txt</code> containing <code>My first post</code>, then copy the beach photo from <code>%USERPROFILE%\\Pictures</code> into this folder.', want: 'Blog has post.txt and beach.jpg.', check: (c) => /My first post/.test(c.read(P('Blog\\post.txt')) || '') && c.isFile(P('Blog\\beach.jpg')), answer: 'echo My first post > post.txt\ncopy %USERPROFILE%\\Pictures\\beach.jpg .' },
        { prompt: 'Check your work with <code>tree /f</code>, then clear the screen with <code>cls</code> if you like.', want: 'A tree showing post.txt and beach.jpg.', check: (c) => ran(c, 'tree') && out(c).includes('post.txt') && out(c).includes('beach.jpg'), answer: 'tree /f' }
      ]
    },
    {
      id: 'cmd-done',
      title: 'Cheat sheet',
      syntax: [],
      final: true,
      body: '<p>Those are the Command Prompt commands you\'ll use most, unchanged since the DOS days. Keep this page handy, or practise in the free prompt.</p>'
    }
  ];

  const sheet = [
    ['Where am I', [['cd', 'Print the current folder'], ['dir  dir /b  dir /a  dir /s', 'List (bare, hidden too, all subfolders)'], ['cd folder  cd ..  cd \\', 'Go into, up, to the top of the drive'], ['tree  tree /f', 'Folders as a tree (with files)']]],
    ['Files and folders', [['md a\\b', 'Make folders'], ['rd dir  rd /s /q dir', 'Remove an empty folder, or everything'], ['echo text > file', 'Write a file'], ['type nul > file', 'Make an empty file'], ['copy a b', 'Copy a file'], ['move a b', 'Move or rename'], ['ren old new', 'Rename'], ['del file', 'Delete (for good)'], ['attrib +h file', 'Hide a file (-h unhides)']]],
    ['Reading and searching', [['type file', 'Print a file'], ['more file', 'One screen at a time'], ['find /i "text" file', 'Lines containing text'], ['find /c "text" file', 'Count them'], ['findstr /s /i word *.txt', 'Search every subfolder'], ['sort  sort /r', 'Sort lines (reversed)'], ['fc a b', 'Compare two files']]],
    ['Combining', [['cmd > file  cmd >> file', 'Save output (replace, add)'], ['cmd < file', 'Use a file as input'], ['cmd 2>nul', 'Hide errors'], ['a | b', 'Send a\'s output to b'], ['a & b  a && b  a || b', 'Then, if it worked, if it failed'], ['*.txt  file?.doc', 'Wildcards']]],
    ['Settings and help', [['set  set NAME=value', 'List or set variables'], ['%NAME%  %USERPROFILE%', 'Use a variable'], ['command /?', 'Help for a command'], ['help', 'List the commands'], ['cls', 'Clear the screen'], ['ver  whoami  hostname', 'Windows version, user, PC name']]],
    ['Handy keys', [['Tab', 'Finish a name'], ['↑ ↓', 'Earlier commands'], ['F7', 'Pick from the command history (in a real window)'], ['Ctrl+C', 'Stop a running command']]]
  ];

  /** A fresh pretend PC for a task. */
  function cmdFor(lesson, task) {
    const files = (task && task.files) || lesson.files || HOME;
    return new root.OpenVim.Cmd({ files: typeof files === 'function' ? files() : files, cwd: (task && task.cwd) || H });
  }

  root.OpenVim = Object.assign(root.OpenVim || {}, { cmdLessons: lessons, cmdSheet: sheet, cmdFor });
})(typeof window !== 'undefined' ? window : globalThis);
