// Home page and "My page" blocks (like webtrees' home page blocks), plus news, FAQ, stories,
// journal, favourites and messages. Blocks are listed in tree settings (home page) or in your
// own preferences (My page); each one draws itself from the tree copy in the browser, or from a
// small API call for the things kept on the server (news, favourites, messages...).
import { esc, $, $$, ICONS, toast, relTime, dateTime, confirmDialog, menu } from './ui.js';
import { state, api, atLeast, loadMe } from './store.js';
import { T, href, recHref, nameOf, lifespan, recLink, thumb, mainPhoto, isPrivate, first, all, parseDate, md } from './fmt.js';
import { parseName, MONTH_NAMES, fromJdn } from './gedcom.js';
import { relationship } from './rel.js';
import { upcoming, yahrzeits } from './tools.js';
import { formDialog, pickPerson, newPerson } from './edit.js';
import { roleName } from './admin.js';

const BLOCKS = {
  welcome: { label: 'Welcome text', where: 'home' },
  person: { label: 'Starting person and charts' },
  news: { label: 'News' },
  favourites: { label: 'Tree favourites' },
  myfavourites: { label: 'My favourites' },
  onthisday: { label: 'On this day' },
  upcoming: { label: 'Coming up (birthdays, anniversaries)' },
  yahrzeit: { label: 'Yahrzeits (Hebrew calendar)' },
  recent: { label: 'Recent changes' },
  comments: { label: 'Latest comments' },
  surnames: { label: 'Top surnames' },
  givennames: { label: 'Top given names' },
  slideshow: { label: 'Slide show of pictures' },
  stats: { label: 'Tree statistics' },
  html: { label: 'Text block' },
  faq: { label: 'Frequently asked questions' },
  research: { label: 'Research tasks' },
  journal: { label: 'My journal' },
  messages: { label: 'My messages' },
  relatives: { label: 'How am I related?' },
  charts: { label: 'A chart' },
  review: { label: 'Changes waiting for review' },
  stories: { label: 'Latest stories' },
  members: { label: 'Who\'s in this tree' },
};
export const MY_PAGE = ['person', 'messages', 'myfavourites', 'journal', 'research', 'upcoming', 'review', 'relatives'].map((type) => ({ type }));

const card = (title, body, { more = '', cls = '', actions = '', empty = false } = {}) => `<section class="pg-card pg-block ${cls}${empty ? ' is-empty' : ''}"><div class="pg-block-head"><h2>${esc(title)}</h2>${actions}</div>${body}${more}</section>`;
const moreLink = (path, text) => `<a class="small" href="${href(path)}">${esc(text)}</a>`;

// ---------- Draw a list of blocks ----------
export function blocksHtml(list) {
  const main = list.filter((b) => b.col !== 'side');
  const side = list.filter((b) => b.col === 'side');
  const one = (b, i) => `<div class="pg-block-slot" data-block="${esc(b.type)}" data-i="${i}">${syncBlock(b) || card(BLOCKS[b.type] ? BLOCKS[b.type].label : b.type, '<p class="muted small">Loading…</p>')}</div>`;
  return `<div class="pg-blocks${side.length ? ' has-side' : ''}"><div class="pg-blocks-main">${main.map((b) => one(b, list.indexOf(b))).join('')}</div>${side.length ? `<div class="pg-blocks-side">${side.map((b) => one(b, list.indexOf(b))).join('')}</div>` : ''}</div>`;
}

export function wireBlocks(el, list) {
  for (const slot of $$('.pg-block-slot', el)) {
    const b = list[Number(slot.dataset.i)];
    if (ASYNC[b.type]) ASYNC[b.type](slot, b).catch((err) => { slot.innerHTML = card(BLOCKS[b.type].label, `<p class="muted small">${esc(err.message)}</p>`); });
    if (WIRE[b.type]) WIRE[b.type](slot, b);
  }
}

function people() { return T().ofType('INDI').filter((r) => !r.stub).map((r) => r.xref); }

