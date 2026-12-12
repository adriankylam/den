// Pedigree: app shell, routing, sidebar, home page, lists and search.
import { esc, h, $, $$, ICONS, toast, relTime, debounce, menu, closeMenus } from './ui.js';
import { state, api, on, loadMe, openTree, sync, startPolling, atLeast, kvGet, kvPut } from './store.js';
import { T, href, recHref, nameOf, lifespan, personLink, recLink, thumb, mainPhoto, placeParts, sexClass } from './fmt.js';
import { parse, first, find, all, parseName, nameWords, soundex, dmSoundex, formatDate, parseDate } from './gedcom.js';
import { relationship } from './rel.js';
import { recordPage, wireRecordPage, placeIndex, placePage, gallery } from './views.js';
import { chartPage, CHART_KINDS } from './charts.js';
import { calendarPage, upcoming, statsPage, mapPage, reportPage, toolsPage } from './tools.js';
import { reviewPage, changesPage, membersPage, settingsPage, accountPage, notificationsPage, newTree, roleName } from './admin.js';
import { pickPerson, newPerson, newSource, editRepo } from './edit.js';
import { homePage, myPage, postsPage, messagesPage, researchPage } from './blocks.js';
import { cartPage } from './cart.js';
import { treeHome } from './treehome.js';
import { pref, applyPrefs } from './prefs.js';
import { reportsIndex, listReport, REPORTS } from './reports.js';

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
  const fold = (id, label, inner) => `<details class="pg-nav-group pg-fold" data-fold="${id}"${localStorage.getItem(`pg-fold-${id}`) === '1' ? ' open' : ''}><summary class="pg-fold-head">${ICONS.chevron || ''}<span>${label}</span></summary>${inner}</details>`;
  body.innerHTML = `${t ? `
    <button type="button" class="pg-tree-switch" data-act="trees" title="Switch tree">${ICONS.tree}<span>${esc(t.name)}</span>${trees.length > 1 || state.me.admin ? ICONS.chevron || '' : ''}</button>
    <div class="pg-nav-group">
      ${link(pref('startPage') === 'tree' ? '' : '/tree', 'family', 'Tree')}
      ${link('/dashboard', 'home', 'Dashboard')}
      ${link('/people', 'people', 'People')}
      ${link('/families', 'family', 'Families')}
      ${link('/charts', 'chart', 'Charts')}
      ${link('/lists', 'list', 'Lists')}
      ${link('/calendar', 'cake', 'Calendar')}
      ${link('/map', 'map', 'Map')}
      ${link('/media', 'gallery', 'Pictures')}
      ${link('/reports', 'print', 'Reports')}
      ${state.pending && (atLeast('reviewer') || atLeast('editor')) ? link('/review', 'review', 'Review', ` <span class="pg-count">${state.pending}</span>`) : ''}
    </div>
    ${fold('more', 'More', `
      ${link('/mypage', 'person', 'My page')}
      ${link('/places', 'globe', 'Places')}
      ${atLeast('member') || t.settings.viewersSeeSources ? link('/sources', 'source', 'Sources') : ''}
      ${link('/stats', 'stats', 'Statistics')}
      ${link('/news', 'note', 'News')}
      ${link('/faq', 'comment', 'Questions')}
      ${link('/changes', 'history', 'Recent changes')}
      ${link('/cart', 'export', 'Clippings cart')}
      ${link('/search?adv=1', 'search', 'Advanced search')}`)}
    ${atLeast('editor') || atLeast('reviewer') || atLeast('manager') ? fold('manage', 'Manage', `
      ${!state.pending && (atLeast('reviewer') || atLeast('editor')) ? link('/review', 'review', 'Review') : ''}
      ${atLeast('editor') ? link('/tools', 'settings', 'Tools') : ''}
      ${atLeast('manager') ? link('/members', 'shield', 'Who can see it') : ''}
      ${atLeast('manager') ? link('/settings', 'pencil', 'Tree settings') : ''}`) : ''}` : ''}
    <div class="pg-nav-group pg-nav-me">
      <a class="pg-nav" href="#/messages" data-path="#messages">${ICONS.mail || ICONS.comment}<span>Messages</span>${state.me.messages ? ` <span class="pg-count">${state.me.messages}</span>` : ''}</a>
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
  if (best) { const f = best.closest('details.pg-fold'); if (f) f.open = true; }
}

side.addEventListener('toggle', (e) => { const f = e.target.closest && e.target.closest('details.pg-fold'); if (f) localStorage.setItem(`pg-fold-${f.dataset.fold}`, f.open ? '1' : '0'); }, true);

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
  applyPrefs();
  closeMenus();
  main.onclick = null;
  if (typeof page === 'string') page = { html: page };
  main.innerHTML = `<div class="pg-topbar"><button type="button" class="icon-btn pg-menu-btn" data-act="side" aria-label="Menu">${ICONS.menu || '☰'}</button><span class="pg-topbar-title">${esc(page.title || (state.info ? state.info.name : 'Pedigree'))}</span></div>${page.html}`;
  document.title = page.title ? `${page.title} · Pedigree` : 'Pedigree';
  $('.pg-menu-btn', main).onclick = openSide;
  if (page.wire) page.wire(main);
  for (const b of $$('.pg-home [data-act="find"], .th [data-act="find"]', main)) b.onclick = (e) => findPerson(e.currentTarget);
  for (const b of $$('.pg-home [data-act="add"], .th [data-act="add"]', main)) b.onclick = (e) => addMenu(e.currentTarget);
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
      case 'messages': show(messagesPage(params)); return;
      default: break;
    }
    return homeChooser();
  }
  const treeId = parts[1];
  if (!state.me.trees.find((t) => t.id === treeId)) { show('<div class="pg-page"><h1>Tree not found</h1><p class="muted">It doesn\'t exist, or you haven\'t been added to it.</p><p><a href="#/">Your trees</a></p></div>'); return; }
  if (state.treeId !== treeId || !state.tree) {
    if (!state.loaded || state.treeId !== treeId) main.innerHTML = '<div class="pg-loading muted">Loading the tree…</div>';
    try { await openTree(treeId); } catch (err) { show(`<div class="pg-page"><h1>Couldn't load the tree</h1><p class="bad">${esc(err.message)}</p><p><button class="btn" data-reload>Try again</button></p></div>`); $('[data-reload]', main).onclick = () => location.reload(); return; }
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

