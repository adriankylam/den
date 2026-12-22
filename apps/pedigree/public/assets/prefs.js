// Display choices: what you picked in My account, else your tree's defaults (Tree settings),
// else Pedigree's own. The allowed values are checked on the server (src/privacy.js DISPLAY).
import { state } from './store.js';
import { setDateStyle } from './gedcom.js';

export const DISPLAY_DEFAULTS = {
  dateFormat: 'long', nameOrder: 'given', surnameCaps: false, showAges: true, relEvents: true, histEvents: false,
  chartPhotos: true, startPage: 'tree', density: 'comfortable', treeAncestors: 3, treeDescendants: 2,
};

export const DISPLAY_CHOICES = {
  dateFormat: [['long', '3 March 1880'], ['short', '3 Mar 1880'], ['us', 'March 3, 1880'], ['numeric', '03/03/1880'], ['iso', '1880-03-03']],
  nameOrder: [['given', 'Given names first (Mary Ellen Hartley)'], ['surname', 'Surname first (Hartley, Mary Ellen)']],
  startPage: [['tree', 'The tree'], ['dashboard', 'Dashboard'], ['me', 'My own page in the tree'], ['people', 'People list']],
  density: [['comfortable', 'Comfortable'], ['compact', 'Compact (more on screen)']],
  treeAncestors: [1, 2, 3, 4, 5, 6].map((n) => [n, `${n} generation${n > 1 ? 's' : ''} up`]),
  treeDescendants: [1, 2, 3, 4, 5, 6].map((n) => [n, `${n} generation${n > 1 ? 's' : ''} down`]),
};

export const mine = () => (state.me && state.me.prefs && state.me.prefs.display) || {};
export const treeDefaults = () => (state.info && state.info.settings && state.info.settings.display) || {};

export function pref(k) {
  const u = mine(); const t = treeDefaults();
  return u[k] ?? t[k] ?? DISPLAY_DEFAULTS[k];
}

// Called after signing in and whenever the tree or the choices change.
export function applyPrefs() {
  setDateStyle(pref('dateFormat'));
  document.documentElement.dataset.density = pref('density');
}