// Blocks drawn at once from the tree copy.
function syncBlock(b) {
  const t = state.info;
  const o = b.opts || {};
  switch (b.type) {
    case 'person': {
      const me = t.person && T().has(t.person) ? t.person : null;
      const home = t.home && T().has(t.home) ? t.home : me;
      if (!home) return card('Starting person', `<p class="muted small">${atLeast('manager') ? 'Pick a starting person on someone\'s page (⋯ › Make this the home person).' : 'No starting person yet.'}</p>`, { empty: true });
      const photo = mainPhoto(home);
      return `<section class="pg-card pg-block pg-home-person"><div class="pg-row">${photo ? thumb(home, { size: 72 }) : ''}<div><div class="muted small">${me === home ? 'You' : 'Starting person'}</div><a class="big" href="${recHref(home)}">${esc(nameOf(home))}</a><div class="muted small">${esc(lifespan(home))}</div></div></div>
        <div class="pg-row wrap">${[['pedigree', 'chart', 'Ancestors'], ['descendants', 'tree', 'Descendants'], ['tree', 'family', 'Family tree'], ['fan', 'fan', 'Fan'], ['compact', 'chart', 'Compact']].map(([k, ic, l]) => `<a class="btn small" href="${href(`/chart/${k}/${encodeURIComponent(home)}`)}">${ICONS[ic]}<span>${l}</span></a>`).join('')}</div>
        ${!me && atLeast('member') ? '<p class="muted small">Ask a manager to link you to yourself in the tree, to see how you\'re related to everyone.</p>' : ''}</section>`;
    }
    case 'onthisday': {
      const now = new Date();
      const list = upcoming(0).filter((e) => e.in === 0);
      return card(`On this day, ${now.getDate()} ${MONTH_NAMES[now.getMonth()]}`, list.length ? `<ul class="pg-list">${list.map(eventLine).join('')}</ul>` : '<p class="muted small">Nothing recorded for today.</p>', { more: moreLink('/calendar?view=today', 'Calendar'), empty: !list.length });
    }
    case 'upcoming': {
      const days = Number(o.days) || 21;
      const up = upcoming(days).filter((e) => e.in > 0 || o.today !== false).slice(0, Number(o.max) || 12);
      return card('Coming up', up.length ? `<ul class="pg-list">${up.map(eventLine).join('')}</ul>` : `<p class="muted small">No birthdays or anniversaries in the next ${days} days.</p>`, { more: moreLink('/calendar', 'Calendar'), empty: !up.length });
    }
    case 'yahrzeit': {
      const list = yahrzeits().slice(0, Number(o.max) || 8);
      const g = (j) => { const d = fromJdn(j); return `${d.d} ${MONTH_NAMES[d.m - 1]}`; };
      return card('Yahrzeits', list.length ? `<ul class="pg-list">${list.map((q) => `<li>${recLink(q.x)} <span class="muted small">${esc(g(q.j))}, ${q.years} years</span></li>`).join('')}</ul>` : '<p class="muted small">None in the next year.</p>', { more: moreLink('/calendar?view=yahrzeit', 'All yahrzeits') });
    }
    case 'recent': {
      const recent = [...T().recs.values()].filter((r) => (r.type === 'INDI' || r.type === 'FAM') && !r.stub).sort((a, b) => b.rev - a.rev).slice(0, Number(o.max) || 8);
      return card('Recently changed', `<ul class="pg-list">${recent.map((r) => `<li>${recLink(r.xref)}</li>`).join('')}</ul>`, { more: moreLink('/changes', 'All changes') });
    }
    case 'surnames': return card('Top surnames', topNames('surname', Number(o.max) || 30), { more: moreLink('/people', 'Everyone') });
    case 'givennames': return card('Top given names', topNames('given', Number(o.max) || 10));
    case 'stats': {
      const s = quickStats();
      return card('Tree statistics', `<dl class="pg-dl">${s.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`, { more: moreLink('/stats', 'More statistics') });
    }
    case 'slideshow': {
      const pics = T().ofType('OBJE').filter((r) => !r.stub).map((r) => r.xref).filter((m) => /\.(jpe?g|png|gif|webp)$/i.test(first(T().node(m), 'FILE')));
      if (!pics.length) return card('Pictures', '<p class="muted small">No pictures yet.</p>');
      return `<section class="pg-card pg-block pg-slides" data-pics="${esc(pics.join(' '))}"><div class="pg-block-head"><h2>Pictures</h2><button type="button" class="icon-btn small" data-next aria-label="Next">›</button></div><div class="pg-slide"></div></section>`;
    }
    case 'relatives': {
      const me = t.person && T().has(t.person) ? t.person : null;
      if (!me) return card('How am I related?', '<p class="muted small">Ask a manager to link you to yourself in the tree first.</p>');
      return card('How am I related?', `<p class="muted small">Pick anyone to see how you're connected.</p><button type="button" class="btn small" data-rel>${ICONS.link2}<span>Choose a person</span></button>`);
    }
    case 'charts': {
      const x = o.xref && T().has(o.xref) ? o.xref : t.home || t.person;
      if (!x || !T().has(x)) return '';
      const kind = o.chart || 'pedigree';
      return card('Chart', `<p><a class="btn small" href="${href(`/chart/${kind}/${encodeURIComponent(x)}`)}">${ICONS.chart}<span>Open the ${esc(kind)} chart for ${esc(nameOf(x))}</span></a></p>`);
    }
    case 'research': {
      const list = researchTasks().filter((r) => !r.done).slice(0, Number(o.max) || 10);
      return card('Research tasks', list.length ? `<ul class="pg-list">${list.map((r) => `<li>${recLink(r.x)}: ${esc(r.text)}${r.date ? ` <span class="muted small">${esc(r.date)}</span>` : ''}</li>`).join('')}</ul>` : '<p class="muted small">No open research tasks.</p>', { more: moreLink('/research', 'All tasks') });
    }
    default: return '';
  }
}

function eventLine(e) {
  const when = e.in === 0 ? '<strong>Today</strong>' : e.in === 1 ? 'Tomorrow' : `<span class="muted">${esc(new Date(Date.now() + e.in * 864e5).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>`;
  const what = e.tag === 'BIRT' ? (T().isLiving(e.x) ? `birthday${e.turns != null ? `, ${e.turns}` : ''}` : `born ${e.turns != null ? `${e.turns} years ago` : ''}`)
    : e.tag === 'MARR' ? `anniversary${e.turns != null ? `, ${e.turns} years` : ''}` : `died ${e.turns != null ? `${e.turns} years ago` : ''}`;
  return `<li>${when} · ${recLink(e.x)} <span class="muted small">${what}</span></li>`;
}

