// What every screen of Dogear shares: the page areas, going to an address, which page is open and
// what to do when it closes, and the settings kept on this device.
import { store } from './store.js';
import { $ } from './ui.js';

// Inside the iPhone or iPad app (it sets data-shell before the page loads).
export const IN_APP = document.documentElement.dataset.shell === 'ios';

export const app = $('#app');
export const side = $('#side');
export const main = $('#main');
export const status = $('#status');
export let current = null; // the open page: { id, editor, db, conflict }
export function setCurrent(c) { current = c; }

export const settings = Object.assign({ wide: false, font: 'sans', small: false, offline: IN_APP }, JSON.parse(localStorage.getItem('dogear:settings') || '{}'));
function applySettings() {
  document.documentElement.dataset.font = settings.font;
  document.documentElement.classList.toggle('de-wide', !!settings.wide);
  document.documentElement.classList.toggle('de-small', !!settings.small);
}
export function saveSettings() { localStorage.setItem('dogear:settings', JSON.stringify(settings)); applySettings(); store.keepAll = !!settings.offline; if (store.keepAll) store.keepOffline(); }
store.keepAll = !!settings.offline;
applySettings();

export const openSet = new Set(JSON.parse(localStorage.getItem('dogear:open') || '[]'));
export const saveOpen = () => localStorage.setItem('dogear:open', JSON.stringify([...openSet].slice(-500)));
export const recent = JSON.parse(localStorage.getItem('dogear:recent') || '[]');
export function addRecent(id) {
  const i = recent.indexOf(id);
  if (i >= 0) recent.splice(i, 1);
  recent.unshift(id);
  recent.length = Math.min(recent.length, 20);
  localStorage.setItem('dogear:recent', JSON.stringify(recent));
}

// Shows an address; app.js sets the router.
let router = () => {};
export function onRoute(fn) { router = fn; }
export function go(path) { if (location.hash !== `#${path}`) location.hash = path; else router(); }
export function openPage(id, o = {}) { pendingFocusTitle = !!o.focusTitle; go(`/p/${id}`); }
export let pendingFocusTitle = false;
export function titleFocused() { pendingFocusTitle = false; }

export function closeCurrent() {
  if (closeTasks) { closeTasks(); closeTasks = null; }
  if (!current) return;
  if (current.editor) current.editor.destroy();
  if (current.db) current.db.destroy();
  current = null;
}

// What to run when the screen being shown is left (Tasks, Home, Feeds, Alerts...).
let closeTasks = null;
export function onLeave(fn) { closeTasks = fn; }

export function openSide() { app.classList.add('side-open'); $('#scrim').hidden = false; }
export function closeSide() { app.classList.remove('side-open'); $('#scrim').hidden = true; }
$('#scrim').addEventListener('click', closeSide);
