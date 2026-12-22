// Signed-in pages: the editor and the forms for books, chapters, shelves, sorting, moving,
// the recycle bin and imports. Forms are sent by assets/manage.js as JSON to /api/edit/*.
import { esc } from './html.js';
import { icon } from './icons.js';
import { SYMBOLS, COLORS } from './covers.js';
import { when, cover } from './render.js';

const tagRows = (tags) => `<div class="tag-rows" data-tags>${[...(tags || []), { name: '', value: '' }].map((t) => `<div class="tag-row"><input name="tag_name" value="${esc(t.name)}" placeholder="Tag" aria-label="Tag name" list="tag-names"><input name="tag_value" value="${esc(t.value)}" placeholder="Value (optional)" aria-label="Tag value"><button type="button" class="icon-btn" data-tag-remove aria-label="Remove tag">${icon('x')}</button></div>`).join('')}</div><button type="button" class="btn small" data-tag-add>${icon('plus')}<span>Add a tag</span></button>`;
const field = (label, input, hint = '') => `<label class="field"><span>${label}</span>${input}${hint ? `<small>${hint}</small>` : ''}</label>`;
const buttons = (cancel, label = 'Save', extra = '') => `<div class="row-end">${extra}<a class="btn" href="${esc(cancel)}">Cancel</a><button class="btn primary" type="submit">${icon('check')}<span>${label}</span></button></div>`;

export function bookFormView({ book, shelves, onShelves = [], templates = [], tags = [], shelfPick }) {
  const b = book || { name: '', description: '', visibility: 'private', cover: { symbol: 'book', color: COLORS[Math.floor(Math.random() * COLORS.length)] } };
  const cov = b.cover || { symbol: 'book', color: COLORS[0] };
  return `<section class="page-head"><p class="eyebrow">${book ? 'Edit book' : 'New book'}</p><h1>${book ? esc(b.name) : 'New book'}</h1></section>
  <form class="card form" data-api="${book ? `PUT /api/edit/books/${b.id}` : 'POST /api/edit/books'}" data-go="book">
    ${field('Name', `<input name="name" required maxlength="120" value="${esc(b.name)}" autofocus>`)}
    ${field('Description', `<textarea name="description" rows="3" maxlength="4000">${esc(b.description)}</textarea>`, 'A line or two, shown on the book card.')}
    <fieldset class="field"><legend>Who can read it</legend>
      <label class="check"><input type="radio" name="visibility" value="private"${b.visibility !== 'public' ? ' checked' : ''}> ${icon('lock')} Private: only you, when signed in</label>
      <label class="check"><input type="radio" name="visibility" value="public"${b.visibility === 'public' ? ' checked' : ''}> ${icon('globe')} Public: anyone with the link, and search engines</label></fieldset>
    <fieldset class="field cover-pick"><legend>Cover</legend>
      <div class="cover-preview" data-cover-preview>${cover(cov, 'pv', '')}</div>
      <div><div class="swatches">${COLORS.map((c) => `<label class="swatch"><svg viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="13" fill="${c}"/></svg><input type="radio" name="cover_color" value="${c}"${c.toLowerCase() === String(cov.color).toLowerCase() ? ' checked' : ''} aria-label="Colour ${c}"></label>`).join('')}</div>
      <div class="symbol-pick" data-symbols data-current="${esc(SYMBOLS[cov.symbol] ? cov.symbol : 'book')}"${book ? '' : ' data-auto'}>
        <div class="symbol-tools"><input type="search" placeholder="Find a symbol: car, money, garden…" aria-label="Find a symbol" data-symbol-search><button type="button" class="btn small" data-suggest>${icon('sparkle')}<span>Suggest</span></button></div>
        <p class="muted small" data-suggest-note>${book ? '' : 'Scout picks a cover from the name as you type, until you choose one yourself.'}</p>
        <input type="hidden" name="cover_symbol" value="${esc(cov.symbol)}" data-symbol-value><div class="symbols" data-symbol-grid></div></div></div></fieldset>
    ${shelves.length ? `<fieldset class="field"><legend>Shelves</legend><div class="checks">${shelves.map((s) => `<label class="check"><input type="checkbox" name="shelves" value="${s.id}"${onShelves.includes(s.id) || shelfPick === s.id ? ' checked' : ''}> ${esc(s.name)}</label>`).join('')}</div></fieldset>` : ''}
    ${templates.length ? field('Default template for new pages', `<select name="template_id"><option value="">None</option>${templates.map((t) => `<option value="${t.id}"${b.template_id === t.id ? ' selected' : ''}>${esc(t.name)} (${esc(t.book_name)})</option>`).join('')}</select>`) : ''}
    ${field('Credit', `<input name="credit" maxlength="2000" value="${esc(b.credit || '')}">`, 'Shown at the foot of every page, for books from another source.')}
    <fieldset class="field"><legend>Tags</legend>${tagRows(tags)}</fieldset>
    ${buttons(book ? `/books/${esc(b.slug)}` : '/', book ? 'Save book' : 'Make book', book ? `<button type="button" class="btn danger" data-delete="book:${b.id}" data-after="/">${icon('bin')}<span>Delete book</span></button><span class="grow"></span>` : '')}
  </form>`;
}

