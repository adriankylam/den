/*!
 * Git course content: lessons and the cheat sheet.
 *
 * Each task gets a fresh pretend computer with a project in ~/project, set up
 * by running `setup` commands there (the lesson's, or the task's own), then an
 * optional `prepare(repo, sh)`. A task is done when `check(repo, sh)` is true.
 * `answer` is one way to do it, one command per line, played by
 * tools/check-lessons.js. Lessons with `keep` carry one project through.
 */
(function (root) {
  'use strict';

  const ran = (sh, sub) => !!sh.last && sh.last.cmds.some((c) => c[0] === 'git' && c[1] === sub);
  const out = (sh) => (sh.last ? sh.last.out : '');
  const count = (repo) => (repo && repo.headId() ? repo.ancestors(repo.headId()).size : 0);
  const head = (repo) => repo && repo.headId() && repo.commits[repo.headId()];
  const clean = (repo) => { const c = repo.changes(); return !c.staged.length && !c.unstaged.length; };

  const FILES = () => ({
    project: {
      'index.html': '<h1>My site</h1>\n',
      'style.css': 'h1 { color: teal; }\n',
      'README.md': '# My site\n'
    }
  });
  const BASE = ['git add .', 'git commit -m "First version"'];

  const lessons = [
    {
      id: 'git-intro',
      title: 'What Git is',
      syntax: ['git init', 'git status'],
      body: `
        <p><strong>Git</strong> keeps the history of a project. Each time you reach a good point you save a <strong>commit</strong>: a snapshot of every file, with a message saying what changed. You can look back, undo mistakes, try ideas on separate <strong>branches</strong>, and share work with others through sites like GitHub.</p>
        <p>This is a pretend computer with a small website in <code>~/project</code>. The usual shell commands work (<code>ls</code>, <code>cat</code>, <code>echo</code>), plus <code>git</code>. The graph on the right shows your commits as you make them.</p>
        <p><code>git init</code> turns a folder into a Git repository (a "repo"). <code>git status</code> tells you what Git sees: you'll run it constantly.</p>`,
      setup: null,
      tasks: [
        { prompt: 'Turn <code>~/project</code> into a Git repository.', want: 'Git says "Initialized empty Git repository".', check: (repo) => !!repo, answer: 'git init' },
        { prompt: 'Ask Git what it sees with <code>git status</code>.', setup: [], want: 'Git lists your three files as untracked.', check: (repo, sh) => ran(sh, 'status'), answer: 'git status' }
      ]
    },
    {
      id: 'git-stage',
      title: 'Staging changes',
      syntax: ['git add file', 'git add .'],
      body: `
        <p>Committing is two steps. First you <strong>stage</strong> the changes you want with <code>git add</code>, then you commit everything staged. The staging area lets you choose exactly what goes into each commit.</p>
        <table class="keys">
          <tr><td><code>git add index.html</code></td><td>stage one file</td></tr>
          <tr><td><code>git add .</code></td><td>stage everything in this folder</td></tr>
        </table>
        <p>Run <code>git status</code> after adding to see files move to "Changes to be committed".</p>`,
      setup: [],
      tasks: [
        { prompt: 'Stage only <code>index.html</code>.', want: 'index.html is staged; the other two files aren\'t.', check: (repo) => Object.keys(repo.index).join() === 'index.html', answer: 'git add index.html' },
        { prompt: 'Now stage everything.', want: 'All three files are staged.', check: (repo) => Object.keys(repo.index).length === 3, answer: 'git add .' }
      ]
    },
    {
      id: 'git-commit',
      title: 'Your first commit',
      syntax: ['git commit -m'],
      body: `
        <p><code>git commit -m "message"</code> saves everything staged as a new commit. The message should say what the change does, in a few words: <em>Add contact page</em>, <em>Fix typo in footer</em>.</p>
        <p class="tip">Good messages are a gift to your future self. "stuff" and "fix" are not good messages.</p>`,
      setup: ['git add .'],
      tasks: [
        { prompt: 'Everything is staged. Commit it with the message <em>First version</em>.', want: 'One commit in the graph.', check: (repo) => count(repo) === 1 && head(repo).msg === 'First version', answer: 'git commit -m "First version"' },
        { prompt: 'Run <code>git status</code> again. What does it say now?', setup: BASE, want: 'Git says the working tree is clean.', check: (repo, sh) => ran(sh, 'status') && out(sh).includes('working tree clean'), answer: 'git status' }
      ]
    },
    {
      id: 'git-cycle',
      title: 'Change, add, commit',
      syntax: ['git add', 'git commit', 'git commit -am'],
      body: `
        <p>Day to day, Git is a loop: change some files, <code>git add</code> them, <code>git commit</code>. Repeat.</p>
        <p>For files Git already tracks, <code>git commit -am "message"</code> stages every change and commits in one go. New files still need <code>git add</code> first.</p>`,
      setup: BASE,
      tasks: [
        { prompt: 'Add a line <code>Made with care.</code> to the end of <code>README.md</code>, then stage and commit it.', want: 'Two commits, and a clean working tree.', check: (repo) => count(repo) === 2 && repo.commits[repo.headId()].tree['README.md'].includes('Made with care.') && clean(repo), answer: 'echo "Made with care." >> README.md\ngit add README.md\ngit commit -m "Add tagline"' },
        { prompt: 'Change <code>style.css</code> to make headings <code>red</code>, and commit it with one <code>git commit -am</code>.', want: 'A new commit where style.css says red.', check: (repo) => count(repo) === 2 && /red/.test(head(repo).tree['style.css']) && clean(repo), answer: 'echo "h1 { color: red; }" > style.css\ngit commit -am "Make headings red"' },
        { prompt: 'Create a new file <code>about.html</code> with any content, and commit it.', want: 'A new commit that adds about.html.', check: (repo) => count(repo) === 2 && 'about.html' in head(repo).tree, answer: 'echo "<h1>About</h1>" > about.html\ngit add about.html\ngit commit -m "Add about page"' }
      ]
    },
    {
      id: 'git-log',
      title: 'Looking at history',
      syntax: ['git log', '--oneline', 'git show'],
      body: `
        <p><code>git log</code> lists commits, newest first, with their author and message. <code>git log --oneline</code> gives one short line each. Every commit has an id (a hash) like <code>3f2a91b</code>; the first few characters are enough to name it.</p>
        <p><code>git show</code> shows the latest commit and exactly what it changed. Give it an id to see another one.</p>`,
      setup: BASE.concat(['echo "<p>Hi</p>" >> index.html', 'git commit -am "Add greeting"', 'echo "p { margin: 0; }" >> style.css', 'git commit -am "Tidy paragraph spacing"']),
      tasks: [
        { prompt: 'Show the history, one line per commit.', want: 'Three lines, newest first.', check: (repo, sh) => ran(sh, 'log') && out(sh).trim().split('\n').length === 3, answer: 'git log --oneline' },
        { prompt: 'Show what the latest commit changed.', want: 'The diff adding the paragraph rule to style.css.', check: (repo, sh) => ran(sh, 'show') && out(sh).includes('+p { margin: 0; }'), answer: 'git show' }
      ]
    },
    {
      id: 'git-diff',
      title: 'Seeing changes: diff',
      syntax: ['git diff', 'git diff --staged'],
      body: `
        <p><code>git diff</code> shows changes you haven't staged yet: lines starting with <code>-</code> were removed, <code>+</code> were added. <code>git diff --staged</code> shows what's staged, which is what your next commit will contain.</p>
        <p class="tip">Glancing at <code>git diff --staged</code> before committing catches a lot of accidents.</p>`,
      setup: BASE.concat(['echo "<h1>My new site</h1>" > index.html']),
      tasks: [
        { prompt: 'Someone changed <code>index.html</code>. See what changed.', want: 'A diff with the old heading removed and the new one added.', check: (repo, sh) => ran(sh, 'diff') && out(sh).includes('+<h1>My new site</h1>'), answer: 'git diff' },
        { prompt: 'Stage the change, then see what\'s staged.', want: 'The same diff, shown by git diff --staged.', check: (repo, sh) => ran(sh, 'diff') && sh.last.cmds.some((c) => c.includes('--staged') || c.includes('--cached')) && out(sh).includes('+<h1>'), answer: 'git add index.html\ngit diff --staged' }
      ]
    },
    {
      id: 'git-restore',
      title: 'Undoing changes before a commit',
      syntax: ['git restore', 'git restore --staged'],
      body: `
        <p>Changed a file and regret it? <code>git restore file</code> puts it back as it was in the last commit. Careful: the changes are gone.</p>
        <p>Staged something by mistake? <code>git restore --staged file</code> unstages it, keeping your changes in the file.</p>`,
      setup: BASE,
      tasks: [
        { prompt: 'Oops: <code>index.html</code> got overwritten. Throw away the change.', prepare: (repo, sh) => { sh.run("echo 'oops' > index.html"); }, want: 'index.html is back to "My site", and the tree is clean.', check: (repo, sh) => sh.read('~/project/index.html') === '<h1>My site</h1>\n' && clean(repo), answer: 'git restore index.html' },
        { prompt: '<code>style.css</code> is staged, but it isn\'t ready. Unstage it and keep the change.', prepare: (repo, sh) => { sh.run("echo 'h1 { color: plum; }' > style.css"); sh.run('git add style.css'); }, want: 'style.css still says plum, but nothing is staged.', check: (repo, sh) => !repo.changes().staged.length && /plum/.test(sh.read('~/project/style.css')), answer: 'git restore --staged style.css' }
      ]
    },
    {
      id: 'git-branch',
      title: 'Branches',
      syntax: ['git branch', 'git switch', 'git switch -c'],
      body: `
        <p>A <strong>branch</strong> is a separate line of work. You can try an idea on a branch without touching <code>main</code>, then merge it in when it's ready, or throw it away.</p>
        <table class="keys">
          <tr><td><code>git branch</code></td><td>list branches (the current one has a *)</td></tr>
          <tr><td><code>git branch name</code></td><td>create a branch here</td></tr>
          <tr><td><code>git switch name</code></td><td>move to a branch</td></tr>
          <tr><td><code>git switch -c name</code></td><td>create and move in one go</td></tr>
        </table>
        <p class="tip">You'll also see <code>git checkout name</code> and <code>git checkout -b name</code>, the older way to do the same.</p>`,
      setup: BASE,
      tasks: [
        { prompt: 'Create a branch called <code>dark-mode</code>.', want: 'dark-mode appears in the graph.', check: (repo) => 'dark-mode' in repo.branches, answer: 'git branch dark-mode' },
        { prompt: 'Switch to the <code>dark-mode</code> branch.', setup: BASE.concat(['git branch dark-mode']), want: 'HEAD points at dark-mode.', check: (repo) => repo.head.branch === 'dark-mode', answer: 'git switch dark-mode' },
        { prompt: 'In one command, create a branch <code>fix-typo</code> and switch to it.', want: 'You\'re on fix-typo.', check: (repo, sh) => repo.head.branch === 'fix-typo' && sh.last.cmds.length === 1, answer: 'git switch -c fix-typo' },
        { prompt: 'On a new branch <code>contact</code>, add a file <code>contact.html</code> and commit it. Watch the graph.', want: 'contact is one commit ahead of main.', check: (repo) => repo.head.branch === 'contact' && 'contact.html' in (head(repo).tree) && count(repo) === 2, answer: 'git switch -c contact\necho "<h1>Contact</h1>" > contact.html\ngit add .\ngit commit -m "Add contact page"' }
      ]
    },
    {
      id: 'git-merge',
      title: 'Merging',
      syntax: ['git merge', 'git branch -d'],
      body: `
        <p>To bring a branch's work into <code>main</code>, switch to <code>main</code> and run <code>git merge branch</code>.</p>
        <p>If <code>main</code> hasn't moved since the branch started, Git just slides <code>main</code> forward: a <strong>fast-forward</strong>. If both have new commits, Git makes a <strong>merge commit</strong> with two parents, joining the lines in the graph.</p>
        <p>After merging, delete the branch with <code>git branch -d name</code>. The commits stay.</p>`,
      setup: BASE.concat(['git switch -c contact', 'echo "<h1>Contact</h1>" > contact.html', 'git add .', 'git commit -m "Add contact page"', 'git switch main']),
      tasks: [
        { prompt: 'You\'re on <code>main</code>. Merge the <code>contact</code> branch into it.', want: 'main moves forward to the contact commit (a fast-forward).', check: (repo) => repo.branches.main === repo.branches.contact && repo.head.branch === 'main', answer: 'git merge contact' },
        { prompt: 'The branch is merged. Delete <code>contact</code>.', setup: BASE.concat(['git switch -c contact', 'echo "<h1>Contact</h1>" > contact.html', 'git add .', 'git commit -m "Add contact page"', 'git switch main', 'git merge contact']), want: 'Only main is left.', check: (repo) => !('contact' in repo.branches) && count(repo) === 2, answer: 'git branch -d contact' },
        { prompt: 'Both <code>main</code> and <code>blog</code> have moved on. Merge <code>blog</code> into <code>main</code>.', setup: BASE.concat(['git switch -c blog', 'echo "<h1>Blog</h1>" > blog.html', 'git add .', 'git commit -m "Add blog"', 'git switch main', 'echo "h1 { font-size: 3rem; }" >> style.css', 'git commit -am "Bigger headings"']), want: 'A merge commit with two parents on main.', check: (repo) => repo.head.branch === 'main' && head(repo).parents.length === 2, answer: 'git merge blog' }
      ]
    },
    {
      id: 'git-conflict',
      title: 'Merge conflicts',
      syntax: ['<<<<<<<', '=======', '>>>>>>>'],
      body: `
        <p>When both branches changed the <strong>same lines</strong>, Git can't choose, so it stops with a <strong>conflict</strong> and marks the spot in the file:</p>
        <pre class="md-sample">&lt;&lt;&lt;&lt;&lt;&lt;&lt; HEAD\nh1 { color: navy; }\n=======\nh1 { color: orange; }\n&gt;&gt;&gt;&gt;&gt;&gt;&gt; theme</pre>
        <p>To resolve it, edit the file to what it should be (remove the markers), then <code>git add</code> it and <code>git commit</code>. Or back out with <code>git merge --abort</code>.</p>
        <p>The tasks in this lesson follow on from each other.</p>`,
      setup: BASE.concat(['git switch -c theme', 'echo "h1 { color: orange; }" > style.css', 'git commit -am "Orange headings"', 'git switch main', 'echo "h1 { color: navy; }" > style.css', 'git commit -am "Navy headings"']),
      keep: true,
      tasks: [
        { prompt: 'Merge <code>theme</code> into <code>main</code>. It will conflict.', want: 'Git reports a conflict in style.css.', check: (repo) => !!repo.merging, answer: 'git merge theme' },
        { prompt: 'Look at the conflict with <code>cat style.css</code>.', want: 'You see both versions between the markers.', check: (repo, sh) => !!repo.merging && out(sh).includes('<<<<<<<'), answer: 'cat style.css' },
        { prompt: 'Resolve it: make <code>style.css</code> say <code>h1 { color: orange; }</code>, stage it and commit the merge.', want: 'A merge commit with two parents; style.css says orange.', check: (repo, sh) => !repo.merging && head(repo).parents.length === 2 && sh.read('~/project/style.css') === 'h1 { color: orange; }\n', answer: 'echo "h1 { color: orange; }" > style.css\ngit add style.css\ngit commit -m "Merge theme"' }
      ]
    },
    {
      id: 'git-ignore',
      title: 'Ignoring files',
      syntax: ['.gitignore'],
      body: `
        <p>Some files should never be committed: passwords and keys, downloaded packages, build output. List them in a file called <code>.gitignore</code> and Git acts as if they aren't there.</p>
        <pre class="md-sample">.env\nnode_modules/\n*.log</pre>
        <p>Each line is a name or a wildcard pattern; a trailing <code>/</code> means a folder. Commit the <code>.gitignore</code> itself so everyone shares it.</p>`,
      setup: BASE,
      prepare: (repo, sh) => { sh.run("echo 'API_KEY=secret' > .env"); sh.run('mkdir -p node_modules/lib'); sh.run("echo '// lots of code' > node_modules/lib/index.js"); sh.run("echo 'debug' > debug.log"); },
      keep: true,
      tasks: [
        { prompt: 'Run <code>git status</code>: Git wants to track a secret, a package folder and a log. Create a <code>.gitignore</code> that ignores <code>.env</code>, <code>node_modules/</code> and every <code>.log</code> file.', want: 'git status shows only .gitignore as untracked.', check: (repo) => repo.changes().untracked.join() === '.gitignore', answer: 'echo ".env" > .gitignore\necho "node_modules/" >> .gitignore\necho "*.log" >> .gitignore' },
        { prompt: 'Commit the <code>.gitignore</code>.', want: 'A commit containing .gitignore and no secrets.', check: (repo) => count(repo) === 2 && '.gitignore' in head(repo).tree && !('.env' in head(repo).tree), answer: 'git add .\ngit commit -m "Ignore secrets, packages and logs"' }
      ]
    },
    {
      id: 'git-undo',
      title: 'Undoing commits',
      syntax: ['git revert', 'git reset'],
      body: `
        <p><code>git revert id</code> makes a <strong>new</strong> commit that undoes an old one. History stays intact, so it's the safe choice for anything already shared.</p>
        <p><code>git reset</code> moves your branch back, as if later commits never happened. <code>git reset --soft HEAD~1</code> undoes the last commit but keeps its changes staged, which is handy for fixing a commit you just made. <code>--hard</code> also throws the changes away.</p>
        <p class="tip"><code>HEAD</code> means the current commit; <code>HEAD~1</code> the one before it, <code>HEAD~2</code> two back.</p>`,
      setup: BASE.concat(['echo "h1 { color: hotpink; }" > style.css', 'git commit -am "Make headings hot pink"']),
      tasks: [
        { prompt: 'The hot pink commit was a mistake, and it\'s already shared. Undo it safely with a new commit.', want: 'A "Revert" commit; style.css is teal again.', check: (repo, sh) => /^Revert/.test(head(repo).msg) && /teal/.test(sh.read('~/project/style.css')), answer: 'git revert HEAD' },
        { prompt: 'You haven\'t shared the hot pink commit yet. Undo the commit but keep the change staged.', want: 'One commit left, and the hot pink change is staged.', check: (repo) => count(repo) === 1 && /hotpink/.test(repo.index['style.css'] || ''), answer: 'git reset --soft HEAD~1' }
      ]
    },
    {
      id: 'git-stash',
      title: 'Stashing work for later',
      syntax: ['git stash', 'git stash pop'],
      body: `
        <p>Halfway through something and need to switch tasks? <code>git stash</code> puts your uncommitted changes aside and leaves a clean tree. <code>git stash pop</code> brings them back.</p>
        <p>The tasks in this lesson follow on from each other.</p>`,
      setup: BASE.concat(['git branch hotfix']),
      prepare: (repo, sh) => { sh.run("echo '<p>Work in progress</p>' >> index.html"); },
      keep: true,
      tasks: [
        { prompt: 'You have unfinished changes. Stash them.', want: 'A clean working tree, with one stash saved.', check: (repo) => clean(repo) && repo.stash.length === 1, answer: 'git stash' },
        { prompt: 'Switch to <code>hotfix</code>, then back to <code>main</code>.', want: 'You\'re on main again.', check: (repo, sh) => repo.head.branch === 'main' && sh.history.some((h) => /(switch|checkout) hotfix/.test(h)), answer: 'git switch hotfix\ngit switch main' },
        { prompt: 'Bring your stashed changes back.', want: 'index.html has your work in progress again, and the stash is empty.', check: (repo, sh) => !repo.stash.length && /Work in progress/.test(sh.read('~/project/index.html')), answer: 'git stash pop' }
      ]
    },
    {
      id: 'git-remote',
      title: 'Pushing and pulling',
      syntax: ['git push', 'git pull', 'origin'],
      body: `
        <p>A <strong>remote</strong> is a copy of the repo somewhere else, usually GitHub. It's called <code>origin</code> by convention. <code>git push</code> sends your commits there; <code>git pull</code> fetches other people's commits and merges them in.</p>
        <p>The first push of a branch sets where it goes: <code>git push -u origin main</code>. After that, plain <code>git push</code> and <code>git pull</code> work.</p>
        <p>If someone pushed before you, Git rejects your push. Pull first, then push again.</p>`,
      setup: BASE.concat(['git remote add origin https://github.com/ada/my-site.git']),
      tasks: [
        { prompt: 'Push <code>main</code> to <code>origin</code> for the first time, setting it as the upstream.', want: 'origin/main appears in the graph next to main.', check: (repo) => repo.remote && repo.remote.branches.main === repo.branches.main && repo.upstream.main, answer: 'git push -u origin main' },
        { prompt: 'Your teammate Grace pushed a commit. Get it with <code>git pull</code>.', prepare: (repo, sh) => { sh.run('git push -u origin main'); addTeammate(repo); }, want: 'Grace\'s commit is on your main.', check: (repo) => repo.history([repo.headId()]).some((c) => c.author.startsWith('Grace')), answer: 'git pull' },
        { prompt: 'Commit a change to <code>README.md</code> and push it. Grace has pushed again, so you\'ll need to pull in between.', prepare: (repo, sh) => { sh.run('git push -u origin main'); addTeammate(repo); }, want: 'origin/main has both your commit and Grace\'s.', check: (repo) => { const r = repo.remote.branches.main; const h = repo.history([r]); return h.some((c) => c.author.startsWith('Grace')) && h.some((c) => c.author.startsWith('Ada') && 'README.md' in c.tree && c.tree['README.md'] !== '# My site\n'); }, answer: 'echo "Built by Ada" >> README.md\ngit commit -am "Credit"\ngit pull\ngit push' }
      ]
    },
    {
      id: 'git-done',
      title: 'Cheat sheet',
      syntax: [],
      final: true,
      body: '<p>That\'s the Git you\'ll use every day. Real Git has far more, but these commands cover almost everything. Practise freely in the sandbox.</p>'
    }
  ];

  /** Grace's commit, waiting on the remote until the next fetch or push. */
  function addTeammate(repo) {
    repo.remote.pending = repo.remote.pending || [];
    repo.remote.pending.push((r) => {
      const parent = r.remote.branches.main;
      const tree = Object.assign({}, r.commits[parent].tree, { 'footer.html': '<footer>Made by Ada and Grace</footer>\n' });
      const id = r.makeCommit('Add footer', [parent], tree, 'Grace <grace@example.com>');
      r.remote.branches.main = id;
    });
  }

  const sheet = [
    ['Start', [['git init', 'Make this folder a repo'], ['git status', 'What changed, what\'s staged'], ['git clone url', 'Copy a remote repo']]],
    ['Save', [['git add file  git add .', 'Stage changes'], ['git commit -m "msg"', 'Commit what\'s staged'], ['git commit -am "msg"', 'Stage tracked changes and commit']]],
    ['Look', [['git log --oneline --all', 'History'], ['git show id', 'One commit and its changes'], ['git diff', 'Unstaged changes'], ['git diff --staged', 'What will be committed']]],
    ['Branches', [['git switch -c name', 'New branch, and go there'], ['git switch name', 'Go to a branch'], ['git merge name', 'Bring a branch in'], ['git branch -d name', 'Delete a merged branch']]],
    ['Undo', [['git restore file', 'Discard changes to a file'], ['git restore --staged file', 'Unstage'], ['git revert id', 'New commit undoing an old one'], ['git reset --soft HEAD~1', 'Undo the last commit, keep changes'], ['git stash  git stash pop', 'Put changes aside, bring back']]],
    ['Share', [['git push -u origin main', 'First push of a branch'], ['git push', 'Send commits'], ['git pull', 'Get and merge others\' commits']]]
  ];

  /** A fresh pretend computer for a task: ~/project set up and ready. */
  function gitFor(lesson, task) {
    const { Shell, Git } = root.OpenVim;
    const files = FILES();
    const sh = new Shell({ files, extra: { tmp: {} }, cwd: '~/project' });
    const steps = task && task.setup !== undefined ? task.setup : lesson.setup;
    let repo = null;
    if (steps) repo = Git.setupRepo(sh, '~/project', steps);
    const prepare = (task && task.prepare) || lesson.prepare;
    if (prepare && repo) { prepare(repo, sh); sh.history = []; sh.last = null; }
    return sh;
  }

  root.OpenVim = Object.assign(root.OpenVim || {}, { gitLessons: lessons, gitSheet: sheet, gitFor });
})(typeof window !== 'undefined' ? window : globalThis);