function topNames(which, max) {
  const m = new Map();
  for (const x of people()) {
    const nm = all(T().node(x), 'NAME')[0];
    if (!nm) continue;
    const p = parseName(nm.value, nm);
    const keys = which === 'surname' ? [p.surname].filter(Boolean) : (p.given || '').split(/\s+/).slice(0, 1).filter(Boolean);
    for (const k of keys) { const key = k.toUpperCase(); const e = m.get(key) || { name: k, n: 0, sex: {} }; e.n += 1; m.set(key, e); }
  }
  const list = [...m.values()].sort((a, b) => b.n - a.n).slice(0, max);
  if (!list.length) return '<p class="muted small">None yet.</p>';
  if (which === 'given') return `<ol class="pg-list">${list.map((e) => `<li><a href="${href(`/search?q=${encodeURIComponent(e.name)}`)}">${esc(e.name)}</a> <span class="muted small">${e.n}</span></li>`).join('')}</ol>`;
  const top = list[0].n;
  return `<p class="pg-cloud">${list.sort((a, b) => a.name.localeCompare(b.name)).map((x) => `<a href="${href(`/people?surname=${encodeURIComponent(x.name)}`)}" style="font-size:${(0.85 + (x.n / top) * 0.8).toFixed(2)}em">${esc(x.name)}</a>`).join(' ')}</p>`;
}

function quickStats() {
  const ps = people();
  let m = 0; let f = 0; let living = 0; let minY = Infinity; let maxY = -Infinity;
  for (const x of ps) {
    const p = T().person(x);
    if (p.sex === 'M') m += 1; else if (p.sex === 'F') f += 1;
    if (T().isLiving(x)) living += 1;
    if (p.by != null) { minY = Math.min(minY, p.by); maxY = Math.max(maxY, p.by); }
  }
  const surnames = new Set(ps.map((x) => (parseName(first(T().node(x), 'NAME')).surname || '').toUpperCase()).filter(Boolean));
  return [['People', ps.length.toLocaleString()], ['Men', m.toLocaleString()], ['Women', f.toLocaleString()], ['Living', living.toLocaleString()], ['Families', T().ofType('FAM').filter((r) => !r.stub).length.toLocaleString()],
    ['Surnames', surnames.size.toLocaleString()], ['Sources', T().ofType('SOUR').length.toLocaleString()], ['Pictures', T().ofType('OBJE').length.toLocaleString()],
    ...(minY !== Infinity ? [['Births from', `${minY} to ${maxY}`]] : [])];
}

// Research tasks are _TODO facts (webtrees' own tag) on people and families.
export function researchTasks() {
  const out = [];
  for (const r of T().recs.values()) {
    if (r.stub || (r.type !== 'INDI' && r.type !== 'FAM')) continue;
    const n = T().node(r.xref);
    n.children.forEach((c, i) => {
      if (c.tag !== '_TODO') return;
      out.push({ x: r.xref, i, text: c.value || first(c, 'NOTE') || '(no description)', date: first(c, 'DATE'), done: !!first(c, '_WT_DONE') || /^(done|y)$/i.test(first(c, '_STAT') || ''), who: first(c, '_WT_USER') });
    });
  }
  return out;
}

