// The page editor. Rich text is a contenteditable area with a small toolbar; Markdown is a
// text box with a live preview. Either way the page is saved as clean HTML (the Worker
// cleans it again), and Markdown pages keep their Markdown too. Drafts save themselves
// every few seconds; Save makes a new revision.
import { mdToHtml, htmlToMd } from '/assets/mdconv.c39dccc1.js';
import { cleanPage, esc } from '/assets/html.3fc576c3.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const D = JSON.parse($('#page-data').textContent);
const rich = $('[data-rich]'); const mdBox = $('[data-md]'); const mdText = $('[data-md-text]'); const preview = $('[data-md-preview]');
const title = $('[data-title]'); const status = $('[data-status]');
let mode = D.editor === 'markdown' ? 'markdown' : 'wysiwyg';
let dirty = false; let saving = false; let draftTimer = null; let lastDraft = '';

async function api(method, url, data, raw) {
  const res = await fetch(url, { method, headers: raw ? { 'content-type': raw.type || 'application/octet-stream', 'x-scout': '1' } : { 'content-type': 'application/json', 'x-scout': '1' }, body: raw ? raw : data === undefined ? undefined : JSON.stringify(data) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || `HTTP ${res.status}`), { code: out.code });
  return out;
}
const setStatus = (t, bad = false) => { status.textContent = t; status.classList.toggle('bad', bad); };

// ---------- start ----------
rich.innerHTML = D.html || '<p><br></p>';
mdText.value = D.markdown ?? (mode === 'markdown' ? htmlToMd(D.html) : '');
if (D.draft) setStatus('Opened your draft');
if (D.isNew) { title.select(); title.focus(); } else (mode === 'markdown' ? mdText : rich).focus();
setMode(mode, { convert: false });

