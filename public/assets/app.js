// Pedigree: app shell, routing, sidebar, home page, lists and search.
import { esc, h, $, $$, ICONS, toast, relTime, debounce, menu, closeMenus } from './ui.js';
import { state, api, on, loadMe, openTree, sync, startPolling, atLeast, kvGet, kvPut } from './store.js';
import { T, href, recHref, nameOf, lifespan, personLink, recLink, thumb, mainPhoto, placeParts, sexClass } from './fmt.js';
import { parse, first, find, all, parseName, nameWords, soundex, dmSoundex, formatDate, parseDate } from './gedcom.js';
import { relationship } from './rel.js';
import { recordPage, wireRecordPage, placeIndex, placePage, gallery } from './views.js';
import { chartPage } from './charts.js';
import { calendarPage, upcoming, statsPage, mapPage, reportPage, toolsPage } from './tools.js';
import { reviewPage, changesPage, membersPage, settingsPage, accountPage, notificationsPage, newTree, roleName } from './admin.js';
import { pickPerson, newPerson, newSource, editRepo } from './edit.js';

const main = $('#main');
const side = $('#side');
let current = '';

// ---------- Sidebar ----------
function sidebar() {
  const body = $('.pg-side-body', side);
  if (!state.me) { body.innerHTML = ''; return; }
  const t = state.info;
  const link = (path, icon, label, extra = '') => `<a class="pg-nav" href="${href(path)}" data-path="${esc(path)}">${ICONS[icon] || ''}<span>${label}</span>${extra}</a>`;
  const trees = state.me.trees;
  body.innerHTML = `${t ? `
    <button type="button" class="pg-tree-switch" data-act="trees" title="Switch tree">${ICONS.tree}<span>${esc(t.name)}</span>${trees.length > 1 || state.me.admin ? ICONS.chevron || '' : ''}</button>
    <div class="pg-nav-group">
      ${link('', 'home', 'Home')}
      ${link('/people', 'people', 'People')}
      ${link('/families', 'family', 'Families')}
      ${t.person || t.home ? link(`/chart/pedigree/${encodeURIComponent(t.person || t.home)}`, 'chart', 'Charts') : ''}
      ${link('/calendar', 'cake', 'Calendar')}
      ${link('/places', 'globe', 'Places')}
      ${link('/map', 'map', 'Map')}
      ${link('/media', 'gallery', 'Pictures')}
      ${atLeast('member') || t.settings.viewersSeeSources ? link('/sources', 'source', 'Sources') : ''}
      ${link('/stats', 'stats', 'Statistics')}
    </div>
    <div class="pg-nav-group">
      ${atLeast('reviewer') || atLeast('editor') ? link('/review', 'review', 'Review', state.pending ? ` <span class="pg-count">${state.pending}</span>` : '') : ''}
      ${link('/changes', 'history', 'Recent changes')}
      ${link('/tools', 'settings', 'Tools')}
      ${atLeast('manager') ? link('/members', 'shield', 'Who can see it') : ''}
      ${atLeast('manager') ? link('/settings', 'pencil', 'Tree settings') : ''}
    </div>` : ''}
    <div class="pg-nav-group pg-nav-me">
      <a class="pg-nav" href="#/notifications" data-path="#notifications">${ICONS.bell}<span>Notifications</span>${state.me.unread ? ` <span class="pg-count">${state.me.unread}</span>` : ''}</a>
      <a class="pg-nav" href="#/account" data-path="#account">${ICONS.person}<span>${esc(state.me.name || 'My account')}</span></a>
    </div>`;
  markNav();
}

function markNav() {
  const hash = location.hash;
  const m = /^#\/t\/[^/]+(\/[^?]*)?/.exec(hash);
  const sub = m ? (m[1] || '') : `#${hash.slice(2).split(/[/?]/)[0]}`;
  let best = null;
  for (const a of $$('.pg-nav', side)) {
    const p = a.dataset.path;
    const hit = p.startsWith('#') ? p === sub : p === '' ? sub === '' : sub === p || sub.startsWith(`${p}/`) || (p.startsWith('/chart') && sub.startsWith('/chart'));
    if (hit && (!best || p.length > best.dataset.path.length)) best = a;
  }
  $$('.pg-nav', side).forEach((a) => a.classList.toggle('on', a === best));
}