// Blocks that load something from the server first.
const ASYNC = {
  async welcome(slot) {
    const d = await api('GET', `/trees/${state.treeId}/posts?kind=html`);
    const p = d.posts.find((x) => x.title === 'welcome');
    const t = state.info;
    slot.innerHTML = card(`Welcome to ${t.name}`, `${p ? `<div class="pg-md">${md(p.body)}</div>` : `<p>${t.people.toLocaleString()} people and ${t.families.toLocaleString()} families${t.role !== 'manager' ? `. You're a ${esc(roleName(t.role).toLowerCase())} here` : ''}.</p>`}`,
      { empty: !p, actions: atLeast('manager') ? `<button type="button" class="icon-btn small" data-edit-welcome aria-label="Edit welcome text">${ICONS.pencil}</button>` : '' });
    const b = $('[data-edit-welcome]', slot);
    if (b) b.onclick = async () => {
      const v = await formDialog('Welcome text', `<label class="field">Shown at the top of the home page. You can use **bold**, *italic*, lists and links.<textarea name="body" rows="10">${esc(p ? p.body : '')}</textarea></label>`, { wide: true });
      if (!v) return;
      if (p) await api('PATCH', `/trees/${state.treeId}/posts/${p.id}`, { body: v.body || ' ' });
      else await api('POST', `/trees/${state.treeId}/posts`, { kind: 'html', title: 'welcome', body: v.body || ' ' });
      ASYNC.welcome(slot);
    };
  },
  async html(slot, b) {
    const d = await api('GET', `/trees/${state.treeId}/posts?kind=html`);
    const p = d.posts.find((x) => x.title === (b.opts && b.opts.name));
    slot.innerHTML = p ? card(b.opts.heading || '', `<div class="pg-md">${md(p.body)}</div>`) : '';
  },
  async news(slot, b) { await postsBlock(slot, 'news', 'News', Number(b.opts && b.opts.max) || 3); },
  async faq(slot) { await postsBlock(slot, 'faq', 'Questions and answers', 5, { titles: true }); },
  async journal(slot) { await postsBlock(slot, 'journal', 'My journal', 3); },
  async stories(slot) {
    const d = await api('GET', `/trees/${state.treeId}/posts?kind=story`);
    const list = d.posts.filter((p) => T().has(p.xref)).slice(0, 5);
    slot.innerHTML = card('Latest stories', list.length ? `<ul class="pg-list">${list.map((p) => `<li><a href="${recHref(p.xref)}#stories">${esc(p.title || 'Story')}</a> · ${esc(nameOf(p.xref))}</li>`).join('')}</ul>` : '<p class="muted small">No stories yet. Add one from a person\'s page.</p>', { empty: !list.length });
  },
  async favourites(slot) { await favBlock(slot, true); },
  async myfavourites(slot) { await favBlock(slot, false); },
  async comments(slot) {
    const d = await api('GET', `/trees/${state.treeId}/comments?recent=1`);
    const list = (d.comments || []).filter((c) => T().has(c.xref)).slice(0, 6);
    slot.innerHTML = card('Latest comments', list.length ? `<ul class="pg-list">${list.map((c) => `<li><a href="${recHref(c.xref)}#comments">${esc(nameOf(c.xref))}</a>: <span>${esc(c.body.length > 90 ? `${c.body.slice(0, 90)}…` : c.body)}</span> <span class="muted small">${esc(c.authorName || '')}, ${esc(relTime(c.at))}</span></li>`).join('')}</ul>` : '<p class="muted small">No comments yet.</p>', { empty: !list.length });
  },
  async messages(slot) {
    const d = await api('GET', '/messages');
    const list = d.messages.slice(0, 5);
    slot.innerHTML = card('My messages', list.length ? `<ul class="pg-list">${list.map((m) => `<li class="${m.read ? '' : 'unread'}"><a href="#/messages?id=${m.id}">${esc(m.subject || m.body.slice(0, 60))}</a> <span class="muted small">from ${esc(m.fromName)}, ${esc(relTime(m.at))}</span></li>`).join('')}</ul>` : '<p class="muted small">No messages.</p>', { more: '<a class="small" href="#/messages">All messages</a>' });
  },
  async review(slot) {
    if (!atLeast('editor')) { slot.innerHTML = ''; return; }
    const n = state.pending || 0;
    slot.innerHTML = card('Waiting for review', `<p>${n ? `${n} change${n === 1 ? '' : 's'} waiting${atLeast('reviewer') ? ' for you to look at' : ''}.` : 'Nothing waiting.'}</p>`, { more: moreLink('/review', 'Review') });
  },
  async members(slot) {
    const d = await api('GET', `/trees/${state.treeId}/contacts`);
    slot.innerHTML = card('Who\'s in this tree', `<ul class="pg-list">${d.people.slice(0, 30).map((p) => `<li>${esc(p.name)}${p.manager ? ' <span class="muted small">manager</span>' : ''}</li>`).join('')}</ul>`, { more: '<a class="small" href="#/messages?new=1">Send a message</a>' });
  },
};

const WIRE = {
  relatives(slot) {
    const b = $('[data-rel]', slot);
    if (b) b.onclick = async (e) => { const x = await pickPerson(e.currentTarget); if (x) location.hash = href(`/chart/relationship/${encodeURIComponent(state.info.person)}/${encodeURIComponent(x)}`); };
  },
  slideshow(slot) {
    const box = $('.pg-slides', slot);
    if (!box) return;
    const pics = box.dataset.pics.split(' ');
    let i = Math.floor(Math.random() * pics.length);
    const show = () => {
      const m = pics[i % pics.length];
      const used = usersOf(m);
      $('.pg-slide', box).innerHTML = `<a href="${recHref(used[0] || m)}">${thumb(m, { size: 320, cls: 'pg-slide-img' })}</a><div class="small">${esc(nameOf(m))}${used.length ? ` · ${used.slice(0, 3).map((x) => recLink(x)).join(', ')}` : ''}</div>`;
      i += 1;
    };
    show();
    $('[data-next]', box).onclick = show;
    const timer = setInterval(() => { if (!document.body.contains(box)) clearInterval(timer); else if (document.visibilityState === 'visible') show(); }, 8000);
  },
};

function usersOf(m) {
  const out = [];
  for (const r of T().recs.values()) if (!r.stub && (r.type === 'INDI' || r.type === 'FAM') && T().sum(r.xref).links.some(([, y]) => y === m)) out.push(r.xref);
  return out;
}

async function postsBlock(slot, kind, title, max, { titles = false } = {}) {
  const d = await api('GET', `/trees/${state.treeId}/posts?kind=${kind}`);
  const list = d.posts.slice(0, max);
  const path = href(`/${kind}`);
  slot.innerHTML = card(title, list.length ? (titles ? `<ul class="pg-list">${list.map((p) => `<li><a href="${path}#p${p.id}">${esc(p.title || p.body.slice(0, 80))}</a></li>`).join('')}</ul>`
    : list.map((p) => `<article class="pg-post">${p.title ? `<h3>${esc(p.title)}</h3>` : ''}<div class="pg-md">${md(p.body.length > 600 ? `${p.body.slice(0, 600)}…` : p.body)}</div><div class="muted small">${esc(p.authorName)}, ${esc(relTime(p.at))}</div></article>`).join(''))
    : `<p class="muted small">${kind === 'journal' ? 'Your private notes. Only you see them.' : 'Nothing yet.'}</p>`,
  { more: `<a class="small" href="${path}">${d.canWrite ? (list.length ? 'All, or write one' : 'Write one') : 'All'}</a>`, empty: !list.length && kind !== 'journal' });
}