function setMode(m, { convert = true } = {}) {
  if (convert && m !== mode) {
    if (m === 'markdown') mdText.value = htmlToMd(rich.innerHTML);
    else rich.innerHTML = mdToHtml(mdText.value) || '<p><br></p>';
  }
  mode = m;
  mdBox.hidden = m !== 'markdown'; rich.hidden = m === 'markdown'; $('[data-toolbar]').classList.toggle('md', m === 'markdown');
  for (const b of $$('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === m);
  if (m === 'markdown') renderPreview();
}
$$('[data-mode]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.mode !== mode) { setMode(b.dataset.mode); changed(); } }));

function currentHtml() { return mode === 'markdown' ? mdToHtml(mdText.value) : cleanPage(rich.innerHTML).html; }
let pv;
function renderPreview() { clearTimeout(pv); pv = setTimeout(() => { preview.innerHTML = mdToHtml(mdText.value); }, 120); }
mdText.addEventListener('input', () => { renderPreview(); changed(); });
rich.addEventListener('input', changed);
title.addEventListener('input', changed);

// ---------- drafts ----------
function changed() {
  dirty = true;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraft, 2500);
}
async function saveDraft() {
  if (saving) return;
  const snap = JSON.stringify([title.value, mode, mode === 'markdown' ? mdText.value : rich.innerHTML]);
  if (snap === lastDraft) return;
  try {
    const r = await api('PUT', `/api/edit/pages/${D.id}/draft`, { name: title.value, html: currentHtml(), markdown: mode === 'markdown' ? mdText.value : null, editor: mode });
    lastDraft = snap; dirty = false;
    setStatus(`Draft saved ${new Date(r.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
  } catch (e) { setStatus(navigator.onLine ? `Draft not saved: ${e.message}` : "Offline: the draft will save when you're back", true); }
}
window.addEventListener('beforeunload', (e) => { if (dirty && !saving) { e.preventDefault(); e.returnValue = ''; } });

// ---------- save, discard ----------
async function save() {
  if (saving) return;
  saving = true; clearTimeout(draftTimer);
  const btn = $('[data-save]'); btn.disabled = true; setStatus('Saving…');
  try {
    const r = await api('PUT', `/api/edit/pages/${D.id}`, {
      name: title.value.trim() || 'Untitled', html: currentHtml(), markdown: mode === 'markdown' ? mdText.value : null, editor: mode,
      summary: $('[data-summary]').value, tags: tagsOf(document), template: $('[data-template-flag]').checked, base: D.revision,
    });
    dirty = false;
    location.href = `/books/${r.book_slug}/page/${r.slug}`;
  } catch (e) { saving = false; btn.disabled = false; setStatus(e.message, true); }
}
$('[data-save]').addEventListener('click', save);
$('[data-discard]').addEventListener('click', async () => {
  if ((dirty || D.draft) && !confirm(D.isNew ? 'Throw away this new page?' : 'Throw away your draft and go back to the saved page?')) return;
  saving = true;
  try { const r = await api('DELETE', `/api/edit/pages/${D.id}/draft`); location.href = r.removed ? `/books/${r.book}` : `/books/${D.bookSlug}/page/${D.pageSlug}`; } catch (e) { saving = false; setStatus(e.message, true); }
});
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
  else if (mod && e.shiftKey && e.key.toLowerCase() === 'm') { e.preventDefault(); setMode(mode === 'markdown' ? 'wysiwyg' : 'markdown'); changed(); }
  else if (mod && e.key.toLowerCase() === 'k' && mode === 'wysiwyg') { e.preventDefault(); cmd('link'); }
});

// ---------- tags ----------
function tagsOf(root) { return $$('.tag-row', root).map((r) => ({ name: $('[name="tag_name"]', r).value.trim(), value: $('[name="tag_value"]', r).value.trim() })).filter((t) => t.name); }
document.addEventListener('click', (e) => {
  const add = e.target.closest('[data-tag-add]');
  if (add) { const rows = add.previousElementSibling; const r = $('.tag-row:last-child', rows).cloneNode(true); $$('input', r).forEach((i) => { i.value = ''; }); rows.append(r); $('input', r).focus(); }
  const rm = e.target.closest('[data-tag-remove]');
  if (rm) { const rows = rm.closest('[data-tags]'); if ($$('.tag-row', rows).length > 1) rm.closest('.tag-row').remove(); else $$('input', rm.closest('.tag-row')).forEach((i) => { i.value = ''; }); }
});

// ---------- side panel tabs ----------
for (const t of $$('[data-tab]')) t.addEventListener('click', () => {
  for (const x of $$('[data-tab]')) x.setAttribute('aria-selected', x === t);
  for (const p of $$('[data-panel]')) p.hidden = p.dataset.panel !== t.dataset.tab;
  if (t.dataset.tab === 'images') loadGallery();
});

// ---------- rich text commands ----------
let savedRange = null;
rich.addEventListener('blur', () => { const s = getSelection(); if (s.rangeCount && rich.contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange(); });
function focusRich() { rich.focus(); if (savedRange) { const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange); } }
function blockOf(node) { while (node && node !== rich) { if (node.nodeType === 1 && /^(P|H[1-6]|PRE|BLOCKQUOTE|LI|DIV)$/.test(node.nodeName) && node.parentNode) return node; node = node.parentNode; } return null; }
function insertHtml(html) {
  if (mode === 'markdown') { const md = htmlToMd(html); const i = mdText.selectionStart; mdText.setRangeText(md, i, mdText.selectionEnd, 'end'); renderPreview(); changed(); return; }
  focusRich(); document.execCommand('insertHTML', false, html); changed();
}

function cmd(name) {
  if (mode === 'markdown') return mdCmd(name);
  focusRich();
  const sel = getSelection();
  switch (name) {
    case 'code': {
      const text = sel.toString(); if (!text) { document.execCommand('insertHTML', false, '<code>code</code>&nbsp;'); break; }
      document.execCommand('insertHTML', false, `<code>${esc(text)}</code>`); break;
    }
    case 'link': {
      const text = sel.toString();
      const url = prompt('Link to (a web address, or a page address like /books/book/page/name):', 'https://');
      if (!url || url === 'https://') return;
      if (text) document.execCommand('createLink', false, url); else document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(url)}</a>`);
      break;
    }
    case 'checklist': {
      const li = blockOf(sel.anchorNode)?.closest('li');
      const list = li && li.parentElement;
      if (list && (list.nodeName === 'UL' || list.nodeName === 'OL')) {
        const on = !list.classList.contains('checklist');
        list.classList.toggle('checklist', on);
        for (const x of list.children) if (on) x.setAttribute('data-checked', x.getAttribute('data-checked') || 'false'); else x.removeAttribute('data-checked');
      } else {
        const b = blockOf(sel.anchorNode); const text = b ? b.innerHTML : '';
        const html = `<ul class="checklist"><li data-checked="false">${text && b.nodeName === 'P' ? text : '<br>'}</li></ul>`;
        if (b && b.nodeName === 'P') { b.outerHTML = html; } else document.execCommand('insertHTML', false, html);
      }
      break;
    }
    case 'callout': {
      const b = blockOf(sel.anchorNode);
      const box = b && b.closest('.callout');
      if (box) { // cycle the kind, then remove
        const order = ['callout-info', 'callout-success', 'callout-warning', 'callout-danger'];
        const i = order.findIndex((c) => box.classList.contains(c));
        if (i === order.length - 1) { box.replaceWith(...box.childNodes); } else { box.classList.remove(order[i]); box.classList.add(order[i + 1] || order[0]); }
      } else if (b && b.nodeName === 'P') { const d = document.createElement('div'); d.className = 'callout callout-info'; b.before(d); d.append(b); }
      else document.execCommand('insertHTML', false, '<div class="callout callout-info"><p>Note</p></div><p><br></p>');
      break;
    }
    case 'table': document.execCommand('insertHTML', false, '<table><thead><tr><th>Heading</th><th>Heading</th><th>Heading</th></tr></thead><tbody><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr></tbody></table><p><br></p>'); break;
    case 'image': $('[data-tab="images"]').click(); $('[data-upload="image"]').click(); return;
    case 'attach': $('[data-tab="files"]').click(); $('[data-upload="file"]').click(); return;
    case 'diagram': openDiagram(null); return;
    default: document.execCommand(name, false, null);
  }
  changed(); syncToolbar();
}
function mdCmd(name) {
  const wrap = (a, b = a, ph = 'text') => { const s = mdText.selectionStart; const e = mdText.selectionEnd; const t = mdText.value.slice(s, e) || ph; mdText.setRangeText(a + t + b, s, e, 'select'); };
  const line = (prefix) => { const s = mdText.value.lastIndexOf('\n', mdText.selectionStart - 1) + 1; mdText.setRangeText(prefix, s, s, 'end'); };
  mdText.focus();
  switch (name) {
    case 'bold': wrap('**'); break; case 'italic': wrap('_'); break; case 'strikeThrough': wrap('~~'); break; case 'code': wrap('`'); break;
    case 'link': wrap('[', '](https://)', 'link text'); break;
    case 'insertUnorderedList': line('- '); break; case 'insertOrderedList': line('1. '); break; case 'checklist': line('- [ ] '); break;
    case 'callout': line('> [!NOTE]\n> '); break; case 'insertHorizontalRule': line('\n---\n'); break;
    case 'table': mdText.setRangeText('\n| Heading | Heading |\n| --- | --- |\n|  |  |\n', mdText.selectionStart, mdText.selectionEnd, 'end'); break;
    case 'image': $('[data-tab="images"]').click(); $('[data-upload="image"]').click(); return;
    case 'attach': $('[data-tab="files"]').click(); $('[data-upload="file"]').click(); return;
    case 'diagram': setStatus('Diagrams are drawn in rich text mode: switch to Rich text to add one.', true); return;
    case 'undo': document.execCommand('undo'); break; case 'redo': document.execCommand('redo'); break;
    default: return;
  }
  renderPreview(); changed();
}
$('[data-toolbar]').addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // keep the selection
$$('[data-cmd]').forEach((b) => b.addEventListener('click', () => cmd(b.dataset.cmd)));
const blockSel = $('[data-block]');
blockSel.addEventListener('change', () => {
  if (mode === 'markdown') { const map = { h2: '## ', h3: '### ', h4: '#### ', blockquote: '> ', pre: '```\n', p: '' }; const s = mdText.value.lastIndexOf('\n', mdText.selectionStart - 1) + 1; mdText.setRangeText(map[blockSel.value], s, s, 'end'); mdText.focus(); renderPreview(); changed(); return; }
  focusRich(); document.execCommand('formatBlock', false, blockSel.value); changed();
});
function syncToolbar() {
  if (mode !== 'wysiwyg') return;
  const b = blockOf(getSelection().anchorNode);
  const tag = b ? b.nodeName.toLowerCase() : 'p';
  blockSel.value = ['h2', 'h3', 'h4', 'pre', 'blockquote'].includes(tag) ? tag : 'p';
  for (const x of $$('[data-cmd]')) if (['bold', 'italic', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList'].includes(x.dataset.cmd)) { try { x.setAttribute('aria-pressed', document.queryCommandState(x.dataset.cmd)); } catch { /* old API */ } }
}
document.addEventListener('selectionchange', () => { if (rich.contains(getSelection().anchorNode)) syncToolbar(); });

// Ticking a checklist item in the editor: click left of the text.
rich.addEventListener('click', (e) => {
  const li = e.target.closest('li[data-checked]');
  if (li && e.offsetX < 4 && e.target === li) { li.setAttribute('data-checked', li.getAttribute('data-checked') === 'true' ? 'false' : 'true'); changed(); }
});
// Enter at the end of a checklist item: the new item starts unticked.
rich.addEventListener('keyup', (e) => { if (e.key === 'Enter') { const li = blockOf(getSelection().anchorNode)?.closest?.('li'); if (li && li.parentElement.classList.contains('checklist')) li.setAttribute('data-checked', 'false'); } });

// Pasting: keep structure, lose styles. Pictures are uploaded.
rich.addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
  if (files.length) { e.preventDefault(); upload(files, 'image'); return; }
  const h = e.clipboardData?.getData('text/html');
  if (h) { e.preventDefault(); document.execCommand('insertHTML', false, cleanPage(h).html); changed(); }
});
rich.addEventListener('drop', (e) => {
  const files = [...(e.dataTransfer?.files || [])];
  if (!files.length) return;
  e.preventDefault();
  const r = document.caretRangeFromPoint?.(e.clientX, e.clientY); if (r) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); savedRange = r; }
  upload(files.filter((f) => f.type.startsWith('image/')), 'image'); upload(files.filter((f) => !f.type.startsWith('image/')), 'file');
});

