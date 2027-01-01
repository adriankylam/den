// The family calendar page (#/calendar; server: src/calendar.js). Month, week and agenda views,
// the event editor (repeats, who, where, reminders), and the calendar settings: calendars and
// who sees them (each calendar lives in a space, so sharing is the space's), trips from Satchel,
// birthdays from Pedigree (immediate family plus picked people), parcels from Paws, Victorian
// holidays and school terms, other calendars followed by their link, importing an .ics file
// (read here by icsread.js), and the subscribe links for other apps.
// Its styles are in calendar.css, loaded the first time the page opens.
import { esc } from '/share/render.js';
import { api } from './store.js';
import { $, $$, h, ICONS, toast, confirmDialog, menu } from './ui.js';
import { readIcs, importIcs } from './icsread.js';

const IN_APP = document.documentElement.dataset.shell === 'ios';
const TZ = 'Australia/Melbourne';
const COLORS = { blue: '#3b6fd8', purple: '#7c3aed', teal: '#0891b2', green: '#16a34a', orange: '#ea580c', red: '#dc2626', pink: '#db2777', grey: '#64748b' };
const KIND = {
  trip: { icon: '🧳', color: '#65a30d', name: 'Trips', app: 'Satchel' },
  flight: { icon: '✈️', color: '#65a30d', name: 'Trips', app: 'Satchel' },
  birthday: { icon: '🎂', color: '#db2777', name: 'Birthdays', app: 'Pedigree' },
  parcel: { icon: '📦', color: '#a16207', name: 'Parcels', app: 'Paws' },
  holiday: { icon: '', color: '#ea580c', name: 'Victorian holidays' },
  term: { icon: '🏫', color: '#64748b', name: 'School terms' },
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const REMIND = [[0, 'At the time'], [15, '15 min before'], [30, '30 min before'], [60, '1 hour before'], [120, '2 hours before'], [1440, '1 day before'], [2880, '2 days before'], [10080, '1 week before']];

export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
export function addDays(day, n) { const t = new Date(`${day}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400e3);
const dow = (day) => new Date(`${day}T12:00:00Z`).getUTCDay();
const fmt = (day, o) => new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', ...o }).format(new Date(`${day}T12:00:00Z`));
export const dayLabel = (day, today = todayIso()) => (day === today ? 'Today' : day === addDays(today, 1) ? 'Tomorrow' : fmt(day, { weekday: 'short', day: 'numeric', month: 'short' }));
export function timeLabel(t) {
  if (!t) return '';
  const [hh, mm] = t.split(':').map(Number);
  return `${hh % 12 || 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''}${hh < 12 ? 'am' : 'pm'}`;
}
const weekStart = (day) => addDays(day, -((dow(day) + 6) % 7)); // Monday
const monthStart = (day) => `${day.slice(0, 7)}-01`;
// The weeks a month touches: 4 (February 2027) to 6.
const weeksOf = (day) => { const [y, m] = day.split('-').map(Number); return Math.ceil(((dow(monthStart(day)) + 6) % 7 + new Date(Date.UTC(y, m, 0)).getUTCDate()) / 7); };
// The form's choice for a repeat ({ freq, interval }), and back again.
const repeatKind = (r) => (!r ? '' : (r.interval || 1) === 1 ? r.freq : r.freq === 'weekly' && r.interval === 2 ? 'fortnight' : 'custom');
const repeatOf = (f) => {
  const k = f.freq.value;
  if (!k) return null;
  if (k === 'fortnight') return { freq: 'weekly', interval: 2 };
  return k === 'custom' ? { freq: f.unit.value, interval: Number(f.interval.value) || 1 } : { freq: k, interval: 1 };
};
const stamp = (ms) => (ms ? new Date(ms).toLocaleString('en-AU', { dateStyle: 'short', timeStyle: 'short' }) : 'never');
const colorOf = (x) => (x.kind === 'event' ? COLORS[x.color] || COLORS.blue : (KIND[x.kind] || {}).color || '#64748b');

// An item as a small coloured line (month and week views) or a row (agenda).
function chip(x, { day } = {}) {
  const k = KIND[x.kind];
  const allDay = x.all_day || !x.start_time;
  const cont = day && x.day < day;
  const label = `${k && k.icon ? `${k.icon} ` : ''}${esc(x.title)}${cont ? ' (continued)' : ''}`;
  const style = `--c:${colorOf(x)}`;
  if (allDay) return `<button type="button" class="cl-chip all" style="${style}" data-item="${esc(x.id)}">${label}</button>`;
  return `<button type="button" class="cl-chip" style="${style}" data-item="${esc(x.id)}"><i></i><b>${esc(timeLabel(x.start_time))}</b> ${label}</button>`;
}
function row(x) {
  const k = KIND[x.kind];
  const when = x.all_day || !x.start_time ? (x.end > x.day ? `Until ${dayLabel(x.end)}` : 'All day') : `${timeLabel(x.start_time)}${x.end_time ? ` – ${timeLabel(x.end_time)}` : ''}`;
  const sub = [x.place, x.people && x.people.length ? x.people.join(', ') : '', x.sub, x.from ? `from ${x.from}` : '', k && k.app ? `from ${k.app}` : '', x.kind === 'holiday' ? 'Public holiday' : ''].filter(Boolean).join(' · ');
  return `<button type="button" class="cl-row" style="--c:${colorOf(x)}" data-item="${esc(x.id)}"><span class="cl-when">${esc(when)}</span><span class="cl-bar"></span>
    <span class="cl-what"><b>${k && k.icon ? `${k.icon} ` : ''}${esc(x.title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`;
}

// ---------- page ----------
export function mountCalendar(el, { onClose } = {}) {
  if (!document.querySelector('link[href="/assets/calendar.css"]')) document.head.append(h('<link rel="stylesheet" href="/assets/calendar.css">'));
  let alive = true;
  const narrow = () => window.matchMedia('(max-width: 640px)').matches;
  let view = localStorage.getItem('dogear:cal:view') || (narrow() || IN_APP ? 'agenda' : 'month');
  let cursor = todayIso();
  let data = null;
  try { data = JSON.parse(localStorage.getItem('dogear:cal:last') || 'null'); } catch { data = null; }
  let loading = 0;

  el.innerHTML = `${IN_APP ? '' : `<div class="de-pagebar hb-pagebar"><button type="button" class="icon-btn de-menu-btn" data-act="side" aria-label="Show the sidebar">${ICONS.menu}</button><nav class="de-crumbs"><span class="de-crumb">${ICONS.calendar}<span>Calendar</span></span></nav></div>`}
    <div class="cl-page${IN_APP ? ' in-app' : ''}"><div class="cl-bar-top"></div><div class="cl-errors" hidden></div><div class="cl-body"></div></div>`;
  const page = $('.cl-page', el);
  const top = $('.cl-bar-top', page);
  const body = $('.cl-body', page);

  function range() {
    if (view === 'month') { const s = weekStart(monthStart(cursor)); return [s, addDays(s, weeksOf(cursor) * 7 - 1)]; }
    if (view === 'week') { const s = weekStart(cursor); return [s, addDays(s, 6)]; }
    return [cursor, addDays(cursor, 59)];
  }
  async function load() {
    const [from, to] = range();
    const n = ++loading;
    try {
      const r = await api('GET', `/api/v1/calendar?from=${from}&to=${to}`);
      if (!alive || n !== loading) return;
      data = r;
      try { localStorage.setItem('dogear:cal:last', JSON.stringify(r)); } catch { /* full */ }
    } catch (err) {
      if (!alive) return;
      if (!data) { body.innerHTML = `<p class="muted cl-empty">The calendar can't be shown right now: ${esc(err.message || '')}</p>`; return; }
      toast(err.status === 401 ? 'Sign in again to see the calendar' : 'Showing the last copy: the calendar could not be refreshed');
    }
    draw();
  }

  function title() {
    if (view === 'month') return fmt(monthStart(cursor), { month: 'long', year: 'numeric' });
    if (view === 'week') { const s = weekStart(cursor); return `Week of ${fmt(s, { day: 'numeric', month: 'long', year: 'numeric' })}`; }
    return cursor === todayIso() ? 'Coming up' : `From ${fmt(cursor, { day: 'numeric', month: 'long' })}`;
  }
  function drawTop() {
    top.innerHTML = `<h1 class="cl-title">${esc(title())}</h1>
      <div class="cl-tools">
        <button type="button" class="btn small" data-cal="today">Today</button>
        <button type="button" class="icon-btn" data-cal="prev" aria-label="Back">${ICONS.back}</button>
        <button type="button" class="icon-btn" data-cal="next" aria-label="Forward">${ICONS.chevron}</button>
        <div class="cl-seg" role="tablist">${[['month', 'Month'], ['week', 'Week'], ['agenda', 'List']].map(([k, n]) => `<button type="button" role="tab" aria-selected="${view === k}" class="${view === k ? 'on' : ''}" data-view="${k}">${n}</button>`).join('')}</div>
        <button type="button" class="icon-btn" data-cal="settings" aria-label="Calendar settings" title="Calendars, sharing and subscribe link">${ICONS.settings}</button>
        <button type="button" class="btn small primary" data-cal="new">＋ <span class="cl-hide-narrow">New event</span></button>
      </div>`;
  }

  function itemsOn(day) {
    return (data.items || []).filter((x) => x.day <= day && x.end >= day && (x.day === day || x.kind === 'trip' || x.kind === 'event'));
  }

  function draw() {
    if (!alive) return;
    drawTop();
    const errs = $('.cl-errors', page);
    errs.hidden = !(data && data.errors && data.errors.length);
    if (data && data.errors) errs.innerHTML = data.errors.map((e) => `<p class="small">${esc((KIND[e.layer === 'trips' ? 'trip' : e.layer === 'birthdays' ? 'birthday' : 'parcel'] || {}).name || e.layer)} can't be shown right now: ${esc(e.error)}</p>`).join('');
    if (!data) { body.innerHTML = '<p class="muted cl-empty">Loading…</p>'; return; }
    const today = todayIso();
    if (view === 'month') {
      const [from] = range();
      const month = cursor.slice(0, 7);
      let html = `<div class="cl-month">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="cl-dh">${d}</div>`).join('')}`;
      for (let i = 0; i < weeksOf(cursor) * 7; i++) {
        const day = addDays(from, i);
        const list = itemsOn(day);
        const more = list.length > 4 ? list.length - 3 : 0;
        html += `<div class="cl-day${day.slice(0, 7) !== month ? ' out' : ''}${day === today ? ' today' : ''}${dow(day) % 6 === 0 ? ' wkend' : ''}" data-day="${day}">
          <button type="button" class="cl-n" data-open-day="${day}" aria-label="${esc(fmt(day, { weekday: 'long', day: 'numeric', month: 'long' }))}">${Number(day.slice(8))}</button>
          ${(more ? list.slice(0, 3) : list).map((x) => chip(x, { day })).join('')}${more ? `<button type="button" class="cl-more" data-open-day="${day}">${more} more</button>` : ''}</div>`;
      }
      body.innerHTML = `${html}</div>`;
    } else if (view === 'week') {
      const [from] = range();
      let html = '<div class="cl-week">';
      for (let i = 0; i < 7; i++) {
        const day = addDays(from, i);
        const list = itemsOn(day);
        html += `<section class="cl-wday${day === today ? ' today' : ''}" data-day="${day}"><h2><button type="button" data-open-day="${day}">${esc(fmt(day, { weekday: 'short' }))} <b>${Number(day.slice(8))}</b></button></h2>
          <div class="cl-wlist">${list.map((x) => chip(x, { day })).join('') || '<span class="muted small">—</span>'}</div></section>`;
      }
      body.innerHTML = `${html}</div>`;
    } else {
      const [from, to] = range();
      const groups = [];
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const list = (data.items || []).filter((x) => x.day === d || (d === from && x.day < d && x.end >= d && x.kind !== 'term'));
        if (list.length) groups.push(`<section class="cl-agday${d === today ? ' today' : ''}"><h2>${esc(d === today ? `Today · ${fmt(d, { weekday: 'short', day: 'numeric', month: 'short' })}` : dayLabel(d, today))}</h2>${list.map(row).join('')}</section>`);
      }
      body.innerHTML = groups.join('') || '<p class="muted cl-empty">Nothing in the next two months. Tap ＋ to add an event.</p>';
    }
  }

  // ---------- clicks ----------
  page.addEventListener('click', (e) => {
    const cellNarrow = view === 'month' && narrow() && e.target.closest('.cl-day');
    if (cellNarrow) { cursor = cellNarrow.dataset.day; view = 'agenda'; draw(); load(); return; }
    const t = e.target.closest('[data-cal], [data-view], [data-item], [data-open-day]');
    if (!t) {
      const cell = e.target.closest('.cl-day');
      if (cell && data && !narrow()) editEvent(null, { day: cell.dataset.day });
      return;
    }
    if (t.dataset.view) { view = t.dataset.view; localStorage.setItem('dogear:cal:view', view); draw(); load(); return; }
    if (t.dataset.openDay) {
      if (view === 'month' && narrow()) { cursor = t.dataset.openDay; view = 'agenda'; draw(); load(); return; }
      editEvent(null, { day: t.dataset.openDay });
      return;
    }
    if (t.dataset.item) { openItem(t.dataset.item, t); return; }
    const act = t.dataset.cal;
    const step = view === 'month' ? 'month' : view === 'week' ? 7 : 30;
    if (act === 'today') cursor = todayIso();
    if (act === 'prev' || act === 'next') {
      const s = act === 'prev' ? -1 : 1;
      if (step === 'month') { const [y, m] = cursor.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + s, 1)); cursor = d.toISOString().slice(0, 10); } else cursor = addDays(cursor, s * step);
    }
    if (act === 'new') { editEvent(null, { day: view === 'agenda' || cursor < todayIso() ? todayIso() : cursor }); return; }
    if (act === 'settings') { settingsDialog(); return; }
    draw();
    load();
  });

  function openItem(id, anchor) {
    const x = (data.items || []).find((i) => i.id === id);
    if (!x) return;
    if (x.kind === 'event') { editEvent(x); return; }
    const k = KIND[x.kind] || {};
    const when = x.end > x.day ? `${dayLabel(x.day)} to ${dayLabel(x.end)}` : `${fmt(x.day, { weekday: 'long', day: 'numeric', month: 'long' })}${x.start_time ? `, ${timeLabel(x.start_time)}` : ''}`;
    const d = h(`<dialog class="de-dialog cl-info"><form method="dialog"><h2>${k.icon ? `${k.icon} ` : ''}${esc(x.title)}</h2>
      <p>${esc(when)}${x.place ? `<br>${esc(x.place)}` : ''}${x.sub ? `<br>${esc(x.sub)}` : ''}${x.expected ? '<br><small class="muted">The government sets this date each year; this is the usual Friday.</small>' : ''}</p>
      <p class="muted small">${esc(x.kind === 'holiday' ? 'Victorian public holiday' : x.kind === 'term' ? 'Victorian government school term' : `From ${k.app || ''}`)}</p>
      <div class="de-dialog-actions">${x.url ? `<a class="btn" href="${esc(x.url)}" target="_blank" rel="noopener">Open in ${esc(k.app || 'the app')}</a>` : ''}<button class="btn primary" value="ok">Close</button></div></form></dialog>`);
    document.body.append(d);
    d.addEventListener('close', () => d.remove());
    d.showModal();
  }

  // ---------- the event editor ----------
  function calOptions(selected) {
    const cals = (data.calendars || []).filter((c) => c.role === 'editor' || c.role === 'owner');
    return cals.map((c) => `<option value="${esc(c.id)}"${c.id === selected ? ' selected' : ''}>${esc(c.name)}${c.shared ? ` (${esc(c.space_name)})` : ''}</option>`).join('');
  }
  async function editEvent(item, { day } = {}) {
    // The form shows the day that was tapped; a whole-series change moves the series by as much.
    const ev = item ? { ...item, seriesStart: item.start_day, start_day: item.day, end_day: item.end } : null;
    const editable = !ev || ev.editable;
    const cals = (data.calendars || []).filter((c) => c.role === 'editor' || c.role === 'owner');
    if (!editable) { readOnly(ev); return; }
    if (!cals.length) { toast('You can only look at these calendars'); return; }
    const lastCal = localStorage.getItem('dogear:cal:lastcal');
    const calId = ev ? ev.calendar_id : (cals.find((c) => c.id === lastCal) || cals.find((c) => c.shared) || cals[0]).id;
    const start = ev ? ev.start_day : day || todayIso();
    const rep = ev && ev.repeat;
    const owner = data.user && data.user.owner;
    const mine = !ev || ev.created_by === data.user.id;
    const reminders = new Set(ev ? ev.reminders || [] : []);
    const terms = (data.terms || []).filter((t) => t.end >= start).slice(0, 3);
    const d = h(`<dialog class="de-dialog cl-edit"><form method="dialog" autocomplete="off">
      <h2>${ev ? 'Event' : 'New event'}</h2>
      <label class="cl-f"><span>Title</span><input name="title" required maxlength="200" value="${esc(ev ? ev.title : '')}" placeholder="Swimming lessons"></label>
      <label class="cl-f"><span>Calendar</span><select name="calendar_id">${calOptions(calId)}</select></label>
      <div class="cl-f"><span>When</span><div class="cl-when-f">
        <label class="cl-check"><input type="checkbox" name="all_day"${!ev || ev.all_day ? ' checked' : ''}> All day</label>
        <div class="cl-row2"><input type="date" name="start_day" value="${esc(start)}" required><input type="time" name="start_time" value="${esc(ev && ev.start_time || '09:00')}" step="300"></div>
        <div class="cl-row2"><span class="muted small">to</span><input type="date" name="end_day" value="${esc(ev ? ev.end_day : start)}"><input type="time" name="end_time" value="${esc(ev && ev.end_time || '')}" step="300"></div>
      </div></div>
      <div class="cl-f"><span>Repeats</span><div>
        <select name="freq">${[['', "Doesn't repeat"], ['daily', 'Every day'], ['weekly', 'Every week'], ['fortnight', 'Every fortnight'], ['monthly', 'Every month'], ['yearly', 'Every year'], ['custom', 'Custom…']].map(([v, n]) => `<option value="${v}"${v === repeatKind(rep) ? ' selected' : ''}>${n}</option>`).join('')}</select>
        <div class="cl-every" hidden><span>Every</span><input type="number" name="interval" min="1" max="99" inputmode="numeric" value="${rep && rep.interval > 1 ? rep.interval : 3}" aria-label="How many"><select name="unit" aria-label="Days, weeks, months or years">${[['daily', 'days'], ['weekly', 'weeks'], ['monthly', 'months'], ['yearly', 'years']].map(([v, n]) => `<option value="${v}"${v === (rep ? rep.freq : 'weekly') ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
        <div class="cl-days" hidden>${[1, 2, 3, 4, 5, 6, 0].map((n) => `<label><input type="checkbox" name="wd" value="${n}"${rep && rep.days ? (rep.days.includes(n) ? ' checked' : '') : n === dow(start) ? ' checked' : ''}><span>${DAYS[n].slice(0, 2)}</span></label>`).join('')}</div>
        <div class="cl-until" ${rep ? '' : 'hidden'}><select name="ends"><option value="">Forever</option><option value="date"${rep && rep.until ? ' selected' : ''}>Until a date</option><option value="count"${rep && rep.count ? ' selected' : ''}>After a number of times</option>${terms.map((t) => `<option value="term:${t.end}">Until end of Term ${t.term} (${esc(fmt(t.end, { day: 'numeric', month: 'short' }))})</option>`).join('')}</select>
          <input type="date" name="until" value="${esc(rep && rep.until || '')}" hidden><input type="number" name="count" min="1" max="999" inputmode="numeric" value="${rep && rep.count || 10}" aria-label="How many times" hidden></div>
      </div></div>
      <label class="cl-f"><span>Where</span><input name="place" maxlength="200" value="${esc(ev ? ev.place : '')}" placeholder="Optional"></label>
      <label class="cl-f"><span>Who</span><input name="people" maxlength="400" value="${esc(ev ? (ev.people || []).join(', ') : '')}" placeholder="Names, with commas"></label>
      ${owner && mine ? `<div class="cl-f"><span>Remind me</span><div class="cl-rem">${REMIND.map(([m, n]) => `<label><input type="checkbox" name="rem" value="${m}"${reminders.has(m) ? ' checked' : ''}><span>${esc(n)}</span></label>`).join('')}<small class="muted">On your iPhone (Howl) and in browsers with alerts on. All-day events count from 9am.</small></div></div>` : ''}
      <label class="cl-f"><span>Notes</span><textarea name="notes" rows="2" maxlength="4000">${esc(ev ? ev.notes : '')}</textarea></label>
      <div class="de-dialog-actions">${ev ? `<button type="button" class="btn danger" data-del>Delete</button>` : ''}<span class="cl-gap"></span><button type="button" class="btn" data-cancel>Cancel</button><button class="btn primary" value="save">Save</button></div>
    </form></dialog>`);
    document.body.append(d);
    const f = $('form', d);
    const sync = () => {
      const all = f.all_day.checked;
      $$('input[type=time]', f).forEach((i) => { i.hidden = all; });
      const r = repeatOf(f);
      $('.cl-every', f).hidden = f.freq.value !== 'custom';
      $('.cl-days', f).hidden = !r || r.freq !== 'weekly';
      $('.cl-until', f).hidden = !r;
      f.until.hidden = f.ends.value !== 'date';
      f.count.hidden = f.ends.value !== 'count';
      // A hidden number that is out of range would stop the form from saving.
      f.interval.disabled = f.freq.value !== 'custom';
      f.count.disabled = !r || f.ends.value !== 'count';
      if (f.end_day.value < f.start_day.value) f.end_day.value = f.start_day.value;
    };
    f.addEventListener('change', sync);
    sync();
    d.querySelector('[data-cancel]').onclick = () => d.close();
    d.addEventListener('close', () => d.remove());
    if (ev) d.querySelector('[data-del]').onclick = async () => {
      const scope = ev.repeat ? await askScope('Delete') : 'all';
      if (!scope) return;
      if (!ev.repeat && !(await confirmDialog('Delete this event?', ev.title, { ok: 'Delete', danger: true }))) return;
      try {
        await api('DELETE', `/api/v1/calendar/events/${encodeURIComponent(ev.event_id)}${scope !== 'all' ? `?day=${ev.day}&scope=${scope}` : ''}`);
        d.close(); toast('Deleted'); load();
      } catch (err) { toast(err.message || 'Could not delete'); }
    };
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const repeat = repeatOf(f);
      const until = f.ends.value === 'date' ? f.until.value : f.ends.value.startsWith('term:') ? f.ends.value.slice(5) : null;
      const out = {
        calendar_id: f.calendar_id.value, title: f.title.value.trim(), all_day: f.all_day.checked,
        start_day: f.start_day.value, end_day: f.end_day.value || f.start_day.value,
        start_time: f.all_day.checked ? null : f.start_time.value || null, end_time: f.all_day.checked ? null : f.end_time.value || null,
        repeat: repeat && { ...repeat, ...(repeat.freq === 'weekly' ? { days: $$('input[name=wd]:checked', f).map((i) => Number(i.value)) } : {}), ...(until ? { until } : {}), ...(f.ends.value === 'count' ? { count: Number(f.count.value) } : {}) },
        place: f.place.value.trim(), people: f.people.value.split(',').map((s) => s.trim()).filter(Boolean), notes: f.notes.value,
      };
      if (owner && mine) out.reminders = $$('input[name=rem]:checked', f).map((i) => Number(i.value));
      if (!out.title) return;
      try {
        if (!ev) {
          await api('POST', '/api/v1/calendar/events', out);
          localStorage.setItem('dogear:cal:lastcal', out.calendar_id);
        } else {
          let scope = 'all';
          if (ev.repeat) { scope = await askScope('Change'); if (!scope) return; }
          if (scope !== 'all') { out.day = ev.day; out.scope = scope; if (scope === 'one') delete out.repeat; }
          if (scope === 'all' && ev.repeat) {
            const len = dayDiff(out.start_day, out.end_day);
            out.start_day = addDays(ev.seriesStart, dayDiff(ev.day, out.start_day));
            out.end_day = addDays(out.start_day, len);
          }
          await api('PATCH', `/api/v1/calendar/events/${encodeURIComponent(ev.event_id)}`, out);
        }
        d.close();
        load();
      } catch (err) { toast(err.message || 'Could not save'); }
    });
    d.showModal();
    if (!ev) f.title.focus();
  }

  function readOnly(ev) {
    const d = h(`<dialog class="de-dialog cl-info"><form method="dialog"><h2>${esc(ev.title)}</h2>
      <p>${esc(ev.end > ev.day ? `${dayLabel(ev.day)} to ${dayLabel(ev.end)}` : `${fmt(ev.day, { weekday: 'long', day: 'numeric', month: 'long' })}${ev.start_time ? `, ${timeLabel(ev.start_time)}${ev.end_time ? ` – ${timeLabel(ev.end_time)}` : ''}` : ''}`)}</p>
      ${ev.place ? `<p>${esc(ev.place)}</p>` : ''}${ev.people && ev.people.length ? `<p>With ${esc(ev.people.join(', '))}</p>` : ''}${ev.notes ? `<p class="cl-notes">${esc(ev.notes)}</p>` : ''}
      <p class="muted small">${ev.from ? `From ${esc(ev.from)}. Change it there.` : 'You can look at this calendar but not change it.'}</p>
      <div class="de-dialog-actions"><button class="btn primary" value="ok">Close</button></div></form></dialog>`);
    document.body.append(d);
    d.addEventListener('close', () => d.remove());
    d.showModal();
  }

  function askScope(verb) {
    return new Promise((resolve) => {
      const d = h(`<dialog class="de-dialog"><form method="dialog"><h2>${esc(verb)} a repeating event</h2>
        <div class="cl-scope"><button class="btn" value="one">Only this day</button><button class="btn" value="following">This and the ones after</button><button class="btn" value="all">Every one</button></div>
        <div class="de-dialog-actions"><button class="btn" value="">Cancel</button></div></form></dialog>`);
      document.body.append(d);
      d.addEventListener('close', () => { resolve(d.returnValue || null); d.remove(); });
      d.showModal();
    });
  }

  // ---------- settings ----------
  async function settingsDialog() {
    const owner = data.user && data.user.owner;
    const d = h(`<dialog class="de-dialog cl-settings"><form method="dialog"><h2>Calendar settings</h2><div class="cl-set-body"><p class="muted">Loading…</p></div>
      <div class="de-dialog-actions"><button class="btn primary" value="ok">Done</button></div></form></dialog>`);
    document.body.append(d);
    d.addEventListener('close', () => { d.remove(); load(); });
    d.showModal();
    const box = $('.cl-set-body', d);
    let links = []; let settings = data.settings || null; let trips = null; let people = null;
    const loadLinks = async () => { try { links = (await api('GET', '/api/v1/calendar/links')).links; } catch { links = []; } };
    await loadLinks();
    if (owner) {
      try { settings = (await api('GET', '/api/v1/calendar/settings')).settings; } catch { /* keep */ }
      api('GET', '/api/v1/calendar/trips').then((r) => { trips = r.trips; render(); }).catch((err) => { trips = { error: err.message }; render(); });
      api('GET', '/api/v1/calendar/people').then((r) => { people = r; render(); }).catch((err) => { people = { error: err.message }; render(); });
    }
    const prefs = data.prefs || { hidden: [], holidays: true, terms: false };
    const hidden = new Set(prefs.hidden);
    const calSelect = (val) => `<option value="">Just me</option>${(data.calendars || []).filter((c) => c.shared).map((c) => `<option value="${esc(c.id)}"${c.id === val ? ' selected' : ''}>${esc(c.name)} (${esc(c.space_name)})</option>`).join('')}`;
    function render() {
      const cals = data.calendars || [];
      const b = settings && settings.birthdays;
      const t = settings && settings.trips;
      box.innerHTML = `
        <section><h3>Calendars</h3><ul class="cl-cals">${cals.map((c) => `<li><label><input type="checkbox" data-show="${esc(c.id)}"${hidden.has(c.id) ? '' : ' checked'}><span class="cl-sw" style="--c:${COLORS[c.color] || COLORS.blue}"></span><b>${esc(c.name)}</b></label>
          <small class="muted">${c.shared ? `${esc(c.space_name)} · shared` : 'Private · only you'} · ${esc(c.role)}</small>
          ${c.role === 'owner' || c.role === 'editor' ? `<button type="button" class="icon-btn tiny" data-calmenu="${esc(c.id)}" aria-label="Change ${esc(c.name)}">${ICONS.dots}</button>` : ''}</li>`).join('')}</ul>
          <button type="button" class="btn small" data-newcal>＋ New calendar</button>
          <p class="muted small">A calendar in a shared space (such as Family) is seen by that space's people, with their role there. Invite people from the space's Share menu in the sidebar.</p></section>
        <section><h3>From other calendars</h3>${(data.follows || []).length ? `<ul class="cl-cals">${data.follows.map((f) => `<li><label><input type="checkbox" data-show="${esc(f.id)}"${hidden.has(f.id) ? '' : ' checked'}><span class="cl-sw" style="--c:${COLORS[f.color] || COLORS.blue}"></span><b>${esc(f.name)}</b></label>
          <small class="muted">${f.error ? `<span class="cl-bad">${esc(f.error)}</span>${f.read_at ? ` · showing the copy from ${esc(stamp(f.read_at))}` : ''}` : `${f.shared ? `${esc(f.space_name)} · shared` : 'Only you'} · read ${esc(stamp(f.read_at))}`}</small>
          ${f.manage ? `<button type="button" class="icon-btn tiny" data-follow="${esc(f.id)}" aria-label="Change ${esc(f.name)}">${ICONS.dots}</button>` : ''}</li>`).join('')}</ul>` : ''}
          <div class="cl-bring"><button type="button" class="btn small" data-bring="follow">Follow a calendar link</button><button type="button" class="btn small" data-bring="file">Import an .ics file</button></div>
          <p class="muted small">Following keeps up with the other calendar, and you change its events there. Importing copies a file's events in once, and they become yours to change.</p></section>
        <section><h3>Show</h3>
          ${data.layers && data.layers.trips.visible ? `<label class="cl-tog"><input type="checkbox" data-show="layer:trips"${hidden.has('layer:trips') ? '' : ' checked'}> 🧳 Trips from Satchel</label>` : ''}
          ${data.layers && data.layers.birthdays.visible ? `<label class="cl-tog"><input type="checkbox" data-show="layer:birthdays"${hidden.has('layer:birthdays') ? '' : ' checked'}> 🎂 Birthdays from Pedigree</label>` : ''}
          ${owner ? `<label class="cl-tog"><input type="checkbox" data-show="layer:parcels"${hidden.has('layer:parcels') ? '' : ' checked'}> 📦 Parcels on the way (Paws), just you</label>` : ''}
          <label class="cl-tog"><input type="checkbox" data-pref="holidays"${prefs.holidays ? ' checked' : ''}> Victorian public holidays</label>
          <label class="cl-tog"><input type="checkbox" data-pref="terms"${prefs.terms ? ' checked' : ''}> 🏫 Victorian school terms</label></section>
        ${owner && settings ? `<section><h3>Trips from Satchel</h3>
          <label class="cl-tog"><input type="checkbox" data-set="trips.on"${t.on ? ' checked' : ''}> Show trips and flights</label>
          <label class="cl-f"><span>Who sees them</span><select data-set="trips.calendar">${calSelect(t.calendar)}</select></label>
          <label class="cl-tog"><input type="checkbox" data-set="trips.all"${t.all ? ' checked' : ''}> Every trip (untick to choose)</label>
          ${t.all ? '' : `<ul class="cl-pick">${trips == null ? '<li class="muted small">Loading trips…</li>' : trips.error ? `<li class="muted small">${esc(trips.error)}</li>` : trips.map((x) => `<li><label><input type="checkbox" data-trip="${esc(x.id)}"${t.ids.includes(x.id) ? ' checked' : ''}> ${esc(x.name)} <small class="muted">${esc(fmt(x.start, { day: 'numeric', month: 'short', year: 'numeric' }))}</small></label></li>`).join('') || '<li class="muted small">No trips in Satchel.</li>'}</ul>`}
        </section>
        <section><h3>Birthdays from Pedigree</h3>
          <label class="cl-tog"><input type="checkbox" data-set="birthdays.on"${b.on ? ' checked' : ''}> Show birthdays</label>
          <label class="cl-f"><span>Who sees them</span><select data-set="birthdays.calendar">${calSelect(b.calendar)}</select></label>
          <label class="cl-tog"><input type="checkbox" data-set="birthdays.immediate"${b.immediate ? ' checked' : ''}> Immediate family (you, your parents, partner, brothers and sisters, and children in your tree)</label>
          <label class="cl-tog"><input type="checkbox" data-set="birthdays.years"${b.years ? ' checked' : ''}> Others see ages too</label>
          ${people == null ? '<p class="muted small">Loading people…</p>' : people.error ? `<p class="muted small">${esc(people.error)}</p>` : `
            <ul class="cl-pick">${(people.chosen || []).map((p) => `<li><span>${esc(p.name)} <small class="muted">${esc(fmt(`2000-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`, { day: 'numeric', month: 'short' }))}${p.immediate ? ' · immediate family' : ''}</small></span><button type="button" class="linkish small" data-unpick="${esc(p.xref)}" data-imm="${p.immediate ? 1 : 0}">Remove</button></li>`).join('') || '<li class="muted small">Nobody yet. Only living people with a full birth date show.</li>'}</ul>
            ${b.exclude.length ? `<p class="small muted">${b.exclude.length} taken off immediate family · <button type="button" class="linkish small" data-restore>Put them back</button></p>` : ''}
            <div class="cl-find"><input type="search" placeholder="Add someone from your tree" data-find aria-label="Find a person in Pedigree"><ul class="cl-found"></ul></div>`}
        </section>
        <section><h3>Parcels</h3><label class="cl-tog"><input type="checkbox" data-set="parcels.on"${settings.parcels.on ? ' checked' : ''}> Show expected delivery days from Paws (only you see these)</label></section>` : ''}
        <section><h3>Links for other apps</h3>
          <p class="muted small">Show this calendar in Home Assistant, Tesserae, Outlook, or Apple or Google Calendar. Each app gets its own private, read-only link with what you see here, so resetting one leaves the others working. Anyone with a link can read it.</p>
          <ul class="cl-cals">${links.map((l) => `<li><b>${esc(l.name)}</b>
            <small class="muted">Made ${esc(new Date(l.created_at).toLocaleDateString('en-AU'))} · ${l.used_at ? `last read ${esc(new Date(l.used_at).toLocaleString('en-AU', { dateStyle: 'short', timeStyle: 'short' }))}` : 'not used yet'}</small>
            <button type="button" class="btn small" data-feed="reset" data-id="${esc(l.id)}" aria-label="Reset the link for ${esc(l.name)}">Reset</button><button type="button" class="icon-btn tiny" data-feed="menu" data-id="${esc(l.id)}" aria-label="Change the link for ${esc(l.name)}">${ICONS.dots}</button></li>`).join('') || '<li class="muted small">No links yet.</li>'}</ul>
          <button type="button" class="btn small" data-feed="new">＋ New link for an app</button>
          <div class="cl-feed-url" hidden></div></section>`;
    }
    render();
    // The full address is shown only now: Dogear keeps just its hash.
    async function showLink(r) {
      await loadLinks();
      render();
      const out = $('.cl-feed-url', box);
      out.hidden = false;
      out.innerHTML = `<p class="small"><b>Link for ${esc(r.link.name)}</b>. Copy it now: it is shown only once.</p><input readonly value="${esc(r.url)}" aria-label="Link for ${esc(r.link.name)}"><div class="cl-feed-act"><button type="button" class="btn small" data-copy>Copy</button><a class="btn small" href="${esc(r.webcal)}">Open in Calendar</a></div>
        <p class="muted small">On an iPhone: Settings › Calendar › Accounts › Add Account › Other › Add Subscribed Calendar, and paste it. In Google Calendar: Other calendars › ＋ › From URL.</p>`;
      $('[data-copy]', out).onclick = async () => { try { await navigator.clipboard.writeText(r.url); toast('Copied'); } catch { $('input', out).select(); } };
      out.scrollIntoView({ block: 'nearest' });
    }
    const savePrefs = async () => {
      prefs.hidden = [...hidden];
      try { data.prefs = (await api('PUT', '/api/v1/calendar/prefs', prefs)).prefs; } catch (err) { toast(err.message || 'Could not save'); }
    };
    const saveSettings = async (patch) => {
      try { settings = (await api('PUT', '/api/v1/calendar/settings', patch)).settings; render(); } catch (err) { toast(err.message || 'Could not save'); }
    };
    let findT = 0;
    box.addEventListener('input', (e) => {
      if (!e.target.matches('[data-find]')) return;
      clearTimeout(findT);
      const q = e.target.value.trim();
      const out = $('.cl-found', box);
      if (q.length < 2) { out.innerHTML = ''; return; }
      findT = setTimeout(async () => {
        try {
          const r = await api('GET', `/api/v1/calendar/people?q=${encodeURIComponent(q)}`);
          out.innerHTML = (r.people || []).map((p) => `<li><button type="button" class="linkish" data-pick="${esc(p.xref)}">${esc(p.name)}</button> <small class="muted">${p.born ? `born ${p.born}` : ''}</small></li>`).join('') || '<li class="muted small">Nobody living by that name.</li>';
        } catch (err) { out.innerHTML = `<li class="muted small">${esc(err.message || '')}</li>`; }
      }, 300);
    });
    box.addEventListener('change', async (e) => {
      const i = e.target;
      if (i.dataset.show) { if (i.checked) hidden.delete(i.dataset.show); else hidden.add(i.dataset.show); savePrefs(); return; }
      if (i.dataset.pref) { prefs[i.dataset.pref] = i.checked; savePrefs(); return; }
      if (i.dataset.set) {
        const [k, f] = i.dataset.set.split('.');
        saveSettings({ [k]: { [f]: i.type === 'checkbox' ? i.checked : i.value || null } });
        return;
      }
      if (i.dataset.trip) {
        const ids = new Set(settings.trips.ids);
        if (i.checked) ids.add(i.dataset.trip); else ids.delete(i.dataset.trip);
        saveSettings({ trips: { ids: [...ids] } });
      }
    });
    box.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-pick], [data-unpick], [data-restore], [data-newcal], [data-calmenu], [data-feed], [data-bring], [data-follow]');
      if (!t) return;
      e.preventDefault();
      const b = settings && settings.birthdays;
      const refreshPeople = async () => { try { people = await api('GET', '/api/v1/calendar/people'); } catch (err) { people = { error: err.message }; } render(); };
      if (t.dataset.pick) {
        await saveSettings({ birthdays: { include: [...new Set([...b.include, t.dataset.pick])], exclude: b.exclude.filter((x) => x !== t.dataset.pick) } });
        refreshPeople();
      } else if (t.dataset.unpick) {
        const x = t.dataset.unpick;
        await saveSettings({ birthdays: { include: b.include.filter((y) => y !== x), exclude: t.dataset.imm === '1' ? [...new Set([...b.exclude, x])] : b.exclude } });
        refreshPeople();
      } else if (t.matches('[data-restore]')) {
        await saveSettings({ birthdays: { exclude: [] } });
        refreshPeople();
      } else if (t.matches('[data-newcal]')) {
        newCalendar(d, async () => { await load(); render(); });
      } else if (t.dataset.calmenu) {
        const c = (data.calendars || []).find((x) => x.id === t.dataset.calmenu);
        menu(t, [
          { heading: c.name },
          { label: 'Rename', onClick: async () => { const name = await promptName('Rename calendar', c.name); if (name) { await api('PATCH', `/api/v1/calendar/calendars/${c.id}`, { name }); await load(); render(); } } },
          { label: 'Colour', submenu: () => Object.keys(COLORS).map((k) => ({ label: k[0].toUpperCase() + k.slice(1), checked: c.color === k, icon: `<span class="cl-sw" style="--c:${COLORS[k]}"></span>`, onClick: async () => { await api('PATCH', `/api/v1/calendar/calendars/${c.id}`, { color: k }); await load(); render(); } })) },
          c.role === 'owner' ? '-' : null,
          c.role === 'owner' ? { label: 'Delete calendar and its events', danger: true, onClick: async () => {
            if (!(await confirmDialog(`Delete ${c.name}?`, 'Its events are deleted too, for everyone who shares it.', { ok: 'Delete', danger: true }))) return;
            try { await api('DELETE', `/api/v1/calendar/calendars/${c.id}`); await load(); render(); } catch (err) { toast(err.message || 'Could not delete'); }
          } } : null,
        ]);
      } else if (t.dataset.bring === 'follow') {
        followDialog(async () => { await load(); render(); });
      } else if (t.dataset.bring === 'file') {
        pickFile(async () => { await load(); render(); });
      } else if (t.dataset.follow) {
        const f = (data.follows || []).find((x) => x.id === t.dataset.follow);
        const path = `/api/v1/calendar/follows/${f.id}`;
        const act = (fn) => async () => { try { await fn(); } catch (err) { toast(err.message || 'Could not change the calendar'); } await load(); render(); };
        menu(t, [
          { heading: f.name },
          { label: 'Update now', onClick: act(() => api('POST', `${path}/refresh`, {})) },
          { label: 'Rename', onClick: act(async () => { const name = await promptName('Rename calendar', f.name); if (name) await api('PATCH', path, { name }); }) },
          { label: 'Colour', submenu: () => Object.keys(COLORS).map((k) => ({ label: k[0].toUpperCase() + k.slice(1), checked: f.color === k, icon: `<span class="cl-sw" style="--c:${COLORS[k]}"></span>`, onClick: act(() => api('PATCH', path, { color: k })) })) },
          '-',
          { label: 'Stop following', danger: true, onClick: act(async () => { if (await confirmDialog(`Stop following ${f.name}?`, 'Its events leave Dogear. The other calendar is not changed.', { ok: 'Stop following', danger: true })) await api('DELETE', path); }) },
        ]);
      } else if (t.dataset.feed) {
        const l = links.find((x) => x.id === t.dataset.id);
        try {
          if (t.dataset.feed === 'new') {
            const name = await promptName('Which app is this link for?', links.length ? '' : 'Home Assistant');
            if (name) await showLink(await api('POST', '/api/v1/calendar/links', { name }));
          } else if (t.dataset.feed === 'reset') {
            if (await confirmDialog(`Reset the link for ${l.name}?`, `${l.name} stops updating until you give it the new link. Your other links keep working.`, { ok: 'Reset' })) await showLink(await api('POST', `/api/v1/calendar/links/${l.id}/reset`));
          } else {
            const act = (fn) => async () => { try { await fn(); } catch (err) { toast(err.message || 'Could not change the link'); } };
            menu(t, [
              { heading: l.name },
              { label: 'Rename', onClick: act(async () => { const name = await promptName('Rename link', l.name); if (name) { await api('PATCH', `/api/v1/calendar/links/${l.id}`, { name }); await loadLinks(); render(); } }) },
              { label: 'Remove', danger: true, onClick: act(async () => {
                if (!(await confirmDialog(`Remove the link for ${l.name}?`, `${l.name} stops updating. Your other links keep working.`, { ok: 'Remove', danger: true }))) return;
                await api('DELETE', `/api/v1/calendar/links/${l.id}`); await loadLinks(); render();
              }) },
            ]);
          }
        } catch (err) { toast(err.message || 'Could not make a link'); }
      }
    });
  }

  const spaceOptions = (pick) => (data.spaces || []).map((s) => `<option value="${esc(s.id)}"${s.kind === pick ? ' selected' : ''}>${esc(s.kind === 'personal' ? 'Only you' : `Everyone in ${s.name}`)}</option>`).join('');

  // Follow another calendar. The window stays open until the link has been read.
  function followDialog(after) {
    const d = h(`<dialog class="de-dialog cl-follow"><form method="dialog" autocomplete="off"><h2>Follow a calendar link</h2>
      <label class="cl-f"><span>Link</span><input name="url" required maxlength="2000" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://… or webcal://…"></label>
      <label class="cl-f"><span>Name</span><input name="name" maxlength="60" placeholder="The calendar's own name"></label>
      <label class="cl-f"><span>Who sees it</span><select name="space">${spaceOptions('personal')}</select></label>
      <div class="cl-f"><span>Colour</span><div class="cl-colors">${Object.keys(COLORS).map((k) => `<label><input type="radio" name="color" value="${k}"${k === 'teal' ? ' checked' : ''}><span class="cl-sw" style="--c:${COLORS[k]}" title="${k}"></span></label>`).join('')}</div></div>
      <details class="small"><summary>Where to find the link</summary><ul>
        <li><b>Google:</b> on a computer, Settings › the calendar › Integrate calendar › Secret address in iCal format.</li>
        <li><b>Outlook:</b> on the web, Settings › Calendar › Shared calendars › Publish a calendar, then the ICS link.</li>
        <li><b>iCloud:</b> in Calendar, turn on Public Calendar for it, then copy the link.</li></ul></details>
      <p class="muted small">Its events also show in Tesserae and your other apps' links.</p>
      <p class="cl-bad small" role="alert" hidden></p>
      <div class="de-dialog-actions"><button type="button" class="btn" data-cancel>Cancel</button><button class="btn primary" value="yes">Follow</button></div></form></dialog>`);
    document.body.append(d);
    const f = $('form', d); const bad = $('.cl-bad', d); const go = $('.btn.primary', d);
    d.querySelector('[data-cancel]').onclick = () => d.close();
    d.addEventListener('close', () => d.remove());
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      bad.hidden = true; go.disabled = true; go.textContent = 'Reading…';
      try {
        await api('POST', '/api/v1/calendar/follows', { url: f.url.value.trim(), name: f.name.value.trim(), space_id: f.space.value, color: f.color.value });
        d.close();
        after();
      } catch (err) { bad.textContent = err.message || 'Could not follow it'; bad.hidden = false; }
      go.disabled = false; go.textContent = 'Follow';
    });
    d.showModal();
  }

  function pickFile(after) {
    const i = h('<input type="file" accept=".ics,text/calendar" hidden>');
    document.body.append(i);
    i.addEventListener('change', () => { if (i.files[0]) importDialog(i.files[0], after); i.remove(); });
    i.addEventListener('cancel', () => i.remove());
    i.click();
  }

  // Shows what is in the file before anything is added; the result can be undone from there.
  async function importDialog(file, after = () => load()) {
    let cal; let all;
    const today = todayIso();
    try {
      if (file.size > 20e6) throw new Error('That file is too big (over 20 MB)');
      cal = readIcs(await file.text());
      all = importIcs(cal.events, today, 5000);
      if (!all.items.length) throw new Error('There are no events in that file');
    } catch (err) { await confirmDialog("This file can't be imported", err.message || '', { ok: 'OK' }); return; }
    const isPast = (x) => x.end_day < today && (!x.repeat || (x.repeat.until && x.repeat.until < today));
    const past = all.items.filter(isPast).length;
    const cals = (data && data.calendars || []).filter((c) => c.role === 'editor' || c.role === 'owner');
    if (!cals.length) { toast('You can only look at these calendars'); return; }
    const count = (n) => `${n} event${n === 1 ? '' : 's'}`;
    const d = h(`<dialog class="de-dialog cl-import"><form method="dialog"><h2>Import ${esc(cal.name || file.name)}</h2><div class="cl-imp-body">
      <p><b>${count(all.items.length)}</b>, from ${esc(fmt(all.items[0].start_day, { day: 'numeric', month: 'short', year: 'numeric' }))}</p>
      <ul class="cl-imp-list">${all.items.filter((x) => past === all.items.length || !isPast(x)).slice(0, 4).map((x) => `<li><small class="muted">${esc(fmt(x.start_day, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}${x.start_time ? `, ${esc(timeLabel(x.start_time))}` : ''}</small> ${esc(x.title)}${x.repeat ? ' <small class="muted">repeats</small>' : ''}</li>`).join('')}</ul>
      <label class="cl-f"><span>Add to</span><select name="calendar_id">${calOptions(cals[0].id)}</select></label>
      ${past && past < all.items.length ? `<label class="cl-tog"><input type="checkbox" name="past" checked> Include ${count(past)} already over</label>` : ''}
      ${all.spread ? `<p class="muted small">${count(all.spread)} repeat${all.spread === 1 ? 's' : ''} in a way Dogear can't, so the next two years are added as separate events.</p>` : ''}
      ${all.more ? `<p class="cl-bad small">Only ${count(all.items.length)} fit. The oldest ${all.more} are left out.</p>` : ''}
      <p class="muted small">No reminders are set. Importing the same file again adds only what is missing.</p></div>
      <p class="cl-bad small" role="alert" hidden></p>
      <div class="de-dialog-actions"><button type="button" class="btn" data-cancel>Cancel</button><button class="btn primary" value="yes">Import</button></div></form></dialog>`);
    document.body.append(d);
    const f = $('form', d); const bad = $('form > .cl-bad', d); const go = $('.btn.primary', d); const cancel = $('[data-cancel]', d);
    let busy = false; const added = []; let already = 0; let skipped = 0; let to = null;
    d.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
    d.addEventListener('close', () => { d.remove(); if (added.length) after(); });
    cancel.onclick = () => d.close();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      if (to) { d.close(); return; }
      const calendar_id = f.calendar_id.value;
      const list = f.past && !f.past.checked ? all.items.filter((x) => !isPast(x)) : all.items;
      busy = true; bad.hidden = true; go.disabled = cancel.disabled = f.calendar_id.disabled = true;
      already = skipped = 0;
      try {
        for (let i = 0; i < list.length; i += 100) {
          go.textContent = `${Math.round((i / list.length) * 100)}%`;
          const r = await api('POST', '/api/v1/calendar/import', { calendar_id, events: list.slice(i, i + 100), last: i + 100 >= list.length });
          added.push(...r.added); already += r.already; skipped += r.skipped;
        }
        to = calendar_id;
        $('.cl-imp-body', d).innerHTML = `<p><b>Added ${count(added.length)}.</b>${already ? ` ${count(already)} ${already === 1 ? 'was' : 'were'} already there.` : ''}${skipped ? ` ${count(skipped)} could not be read.` : ''}</p>`;
        go.textContent = 'Done';
        cancel.textContent = 'Undo';
        cancel.hidden = !added.length;
        cancel.onclick = async () => {
          cancel.disabled = true;
          try { await api('POST', '/api/v1/calendar/import/undo', { calendar_id, ids: added }); d.close(); toast('Import undone'); } catch (err) { bad.textContent = err.message || 'Could not undo'; bad.hidden = false; cancel.disabled = false; }
        };
      } catch (err) {
        bad.textContent = `${err.message || 'Could not import'}${added.length ? ` ${count(added.length)} went in. Import again to add the rest.` : ''}`;
        bad.hidden = false; go.textContent = 'Import again';
      }
      busy = false; go.disabled = cancel.disabled = false;
      if (!to) f.calendar_id.disabled = false;
    });
    d.showModal();
  }

  // An .ics file dropped on the calendar.
  page.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  page.addEventListener('drop', (e) => { const file = e.dataTransfer.files[0]; if (file) { e.preventDefault(); if (data) importDialog(file); } });

  function promptName(titleText, value = '') {
    return new Promise((resolve) => {
      const d = h(`<dialog class="de-dialog"><form method="dialog"><h2>${esc(titleText)}</h2><label class="field"><input name="v" maxlength="60" autocomplete="off"></label>
        <div class="de-dialog-actions"><button type="button" class="btn" data-cancel>Cancel</button><button class="btn primary" value="yes">Save</button></div></form></dialog>`);
      const i = $('input', d);
      i.value = value;
      document.body.append(d);
      d.querySelector('[data-cancel]').onclick = () => d.close('no');
      d.addEventListener('close', () => { resolve(d.returnValue === 'yes' ? i.value.trim() : null); d.remove(); });
      d.showModal();
      i.select();
    });
  }

  function newCalendar(parent, after) {
    const spaces = data.spaces || [];
    const d = h(`<dialog class="de-dialog"><form method="dialog"><h2>New calendar</h2>
      <label class="cl-f"><span>Name</span><input name="name" required maxlength="60" placeholder="Family"></label>
      <label class="cl-f"><span>Space</span><select name="space">${spaces.map((s) => `<option value="${esc(s.id)}"${s.kind === 'shared' ? ' selected' : ''}>${esc(s.kind === 'personal' ? 'Private (only you)' : `${s.name} (shared)`)}</option>`).join('')}</select></label>
      <div class="cl-f"><span>Colour</span><div class="cl-colors">${Object.keys(COLORS).map((k, i) => `<label><input type="radio" name="color" value="${k}"${i === 0 ? ' checked' : ''}><span class="cl-sw" style="--c:${COLORS[k]}" title="${k}"></span></label>`).join('')}</div></div>
      <p class="muted small">No shared space yet? Make one (such as Family) from the space menu in the sidebar, then invite people to it.</p>
      <div class="de-dialog-actions"><button type="button" class="btn" data-cancel>Cancel</button><button class="btn primary" value="yes">Add</button></div></form></dialog>`);
    document.body.append(d);
    d.querySelector('[data-cancel]').onclick = () => d.close('no');
    d.addEventListener('close', async () => {
      const f = $('form', d);
      if (d.returnValue === 'yes' && f.name.value.trim()) {
        try { await api('POST', '/api/v1/calendar/calendars', { name: f.name.value.trim(), space_id: f.space.value, color: f.color.value }); await after(); } catch (err) { toast(err.message || 'Could not add the calendar'); }
      }
      d.remove();
    });
    d.showModal();
  }

  if (data) draw(); else drawTop();
  load();
  const onFocus = () => { if (document.visibilityState === 'visible') load(); };
  document.addEventListener('visibilitychange', onFocus);
  return () => { alive = false; document.removeEventListener('visibilitychange', onFocus); if (onClose) onClose(); };
}

// ---------- Home card: the next seven days ----------
export function calendarCard(host, { limit = 6 } = {}) {
  if (!document.querySelector('link[href="/assets/calendar.css"]')) document.head.append(h('<link rel="stylesheet" href="/assets/calendar.css">'));
  host.innerHTML = '<p class="muted small">Loading…</p>';
  api('GET', '/api/v1/calendar/week').then((w) => {
    const rows = [];
    for (const d of w.days || []) for (const x of d.items) rows.push({ ...x, on: d.day });
    if (!rows.length) { host.innerHTML = '<p class="muted small">Nothing on this week.</p>'; return; }
    host.innerHTML = `<ul class="cl-card">${rows.slice(0, limit).map((x) => {
      const k = KIND[x.kind];
      const when = x.all_day || !x.start_time ? (x.kind === 'trip' && x.end > x.on ? `until ${dayLabel(x.end, w.today).toLowerCase()}` : '') : timeLabel(x.start_time);
      return `<li><a href="#/calendar" style="--c:${x.kind === 'event' ? COLORS[x.color] || COLORS.blue : (k || {}).color || '#64748b'}"><span class="cl-card-d">${esc(dayLabel(x.on, w.today))}</span><span class="cl-bar"></span><span class="cl-card-t"><b>${k && k.icon ? `${k.icon} ` : ''}${esc(x.title)}</b>${when || x.place ? `<small class="muted">${esc([when, x.place].filter(Boolean).join(' · '))}</small>` : ''}</span></a></li>`;
    }).join('')}</ul>${rows.length > limit ? `<a class="small" href="#/calendar">${rows.length - limit} more this week</a>` : ''}`;
  }).catch((err) => { host.innerHTML = `<p class="muted small">${esc(err && err.status === 401 ? 'Sign in again to see the calendar.' : "The calendar can't be shown right now.")}</p>`; });
}