side.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && b.dataset.act === 'trees') {
    menu(b, [
      ...state.me.trees.map((t) => ({ label: t.name, icon: t.id === state.treeId ? ICONS.check : ICONS.tree, onClick: () => { location.hash = `#/t/${t.id}`; } })),
      state.me.admin && { label: 'New tree', icon: ICONS.plus, onClick: newTree },
    ].filter(Boolean));
    return;
  }
  if (b && b.dataset.act === 'find') { findPerson(b); return; }
  if (b && b.dataset.act === 'add') { addMenu(b); return; }
  if (e.target.closest('a')) closeSide();
});

function addMenu(anchor) {
  menu(anchor, [
    { label: 'A person', icon: ICONS.person, onClick: newPerson },
    { label: 'A source', icon: ICONS.source, onClick: () => newSource() },
    { label: 'A repository (archive, library)', icon: ICONS.repo, onClick: () => editRepo(null) },
  ]);
}

async function findPerson(anchor) {
  if (!state.tree) return;
  const x = await pickPerson(anchor || $('[data-act="find"]', side), { title: 'Find a person' });
  if (x) location.hash = recHref(x);
}

function openSide() { document.body.classList.add('side-open'); $('#scrim').hidden = false; }
function closeSide() { document.body.classList.remove('side-open'); $('#scrim').hidden = true; }
$('#scrim').onclick = closeSide;

// ---------- Routing ----------
function show(page) {
  closeMenus();
  main.onclick = null;
  if (typeof page === 'string') page = { html: page };
  main.innerHTML = `<div class="pg-topbar"><button type="button" class="icon-btn pg-menu-btn" data-act="side" aria-label="Menu">${ICONS.menu || '☰'}</button><span class="pg-topbar-title">${esc(page.title || (state.info ? state.info.name : 'Pedigree'))}</span></div>${page.html}`;
  document.title = page.title ? `${page.title} · Pedigree` : 'Pedigree';
  $('.pg-menu-btn', main).onclick = openSide;
  if (page.wire) page.wire(main);
  markNav();
}

async function route() {
  const hash = location.hash || '#/';
  const [pathPart, query = ''] = hash.slice(1).split('?');
  const params = new URLSearchParams(query);
  const parts = pathPart.split('/').filter(Boolean).map(decodeURIComponent);
  if (!state.me) return;
  const keepScroll = current === hash;
  current = hash;
  if (parts[0] !== 't') {
    switch (parts[0]) {
      case 'notifications': show(notificationsPage()); return;
      case 'account': show(accountPage()); return;
      default: break;
    }
    return homeChooser();
  }
  const treeId = parts[1];
  if (!state.me.trees.find((t) => t.id === treeId)) { show('<div class="pg-page"><h1>Tree not found</h1><p class="muted">It doesn\'t exist, or you haven\'t been added to it.</p><p><a href="#/">Your trees</a></p></div>'); return; }
  if (state.treeId !== treeId || !state.tree) {
    if (!state.loaded || state.treeId !== treeId) main.innerHTML = '<div class="pg-loading muted">Loading the tree…</div>';
    try { await openTree(treeId); } catch (err) { show(`<div class="pg-page"><h1>Couldn't load the tree</h1><p class="bad">${esc(err.message)}</p><p><button class="btn" onclick="location.reload()">Try again</button></p></div>`); return; }
    kvPut('lastTree', treeId);
    sidebar();
    refreshPending();
  }
  if (location.hash !== hash) return; // moved on while loading
  const sub = parts[2] || '';
  const y = keepScroll ? main.scrollTop : 0;
  const page = pageFor(sub, parts.slice(3), params);
  show(page);
  if (sub === 'x') wireRecordPage(main, parts[3]);
  main.scrollTop = y;
}

function pageFor(sub, rest, params) {
  switch (sub) {
    case '': return homePage();
    case 'x': return recordPage(rest[0]);
    case 'people': return peoplePage(params);
    case 'families': return familiesPage(params);
    case 'sources': return listPage('SOUR', 'Sources', params);
    case 'repos': return listPage('REPO', 'Repositories', params);
    case 'notes': return listPage('NOTE', 'Shared notes', params);
    case 'media': return mediaList(params);
    case 'places': return { title: 'Places', html: placePage(rest[0] || '') };
    case 'search': return searchPage(params);
    case 'chart': return chartPage(rest[0], rest[1], rest[2], params);
    case 'calendar': return calendarPage(params);
    case 'stats': return statsPage();
    case 'map': return mapPage(params);
    case 'report': return reportPage(rest[0], rest[1]);
    case 'tools': return toolsPage(rest[0], params);
    case 'review': return reviewPage();
    case 'changes': return changesPage(params);
    case 'members': return atLeast('manager') ? membersPage() : denied();
    case 'settings': return atLeast('manager') ? settingsPage() : denied();
    default: return '<div class="pg-page"><h1>Not found</h1></div>';
  }
}
const denied = () => '<div class="pg-page"><h1>Managers only</h1><p class="muted">Ask a manager of this tree if you need this.</p></div>';