// "/" at the start of an empty line: a quick block menu.
const SLASH = [['h2', 'Heading'], ['h3', 'Subheading'], ['checklist', 'Checklist'], ['insertUnorderedList', 'Bulleted list'], ['insertOrderedList', 'Numbered list'], ['callout', 'Callout'], ['table', 'Table'], ['image', 'Image'], ['attach', 'File'], ['diagram', 'Diagram'], ['pre', 'Code block'], ['blockquote', 'Quote'], ['insertHorizontalRule', 'Divider']];
let slash = null;
function closeSlash() { if (slash) { slash.remove(); slash = null; } }
rich.addEventListener('keyup', (e) => {
  if (e.key !== '/') return;
  const b = blockOf(getSelection().anchorNode);
  if (!b || b.textContent.trim() !== '/') return;
  closeSlash();
  slash = document.createElement('div'); slash.className = 'slash-menu card'; slash.setAttribute('role', 'menu');
  for (const [k, label] of SLASH) { const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = label; btn.dataset.k = k; slash.append(btn); }
  const r = getSelection().getRangeAt(0).getBoundingClientRect();
  slash.style.left = `${r.left + scrollX}px`; slash.style.top = `${r.bottom + scrollY + 6}px`;
  document.body.append(slash);
  slash.addEventListener('mousedown', (ev) => ev.preventDefault());
  slash.addEventListener('click', (ev) => {
    const k = ev.target.dataset.k; if (!k) return;
    b.innerHTML = '<br>'; const s = getSelection(); s.selectAllChildren(b); s.collapseToStart(); savedRange = s.getRangeAt(0);
    closeSlash();
    if (['h2', 'h3', 'pre', 'blockquote'].includes(k)) { document.execCommand('formatBlock', false, k); changed(); } else cmd(k);
  });
});
document.addEventListener('mousedown', (e) => { if (slash && !slash.contains(e.target)) closeSlash(); });
rich.addEventListener('keydown', (e) => { if (slash && e.key === 'Escape') closeSlash(); });

