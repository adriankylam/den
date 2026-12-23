// Home: the owner's dashboard (weather, tasks, alerts, departures, trips, meals, parcels).
// The data comes from Dogear's own server (src/hub.js), which reads Kennel, Paws and Satchel
// over service bindings.
import { esc } from '/share/render.js';
import { api } from './store.js';
import { $, toast, promptDialog, relTime } from './ui.js';
import { errorBox, pageBar } from './hubparts.js';
import { askBar } from './askbar.js';

const WX = (code, day = true) => {
  if (code == null) return '·';
  if (code === 0) return day ? '☀️' : '🌙';
  if (code <= 2) return day ? '🌤️' : '☁️';
  if (code === 3) return '☁️';
  if (code <= 48) return '🌫️';
  if (code <= 67 || (code >= 80 && code <= 82)) return '🌧️';
  if (code <= 77 || code === 85 || code === 86) return '❄️';
  return '⛈️';
};
const dayName = (iso) => { const d = new Date(`${iso}T12:00:00`); const t = new Date(); return d.toDateString() === t.toDateString() ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short' }); };
const MEAL_DAY = (iso, today) => (iso === today ? 'Today' : dayName(iso));

// ----- Trips (Satchel, through Kennel's summary) -----
const tripClock = (iso) => new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
// The trip a day falls in (leave day up to the night before you're home), or null.
export function awayOn(day, away) {
  const d = /^\d{4}-\d{2}-\d{2}/.exec(String(day || ''));
  return d ? (away || []).find((t) => d[0] >= t.start && d[0] < t.end) || null : null;
}
export function tripsHtml(t) {
  if (!t || !t.trips || (!t.trips.length && !(t.soon || []).length)) return '';
  const next = t.trips[0];
  const when = next ? (next.now ? 'Now' : next.inDays === 1 ? 'Tomorrow' : `In ${next.inDays} days`) : '';
  const soon = (t.soon || []).slice(0, 4).map((x) => {
    const leave = x.leaveBy ? `<b class="hb-trip-leave${Date.parse(x.leaveBy) - Date.now() < 30 * 60e3 ? ' now' : ''}">Leave ${esc(tripClock(x.leaveBy))}</b>` : '';
    return `<li><a href="${esc(x.url)}" target="_blank" rel="noopener"><span class="hb-tag">${esc(x.day === t.today ? tripClock(x.at) : `${dayName(x.day)} ${tripClock(x.at)}`)}</span> ${esc(x.title)}${x.place && x.place !== x.title ? ` <small class="muted">${esc(x.place)}</small>` : ''}</a>${leave}</li>`;
  }).join('');
  return `<section class="hb-card hb-trips"><h2><a href="${esc(t.url)}" target="_blank" rel="noopener">Trips</a></h2>
    ${next ? `<a class="hb-trip-next" href="${esc(next.url)}" target="_blank" rel="noopener"><b>${esc(next.name)}</b><span class="hb-count">${esc(when)}</span>${next.items ? `<small class="muted">${next.packed}/${next.items} packed${next.nights ? ` · ${next.nights} night${next.nights === 1 ? '' : 's'}` : ''}</small>` : next.nights ? `<small class="muted">${next.nights} night${next.nights === 1 ? '' : 's'}</small>` : ''}</a>` : ''}
    ${soon ? `<ul class="hb-list">${soon}</ul>` : ''}</section>`;
}

// ----- Departures (adrianlam.com's PTV board, through /api/v1/hub/departures) -----
const DEP_MODE = { train: 'Train', tram: 'Tram', bus: 'Bus' };
const depMin = (d) => Math.round((Date.parse(d.estimated || d.scheduled) - Date.now()) / 60000);
const depClock = (iso) => new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const depWhen = (iso) => { const m = Math.round((Date.parse(iso) - Date.now()) / 60000); return m <= 0 ? 'now' : m < 60 ? `${m} min` : depClock(iso); };
export function departuresHtml(b) {
  if (!b) return '<p class="muted small">Loading departures…</p>';
  if (b.error) return `<p class="muted small">${esc(b.error)}</p>`;
  const stops = (b.stops || []).map((s) => {
    const list = (s.departures || []).filter((d) => depMin(d) >= -1).slice(0, s.mode === 'train' ? 3 : 4);
    const rows = s.error ? `<p class="muted small">${esc(s.error)}</p>` : list.length ? list.map((d) => {
      const late = d.estimated && d.scheduled ? Math.round((Date.parse(d.estimated) - Date.parse(d.scheduled)) / 60000) : 0;
      const at = d.estimated || d.scheduled;
      if (d.cancelled) return `<div class="hb-dep cancelled"><b class="hb-dep-line">${s.mode === 'train' ? '' : esc(d.line || '')}</b><span class="hb-dep-dest">${esc(d.destination || '')}</span><small class="muted">${esc(depClock(d.scheduled))}</small><b class="hb-dep-when bad">Cancelled</b></div>`;
      const away = d.away_m != null ? `${d.away_m < 1000 ? `${Math.round(d.away_m / 50) * 50} m` : `${(d.away_m / 1000).toFixed(1)} km`} away` : '';
      const meta = [d.platform ? `plat ${d.platform}` : '', late > 1 ? `${late} late` : late < -1 ? `${-late} early` : '', away].filter(Boolean).join(' · ');
      return `<div class="hb-dep${d.disruption ? ' dis' : ''}"><b class="hb-dep-line">${s.mode === 'train' ? '' : esc(d.line || '')}</b><span class="hb-dep-dest">${esc(d.destination || '')}</span><small class="muted">${esc(meta)}</small><b class="hb-dep-when${d.estimated ? ' live' : ''}" data-dep="${esc(at)}" title="${d.estimated ? 'Live' : 'Timetable'} · ${esc(depClock(at))}">${esc(depWhen(at))}</b></div>`;
    }).join('') : `<p class="muted small">${s.arrivals ? 'No arrivals soon.' : 'No departures soon.'}</p>`;
    // An arrivals stop (departures.js on adrianlam.com): trains coming from the city.
    const where = s.arrivals ? `arrivals from ${s.arrivals === 'city' ? 'City' : s.arrivals}` : s.toward ? `to ${s.toward === 'city' ? 'City' : s.toward}` : '';
    return `<div class="hb-dep-stop"><p class="hb-dep-h"><span class="hb-dep-mode m-${esc(s.mode)}">${esc(DEP_MODE[s.mode] || s.mode)}</span> ${esc(s.name || 'Stop')}${where ? ` <span class="muted">· ${esc(where)}</span>` : ''}</p>${rows}</div>`;
  }).join('');
  const dis = (b.disruptions || []).map((d) => `${d.url ? `<a class="hb-dep-dis${d.planned ? ' planned' : ''}" href="${esc(d.url)}" target="_blank" rel="noopener">` : `<div class="hb-dep-dis${d.planned ? ' planned' : ''}">`}<b>${esc((d.lines || []).join(', ') || 'All lines')}</b> ${d.planned ? `Planned${d.from ? ` ${esc(depClock(d.from))}` : ''}: ` : ''}${esc(d.title)}${d.url ? '</a>' : '</div>'}`).join('');
  return `${stops}${dis ? `<p class="hb-dep-h">Disruptions</p>${dis}` : ''}<p class="muted tiny">${b.stale ? 'Not live right now · ' : ''}Stops are set in Settings on adrianlam.com.</p>`;
}

// ----- Heads-up banner and the air/UV/fire line (adrianlam.com's headsUp() and local()) -----
const HEADS_KIND = { warning: 'Warning', incident: 'Nearby', fire: 'Fire', air: 'Air' };
export function headsHtml(h) {
  const items = (h && h.heads && h.heads.items) || [];
  if (!items.length) return '';
  return `<section class="hb-card hb-heads${items.some((i) => i.major) ? ' major' : ''}" role="status">${items.map((i) => {
    const lead = i.kind === 'line' ? (i.lines || []).join(', ') || 'Transport' : HEADS_KIND[i.kind] || 'Alert';
    const sub = [i.when ? `from ${depClock(i.when)}` : '', i.text || ''].filter(Boolean).join(' · ');
    const inner = `<b class="hb-hu-k">${esc(lead)}</b><span class="hb-hu-t">${esc(i.title)}</span>${sub ? `<small class="muted">${esc(sub)}</small>` : ''}`;
    const row = i.url ? `<a class="hb-hu k-${esc(i.kind)}${i.major ? ' major' : ''}" href="${esc(i.url)}" target="_blank" rel="noopener">${inner}</a>` : `<div class="hb-hu k-${esc(i.kind)}${i.major ? ' major' : ''}">${inner}</div>`;
    // Transport alerts can be hidden for good (adrianlam.com Settings › Hidden alerts brings them back).
    return i.kind === 'line' ? `<div class="hb-hu-row">${row}<button type="button" class="hb-hu-x" data-act="hb-hide" data-id="${esc(i.id)}" title="Hide this alert" aria-label="Hide: ${esc(i.title)}">×</button></div>` : row;
  }).join('')}</section>`;
}
export function localHtml(h) {
  const l = h && h.local;
  if (!l) return '';
  const bits = [];
  if (l.air) bits.push(`<span class="hb-lc air a${Math.max(0, l.air.level)}" title="${esc(l.air.site || '')} (EPA Victoria)">Air <b>${esc(l.air.advice)}</b></span>`);
  if (l.uv) bits.push(`<span class="hb-lc${l.uv.index >= 3 ? ' sun' : ''}" title="ARPANSA Melbourne">UV <b>${esc(`${l.uv.index} ${l.uv.word}`)}</b></span>`);
  if (l.fire && l.fire.rating) bits.push(`<span class="hb-lc${l.fire.ban || /extreme|catastrophic/i.test(l.fire.rating) ? ' bad' : ''}" title="Fire danger today, ${esc(l.fire.district || 'Central')} district">Fire <b>${esc(l.fire.ban ? `${l.fire.rating} · Total Fire Ban` : l.fire.rating)}</b></span>`);
  return bits.length ? `<p class="hb-lcs small">${bits.join('')}</p>` : '';
}

// No feed card here: articles live in the Feeds tab (Adrian, 13 Dec).
export function mountHome(el, { tasksCard, alertsCard, calendarCard } = {}) {
  let alive = true;
  const needs = new Map();
  el.innerHTML = `${pageBar('🏠 Home')}<div class="hb-home"><header class="hb-top"><span class="hb-wxline"></span><span class="hb-dotslot"></span></header><div class="hb-body"><div class="hb-loading muted">Loading…</div></div></div>`;
  const body = $('.hb-body', el);
  const top = $('.hb-top', el);
  // The same header as the web homepage: Ask bar (idle text = the weather in detail),
  // weather symbol + temperature, and a quiet uptime dot (red with a count when a site is down).
  const ask = askBar(() => last);
  top.prepend(ask.el);
  const drawTop = (d) => {
    const w = d.weather || {};
    const up = d.summary && d.summary.uptime && !d.summary.uptime.error && Array.isArray(d.summary.uptime.sites) ? d.summary.uptime.sites : null;
    if (w.now) {
      const more = [w.now.text, [w.today && w.today.max != null ? `max ${w.today.max}°` : null, w.today && w.today.min != null ? `min ${w.today.min}°` : null].filter(Boolean).join(' · '), w.today && w.today.rain != null ? `rain ${w.today.rain}%` : null].filter(Boolean).join(' · ');
      ask.idle(`${w.place || 'Fairfield'} · ${more}`);
      $('.hb-wxline', top).innerHTML = `<span class="hb-wxi" aria-hidden="true">${WX(w.now.code, w.now.day)}</span><b>${w.now.temp}°</b>`;
      $('.hb-wxline', top).title = `${w.place || 'Fairfield'}: ${w.now.temp}° ${more}`;
    } else $('.hb-wxline', top).textContent = '';
    if (up) {
      const down = up.filter((x) => x.down || x.up === false).length;
      const title = down ? `${down} of ${up.length} sites down` : `All ${up.length} sites up`;
      $('.hb-dotslot', top).innerHTML = `<a class="hb-hdot${down ? ' bad' : ''}" href="https://kennel.adrianlam.com/#health" target="_blank" rel="noopener" title="${title}" aria-label="${title}"><i class="hb-dot${down ? ' bad' : ''}" aria-hidden="true"></i><span>${down ? `${down} down` : `${up.length - down}/${up.length}`}</span></a>`;
    } else $('.hb-dotslot', top).textContent = '';
  };
  const draw = (d) => {
    const s = d.summary || {};
    const w = d.weather || {};
    const major = [...needs.values()].flat().filter((n) => n.level !== 'minor');
    const minor = [...needs.values()].flat().filter((n) => n.level === 'minor');
    const meals = s.meals && s.meals.configured !== false && !s.meals.error ? s.meals : null;
    const parcels = s.parcels && s.parcels.configured !== false && !s.parcels.error ? s.parcels : null;
    const trips = s.trips && s.trips.configured !== false && !s.trips.error ? s.trips : null;
    const away = (trips && trips.away) || [];
    const up = s.uptime && s.uptime.configured !== false && !s.uptime.error ? s.uptime : null;
    const down = up && Array.isArray(up.sites) ? up.sites.filter((x) => x.up === false) : [];
    drawTop(d);
    body.innerHTML = `
      <div class="hb-heads-host">${headsHtml(heads)}</div>
      ${d.briefing ? `<section class="hb-card hb-brief"><p>${esc(d.briefing.text)}</p></section>` : ''}
      ${major.length || minor.length ? `<section class="hb-card hb-needs"><h2>Needs you</h2><ul>${major.map((n) => `<li class="hb-need" data-level="${esc(n.level || '')}">${n.url ? `<a href="${esc(n.url)}" target="_blank" rel="noopener">` : '<span>'}<b>${esc(n.title || '')}</b>${n.text ? ` <span class="muted">${esc(n.text)}</span>` : ''}${n.url ? '</a>' : '</span>'}</li>`).join('')}</ul>
        ${minor.length ? `<p class="muted small hb-minor">${minor.map((n) => esc(n.title || n.text || '')).join(' · ')}</p>` : ''}</section>` : ''}
      <div class="hb-grid">
        <section class="hb-card hb-tasks"><h2><a href="#/tasks">Tasks</a></h2><div class="hb-tasks-host"></div></section>
        ${calendarCard ? '<section class="hb-card hb-cal"><h2><a href="#/calendar">This week</a></h2><div class="hb-cal-host"></div></section>' : ''}
        ${alertsCard ? '<section class="hb-card hb-alerts"><h2><a href="#/alerts">Alerts</a></h2><div class="hb-alerts-host"></div></section>' : ''}
        ${w.now ? `<section class="hb-card hb-weather"><h2>Weather <span class="muted small">${esc(w.place || '')}</span></h2>
          <p class="hb-wx-line"><span class="hb-wx-big">${WX(w.now.code, w.now.day)}</span><b>${w.now.temp}°</b> <span class="muted">${esc(w.now.text || '')}${w.now.feels != null ? `, feels ${w.now.feels}°` : ''}</span></p>
          <p class="muted small">Today ${w.today.min != null ? `${w.today.min}° to ` : 'up to '}${w.today.max}°${w.today.rain != null ? `, ${w.today.rain}% chance of rain` : ''}</p>
          <div class="hb-hours">${(w.hours || []).map((x) => `<div><small>${esc(x.at)}</small><span>${WX(x.code, x.day)}</span><b>${x.temp}°</b>${x.rain ? `<small class="hb-rain">${x.rain}%</small>` : '<small>&nbsp;</small>'}</div>`).join('')}</div>
          <div class="hb-local-host">${localHtml(heads)}</div>
          <ul class="hb-days">${(w.days || []).slice(1).map((x) => `<li><span>${dayName(x.date)}</span><span>${WX(x.code)}</span><span class="muted">${x.min != null ? `${x.min}°` : ''}</span><b>${x.max}°</b><small class="hb-rain">${x.rain ? `${x.rain}%` : ''}</small></li>`).join('')}</ul>
</section>` : w.error ? `<section class="hb-card"><h2>Weather</h2><p class="muted small">${esc(w.error)}</p></section>` : ''}
        <section class="hb-card hb-deps"><h2>Departures</h2><div class="hb-deps-host">${departuresHtml(deps)}</div></section>
        ${tripsHtml(trips)}
        ${meals ? `<section class="hb-card hb-meals"><h2><a href="#/shop">Meals</a></h2><ul class="hb-list">${meals.meals.length ? meals.meals.map((m) => `<li><span class="hb-tag">${esc(MEAL_DAY(m.day, meals.today))} ${esc(m.type)}</span> ${m.url ? `<a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.title)}</a>` : esc(m.title)}${m.totalMin ? ` <small class="muted">${m.totalMin} min</small>` : ''}</li>`).join('') : '<li class="muted">Nothing planned for the next few days.</li>'}</ul></section>` : ''}
        ${parcels && parcels.parcels ? `<section class="hb-card hb-parcels"><h2>Deliveries${parcels.today ? ` <span class="hb-count">${parcels.today} today</span>` : ''}<button type="button" class="hb-add" data-act="hb-parcel-add" aria-label="Add a parcel" title="Add a parcel">+</button></h2><ul class="hb-list">${parcels.parcels.filter((p) => p.status !== 'delivered').slice(0, 6).map((p) => `<li>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">` : '<span>'}<b>${esc(p.name)}</b> <small class="muted">${esc(p.label || '')}${p.eta ? ` · ${esc(p.eta)}` : ''}</small>${awayOn(p.eta, away) ? `<small class="hb-away">Arrives while you're away (${esc(awayOn(p.eta, away).name)}): hold it or redirect</small>` : ''}${p.url ? '</a>' : '</span>'}</li>`).join('') || `<li class="muted">${parcels.parcels.length ? 'Everything has arrived.' : 'Nothing on the way.'}</li>`}</ul></section>` : ''}
        ${down.length ? `<section class="hb-card hb-down"><h2>Down</h2><ul class="hb-list">${down.map((x) => `<li>🔴 ${esc(x.host || x.name || '')}</li>`).join('')}</ul></section>` : ''}
      </div>
      <p class="muted tiny hb-updated">Updated ${relTime(Date.parse(d.updated) || Date.now())} · <button type="button" class="linkish" data-act="hb-refresh">Refresh</button></p>`;
    if (tasksCard) tasksCard($('.hb-tasks-host', body));
    if (alertsCard) alertsCard($('.hb-alerts-host', body));
    if (calendarCard) calendarCard($('.hb-cal-host', body));
  };
  let last = null;
  let deps = null;
  try { deps = JSON.parse(localStorage.getItem('dogear:hub:deps') || 'null'); } catch { /* ignore */ }
  let heads = null;
  try { heads = JSON.parse(localStorage.getItem('dogear:hub:heads') || 'null'); } catch { /* ignore */ }
  const drawHeads = () => {
    const a = $('.hb-heads-host', body); if (a) a.innerHTML = headsHtml(heads);
    const b = $('.hb-local-host', body); if (b) b.innerHTML = localHtml(heads);
  };
  async function loadHeads() {
    try {
      heads = await api('GET', '/api/v1/hub/headsup');
      try { localStorage.setItem('dogear:hub:heads', JSON.stringify(heads)); } catch { /* full */ }
    } catch { /* keep the last one */ }
    if (alive) drawHeads();
  }
  const drawDeps = () => { const host = $('.hb-deps-host', body); if (host) host.innerHTML = departuresHtml(deps); };
  async function loadDeps() {
    try {
      deps = await api('GET', '/api/v1/hub/departures');
      try { localStorage.setItem('dogear:hub:deps', JSON.stringify(deps)); } catch { /* full */ }
    } catch (err) { if (!deps || deps.error) deps = { error: (err && err.message) || "Departures aren't available right now." }; }
    if (alive) drawDeps();
  }
  async function load(fresh = false) {
    try {
      const d = await api('GET', `/api/v1/hub/home${fresh ? '?fresh=1' : ''}`);
      if (!alive) return;
      last = d; draw(d);
      try { localStorage.setItem('dogear:hub:home', JSON.stringify(d)); } catch { /* full */ }
    } catch (err) { if (alive && !last) body.innerHTML = errorBox(err, 'Home'); }
    // "Needs you", part by part; hidden when nothing needs you.
    const parts = ['sites', 'security', 'domains', 'repos', 'usage', 'backups', 'ci', 'tests'];
    await Promise.all(parts.map(async (p) => {
      try { const r = await api('GET', `/api/v1/hub/needs/${p}${fresh ? '?fresh=1' : ''}`); needs.set(p, r.needs || []); } catch { needs.delete(p); }
    }));
    if (alive && last) draw(last);
  }
  try { const c = JSON.parse(localStorage.getItem('dogear:hub:home') || 'null'); if (c) { last = c; draw(c); } } catch { /* ignore */ }
  load();
  loadDeps();
  loadHeads();
  const onClick = (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    if (a.dataset.act === 'hb-refresh') { e.preventDefault(); load(true); loadDeps(); loadHeads(); toast('Refreshing…'); }
    if (a.dataset.act === 'hb-retry') { e.preventDefault(); load(true); }
    if (a.dataset.act === 'hb-wx') e.preventDefault();
    if (a.dataset.act === 'hb-parcel-add') { e.preventDefault(); addParcel(); }
    if (a.dataset.act === 'hb-hide') { e.preventDefault(); hideAlert(a.dataset.id); }
  };
  // × on a transport alert: gone here at once, and on the dashboard and in Howl from then on.
  async function hideAlert(id) {
    const items = (heads && heads.heads && heads.heads.items) || [];
    const item = items.find((i) => i.id === id);
    if (!item) return;
    heads = { ...heads, heads: { ...heads.heads, items: items.filter((i) => i.id !== id) } };
    drawHeads();
    try {
      await api('POST', '/api/v1/hub/headsup/hide', { id, title: item.title, lines: item.lines || [] });
      try { localStorage.setItem('dogear:hub:heads', JSON.stringify(heads)); } catch { /* full */ }
      toast('Hidden. adrianlam.com Settings › Hidden alerts brings it back.');
    } catch (err) { toast(err.message || 'Could not hide it'); loadHeads(); }
  }
  // Deliveries card: add a parcel to Paws Parcels (tracking number, then an optional name).
  async function addParcel() {
    const number = await promptDialog('Add a parcel', { placeholder: 'Tracking number', ok: 'Next', label: 'Tracking number' });
    if (!number || !number.trim()) return;
    const name = await promptDialog('Name (optional)', { placeholder: 'e.g. New shoes', ok: 'Add', label: 'Name' });
    if (name === null || name === undefined) return;
    try {
      await api('POST', '/api/v1/hub/parcels/add', { number: number.trim(), name: name.trim() });
      toast('Parcel added'); load(true);
    } catch (err) { toast(err.message || 'Could not add the parcel'); }
  }
  el.addEventListener('click', onClick);
  const timer = setInterval(() => { if (document.visibilityState === 'visible') { load(); loadHeads(); } }, 5 * 60e3);
  // Departures: fetched every minute while visible; the minutes tick every 15 seconds in between.
  const depTimer = setInterval(() => { if (document.visibilityState === 'visible') loadDeps(); }, 60e3);
  const tick = setInterval(() => { for (const x of el.querySelectorAll('[data-dep]')) x.textContent = depWhen(x.dataset.dep); }, 15e3);
  const onVisible = () => { if (document.visibilityState === 'visible') loadDeps(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => { alive = false; clearInterval(timer); clearInterval(depTimer); clearInterval(tick); document.removeEventListener('visibilitychange', onVisible); el.removeEventListener('click', onClick); ask.destroy(); };
}
