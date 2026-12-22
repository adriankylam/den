// Changing the tree: forms that build new GEDCOM text for each record they touch, sent as one
// change set (published at once, or waiting for review, depending on the person's role).
import { esc, h, $, $$, ICONS, toast, menu, popover, closeMenus, confirmDialog } from './ui.js';
import { state, api, change, atLeast, canPublish, loadMe } from './store.js';
import { parse, write, first, all, find, ptr, parseDate, formatDate, parseName, FACT_LABELS, INDI_FACTS, FAM_FACTS, MONTHS, factLabel } from './gedcom.js';
import { T, tid, nameOf, lifespan, isPrivate, birthOf } from './fmt.js';

// ---------- Small helpers ----------
const node = (tag, value = '', children = []) => ({ tag, value, children });
const clone = (n) => JSON.parse(JSON.stringify(n));
function setChild(n, tag, value) {
  const c = n.children.find((k) => k.tag === tag);
  if (value === '' || value == null) { if (c) n.children.splice(n.children.indexOf(c), 1); return; }
  if (c) c.value = value; else n.children.push(node(tag, value));
}
function touch(n) {
  const d = new Date();
  const chan = node('CHAN', '', [node('DATE', `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`, [node('TIME', d.toTimeString().slice(0, 8))])]);
  n.children = n.children.filter((c) => c.tag !== 'CHAN');
  n.children.push(chan);
  return n;
}
const out = (n) => write(touch(n));
const rec = (x) => T().get(x);
const put = (x, n) => ({ op: 'put', xref: x, base: rec(x) ? rec(x).rev : undefined, gedcom: out(n) });

async function send(ops, what) {
  try {
    const res = await change(ops);
    if (res.status === 'pending') toast(`${what} sent for review. A reviewer will publish it.`, { ms: 6000 });
    else toast(`${what} saved`);
    return res;
  } catch (err) {
    toast(err.message, { ms: 7000 });
    throw err;
  }
}

// Friendly date text -> GEDCOM ("12/3/1890" day first, "about 1900", "1890-1895", "before 1850").
export function toGedcomDate(text) {
  let t = String(text || '').trim();
  if (!t) return '';
  if (parseDate(t).d1 && !/\d{1,2}\/\d{1,2}\/\d{2,4}/.test(t)) return normalise(t);
  t = t.replace(/\b(about|abt\.?|circa|ca\.?|c\.|approx\.?|around)\s*/i, 'ABT ')
    .replace(/\b(before|bef\.?|by)\s+/i, 'BEF ').replace(/\b(after|aft\.?)\s+/i, 'AFT ')
    .replace(/\b(between|bet\.?)\s+(.+?)\s+(and|&|-)\s+/i, 'BET $2 AND ').replace(/\b(from)\s+(.+?)\s+(to|until)\s+/i, 'FROM $2 TO ')
    .replace(/\b(estimated|est\.?)\s+/i, 'EST ').replace(/\b(calculated|cal\.?)\s+/i, 'CAL ');
  const yr = /^(\d{3,4})\s*[-–]\s*(\d{3,4})$/.exec(t);
  if (yr) t = `BET ${yr[1]} AND ${yr[2]}`;
  t = t.replace(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g, (m, d, mo, y) => `${Number(d)} ${MONTHS[Number(mo) - 1] || mo} ${y}`);
  t = t.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) => `${Number(d)} ${MONTHS[Number(mo) - 1]} ${y}`);
  return normalise(t);
}
function normalise(t) {
  return t.replace(/\b([A-Za-z]{3,9})\b/g, (w) => {
    const u = w.toUpperCase();
    const m = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'].findIndex((n) => n.startsWith(u) && u.length >= 3);
    if (m >= 0) return MONTHS[m];
    if (['ABT', 'BEF', 'AFT', 'BET', 'AND', 'FROM', 'TO', 'EST', 'CAL', 'INT', 'BCE', 'BC'].includes(u)) return u;
    return w;
  }).replace(/\s+/g, ' ').trim();
}

// ---------- Dialog with a form ----------
export function formDialog(title, inner, { ok = 'Save', danger = null, wide = false, onOpen } = {}) {
  return new Promise((resolve) => {
    const d = h(`<dialog class="pg-dialog${wide ? ' wide' : ''}"><form method="dialog" novalidate><h2>${esc(title)}</h2><div class="pg-dialog-body">${inner}</div>
      <div class="pg-dialog-actions">${danger ? `<button type="button" class="btn danger" data-danger>${esc(danger)}</button><span class="pg-grow"></span>` : ''}
      <button type="button" class="btn" data-cancel>Cancel</button><button class="btn primary" value="ok">${esc(ok)}</button></div></form></dialog>`);
    document.body.append(d);
    const form = d.querySelector('form');
    let result = null;
    d.querySelector('[data-cancel]').onclick = () => d.close();
    if (danger) d.querySelector('[data-danger]').onclick = () => { result = { danger: true }; d.close(); };
    form.onsubmit = (e) => {
      const bad = [...form.querySelectorAll('[required]')].find((i) => !i.value.trim());
      if (bad) { e.preventDefault(); bad.focus(); bad.classList.add('bad'); return; }
      result = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
      for (const cb of form.querySelectorAll('input[type=checkbox][name]')) result[cb.name] = cb.checked;
    };
    d.addEventListener('close', () => { resolve(result); d.remove(); });
    d.showModal();
    if (onOpen) onOpen(d);
    const f = d.querySelector('input:not([type=hidden]), select, textarea');
    if (f) f.focus();
  });
}

function dateField(name, value = '', label = 'Date') {
  return `<label class="field">${label}<input name="${name}" value="${esc(value)}" placeholder="e.g. 3 Mar 1880, about 1900, before 1850" autocomplete="off" data-date><span class="pg-date-preview muted small"></span></label>`;
}
function wireDates(d) {
  for (const i of $$('[data-date]', d)) {
    const p = i.parentElement.querySelector('.pg-date-preview');
    const upd = () => {
      const g = toGedcomDate(i.value);
      const pd = parseDate(g);
      p.textContent = !g ? '' : pd.d1 ? `Reads as: ${formatDate(g)}` : 'Not a date I understand. It will be kept as written.';
      p.classList.toggle('bad', !!g && !pd.d1);
    };
    i.addEventListener('input', upd);
    upd();
  }
}

// Places already used, for suggestions.
function placeList() {
  const set = new Map();
  for (const r of T().recs.values()) {
    if (r.stub || !/\bPLAC\b/.test(r.gedcom)) continue;
    for (const m of r.gedcom.matchAll(/^\s*\d+ PLAC (.+)$/gm)) set.set(m[1], (set.get(m[1]) || 0) + 1);
  }
  return [...set.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p).slice(0, 2000);
}
function placeField(name, value = '') {
  return `<label class="field">Place<input name="${name}" value="${esc(value)}" list="pg-places" placeholder="Town, State, Country" autocomplete="off"></label>`;
}
function ensurePlaceList() {
  let dl = document.getElementById('pg-places');
  if (!dl) { dl = document.createElement('datalist'); dl.id = 'pg-places'; document.body.append(dl); }
  dl.innerHTML = placeList().map((p) => `<option value="${esc(p)}">`).join('');
}

// Pick a person: a search box with matches. Returns an xref or null.
export function pickPerson(anchor, { title = 'Find a person', filter = null } = {}) {
  return new Promise((resolve) => {
    const el = h(`<div class="pg-picker"><input type="search" placeholder="${esc(title)}" aria-label="${esc(title)}"><div class="pg-picker-list"></div></div>`);
    let done = false;
    const pop = popover(anchor, el, { onClose: () => { if (!done) resolve(null); } });
    const input = el.querySelector('input');
    const list = el.querySelector('.pg-picker-list');
    const people = T().ofType('INDI').filter((r) => !r.stub && (!filter || filter(r.xref)));
    const show = () => {
      const q = input.value.trim().toLowerCase();
      const words = q.split(/\s+/).filter(Boolean);
      const hits = people.filter((r) => { const s = T().sum(r.xref).title.toLowerCase(); return words.every((w) => s.includes(w)); }).slice(0, 30);
      list.innerHTML = hits.map((r) => `<button type="button" class="pg-mi" data-x="${esc(r.xref)}"><span>${esc(nameOf(r.xref))}</span><span class="muted small">${esc(lifespan(r.xref))}</span></button>`).join('') || '<p class="muted small">No one found.</p>';
    };
    input.addEventListener('input', show);
    list.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (b) { done = true; closeMenus(); resolve(b.dataset.x); } });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = list.querySelector('[data-x]'); if (b) { e.preventDefault(); b.click(); } } });
    show();
    void pop;
  });
}