async function homeChooser() {
  const trees = state.me.trees;
  const last = await kvGet('lastTree');
  if (trees.length === 1 || (last && trees.find((t) => t.id === last) && current === '#/' && !sessionStorage.getItem('pg-chooser'))) {
    sessionStorage.setItem('pg-chooser', '1');
    location.replace(`#/t/${trees.length === 1 ? trees[0].id : last}`);
    return;
  }
  state.treeId = null; state.info = null; state.tree = null;
  sidebar();
  show({ title: 'Your family trees', html: `<div class="pg-page"><h1>Your family trees</h1>
    ${trees.length ? `<div class="pg-cards">${trees.map((t) => `<a class="pg-card pg-tree-card" href="#/t/${t.id}"><span class="pg-tree-ic">${ICONS.tree}</span><strong>${esc(t.name)}</strong><span class="muted small">${t.people} people · ${esc(roleName(t.role))}</span></a>`).join('')}</div>`
    : state.me.admin ? '<p>There are no trees yet. Create one, then import your GEDCOM file.</p>' : '<p>You haven\'t been added to a tree yet. Ask the person who invited you.</p>'}
    ${state.me.admin ? `<p><button type="button" class="btn primary" data-new>${ICONS.plus}<span>New tree</span></button></p>` : ''}</div>`,
  wire: (el) => { const b = $('[data-new]', el); if (b) b.onclick = newTree; } });
}

