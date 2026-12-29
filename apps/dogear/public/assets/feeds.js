// Feeds: Paws in a Reeder-style reader (sources, timeline, article). The saved copy for offline
// is in feedcache.js, the cleaning of article HTML in article.js.
import { esc } from '/share/render.js';
import { api } from './store.js';
import * as fcache from './feedcache.js';
import { $, $$, menu, toast, confirmDialog, promptDialog, ICONS, relTime } from './ui.js';
import { PHONE, pref, setPref, fail, errorBox, pageBar, homeCirc, ICON } from './hubparts.js';
import { caughtUpHtml } from './caughtup.js';
import { imgUrl, pictureOnly, cleanArticle } from './article.js';

const feedsState = { rowH: 90, subs: null, lists: new Map(), byId: new Map(), scroll: new Map(), counts: {}, countsLoading: {} };
const EDGE = 28; // px from the left edge where a swipe means back (phone)

const STREAM_NAME = (s) => {
  if (s === 'all') return 'All unread';
  if (s === 'today') return 'Today';
  if (s === 'starred') return 'Starred';
  if (s.startsWith('label/')) return s.slice(6);
  const f = feedsState.subs && feedsState.subs.feeds.find((x) => x.id === s);
  return f ? f.title : 'Feed';
};

async function loadSubs(force = false) {
  if (feedsState.subs && !force) return feedsState.subs;
  feedsState.subs = await api('GET', '/api/v1/feeds/subs');
  try { localStorage.setItem('dogear:fd:subs', JSON.stringify(feedsState.subs)); } catch { /* full */ }
  return feedsState.subs;
}
function cachedSubs() { try { return JSON.parse(localStorage.getItem('dogear:fd:subs') || 'null'); } catch { return null; } }
function adjustCounts(item, delta) {
  const subs = feedsState.subs;
  if (!subs || !delta) return;
  subs.unread = Math.max(0, subs.unread + delta);
  const f = subs.feeds.find((x) => x.id === item.feed);
  if (f) { f.unread = Math.max(0, f.unread + delta); const fo = subs.folders.find((x) => x.name === f.folder); if (fo) fo.unread = Math.max(0, fo.unread + delta); }
}

export async function setRead(item, read) {
  if (item.read === read) return;
  item.read = read; adjustCounts(item, read ? -1 : 1); fcache.saveState(item);
  document.dispatchEvent(new CustomEvent('dogear:feeds'));
  try { await api('POST', '/api/v1/feeds/mark', { ids: [item.id], read }); } catch (err) { item.read = !read; adjustCounts(item, read ? 1 : -1); document.dispatchEvent(new CustomEvent('dogear:feeds')); fail(err); }
}
async function setStar(item, starred) {
  item.starred = starred; fcache.saveState(item);
  // Starred lists loaded earlier are out of date now: load them again next time they show.
  for (const k of [...feedsState.lists.keys()]) if (k.startsWith('starred|') || k.includes('|s|')) feedsState.lists.delete(k);
  document.dispatchEvent(new CustomEvent('dogear:feeds'));
  try { await api('POST', '/api/v1/feeds/mark', { ids: [item.id], starred }); } catch (err) { item.starred = !starred; document.dispatchEvent(new CustomEvent('dogear:feeds')); fail(err); }
}
async function markMany(items, read) {
  const todo = items.filter((i) => i.read !== read);
  if (!todo.length) return;
  for (const i of todo) { i.read = read; adjustCounts(i, read ? -1 : 1); }
  document.dispatchEvent(new CustomEvent('dogear:feeds'));
  try { for (let k = 0; k < todo.length; k += 400) await api('POST', '/api/v1/feeds/mark', { ids: todo.slice(k, k + 400).map((i) => i.id), read }); }
  catch (err) { fail(err); }
}

// Phone confirm, Reeder style: a compact dark card with a red pill to go ahead and a grey
// pill to cancel. Tapping outside or Esc cancels.
function sheetConfirm(title, text, ok) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'fd-confirm';
    wrap.innerHTML = `<div class="fd-confirm-card" role="alertdialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2><p>${esc(text)}</p><button type="button" class="fd-confirm-ok">${esc(ok)}</button><button type="button" class="fd-confirm-cancel">Cancel</button></div>`;
    const done = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    wrap.addEventListener('click', (e) => { if (e.target === wrap) done(false); });
    wrap.querySelector('.fd-confirm-ok').addEventListener('click', () => done(true));
    wrap.querySelector('.fd-confirm-cancel').addEventListener('click', () => done(false));
    document.addEventListener('keydown', onKey, true);
    document.body.append(wrap);
    wrap.querySelector('.fd-confirm-ok').focus();
  });
}