// ---------- Menus ----------
export function personMenu(x) {
  return [
    { label: 'Name and sex', icon: ICONS.person, onClick: () => editName(x) },
    { label: 'Add another name', icon: ICONS.plus, onClick: () => addName(x) },
    { label: 'Add a fact or event', icon: ICONS.calendar, onClick: () => addFact(x) },
    '-',
    { label: 'Add a relative', icon: ICONS.family, submenu: () => relativeMenu(x) },
    { label: 'Add a picture or document', icon: ICONS.gallery, onClick: () => addMedia(x) },
    { label: 'Cite a source', icon: ICONS.source, onClick: () => addCitation(x) },
    { label: 'Add a note', icon: ICONS.note, onClick: () => addNote(x) },
    { label: 'Add a research task', icon: ICONS.review, onClick: () => addTask(x) },
    { label: 'Census assistant', icon: ICONS.people, onClick: () => censusAssistant(x) },
    { label: 'Change the order', icon: ICONS.sort, submenu: () => [
      { label: 'Names', onClick: () => reorder(x, 'NAME', 'Order of names') },
      { label: 'Partners (families)', onClick: () => reorder(x, 'FAMS', 'Order of partners') },
      { label: 'Parents (birth and other families)', onClick: () => reorder(x, 'FAMC', 'Order of parents') },
      { label: 'Pictures and documents', onClick: () => reorder(x, 'OBJE', 'Order of pictures') },
    ] },
    '-',
    { label: 'Privacy', icon: ICONS.shield, onClick: () => setRestriction(x) },
    { label: 'Edit as GEDCOM', icon: ICONS.page, onClick: () => editRaw(x) },
    { label: 'Merge with someone else', icon: ICONS.merge, onClick: () => { location.hash = `#/t/${tid()}/tools/merge?a=${encodeURIComponent(x)}`; } },
    { label: 'Delete this person', icon: ICONS.trash, danger: true, onClick: () => deletePerson(x) },
  ];
}
export function familyMenu(f) {
  return [
    { label: 'Add an event', icon: ICONS.calendar, onClick: () => addFact(f) },
    { label: 'Change partners', icon: ICONS.people, onClick: () => editPartners(f) },
    { label: 'Add a child', icon: ICONS.plus, onClick: () => addRelative(f, 'child', f) },
    { label: 'Order of children', icon: ICONS.sort, onClick: () => reorder(f, 'CHIL', 'Order of children') },
    { label: 'Add a note', icon: ICONS.note, onClick: () => addNote(f) },
    { label: 'Add a research task', icon: ICONS.review, onClick: () => addTask(f) },
    { label: 'Add a picture or document', icon: ICONS.gallery, onClick: () => addMedia(f) },
    { label: 'Cite a source', icon: ICONS.source, onClick: () => addCitation(f) },
    { label: 'Privacy', icon: ICONS.shield, onClick: () => setRestriction(f) },
    { label: 'Edit as GEDCOM', icon: ICONS.page, onClick: () => editRaw(f) },
    { label: 'Delete this family', icon: ICONS.trash, danger: true, onClick: () => deleteFamily(f) },
  ];
}
export function relativeMenu(x) {
  return [
    { label: 'Parents', onClick: () => addRelative(x, 'parents') },
    { label: 'Partner or spouse', onClick: () => addRelative(x, 'spouse') },
    { label: 'Child', onClick: () => addRelative(x, 'child') },
    { label: 'Brother or sister', onClick: () => addRelative(x, 'sibling') },
  ];
}

