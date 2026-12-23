// Home's Ask bar: the web homepage's quick answers (same engine, copied into assets/ask/).
import { esc } from '/share/render.js';
import { api } from './store.js';
import { $, toast } from './ui.js';

const ASK_FILES = ['places.946d097c', 'time.d6f73cb1', 'money.3f44ba77', 'calc.12defb53', 'extras.f2b73004', 'core.c319dc06'];
let askLoad = null;
function loadAskEngine() {
  if (window.PointerCore) return Promise.resolve();
  if (!askLoad) {
    askLoad = ASK_FILES.reduce((p, f) => p.then(() => new Promise((ok, no) => {
      const sc = document.createElement('script'); sc.src = `/assets/ask/${f}.js`; sc.onload = ok; sc.onerror = no; document.head.append(sc);
    })), Promise.resolve()).catch((e) => { askLoad = null; throw e; });
  }
  return askLoad;
}
const ASK_HINT = 'Ask: 3pm london, 100 usd, next holiday…';
const ASK_TRY = ['100 usd to aud', '3pm melbourne in london', 'tip 15% on 86.40 split 3', "5'11 in cm", 'next holiday', 'weather'];
const ASK_KEY = 'dogear:ask';
const askFeeds = { rates: undefined, holidays: new Map() };

export function askBar(getHome) {
  const el = document.createElement('form');
  el.className = 'ask'; el.setAttribute('role', 'search');
  el.innerHTML = `<span class="ask-i" aria-hidden="true">⌕</span><input type="search" class="ask-q" placeholder="${esc(ASK_HINT)}" aria-label="Quick answer" autocomplete="off" spellcheck="false" autocapitalize="off" enterkeyhint="done"><div class="ask-pop" role="status" aria-live="polite" hidden></div>`;
  const input = $('.ask-q', el);
  const pop = $('.ask-pop', el);
  let idleText = '';
  let current = null;
  const recent = () => { try { const r = JSON.parse(localStorage.getItem(ASK_KEY)); return Array.isArray(r) ? r.filter((x) => typeof x === 'string').slice(0, 6) : []; } catch { return []; } };
  const chips = (label, list) => `<p class="ask-try small"><span class="muted">${esc(label)}</span>${list.map((q) => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</p>`;
  const ctx = () => {
    const P = window.PointerPlaces;
    const home = getHome();
    const w = home && home.weather;
    if (askFeeds.rates === undefined) {
      askFeeds.rates = null;
      api('GET', '/api/v1/hub/rates').then((r) => { askFeeds.rates = r; run(); }, () => { askFeeds.rates = false; });
    }
    return {
      now: Date.now(), home: P.lookup('Melbourne'), cities: [], h12: true, currency: 'AUD', currencies: [],
      rates: askFeeds.rates ? { ...askFeeds.rates, fetched: Date.now() } : null,
      holidays: (cc, year) => {
        const k = `${cc}:${year}`;
        if (!askFeeds.holidays.has(k)) {
          askFeeds.holidays.set(k, null);
          api('GET', `/api/v1/hub/holidays/${cc}/${year}`).then((r) => { askFeeds.holidays.set(k, r.holidays || []); run(); }, () => askFeeds.holidays.delete(k));
        }
        return askFeeds.holidays.get(k);
      },
      trains: () => ({ error: 'unavailable', message: 'Train times are on the web homepage.' }),
      weather: () => (!w ? null : w.error || !w.now ? { error: 'unavailable', message: "Weather isn't available." } : {
        place: w.place, now: { temp: w.now.temp, text: w.now.text || '', feels: w.now.feels, wind_kmh: w.now.wind },
        today: { min: w.today && w.today.min, max: w.today && w.today.max, rain_chance: w.today && w.today.rain },
      }),
    };
  };
  function run() {
    const text = input.value.trim();
    if (document.activeElement !== input && !text) { pop.hidden = true; return; }
    if (!window.PointerCore) { pop.innerHTML = '<p class="muted small">Loading quick answers…</p>'; pop.hidden = false; loadAskEngine().then(run, () => { pop.innerHTML = '<p class="muted small">Quick answers didn\'t load.</p>'; }); return; }
    pop.hidden = false;
    if (!text) { current = null; const r = recent(); pop.innerHTML = chips('Try', ASK_TRY) + (r.length ? chips('Recent', r) : ''); return; }
    const res = window.PointerCore.run(text, ctx());
    current = res.best;
    if (!current) { pop.innerHTML = `<p class="muted small">No answer for that yet.</p>${chips('Try', ASK_TRY)}`; return; }
    pop.innerHTML = `<div class="ask-a"><div class="ask-main"><p class="ask-big">${esc(current.main)}</p>${current.sub ? `<p class="muted small">${esc(current.sub)}</p>` : ''}</div>${current.copy ? '<button type="button" class="btn small" data-act="ask-copy">Copy</button>' : ''}</div>${(current.lines || []).length ? `<ul class="ask-lines small">${current.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}`;
  }
  function remember() {
    const q = input.value.trim();
    if (!q || !current) return;
    try { localStorage.setItem(ASK_KEY, JSON.stringify([q, ...recent().filter((x) => x !== q)].slice(0, 6))); } catch { /* private mode */ }
  }
  function copy() {
    if (!current || !current.copy) return;
    remember();
    navigator.clipboard.writeText(current.copy).then(() => toast('Copied'), () => toast(current.copy));
  }
  input.addEventListener('focus', () => { input.placeholder = ASK_HINT; run(); });
  input.addEventListener('blur', () => { input.placeholder = idleText || ASK_HINT; setTimeout(() => { if (document.activeElement !== input && !input.value.trim()) pop.hidden = true; }, 150); remember(); });
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { input.value = ''; input.blur(); pop.hidden = true; } });
  el.addEventListener('submit', (e) => { e.preventDefault(); copy(); });
  pop.addEventListener('mousedown', (e) => e.preventDefault());
  pop.addEventListener('click', (e) => {
    const c = e.target.closest('[data-q]');
    if (c) { input.value = c.dataset.q; input.focus(); run(); return; }
    if (e.target.closest('[data-act="ask-copy"]')) copy();
  });
  return {
    el,
    idle(text) { idleText = text || ''; if (document.activeElement !== input) input.placeholder = idleText || ASK_HINT; },
    destroy() { pop.hidden = true; },
  };
}