export function mountFeeds(el, rest = '') {
  // rest: '' (the main feed: unread) | 'sources' (feeds and folders, phone) | 's/<stream>' | 's/<stream>/a/<id>'
  // On a phone the Feeds tab opens on the main feed. Swiping in from the left edge goes back:
  // article -> its list, list -> feeds and folders.
  const m = /^s\/([^/]+)(?:\/a\/(\d+))?$/.exec(rest) || [];
  const sourcesOnly = rest === 'sources' && PHONE();
  const stream = m[1] ? decodeURIComponent(m[1]) : sourcesOnly ? null : 'all';
  const articleId = m[2] || null;
  const depth = articleId ? 'reader' : stream ? 'list' : 'sources';
  const listHash = (s) => (s === 'all' ? '#/feeds' : `#/feeds/s/${encodeURIComponent(s)}`);
  let query = '';
  let alive = true;
  let fetching = null;
  el.innerHTML = `${pageBar('📰 Feeds')}<div class="fd-wrap" data-depth="${depth}" data-size="${pref('size', 'm')}">
    <aside class="fd-sources" aria-label="Feeds"></aside><section class="fd-list" aria-label="Articles"></section><article class="fd-reader" aria-label="Article"></article></div>`;
  const wrap = $('.fd-wrap', el);
  const srcEl = $('.fd-sources', wrap);
  const listEl = $('.fd-list', wrap);
  const readEl = $('.fd-reader', wrap);
  // The filter (Starred / Unread / All) applies to every feed and folder, and to the counts in
  // the feed list.
  const starredOnly = () => pref('starredOnly', false) && stream !== 'starred';
  const unreadOnly = () => pref('unreadOnly', true) && stream !== 'starred' && !starredOnly();
  const showMode = () => (pref('starredOnly', false) ? 'starred' : pref('unreadOnly', true) ? 'unread' : 'all');
  // Sort order is kept per filter (Unread, Starred, Everything), chosen from the sort button.
  // Everything starts oldest to newest; Unread and Starred start from the old Oldest first switch.
  const orderMode = () => (stream === 'starred' ? 'starred' : showMode());
  const orderOf = (m) => pref(`order_${m}`, m === 'all' || pref('oldest', false) ? 'old' : 'new');
  const oldest = () => orderOf(orderMode()) === 'old';
  function setOrder(v) {
    if (orderOf(orderMode()) === v) return;
    setPref(`order_${orderMode()}`, v);
    feedsState.lists.clear(); listEl.scrollTop = 0; drawList(); loadList();
  }
  function sortMenu(anchor) {
    menu(anchor, [
      { heading: 'Sort' },
      { label: 'Newest first', checked: !oldest(), onClick: () => setOrder('new') },
      { label: 'Oldest first', checked: oldest(), onClick: () => setOrder('old') },
    ]);
  }
  const sortLabel = () => (oldest() ? 'Sort: oldest first' : 'Sort: newest first');
  const key = () => `${stream}|${starredOnly() ? 's' : unreadOnly() ? 'u' : 'a'}|${oldest() ? 'o' : 'n'}`;

  // ----- sources -----
  function drawSources() {
    const subs = feedsState.subs || cachedSubs();
    if (!subs) { srcEl.innerHTML = '<p class="muted fd-pad">Loading…</p>'; return; }
    const open = pref('openFolders', {});
    // Counts follow the filter: unread (from the subscription list), starred or all (asked of Paws).
    const mode = showMode();
    const other = mode === 'unread' ? null : feedsState.counts[mode];
    if (mode !== 'unread' && !other && !feedsState.countsLoading[mode]) {
      feedsState.countsLoading[mode] = true;
      api('GET', `/api/v1/feeds/counts?kind=${mode}`).then((r) => { feedsState.counts[mode] = r.counts || {}; feedsState.countsLoading[mode] = false; if (alive && !stream) drawSources(); }, () => { feedsState.countsLoading[mode] = false; });
    }
    const feedN = (f) => (mode === 'unread' ? f.unread : other ? other[f.id] || 0 : 0);
    const folderN = (fo) => (mode === 'unread' ? fo.unread : subs.feeds.filter((f) => f.folder === fo.name).reduce((a, f) => a + feedN(f), 0));
    const totalN = mode === 'unread' ? subs.unread : subs.feeds.reduce((a, f) => a + feedN(f), 0);
    const link = (s, label, n, icon = '', cls = '') => `<a class="fd-src${s === stream ? ' on' : ''} ${cls}" href="${listHash(s)}" data-stream="${esc(s)}">${icon}<span>${esc(label)}</span>${n ? `<small>${n}</small>` : ''}</a>`;
    const loose = subs.feeds.filter((f) => !f.folder);
    const seg = PHONE() ? `<div class="fd-ptools fd-src-tools"><span></span><div class="fd-seg fd-float" role="group" aria-label="Show">${[['starred', 'Starred', ICON.star], ['unread', 'Unread', ICON.dot], ['all', 'Everything', ICON.lines]].map(([v, l, ic]) => `<button type="button" data-act="fd-show" data-show="${v}" aria-label="${l}" aria-pressed="${mode === v}"${mode === v ? ' class="on"' : ''}>${ic}</button>`).join('')}</div><span></span></div>` : '';
    srcEl.innerHTML = `<div class="fd-src-head"><h2>Feeds</h2><button type="button" class="icon-btn" data-act="fd-add" aria-label="Add a feed" title="Add a feed">${ICONS.plus}</button><button type="button" class="icon-btn" data-act="fd-more" aria-label="Feed options">${ICONS.dots}</button>${homeCirc()}</div>
      <nav class="fd-smart">${link(mode === 'starred' ? 'starred' : 'all', mode === 'starred' ? 'All starred' : mode === 'unread' ? 'All unread' : 'All articles', totalN, `<span class="fd-ic">${mode === 'starred' ? ICONS.star : ICON.unread}</span>`)}${link('today', 'Today', 0, `<span class="fd-ic">${ICONS.calendar}</span>`)}${link('starred', 'Starred', 0, `<span class="fd-ic">${ICONS.star}</span>`)}</nav>
      <nav class="fd-folders">${subs.folders.map((fo) => `<div class="fd-folder${open[fo.name] ? ' open' : ''}" data-folder="${esc(fo.name)}">
        <div class="fd-folder-row"><button type="button" class="icon-btn tiny fd-twist" data-act="fd-twist" aria-label="Show feeds">${ICONS.chevron}</button>${link(`label/${fo.name}`, fo.name, folderN(fo), '', 'fd-folder-link')}</div>
        <div class="fd-folder-feeds">${subs.feeds.filter((f) => f.folder === fo.name).map((f) => link(f.id, f.title, feedN(f), '', 'fd-feed')).join('')}</div></div>`).join('')}
        ${loose.map((f) => link(f.id, f.title, feedN(f), '', 'fd-feed fd-loose')).join('')}</nav>
      ${subs.feeds.length ? '' : '<p class="muted fd-pad">No feeds yet. Add one with +.</p>'}${seg}`;
  }

  // ----- timeline -----
  function items() { return feedsState.lists.get(key()) || null; }
  function drawList() {
    if (!stream) return;
    if (PHONE()) { drawPhoneList(); return; }
    const L = items();
    const name = STREAM_NAME(stream);
    listEl.innerHTML = `<div class="fd-list-head">${PHONE() ? `<a class="icon-btn" href="#/feeds" aria-label="All feeds">${ICONS.back}</a>` : ''}<h2>${esc(name)}</h2>
      ${stream !== 'starred' ? `<button type="button" class="btn small ghost fd-toggle" data-act="fd-unread" title="Show unread only, or everything (U)">${unreadOnly() ? 'Unread' : 'All'}</button>` : ''}
      <button type="button" class="icon-btn fd-sort" data-act="fd-sort" aria-label="${sortLabel()}" title="${sortLabel()}" data-old="${oldest()}">${ICON.sort}</button>
      <button type="button" class="icon-btn" data-act="fd-markall" aria-label="Mark all as read" title="Mark all as read (A)">${ICON.checkAll}</button>
      <button type="button" class="icon-btn" data-act="fd-listmenu" aria-label="More">${ICONS.dots}</button></div>
      <div class="fd-items">${!L ? '<p class="muted fd-pad">Loading…</p>' : L.items.length ? L.items.map(rowHtml).join('') + (L.more ? `<p class="muted small fd-end fd-more-auto">Loading more…</p>${restHtml(L)}` : '<p class="muted small fd-end">That\'s everything.</p>') : `<div class="fd-empty">${unreadOnly() ? caughtUpHtml() : '<p>Nothing here yet.</p>'}</div>`}</div>`;
    const on = articleId && $(`.fd-row[data-id="${articleId}"]`, listEl);
    sizeRest();
    if (on) { on.classList.add('on'); if (!PHONE()) on.scrollIntoView({ block: 'nearest' }); }
    bindSwipes();
  }
  // Phone: the main feed, Reeder style. A round back button (feeds and folders), the title with
  // its unread count, search; articles grouped by day; a floating bar to mark all read and to
  // switch between starred, unread and everything.
  function unreadCount() {
    const subs = feedsState.subs || cachedSubs();
    if (!subs) return null;
    if (stream === 'all' || stream === 'today') return subs.unread;
    if (stream.startsWith('label/')) { const fo = subs.folders.find((x) => x.name === stream.slice(6)); return fo ? fo.unread : null; }
    const f = subs.feeds.find((x) => x.id === stream);
    return f ? f.unread : null;
  }
  const dayLabel = (t) => {
    const d = new Date(t); const now = new Date();
    const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((start(now) - start(d)) / 86400e3);
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    return d.toLocaleDateString(undefined, days < 7 ? { weekday: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
  };
  const favicon = (it) => {
    let host = '';
    try { host = new URL(it.site || it.url).origin; } catch { host = null; }
    const fid = /^feed\/(\d+)$/.exec(it.feed || '');
    const fallback = host ? imgUrl(`${host}/favicon.ico`) || '' : '';
    // Paws' stored icon first (it finds icons sites declare in their pages); /favicon.ico if none.
    if (fid) return `<img class="fd-fav" alt="" loading="lazy" src="/api/v1/feeds/icon/${fid[1]}" data-fb="${esc(fallback)}">`;
    return host ? `<img class="fd-fav" alt="" loading="lazy" src="${esc(fallback)}">` : '<span class="fd-fav"></span>';
  };
  const phoneRow = (it) => `<a class="fd-row fd-prow${it.read ? ' read' : ''}" href="#/feeds/s/${encodeURIComponent(stream)}/a/${esc(it.id)}" data-id="${esc(it.id)}">
    <span class="fd-pmeta">${favicon(it)}<span class="fd-pfeed">${esc(it.feedTitle)}</span>${it.starred ? `<span class="fd-star">${ICON.star}</span>` : it.read ? '' : '<span class="fd-unread-dot"></span>'}<time>${new Date(it.published).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</time></span>
    <b class="fd-row-title">${esc(it.title)}</b>${pref('previews', true) && it.snippet ? `<span class="fd-row-snip">${esc(it.snippet)}</span>` : ''}</a>`;
  function drawPhoneList() {
    const L = items();
    const show = stream === 'starred' ? 'starred' : showMode();
    const title = stream === 'all' ? (show === 'unread' ? 'Unread' : 'All articles') : STREAM_NAME(stream);
    const n = unreadCount();
    const sub = show === 'starred' ? (L ? `${L.items.length} starred` : '') : n == null ? '' : n === 0 ? 'No unread items' : `${n} unread item${n === 1 ? '' : 's'}`;
    const q = query.trim().toLowerCase();
    const list = L ? L.items.filter((it) => !q || `${it.title} ${it.snippet || ''} ${it.feedTitle}`.toLowerCase().includes(q)) : [];
    let last = '';
    const rows = list.map((it) => { const d = dayLabel(it.published); const head = d !== last ? `<h3 class="fd-day">${esc(d)}</h3>` : ''; last = d; return head + phoneRow(it); }).join('');
    const searchOpen = listEl.dataset.search === '1';
    const keepScroll = listEl.scrollTop;
    listEl.innerHTML = `<div class="fd-phead"><a class="fd-circ" href="#/feeds/sources" aria-label="Feeds and folders">${ICON.back}</a>
        <div class="fd-ptitle"><b>${esc(title)}</b><small>${esc(feedsState.refreshing ? 'Checking for new articles…' : sub)}</small></div>
        <button type="button" class="fd-circ fd-sort" data-act="fd-sort" aria-label="${sortLabel()}" data-old="${oldest()}">${ICON.sort}</button>
        <button type="button" class="fd-circ" data-act="fd-search" aria-label="Search">${ICON.search}</button>${homeCirc()}</div>
      <div class="fd-ptr" aria-hidden="true"><svg viewBox="0 0 24 24"><circle class="fd-ptr-bg" cx="12" cy="12" r="9"/><circle class="fd-ptr-arc" cx="12" cy="12" r="9" pathLength="100"/></svg></div>
      <div class="fd-psearch"${searchOpen ? '' : ' hidden'}><input type="search" placeholder="Search these articles" value="${esc(query)}" aria-label="Search these articles"></div>
      <div class="fd-items">${!L ? '<p class="muted fd-pad">Loading…</p>' : list.length ? rows + (L.more && !q ? `<p class="muted small fd-end fd-more-auto">Loading more…</p>${restHtml(L)}` : '<p class="muted small fd-end">That\'s everything.</p>') : q ? '<p class="muted fd-pad">Nothing matches.</p>' : `<div class="fd-empty">${show === 'unread' ? caughtUpHtml() : '<p>Nothing here yet.</p>'}</div>`}</div>
      <div class="fd-ptools"><button type="button" class="fd-circ fd-float" data-act="fd-markall" aria-label="Mark all as read">${ICON.check}</button>
        <div class="fd-seg fd-float" role="group" aria-label="Show">${[['starred', 'Starred', ICON.star], ['unread', 'Unread', ICON.dot], ['all', 'Everything', ICON.lines]].map(([v, l, ic]) => `<button type="button" data-act="fd-show" data-show="${v}" aria-label="${l}" aria-pressed="${show === v}"${show === v ? ' class="on"' : ''}>${ic}</button>`).join('')}</div></div>`;
    sizeRest();
    listEl.scrollTop = keepScroll;
    const input = $('.fd-psearch input', listEl);
    input.addEventListener('input', () => { query = input.value; const pos = input.selectionStart; drawPhoneList(); const i2 = $('.fd-psearch input', listEl); i2.focus(); try { i2.setSelectionRange(pos, pos); } catch { /* fine */ } });
    bindSwipes();
  }
  function setShow(v) {
    // Switching filters always shows fresh lists (read articles gone from Unread, new stars in Starred).
    feedsState.lists.clear();
    setPref('starredOnly', v === 'starred');
    if (v !== 'starred') setPref('unreadOnly', v === 'unread');
    if (!stream) { drawSources(); return; }
    if (stream === 'starred' && v !== 'starred') { location.hash = '#/feeds'; return; }
    if (stream === 'all' && v === 'starred') { location.hash = listHash('starred'); return; }
    // Read articles stay in the Unread list while you read through it; switching to another
    // filter and back starts it fresh, so the ones you've read are gone.
    feedsState.lists.delete(key());
    drawList(); loadList();
  }

  // Desktop rows look like Paws' list: site icon, one-line title, folder pill; source | time |
  // reading time; then Mark read, Star and Original. Phones keep the Reeder-style rows.
  const folderOf = (it) => { const f = feedsState.subs && feedsState.subs.feeds.find((x) => x.id === it.feed); return f && f.folder; };
  const rowHtml = (it) => { const fo = folderOf(it); return `<a class="fd-row fd-wrow${it.read ? ' read' : ''}" href="#/feeds/s/${encodeURIComponent(stream)}/a/${esc(it.id)}" data-id="${esc(it.id)}">
    <span class="fd-wline">${favicon(it)}<b class="fd-row-title">${esc(it.title)}</b>${fo ? `<span class="fd-pillcat">${esc(fo)}</span>` : ''}</span>
    <small class="fd-wmeta"><span>${esc(it.feedTitle)}</span><span>${relTime(it.published)}</span>${it.minutes ? `<span>${it.minutes} min read</span>` : ''}</small>
    <span class="fd-wacts"><button type="button" data-act="fd-row-read">${it.read ? `${ICON.ring} Mark unread` : `${ICON.tick} Mark read`}</button><button type="button" data-act="fd-row-star" class="${it.starred ? 'fd-on' : ''}">${ICON.star} ${it.starred ? 'Starred' : 'Star'}</button>${it.url ? `<button type="button" data-act="fd-row-open">${ICONS.open} Original</button>` : ''}</span></a>`; };
  // Room kept below the loaded articles for the unread ones not loaded yet, so the scroll bar
  // is sized for the whole list from the start instead of shrinking each time more load.
  // Sized from the unread count taken when the list first loaded (reading doesn't shrink it).
  // Capped at about 30 screens: on iPhone a much taller list shrinks the scroll indicator to
  // nothing (Adrian, 18 Dec: "Feeds scrollbar has disappeared").
  const restPx = (L) => {
    const left = Math.min((L.expected || 0) - L.items.length, 5000);
    const cap = 30 * (listEl.clientHeight || window.innerHeight || 800);
    return left > 0 ? Math.round(Math.min(left * feedsState.rowH, cap)) : 0;
  };
  const restHtml = (L) => {
    const px = restPx(L);
    return px > 0 ? `<div class="fd-rest" aria-hidden="true" style="height:${px}px"></div>` : '';
  };
  function sizeRest() {
    const rest = $('.fd-rest', listEl);
    const rows = listEl.querySelectorAll('.fd-row, .fd-prow');
    if (!rest || !rows.length || !rows[0].offsetHeight) return;
    const L = items();
    const top = rows[0].getBoundingClientRect().top;
    feedsState.rowH = (rows[rows.length - 1].getBoundingClientRect().bottom - top) / rows.length;
    rest.style.height = `${restPx(L)}px`;
  }
  // More articles load by themselves as you near the end of the list (no Load more button).
  let loadingMore = false;
  const nearEnd = () => {
    const L = items();
    if (!L || !L.more || loadingMore || query.trim() || !listEl.clientHeight) return;
    const rest = $('.fd-rest', listEl);
    const left = rest ? rest.getBoundingClientRect().top - listEl.getBoundingClientRect().top - listEl.clientHeight : listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight;
    if (left > 900) return;
    loadingMore = true;
    loadList(true).finally(() => { loadingMore = false; });
  };
  listEl.addEventListener('scroll', nearEnd, { passive: true });
  async function loadList(more = false) {
    if (!stream) return;
    const k = key();
    const cur = feedsState.lists.get(k);
    const q = new URLSearchParams({ s: stream, n: '40' });
    if (unreadOnly()) q.set('unread', '1');
    if (starredOnly()) q.set('starred', '1');
    if (oldest()) q.set('oldest', '1');
    if (more && cur && cur.more) q.set('c', cur.more);
    // Fresh list first (Adrian, 21 Dec "Refresh first"); the saved copy is only for no signal.
    try {
      const r = await api('GET', `/api/v1/feeds/items?${q}`);
      if (!alive) return;
      for (const it of r.items) feedsState.byId.set(it.id, feedsState.byId.get(it.id) ? Object.assign(feedsState.byId.get(it.id), it) : it);
      const got = r.items.map((it) => feedsState.byId.get(it.id));
      // Items read in this session stay in the unread list until it is reloaded, like Reeder.
      let items = more && cur ? cur.items.concat(got.filter((x) => !cur.items.includes(x))) : got;
      // A reload of the unread list keeps the articles read since it was opened (they'd vanish otherwise).
      if (!more && cur && k.includes('|u|')) {
        const kept = cur.items.filter((x) => x.read && !items.includes(x));
        if (kept.length) {
          const dir = oldest() ? 1 : -1;
          items = items.concat(kept).sort((a, b) => dir * (a.published - b.published));
        }
      }
      const expected = more && cur ? cur.expected : unreadOnly() ? unreadCount() || 0 : 0;
      feedsState.lists.set(k, { items, more: r.more, expected });
      fcache.saveList(k, items, r.more).then(() => { if (!more) fetchAhead(items); });
      drawList();
      // A short list (or a tall screen): keep filling until it scrolls.
      if (r.more) setTimeout(nearEnd, 0);
      if (articleId && !readEl.dataset.shown) drawReader();
    } catch (err) {
      // No signal: show the copy saved on this device, if there is one.
      const saved = !more && !cur ? await fcache.loadList(k).catch(() => null) : null;
      if (alive && saved && saved.items.length) {
        for (const it of saved.items) if (!feedsState.byId.has(it.id)) feedsState.byId.set(it.id, it);
        feedsState.lists.set(k, { items: saved.items.map((it) => feedsState.byId.get(it.id)), more: null, offline: true });
        drawList();
        if (articleId && !readEl.dataset.shown) drawReader();
        toast(`Offline: showing articles saved on this device`);
        return;
      }
      if (alive) $('.fd-items', listEl) ? ($('.fd-items', listEl).innerHTML = errorBox(err, 'Feeds')) : (listEl.innerHTML = errorBox(err, 'Feeds'));
    }
  }

  // ----- reader -----
  function neighbours() {
    const L = items();
    const list = L ? L.items : [];
    const i = list.findIndex((x) => x.id === articleId);
    return { prev: i > 0 ? list[i - 1] : null, next: i >= 0 && i < list.length - 1 ? list[i + 1] : null, i, list };
  }
  function drawReader() {
    if (!articleId) { readEl.innerHTML = PHONE() ? '' : '<div class="fd-reader-empty muted"><p>Pick an article.</p><p class="small">Keys: J/K next and previous, M read, S star, V open, A mark all read.</p></div>'; return; }
    const it = feedsState.byId.get(articleId);
    if (!it) {
      readEl.innerHTML = '<p class="muted fd-pad">Loading…</p>';
      // Not in the list being shown (already read, or opened from Home): fetch it on its own.
      if (!fetching) {
        fetching = api('GET', `/api/v1/feeds/item/${encodeURIComponent(articleId)}`).then((r) => { if (!alive) return; feedsState.byId.set(r.item.id, r.item); drawReader(); }, (err) => fcache.getItem(articleId).then((x) => { if (!alive) return; if (x) { feedsState.byId.set(x.id, { ...x.item, fullHtml: x.fullHtml || undefined }); drawReader(); } else readEl.innerHTML = errorBox(err, 'This article'); }));
      }
      return;
    }
    readEl.dataset.shown = '1';
    const { prev, next } = neighbours();
    if (!it.read && pref('markOnOpen', true)) setRead(it, true);
    if (PHONE()) { drawPhoneReader(it, prev, next); loadFull(it); if (next) loadFull(next); return; }
    readEl.innerHTML = `<div class="fd-reader-bar">
        ${PHONE() ? `<a class="icon-btn" href="${listHash(stream)}" aria-label="Back to the list">${ICONS.back}</a>` : ''}
        <button type="button" class="icon-btn" data-act="fd-read" aria-label="${it.read ? 'Mark unread' : 'Mark read'}" title="${it.read ? 'Mark unread' : 'Mark read'} (M)">${it.read ? ICON.read : ICON.unread}</button>
        <button type="button" class="icon-btn${it.starred ? ' fd-on' : ''}" data-act="fd-star" aria-label="${it.starred ? 'Unstar' : 'Star'}" title="Star (S)">${ICONS.star}</button>
        <span class="de-grow"></span>
        <button type="button" class="icon-btn" data-act="fd-size" aria-label="Text size" title="Text size">${ICON.text}</button>
        ${it.url ? `<button type="button" class="icon-btn" data-act="fd-share" aria-label="Share" title="Share">${ICONS.share}</button><a class="icon-btn" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open the original" title="Open the original (V)">${ICONS.open}</a>` : ''}
        <button type="button" class="icon-btn" data-act="fd-prev" aria-label="Previous" title="Previous (K)" ${prev ? '' : 'disabled'}>${ICON.up}</button>
        <button type="button" class="icon-btn" data-act="fd-next" aria-label="Next" title="Next (J)" ${next ? '' : 'disabled'}>${ICON.down}</button></div>
      <div class="fd-article"><p class="fd-art-feed">${esc(it.feedTitle)}</p><h1>${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a>` : esc(it.title)}</h1>
        <p class="muted small">${[it.author, new Date(it.published).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }), `${it.minutes} min read`].filter(Boolean).map(esc).join(' · ')}</p>
        ${it.audio ? `<p><a class="btn small" href="${esc(it.audio)}" target="_blank" rel="noopener noreferrer">▶ Play episode</a></p>` : ''}
        <div class="fd-body">${cleanArticle(it.fullHtml || it.html, it.url)}</div>
        ${next ? `<a class="fd-next-card" href="#/feeds/s/${encodeURIComponent(stream)}/a/${esc(next.id)}"><small class="muted">Next</small><b>${esc(next.title)}</b></a>` : '<p class="muted small fd-end">End of the list.</p>'}</div>`;
    readEl.scrollTop = 0;
    loadFull(it); if (next) loadFull(next);
  }

  // Phone article, Reeder style: round back button and a pill (text size, share) on top; the
  // usual heading, then the article's picture; a floating bar at the bottom for
  // read, star, the original page, and previous / next.
  function drawPhoneReader(it, prev, next) {
    let body = cleanArticle(it.fullHtml || it.html, it.url);
    // The article's picture goes on top; the same picture further down is dropped.
    const solo = pictureOnly(it.html);
    const hero = !solo && it.image && imgUrl(it.image, it.url);
    const showHero = !!hero;
    if (hero) {
      const tag = body.match(new RegExp(`<img[^>]*src="${esc(hero).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`));
      if (tag) body = body.replace(tag[0], '').replace(/<figure>\s*<figcaption>.*?<\/figcaption>\s*<\/figure>/s, '');
    }
    readEl.innerHTML = `<div class="fd-rtop"><a class="fd-circ fd-float" href="${listHash(stream)}" aria-label="Back to the list">${ICON.back}</a>
        <div class="fd-pill fd-float"><button type="button" data-act="fd-size" aria-label="Text size"><span class="fd-aa">Aa</span></button>${it.url ? `<button type="button" data-act="fd-share" aria-label="Share">${ICON.share}</button>` : ''}</div></div>
      <div class="fd-article fd-particle${solo ? ' fd-solo' : ''}">
        <header class="fd-phead2">
          <p class="fd-pkick">${esc([it.feedTitle, it.author].filter(Boolean).join(' – '))}</p>
          <h1>${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a>` : esc(it.title)}</h1>
          <p class="fd-pwhen">${esc(new Date(it.published).toLocaleString(undefined, { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }))}${it.minutes ? ` · ${it.minutes} min read` : ''}</p>
        </header>
        ${showHero ? `<img class="fd-hero" alt="" src="${esc(hero)}">` : ''}
        ${it.audio ? `<p><a class="btn small" href="${esc(it.audio)}" target="_blank" rel="noopener noreferrer">▶ Play episode</a></p>` : ''}
        <div class="fd-body">${body}</div>
        </div>
      <div class="fd-rtools"><div class="fd-pill fd-float">
          <button type="button" data-act="fd-read" aria-label="${it.read ? 'Mark unread' : 'Mark read'}">${it.read ? ICON.ring : ICON.dot}</button>
          <button type="button" data-act="fd-star" class="${it.starred ? 'fd-on' : ''}" aria-label="${it.starred ? 'Unstar' : 'Star'}">${ICON.star}</button>
          ${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open the original page">${ICON.page}</a>` : ''}</div>
        <div class="fd-pill fd-float"><button type="button" data-act="fd-prev" aria-label="Previous" ${prev ? '' : 'disabled'}>${ICON.up}</button><button type="button" data-act="fd-next" aria-label="Next" ${next ? '' : 'disabled'}>${ICON.down}</button></div></div>`;
    readEl.scrollTop = 0;
  }

  // Full article text: the feed's copy shows at once; the full text from the original page
  // (fetched by Paws, kept there) replaces it when it arrives. The next article is fetched ahead.
  function loadFull(it) {
    if (!it || !it.url || it.fullHtml !== undefined || !pref('fullText', true) || pictureOnly(it.html)) return;
    it.fullHtml = null;
    const show = () => showFull(it);
    // Saved on this device already (read before, or fetched ahead): no need to ask Paws.
    fcache.getItem(it.id).then((x) => {
      if (it.fullHtml) { show(); return; } // a double tap got there first
      if (x && x.fullHtml) { it.fullHtml = x.fullHtml; show(); return; }
      fetchFull(it, show);
    }, () => fetchFull(it, show));
  }
  function showFull(it) {
    if (!alive || !it.fullHtml || articleId !== it.id) return;
    const body = $('.fd-body', readEl);
    if (!body) return;
    body.innerHTML = cleanArticle(it.fullHtml, it.url);
    const hero = $('.fd-hero', readEl);
    if (hero) for (const img of body.querySelectorAll('img')) if (img.getAttribute('src') === hero.getAttribute('src')) img.remove();
  }
  // Double tap (or double click) on an article that is only a part: Paws reads the original page
  // again and looks harder for the text, and the longer text takes the place of what is shown.
  const textSize = (html, url) => { const d = document.createElement('template'); d.innerHTML = cleanArticle(html, url); return d.content.textContent.replace(/\s+/g, ' ').trim().length; };
  const wholeBusy = new Set();
  async function loadWhole(it) {
    if (!it || wholeBusy.has(it.id)) return;
    if (!it.url) { toast('This article has no original page to read'); return; }
    if (pictureOnly(it.html)) { toast('This post is only a picture'); return; }
    wholeBusy.add(it.id);
    const here = () => alive && articleId === it.id;
    toast('Getting the full article…', { ms: 30000 });
    try {
      const r = await api('POST', `/api/v1/feeds/item/${encodeURIComponent(it.id)}/full`, { more: true });
      if (r && r.html && textSize(r.html, it.url) > textSize(it.fullHtml || it.html, it.url)) {
        it.fullHtml = r.html;
        fcache.saveFull(it.id, r.html);
        showFull(it);
        if (here()) toast('Showing the full article', { ms: 2000 });
      } else if (here()) toast('The original page has no more text than this');
    } catch (err) { if (here()) fail(err); } finally { wholeBusy.delete(it.id); }
  }
  function fetchFull(it, show) {
    api('POST', `/api/v1/feeds/item/${encodeURIComponent(it.id)}/full`, {}).then((r) => {
      if (!it.fullHtml) {
        it.fullHtml = r && r.html ? r.html : false;
        if (it.fullHtml) fcache.saveFull(it.id, it.fullHtml);
      }
      show();
    }, () => { if (!it.fullHtml) it.fullHtml = false; });
  }
  // Full text for the newest unread articles is fetched ahead, a few at a time, so they can be
  // read offline. Paws allows 30 fetches from websites a minute (copies it already has are
  // free, and opening articles shares the rest), so this takes up to 20, one every 3 seconds.
  let aheadRunning = false;
  async function fetchAhead(list) {
    if (aheadRunning || !pref('fullText', true) || !navigator.onLine) return;
    aheadRunning = true;
    try {
      const want = list.filter((it) => !it.read && it.url && !pictureOnly(it.html)).slice(0, 40);
      const ids = (await fcache.missingFull(want.map((it) => it.id))).slice(0, 20);
      for (const id of ids) {
        if (!alive || !navigator.onLine) break;
        const it = feedsState.byId.get(id);
        if (!it || it.fullHtml) continue;
        const r = await api('POST', `/api/v1/feeds/item/${encodeURIComponent(id)}/full`, {}).catch(() => null);
        if (r && r.html && !it.fullHtml) { it.fullHtml = r.html; await fcache.saveFull(id, r.html); }
        await new Promise((res) => setTimeout(res, 3000));
      }
    } finally { aheadRunning = false; }
  }

  // ----- actions -----
  const go = (s, id) => { location.hash = `#/feeds/s/${encodeURIComponent(s)}${id ? `/a/${id}` : ''}`; };
  const step = (d) => { const { prev, next, list } = neighbours(); const t = d > 0 ? (articleId ? next : list[0]) : prev; if (t) go(stream, t.id); };
  // Marks only the articles loaded in the list (and matching a search), not ones further down
  // that haven't loaded yet (Adrian, 18 Dec).
  async function markAll() {
    const L = items();
    const q = query.trim().toLowerCase();
    const shown = L ? L.items.filter((it) => !it.read && (!q || `${it.title} ${it.snippet || ''} ${it.feedTitle}`.toLowerCase().includes(q))) : [];
    if (!shown.length) { toast('Nothing unread here'); return; }
    const what = `${shown.length} ${shown.length === 1 ? 'item' : 'items'}`;
    if (!(await (PHONE() ? sheetConfirm('Please confirm', `Mark these ${what} as read?`, 'Mark read') : confirmDialog(`Mark the ${what} shown as read?`, 'Only the articles loaded in this list are marked read.', { ok: 'Mark read' })))) return;
    await markMany(shown, true);
    await loadSubs(true).catch(() => {});
    // Unread list (Adrian, 18 Dec): the read articles leave the screen, then the unread ones not yet
    // loaded are fetched and shown from the top (or a caught-up line when there are none).
    if (unreadOnly()) {
      const cur = items();
      if (cur) cur.items = cur.items.filter((it) => !it.read);
      listEl.scrollTo({ top: 0 });
      drawSources(); drawList();
      await loadList();
      return;
    }
    drawSources(); drawList();
  }
  async function addFeed() {
    const url = await promptDialog('Add a feed', { placeholder: 'https://example.com or its feed address', ok: 'Add', label: 'Site or feed address' });
    if (!url) return;
    const folders = (feedsState.subs && feedsState.subs.folders) || [];
    let folder = '';
    if (folders.length) folder = (await promptDialog('Folder (optional)', { placeholder: folders.map((f) => f.name).join(', '), ok: 'Add', label: 'Folder name' })) || '';
    try {
      await api('POST', '/api/v1/feeds/subscribe', { url: /^https?:/i.test(url) ? url : `https://${url}`, folder: folder.trim() || undefined });
      toast('Feed added. New articles arrive at the next refresh.');
      await loadSubs(true); drawSources();
    } catch (err) { fail(err); }
  }
  function feedMenu(anchor, s) {
    const subs = feedsState.subs; if (!subs) return;
    const feed = subs.feeds.find((f) => f.id === s);
    const folderName = s.startsWith('label/') ? s.slice(6) : null;
    menu(anchor, [
      { label: 'Mark all as read', icon: ICON.checkAll, onClick: () => { if (s === stream) markAll(); else go(s); } },
      feed ? { label: 'Rename…', icon: '✎', onClick: async () => { const t = await promptDialog('Rename feed', { value: feed.title }); if (t) { await api('POST', '/api/v1/feeds/edit', { id: feed.id, title: t }).catch(fail); await loadSubs(true); drawSources(); } } } : null,
      feed ? { label: 'Move to folder…', icon: '📁', onClick: async () => { const t = await promptDialog('Folder', { value: feed.folder || '', placeholder: 'Leave empty for none' }); if (t !== null && t !== undefined) { await api('POST', '/api/v1/feeds/edit', { id: feed.id, folder: t.trim() }).catch(fail); await loadSubs(true); drawSources(); } } } : null,
      feed && feed.site ? { label: 'Open website', icon: ICONS.open, onClick: () => window.open(feed.site, '_blank', 'noopener') } : null,
      folderName ? { label: 'Rename folder…', icon: '✎', onClick: async () => { const t = await promptDialog('Rename folder', { value: folderName }); if (t && t !== folderName) { await api('POST', '/api/v1/feeds/folder', { from: folderName, to: t }).catch(fail); await loadSubs(true); if (stream === s) go(`label/${t}`); else drawSources(); } } } : null,
      folderName ? { label: 'Remove folder (keep feeds)', icon: ICONS.trash, danger: true, onClick: async () => { if (await confirmDialog(`Remove the folder “${folderName}”?`, 'Its feeds stay, outside any folder.', { ok: 'Remove', danger: true })) { await api('POST', '/api/v1/feeds/folder', { name: folderName, remove: true }).catch(fail); await loadSubs(true); drawSources(); } } } : null,
      feed ? '-' : null,
      feed ? { label: 'Unsubscribe', icon: ICONS.trash, danger: true, onClick: async () => { if (await confirmDialog(`Unsubscribe from “${feed.title}”?`, 'Its articles go too.', { ok: 'Unsubscribe', danger: true })) { await api('POST', '/api/v1/feeds/edit', { id: feed.id, unsubscribe: true }).catch(fail); await loadSubs(true); if (stream === s) go('all'); else drawSources(); } } } : null,
    ]);
  }
  function optionsMenu(anchor) {
    const flip = (k, d) => () => { setPref(k, !pref(k, d)); feedsState.lists.clear(); drawList(); loadList(); };
    menu(anchor, [
      { heading: 'Articles' },
      { label: 'Show unread only', checked: pref('unreadOnly', true), onClick: flip('unreadOnly', true) },
      { label: 'Oldest first', checked: oldest(), onClick: () => setOrder(oldest() ? 'new' : 'old') },
      { label: 'Load full article text', checked: pref('fullText', true), onClick: () => setPref('fullText', !pref('fullText', true)) },
      { label: 'Mark read when opened', checked: pref('markOnOpen', true), onClick: () => setPref('markOnOpen', !pref('markOnOpen', true)) },
      { label: 'Mark read while scrolling', checked: pref('markOnScroll', false), onClick: () => setPref('markOnScroll', !pref('markOnScroll', false)) },
      { label: 'Show previews', checked: pref('previews', true), onClick: () => { setPref('previews', !pref('previews', true)); drawList(); } },
      { label: 'Show pictures', checked: pref('thumbs', true), onClick: () => { setPref('thumbs', !pref('thumbs', true)); drawList(); } },
      { heading: 'Saved for offline reading' },
      ...fcache.KEEP_CHOICES.map((n) => ({ label: `Keep ${n} days`, checked: fcache.keepDays() === n, onClick: () => { fcache.setKeepDays(n); toast(`Articles are kept on this device for ${n} days`); } })),
      { label: 'Clear saved articles', icon: ICONS.trash, onClick: async () => { const n = await fcache.clearAll(); toast(n ? `Cleared ${n} saved article${n === 1 ? '' : 's'}` : 'Nothing saved yet'); } },
      '-',
      { label: 'Refresh feeds and counts', icon: ICONS.history, onClick: async () => { feedsState.lists.clear(); await loadSubs(true).catch(fail); drawSources(); loadList(); } },
      { label: 'Open Paws', icon: ICONS.open, onClick: () => window.open('https://paws.adrianlam.com/', '_blank', 'noopener') },
    ]);
  }
  function rowMenu(anchor, it) {
    const { list } = neighbours();
    const i = (items() ? items().items : []).indexOf(it);
    menu(anchor, [
      // The mark-all options come first (Adrian uses them most).
      { label: 'Mark all above as read', icon: ICON.up, onClick: () => markMany((items() || { items: [] }).items.slice(0, i), true) },
      { label: 'Mark all below as read', icon: ICON.down, onClick: () => markMany((items() || { items: [] }).items.slice(i + 1), true) },
      '-',
      { label: it.read ? 'Mark unread' : 'Mark read', icon: it.read ? ICON.unread : ICON.read, onClick: () => setRead(it, !it.read) },
      { label: it.starred ? 'Unstar' : 'Star', icon: ICONS.star, onClick: () => setStar(it, !it.starred) },
      '-',
      it.url ? { label: 'Open the original', icon: ICONS.open, onClick: () => window.open(it.url, '_blank', 'noopener') } : null,
      it.url ? { label: 'Copy link', icon: ICONS.link, onClick: () => navigator.clipboard.writeText(it.url).then(() => toast('Link copied'), fail) } : null,
      { label: 'Add to my to-dos', icon: ICONS.check || ICON.check, onClick: () => addTodo(it) },
    ].filter(Boolean), { align: 'end' });
    void list;
  }
  // A to-do in Dogear's Inbox with the article's title, and its link in the notes.
  async function addTodo(it) {
    try {
      await api('POST', '/api/v1/quick/tasks', { title: it.title, notes: it.url || '' });
      toast('Added to your to-dos');
    } catch (err) { fail(err); }
  }
  function sizeMenu(anchor) {
    const set = (v) => () => { setPref('size', v); wrap.dataset.size = v; };
    const cur = pref('size', 'm');
    menu(anchor, [['s', 'Small'], ['m', 'Medium'], ['l', 'Large'], ['xl', 'Extra large']].map(([v, l]) => ({ label: l, checked: cur === v, onClick: set(v) })), { align: 'end' });
  }

  // Swipe a row on touch: right = read/unread, left = star.
  function bindSwipes() {
    if (!('ontouchstart' in window)) return;
    for (const row of $$('.fd-row', listEl)) {
      let x0 = 0, y0 = 0, dx = 0, moving = false;
      row.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; moving = false; }, { passive: true });
      row.addEventListener('touchmove', (e) => {
        if (x0 < EDGE) return; // from the edge: that swipe means back
        const x = e.touches[0].clientX - x0, y = e.touches[0].clientY - y0;
        if (!moving && Math.abs(x) > 12 && Math.abs(x) > Math.abs(y) * 1.5) moving = true;
        if (moving) { dx = Math.max(-110, Math.min(110, x)); row.style.transform = `translateX(${dx}px)`; row.dataset.swipe = dx > 60 ? 'read' : dx < -60 ? 'star' : ''; }
      }, { passive: true });
      row.addEventListener('touchend', () => {
        row.style.transform = ''; const act = row.dataset.swipe; row.dataset.swipe = '';
        if (!moving) return;
        row.addEventListener('click', (e) => e.preventDefault(), { once: true, capture: true });
        const it = feedsState.byId.get(row.dataset.id);
        if (it && act === 'read') setRead(it, !it.read);
        if (it && act === 'star') setStar(it, !it.starred);
      });
    }
  }

  // Mark read while scrolling: rows that scroll off the top.
  let io = null;
  function watchScroll() {
    if (io) io.disconnect();
    if (!pref('markOnScroll', false) || !('IntersectionObserver' in window)) return;
    io = new IntersectionObserver((ents) => {
      for (const e of ents) if (!e.isIntersecting && e.boundingClientRect.bottom < (e.rootBounds ? e.rootBounds.top : 0) + 4) { const it = feedsState.byId.get(e.target.dataset.id); if (it && !it.read) setRead(it, true); }
    }, { root: listEl, threshold: 0 });
    for (const r of $$('.fd-row', listEl)) io.observe(r);
  }

  // Tap a picture in an article: it opens on its own with its caption. Tap it, or swipe right,
  // to go back to the article.
  function openPicture(img) {
    const fig = img.closest('figure');
    const cap = (fig && fig.querySelector('figcaption') && fig.querySelector('figcaption').textContent.trim()) || img.getAttribute('alt') || '';
    const box = document.createElement('div');
    box.className = 'fd-lightbox';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Picture');
    box.innerHTML = `<img alt="${esc(img.getAttribute('alt') || '')}" src="${esc(img.currentSrc || img.src)}">${cap ? `<p>${esc(cap)}</p>` : ''}`;
    let sx = null, sy = 0;
    const close = () => { box.remove(); document.removeEventListener('keydown', onEsc, true); };
    const onEsc = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } };
    box.addEventListener('click', close);
    box.addEventListener('touchstart', (ev) => { ev.stopPropagation(); sx = ev.touches[0].clientX; sy = ev.touches[0].clientY; }, { passive: true });
    box.addEventListener('touchmove', (ev) => ev.stopPropagation(), { passive: true });
    box.addEventListener('touchend', (ev) => {
      ev.stopPropagation();
      const t = ev.changedTouches[0];
      if (sx != null && t.clientX - sx > 60 && Math.abs(t.clientY - sy) < 80) { ev.preventDefault(); close(); }
      sx = null;
    });
    document.addEventListener('keydown', onEsc, true);
    document.body.append(box);
  }
  const onClick = (e) => {
    // Tap the header (not one of its buttons) = back to the top, like tapping the status bar in Reeder.
    if (e.target.closest('.fd-phead') && !e.target.closest('a, button, input')) {
      e.preventDefault();
      listEl.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const pic = e.target.closest('.fd-body img, img.fd-hero');
    if (pic && !e.target.closest('a')) { e.preventDefault(); openPicture(pic); return; }
    const a = e.target.closest('[data-act]');
    if (!a) {
      const row = e.target.closest('.fd-row');
      if (row && (e.metaKey || e.ctrlKey)) { const it = feedsState.byId.get(row.dataset.id); if (it && it.url) { e.preventDefault(); window.open(it.url, '_blank', 'noopener'); } }
      return;
    }
    const rowEl = a.closest('.fd-row');
    if (rowEl && /^fd-row-/.test(a.dataset.act)) {
      e.preventDefault(); e.stopPropagation();
      const ri = feedsState.byId.get(rowEl.dataset.id);
      if (!ri) return;
      if (a.dataset.act === 'fd-row-read') setRead(ri, !ri.read);
      else if (a.dataset.act === 'fd-row-star') setStar(ri, !ri.starred);
      else if (ri.url) window.open(ri.url, '_blank', 'noopener');
      return;
    }
    const it = articleId && feedsState.byId.get(articleId);
    switch (a.dataset.act) {
      case 'fd-add': e.preventDefault(); addFeed(); break;
      case 'fd-more': e.preventDefault(); optionsMenu(a); break;
      case 'fd-twist': { e.preventDefault(); const f = a.closest('.fd-folder'); f.classList.toggle('open'); const o = pref('openFolders', {}); o[f.dataset.folder] = f.classList.contains('open'); setPref('openFolders', o); break; }
      case 'fd-unread': e.preventDefault(); setPref('unreadOnly', !pref('unreadOnly', true)); drawList(); if (!items()) loadList(); break;
      case 'fd-markall': e.preventDefault(); markAll(); break;
      case 'fd-show': e.preventDefault(); setShow(a.dataset.show); break;
      case 'fd-home': e.preventDefault(); try { window.webkit.messageHandlers.dogear.postMessage({ type: 'home' }); } catch { location.hash = '#/home'; } break;
      case 'fd-search': { e.preventDefault(); const open = listEl.dataset.search !== '1'; listEl.dataset.search = open ? '1' : ''; if (!open) query = ''; drawList(); if (open) $('.fd-psearch input', listEl).focus(); break; }
      case 'fd-listmenu': e.preventDefault(); optionsMenu(a); break;
      case 'fd-sort': e.preventDefault(); sortMenu(a); break;
      case 'fd-loadmore': e.preventDefault(); a.disabled = true; a.textContent = 'Loading…'; loadList(true); break;
      case 'fd-read': if (it) setRead(it, !it.read); break;
      case 'fd-star': if (it) setStar(it, !it.starred); break;
      case 'fd-size': sizeMenu(a); break;
      case 'fd-share': if (it) { if (navigator.share) navigator.share({ title: it.title, url: it.url }).catch(() => {}); else navigator.clipboard.writeText(it.url).then(() => toast('Link copied'), fail); } break;
      case 'fd-prev': step(-1); break;
      case 'fd-next': step(1); break;
      case 'hb-retry': e.preventDefault(); loadSubs(true).then(drawSources, () => {}); loadList(); break;
      default:
    }
  };
  // Double tap on the open article. Read from the touches, as iOS doesn't always send dblclick;
  // links, buttons and pictures keep their own taps.
  const ownTap = (t) => t.closest('a, button, input, img, .fd-pill, .fd-reader-bar');
  let tapDown = null, tapLast = null, tapDone = 0;
  const onDouble = (e) => {
    if (!articleId || ownTap(e.target) || Date.now() - tapDone < 600) return;
    tapDone = Date.now();
    loadWhole(feedsState.byId.get(articleId));
  };
  const onTapStart = (e) => { const t = e.touches[0]; tapDown = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: Date.now() } : null; };
  const onTapEnd = (e) => {
    const t = e.changedTouches[0], d = tapDown, last = tapLast; tapDown = null; tapLast = null;
    if (!d || Date.now() - d.at > 300 || Math.hypot(t.clientX - d.x, t.clientY - d.y) > 10 || ownTap(e.target)) return;
    if (last && d.at - last.at < 350 && Math.hypot(t.clientX - last.x, t.clientY - last.y) < 40) onDouble(e);
    else tapLast = { x: t.clientX, y: t.clientY, at: Date.now() };
  };
  readEl.addEventListener('dblclick', onDouble);
  readEl.addEventListener('touchstart', onTapStart, { passive: true });
  readEl.addEventListener('touchend', onTapEnd);
  const onContext = (e) => {
    const row = e.target.closest('.fd-row');
    if (row) { e.preventDefault(); const it = feedsState.byId.get(row.dataset.id); if (it) rowMenu({ left: e.clientX, top: e.clientY, right: e.clientX, bottom: e.clientY, width: 0, height: 0 }, it); return; }
    const src = e.target.closest('.fd-src[data-stream]');
    if (src && !['all', 'today', 'starred'].includes(src.dataset.stream)) { e.preventDefault(); feedMenu({ left: e.clientX, top: e.clientY, right: e.clientX, bottom: e.clientY, width: 0, height: 0 }, src.dataset.stream); }
  };
  // Long press = the same menus on touch.
  // Quick (350 ms) and only cancelled by a real move, not finger wobble; the row shows it's held.
  let pressT = 0, pressAt = null, pressEl = null;
  const onTouchStart = (e) => {
    const t = e.target.closest('.fd-row, .fd-src[data-stream]');
    if (!t) return;
    const touch = e.touches[0];
    pressAt = { x: touch.clientX, y: touch.clientY }; pressEl = t;
    t.classList.add('fd-held');
    pressT = setTimeout(() => {
      pressAt = null; t.classList.remove('fd-held');
      if (navigator.vibrate) navigator.vibrate(10);
      t.addEventListener('click', (ev) => ev.preventDefault(), { once: true, capture: true });
      onContext({ target: t, clientX: touch.clientX, clientY: touch.clientY, preventDefault() {} });
    }, 350);
  };
  const cancelPress = (e) => {
    if (e && e.type === 'touchmove' && pressAt) {
      const m = e.touches[0];
      if (Math.abs(m.clientX - pressAt.x) < 10 && Math.abs(m.clientY - pressAt.y) < 10) return;
    }
    clearTimeout(pressT); pressAt = null;
    if (pressEl) { pressEl.classList.remove('fd-held'); pressEl = null; }
  };
  const onKey = (e) => {
    if (e.target.closest('input, textarea, [contenteditable="true"]') || e.metaKey || e.ctrlKey || e.altKey) return;
    const it = articleId && feedsState.byId.get(articleId);
    const k = e.key.toLowerCase();
    if (k === 'j' || k === 'arrowdown' && !articleId) { e.preventDefault(); step(1); }
    else if (k === 'k') { e.preventDefault(); step(-1); }
    else if (k === 'm' && it) setRead(it, !it.read);
    else if (k === 's' && it) setStar(it, !it.starred);
    else if (k === 'v' && it && it.url) window.open(it.url, '_blank', 'noopener');
    else if (k === 'a' && e.shiftKey === false && stream) markAll();
    else if (k === 'u' && stream !== 'starred') { setPref('unreadOnly', !pref('unreadOnly', true)); drawList(); if (!items()) loadList(); }
    else if (k === 'r') { feedsState.lists.clear(); loadSubs(true).then(drawSources, () => {}); loadList(); }
  };
  const onChange = () => { if (!alive) return; drawSources(); if (stream) drawList(); if (articleId) { const it = feedsState.byId.get(articleId); const r = $('[data-act="fd-read"]', readEl); if (it && r) r.innerHTML = it.read ? ICON.read : ICON.unread; const s = $('[data-act="fd-star"]', readEl); if (it && s) s.classList.toggle('fd-on', it.starred); } watchScroll(); };
  // Swipe in from the left edge = back (article -> list, list -> feeds and folders). The page
  // follows the finger, like iOS.
  const backHash = () => (articleId ? listHash(stream) : stream ? '#/feeds/sources' : null);
  let edge = null;
  const onEdgeStart = (e) => {
    const t = e.touches[0];
    if (!PHONE() || t.clientX > EDGE || !backHash()) { edge = null; return; }
    edge = { x: t.clientX, y: t.clientY, dx: 0, on: false, raf: 0, pane: articleId ? readEl : listEl };
  };
  // Smooth (Adrian, 18 Dec): the pane moves once per frame, and a finished swipe slides it the
  // rest of the way off in the same .18 s before going back, instead of jumping.
  const paint = (ed) => {
    ed.raf = 0; ed.pane.style.transform = `translate3d(${ed.dx}px,0,0)`;
    if (ed.under) ed.under.style.transform = `translate3d(${Math.round((ed.dx - (ed.pane.offsetWidth || window.innerWidth)) * 0.3)}px,0,0)`;
  };
  const onEdgeMove = (e) => {
    if (!edge) return;
    const t = e.touches[0];
    const dx = t.clientX - edge.x, dy = t.clientY - edge.y;
    if (!edge.on) { if (Math.abs(dy) > 14 && Math.abs(dy) > dx) { edge = null; return; } if (dx > 10) edge.on = true; else return; }
    if (!edge.dx) {
      edge.pane.style.transition = 'none'; edge.pane.style.willChange = 'transform';
      // Show the screen we're going back to underneath, like iOS (when it has been drawn).
      const under = articleId ? listEl : $('.fd-sources', el);
      if (under && under.childElementCount) { edge.under = under; under.closest('.fd-wrap').dataset.peek = articleId ? 'list' : 'sources'; under.style.transition = 'none'; }
    }
    edge.dx = Math.max(0, dx);
    if (!edge.raf) edge.raf = requestAnimationFrame(() => edge && paint(edge));
  };
  const onEdgeEnd = () => {
    if (!edge) return;
    const { pane, dx, on, raf, under } = edge; edge = null;
    if (raf) cancelAnimationFrame(raf);
    if (!on) return;
    const ease = 'transform .18s cubic-bezier(.2,.7,.3,1)';
    pane.style.transition = ease;
    if (under) under.style.transition = ease;
    const w = pane.offsetWidth || window.innerWidth;
    const done = () => {
      pane.style.willChange = '';
      if (under) { under.style.transition = ''; under.style.transform = ''; const wr = under.closest('.fd-wrap'); if (wr) delete wr.dataset.peek; }
    };
    if (dx > Math.min(110, window.innerWidth * 0.28)) {
      const to = backHash();
      pane.style.transform = `translate3d(${w}px,0,0)`;
      if (under) under.style.transform = 'translate3d(0,0,0)';
      setTimeout(() => { done(); location.hash = to; }, 180);
    } else {
      pane.style.transform = '';
      if (under) under.style.transform = `translate3d(${Math.round(-w * 0.3)}px,0,0)`;
      setTimeout(done, 180);
    }
  };
  // Pull down at the top of the phone list to refresh. A ring fills in as you pull; let go
  // once it's full and Paws checks the feeds, then the list reloads.
  let pull = null;
  const PULL_AT = 64;
  const ptrParts = () => ({ ring: $('.fd-ptr', listEl), body: $('.fd-items', listEl) });
  const setPull = (d, anim) => {
    const { ring, body } = ptrParts();
    if (!ring || !body) return;
    for (const n of [ring, body]) n.style.transition = anim ? 'transform .2s ease-out, opacity .2s' : 'none';
    body.style.transform = d ? `translateY(${d}px)` : '';
    ring.style.transform = `translateY(${Math.min(d, PULL_AT) - 34}px)`;
    ring.style.opacity = d ? '1' : '0';
    ring.style.setProperty('--fill', String(Math.min(100, Math.round((d / PULL_AT) * 100))));
  };
  async function refreshFeeds() {
    if (feedsState.refreshing) return;
    feedsState.refreshing = true;
    const { ring } = ptrParts();
    if (ring) ring.classList.add('spin');
    const small = $('.fd-ptitle small', listEl); if (small) small.textContent = 'Checking for new articles…';
    try {
      await api('POST', '/api/v1/feeds/refresh', {}).catch(() => {});
      // Paws fetches through its queue; give it a moment, then load the list again.
      await new Promise((r) => setTimeout(r, 2500));
      for (const k of [...feedsState.lists.keys()]) if (k !== key()) feedsState.lists.delete(k);
      await Promise.all([loadSubs(true).catch(() => {}), loadList()]);
    } finally {
      feedsState.refreshing = false;
      if (alive) { drawList(); setPull(0, true); }
    }
  }
  const onPullStart = (e) => {
    if (!PHONE() || !stream || articleId || feedsState.refreshing || !listEl.contains(e.target) || listEl.scrollTop > 0 || e.touches[0].clientX < 24) return;
    pull = { y: e.touches[0].clientY, d: 0 };
  };
  const onPullMove = (e) => {
    if (!pull) return;
    const dy = e.touches[0].clientY - pull.y;
    if (dy <= 0 || listEl.scrollTop > 0) { if (pull.d) setPull(0, false); pull.d = 0; return; }
    pull.d = Math.min(130, dy * 0.55);
    setPull(pull.d, false);
  };
  const onPullEnd = () => {
    if (!pull) return;
    const { d } = pull; pull = null;
    if (d >= PULL_AT) { setPull(52, true); refreshFeeds(); } else setPull(0, true);
  };
  el.addEventListener('touchstart', onPullStart, { passive: true });
  el.addEventListener('touchmove', onPullMove, { passive: true });
  el.addEventListener('touchend', onPullEnd);
  el.addEventListener('touchcancel', onPullEnd);
  el.addEventListener('touchstart', onEdgeStart, { passive: true });
  el.addEventListener('touchmove', onEdgeMove, { passive: true });
  el.addEventListener('touchend', onEdgeEnd);
  el.addEventListener('touchcancel', onEdgeEnd);
  // Sites with no favicon, pictures that won't load: hide them.
  const onImgError = (e) => {
    const t = e.target; const c = t.classList;
    if (c && c.contains('fd-fav') && t.dataset.fb) { const fb = t.dataset.fb; delete t.dataset.fb; t.src = fb; return; }
    if (c && c.contains('fd-fav')) t.style.visibility = 'hidden'; else if (c && c.contains('fd-hero')) t.style.display = 'none';
  };
  el.addEventListener('error', onImgError, true);
  el.addEventListener('click', onClick);
  el.addEventListener('contextmenu', onContext);
  el.addEventListener('touchstart', onTouchStart, { passive: true });
  el.addEventListener('touchend', cancelPress);
  el.addEventListener('touchcancel', cancelPress);
  el.addEventListener('touchmove', cancelPress, { passive: true });
  document.addEventListener('keydown', onKey);
  document.addEventListener('dogear:feeds', onChange);

  fcache.prune();
  drawSources();
  if (stream) drawList();
  // Back from an article: the list opens where it was (kept in memory, no wait).
  if (depth === 'list' && items() && feedsState.scroll.has(key())) listEl.scrollTop = feedsState.scroll.get(key());
  drawReader();
  loadSubs(!feedsState.subs).then(() => { if (alive) drawSources(); }, (err) => { if (alive && !feedsState.subs && !cachedSubs()) srcEl.innerHTML = errorBox(err, 'Feeds'); if (alive && err && err.code === 'not_set_up') listEl.innerHTML = errorBox(err, 'Feeds'); });
  if (stream && !items()) loadList(); else { watchScroll(); }
  return () => { document.querySelectorAll('.fd-lightbox').forEach((x) => x.remove()); if (depth === 'list') feedsState.scroll.set(key(), listEl.scrollTop); alive = false; if (io) io.disconnect(); document.removeEventListener('keydown', onKey); document.removeEventListener('dogear:feeds', onChange); el.removeEventListener('click', onClick); el.removeEventListener('contextmenu', onContext); el.removeEventListener('error', onImgError, true); };
}