export function chapterFormView({ chapter, book, tags = [] }) {
  const c = chapter || { name: '', description: '' };
  return `<section class="page-head"><p class="eyebrow">${chapter ? 'Edit chapter' : 'New chapter'} · <a href="/books/${esc(book.slug)}">${esc(book.name)}</a></p><h1>${chapter ? esc(c.name) : 'New chapter'}</h1></section>
  <form class="card form" data-api="${chapter ? `PUT /api/edit/chapters/${c.id}` : 'POST /api/edit/chapters'}" data-go="chapter">
    <input type="hidden" name="book_id" value="${book.id}">
    ${field('Name', `<input name="name" required maxlength="120" value="${esc(c.name)}" autofocus>`)}
    ${field('Description', `<textarea name="description" rows="3" maxlength="2000">${esc(c.description)}</textarea>`)}
    <fieldset class="field"><legend>Tags</legend>${tagRows(tags)}</fieldset>
    ${buttons(`/books/${esc(book.slug)}`, chapter ? 'Save chapter' : 'Make chapter', chapter ? `<button type="button" class="btn danger" data-delete="chapter:${c.id}" data-after="/books/${esc(book.slug)}" data-ask-keep>${icon('bin')}<span>Delete chapter</span></button><span class="grow"></span>` : '')}
  </form>`;
}

export function shelfFormView({ shelf, books, onShelf = [], tags = [] }) {
  const s = shelf || { name: '', description: '' };
  return `<section class="page-head"><p class="eyebrow">${shelf ? 'Edit shelf' : 'New shelf'}</p><h1>${shelf ? esc(s.name) : 'New shelf'}</h1></section>
  <form class="card form" data-api="${shelf ? `PUT /api/edit/shelves/${s.id}` : 'POST /api/edit/shelves'}" data-go="shelf">
    ${field('Name', `<input name="name" required maxlength="120" value="${esc(s.name)}" autofocus>`)}
    ${field('Description', `<textarea name="description" rows="2" maxlength="2000">${esc(s.description)}</textarea>`)}
    <fieldset class="field"><legend>Books on this shelf</legend><p class="muted small">Tick the books; drag to set their order.</p><ol class="sortable shelf-books" data-sortable>${[...onShelf.map((id) => books.find((b) => b.id === id)).filter(Boolean), ...books.filter((b) => !onShelf.includes(b.id))].map((b) => `<li draggable="true"><span class="grip" aria-hidden="true">⋮⋮</span><label class="check"><input type="checkbox" name="books" value="${b.id}"${onShelf.includes(b.id) ? ' checked' : ''}> ${esc(b.name)}</label></li>`).join('')}</ol></fieldset>
    <fieldset class="field"><legend>Tags</legend>${tagRows(tags)}</fieldset>
    ${buttons(shelf ? `/shelves/${esc(s.slug)}` : '/shelves', shelf ? 'Save shelf' : 'Make shelf', shelf ? `<button type="button" class="btn danger" data-delete="shelf:${s.id}" data-after="/shelves">${icon('bin')}<span>Delete shelf</span></button><span class="grow"></span>` : '')}
  </form>`;
}

