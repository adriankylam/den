// Swipe right from the left edge = back, on every screen (phones and the iPhone app), like iOS.
// The screen follows the finger; let go past about a quarter of the width and it goes back.
//
// What "back" means, first match wins:
//  1. an open dialog (a task, a menu sheet): it closes;
//  2. a screen's own back control, marked data-back (Shopping's "All lists"): it's pressed;
//  3. the screen you came from (a small stack of the screens opened since the last tab or
//     sidebar switch);
//  4. on the website only, the screen above this one (a page's parent page, a task list's
//     My tasks); the iPhone app's own navigation handles that part.
// Feeds has its own swipe-back (article -> list -> feeds) and is left alone here.

const EDGE = 28; // px from the left edge where a swipe means back
const IN_APP = document.documentElement.dataset.shell === 'ios';
const MAX = 50;

let stack = [];
let fresh = true;
let parentOf = () => null;
const here = () => location.hash || '#/';

// The iPhone app's Notes tab is a native navigation stack: its own edge swipe pops back to
// the page list. While the web view has a screen to go back to, that native swipe is turned
// off so this one goes back a page first.
function tellApp() {
  if (!IN_APP) return;
  try { window.webkit.messageHandlers.dogear.postMessage({ type: 'nav', back: stack.length > 1 }); } catch { /* not in the app */ }
}

// Called by the router after each screen is drawn.
export function noteRoute() {
  const h = here();
  if (fresh) { stack = [h]; fresh = false; tellApp(); return; }
  if (stack[stack.length - 1] === h) { tellApp(); return; } // also after a swipe back popped it
  if (stack[stack.length - 2] === h) stack.pop(); // went back (a back link, the browser's back)
  else { stack.push(h); if (stack.length > MAX) stack.shift(); }
  tellApp();
}

// A tab or sidebar switch starts a new stack. The app calls this before it sets a tab's screen.
export function startFresh(hash) {
  fresh = true;
  if (hash && here() === hash) { stack = [hash]; fresh = false; tellApp(); }
}

function backTarget() {
  const dlg = [...document.querySelectorAll('dialog[open]')].pop();
  if (dlg) return { kind: 'dialog', el: dlg };
  const main = document.getElementById('main');
  const btn = main && [...main.querySelectorAll('[data-back]')].find((b) => b.offsetParent);
  if (btn) return { kind: 'button', el: btn };
  if (stack.length > 1 && stack[stack.length - 1] === here()) return { kind: 'hash', hash: stack[stack.length - 2] };
  if (!IN_APP) { const up = parentOf(here()); if (up && up !== here()) return { kind: 'hash', hash: up, up: true }; }
  return null;
}

function goBack(t) {
  if (t.kind === 'dialog') { t.el.close(); return; }
  if (t.kind === 'button') { t.el.click(); return; }
  if (!t.up) stack.pop(); // the route that follows sees the hash already on top
  location.hash = t.hash;
}

// Starting inside something scrolled sideways (a wide table, a board): that's a scroll.
function scrolledSideways(node) {
  for (let n = node; n && n !== document.body; n = n.parentElement) {
    if (n.scrollLeft > 0 && n.scrollWidth > n.clientWidth) return true;
  }
  return false;
}

export function initSwipeBack({ parent } = {}) {
  if (parent) parentOf = parent;
  // The sidebar is like a tab bar: picking something there starts a new stack.
  document.getElementById('side')?.addEventListener('click', (e) => { if (e.target.closest('a[href^="#"]')) fresh = true; }, true);
  window.dogearNav = { fresh: startFresh };

  let sw = null;
  document.addEventListener('touchstart', (e) => {
    sw = null;
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    if (t.clientX > EDGE || /^#\/feeds(\/|$)/.test(here())) return;
    if (document.getElementById('app')?.classList.contains('side-open')) return;
    if (scrolledSideways(e.target)) return;
    const target = backTarget();
    if (!target) return;
    const pane = target.kind === 'dialog' ? target.el : document.getElementById('main');
    if (!pane) return;
    sw = { x: t.clientX, y: t.clientY, dx: 0, on: false, pane, target };
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!sw) return;
    const t = e.touches[0];
    const dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    if (!sw.on) {
      if (Math.abs(dy) > 14 && Math.abs(dy) > dx) { sw = null; return; }
      if (dx <= 10) return;
      sw.on = true;
      sw.pane.style.transition = 'none';
      sw.pane.style.willChange = 'transform';
    }
    sw.dx = Math.max(0, dx);
    sw.pane.style.transform = `translateX(${sw.dx}px)`;
  }, { passive: true });

  const end = (e) => {
    if (!sw) return;
    const { pane, dx, on, target } = sw; sw = null;
    if (!on) return;
    const go = e.type === 'touchend' && dx > Math.min(110, window.innerWidth * 0.28);
    pane.style.transition = 'transform .16s ease-out';
    if (!go) { pane.style.transform = ''; setTimeout(() => { pane.style.transition = ''; pane.style.willChange = ''; }, 170); return; }
    pane.style.transform = `translateX(${window.innerWidth}px)`;
    setTimeout(() => {
      goBack(target);
      // The next screen comes in place, with no slide back.
      requestAnimationFrame(() => { pane.style.transition = 'none'; pane.style.transform = ''; pane.style.willChange = ''; requestAnimationFrame(() => { pane.style.transition = ''; }); });
    }, 150);
  };
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', end);
}
