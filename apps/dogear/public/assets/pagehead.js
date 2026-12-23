// The top of an open page: where it is, its cover, icon, star and share button.
import { esc } from '/share/render.js';
import { store } from './store.js';
import { $ } from './ui.js';
import { main } from './shell.js';
import { titleOf, iconOf } from './pages.js';

export function renderCrumbs(p) {
  const crumbs = $('.de-crumbs', main);
  if (!crumbs) return;
  const chain = [...store.ancestors(p.id), p];
  crumbs.innerHTML = chain.map((x, i) => `${i ? '<span class="de-crumb-sep">/</span>' : ''}<a href="#/p/${x.id}" class="de-crumb${i === chain.length - 1 ? ' current' : ''}"><span>${esc(iconOf(x))}</span> <span>${esc(titleOf(x))}</span></a>`).join('');
}

export function renderHead(p) {
  const cover = $('.de-cover', main);
  const iconBtn = $('.de-icon', main);
  if (!cover) return;
  cover.hidden = !p.cover;
  cover.dataset.cover = p.cover || '';
  cover.innerHTML = p.cover ? `<button type="button" class="btn small de-cover-change" data-act="cover">Change cover</button>` : '';
  iconBtn.hidden = !p.icon;
  iconBtn.textContent = p.icon || '';
  $('[data-act="icon"].btn', main).hidden = !!p.icon;
  $('[data-act="cover"].btn', main).hidden = !!p.cover;
  const fav = $('[data-act="fav"]', main);
  if (fav) fav.setAttribute('aria-pressed', String(!!p.fav));
  const share = $('[data-act="share"]', main);
  if (share) share.classList.toggle('on', !!(p.share_key || p.edit_key));
  document.title = `${p.icon ? `${p.icon} ` : ''}${titleOf(p)} · Dogear`;
}
