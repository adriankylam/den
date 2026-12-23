// Alerts: Howl's screen (alerts.js, shared with Howl) inside Dogear, and the card on Home.
import { esc } from '/share/render.js';
import { $, ICONS, toast, confirmDialog, promptDialog, relTime } from './ui.js';
import { mountAlerts, sanitizeHtml } from './alerts.js';
import { IN_APP, main, closeCurrent, onLeave } from './shell.js';
import { markActive, howlRequest, setAlertBadge } from './sidebar.js';

export function showAlerts(hash) {
  closeCurrent();
  const m = /^\/alerts(?:\/(send|apps|devices|settings))?/.exec(hash) || [];
  // iPhone Alerts tab: just the alerts (Adrian, 18 Dec): no page bar, no Send/Apps/Devices/Settings tabs.
  main.innerHTML = IN_APP ? '<div class="hw-host hw-only"></div>'
    : `<div class="de-pagebar hb-pagebar"><button type="button" class="icon-btn de-menu-btn" data-act="side" aria-label="Show the sidebar">${ICONS.menu}</button><nav class="de-crumbs"><span class="de-crumb">🔔 Alerts</span></nav></div><div class="hw-host"></div>`;
  const view = mountAlerts($('.hw-host', main), {
    request: howlRequest,
    image: (att) => `/api/v1/alerts/i/${att}`,
    logo: (name) => `/api/v1/alerts/logo/${name}`,
    sound: () => null,
    tab: IN_APP ? 'alerts' : m[1] || 'alerts',
    deviceName: IN_APP ? 'iPhone' : 'Dogear',
    confirm: (text) => confirmDialog('Howl', text, { ok: 'OK' }),
    prompt: (text, value) => promptDialog(text, { value }),
    onTab: (t) => history.replaceState(null, '', t === 'alerts' ? '#/alerts' : `#/alerts/${t}`),
    onUnread: (n) => setAlertBadge(n),
  });
  const unswipe = swipeToDelete($('.hw-host', main));
  onLeave(() => { unswipe(); view.close(); });
  markActive();
}
// Swipe an alert left or right to remove it (Adrian, 18 Dec). Uses the alert's own Delete button, so
// alerts.js (Howl's copy) stays untouched; people without delete rights get no swipe.
function swipeToDelete(host) {
  let card = null; let x0 = 0; let y0 = 0; let dx = 0; let dir = null;
  const reset = (c) => { c.style.transition = 'transform .18s ease, opacity .18s ease'; c.style.transform = ''; c.style.opacity = ''; };
  const start = (e) => {
    const t = e.touches[0];
    const c = e.target.closest('.hw-alert');
    if (!c || !c.querySelector('[data-act="del"]') || e.target.closest('a, button, input, textarea') || t.clientX < 24 || t.clientX > window.innerWidth - 16) { card = null; return; }
    card = c; x0 = t.clientX; y0 = t.clientY; dx = 0; dir = null; card.style.transition = 'none';
  };
  const move = (e) => {
    if (!card) return;
    const t = e.touches[0]; const mx = t.clientX - x0; const my = t.clientY - y0;
    if (!dir) { if (Math.abs(mx) < 8 && Math.abs(my) < 8) return; dir = Math.abs(mx) > Math.abs(my) ? 'x' : 'y'; }
    if (dir !== 'x') { card = null; return; }
    e.preventDefault();
    dx = mx;
    card.style.transform = `translateX(${dx}px)`; card.style.opacity = String(Math.max(0.3, 1 - Math.abs(dx) / (card.offsetWidth || 300)));
  };
  const end = () => {
    if (!card) return;
    const c = card; card = null;
    if (dir === 'x' && Math.abs(dx) > Math.min(120, (c.offsetWidth || 300) * 0.35)) {
      c.style.transition = 'transform .16s ease-out, opacity .16s ease-out'; c.style.transform = `translateX(${dx < 0 ? '-' : ''}110%)`; c.style.opacity = '0';
      setTimeout(() => { const del = c.querySelector('[data-act="del"]'); if (del) del.click(); setTimeout(() => { if (c.isConnected) reset(c); }, 1500); }, 160);
    } else reset(c);
  };
  host.addEventListener('touchstart', start, { passive: true });
  host.addEventListener('touchmove', move, { passive: false });
  host.addEventListener('touchend', end);
  host.addEventListener('touchcancel', end);
  return () => {
    host.removeEventListener('touchstart', start); host.removeEventListener('touchmove', move);
    host.removeEventListener('touchend', end); host.removeEventListener('touchcancel', end);
  };
}

// The Home tab's Alerts card: emergencies waiting for an answer, then the latest few.
export function alertsCard(host) {
  host.innerHTML = '<p class="muted small">Loading…</p>';
  howlRequest('GET', '/messages?limit=4').then((r) => {
    const list = r.messages || [];
    if (!list.length) { host.innerHTML = '<p class="muted small">No alerts yet.</p>'; return; }
    host.innerHTML = `<ul class="hb-list hw-home">${list.map((x) => {
      const pending = x.priority === 2 && !x.acked_at && !x.cancelled && x.expire_at > Date.now();
      const text = x.html ? sanitizeHtml(x.message) : esc(x.message);
      return `<li class="${pending ? 'hw-home-pending' : ''}${x.priority === 1 ? ' hw-home-high' : ''}"><a href="#/alerts"><span class="hw-home-t"><b>${esc(x.title || (x.app && x.app.name) || 'Howl')}</b> <small class="muted">${relTime(x.ts)}</small></span><span class="hw-home-m small">${text}</span></a>${pending ? `<button type="button" class="btn small primary" data-howl-ack="${x.id}">Acknowledge</button>` : ''}</li>`;
    }).join('')}</ul>`;
  }).catch((err) => { host.innerHTML = `<p class="muted small">${esc(err && err.code === 'not_set_up' ? 'Howl is not connected yet.' : 'Alerts can\'t be shown right now.')}</p>`; });
  host.onclick = async (e) => {
    const b = e.target.closest('[data-howl-ack]');
    if (!b) return;
    b.disabled = true;
    try { await howlRequest('POST', `/messages/${b.dataset.howlAck}/ack`, { device: IN_APP ? 'iPhone' : 'Dogear' }); toast('Acknowledged'); alertsCard(host); } catch (err) { b.disabled = false; toast(err.message || 'Could not acknowledge'); }
  };
}