// ---------- Names ----------
function nameFields(nm = {}, sex = 'U', { withSex = true, withType = false } = {}) {
  return `<div class="pg-grid2">
    <label class="field">Given names<input name="given" value="${esc(nm.given || '')}" autocomplete="off"></label>
    <label class="field">Surname<input name="surname" value="${esc(nm.surname || '')}" autocomplete="off"></label>
    <label class="field">Title before the name<input name="prefix" value="${esc(nm.prefix || '')}" placeholder="Dr, Rev" autocomplete="off"></label>
    <label class="field">Suffix<input name="suffix" value="${esc(nm.suffix || '')}" placeholder="Jr, III" autocomplete="off"></label>
    <label class="field">Nickname<input name="nick" value="${esc(nm.nick || '')}" autocomplete="off"></label>
    ${withSex ? `<label class="field">Sex<select name="sex">${[['M', 'Male'], ['F', 'Female'], ['X', 'Other'], ['U', 'Unknown']].map(([v, l]) => `<option value="${v}"${sex === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
    ${withType ? `<label class="field">Kind of name<select name="type">${[['', 'Other'], ['birth', 'Birth name'], ['married', 'Married name'], ['aka', 'Also known as'], ['immigrant', 'Name after migrating'], ['religious', 'Religious name']].map(([v, l]) => `<option value="${v}"${nm.type === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
  </div>`;
}
function nameNode(v, old) {
  const n = old ? clone(old) : node('NAME');
  n.value = `${v.given || ''} /${v.surname || ''}/${v.suffix ? ` ${v.suffix}` : ''}`.trim();
  setChild(n, 'GIVN', v.given); setChild(n, 'SURN', v.surname); setChild(n, 'NPFX', v.prefix); setChild(n, 'NSFX', v.suffix); setChild(n, 'NICK', v.nick);
  if (v.type !== undefined) setChild(n, 'TYPE', v.type);
  return n;
}

export async function editName(x) {
  const n = T().node(x);
  const nn = find(n, 'NAME');
  const nm = parseName(nn ? nn.value : '', nn);
  const v = await formDialog('Name and sex', nameFields(nm, first(n, 'SEX') || 'U'));
  if (!v) return;
  const next = clone(n);
  const i = next.children.findIndex((c) => c.tag === 'NAME');
  const newName = nameNode(v, i >= 0 ? next.children[i] : null);
  if (i >= 0) next.children[i] = newName; else next.children.unshift(newName);
  setChild(next, 'SEX', v.sex === 'U' ? 'U' : v.sex);
  await send([put(x, next)], 'Name');
}

// ---------- Change the order of names, partners, parents, children or pictures ----------
function orderLabel(x, n) {
  const t = T();
  if (n.tag === 'NAME') return n.value.replace(/\//g, '').trim() + (first(n, 'TYPE') ? ` (${first(n, 'TYPE')})` : '');
  const y = ptr(n.value);
  if (n.tag === 'CHIL') return `${nameOf(y)} ${lifespan(y)}`;
  if (n.tag === 'FAMS') { const sp = t.spouse(y, x); return sp ? `With ${nameOf(sp)} ${lifespan(sp)}` : 'Family with no partner'; }
  if (n.tag === 'FAMC') { const f = t.family(y); return f ? [f.husb, f.wife].filter(Boolean).map((p) => nameOf(p)).join(' and ') || 'Unknown parents' : y; }
  return nameOf(y) || y;
}
function orderDate(n) { const y = ptr(n.value); if (!y) return Infinity; if (n.tag === 'CHIL') { const b = birthOf(y); return b && b.d1 ? b.d1.min : Infinity; } const f = T().family(y); return f && f.marr != null ? f.marr : Infinity; }

async function reorder(x, tag, title) {
  const node = clone(T().node(x));
  const items = node.children.filter((c) => c.tag === tag);
  if (items.length < 2) { toast('There is only one, so there is nothing to put in order.'); return; }
  const li = (n, i) => `<li data-i="${i}"><span>${esc(orderLabel(x, n))}</span><span class="pg-grow"></span><button type="button" class="icon-btn small" data-mv="-1" aria-label="Move up">↑</button><button type="button" class="icon-btn small" data-mv="1" aria-label="Move down">↓</button></li>`;
  let order = items.map((_, i) => i);
  const v = await formDialog(title, `<ol class="pg-order">${items.map(li).join('')}</ol>${['CHIL', 'FAMS'].includes(tag) ? '<button type="button" class="btn small" data-bydate>Sort by date</button>' : ''}<input type="hidden" name="order">`, {
    onOpen: (d) => {
      const ol = d.querySelector('.pg-order');
      const save = () => { order = [...ol.children].map((e) => Number(e.dataset.i)); d.querySelector('[name=order]').value = order.join(','); };
      save();
      ol.onclick = (e) => { const b = e.target.closest('[data-mv]'); if (!b) return; const row = b.closest('li'); if (b.dataset.mv === '-1' && row.previousElementSibling) row.previousElementSibling.before(row); else if (b.dataset.mv === '1' && row.nextElementSibling) row.nextElementSibling.after(row); b.focus(); save(); };
      const bd = d.querySelector('[data-bydate]');
      if (bd) bd.onclick = () => { [...ol.children].sort((a, b) => orderDate(items[a.dataset.i]) - orderDate(items[b.dataset.i])).forEach((e) => ol.append(e)); save(); };
    },
  });
  if (!v) return;
  const want = v.order.split(',').map(Number);
  if (want.every((n, i) => n === i)) return;
  let k = 0;
  node.children = node.children.map((c) => (c.tag === tag ? items[want[k++]] : c));
  await send([put(x, node)], title);
}

async function addName(x) {
  const v = await formDialog('Add another name', nameFields({}, 'U', { withSex: false, withType: true }));
  if (!v) return;
  const next = clone(T().node(x));
  const lastName = next.children.map((c) => c.tag).lastIndexOf('NAME');
  next.children.splice(lastName + 1, 0, nameNode(v));
  await send([put(x, next)], 'Name');
}

// ---------- Facts ----------
function factForm(tag, f, isFam) {
  const tags = isFam ? FAM_FACTS : INDI_FACTS;
  const sources = T().ofType('SOUR').filter((r) => !r.stub);
  const cite = f ? find(f, 'SOUR') : null;
  return `<div class="pg-grid2">
    <label class="field">What<select name="tag">${tags.map((t) => `<option value="${t}"${t === tag ? ' selected' : ''}>${esc(factLabel(t))}</option>`).join('')}</select></label>
    <label class="field">Type or description<input name="type" value="${esc(f ? first(f, 'TYPE') : '')}" placeholder="for 'Event' and 'Fact'" autocomplete="off"></label>
    <label class="field full">Details<input name="value" value="${esc(f && f.value !== 'Y' ? f.value : '')}" placeholder="e.g. the occupation, the title" autocomplete="off"></label>
    ${dateField('date', f ? first(f, 'DATE') : '')}
    ${placeField('place', f ? first(f, 'PLAC') : '')}
    <label class="field">Age at the time<input name="age" value="${esc(f ? first(f, 'AGE') : '')}" autocomplete="off"></label>
    <label class="field">Cause<input name="cause" value="${esc(f ? first(f, 'CAUS') : '')}" autocomplete="off"></label>
    <label class="field full">Note<textarea name="note" rows="2">${esc(f ? first(f, 'NOTE') : '')}</textarea></label>
    <label class="field">Source<select name="sour"><option value="">None</option>${sources.map((s) => `<option value="${esc(s.xref)}"${cite && ptr(cite.value) === s.xref ? ' selected' : ''}>${esc(nameOf(s.xref)).slice(0, 80)}</option>`).join('')}</select></label>
    <label class="field">Where in the source<input name="page" value="${esc(cite ? first(cite, 'PAGE') : '')}" placeholder="page, entry, folio" autocomplete="off"></label>
    <label class="pg-switch full"><input type="checkbox" name="private"${f && /confidential|privacy/.test(first(f, 'RESN')) ? ' checked' : ''}> Only family members can see this fact</label>
  </div>`;
}
function factNode(v, old) {
  const n = old ? clone(old) : node(v.tag);
  n.tag = v.tag;
  const keep = new Set(['DATE', 'PLAC', 'AGE', 'CAUS', 'TYPE', 'NOTE', 'RESN']);
  n.value = v.value || (['BIRT', 'DEAT', 'MARR', 'CHR', 'BURI', 'DIV'].includes(v.tag) && !v.date && !v.place ? 'Y' : '');
  const date = toGedcomDate(v.date);
  const others = n.children.filter((c) => !keep.has(c.tag) && c.tag !== 'SOUR');
  const plac = find(n, 'PLAC');
  const kids = [];
  if (v.type) kids.push(node('TYPE', v.type));
  if (date) kids.push(node('DATE', date));
  if (v.place) kids.push(plac ? { ...plac, value: v.place } : node('PLAC', v.place));
  if (v.age) kids.push(node('AGE', v.age));
  if (v.cause) kids.push(node('CAUS', v.cause));
  if (v.note) kids.push(node('NOTE', v.note));
  if (v.private) kids.push(node('RESN', 'privacy'));
  const oldSour = old ? all(old, 'SOUR') : [];
  const sours = oldSour.slice(1);
  if (v.sour) { const s = oldSour[0] && ptr(oldSour[0].value) === v.sour ? clone(oldSour[0]) : node('SOUR', `@${v.sour}@`); setChild(s, 'PAGE', v.page); sours.unshift(s); }
  n.children = [...kids, ...others, ...sours];
  return n;
}

export async function addFact(x) {
  ensurePlaceList();
  const isFam = rec(x).type === 'FAM';
  const v = await formDialog(isFam ? 'Add an event' : 'Add a fact or event', factForm(isFam ? 'MARR' : 'OCCU', null, isFam), { wide: true, onOpen: wireDates });
  if (!v) return;
  const next = clone(T().node(x));
  next.children.push(factNode(v));
  await send([put(x, next)], factLabel(v.tag, v.type));
}

export async function editFact(x, i) {
  ensurePlaceList();
  const n = T().node(x);
  const f = n.children[i];
  if (!f) return;
  const isFam = rec(x).type === 'FAM';
  const v = await formDialog(`Edit ${factLabel(f.tag, first(f, 'TYPE')).toLowerCase()}`, factForm(f.tag, f, isFam), { wide: true, danger: 'Delete', onOpen: wireDates });
  if (!v) return;
  const next = clone(n);
  if (v.danger) {
    if (!await confirmDialog('Delete this fact?', `${factLabel(f.tag)} will be removed.`, { ok: 'Delete', danger: true })) return;
    next.children.splice(i, 1);
  } else next.children[i] = factNode(v, f);
  await send([put(x, next)], factLabel(f.tag));
}

// ---------- Relatives ----------
function newPersonFields(sex = 'U', { surname = '' } = {}) {
  return `<div class="pg-grid2">
    <label class="field">Given names<input name="given" autocomplete="off"></label>
    <label class="field">Surname<input name="surname" value="${esc(surname)}" autocomplete="off"></label>
    <label class="field">Sex<select name="sex">${[['M', 'Male'], ['F', 'Female'], ['X', 'Other'], ['U', 'Unknown']].map(([v, l]) => `<option value="${v}"${sex === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <span></span>
    ${dateField('bdate', '', 'Born')}${placeField('bplace')}
    ${dateField('ddate', '', 'Died')}${placeField('dplace')}
    <label class="pg-switch full"><input type="checkbox" name="dead"> Has died (even if the date isn't known)</label>
  </div>`;
}
function personFromForm(xref, v, links) {
  const n = node('INDI');
  n.xref = xref;
  n.children.push(nameNode({ given: v.given, surname: v.surname }));
  n.children.push(node('SEX', v.sex || 'U'));
  const bd = toGedcomDate(v.bdate);
  if (bd || v.bplace) n.children.push(node('BIRT', '', [...(bd ? [node('DATE', bd)] : []), ...(v.bplace ? [node('PLAC', v.bplace)] : [])]));
  const dd = toGedcomDate(v.ddate);
  if (dd || v.dplace) n.children.push(node('DEAT', '', [...(dd ? [node('DATE', dd)] : []), ...(v.dplace ? [node('PLAC', v.dplace)] : [])]));
  else if (v.dead) n.children.push(node('DEAT', 'Y'));
  for (const [tag, val] of links) n.children.push(node(tag, `@${val}@`));
  return n;
}
const famNode = (xref, { husb, wife, chil = [] }) => { const n = node('FAM'); n.xref = xref; if (husb) n.children.push(node('HUSB', `@${husb}@`)); if (wife) n.children.push(node('WIFE', `@${wife}@`)); for (const c of chil) n.children.push(node('CHIL', `@${c}@`)); return n; };
const addLink = (n, tag, val) => { if (!n.children.some((c) => c.tag === tag && ptr(c.value) === val)) n.children.push(node(tag, `@${val}@`)); return n; };

// The surname filled in for a new relative, by the tree's surname tradition (Tree settings).
// kind: child (fam = the family) | father | mother (of x).
function surnameFor(kind, { fam = null, x = null } = {}) {
  const t = T();
  const trad = (state.info && state.info.settings && state.info.settings.surnameTradition) || 'paternal';
  const sur = (p) => (p && t.has(p) && !t.get(p).stub ? parseName(first(t.node(p), 'NAME'), find(t.node(p), 'NAME')).surname || '' : '');
  const giv = (p) => (p && t.has(p) && !t.get(p).stub ? (parseName(first(t.node(p), 'NAME'), find(t.node(p), 'NAME')).given || '').split(/\s+/)[0] : '');
  const words = (w) => w.split(/\s+/).filter(Boolean);
  if (trad === 'none') return '';
  if (kind === 'child') {
    const f = fam && t.family(fam) ? t.family(fam) : {};
    const dad = sur(f.husb); const mum = sur(f.wife);
    if (trad === 'matrilineal') return mum;
    if (trad === 'spanish') return [words(dad)[0], words(mum)[0]].filter(Boolean).join(' ');
    if (trad === 'portuguese') return [words(mum).slice(-1)[0], words(dad).slice(-1)[0]].filter(Boolean).join(' ');
    if (trad === 'icelandic') return giv(f.husb) ? `${giv(f.husb)}sson` : '';
    return dad || mum;
  }
  const own = words(sur(x));
  if (trad === 'paternal') return kind === 'father' ? own.join(' ') : '';
  if (trad === 'matrilineal') return kind === 'mother' ? own.join(' ') : '';
  if (trad === 'spanish') return kind === 'father' ? own[0] || '' : own[1] || '';
  if (trad === 'portuguese') return kind === 'father' ? own.slice(-1)[0] || '' : own.length > 1 ? own[0] : '';
  return '';
}

// kind: parents | spouse | child | sibling. For child, famId picks the family (or the
// person's only family; a new one is made if needed).
export async function addRelative(x, kind, famId) {
  ensurePlaceList();
  const t = T();
  const isFam = rec(x).type === 'FAM';
  const sexOf = (p) => (t.person(p) || {}).sex;
  const surname = isFam ? '' : (parseName(first(t.node(x), 'NAME'), find(t.node(x), 'NAME')).surname || '');
  const titles = { parents: `Add parents of ${nameOf(x)}`, spouse: `Add a partner for ${nameOf(x)}`, child: `Add a child to ${nameOf(x)}`, sibling: `Add a brother or sister of ${nameOf(x)}` };
  let inner = '';
  if (kind === 'parents') {
    inner = `<div class="pg-two"><fieldset><legend>Father</legend>${newPersonFields('M', { surname: isFam ? '' : surnameFor('father', { x }) }).replace(/name="/g, 'name="f_')}</fieldset><fieldset><legend>Mother</legend>${newPersonFields('F', { surname: isFam ? '' : surnameFor('mother', { x }) }).replace(/name="/g, 'name="m_')}</fieldset></div>
      <p class="muted small">Leave a side empty if it's not known. To link someone already in the tree, use <button type="button" class="btn small ghost" data-link>Link an existing person</button></p>`;
  } else {
    const fams = isFam ? [x] : t.fams(x);
    const famChoice = kind === 'child' && !isFam && fams.length > 1
      ? `<label class="field">With<select name="fam">${fams.map((f) => `<option value="${esc(f)}"${f === famId ? ' selected' : ''}>${esc(t.spouse(f, x) ? nameOf(t.spouse(f, x)) : 'Unknown partner')}</option>`).join('')}</select></label>` : '';
    inner = `${famChoice}${newPersonFields(kind === 'spouse' ? (sexOf(x) === 'M' ? 'F' : sexOf(x) === 'F' ? 'M' : 'U') : 'U', { surname: kind === 'spouse' ? '' : kind === 'sibling' ? (t.birthFamily(x) ? surnameFor('child', { fam: t.birthFamily(x) }) : surname) : surnameFor('child', { fam: isFam ? x : (famId || fams[0]) }) || (isFam ? '' : surname) })}
      ${kind === 'spouse' ? dateField('mdate', '', 'Married') + placeField('mplace') : ''}
      <p class="muted small">Already in the tree? <button type="button" class="btn small ghost" data-link>Link an existing person</button></p>`;
  }
  let linked = null;
  const v = await formDialog(titles[kind], inner, { wide: true, ok: 'Add', onOpen: (d) => {
    wireDates(d);
    const b = d.querySelector('[data-link]');
    if (b) b.onclick = async () => {
      const p = await pickPerson(b, { title: 'Search the tree' });
      if (p) { linked = p; d.querySelector('form').requestSubmit(); }
    };
  } });
  if (!v) return;
  const ops = [];
  const nx = (() => { let i = 0; return () => `NEW${++i}`; })();
  const newPerson = (vals, links) => { const id = nx(); ops.push({ op: 'put', xref: id, gedcom: write(touch(personFromForm(id, vals, links))) }); return id; };
  const sub = (prefix) => Object.fromEntries(Object.entries(v).filter(([k]) => k.startsWith(prefix)).map(([k, val]) => [k.slice(prefix.length), val]));
  const hasName = (o) => o.given || o.surname;
  const edits = new Map(); // xref -> node being changed
  const ed = (id) => { if (!edits.has(id)) edits.set(id, clone(t.node(id))); return edits.get(id); };

  if (kind === 'parents') {
    let fam = t.birthFamily(x);
    const f = sub('f_'); const m = sub('m_');
    let famNew = null;
    if (!fam) { famNew = nx(); fam = famNew; }
    let father = linked && sexOf(linked) !== 'F' ? linked : null;
    let mother = linked && sexOf(linked) === 'F' ? linked : null;
    if (!father && hasName(f)) father = newPerson({ ...f, sex: f.sex || 'M' }, [['FAMS', fam]]);
    if (!mother && hasName(m)) mother = newPerson({ ...m, sex: m.sex || 'F' }, [['FAMS', fam]]);
    if (!father && !mother) { toast('Give at least one parent a name'); return; }
    if (linked) addLink(ed(linked), 'FAMS', fam);
    if (famNew) {
      ops.push({ op: 'put', xref: famNew, gedcom: write(touch(famNode(famNew, { husb: father, wife: mother, chil: [x] }))) });
      addLink(ed(x), 'FAMC', famNew);
    } else {
      const fn = ed(fam);
      const cur = t.family(fam);
      if (father && cur.husb && cur.husb !== father) { toast('That family already has a father. Use "Change partners" on the family.'); return; }
      if (mother && cur.wife && cur.wife !== mother) { toast('That family already has a mother. Use "Change partners" on the family.'); return; }
      if (father) addLink(fn, 'HUSB', father);
      if (mother) addLink(fn, 'WIFE', mother);
    }
  } else if (kind === 'spouse') {
    const famNew = nx();
    const other = linked || newPerson(v, [['FAMS', famNew]]);
    if (linked) addLink(ed(linked), 'FAMS', famNew);
    const meMale = sexOf(x) === 'M' || (sexOf(x) !== 'F' && sexOf(other) === 'F');
    const fn = famNode(famNew, meMale ? { husb: x, wife: other } : { husb: other, wife: x });
    const md = toGedcomDate(v.mdate);
    if (md || v.mplace) fn.children.push(node('MARR', '', [...(md ? [node('DATE', md)] : []), ...(v.mplace ? [node('PLAC', v.mplace)] : [])]));
    ops.push({ op: 'put', xref: famNew, gedcom: write(touch(fn)) });
    addLink(ed(x), 'FAMS', famNew);
  } else if (kind === 'child') {
    let fam = isFam ? x : (v.fam || famId || t.fams(x)[0]);
    let famNew = null;
    if (!fam) {
      famNew = nx(); fam = famNew;
      ops.push({ op: 'put', xref: famNew, gedcom: '' }); // filled below
      addLink(ed(x), 'FAMS', famNew);
    }
    const child = linked || newPerson(v, [['FAMC', fam]]);
    if (linked) addLink(ed(linked), 'FAMC', fam);
    if (famNew) {
      const fn = famNode(famNew, sexOf(x) === 'F' ? { wife: x, chil: [child] } : { husb: x, chil: [child] });
      ops.find((o) => o.xref === famNew).gedcom = write(touch(fn));
    } else addLink(ed(fam), 'CHIL', child);
  } else if (kind === 'sibling') {
    let fam = t.birthFamily(x);
    let famNew = null;
    if (!fam) { famNew = nx(); fam = famNew; addLink(ed(x), 'FAMC', famNew); }
    const sib = linked || newPerson(v, [['FAMC', fam]]);
    if (linked) addLink(ed(linked), 'FAMC', fam);
    if (famNew) ops.push({ op: 'put', xref: famNew, gedcom: write(touch(famNode(famNew, { chil: [x, sib] }))) });
    else addLink(ed(fam), 'CHIL', sib);
  }
  for (const [id, n] of edits) ops.push(put(id, n));
  const res = await send(ops, kind === 'parents' ? 'Parents' : kind === 'spouse' ? 'Partner' : kind === 'child' ? 'Child' : 'Sibling');
  if (res && res.status === 'accepted' && !linked) {
    const made = Object.values(res.map || {}).find((id) => /^I/.test(id));
    if (made) toast('Added.', { action: 'Open', onAction: () => { location.hash = `#/t/${tid()}/x/${made}`; } });
  }
}

async function editPartners(f) {
  const fam = T().family(f);
  const v = await formDialog('Partners', `<p class="muted small">Pick who the partners in this family are.</p>
    <div class="pg-grid2"><div class="field">First partner<div class="pg-row"><span data-who="husb">${fam.husb ? esc(nameOf(fam.husb)) : '<span class="muted">Nobody</span>'}</span><button type="button" class="btn small" data-pick="husb">Change</button><button type="button" class="btn small ghost" data-clear="husb">Clear</button></div></div>
    <div class="field">Second partner<div class="pg-row"><span data-who="wife">${fam.wife ? esc(nameOf(fam.wife)) : '<span class="muted">Nobody</span>'}</span><button type="button" class="btn small" data-pick="wife">Change</button><button type="button" class="btn small ghost" data-clear="wife">Clear</button></div></div></div>
    <input type="hidden" name="husb" value="${esc(fam.husb || '')}"><input type="hidden" name="wife" value="${esc(fam.wife || '')}">`, { onOpen: (d) => {
    d.addEventListener('click', async (e) => {
      const pk = e.target.closest('[data-pick]'); const cl = e.target.closest('[data-clear]');
      const side = (pk || cl || {}).dataset ? (pk ? pk.dataset.pick : cl ? cl.dataset.clear : null) : null;
      if (!side) return;
      const p = pk ? await pickPerson(pk) : '';
      if (pk && !p) return;
      d.querySelector(`input[name=${side}]`).value = p;
      d.querySelector(`[data-who=${side}]`).innerHTML = p ? esc(nameOf(p)) : '<span class="muted">Nobody</span>';
    });
  } });
  if (!v) return;
  const ops = [];
  const next = clone(T().node(f));
  const edits = new Map();
  const ed = (id) => { if (!edits.has(id)) edits.set(id, clone(T().node(id))); return edits.get(id); };
  for (const side of ['husb', 'wife']) {
    const old = fam[side]; const nw = v[side];
    if (old === nw) continue;
    next.children = next.children.filter((c) => c.tag !== side.toUpperCase());
    if (nw) next.children.unshift(node(side.toUpperCase(), `@${nw}@`));
    if (old) { const o = ed(old); o.children = o.children.filter((c) => !(c.tag === 'FAMS' && ptr(c.value) === f)); }
    if (nw) addLink(ed(nw), 'FAMS', f);
  }
  ops.push(put(f, next));
  for (const [id, n] of edits) ops.push(put(id, n));
  await send(ops, 'Partners');
}

// ---------- Media ----------
function randomName() { return [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(16).padStart(2, '0')).join(''); }

// A small JPEG preview made in the browser (the server has no image tools).
export async function makeThumb(file, size = 320) {
  if (!/^image\//.test(file.type) || /heic|heif|tiff/.test(file.type)) return null;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, size / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
  } catch { return null; }
}

export async function uploadFile(path, file, { thumbToo = true } = {}) {
  await api('PUT', `/trees/${tid()}/media?path=${encodeURIComponent(path)}`, file, { headers: { 'content-type': file.type || 'application/octet-stream' } });
  if (thumbToo) {
    const th = await makeThumb(file);
    if (th) await api('PUT', `/trees/${tid()}/media?path=${encodeURIComponent(path)}&thumb=1`, th, { headers: { 'content-type': 'image/jpeg' } });
  }
}

export async function addMedia(x) {
  const v = await formDialog('Add pictures or documents', `<label class="field">Files<input type="file" name="files" multiple accept="image/*,application/pdf,audio/*,video/*" required></label>
    <label class="field">Title<input name="title" placeholder="e.g. Wedding, 1906" autocomplete="off"></label>
    ${dateField('date', '', 'Date taken')}
    <label class="pg-switch"><input type="checkbox" name="prim"> Use as the main picture</label>`, { ok: 'Upload', onOpen: wireDates });
  if (!v) return;
  const files = [...document.querySelectorAll('dialog input[type=file]')].pop();
  const list = v.files instanceof File ? null : null;
  void list;
  const chosen = files && files.files ? [...files.files] : [];
  if (!chosen.length) return;
  toast(`Uploading ${chosen.length} file${chosen.length > 1 ? 's' : ''}…`, { ms: 60000 });
  const ops = [];
  const next = clone(T().node(x));
  let i = 0;
  for (const file of chosen) {
    const path = `uploads/${randomName()}-${file.name.replace(/[^\w.-]+/g, '_').slice(-80)}`;
    try { await uploadFile(path, file); } catch (err) { toast(`${file.name}: ${err.message}`); return; }
    const id = `NEW${++i}`;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const m = node('OBJE'); m.xref = id;
    const fileNode = node('FILE', path, [node('FORM', ext, [node('TYPE', /^image/.test(file.type) ? 'photo' : 'document')])]);
    if (v.title) fileNode.children.push(node('TITL', chosen.length > 1 ? `${v.title} (${i})` : v.title));
    m.children.push(fileNode);
    const d = toGedcomDate(v.date);
    if (d) m.children.push(node('_DATE', d));
    ops.push({ op: 'put', xref: id, gedcom: write(touch(m)) });
    next.children.push(node('OBJE', `@${id}@`, v.prim && i === 1 ? [node('_PRIM', 'Y')] : []));
    if (v.prim && i === 1) for (const o of next.children) if (o.tag === 'OBJE' && ptr(o.value) !== id) o.children = o.children.filter((c) => c.tag !== '_PRIM');
  }
  ops.push(put(x, next));
  await send(ops, chosen.length > 1 ? 'Pictures' : 'Picture');
}

export async function editMediaRecord(m) {
  const n = T().node(m);
  const f = find(n, 'FILE');
  const v = await formDialog('Edit media', `<label class="field">Title<input name="title" value="${esc(first(n, 'TITL') || (f ? first(f, 'TITL') : ''))}"></label>
    ${dateField('date', first(n, '_DATE'), 'Date')}
    <label class="field">Note<textarea name="note" rows="3">${esc(first(n, 'NOTE'))}</textarea></label>
    <label class="field">Replace the file<input type="file" name="file"></label>`, { onOpen: wireDates, danger: atLeast('reviewer') ? 'Delete' : null });
  if (!v) return;
  if (v.danger) return deleteRecordAndLinks(m, 'Media');
  const next = clone(n);
  const fn = find(next, 'FILE');
  if (fn) { setChild(fn, 'TITL', v.title); next.children = next.children.filter((c) => c.tag !== 'TITL'); } else setChild(next, 'TITL', v.title);
  setChild(next, '_DATE', toGedcomDate(v.date));
  setChild(next, 'NOTE', v.note);
  const input = [...document.querySelectorAll('dialog input[type=file]')].pop();
  const file = input && input.files && input.files[0];
  if (file && fn) {
    const path = `uploads/${randomName()}-${file.name.replace(/[^\w.-]+/g, '_').slice(-80)}`;
    await uploadFile(path, file);
    fn.value = path;
  }
  await send([put(m, next)], 'Media');
}

// ---------- Sources, notes ----------
export async function addCitation(x) {
  const sources = T().ofType('SOUR').filter((r) => !r.stub).sort((a, b) => nameOf(a.xref).localeCompare(nameOf(b.xref)));
  const v = await formDialog('Cite a source', `<label class="field">Source<select name="sour"><option value="">A new source…</option>${sources.map((s) => `<option value="${esc(s.xref)}">${esc(nameOf(s.xref)).slice(0, 90)}</option>`).join('')}</select></label>
    <div class="pg-new-src"><label class="field">New source title<input name="title" placeholder="e.g. 1911 England census"></label><label class="field">Author or publisher<input name="auth"></label></div>
    <label class="field">Where in the source<input name="page" placeholder="page, entry, folio, URL"></label>
    <label class="field">Text from the source<textarea name="text" rows="3"></textarea></label>
    <label class="field">How reliable<select name="quay"><option value="">Not said</option><option value="3">Primary evidence</option><option value="2">Secondary evidence</option><option value="1">Questionable</option><option value="0">Unreliable</option></select></label>`, { onOpen: (d) => {
    const sel = d.querySelector('select[name=sour]'); const box = d.querySelector('.pg-new-src');
    const upd = () => { box.hidden = !!sel.value; }; sel.onchange = upd; upd();
  } });
  if (!v) return;
  const ops = [];
  let sx = v.sour;
  if (!sx) {
    if (!v.title) { toast('Give the new source a title'); return; }
    sx = 'NEW1';
    const s = node('SOUR'); s.xref = sx; s.children.push(node('TITL', v.title)); if (v.auth) s.children.push(node('AUTH', v.auth));
    ops.push({ op: 'put', xref: sx, gedcom: write(touch(s)) });
  }
  const next = clone(T().node(x));
  const c = node('SOUR', `@${sx}@`);
  if (v.page) c.children.push(node('PAGE', v.page));
  if (v.text) c.children.push(node('DATA', '', [node('TEXT', v.text)]));
  if (v.quay) c.children.push(node('QUAY', v.quay));
  next.children.push(c);
  ops.push(put(x, next));
  await send(ops, 'Citation');
}

// Research tasks: webtrees' _TODO fact ("1 _TODO text / 2 DATE / 2 _WT_USER / 2 _WT_DONE Y").
export async function addTask(x, i = null) {
  const n = T().node(x);
  const old = i != null ? n.children[i] : null;
  const v = await formDialog(old ? 'Research task' : 'Add a research task', `<label class="field">What needs finding out<textarea name="text" rows="3" required>${esc(old ? old.value : '')}</textarea></label>
    ${dateField('date', old ? first(old, 'DATE') : '', 'Date (optional)')}
    ${old ? `<label class="pg-switch"><input type="checkbox" name="done"${first(old, '_WT_DONE') ? ' checked' : ''}> Done</label>` : ''}`, { danger: old ? 'Delete' : null, onOpen: wireDates });
  if (!v) return;
  const next = clone(n);
  if (v.danger) next.children.splice(i, 1);
  else {
    const t = node('_TODO', v.text.replace(/\n+/g, ' '), []);
    const d = toGedcomDate(v.date);
    if (d) t.children.push(node('DATE', d));
    t.children.push(node('_WT_USER', state.me.name || state.me.email));
    if (v.done) t.children.push(node('_WT_DONE', 'Y'));
    if (old) next.children[i] = t; else next.children.push(t);
  }
  await send([put(x, next)], 'Research task');
}

// A note on this record, or a shared note (a NOTE record that several people can point to).
export async function addNote(x) {
  const shared = T().ofType('NOTE').filter((r) => !r.stub).map((r) => r.xref).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const v = await formDialog('Add a note', `<label class="field">Note <span class="muted small">You can use **bold**, *italic*, lists and links.</span><textarea name="note" rows="6"></textarea></label>
    <label class="pg-switch"><input type="checkbox" name="share"> Make it a shared note, so other people can use the same note</label>
    ${shared.length ? `<label class="field">Or link a shared note<select name="link"><option value="">No</option>${shared.map((n) => `<option value="${esc(n)}">${esc(nameOf(n).slice(0, 80))}</option>`).join('')}</select></label>` : ''}`, { wide: true });
  if (!v || (!v.note && !v.link)) return;
  const next = clone(T().node(x));
  const ops = [];
  if (v.link) next.children.push(node('NOTE', `@${v.link}@`));
  else if (v.share) {
    const nn = node('NOTE', v.note); nn.xref = 'NEW1';
    ops.push({ op: 'put', xref: 'NEW1', gedcom: write(touch(nn)) });
    next.children.push(node('NOTE', '@NEW1@'));
  } else next.children.push(node('NOTE', v.note));
  ops.push(put(x, next));
  await send(ops, 'Note');
}

// ---------- Census assistant (webtrees): one census, a whole household ----------
// Adds a census event to everyone in the household, all pointing at one shared note that holds
// the transcription, and cites a source if you pick one.
export const CENSUSES = [
  ...['6 JUN 1841', '30 MAR 1851', '7 APR 1861', '2 APR 1871', '3 APR 1881', '5 APR 1891', '31 MAR 1901', '2 APR 1911', '19 JUN 1921'].map((d) => ({ d, label: `England and Wales, ${d.slice(-4)}`, place: 'England' })),
  ...['6 JUN 1841', '31 MAR 1851', '7 APR 1861', '2 APR 1871', '3 APR 1881', '5 APR 1891', '31 MAR 1901', '2 APR 1911', '19 JUN 1921'].map((d) => ({ d, label: `Scotland, ${d.slice(-4)}`, place: 'Scotland' })),
  ...['31 MAR 1901', '2 APR 1911'].map((d) => ({ d, label: `Ireland, ${d.slice(-4)}`, place: 'Ireland' })),
  { d: '29 SEP 1939', label: '1939 Register (England and Wales)', place: 'England' },
  ...['1 JUN 1850', '1 JUN 1860', '1 JUN 1870', '1 JUN 1880', '1 JUN 1900', '15 APR 1910', '1 JAN 1920', '1 APR 1930', '1 APR 1940', '1 APR 1950'].map((d) => ({ d, label: `United States, ${d.slice(-4)}`, place: 'USA' })),
  ...['1851', '1861', '1871', '1881', '1891', '1901', '1911', '1921'].map((y) => ({ d: y, label: `Canada, ${y}`, place: 'Canada' })),
  ...['1 JUN 1851', '1 JUN 1861', '1 JUN 1871', '1 JUN 1881', '1 JUN 1891'].map((d) => ({ d, label: `Victoria (statistics only), ${d.slice(-4)}`, place: 'Victoria, Australia' })),
];

export async function censusAssistant(x) {
  const t = T();
  const household = [x];
  for (const f of t.fams(x)) { const fam = t.family(f); const sp = t.spouse(f, x); if (sp) household.push(sp); household.push(...fam.chil); }
  const seen = new Set();
  const list = household.filter((y) => y && !seen.has(y) && seen.add(y) && !t.get(y).stub);
  const sources = t.ofType('SOUR').filter((r) => !r.stub).map((r) => r.xref).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const rel = (y) => (y === x ? 'Head' : t.spouses(x).includes(y) ? sexOf(y) === 'F' ? 'Wife' : sexOf(y) === 'M' ? 'Husband' : 'Spouse' : t.children(x).includes(y) ? sexOf(y) === 'F' ? 'Daughter' : sexOf(y) === 'M' ? 'Son' : 'Child' : '');
  const row = (y) => `<tr data-y="${esc(y)}"><td><label class="pg-switch"><input type="checkbox" name="in-${esc(y)}" checked> ${esc(nameOf(y))}</label></td>
    <td><input name="rel-${esc(y)}" value="${esc(rel(y))}" size="9"></td><td><input name="age-${esc(y)}" size="3" data-age="${esc(y)}"></td><td><input name="occ-${esc(y)}" size="12"></td><td><input name="bp-${esc(y)}" size="14" value="${esc((t.node(y) && first(find(t.node(y), 'BIRT') || { children: [] }, 'PLAC')) || '')}"></td></tr>`;
  const v = await formDialog('Census assistant', `<p class="muted small">Record one census for a whole household. Everyone ticked gets a census event, sharing one note with the transcription.</p>
    <label class="field">Census<select name="census">${CENSUSES.map((c, i) => `<option value="${i}">${esc(c.label)}</option>`).join('')}<option value="other">Another date…</option></select></label>
    <div class="pg-grid2"><label class="field">Date (if another)<input name="date" placeholder="e.g. 1866"></label><label class="field">Address or place<input name="place" placeholder="12 High St, Ballarat, Victoria, Australia" required></label></div>
    <div class="pg-grid2"><label class="field">Source<select name="sour"><option value="">None</option>${sources.map((y) => `<option value="${esc(y)}">${esc(nameOf(y).slice(0, 70))}</option>`).join('')}</select></label><label class="field">Where in the source (piece, folio, page)<input name="page"></label></div>
    <table class="pg-table pg-census"><thead><tr><th>Person</th><th>Relation</th><th>Age</th><th>Occupation</th><th>Born in</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table>
    <label class="field">Other notes<textarea name="extra" rows="2"></textarea></label>`, { wide: true, ok: 'Add the census',
    onOpen: (d) => {
      const fill = () => {
        const sel = d.querySelector('[name=census]').value;
        const date = parseDate(sel === 'other' ? toGedcomDate(d.querySelector('[name=date]').value) : CENSUSES[Number(sel)].d);
        for (const inp of d.querySelectorAll('[data-age]')) { const p = T().person(inp.dataset.age); if (p && p.by != null && date.year != null && !inp.dataset.touched) inp.value = Math.max(0, date.year - p.by); }
      };
      d.querySelector('[name=census]').onchange = fill; d.querySelector('[name=date]').oninput = fill;
      for (const inp of d.querySelectorAll('[data-age]')) inp.oninput = () => { inp.dataset.touched = '1'; };
      fill();
    } });
  if (!v) return;
  const c = v.census === 'other' ? null : CENSUSES[Number(v.census)];
  const date = c ? c.d : toGedcomDate(v.date);
  const members = list.filter((y) => v[`in-${y}`]);
  if (!members.length || !date) { toast('Pick a census date and at least one person'); return; }
  const lines = [`${c ? c.label : `Census ${date}`} census`, v.place, '', 'Name | Relation | Age | Occupation | Born in',
    ...members.map((y) => [nameOf(y), v[`rel-${y}`], v[`age-${y}`], v[`occ-${y}`], v[`bp-${y}`]].map((z) => (z || '').trim()).join(' | ')), ...(v.extra ? ['', v.extra] : [])];
  const note = node('NOTE', lines.join('\n')); note.xref = 'NEW1';
  const ops = [{ op: 'put', xref: 'NEW1', gedcom: write(touch(note)) }];
  for (const y of members) {
    const next = clone(T().node(y));
    const ev = node('CENS', '', [node('DATE', date), node('PLAC', v.place)]);
    if (v[`age-${y}`]) ev.children.push(node('AGE', v[`age-${y}`]));
    if (v.sour) ev.children.push(node('SOUR', `@${v.sour}@`, v.page ? [node('PAGE', v.page)] : []));
    ev.children.push(node('NOTE', '@NEW1@'));
    next.children.push(ev);
    if (v[`occ-${y}`] && !next.children.some((k) => k.tag === 'OCCU' && k.value.toLowerCase() === v[`occ-${y}`].toLowerCase())) next.children.push(node('OCCU', v[`occ-${y}`], [node('DATE', date)]));
    ops.push(put(y, next));
  }
  await send(ops, 'Census');
}
const sexOf = (y) => (T().person(y) || {}).sex || 'U';

export async function editSource(x) {
  const n = T().node(x);
  const repos = T().ofType('REPO').filter((r) => !r.stub);
  const rp = find(n, 'REPO');
  const v = await formDialog('Edit source', `<label class="field">Title<input name="title" value="${esc(first(n, 'TITL'))}" required></label>
    <label class="field">Short title<input name="abbr" value="${esc(first(n, 'ABBR'))}"></label>
    <label class="field">Author<input name="auth" value="${esc(first(n, 'AUTH'))}"></label>
    <label class="field">Publication<input name="publ" value="${esc(first(n, 'PUBL'))}"></label>
    <label class="field">Repository<select name="repo"><option value="">None</option>${repos.map((r) => `<option value="${esc(r.xref)}"${rp && ptr(rp.value) === r.xref ? ' selected' : ''}>${esc(nameOf(r.xref))}</option>`).join('')}<option value="+">A new repository…</option></select></label>
    <label class="field">Call number<input name="caln" value="${esc(rp ? first(rp, 'CALN') : '')}"></label>
    <label class="field">Text<textarea name="text" rows="3">${esc(first(n, 'TEXT'))}</textarea></label>`, { danger: atLeast('reviewer') ? 'Delete' : null });
  if (!v) return;
  if (v.danger) return deleteRecordAndLinks(x, 'Source');
  const ops = [];
  const next = clone(n);
  setChild(next, 'TITL', v.title); setChild(next, 'ABBR', v.abbr); setChild(next, 'AUTH', v.auth); setChild(next, 'PUBL', v.publ); setChild(next, 'TEXT', v.text);
  let repo = v.repo;
  if (repo === '+') {
    const name = prompt('Name of the repository (archive, library, website)');
    if (!name) return;
    repo = 'NEW1';
    const r = node('REPO'); r.xref = repo; r.children.push(node('NAME', name));
    ops.push({ op: 'put', xref: repo, gedcom: write(touch(r)) });
  }
  next.children = next.children.filter((c) => c.tag !== 'REPO');
  if (repo) next.children.push(node('REPO', `@${repo}@`, v.caln ? [node('CALN', v.caln)] : []));
  ops.push(put(x, next));
  await send(ops, 'Source');
}

export async function newSource() {
  const v = await formDialog('New source', '<label class="field">Title<input name="title" required></label><label class="field">Author<input name="auth"></label><label class="field">Publication<input name="publ"></label>');
  if (!v) return;
  const s = node('SOUR'); s.xref = 'NEW1'; s.children.push(node('TITL', v.title)); if (v.auth) s.children.push(node('AUTH', v.auth)); if (v.publ) s.children.push(node('PUBL', v.publ));
  const res = await send([{ op: 'put', xref: 'NEW1', gedcom: write(touch(s)) }], 'Source');
  if (res && res.status === 'accepted') location.hash = `#/t/${tid()}/x/${res.map.NEW1}`;
}

export async function editRepo(x) {
  const n = T().node(x);
  const v = await formDialog('Edit repository', `<label class="field">Name<input name="name" value="${esc(first(n, 'NAME'))}" required></label>
    <label class="field">Address<textarea name="addr" rows="3">${esc(first(n, 'ADDR'))}</textarea></label>
    <label class="field">Website<input name="www" value="${esc(first(n, 'WWW'))}"></label><label class="field">Email<input name="email" value="${esc(first(n, 'EMAIL'))}"></label>`, { danger: atLeast('reviewer') ? 'Delete' : null });
  if (!v) return;
  if (v.danger) return deleteRecordAndLinks(x, 'Repository');
  const next = clone(n);
  setChild(next, 'NAME', v.name); setChild(next, 'ADDR', v.addr); setChild(next, 'WWW', v.www); setChild(next, 'EMAIL', v.email);
  await send([put(x, next)], 'Repository');
}

export async function editNoteRecord(x) {
  const n = T().node(x);
  const v = await formDialog('Edit note', `<label class="field">Note<textarea name="note" rows="10" required>${esc(n.value)}</textarea></label>`, { wide: true, danger: atLeast('reviewer') ? 'Delete' : null });
  if (!v) return;
  if (v.danger) return deleteRecordAndLinks(x, 'Note');
  const next = clone(n);
  next.value = v.note;
  await send([put(x, next)], 'Note');
}

// ---------- Privacy, raw edit ----------
export async function setRestriction(x) {
  const cur = first(T().node(x), 'RESN');
  const v = await formDialog('Who can see this', `<div class="pg-radios">
    ${[['', 'Normal', 'Dead people are open to everyone; living people only to family members.'], ['none', 'Open to everyone', 'Show even if living (for someone who is happy to be shown).'], ['privacy', 'Family members only', 'Hidden from viewers even after death.'], ['confidential', 'Managers only', 'Hidden from everyone except managers.']].map(([val, l, d]) => `<label class="pg-radio"><input type="radio" name="resn" value="${val}"${cur === val ? ' checked' : ''}><span><strong>${l}</strong><span class="muted small">${d}</span></span></label>`).join('')}</div>`);
  if (!v) return;
  const next = clone(T().node(x));
  setChild(next, 'RESN', v.resn || '');
  await send([put(x, next)], 'Privacy');
}

export async function editRaw(x) {
  const r = rec(x);
  const v = await formDialog(`Edit ${nameOf(x)} as GEDCOM`, `<p class="muted small">For experienced users. Each line is "level TAG value". The first line must stay as it is.</p><textarea name="g" class="pg-raw-edit" rows="18" spellcheck="false">${esc(r.gedcom)}</textarea>`, { wide: true });
  if (!v) return;
  const text = v.g.replace(/\r\n?/g, '\n').trim();
  if (text.split('\n')[0].trim() !== r.gedcom.split('\n')[0].trim()) { toast('The first line must stay the same'); return; }
  await send([{ op: 'put', xref: x, base: r.rev, gedcom: text }], 'Record');
}

// ---------- Deleting ----------
async function deleteRecordAndLinks(x, what) {
  if (!await confirmDialog(`Delete this ${what.toLowerCase()}?`, 'Links to it from other records are removed too. A reviewer can undo this from the changes list.', { ok: 'Delete', danger: true })) return;
  const ops = [{ op: 'delete', xref: x, base: rec(x).rev }];
  for (const r of T().recs.values()) {
    if (r.stub || r.xref === x || !r.gedcom.includes(`@${x}@`)) continue;
    const n = clone(T().node(r.xref));
    const strip = (nd) => { nd.children = nd.children.filter((c) => ptr(c.value) !== x); nd.children.forEach(strip); };
    strip(n);
    ops.push(put(r.xref, n));
  }
  await send(ops, what);
  history.back();
}

export async function deletePerson(x) {
  const t = T();
  if (!await confirmDialog(`Delete ${nameOf(x)}?`, 'They are taken out of their families. Families left with only one person are removed too. A reviewer can undo this.', { ok: 'Delete', danger: true })) return;
  const ops = [{ op: 'delete', xref: x, base: rec(x).rev }];
  const edits = new Map();
  const ed = (id) => { if (!edits.has(id)) edits.set(id, clone(t.node(id))); return edits.get(id); };
  const deleted = new Set([x]);
  for (const f of [...t.famc(x), ...t.fams(x)]) {
    if (t.get(f).stub) { toast('This person is in a family you can\'t see. Ask a manager to delete them.'); return; }
    const fam = t.family(f);
    const left = [fam.husb, fam.wife, ...fam.chil].filter((p) => p && p !== x);
    if (left.length <= 1) {
      deleted.add(f);
      ops.push({ op: 'delete', xref: f, base: rec(f).rev });
      for (const p of left) { const n = ed(p); n.children = n.children.filter((c) => !(['FAMC', 'FAMS'].includes(c.tag) && ptr(c.value) === f)); }
    } else {
      const n = ed(f);
      n.children = n.children.filter((c) => !(['HUSB', 'WIFE', 'CHIL'].includes(c.tag) && ptr(c.value) === x));
    }
  }
  for (const r of t.recs.values()) {
    if (r.stub || deleted.has(r.xref) || edits.has(r.xref) || !r.gedcom.includes(`@${x}@`)) continue;
    const n = ed(r.xref);
    const strip = (nd) => { nd.children = nd.children.filter((c) => ptr(c.value) !== x); nd.children.forEach(strip); };
    strip(n);
  }
  for (const [id, n] of edits) if (!deleted.has(id)) ops.push(put(id, n));
  await send(ops, 'Delete');
  location.hash = `#/t/${tid()}`;
}

async function deleteFamily(f) {
  const t = T();
  if (!await confirmDialog('Delete this family?', 'The people stay; only the family link between them is removed.', { ok: 'Delete', danger: true })) return;
  const fam = t.family(f);
  const ops = [{ op: 'delete', xref: f, base: rec(f).rev }];
  for (const p of [fam.husb, fam.wife, ...fam.chil].filter(Boolean)) {
    if (t.get(p).stub) { toast('This family has someone you can\'t see. Ask a manager.'); return; }
    const n = clone(t.node(p));
    n.children = n.children.filter((c) => !(['FAMC', 'FAMS'].includes(c.tag) && ptr(c.value) === f));
    ops.push(put(p, n));
  }
  await send(ops, 'Delete');
  history.back();
}

// ---------- Me and home ----------
export async function setMe(x) {
  try { await api('PUT', `/trees/${tid()}/me`, { person: x }); await loadMe(); state.info = state.me.trees.find((t) => t.id === tid()); toast(`You are now linked to ${nameOf(x)}`); window.dispatchEvent(new HashChangeEvent('hashchange')); } catch (err) { toast(err.message); }
}
export async function setHome(x) {
  try { await api('PATCH', `/trees/${tid()}`, { home: x }); await loadMe(); state.info = state.me.trees.find((t) => t.id === tid()); toast(`${nameOf(x)} is now the home person`); } catch (err) { toast(err.message); }
}

// ---------- Merging two people (used by Tools) ----------
// Keeps a, adds b's names, facts, links and pictures that a lacks, moves every link from b to a.
export function mergeOps(a, b) {
  const t = T();
  const na = clone(t.node(a)); const nb = t.node(b);
  const sig = (c) => write(c, 1).replace(/\n\s*\d+ CHAN[\s\S]*/, '');
  const have = new Set(na.children.map(sig));
  for (const c of nb.children) {
    if (c.tag === 'CHAN' || c.tag === '_UID' || c.tag === 'RIN') continue;
    if (c.tag === 'SEX' && find(na, 'SEX') && first(na, 'SEX') !== 'U') continue;
    if (c.tag === 'SEX') { setChild(na, 'SEX', c.value); continue; }
    if (!have.has(sig(c))) { na.children.push(clone(c)); have.add(sig(c)); }
  }
  const ops = [put(a, na), { op: 'delete', xref: b, base: rec(b).rev }];
  for (const r of t.recs.values()) {
    if (r.stub || r.xref === a || r.xref === b || !r.gedcom.includes(`@${b}@`)) continue;
    const n = clone(t.node(r.xref));
    const seen = new Set();
    const swap = (nd) => {
      nd.children = nd.children.filter((c) => {
        if (ptr(c.value) === b) c.value = `@${a}@`;
        if (['HUSB', 'WIFE', 'CHIL'].includes(c.tag) && ptr(c.value) === a) { if (seen.has(c.tag + a)) return false; seen.add(c.tag + a); }
        return true;
      });
      nd.children.forEach(swap);
    };
    swap(n);
    ops.push(put(r.xref, n));
  }
  // a's own links to families must not repeat.
  const seenA = new Set();
  na.children = na.children.filter((c) => { if (!['FAMC', 'FAMS'].includes(c.tag)) return true; const k = c.tag + ptr(c.value); if (seenA.has(k)) return false; seenA.add(k); return true; });
  ops[0] = put(a, na);
  return ops;
}
export async function merge(a, b) { return send(mergeOps(a, b), 'Merge'); }

export async function newPerson() {
  ensurePlaceList();
  const v = await formDialog('Add a person', newPersonFields('U'), { wide: true, ok: 'Add', onOpen: wireDates });
  if (!v) return;
  const n = personFromForm('NEW1', v, []);
  const res = await send([{ op: 'put', xref: 'NEW1', gedcom: write(touch(n)) }], 'Person');
  if (res && res.status === 'accepted') location.hash = `#/t/${tid()}/x/${res.map.NEW1}`;
}
export { canPublish, isPrivate, h, $ };