export function sortView({ book, items }) {
  const page = (p) => `<li class="s-page" draggable="true" data-type="page" data-id="${p.id}"><span class="grip" aria-hidden="true">⋮⋮</span>${icon('file')}<span>${esc(p.name)}</span></li>`;
  return `<section class="page-head"><p class="eyebrow">Sort · <a href="/books/${esc(book.slug)}">${esc(book.name)}</a></p><h1>Sort the book</h1><p class="lead">Drag chapters and pages into order. Drop a page into a chapter to move it there, or out to the book. On a phone, use the arrows.</p></section>
  <form class="card form" data-sort="${book.id}" data-after="/books/${esc(book.slug)}">
    <ol class="sort-tree" data-sort-root>${items.map((it) => (it.type === 'page' ? page(it) : `<li class="s-chapter" draggable="true" data-type="chapter" data-id="${it.id}"><div class="s-head"><span class="grip" aria-hidden="true">⋮⋮</span>${icon('folder')}<b>${esc(it.name)}</b></div><ol class="s-pages">${it.pages.map(page).join('')}</ol></li>`)).join('')}</ol>
    <div class="row-end"><span class="muted small" data-sort-status></span><a class="btn" href="/books/${esc(book.slug)}">Cancel</a><button class="btn primary" type="submit">${icon('check')}<span>Save order</span></button></div>
  </form>`;
}