async function favBlock(slot, shared) {
  const d = await api('GET', `/trees/${state.treeId}/favourites`);
  const list = (shared ? d.tree : d.mine).filter((f) => !f.xref || T().has(f.xref));
  const canEdit = shared ? d.canTree : true;
  slot.innerHTML = card(shared ? 'Favourites' : 'My favourites', list.length ? `<ul class="pg-list pg-favs">${list.map((f) => `<li>${f.xref ? recLink(f.xref) : `<a href="${esc(f.url)}"${f.url.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${esc(f.title || f.url)}</a>`}${f.note ? ` <span class="muted small">${esc(f.note)}</span>` : ''}${canEdit ? ` <button type="button" class="icon-btn small" data-del="${f.id}" aria-label="Remove">×</button>` : ''}</li>`).join('')}</ul>`
    : `<p class="muted small">${shared ? 'Managers can add people and links everyone should find quickly.' : 'Star people you look at often (⋯ › Add to my favourites).'}</p>`,
  { actions: canEdit ? `<button type="button" class="icon-btn small" data-add aria-label="Add">${ICONS.plus}</button>` : '', empty: !list.length && shared });
  const add = $('[data-add]', slot);
  if (add) add.onclick = (e) => addFavourite(e.currentTarget, shared).then(() => favBlock(slot, shared));
  for (const b of $$('[data-del]', slot)) b.onclick = async () => { await api('DELETE', `/trees/${state.treeId}/favourites/${b.dataset.del}`); favBlock(slot, shared); };
}

export async function addFavourite(anchor, shared, xref = null) {
  if (xref) { await api('POST', `/trees/${state.treeId}/favourites`, { xref, tree: shared }); toast(shared ? 'Added to the tree\'s favourites' : 'Added to your favourites'); return; }
  return new Promise((resolve) => {
    menu(anchor, [
      { label: 'A person', icon: ICONS.person, onClick: async () => { const x = await pickPerson(anchor); if (x) await api('POST', `/trees/${state.treeId}/favourites`, { xref: x, tree: shared }); resolve(); } },
      { label: 'A link', icon: ICONS.link2, onClick: async () => {
        const v = await formDialog('Add a link', '<label class="field">Title<input name="title" required></label><label class="field">Link<input name="url" type="url" placeholder="https://" required></label><label class="field">Note<input name="note"></label>');
        if (v) { try { await api('POST', `/trees/${state.treeId}/favourites`, { ...v, tree: shared }); } catch (err) { toast(err.message); } }
        resolve();
      } },
    ]);
  });
}

// ---------- Pages ----------
export function homeBlocks() {
  const list = state.info.settings.blocks && state.info.settings.blocks.length ? state.info.settings.blocks : MY_PAGE;
  return list;
}

export function homePage() {
  const t = state.info;
  if (!T().ofType('INDI').length) {
    return { title: t.name, html: `<div class="pg-page"><h1>${esc(t.name)}</h1><p>This tree is empty.</p>
      ${atLeast('manager') ? `<div class="pg-row"><a class="btn primary" href="${href('/tools/import')}">${ICONS.import}<span>Import a GEDCOM file</span></a>${atLeast('editor') ? `<button type="button" class="btn" data-add>${ICONS.plus}<span>Add the first person</span></button>` : ''}</div>` : atLeast('editor') ? `<button type="button" class="btn primary" data-add>${ICONS.plus}<span>Add the first person</span></button>` : '<p class="muted">Nothing has been added yet.</p>'}</div>`,
    wire: (el) => { const b = $('[data-add]', el); if (b) b.onclick = newPerson; } };
  }
  const list = homeBlocks().filter((b) => b.type !== 'person');
  const me = t.person && T().has(t.person) ? t.person : null;
  const start = (t.home && T().has(t.home) ? t.home : me) || (people()[0] || '');
  const surnameCount = new Set(people().map((x) => (T().sum(x).sort || '').split(',')[0]).filter((n) => n && !n.startsWith('@'))).size;
  const quick = [['/charts', 'chart', 'Charts'], ['/people', 'people', 'People'], ['/calendar', 'cake', 'Calendar'], ['/map', 'map', 'Map'], ['/media', 'gallery', 'Pictures'], ['/reports', 'print', 'Reports']];
  return { title: t.name, html: `<div class="pg-page wide pg-home pg-home-tree">
    <section class="pg-hero">
      <div class="pg-hero-main">
        <h1>${esc(t.name)}</h1>
        ${t.settings && t.settings.description ? `<p class="pg-hero-desc">${esc(t.settings.description)}</p>` : ''}
        <p class="muted">${people().length.toLocaleString()} people · ${(t.families || T().ofType('FAM').length).toLocaleString()} families · ${surnameCount.toLocaleString()} surnames</p>
        <button type="button" class="pg-hero-search" data-act="find">${ICONS.search}<span>Find someone in the tree</span><kbd>Ctrl K</kbd></button>
        <nav class="pg-quick">${quick.map(([u, ic, l]) => `<a href="${href(u)}">${ICONS[ic] || ''}<span>${l}</span></a>`).join('')}</nav>
      </div>
      ${start ? `<div class="pg-hero-person"><div class="muted small">${me && me === start ? 'You' : 'Start from'}</div>
        <div class="pg-row">${thumb(start, { size: 56 })}<div><a class="big" href="${recHref(start)}">${esc(nameOf(start))}</a><div class="muted small">${esc(lifespan(start))}</div></div></div>
        <div class="pg-row wrap"><a class="btn small primary" href="${href(`?p=${encodeURIComponent(start)}`)}">${ICONS.family}<span>Open the tree</span></a><a class="btn small" href="${href(`/chart/pedigree/${encodeURIComponent(start)}`)}">${ICONS.chart}<span>Ancestors</span></a><a class="btn small" href="${href(`/chart/descendants/${encodeURIComponent(start)}`)}">${ICONS.tree}<span>Descendants</span></a></div>
        ${!t.home && atLeast('manager') ? '<p class="muted small">Choose who the tree starts from in Tree settings.</p>' : ''}</div>` : ''}
    </section>
    <div class="pg-row pg-home-tools"><span class="pg-grow"></span>
      ${atLeast('editor') ? `<button type="button" class="btn small ghost" data-act="add">${ICONS.plus}<span>Add</span></button>` : ''}
      ${atLeast('manager') ? `<button type="button" class="btn small ghost" data-layout title="Choose what the home page shows">${ICONS.settings || ICONS.pencil}<span>Arrange</span></button>` : ''}</div>
    ${blocksHtml(list)}</div>`,
  wire: (el) => {
    wireBlocks(el, list);
    const lay = $('[data-layout]', el);
    if (lay) lay.onclick = () => arrange(list, async (next) => { await api('PATCH', `/trees/${state.treeId}`, { settings: { blocks: next } }); await loadMe(); state.info = state.me.trees.find((x) => x.id === state.treeId); window.dispatchEvent(new HashChangeEvent('hashchange')); });
  } };
}

