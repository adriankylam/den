// Small parts Home, Feeds and Shopping share: icons, the page bar, error boxes and per-device settings.
import { esc } from '/share/render.js';
import { toast, ICONS } from './ui.js';

export const PHONE = () => window.matchMedia('(max-width: 800px)').matches;

export const pref = (k, d) => { try { const v = localStorage.getItem(`dogear:fd:${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } };
export const setPref = (k, v) => { try { localStorage.setItem(`dogear:fd:${k}`, JSON.stringify(v)); } catch { /* private mode */ } };
export const fail = (err) => toast(err && err.message ? err.message : 'Something went wrong');
export const errorBox = (err, what) => `<div class="hb-error"><p><b>${esc(what)} can't be shown right now.</b></p><p class="muted small">${esc(err && err.message ? err.message : String(err || ''))}</p>${err && err.code === 'not_set_up' ? '' : '<p><button type="button" class="btn small" data-act="hb-retry">Try again</button></p>'}</div>`;
export const pageBar = (title) => `<div class="de-pagebar hb-pagebar"><button type="button" class="icon-btn de-menu-btn" data-act="side" aria-label="Show the sidebar">${ICONS.menu}</button><nav class="de-crumbs"><span class="de-crumb">${title}</span></nav></div>`;

// iPhone app (owner): Feeds has its own Home circle instead of the floating one, which covered
// the top of the scroll bar. Shown only by app builds that hide the floating button (fabFeeds).
export const homeCirc = () => (document.documentElement.dataset.fabFeeds === '1' || document.documentElement.dataset.homeInline === '1'
  ? `<button type="button" class="fd-circ fd-home" data-act="fd-home" aria-label="Home">${ICON.home}</button>` : '');
export const ICON = {
  feeds: '<svg viewBox="0 0 24 24"><path d="M5 5a14 14 0 0 1 14 14M5 10.5a8.5 8.5 0 0 1 8.5 8.5"/><circle cx="6" cy="18" r="1.4"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/></svg>',
  cart: '<svg viewBox="0 0 24 24"><path d="M3.5 4.5h2l2.2 10.5h10l2-7.5H6.6"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="16.5" cy="19" r="1.4"/></svg>',
  unread: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.5"/></svg>',
  read: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.5" fill="none"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  text: '<svg viewBox="0 0 24 24"><path d="M4 18 9 6l5 12M5.8 14h6.4M15 18l3-7 3 7M15.8 16h4.4"/></svg>',
  checkAll: '<svg viewBox="0 0 24 24"><path d="m3 12.5 4 4L15 8.5M10.5 16.5l1 1L21 8"/></svg>',
  check: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="m8.3 12.2 2.6 2.6 4.9-5.2"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="m14.5 5.5-6.5 6.5 6.5 6.5"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M4 11.5 12 5l8 6.5M6.5 10v9h11v-9"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg>',
  dot: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5.5" fill="currentColor" stroke="none"/></svg>',
  ring: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6.5"/></svg>',
  tick: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  lines: '<svg viewBox="0 0 24 24"><path d="M4.5 8h15M4.5 12h15M4.5 16h15"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="m12 3.8 2.5 5.2 5.6.7-4.1 3.9 1 5.6-5-2.7-5 2.7 1-5.6-4.1-3.9 5.6-.7z"/></svg>',
  page: '<svg viewBox="0 0 24 24"><rect x="6" y="3.5" width="12" height="17" rx="2"/><path d="M9 8h6M9 11.5h6M9 15h4"/></svg>',
  sort: '<svg viewBox="0 0 24 24"><path d="M8 5v14M4.5 15.5 8 19l3.5-3.5M16 19V5M12.5 8.5 16 5l3.5 3.5"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 3.5v11M8 7l4-3.5L16 7M7 10.5H6a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 6 20.5h12a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5h-1"/></svg>',
};
export { ICON as HUB_ICONS };