// ---------- uploads, gallery, files ----------
async function upload(files, kind) {
  for (const f of files) {
    if (f.size > 25 * 1024 * 1024) { setStatus(`${f.name} is over 25 MB`, true); continue; }
    setStatus(`Uploading ${f.name}…`);
    try {
      const r = await api('POST', `/api/edit/files?page=${D.id}&kind=${kind}&name=${encodeURIComponent(f.name)}`, null, f);
      if (kind === 'image') insertHtml(`<p><img src="${esc(r.url)}" alt="${esc(f.name.replace(/\.[^.]+$/, ''))}"></p>`);
      else { insertHtml(`<p><a class="file-link" href="${esc(r.url)}">${esc(f.name)}</a></p>`); addFileRow(r); }
      setStatus(`Uploaded ${f.name}`);
    } catch (e) { setStatus(e.message, true); }
  }
  if (kind === 'image') loadGallery(true);
}
$$('[data-upload]').forEach((i) => i.addEventListener('change', () => { upload([...i.files], i.dataset.upload); i.value = ''; }));
let galleryLoaded = false;
async function loadGallery(force) {
  if (galleryLoaded && !force) return; galleryLoaded = true;
  const g = $('[data-gallery]');
  try {
    const list = await api('GET', `/api/edit/images?page=${D.id}`);
    g.replaceChildren(...list.map((x) => { const b = document.createElement('button'); b.type = 'button'; b.title = x.name; const img = document.createElement('img'); img.src = `/files/${x.id}/${encodeURIComponent(x.name)}`; img.alt = x.name; img.loading = 'lazy'; b.append(img); b.addEventListener('click', () => insertHtml(`<p><img src="${esc(img.getAttribute('src'))}" alt="${esc(x.name.replace(/\.[^.]+$/, ''))}"></p>`)); return b; }));
    if (!list.length) g.innerHTML = '<p class="empty small">No images yet.</p>';
  } catch (e) { g.innerHTML = `<p class="empty small">${esc(e.message)}</p>`; }
}
function addFileRow(f) {
  const li = document.createElement('li');
  const a = document.createElement('a'); a.href = `/files/${f.id}/${encodeURIComponent(f.name)}`; a.textContent = f.name;
  const ins = document.createElement('button'); ins.type = 'button'; ins.className = 'btn small'; ins.textContent = 'Insert link';
  ins.addEventListener('click', () => insertHtml(`<p><a class="file-link" href="${esc(a.getAttribute('href'))}">${esc(f.name)}</a></p>`));
  const del = document.createElement('button'); del.type = 'button'; del.className = 'btn small danger'; del.textContent = 'Remove';
  del.addEventListener('click', async () => { if (!confirm(`Remove ${f.name}? Links to it on the page will stop working.`)) return; try { await api('DELETE', `/api/edit/files/${f.id}`); li.remove(); } catch (e) { setStatus(e.message, true); } });
  li.append(a, ins, del); $('[data-files]').append(li);
}
for (const f of D.files.filter((x) => x.kind === 'file')) addFileRow(f);