export function myPage() {
  const list = (state.me.prefs && state.me.prefs.blocks && state.me.prefs.blocks.length) ? state.me.prefs.blocks : MY_PAGE;
  return { title: 'My page', html: `<div class="pg-page wide pg-home"><div class="pg-chart-head"><h1>My page</h1><span class="pg-grow"></span><button type="button" class="btn ghost" data-layout>${ICONS.pencil}<span>Arrange</span></button></div>${blocksHtml(list)}</div>`,
    wire: (el) => {
      wireBlocks(el, list);
      $('[data-layout]', el).onclick = () => arrange(list, async (next) => { await api('PATCH', '/me', { prefs: { blocks: next } }); await loadMe(); window.dispatchEvent(new HashChangeEvent('hashchange')); }, { mine: true });
    } };
}

// Choose and order blocks: a list with up/down, column and remove, plus "add a block".
async function arrange(list, save, { mine = false } = {}) {
  let rows = list.map((b) => ({ ...b, opts: { ...(b.opts || {}) } }));
  const avail = Object.keys(BLOCKS).filter((k) => !(mine ? ['welcome', 'html', 'favourites'] : ['myfavourites', 'journal', 'messages']).includes(k));
  const draw = (box) => {
    box.innerHTML = `<ol class="pg-arrange">${rows.map((b, i) => `<li data-i="${i}"><span class="pg-grow">${esc(BLOCKS[b.type].label)}</span>
      <select data-col aria-label="Column"><option value="main"${b.col !== 'side' ? ' selected' : ''}>Main</option><option value="side"${b.col === 'side' ? ' selected' : ''}>Side</option></select>
      <button type="button" class="icon-btn small" data-up aria-label="Up">↑</button><button type="button" class="icon-btn small" data-down aria-label="Down">↓</button><button type="button" class="icon-btn small" data-rm aria-label="Remove">×</button></li>`).join('')}</ol>
      <label class="field">Add a block<select data-addblock><option value="">Choose…</option>${avail.map((k) => `<option value="${k}">${esc(BLOCKS[k].label)}</option>`).join('')}</select></label>`;
    for (const li of $$('li', box)) {
      const i = Number(li.dataset.i);
      $('[data-up]', li).onclick = () => { if (i > 0) { [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]]; draw(box); } };
      $('[data-down]', li).onclick = () => { if (i < rows.length - 1) { [rows[i + 1], rows[i]] = [rows[i], rows[i + 1]]; draw(box); } };
      $('[data-rm]', li).onclick = () => { rows.splice(i, 1); draw(box); };
      $('[data-col]', li).onchange = (e) => { rows[i].col = e.target.value; };
    }
    $('[data-addblock]', box).onchange = async (e) => {
      const type = e.target.value;
      if (!type) return;
      const b = { type, opts: {}, col: 'main' };
      if (type === 'html') {
        const v = await formDialog('Text block', '<label class="field">Heading<input name="heading"></label><label class="field">Text (Markdown)<textarea name="body" rows="8"></textarea></label>', { wide: true });
        if (!v) { draw(box); return; }
        const name = `block-${Date.now().toString(36)}`;
        await api('POST', `/trees/${state.treeId}/posts`, { kind: 'html', title: name, body: v.body || ' ' });
        b.opts = { name, heading: v.heading };
      }
      rows.push(b);
      draw(box);
    };
  };
  const v = await formDialog(mine ? 'Arrange My page' : 'Arrange the home page', '<div data-rows></div>', { wide: true, onOpen: (d) => draw($('[data-rows]', d)) });
  if (v) { rows = rows.map((b) => ({ type: b.type, opts: b.opts, col: b.col || 'main' })); await save(rows); }
}