export function moveView({ page, books, chapters, mode }) {
  return `<section class="page-head"><p class="eyebrow">${mode === 'copy' ? 'Copy' : 'Move'} page</p><h1>${esc(page.name)}</h1></section>
  <form class="card form" data-api="POST /api/edit/pages/${page.id}/${mode}" data-go="page">
    ${mode === 'copy' ? field('Name of the copy', `<input name="name" value="${esc(page.name)} (copy)">`) : ''}
    ${field('Book', `<select name="book_id" data-book-pick>${books.map((b) => `<option value="${b.id}"${b.id === page.book_id ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select>`)}
    ${field('Chapter', `<select name="chapter_id" data-chapter-pick><option value="">No chapter (in the book)</option>${chapters.map((c) => `<option value="${c.id}" data-book="${c.book_id}"${c.id === page.chapter_id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`)}
    ${buttons(`/books/${esc(page.book_slug)}/page/${esc(page.slug)}`, mode === 'copy' ? 'Copy page' : 'Move page')}
  </form>`;
}

export function binView(bin) {
  const row = (kind, x) => `<li><span>${icon(kind === 'book' ? 'book' : kind === 'chapter' ? 'folder' : 'file')} <b>${esc(x.name)}</b>${x.book_name ? ` <small>in ${esc(x.book_name)}</small>` : ''} <small>deleted ${when(x.deleted)}</small></span><span class="grow"></span><button type="button" class="btn small" data-bin="restore:${kind}:${x.id}">${icon('restore')}<span>Restore</span></button><button type="button" class="btn small danger" data-bin="purge:${kind}:${x.id}">${icon('bin')}<span>Delete for good</span></button></li>`;
  const all = [...bin.books.map((x) => row('book', x)), ...bin.chapters.map((x) => row('chapter', x)), ...bin.pages.map((x) => row('page', x))];
  return `<section class="page-head"><p class="eyebrow">Library</p><h1>Recycle bin</h1><p class="lead">Deleted books, chapters and pages stay here for ${bin.days} days, then go for good.</p></section>
  ${all.length ? `<ul class="card bin-list">${all.join('')}</ul>` : '<p class="empty">The bin is empty.</p>'}`;
}

export function signinView(reason) {
  return `<section class="page-head"><h1>Sign-in isn't set up yet</h1><p class="lead">Editing needs Cloudflare Access in front of <code>/edit</code> and <code>/api/edit</code>, plus the Worker secrets ACCESS_TEAM, ACCESS_AUD and ALLOWED_EMAIL.</p><p class="muted small">${esc(reason)}</p><p><a class="btn" href="/">Back to the wiki</a></p></section>`;
}

export function importView({ books }) {
  return `<section class="page-head"><p class="eyebrow">Library</p><h1>Import</h1><p class="lead">Bring in pages from elsewhere. Everything is read in your browser, cleaned, then saved as new books or pages. Nothing is uploaded until you press Import.</p></section>
  <form class="card form import-form" data-import>
    <fieldset class="field"><legend>What are you importing?</legend>
      <label class="check"><input type="radio" name="kind" value="markdown" checked> Markdown files or a folder of them (.md, .zip). Folders become chapters.</label>
      <label class="check"><input type="radio" name="kind" value="obsidian"> An Obsidian vault (.zip or folder): [[links]] and ![[images]] are kept.</label>
      <label class="check"><input type="radio" name="kind" value="notion"> A Notion export (.zip, "Markdown &amp; CSV").</label>
      <label class="check"><input type="radio" name="kind" value="bookstack"> A BookStack export: a book's "Portable ZIP", or "Contained web file" (.html).</label>
      <label class="check"><input type="radio" name="kind" value="html"> Web pages (.html files).</label>
    </fieldset>
    ${field('Files', '<input type="file" name="files" multiple accept=".md,.markdown,.txt,.zip,.html,.htm">')}
    ${field('Or a whole folder', '<input type="file" name="folder" webkitdirectory>')}
    <fieldset class="field"><legend>Where to</legend>
      <label class="check"><input type="radio" name="into" value="new" checked> A new book, named <input name="book_name" placeholder="From the file or folder name" class="inline"></label>
      <label class="check"><input type="radio" name="into" value="existing"> Into <select name="book_id">${books.map((b) => `<option value="${b.id}" data-slug="${esc(b.slug)}">${esc(b.name)}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" name="public"> Make a new book public</label>
    </fieldset>
    <div class="import-preview" data-import-preview hidden></div>
    <div class="row-end"><span class="muted small" data-import-status></span><a class="btn" href="/">Cancel</a><button class="btn primary" type="submit">${icon('dl')}<span>Import</span></button></div>
  </form>`;
}

// The page editor: rich text (contenteditable) or Markdown with a live preview.
export function editorView(d, templates) {
  const p = d.page; const draft = p.draft;
  const start = draft || { name: p.name, html: p.html, markdown: p.markdown, editor: p.editor };
  const data = { id: p.id, revision: p.revision, name: start.name, html: start.html, markdown: start.markdown, editor: start.editor, draft: !!draft, draftSaved: draft ? draft.updated : null, savedName: p.name, isNew: p.revision === 0, template: !!p.template, bookSlug: d.book.slug, pageSlug: p.slug, tags: d.tags, files: d.files };
  return `<div class="editor" data-editor>
    <div class="ed-bar">
      <nav class="crumbs" aria-label="Breadcrumb"><a href="/books/${esc(d.book.slug)}">${esc(d.book.name)}</a>${d.chapter ? `<span aria-hidden="true">/</span><a href="/books/${esc(d.book.slug)}/chapter/${esc(d.chapter.slug)}">${esc(d.chapter.name)}</a>` : ''}<span aria-hidden="true">/</span><span aria-current="page">${p.revision ? esc(p.name) : 'New page'}</span></nav>
      <span class="grow"></span>
      <span class="saved" data-status aria-live="polite">${draft ? `${icon('cloud')} Draft from ${when(draft.updated)}` : ''}</span>
      <div class="seg" role="group" aria-label="Editor"><button type="button" data-mode="wysiwyg">${icon('edit')}<span>Rich text</span></button><button type="button" data-mode="markdown">${icon('md')}<span>Markdown</span></button></div>
      <button type="button" class="btn" data-discard>${p.revision ? 'Discard draft' : 'Cancel'}</button>
      <button type="button" class="btn primary" data-save>${icon('check')}<span>Save page</span></button>
    </div>
    <div class="ed-main">
      <div class="ed-doc">
        <input class="ed-title" data-title value="${esc(start.name)}" placeholder="Page title" aria-label="Page title" maxlength="160">
        <div class="ed-toolbar" data-toolbar role="toolbar" aria-label="Formatting">
          <select data-block aria-label="Text style"><option value="p">Paragraph</option><option value="h2">Heading</option><option value="h3">Subheading</option><option value="h4">Small heading</option><option value="pre">Code block</option><option value="blockquote">Quote</option></select>
          <span class="sep"></span>
          <button type="button" data-cmd="bold" title="Bold (Ctrl B)" aria-label="Bold">${icon('bold')}</button>
          <button type="button" data-cmd="italic" title="Italic (Ctrl I)" aria-label="Italic">${icon('ital')}</button>
          <button type="button" data-cmd="strikeThrough" title="Strikethrough" aria-label="Strikethrough">${icon('strike')}</button>
          <button type="button" data-cmd="code" title="Inline code" aria-label="Inline code">${icon('code')}</button>
          <button type="button" data-cmd="link" title="Link (Ctrl K)" aria-label="Link">${icon('link')}</button>
          <span class="sep"></span>
          <button type="button" data-cmd="insertUnorderedList" title="Bulleted list" aria-label="Bulleted list">${icon('list')}</button>
          <button type="button" data-cmd="insertOrderedList" title="Numbered list" aria-label="Numbered list">${icon('ol')}</button>
          <button type="button" data-cmd="checklist" title="Checklist" aria-label="Checklist">${icon('checklist')}</button>
          <button type="button" data-cmd="callout" title="Callout" aria-label="Callout">${icon('callout')}</button>
          <span class="sep"></span>
          <button type="button" data-cmd="table" title="Table" aria-label="Table">${icon('table')}</button>
          <button type="button" data-cmd="image" title="Image" aria-label="Image">${icon('img')}</button>
          <button type="button" data-cmd="attach" title="Attach a file" aria-label="Attach a file">${icon('clip')}</button>
          <button type="button" data-cmd="diagram" title="Diagram (draw it in Doodle)" aria-label="Diagram">${icon('diagram')}</button>
          <button type="button" data-cmd="insertHorizontalRule" title="Divider" aria-label="Divider">${icon('hr')}</button>
          <span class="sep"></span>
          <button type="button" data-cmd="undo" title="Undo (Ctrl Z)" aria-label="Undo">${icon('undo')}</button>
          <button type="button" data-cmd="redo" title="Redo (Ctrl Shift Z)" aria-label="Redo">${icon('redo')}</button>
        </div>
        <div class="ed-rich prose" data-rich contenteditable="true" spellcheck="true" aria-label="Page content"></div>
        <div class="ed-md" data-md hidden><textarea data-md-text spellcheck="true" aria-label="Markdown"></textarea><div class="prose ed-preview" data-md-preview aria-label="Preview"></div></div>
      </div>
      <aside class="ed-side">
        <div class="tabs" role="tablist"><button type="button" role="tab" data-tab="tags" aria-selected="true">${icon('tag')}<span>Tags</span></button><button type="button" role="tab" data-tab="templates">${icon('tmpl')}<span>Templates</span></button><button type="button" role="tab" data-tab="images">${icon('img')}<span>Images</span></button><button type="button" role="tab" data-tab="files">${icon('clip')}<span>Files</span></button><button type="button" role="tab" data-tab="more">${icon('settings')}<span>Page</span></button></div>
        <section data-panel="tags"><p class="muted small">Tags have a name and an optional value, like <code>room = study</code>. They show on the page and can be searched with <code>[room=study]</code>.</p>${tagRows(d.tags)}</section>
        <section data-panel="templates" hidden><p class="muted small">Pages marked as templates. Click one to add it at the cursor.</p>${templates.length ? `<ul class="tpl-list">${templates.filter((t) => t.id !== p.id).map((t) => `<li><button type="button" data-template="${t.id}"><b>${esc(t.name)}</b><small>${esc(t.excerpt)}</small></button></li>`).join('')}</ul>` : '<p class="empty small">No templates yet. Tick "Use as a template" on any page.</p>'}</section>
        <section data-panel="images" hidden><label class="btn small upload">${icon('plus')}<span>Upload images</span><input type="file" accept="image/*" multiple data-upload="image" hidden></label><p class="muted small">Or paste or drop an image into the page.</p><div class="gallery" data-gallery></div></section>
        <section data-panel="files" hidden><label class="btn small upload">${icon('plus')}<span>Attach files</span><input type="file" multiple data-upload="file" hidden></label><ul class="file-list" data-files></ul></section>
        <section data-panel="more" hidden>
          <label class="check"><input type="checkbox" data-template-flag${p.template ? ' checked' : ''}> Use this page as a template</label>
          <label class="field"><span>Change note (optional)</span><input data-summary maxlength="200" placeholder="What changed?"></label>
          ${p.revision ? `<p><a class="btn small" href="/books/${esc(d.book.slug)}/page/${esc(p.slug)}/revisions">${icon('hist')}<span>Revisions (${p.revision})</span></a></p>` : ''}
        </section>
      </aside>
    </div>
    <script type="application/json" id="page-data">${JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')}</script>
  </div>`;
}

// Tidy library: suggestions for the owner's own books (the 18F guides are left alone).
export function tidyView(r) {
  const row = (b, right, data) => `<li class="tidy-row"><label class="check"><input type="checkbox" checked ${data}></label><a class="tidy-book" href="/books/${esc(b.slug)}">${cover(b.cover || { symbol: 'book', color: '#78716C' }, `t${b.id}a`, '')}<span>${esc(b.name)}</span></a>${right}</li>`;
  const section = (title, lead, items, body, kind) => `<section class="card tidy" data-tidy-section="${kind}"><div class="tidy-head"><h2 class="sub">${title} <span class="muted">(${items.length})</span></h2>${kind && items.length ? `<label class="check small"><input type="checkbox" checked data-tidy-all> All</label>` : ''}</div><p class="muted small">${lead}</p>${items.length ? body : '<p class="small">Nothing to do here.</p>'}</section>`;
  const covers = section('Covers', 'Books with no cover, or a plain book where a better symbol fits. Untick any you want to keep, or open the book to choose another.',
    r.covers, `<ul class="tidy-list">${r.covers.map((c) => row(c, `<span class="tidy-arrow" aria-hidden="true">→</span><span class="tidy-to">${cover(c.suggestion, `t${c.id}b`, '')}<small>${esc(SYMBOLS[c.suggestion.symbol]?.name || '')} · ${esc(c.reason)}</small></span>`, `data-cover="${c.id}" data-symbol="${esc(c.suggestion.symbol)}" data-color="${esc(c.suggestion.color)}"`)).join('')}</ul>`, 'covers');
  const shelves = section('Shelves', 'Books on no shelf, with a shelf for their topic. A shelf that doesn\'t exist yet is made when you apply.',
    r.shelves, `<ul class="tidy-list">${r.shelves.map((s) => row(s, `<span class="tidy-arrow" aria-hidden="true">→</span><span class="tidy-to">${icon('shelf')} <b>${esc(s.shelf.name)}</b>${s.shelf.id ? '' : ' <small>(new shelf)</small>'}</span>`, `data-shelf-book="${s.id}" data-shelf-id="${s.shelf.id || ''}" data-shelf-name="${esc(s.shelf.name)}"`)).join('')}</ul>`, 'shelves');
  const descs = section('Descriptions', 'Books with no description, with a first draft from their chapters or opening page. Edit the text before you apply; leave a box empty to skip that book.',
    r.descriptions, `<ul class="tidy-list">${r.descriptions.map((d) => `<li class="tidy-row tidy-desc"><label class="check"><input type="checkbox"${d.suggestion ? ' checked' : ''} data-desc="${d.id}"></label><a class="tidy-book" href="/books/${esc(d.slug)}">${cover(d.cover || { symbol: 'book', color: '#78716C' }, `t${d.id}c`, '')}<span>${esc(d.name)}</span></a><textarea rows="2" maxlength="4000" aria-label="Description for ${esc(d.name)}" placeholder="A line or two about this book" data-desc-text="${d.id}">${esc(d.suggestion)}</textarea></li>`).join('')}</ul>`, 'descriptions');
  const chip = (x, t) => `<label class="tag-chip"><input type="checkbox" checked data-tag-kind="${x.kind}" data-tag-id="${x.id}" data-tag-name="${esc(t.name)}" data-tag-value="${esc(t.value)}"> ${icon('tag')}${esc(t.name)}${t.value ? `: ${esc(t.value)}` : ''}</label>`;
  const tagsSec = section('Tags', 'Tags to add: a topic for each book, and for pages the tags you already use elsewhere that fit them. Existing tags are kept; untick any you don\'t want.',
    r.tags, `<ul class="list tidy-tags">${r.tags.map((x) => `<li><a href="${esc(x.url)}">${icon(x.kind === 'book' ? 'book' : 'file')} ${esc(x.name)}</a>${x.where ? ` <small>${esc(x.where)}</small>` : ''}<span class="tag-chips">${x.tags.map((t) => chip(x, t)).join('')}</span></li>`).join('')}</ul>`, 'tags');
  const dups = section('Possible duplicates', 'Books with the same or nearly the same name. Open both to compare; move pages with Move, then delete the spare.',
    r.duplicates, `<ul class="list">${r.duplicates.map(([a, b]) => `<li><a href="/books/${esc(a.slug)}">${esc(a.name)}</a> <small>${a.pages} page${a.pages === 1 ? "" : "s"}</small> and <a href="/books/${esc(b.slug)}">${esc(b.name)}</a> <small>${b.pages} page${b.pages === 1 ? "" : "s"}</small></li>`).join('')}</ul>`, '');
  const empty = section('Empty books', 'No pages, or one page with almost nothing on it. Deleting moves a book to the recycle bin, where it can be restored.',
    r.empty, `<ul class="list">${r.empty.map((b) => `<li><a href="/books/${esc(b.slug)}">${esc(b.name)}</a> <small>${b.pages ? '1 almost empty page' : 'no pages'}</small> <button type="button" class="btn small danger" data-delete="book:${b.id}" data-after="/edit/tidy">${icon('bin')}<span>Delete</span></button></li>`).join('')}</ul>`, '');
  const n = r.covers.length + r.shelves.length + r.descriptions.length + r.tags.length;
  return `<section class="page-head"><p class="eyebrow">Library</p><h1>Tidy library</h1><p class="lead">Suggestions for your ${r.books} own book${r.books === 1 ? '' : 's'} (the 18F guides are left as they are). Nothing changes until you press Apply.</p></section>
  <div class="tidy-page" data-tidy>${covers}${shelves}${descs}${tagsSec}
  ${n ? `<div class="row-end"><span class="muted small" data-tidy-status></span><a class="btn" href="/">Cancel</a><button class="btn primary" type="button" data-tidy-apply>${icon('check')}<span>Apply ticked changes</span></button></div>` : ''}
  ${dups}${empty}</div>`;
}