// ---------- Home page of a tree ----------
function homePage() {
  const t = state.info;
  const me = t.person && T().has(t.person) ? t.person : null;
  const home = t.home && T().has(t.home) ? t.home : me;
  const people = T().ofType('INDI');
  if (!people.length) {
    return { title: t.name, html: `<div class="pg-page"><h1>${esc(t.name)}</h1><p>This tree is empty.</p>
      ${atLeast('manager') ? `<div class="pg-row"><a class="btn primary" href="${href('/tools/import')}">${ICONS.import}<span>Import a GEDCOM file</span></a>${atLeast('editor') ? `<button type="button" class="btn" data-add>${ICONS.plus}<span>Add the first person</span></button>` : ''}</div>` : atLeast('editor') ? `<button type="button" class="btn primary" data-add>${ICONS.plus}<span>Add the first person</span></button>` : '<p class="muted">Nothing has been added yet.</p>'}</div>`,
    wire: (el) => { const b = $('[data-add]', el); if (b) b.onclick = newPerson; } };
  }
  const up = upcoming(21).slice(0, 12);
  const recent = [...T().recs.values()].filter((r) => (r.type === 'INDI' || r.type === 'FAM') && !r.stub).sort((a, b) => b.rev - a.rev).slice(0, 8);
  const photo = home ? mainPhoto(home) : null;
  return { title: t.name, html: `<div class="pg-page wide pg-home">
    <div class="pg-chart-head"><h1>${esc(t.name)}</h1><span class="pg-grow"></span>
      <button type="button" class="btn" data-act="find">${ICONS.search}<span>Find a person</span></button>
      ${atLeast('editor') ? `<button type="button" class="btn" data-add>${ICONS.plus}<span>Add</span></button>` : ''}</div>
    <p class="muted">${t.people.toLocaleString()} people, ${t.families.toLocaleString()} families${t.role !== 'manager' ? ` · you're a ${esc(roleName(t.role).toLowerCase())}` : ''}</p>
    <div class="pg-home-grid">
      ${home ? `<section class="pg-card pg-home-person"><div class="pg-row">${photo ? thumb(home, { size: 72 }) : ''}<div><div class="muted small">${me === home ? 'You' : 'Starting person'}</div><a class="big" href="${recHref(home)}">${esc(nameOf(home))}</a><div class="muted small">${esc(lifespan(home))}</div></div></div>
        <div class="pg-row wrap"><a class="btn small" href="${href(`/chart/pedigree/${encodeURIComponent(home)}`)}">${ICONS.chart}<span>Ancestors</span></a><a class="btn small" href="${href(`/chart/descendants/${encodeURIComponent(home)}`)}">${ICONS.tree}<span>Descendants</span></a><a class="btn small" href="${href(`/chart/tree/${encodeURIComponent(home)}`)}">${ICONS.family}<span>Family tree</span></a><a class="btn small" href="${href(`/chart/fan/${encodeURIComponent(home)}`)}">${ICONS.fan}<span>Fan</span></a></div>
        ${!me && atLeast('member') ? '<p class="muted small">Ask a manager to link you to yourself in the tree, to see how you\'re related to everyone.</p>' : ''}</section>` : ''}
      <section class="pg-card"><h2>Coming up</h2>${up.length ? `<ul class="pg-list">${up.map((e) => `<li>${e.in === 0 ? '<strong>Today</strong>' : e.in === 1 ? 'Tomorrow' : `<span class="muted">${esc(new Date(Date.now() + e.in * 864e5).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>`} · ${recLink(e.x)} <span class="muted small">${e.tag === 'BIRT' ? (T().isLiving(e.x) ? `birthday${e.turns != null ? `, ${e.turns}` : ''}` : `born ${e.turns != null ? `${e.turns} years ago` : ''}`) : e.tag === 'MARR' ? `anniversary${e.turns != null ? `, ${e.turns} years` : ''}` : `died ${e.turns != null ? `${e.turns} years ago` : ''}`}</span></li>`).join('')}</ul>` : '<p class="muted small">No birthdays or anniversaries in the next three weeks.</p>'}
        <a class="small" href="${href('/calendar')}">Calendar</a></section>
      <section class="pg-card"><h2>Recently changed</h2><ul class="pg-list">${recent.map((r) => `<li>${recLink(r.xref)}</li>`).join('')}</ul><a class="small" href="${href('/changes')}">All changes</a></section>
      <section class="pg-card" data-comments-recent><h2>Latest comments</h2><p class="muted small">Loading…</p></section>
      ${me ? `<section class="pg-card"><h2>How am I related?</h2><p class="muted small">Pick anyone to see how you're connected.</p><button type="button" class="btn small" data-rel>${ICONS.link2}<span>Choose a person</span></button></section>` : ''}
      <section class="pg-card"><h2>Surnames</h2>${surnameCloud(30)}<a class="small" href="${href('/people')}">Everyone</a></section>
    </div></div>`,
  wire: (el) => {
    el.querySelector('[data-act="find"]').onclick = (e) => findPerson(e.currentTarget);
    const add = $('[data-add]', el); if (add) add.onclick = (e) => addMenu(e.currentTarget);
    const rel = $('[data-rel]', el); if (rel) rel.onclick = async (e) => { const x = await pickPerson(e.currentTarget); if (x) location.hash = href(`/chart/relationship/${encodeURIComponent(me)}/${encodeURIComponent(x)}`); };
    recentComments($('[data-comments-recent]', el));
  } };
}

async function recentComments(box) {
  try {
    const d = await api('GET', `/trees/${state.treeId}/comments?recent=1`);
    const list = (d.comments || []).filter((c) => T().has(c.xref)).slice(0, 6);
    box.innerHTML = `<h2>Latest comments</h2>${list.length ? `<ul class="pg-list">${list.map((c) => `<li><a href="${recHref(c.xref)}#comments">${esc(nameOf(c.xref))}</a>: <span>${esc(c.body.length > 90 ? `${c.body.slice(0, 90)}…` : c.body)}</span> <span class="muted small">${esc(c.authorName || '')}, ${esc(relTime(c.at))}</span></li>`).join('')}</ul>` : '<p class="muted small">No comments yet.</p>'}`;
  } catch { box.remove(); }
}

// ---------- Lists ----------
function surnames() {
  const m = new Map();
  for (const r of T().ofType('INDI')) {
    if (r.stub) continue;
    const n = T().node(r.xref);
    for (const nm of all(n, 'NAME')) {
      const s = parseName(nm.value, nm).surname || '';
      if (!s) continue;
      const key = s.toUpperCase();
      const e = m.get(key) || { name: s, people: new Set() };
      e.people.add(r.xref);
      m.set(key, e);
    }
  }
  return [...m.values()].map((e) => ({ name: e.name, n: e.people.size }));
}

function surnameCloud(max) {
  const s = surnames().sort((a, b) => b.n - a.n).slice(0, max).sort((a, b) => a.name.localeCompare(b.name));
  if (!s.length) return '<p class="muted small">None yet.</p>';
  const top = s.reduce((m, x) => Math.max(m, x.n), 1);
  return `<p class="pg-cloud">${s.map((x) => `<a href="${href(`/people?surname=${encodeURIComponent(x.name)}`)}" style="font-size:${(0.85 + (x.n / top) * 0.8).toFixed(2)}em">${esc(x.name)}</a>`).join(' ')}</p>`;
}

function personRow(x) {
  const r = T().get(x);
  if (r.stub) return `<tr class="is-private"><td colspan="4"><span class="pg-private">Private</span></td></tr>`;
  const n = T().node(x);
  const b = birthDeath(n, ['BIRT', 'CHR', 'BAPM']);
  const d = birthDeath(n, ['DEAT', 'BURI', 'CREM']);
  return `<tr><td>${thumb(x, { size: 32 })}<a class="pg-plink ${sexClass(x)}" href="${recHref(x)}">${esc(nameOf(x))}</a></td><td>${esc(b.date)}<div class="muted small">${esc(b.place)}</div></td><td>${esc(d.date)}<div class="muted small">${esc(d.place)}</div></td><td class="muted small">${state.info.person && state.info.person !== x && T().has(state.info.person) ? esc(relLabel(x)) : ''}</td></tr>`;
}
function relLabel(x) { try { const r = relationship(T(), state.info.person, x); return r ? r.text : ''; } catch { return ''; } }
function birthDeath(n, tags) {
  for (const t of tags) { const f = find(n, t); if (f && (first(f, 'DATE') || first(f, 'PLAC'))) return { date: first(f, 'DATE') ? formatDate(parseDate(first(f, 'DATE')), { short: true }) : '', place: placeParts(first(f, 'PLAC')).slice(0, 2).join(', ') }; }
  return { date: '', place: '' };
}

function letterBar(letters, base, on_) {
  return `<nav class="pg-letters">${letters.map((l) => `<a class="${l === on_ ? 'on' : ''}" href="${base}${encodeURIComponent(l)}">${esc(l)}</a>`).join('')}</nav>`;
}

function peoplePage(params) {
  const surname = params.get('surname');
  const letter = params.get('l');
  const all_ = surnames().sort((a, b) => a.name.localeCompare(b.name));
  const letters = [...new Set(all_.map((s) => s.name[0].toUpperCase()))];
  if (surname != null) {
    const key = surname.toUpperCase();
    const xs = T().ofType('INDI').filter((r) => !r.stub && all(T().node(r.xref), 'NAME').some((nm) => (parseName(nm.value, nm).surname || '').toUpperCase() === key))
      .map((r) => r.xref).sort((a, b) => (T().sum(a).sort || '').localeCompare(T().sum(b).sort || '') || ((T().sum(a).bsort ?? 9e9) - (T().sum(b).bsort ?? 9e9)));
    return { title: surname || 'No surname', html: `<div class="pg-page wide"><p class="pg-crumbs small"><a href="${href('/people')}">All surnames</a></p><h1>${esc(surname || 'No surname')} <span class="muted">${xs.length}</span></h1>
      <table class="pg-table pg-people"><thead><tr><th>Name</th><th>Born</th><th>Died</th><th></th></tr></thead><tbody>${xs.map(personRow).join('')}</tbody></table></div>` };
  }
  const pick = letter || (all_.length > 60 ? letters[0] : null);
  const shown = pick ? all_.filter((s) => s.name[0].toUpperCase() === pick) : all_;
  const noSurname = T().ofType('INDI').filter((r) => !r.stub && !all(T().node(r.xref), 'NAME').some((nm) => parseName(nm.value, nm).surname)).length;
  const priv = T().ofType('INDI').filter((r) => r.stub).length;
  return { title: 'People', html: `<div class="pg-page wide"><div class="pg-chart-head"><h1>People</h1><span class="pg-grow"></span><form class="pg-search" data-search><input type="search" name="q" placeholder="Search names, places, dates" aria-label="Search"><button class="btn">${ICONS.search}</button></form></div>
    <p class="muted small">${T().ofType('INDI').length - priv} people${priv ? `, ${priv} private` : ''}, ${all_.length} surnames</p>
    ${all_.length > 60 ? letterBar(letters, href('/people?l='), pick) : ''}
    <ul class="pg-list cols pg-surnames">${shown.map((s) => `<li><a href="${href(`/people?surname=${encodeURIComponent(s.name)}`)}">${esc(s.name)}</a> <span class="muted small">${s.n}</span></li>`).join('')}${noSurname && !pick ? `<li><a href="${href('/people?surname=')}"><em>No surname</em></a> <span class="muted small">${noSurname}</span></li>` : ''}</ul></div>`,
  wire: wireSearchForm };
}

function wireSearchForm(el) {
  const f = $('[data-search]', el);
  if (f) f.onsubmit = (e) => { e.preventDefault(); const q = new FormData(f).get('q').trim(); if (q) location.hash = href(`/search?q=${encodeURIComponent(q)}`); };
}

function familiesPage(params) {
  const fams = T().ofType('FAM').map((r) => r.xref);
  const name = (f) => { const ff = T().family(f); return ff && ff.husb && T().has(ff.husb) && !T().get(ff.husb).stub ? T().sum(ff.husb).sort : ff && ff.wife && T().has(ff.wife) ? (T().sum(ff.wife).sort || '') : 'zzz'; };
  fams.sort((a, b) => name(a).localeCompare(name(b)));
  const letters = [...new Set(fams.map((f) => (name(f)[0] || '?').toUpperCase()))].filter((l) => /[A-Z]/.test(l));
  const pick = params.get('l') || (fams.length > 300 ? letters[0] : null);
  const shown = pick ? fams.filter((f) => (name(f)[0] || '').toUpperCase() === pick) : fams;
  return { title: 'Families', html: `<div class="pg-page wide"><h1>Families <span class="muted">${fams.length}</span></h1>${fams.length > 300 ? letterBar(letters, href('/families?l='), pick) : ''}
    <table class="pg-table"><thead><tr><th>Partners</th><th>Married</th><th>Children</th></tr></thead><tbody>${shown.map((f) => {
      const ff = T().family(f);
      if (T().get(f).stub) return '<tr class="is-private"><td colspan="3"><span class="pg-private">Private</span></td></tr>';
      const m = birthDeath(T().node(f), ['MARR', 'ENGA']);
      return `<tr><td><a href="${recHref(f)}">${esc(nameOf(f))}</a></td><td>${esc(m.date)}<div class="muted small">${esc(m.place)}</div></td><td>${ff ? ff.chil.length : 0}</td></tr>`;
    }).join('')}</tbody></table></div>` };
}

function listPage(type, title, params) {
  const q = (params.get('q') || '').toLowerCase();
  const recs = T().ofType(type).filter((r) => !r.stub).map((r) => r.xref).filter((x) => !q || nameOf(x).toLowerCase().includes(q)).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const tabs = [['sources', 'Sources'], ['repos', 'Repositories'], ['notes', 'Shared notes']].map(([p, l]) => `<a class="${title === l ? 'on' : ''}" href="${href(`/${p}`)}">${l}</a>`).join('');
  const extra = (x) => {
    const n = T().node(x);
    if (type === 'SOUR') return esc([first(n, 'AUTH'), first(n, 'PUBL')].filter(Boolean).join(' · ').slice(0, 140));
    if (type === 'REPO') return esc(placeParts(first(find(n, 'ADDR') || {}, 'CITY') || first(n, 'ADDR')).join(', '));
    return '';
  };
  const used = new Map();
  for (const r of T().recs.values()) for (const [, p] of T().sum(r.xref).links) used.set(p, (used.get(p) || 0) + 1);
  return { title, html: `<div class="pg-page wide"><nav class="pg-tabs">${tabs}</nav><div class="pg-chart-head"><h1>${title} <span class="muted">${recs.length}</span></h1><span class="pg-grow"></span>
    <input type="search" class="pg-filter" placeholder="Filter" value="${esc(q)}" data-filter aria-label="Filter">
    ${atLeast('editor') && type === 'SOUR' ? `<button type="button" class="btn" data-new>${ICONS.plus}<span>New source</span></button>` : ''}${atLeast('editor') && type === 'REPO' ? `<button type="button" class="btn" data-new>${ICONS.plus}<span>New repository</span></button>` : ''}</div>
    <table class="pg-table"><thead><tr><th>${type === 'NOTE' ? 'Note' : 'Title'}</th><th>${type === 'SOUR' ? 'Author, publication' : type === 'REPO' ? 'Where' : ''}</th><th>Used</th></tr></thead><tbody>${recs.map((x) => `<tr><td><a href="${recHref(x)}">${esc(nameOf(x).slice(0, 120))}</a></td><td class="small">${extra(x)}</td><td class="muted small">${used.get(x) || 0}</td></tr>`).join('')}</tbody></table></div>`,
  wire: (el) => {
    const f = $('[data-filter]', el);
    f.oninput = debounce(() => { location.replace(href(`/${{ SOUR: 'sources', REPO: 'repos', NOTE: 'notes' }[type]}${f.value ? `?q=${encodeURIComponent(f.value)}` : ''}`)); }, 300);
    const n = $('[data-new]', el); if (n) n.onclick = () => (type === 'SOUR' ? newSource() : editRepo(null));
  } };
}

function mediaList(params) {
  const q = (params.get('q') || '').toLowerCase();
  const recs = T().ofType('OBJE').filter((r) => !r.stub).map((r) => r.xref).filter((x) => !q || nameOf(x).toLowerCase().includes(q));
  recs.sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const page = Math.max(0, Number(params.get('p')) || 0);
  const per = 60;
  const shown = recs.slice(page * per, page * per + per);
  const pages = Math.ceil(recs.length / per);
  return { title: 'Pictures', html: `<div class="pg-page wide"><div class="pg-chart-head"><h1>Pictures and documents <span class="muted">${recs.length}</span></h1><span class="pg-grow"></span><input type="search" class="pg-filter" placeholder="Filter" value="${esc(q)}" data-filter aria-label="Filter"></div>
    ${gallery(shown)}
    ${pages > 1 ? `<nav class="pg-pager">${Array.from({ length: pages }, (_, i) => `<a class="${i === page ? 'on' : ''}" href="${href(`/media?p=${i}${q ? `&q=${encodeURIComponent(q)}` : ''}`)}">${i + 1}</a>`).join('')}</nav>` : ''}</div>`,
  wire: (el) => { const f = $('[data-filter]', el); f.oninput = debounce(() => { location.replace(href(`/media${f.value ? `?q=${encodeURIComponent(f.value)}` : ''}`)); }, 300); } };
}

// ---------- Search ----------
// Words match the start of any name word; "sounds like" matches Soundex or Daitch-Mokotoff codes;
// a year narrows by birth or death, and any other word can match a place.
function search(q, { sounds = false } = {}) {
  const words = nameWords(q);
  const years = (q.match(/\b\d{3,4}\b/g) || []).map(Number);
  const hits = [];
  for (const r of T().ofType('INDI')) {
    if (r.stub) continue;
    const n = T().node(r.xref);
    const nw = all(n, 'NAME').flatMap((nm) => nameWords(nm.value.replace(/\//g, ' ')));
    const places = [];
    for (const c of n.children) { const p = first(c, 'PLAC'); if (p) places.push(...nameWords(p)); }
    let score = 0;
    let ok = true;
    for (const w of words) {
      if (nw.some((x) => x === w)) score += 3;
      else if (nw.some((x) => x.startsWith(w))) score += 2;
      else if (sounds && nw.some((x) => soundex(x) === soundex(w) || dmSoundex(x).some((c) => dmSoundex(w).includes(c)))) score += 1;
      else if (places.some((x) => x.startsWith(w))) score += 1;
      else { ok = false; break; }
    }
    if (!ok) continue;
    if (years.length) {
      const s = T().sum(r.xref);
      if (!years.every((y) => (s.by != null && Math.abs(s.by - y) <= 2) || (s.dy != null && Math.abs(s.dy - y) <= 2))) continue;
      score += 1;
    }
    if (!words.length && !years.length) continue;
    hits.push({ x: r.xref, score });
  }
  return hits.sort((a, b) => b.score - a.score || nameOf(a.x).localeCompare(nameOf(b.x))).map((h_) => h_.x);
}

function searchPage(params) {
  const q = params.get('q') || '';
  const sounds = params.get('sounds') === '1';
  const people = q ? search(q, { sounds }) : [];
  const other = q ? [...T().recs.values()].filter((r) => !r.stub && ['SOUR', 'NOTE', 'OBJE', 'REPO'].includes(r.type) && nameOf(r.xref).toLowerCase().includes(q.toLowerCase())).slice(0, 50) : [];
  return { title: `Search: ${q}`, html: `<div class="pg-page wide"><form class="pg-search big" data-search><input type="search" name="q" value="${esc(q)}" placeholder="Search names, places, years" aria-label="Search" autofocus><label class="pg-switch small"><input type="checkbox" name="sounds"${sounds ? ' checked' : ''}> Sounds like</label><button class="btn primary">${ICONS.search}<span>Search</span></button></form>
    ${q ? `<h2>${people.length} ${people.length === 1 ? 'person' : 'people'}</h2>${people.length ? `<table class="pg-table pg-people"><thead><tr><th>Name</th><th>Born</th><th>Died</th><th></th></tr></thead><tbody>${people.slice(0, 300).map(personRow).join('')}</tbody></table>` : `<p class="muted">No one found.${sounds ? '' : ' Try "Sounds like" for spelling variations.'}</p>`}
    ${other.length ? `<h2>Other records</h2><ul class="pg-list">${other.map((r) => `<li>${recLink(r.xref)}</li>`).join('')}</ul>` : ''}` : '<p class="muted">Search by name ("john smith"), add a year ("smith 1880") or a place ("smith ballarat").</p>'}</div>`,
  wire: (el) => {
    const f = $('[data-search]', el);
    f.onsubmit = (e) => { e.preventDefault(); const d = new FormData(f); location.hash = href(`/search?q=${encodeURIComponent(d.get('q').trim())}${d.get('sounds') ? '&sounds=1' : ''}`); };
  } };
}

// ---------- Status, pending count, sign-in ----------
async function refreshPending() {
  if (!state.treeId || !atLeast('editor')) { state.pending = 0; return; }
  try { const d = await api('GET', `/trees/${state.treeId}`); state.pending = d.pending || 0; const i = state.me.trees.findIndex((t) => t.id === state.treeId); if (i >= 0 && d.tree) { Object.assign(state.me.trees[i], d.tree); state.info = state.me.trees[i]; } sidebar(); } catch { /* offline */ }
}

const status = $('#sync');
on((what, data) => {
  if (what === 'offline') status.dataset.state = data ? 'offline' : 'ok';
  if (what === 'offline') status.title = data ? 'Offline: showing the copy on this device' : '';
  if (what === 'syncing') status.dataset.busy = data ? '1' : '';
  if (what === 'signin') $('#signin').hidden = false;
  if (what === 'tree') { if (current.startsWith('#/t/') && !document.querySelector('.pg-dialog, dialog[open]')) { const y = main.scrollTop; const hash = location.hash; current = ''; route().then(() => { if (location.hash === hash) main.scrollTop = y; }); } }
  if (what === 'changed') { refreshPending(); if (data && data.status === 'pending') toast('Sent for review. A reviewer will look at it soon.', { ms: 5000 }); }
});
$('#signin button').onclick = () => location.reload();
window.addEventListener('pg-unread', sidebar);
window.addEventListener('hashchange', route);
// A picture whose file isn't uploaded yet: show the empty frame instead of a broken image.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG' || img.dataset.failed || !img.closest('#main')) return;
  img.dataset.failed = '1';
  img.removeAttribute('src');
  img.classList.add('pg-img-missing');
  img.alt = 'File not uploaded';
}, true);

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'p') && state.tree) { e.preventDefault(); findPerson(); }
  if (e.key === '/' && !e.target.closest('input, textarea, select, [contenteditable]') && state.tree) { e.preventDefault(); location.hash = href('/search'); }
});

// ---------- Boot ----------
async function boot() {
  try { await loadMe(); } catch (err) {
    if (err.code === 'not_invited') { main.innerHTML = `<div class="pg-page"><h1>Not invited yet</h1><p>${esc(err.message)}</p></div>`; return; }
    main.innerHTML = `<div class="pg-page"><h1>Can't reach Pedigree</h1><p class="bad">${esc(err.message)}</p><p><button type="button" class="btn" data-retry>Try again</button></p></div>`;
    $('[data-retry]', main).onclick = () => location.reload();
    return;
  }
  sidebar();
  startPolling();
  route();
  setInterval(async () => { if (document.visibilityState !== 'visible') return; try { const before = state.me.unread; await loadMe(); state.info = state.treeId ? state.me.trees.find((t) => t.id === state.treeId) : null; if (state.me.unread !== before) sidebar(); refreshPending(); } catch { /* offline */ } }, 2 * 60e3);
}
boot();

export { h, sync, parse };