// News, FAQ, journal: a full page of posts with write/edit/delete.
export function postsPage(kind, params) {
  const titles = { news: 'News', faq: 'Questions and answers', journal: 'My journal' };
  return { title: titles[kind], html: `<div class="pg-page"><div class="pg-chart-head"><h1>${titles[kind]}</h1><span class="pg-grow"></span><span data-write></span></div>${kind === 'journal' ? '<p class="muted small">Only you can see your journal.</p>' : ''}<div data-posts><p class="muted">Loading…</p></div></div>`,
    wire: (el) => loadPosts(el, kind) };
}

async function loadPosts(el, kind) {
  const d = await api('GET', `/trees/${state.treeId}/posts?kind=${kind}`);
  const box = $('[data-posts]', el);
  const canEdit = (p) => p.mine || atLeast('manager');
  box.innerHTML = d.posts.length ? d.posts.map((p) => `<article class="pg-card pg-post" id="p${p.id}">${p.title ? `<h2>${p.pinned ? '📌 ' : ''}${esc(p.title)}</h2>` : ''}<div class="pg-md">${md(p.body)}</div>
    <div class="pg-row small muted"><span>${esc(p.authorName)}, ${esc(dateTime(p.at))}${p.editedAt ? ' (edited)' : ''}</span><span class="pg-grow"></span>${canEdit(p) ? `<button type="button" class="btn small ghost" data-edit="${p.id}">Edit</button><button type="button" class="btn small ghost" data-del="${p.id}">Delete</button>` : ''}</div></article>`).join('')
    : `<p class="muted">${kind === 'faq' ? 'No questions yet.' : 'Nothing yet.'}</p>`;
  if (d.canWrite) {
    const w = $('[data-write]', el);
    w.innerHTML = `<button type="button" class="btn primary">${ICONS.plus}<span>${kind === 'faq' ? 'Add a question' : 'Write'}</span></button>`;
    w.firstChild.onclick = () => writePost(kind).then((ok) => ok && loadPosts(el, kind));
  }
  for (const b of $$('[data-edit]', box)) b.onclick = () => writePost(kind, d.posts.find((p) => p.id === Number(b.dataset.edit))).then((ok) => ok && loadPosts(el, kind));
  for (const b of $$('[data-del]', box)) b.onclick = async () => { if (await confirmDialog('Delete this?', 'It can\'t be brought back.', { ok: 'Delete', danger: true })) { await api('DELETE', `/trees/${state.treeId}/posts/${b.dataset.del}`); loadPosts(el, kind); } };
  if (location.hash.includes('#p')) { const t = document.getElementById(location.hash.split('#').pop()); if (t) t.scrollIntoView(); }
}

export async function writePost(kind, p = null, { xref = null } = {}) {
  const v = await formDialog(p ? 'Edit' : kind === 'faq' ? 'New question' : kind === 'story' ? 'New story' : 'Write', `
    <label class="field">${kind === 'faq' ? 'Question' : 'Title'}<input name="title" value="${esc(p ? p.title : '')}"${kind === 'faq' ? ' required' : ''}></label>
    <label class="field">${kind === 'faq' ? 'Answer' : 'Text'} <span class="muted small">You can use **bold**, *italic*, lists and links.</span><textarea name="body" rows="12" required>${esc(p ? p.body : '')}</textarea></label>
    ${kind === 'news' || kind === 'faq' ? `<label class="pg-switch"><input type="checkbox" name="pinned"${p && p.pinned ? ' checked' : ''}> Keep at the top</label>` : ''}`, { wide: true });
  if (!v) return false;
  try {
    if (p) await api('PATCH', `/trees/${state.treeId}/posts/${p.id}`, v);
    else await api('POST', `/trees/${state.treeId}/posts`, { ...v, kind, xref });
    return true;
  } catch (err) { toast(err.message); return false; }
}