// The page Pedigree opens on (My account › Display › Start on).
function startPage(params) {
  const sp = pref('startPage');
  if (sp === 'dashboard') return homePage();
  if (sp === 'people') return peoplePage(params);
  if (sp === 'me' && state.info && state.info.person && T().has(state.info.person)) { const to = recHref(state.info.person); setTimeout(() => location.replace(to)); return { html: '<div class="pg-page"></div>' }; }
  return treeHome(params) || homePage();
}

function pageFor(sub, rest, params) {
  switch (sub) {
    case '': return [...params.keys()].length ? treeHome(params) || homePage() : startPage(params);
    case 'tree': return treeHome(params) || homePage();
    case 'dashboard': return homePage();
    case 'x': return recordPage(rest[0]);
    case 'people': return peoplePage(params);
    case 'families': return familiesPage(params);
    case 'sources': return listPage('SOUR', 'Sources', params);
    case 'repos': return listPage('REPO', 'Repositories', params);
    case 'notes': return listPage('NOTE', 'Shared notes', params);
    case 'submitters': return listPage('SUBM', 'Submitters', params);
    case 'branches': return branchesPage(params);
    case 'media': return mediaList(params);
    case 'places': return { title: 'Places', html: placePage(rest[0] || '') };
    case 'search': return searchPage(params);
    case 'chart': return chartPage(rest[0], rest[1], rest[2], params);
    case 'charts': return chartsIndex(params);
    case 'lists': return listsIndex();
    case 'calendar': return calendarPage(params);
    case 'stats': return statsPage();
    case 'map': return mapPage(params);
    case 'reports': return reportsIndex();
    case 'report': return REPORTS[rest[0]] && !['person', 'family', 'ancestors', 'descendants'].includes(rest[0]) ? listReport(rest[0], rest[1], params) : reportPage(rest[0], rest[1]);
    case 'tools': return toolsPage(rest[0], params);
    case 'mypage': return myPage();
    case 'news': return postsPage('news', params);
    case 'faq': return postsPage('faq', params);
    case 'journal': return postsPage('journal', params);
    case 'research': return researchPage(params);
    case 'cart': return cartPage();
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
  if (params.get('given')) return givenPage(params);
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
  const everyone = T().ofType('INDI').filter((r) => !r.stub).map((r) => r.xref);
  const priv = T().ofType('INDI').length - everyone.length;
  const big = everyone.length > 2000;
  const pick = letter || (big ? letters[0] : null);
  const inLetter = (x) => !pick || (T().sum(x).sort || '').toUpperCase().startsWith(pick);
  const rows = everyone.filter(inLetter).sort((a, b) => (T().sum(a).sort || '').localeCompare(T().sum(b).sort || '') || ((T().sum(a).bsort ?? 9e9) - (T().sum(b).bsort ?? 9e9)));
  const top = [...all_].sort((a, b) => b.n - a.n).slice(0, 24);
  return { title: 'People', html: `<div class="pg-page wide"><div class="pg-chart-head"><h1>People <span class="muted">${everyone.length}</span></h1><span class="pg-grow"></span>
    <nav class="pg-seg"><a class="on" href="${href('/people')}">By surname</a><a href="${href('/people?given=1')}">By first name</a><a href="${href('/branches')}">Branches</a></nav></div>
    <div class="pg-filterbar"><label class="pg-filter">${ICONS.search}<input type="search" data-filter placeholder="Filter by name, year or place" aria-label="Filter people"></label>
      <select data-sex aria-label="Sex"><option value="">Everyone</option><option value="sex-m">Men</option><option value="sex-f">Women</option></select>
      <a class="btn small ghost" href="${href('/search?adv=1')}">Advanced search</a></div>
    <div class="pg-chips">${top.map((sn) => `<a class="pg-chip" href="${href(`/people?surname=${encodeURIComponent(sn.name)}`)}">${esc(sn.name)} <span>${sn.n}</span></a>`).join('')}${all_.length > top.length ? `<a class="pg-chip ghost" href="${href('/lists')}" data-allsurnames>All ${all_.length} surnames</a>` : ''}</div>
    ${big ? letterBar(letters, href('/people?l='), pick) : ''}
    <table class="pg-table pg-people"><thead><tr><th>Name</th><th>Born</th><th>Died</th><th></th></tr></thead><tbody data-rows>${rows.map(personRow).join('')}</tbody></table>
    <p class="muted small" data-none hidden>No one matches.</p>
    ${priv ? `<p class="muted small">${priv} private ${priv === 1 ? 'person is' : 'people are'} not shown.</p>` : ''}
    <details class="pg-sec"><summary>All surnames</summary><ul class="pg-list cols pg-surnames">${all_.map((sn) => `<li><a href="${href(`/people?surname=${encodeURIComponent(sn.name)}`)}">${esc(sn.name)}</a> <span class="muted small">${sn.n}</span></li>`).join('')}</ul></details></div>`,
  wire: (el) => {
    const f = el.querySelector('[data-filter]'); const sx = el.querySelector('[data-sex]');
    const trs = [...el.querySelectorAll('[data-rows] tr')];
    const run = () => {
      const q = f.value.trim().toLowerCase(); const want = sx.value; let n = 0;
      for (const tr of trs) { const ok = (!q || tr.textContent.toLowerCase().includes(q)) && (!want || !!tr.querySelector(`.${want}`)); tr.hidden = !ok; if (ok) n++; }
      el.querySelector('[data-none]').hidden = n > 0;
    };
    f.oninput = debounce(run, 120); sx.onchange = run;
    const all2 = el.querySelector('[data-allsurnames]'); if (all2) all2.onclick = (e) => { e.preventDefault(); const d = el.querySelector('details.pg-sec'); d.open = true; d.scrollIntoView({ behavior: 'smooth' }); };
  } };
}
function startPerson() {
  const t = T(); const i = state.info || {};
  for (const x of [i.person, i.home]) if (x && t.has(x)) return x;
  const firstP = t.ofType('INDI').find((r) => !r.stub);
  return firstP ? firstP.xref : '';
}

const CHART_HELP = {
  tree: 'Walk out from one person: open and close branches of ancestors and descendants.',
  pedigree: 'Parents, grandparents and further back, left to right.',
  descendants: 'Children, grandchildren and their partners.',
  hourglass: 'Ancestors above and descendants below one person.',
  fan: 'Ancestors as a half circle, one ring per generation.',
  family: 'Parents, grandparents, brothers and sisters, partners and children on one page.',
  timeline: 'The events of a life on a line, with relatives\' events.',
  compact: 'Five generations of ancestors in a small square.',
  lifespans: 'Bars showing when each person lived.',
  book: 'A page for each family, going down the generations.',
  ancestorlist: 'Numbered list of ancestors (Ahnentafel).',
  descendantlist: 'Numbered list of descendants (d\'Aboville).',
  relationship: 'How two people are related, step by step.',
  pedmap: 'Where ancestors were born, on a map.',
  stats: 'Charts of the whole tree: ages, names, places, centuries.',
};

function chartsIndex(params) {
  const x = params.get('x') && T().has(params.get('x')) ? params.get('x') : startPerson();
  if (!x) return { title: 'Charts', html: '<div class="pg-page"><h1>Charts</h1><p class="muted">Add or import people first.</p></div>' };
  const url = (k) => (k === 'pedmap' ? `/map?ancestors=${encodeURIComponent(x)}&g=5` : k === 'stats' ? '/stats' : k === 'relationship' ? `/chart/relationship/${encodeURIComponent(x)}/${encodeURIComponent(x)}` : `/chart/${k}/${encodeURIComponent(x)}`);
  const kinds = [...Object.keys(CHART_KINDS), 'relationship', 'pedmap', 'stats'];
  const title = (k) => (CHART_KINDS[k] ? CHART_KINDS[k].title : { relationship: 'Relationship', pedmap: 'Pedigree map', stats: 'Statistics' }[k]);
  return { title: 'Charts', html: `<div class="pg-page wide"><h1>Charts</h1>
    <div class="pg-row"><span class="muted">Starting from</span> <strong>${personLink(x)}</strong> <button type="button" class="btn small" data-pickstart>${ICONS.search}<span>Someone else</span></button></div>
    <div class="pg-cards">${kinds.map((k) => `<a class="pg-card-link" href="${href(url(k))}"><strong>${esc(title(k))}</strong><span class="muted small">${esc(CHART_HELP[k] || '')}</span></a>`).join('')}</div></div>`,
  wire: (el) => { const b = el.querySelector('[data-pickstart]'); b.onclick = async () => { const p = await pickPerson(b); if (p) location.hash = href(`/charts?x=${encodeURIComponent(p)}`); }; } };
}

function listsIndex() {
  const t = T();
  const n = (type) => t.ofType(type).filter((r) => !r.stub).length;
  const items = [
    ['/people', 'People', `${n('INDI')} people, by surname`],
    ['/people?given=1', 'First names', 'Everyone by first name'],
    ['/families', 'Families', `${n('FAM')} families`],
    ['/branches', 'Branches', 'Everyone with one surname, as family branches'],
    ['/places', 'Places', 'Places by country, state and town'],
    ['/media', 'Pictures and documents', `${n('OBJE')} items`],
    (atLeast('member') || state.info.settings.viewersSeeSources) && ['/sources', 'Sources', `${n('SOUR')} sources`],
    (atLeast('member') || state.info.settings.viewersSeeSources) && ['/repos', 'Repositories', `${n('REPO')} archives and libraries`],
    ['/notes', 'Shared notes', `${n('NOTE')} notes`],
    ['/submitters', 'Submitters', 'Who sent in the research'],
  ].filter(Boolean);
  return { title: 'Lists', html: `<div class="pg-page wide"><h1>Lists</h1><div class="pg-cards">${items.map(([u, l, d]) => `<a class="pg-card-link" href="${href(u)}"><strong>${esc(l)}</strong><span class="muted small">${esc(d)}</span></a>`).join('')}</div></div>` };
}

function givenPage(params) {
  const firstName = (x) => (parseName(first(T().node(x), 'NAME')).given || '').trim();
  const xs = T().ofType('INDI').filter((r) => !r.stub).map((r) => r.xref);
  const letters = [...new Set(xs.map((x) => (firstName(x)[0] || '?').toUpperCase()))].sort();
  const pick = params.get('l') || letters[0];
  const shown = xs.filter((x) => (firstName(x)[0] || '?').toUpperCase() === pick).sort((a, b) => firstName(a).localeCompare(firstName(b)) || (T().sum(a).sort || '').localeCompare(T().sum(b).sort || ''));
  return { title: 'People by first name', html: `<div class="pg-page wide"><p class="pg-crumbs small"><a href="${href('/people')}">By surname</a></p><h1>People by first name</h1>${letterBar(letters, href('/people?given=1&l='), pick)}
    <table class="pg-table pg-people"><thead><tr><th>Name</th><th>Born</th><th>Died</th><th></th></tr></thead><tbody>${shown.map(personRow).join('')}</tbody></table></div>` };
}

// Branches (webtrees): for a surname, the earliest people who had it, and everyone descended
// from them, with those born with the surname in bold.
function branchesPage(params) {
  const surname = (params.get('surname') || '').trim();
  const all_ = surnames().sort((a, b) => b.n - a.n);
  if (!surname) return { title: 'Branches', html: `<div class="pg-page wide"><h1>Branches</h1><p class="muted small">Pick a surname to see every branch of the family that carries it.</p><ul class="pg-list cols">${all_.map((s) => `<li><a href="${href(`/branches?surname=${encodeURIComponent(s.name)}`)}">${esc(s.name)}</a> <span class="muted small">${s.n}</span></li>`).join('')}</ul></div>` };
  const key = surname.toUpperCase();
  const has = (x) => !isPrivateX(x) && all(T().node(x), 'NAME').some((nm) => (parseName(nm.value, nm).surname || '').toUpperCase() === key);
  const tops = T().ofType('INDI').map((r) => r.xref).filter((x) => has(x) && !T().parents(x).some(has));
  const seen = new Set();
  const walk = (x, depth) => {
    if (seen.has(x) || depth > 25) return '';
    seen.add(x);
    const kids = T().fams(x).map((f) => {
      const sp = T().spouse(f, x);
      const inner = T().family(f).chil.map((c) => walk(c, depth + 1)).join('');
      return `<li class="pg-desc-sp"><span class="muted small">with</span> ${sp ? personLink(sp) : 'unknown'}${inner ? `<ul class="pg-desclist">${inner}</ul>` : ''}</li>`;
    }).join('');
    return `<li>${has(x) ? `<strong>${personLink(x)}</strong>` : personLink(x)}${kids ? `<ul class="pg-desclist">${kids}</ul>` : ''}</li>`;
  };
  const body = tops.sort((a, b) => (T().sum(a).bsort ?? 9e9) - (T().sum(b).bsort ?? 9e9)).map((x) => walk(x, 0)).join('');
  return { title: `Branches: ${surname}`, html: `<div class="pg-page wide"><p class="pg-crumbs small"><a href="${href('/branches')}">All surnames</a></p><h1>Branches of the ${esc(surname)} family</h1><p class="muted small">${tops.length} ${tops.length === 1 ? 'branch starts' : 'branches start'} with someone whose parents didn't have the name.</p><ul class="pg-desclist top">${body}</ul></div>` };
}
const isPrivateX = (x) => { const r = T().get(x); return !r || r.stub; };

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
  const tabs = [['sources', 'Sources'], ['repos', 'Repositories'], ['notes', 'Shared notes'], ['submitters', 'Submitters']].map(([p, l]) => `<a class="${title === l ? 'on' : ''}" href="${href(`/${p}`)}">${l}</a>`).join('');
  const extra = (x) => {
    const n = T().node(x);
    if (type === 'SOUR') return esc([first(n, 'AUTH'), first(n, 'PUBL')].filter(Boolean).join(' · ').slice(0, 140));
    if (type === 'REPO') return esc(placeParts(first(find(n, 'ADDR') || {}, 'CITY') || first(n, 'ADDR')).join(', '));
    if (type === 'SUBM') return esc([first(n, 'ADDR'), first(n, 'EMAIL'), first(n, 'PHON')].filter(Boolean).join(' · ').slice(0, 140));
    return '';
  };
  const used = new Map();
  for (const r of T().recs.values()) for (const [, p] of T().sum(r.xref).links) used.set(p, (used.get(p) || 0) + 1);
  return { title, html: `<div class="pg-page wide"><nav class="pg-tabs">${tabs}</nav><div class="pg-chart-head"><h1>${title} <span class="muted">${recs.length}</span></h1><span class="pg-grow"></span>
    <input type="search" class="pg-filter" placeholder="Filter" value="${esc(q)}" data-filter aria-label="Filter">
    ${atLeast('editor') && type === 'SOUR' ? `<button type="button" class="btn" data-new>${ICONS.plus}<span>New source</span></button>` : ''}${atLeast('editor') && type === 'REPO' ? `<button type="button" class="btn" data-new>${ICONS.plus}<span>New repository</span></button>` : ''}</div>
    <table class="pg-table"><thead><tr><th>${type === 'NOTE' ? 'Note' : type === 'SUBM' ? 'Name' : 'Title'}</th><th>${type === 'SOUR' ? 'Author, publication' : type === 'REPO' ? 'Where' : type === 'SUBM' ? 'Contact' : ''}</th><th>Used</th></tr></thead><tbody>${recs.map((x) => `<tr><td><a href="${recHref(x)}">${esc(nameOf(x).slice(0, 120))}</a></td><td class="small">${extra(x)}</td><td class="muted small">${used.get(x) || 0}</td></tr>`).join('')}</tbody></table></div>`,
  wire: (el) => {
    const f = $('[data-filter]', el);
    f.oninput = debounce(() => { location.replace(href(`/${{ SOUR: 'sources', REPO: 'repos', NOTE: 'notes', SUBM: 'submitters' }[type]}${f.value ? `?q=${encodeURIComponent(f.value)}` : ''}`)); }, 300);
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

const ADV_FIELDS = [
  ['given', 'First names'], ['surname', 'Surname'], ['bplace', 'Birth place'], ['dplace', 'Death place'],
  ['father', 'Father\'s name'], ['mother', 'Mother\'s name'], ['spouse', 'Partner\'s name'], ['occu', 'Occupation'],
];
function advancedSearch(params) {
  const t = T();
  const v = (k) => (params.get(k) || '').trim();
  const sounds = params.get('sounds') === '1';
  const words = (s) => nameWords(s);
  const nameHit = (x, want) => {
    if (!want) return true;
    const have = words(nameOf(x));
    return words(want).every((w) => have.some((h2) => (sounds ? soundex(h2) === soundex(w) || dmSoundex(h2).some((c) => dmSoundex(w).includes(c)) : h2.startsWith(w))));
  };
  const partHit = (x, want, part) => {
    if (!want) return true;
    const n = find(t.node(x), 'NAME'); const pn = n ? parseName(n.value, n) : { given: '', surname: '' };
    const have = words(pn[part] || '');
    return words(want).every((w) => have.some((h2) => (sounds ? soundex(h2) === soundex(w) : h2.startsWith(w))));
  };
  const factOf = (x, tags) => { const n = t.node(x); for (const tg of tags) { const f = find(n, tg); if (f) return f; } return null; };
  const yearOk = (f, from, to) => { if (!from && !to) return true; const d = f ? parseDate(first(f, 'DATE')) : null; if (!d || !d.d1) return false; const y = d.d1.y; return (!from || y >= Number(from)) && (!to || y <= Number(to)); };
  const placeOk = (f, want) => !want || (f && first(f, 'PLAC').toLowerCase().includes(want.toLowerCase()));
  const any = ADV_FIELDS.some(([k]) => v(k)) || v('sex') || v('bfrom') || v('bto') || v('dfrom') || v('dto');
  const out = !any ? [] : t.ofType('INDI').filter((r) => !r.stub && !isPrivateX(r.xref)).map((r) => r.xref).filter((x) => {
    const p = t.person(x) || {};
    if (v('sex') && p.sex !== v('sex')) return false;
    if (!partHit(x, v('given'), 'given') || !partHit(x, v('surname'), 'surname')) return false;
    const b = factOf(x, ['BIRT', 'CHR', 'BAPM']); const d = factOf(x, ['DEAT', 'BURI', 'CREM']);
    if (!yearOk(b, v('bfrom'), v('bto')) || !placeOk(b, v('bplace'))) return false;
    if (!yearOk(d, v('dfrom'), v('dto')) || !placeOk(d, v('dplace'))) return false;
    if (v('father') && !(t.father(x) && nameHit(t.father(x), v('father')))) return false;
    if (v('mother') && !(t.mother(x) && nameHit(t.mother(x), v('mother')))) return false;
    if (v('spouse') && !t.spouses(x).some((sp) => nameHit(sp, v('spouse')))) return false;
    if (v('occu') && !all(t.node(x), 'OCCU').some((o) => o.value.toLowerCase().includes(v('occu').toLowerCase()))) return false;
    return true;
  });
  const inp = (k, l, extra = '') => `<label class="field">${l}<input name="${k}" value="${esc(v(k))}" autocomplete="off"${extra}></label>`;
  return { title: 'Advanced search', html: `<div class="pg-page wide"><nav class="pg-tabs"><a href="${href('/search')}">Quick search</a><a class="on" href="${href('/search?adv=1')}">Advanced search</a><a href="${href('/search?all=1')}">Search everything</a></nav>
    <h1>Advanced search</h1><form data-adv class="pg-grid2 pg-adv">
    ${ADV_FIELDS.slice(0, 2).map(([k, l]) => inp(k, l)).join('')}
    <label class="field">Sex<select name="sex"><option value="">Any</option>${[['M', 'Male'], ['F', 'Female'], ['U', 'Unknown']].map(([a, l]) => `<option value="${a}"${v('sex') === a ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <div class="field">Born between<div class="pg-row"><input name="bfrom" value="${esc(v('bfrom'))}" inputmode="numeric" placeholder="year" aria-label="Born from year"><span class="muted">and</span><input name="bto" value="${esc(v('bto'))}" inputmode="numeric" placeholder="year" aria-label="Born to year"></div></div>
    ${inp('bplace', 'Birth place')}
    <div class="field">Died between<div class="pg-row"><input name="dfrom" value="${esc(v('dfrom'))}" inputmode="numeric" placeholder="year" aria-label="Died from year"><span class="muted">and</span><input name="dto" value="${esc(v('dto'))}" inputmode="numeric" placeholder="year" aria-label="Died to year"></div></div>
    ${ADV_FIELDS.slice(3).map(([k, l]) => inp(k, l)).join('')}
    <label class="pg-switch full"><input type="checkbox" name="sounds"${sounds ? ' checked' : ''}> Names that sound alike (Soundex and Daitch-Mokotoff)</label>
    <div class="full"><button class="btn primary">${ICONS.search}<span>Search</span></button></div></form>
    ${any ? `<h2>${out.length} ${out.length === 1 ? 'person' : 'people'}</h2>${out.length ? `<table class="pg-table pg-people"><thead><tr><th>Name</th><th>Born</th><th>Died</th><th></th></tr></thead><tbody>${out.slice(0, 500).map(personRow).join('')}</tbody></table>` : '<p class="muted">No one matches all of those.</p>'}` : ''}</div>`,
  wire: (el) => { const f = $('[data-adv]', el); f.onsubmit = (e) => { e.preventDefault(); const q = new URLSearchParams({ adv: '1' }); for (const [k, val] of new FormData(f)) if (String(val).trim()) q.set(k, k === 'sounds' ? '1' : String(val).trim()); location.hash = href(`/search?${q}`); }; } };
}

// Search the full text of every record you can see: facts, notes, sources, places.
function everythingSearch(params) {
  const q = (params.get('q') || '').trim();
  const t = T();
  const hits = [];
  if (q.length > 1) {
    const ql = q.toLowerCase();
    for (const r of t.recs.values()) {
      if (r.stub || isPrivateX(r.xref) || !r.gedcom) continue;
      const i = r.gedcom.toLowerCase().indexOf(ql);
      if (i < 0) continue;
      const line = r.gedcom.slice(r.gedcom.lastIndexOf('\n', i) + 1, (r.gedcom.indexOf('\n', i) + 1 || r.gedcom.length + 1) - 1).replace(/^\d+ (@[^@]+@ )?/, '').replace(/@[^@\s]+@/g, '');
      hits.push({ x: r.xref, type: r.type, line });
      if (hits.length >= 500) break;
    }
  }
  const types = { INDI: 'Person', FAM: 'Family', SOUR: 'Source', NOTE: 'Note', OBJE: 'Picture', REPO: 'Repository', SUBM: 'Submitter' };
  return { title: 'Search everything', html: `<div class="pg-page wide"><nav class="pg-tabs"><a href="${href('/search')}">Quick search</a><a href="${href('/search?adv=1')}">Advanced search</a><a class="on" href="${href('/search?all=1')}">Search everything</a></nav>
    <h1>Search everything</h1><form class="pg-search big" data-all><input type="search" name="q" value="${esc(q)}" placeholder="Words in facts, notes, sources, places…" aria-label="Search everything"><button class="btn primary">${ICONS.search}<span>Search</span></button></form>
    ${q ? `<h2>${hits.length}${hits.length >= 500 ? '+' : ''} records</h2>${hits.length ? `<table class="pg-table"><thead><tr><th>Record</th><th>Kind</th><th>Where it matched</th></tr></thead><tbody>${hits.map((hh) => `<tr><td>${recLink(hh.x)}</td><td class="muted small">${types[hh.type] || hh.type}</td><td class="small">${esc(hh.line.slice(0, 140))}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nothing found.</p>'}` : ''}</div>`,
  wire: (el) => { const f = $('[data-all]', el); f.onsubmit = (e) => { e.preventDefault(); location.hash = href(`/search?all=1&q=${encodeURIComponent(new FormData(f).get('q').trim())}`); }; } };
}

function searchPage(params) {
  if (params.get('adv')) return advancedSearch(params);
  if (params.get('all')) return everythingSearch(params);
  const q = params.get('q') || '';
  const sounds = params.get('sounds') === '1';
  const people = q ? search(q, { sounds }) : [];
  const other = q ? [...T().recs.values()].filter((r) => !r.stub && ['SOUR', 'NOTE', 'OBJE', 'REPO'].includes(r.type) && nameOf(r.xref).toLowerCase().includes(q.toLowerCase())).slice(0, 50) : [];
  return { title: q ? `Search: ${q}` : 'Search', html: `<div class="pg-page wide"><nav class="pg-tabs"><a class="on" href="${href('/search')}">Quick search</a><a href="${href('/search?adv=1')}">Advanced search</a><a href="${href('/search?all=1')}">Search everything</a></nav><form class="pg-search big" data-search><input type="search" name="q" value="${esc(q)}" placeholder="Search names, places, years" aria-label="Search" autofocus><label class="pg-switch small"><input type="checkbox" name="sounds"${sounds ? ' checked' : ''}> Sounds like</label><button class="btn primary">${ICONS.search}<span>Search</span></button></form>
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
  if (img.tagName === 'image' && img.closest && img.closest('#main')) { img.remove(); return; }
  if (img.tagName !== 'IMG' || img.dataset.failed || !img.closest('#main')) return;
  img.dataset.failed = '1';
  if (img.classList.contains('pg-thumb')) {
    const w = img.getAttribute('width') || 40;
    const span = document.createElement('span');
    span.className = `${img.className} pg-thumb-none`;
    span.style.cssText = `width:${w}px;height:${w}px`;
    span.innerHTML = ICONS.person;
    img.replaceWith(span);
    return;
  }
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