// ---------- templates ----------
$$('[data-template]').forEach((b) => b.addEventListener('click', async () => {
  try {
    const t = await api('GET', `/api/edit/templates/${b.dataset.template}`);
    insertHtml(t.html);
    if (t.tags?.length && !tagsOf(document).length) { /* bring the template's tags along */
      const rows = $('[data-tags]'); const first = $('.tag-row', rows);
      for (const tag of t.tags) { const r = first.cloneNode(true); $('[name="tag_name"]', r).value = tag.name; $('[name="tag_value"]', r).value = tag.value; first.before(r); }
    }
  } catch (e) { setStatus(e.message, true); }
}));


// ---------- diagrams, drawn in Doodle (draw.io in embed mode) ----------
// The diagram is saved as an SVG that carries its own draw.io data, uploaded like any
// image, and shown as <img class="diagram">. Double-click one to edit it again.
const DOODLE = 'https://doodle.adrianlam.com';
let diagramBox = null;
async function openDiagram(img) {
  if (diagramBox) return;
  let xml = '';
  if (img) {
    try { const svg = await (await fetch(img.getAttribute('src'))).text(); xml = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement.getAttribute('content') || ''; } catch { /* start blank */ }
    if (!xml) { setStatus('That picture has no diagram data to edit', true); return; }
  }
  const box = document.createElement('div'); box.className = 'diagram-box'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Diagram editor');
  const frame = document.createElement('iframe'); frame.title = 'Doodle diagram editor';
  frame.src = `${DOODLE}/?embed=1&proto=json&spin=1&saveAndExit=1&noSaveBtn=1&libraries=1&solo=1`;
  box.append(frame); document.body.append(box); diagramBox = box;
  const post = (m) => frame.contentWindow.postMessage(JSON.stringify(m), DOODLE);
  const close = () => { window.removeEventListener('message', onMsg); box.remove(); diagramBox = null; focusRich(); };
  async function onMsg(e) {
    if (e.origin !== DOODLE || e.source !== frame.contentWindow || typeof e.data !== 'string') return;
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.event === 'init') post({ action: 'load', xml, autosave: 0, title: 'Diagram' });
    else if (m.event === 'save') post({ action: 'export', format: 'xmlsvg', spinKey: 'saving' });
    else if (m.event === 'export' && /^data:image\/svg\+xml/.test(m.data || '')) {
      try {
        const [, meta, data] = /^data:image\/svg\+xml(;base64)?,(.*)$/s.exec(m.data);
        const text = meta ? new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0))) : decodeURIComponent(data);
        const file = new File([text], 'diagram.svg', { type: 'image/svg+xml' });
        setStatus('Saving the diagram…');
        const r = await api('POST', `/api/edit/files?page=${D.id}&kind=image&name=diagram.svg`, null, file);
        if (img) { img.setAttribute('src', r.url); changed(); } else insertHtml(`<p><img class="diagram" src="${esc(r.url)}" alt="Diagram"></p>`);
        setStatus('Diagram saved into the page');
      } catch (err) { setStatus(err.message, true); }
      close();
    } else if (m.event === 'exit') close();
  }
  window.addEventListener('message', onMsg);
}
rich.addEventListener('dblclick', (e) => { const img = e.target.closest('img.diagram'); if (img) { e.preventDefault(); openDiagram(img); } });