// Stories on a person's or family's page.
export async function loadStories(el, x) {
  try {
    const d = await api('GET', `/trees/${state.treeId}/posts?kind=story&xref=${encodeURIComponent(x)}`);
    el.innerHTML = `${d.posts.map((p) => `<article class="pg-post"><h3>${esc(p.title || 'Story')}</h3><div class="pg-md">${md(p.body)}</div><div class="pg-row small muted"><span>${esc(p.authorName)}, ${esc(relTime(p.at))}</span><span class="pg-grow"></span>${p.mine || atLeast('manager') ? `<button type="button" class="btn small ghost" data-edit="${p.id}">Edit</button><button type="button" class="btn small ghost" data-del="${p.id}">Delete</button>` : ''}</div></article>`).join('') || '<p class="muted">No stories yet.</p>'}
      ${d.canWrite ? `<button type="button" class="btn small" data-new>${ICONS.plus}<span>Write a story</span></button>` : ''}`;
    const n = $('[data-new]', el); if (n) n.onclick = () => writePost('story', null, { xref: x }).then((ok) => ok && loadStories(el, x));
    for (const b of $$('[data-edit]', el)) b.onclick = () => writePost('story', d.posts.find((p) => p.id === Number(b.dataset.edit))).then((ok) => ok && loadStories(el, x));
    for (const b of $$('[data-del]', el)) b.onclick = async () => { if (await confirmDialog('Delete this story?', 'It can\'t be brought back.', { ok: 'Delete', danger: true })) { await api('DELETE', `/trees/${state.treeId}/posts/${b.dataset.del}`); loadStories(el, x); } };
  } catch (err) { el.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
}

// ---------- Messages ----------
export function messagesPage(params) {
  const box = params.get('box') === 'sent' ? 'sent' : 'in';
  return { title: 'Messages', html: `<div class="pg-page"><nav class="pg-tabs"><a class="${box === 'in' ? 'on' : ''}" href="#/messages">Received</a><a class="${box === 'sent' ? 'on' : ''}" href="#/messages?box=sent">Sent</a></nav>
    <div class="pg-chart-head"><h1>Messages</h1><span class="pg-grow"></span><button type="button" class="btn primary" data-new>${ICONS.plus}<span>New message</span></button></div><div data-list><p class="muted">Loading…</p></div></div>`,
  wire: async (el) => {
    $('[data-new]', el).onclick = () => newMessage();
    if (params.get('new')) newMessage({ toManagers: params.get('new') === 'managers' });
    const d = await api('GET', `/messages?box=${box}`);
    const open = Number(params.get('id'));
    const list = $('[data-list]', el);
    list.innerHTML = d.messages.length ? d.messages.map((m) => `<details class="pg-card pg-msg ${m.read || box === 'sent' ? '' : 'unread'}" data-id="${m.id}"${m.id === open ? ' open' : ''}><summary><strong>${esc(m.subject || '(no subject)')}</strong> <span class="muted small">${box === 'sent' ? `to ${esc(m.toName)}` : `from ${esc(m.fromName)}`} · ${esc(relTime(m.at))}</span></summary>
      <div class="pg-md">${md(m.body)}</div><div class="pg-row">${box === 'in' ? `<button type="button" class="btn small" data-reply>Reply</button>` : ''}<span class="pg-grow"></span><button type="button" class="btn small ghost" data-del>Delete</button></div></details>`).join('') : '<p class="muted">No messages.</p>';
    for (const det of $$('details', list)) {
      const m = d.messages.find((x) => x.id === Number(det.dataset.id));
      const markRead = () => { if (box === 'in' && !m.read) { m.read = true; det.classList.remove('unread'); api('POST', `/messages/${m.id}/read`).then(() => loadMe()).catch(() => {}); } };
      det.addEventListener('toggle', () => { if (det.open) markRead(); });
      if (det.open) markRead();
      const r = $('[data-reply]', det); if (r) r.onclick = () => newMessage({ to: m.from, toName: m.fromName, subject: m.subject.startsWith('Re: ') ? m.subject : `Re: ${m.subject}`, tree: m.tree });
      $('[data-del]', det).onclick = async () => { await api('DELETE', `/messages/${m.id}`); det.remove(); };
    }
  } };
}

export async function newMessage({ to = '', toName = '', subject = '', tree = null, toManagers = false } = {}) {
  const treeId = tree || state.treeId || (state.me.trees[0] && state.me.trees[0].id);
  if (!treeId) { toast('Join a tree first'); return; }
  let people = [];
  try { people = (await api('GET', `/trees/${treeId}/contacts`)).people; } catch (err) { toast(err.message); return; }
  const opts = `${toManagers ? '<option value="@managers" selected>The tree\'s manager</option>' : '<option value="@managers">The tree\'s manager</option>'}${atLeast('manager') ? '<option value="@all">Everyone in the tree</option>' : ''}${people.map((p) => `<option value="${esc(p.email)}"${p.email === to ? ' selected' : ''}>${esc(p.name)}${p.manager ? ' (manager)' : ''}</option>`).join('')}`;
  const v = await formDialog('New message', `<label class="field">To<select name="to">${opts}</select></label><label class="field">Subject<input name="subject" value="${esc(subject)}"></label><label class="field">Message<textarea name="body" rows="8" required></textarea></label>`, { ok: 'Send', wide: true });
  if (!v) return;
  try {
    const r = await api('POST', `/trees/${treeId}/messages`, { subject: v.subject, body: v.body, to: v.to.startsWith('@') ? [] : [v.to], toManagers: v.to === '@managers', toAll: v.to === '@all' });
    toast(`Sent to ${r.sent} ${r.sent === 1 ? 'person' : 'people'}`);
  } catch (err) { toast(err.message); }
  void toName;
}

// Research tasks page: every _TODO in the tree.
export function researchPage(params) {
  const showDone = params.get('done') === '1';
  const list = researchTasks().filter((r) => showDone || !r.done);
  return { title: 'Research tasks', html: `<div class="pg-page wide"><div class="pg-chart-head"><h1>Research tasks <span class="muted">${list.length}</span></h1><span class="pg-grow"></span><a class="btn small ghost" href="${href(`/research${showDone ? '' : '?done=1'}`)}">${showDone ? 'Hide finished' : 'Show finished'}</a></div>
    <p class="muted small">Add a task from a person's page (Edit › Add a research task).</p>
    ${list.length ? `<table class="pg-table"><thead><tr><th>Who</th><th>Task</th><th>Date</th><th></th></tr></thead><tbody>${list.map((r) => `<tr><td>${recLink(r.x)}</td><td>${esc(r.text)}</td><td class="small">${esc(r.date)}</td><td class="small muted">${r.done ? 'Done' : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No research tasks.</p>'}</div>` };
}

export { BLOCKS, isPrivate, relationship, parseDate, md };
