// Spaces (private, plus shared ones such as Family): the space menu, people and invites.
import { esc } from '/share/render.js';
import { store } from './store.js';
import { $, h, menu, ICONS, toast, confirmDialog, promptDialog, emojiPicker } from './ui.js';
import { go } from './shell.js';

function spaceLabel(s) { return `${s.icon || (s.kind === 'personal' ? '🔒' : '👥')} ${s.kind === 'personal' ? 'Private' : s.name}`; }

export function spaceSwitch() {
  const cur = store.spaceInfo(store.space);
  if (!cur) return '';
  return `<button type="button" class="de-space-btn" data-act="space" aria-haspopup="menu" title="Switch space">
    <span class="de-space-name">${esc(spaceLabel(cur))}</span>${ICONS.chevron}</button>`;
}

export function spaceMenu(anchor) {
  const cur = store.spaceInfo(store.space);
  menu(anchor, [
    { heading: 'Spaces' },
    ...store.spaces.map((sp) => ({ label: spaceLabel(sp), checked: sp.id === store.space, onClick: () => { store.setSpace(sp.id); go('/'); } })),
    '-',
    cur && cur.kind !== 'personal' ? { label: cur.role === 'owner' ? 'People and sharing…' : 'People…', icon: '👥', onClick: () => peopleDialog(cur) } : null,
    { label: 'New shared space…', icon: ICONS.plus, onClick: newSpace },
    cur && cur.kind !== 'personal' && cur.role === 'owner' ? { label: 'Rename this space…', icon: '✎', onClick: () => renameSpace(cur) } : null,
    cur && cur.kind !== 'personal' && cur.role === 'owner' ? { label: 'Change its icon…', icon: '🙂', onClick: () => emojiPicker(anchor, (em) => store.updateSpace(cur.id, { icon: em }).catch((err) => toast(err.message))) } : null,
    cur && cur.kind !== 'personal' && cur.role !== 'owner' ? { label: 'Leave this space…', icon: '↩', danger: true, onClick: () => leaveSpace(cur) } : null,
    cur && cur.kind !== 'personal' && cur.role === 'owner' ? { label: 'Delete this space…', icon: ICONS.trash, danger: true, onClick: () => deleteSpace(cur) } : null,
  ]);
}

async function newSpace() {
  const name = await promptDialog('New shared space', { placeholder: 'e.g. Family', ok: 'Create', label: 'Name' });
  if (!name || !name.trim()) return;
  try {
    const sp = await store.createSpace(name.trim());
    toast(`Made "${sp.name}". Pages you add here stay in this space.`);
    go('/');
  } catch (err) { toast(err.code === 'signin' ? 'Sign in again first' : `Not made: ${err.message}`); }
}

async function renameSpace(sp) {
  const name = await promptDialog('Rename space', { value: sp.name, label: 'Name' });
  if (!name || !name.trim()) return;
  try { await store.updateSpace(sp.id, { name: name.trim() }); } catch (err) { toast(`Not renamed: ${err.message}`); }
}

async function deleteSpace(sp) {
  if (!(await confirmDialog(`Delete "${sp.name}"?`, 'Only an empty space can be deleted. Move its pages and task projects to another space first. Pages in its trash are deleted for good.', { ok: 'Delete', danger: true }))) return;
  try { await store.deleteSpace(sp.id); toast('Space deleted'); go('/'); }
  catch (err) { toast(err.code === 'not_empty' ? 'Move or delete its pages, projects and tasks first' : `Not deleted: ${err.message}`); }
}

const ROLE_INFO = { viewer: 'Can view', editor: 'Can edit', owner: 'Owner (can edit and share)' };
const roleSelect = (name, value) => `<select name="${name}">${Object.entries(ROLE_INFO).map(([r, t]) => `<option value="${r}"${r === value ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;

// Who is in a shared space; owners invite people, change roles and remove people here.
async function peopleDialog(sp) {
  const d = h(`<dialog class="de-dialog de-people"><form method="dialog"><h2>People in ${esc(sp.name)}</h2>
    <div class="de-people-list muted">Loading…</div>
    <div class="de-people-invite" hidden>
      <h3>Invite someone</h3>
      <div class="de-people-row"><label class="field">Email<input name="email" type="email" autocomplete="off" placeholder="name@example.com"></label>
      <label class="field">Name (optional)<input name="name" autocomplete="off"></label>
      <label class="field">Access${roleSelect('role', 'editor')}</label></div>
      <p class="muted small">They sign in to Dogear with that email, once it is also allowed in Cloudflare Access. Each person keeps their own private pages; only this space is shared.</p>
      <p><button type="button" class="btn primary" data-invite>Invite</button></p>
      <div class="de-invite-note" hidden></div>
    </div>
    <div class="de-dialog-actions"><button class="btn" value="done">Done</button></div></form></dialog>`);
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.showModal();
  const list = $('.de-people-list', d);
  const render = async () => {
    let data;
    try { data = await store.members(sp.id); } catch (err) { list.textContent = err.code === 'offline' ? 'People can be seen when you are online.' : `Could not load people: ${err.message}`; return; }
    if (!data.available) { list.textContent = 'Sharing with other people is not set up for this Dogear yet.'; return; }
    $('.de-people-invite', d).hidden = !data.canManage;
    list.classList.remove('muted');
    const ownerLine = `<li><span><b>Owner of this Dogear</b></span><span class="muted">Owner</span></li>`;
    list.innerHTML = `<ul class="de-people-ul">${ownerLine}${data.members.map((m) => `<li data-user="${esc(m.userId)}">
      <span><b>${esc(m.name || m.email)}</b>${m.name ? ` <span class="muted">${esc(m.email)}</span>` : ''}${m.userId === data.you ? ' <span class="muted">(you)</span>' : ''}${m.status === 'paused' ? ' <span class="muted">(paused)</span>' : ''}</span>
      ${data.canManage ? `${roleSelect('r', m.role)}${store.isOwner ? `<button type="button" class="icon-btn" data-link title="iPhone link code" aria-label="iPhone link code for ${esc(m.email)}">📱</button>` : ''}<button type="button" class="icon-btn" data-remove aria-label="Remove ${esc(m.email)}">${ICONS.trash}</button>` : `<span class="muted">${esc(ROLE_INFO[m.role] || m.role)}</span>`}
    </li>`).join('')}</ul>${data.members.length ? '' : '<p class="muted">Nobody else is in this space yet.</p>'}`;
    for (const li of list.querySelectorAll('li[data-user]')) {
      const uid = li.dataset.user;
      const sel = li.querySelector('select');
      if (sel) sel.onchange = () => store.setMemberRole(sp.id, uid, sel.value).then(() => toast('Role changed'), (err) => { toast(`Not changed: ${err.message}`); render(); });
      const ln = li.querySelector('[data-link]');
      if (ln) ln.onclick = () => store.memberLinkCode(sp.id, uid).then((r) => showLinkCode(d, r.pair), (err) => toast(`No code: ${err.message}`));
      const rm = li.querySelector('[data-remove]');
      if (rm) rm.onclick = async () => {
        if (!(await confirmDialog('Remove from this space?', 'They lose access to this space at once (within a minute on open pages). Their private pages are not touched.', { ok: 'Remove', danger: true }))) return;
        store.removeMember(sp.id, uid).then(() => { toast('Removed'); render(); }, (err) => toast(`Not removed: ${err.message}`));
      };
    }
  };
  $('[data-invite]', d).onclick = async () => {
    const f = $('form', d);
    const email = f.email.value.trim();
    if (!email) { f.email.focus(); return; }
    try {
      const name = f.name.value.trim();
      await store.invite(sp.id, { email, name, role: f.role.value });
      f.email.value = ''; f.name.value = '';
      showInviteNote(d, email, name, sp);
      render();
    } catch (err) { toast(`Not invited: ${err.message}`); }
  };
  render();
}

// A link code made by the owner for someone in the space: they paste it on the iPhone app's
// link screen. It works like their own phone, and they (or the owner) can remove it later.
function showLinkCode(d, pair) {
  const box = $('.de-invite-note', d);
  box.innerHTML = `<p class="small"><b>iPhone link code.</b> In the Dogear iPhone app, paste this under "Or paste the code" on the link screen. Anyone with it can act as this person, so share it privately.</p>
    <textarea readonly rows="3"></textarea>
    <p><button type="button" class="btn" data-copy-link>Copy code</button></p>`;
  const ta = $('textarea', box);
  ta.value = pair;
  box.hidden = false;
  $('[data-copy-link]', box).onclick = () => navigator.clipboard.writeText(pair).then(() => toast('Copied'), () => { ta.select(); toast('Select and copy the code'); });
}

// Dogear can't send email yet (Cloudflare only mails verified addresses for free), so the
// owner sends the invite themselves: a ready-made message with the link.
function showInviteNote(d, email, name, sp) {
  const box = $('.de-invite-note', d);
  const text = `Hi${name ? ` ${name.split(' ')[0]}` : ''}, I've shared "${sp.name}" with you in Dogear, my notes app. Open ${location.origin}/ and sign in as ${email} (you can ask for a one-time code by email). Your own pages stay private to you.`;
  box.innerHTML = `<p class="small"><b>${esc(email)} is invited.</b> Dogear doesn't send an email, so send them this:</p>
    <p class="small de-access-reminder"><b>One more step:</b> ${store.isOwner
      ? 'add their email to the <b>collar-members</b> rule group in Cloudflare Access (Zero Trust, Access controls, Rule groups). Until then the sign-in page turns them away.'
      : 'ask the owner of this Dogear to let their email in at sign-in. Until then the sign-in page turns them away.'}</p>
    <textarea readonly rows="4"></textarea>
    <p><button type="button" class="btn" data-copy-invite>Copy message</button></p>`;
  const ta = $('textarea', box);
  ta.value = text;
  box.hidden = false;
  $('[data-copy-invite]', box).onclick = () => navigator.clipboard.writeText(text).then(() => toast('Copied'), () => { ta.select(); toast('Select and copy the message'); });
}

async function leaveSpace(sp) {
  if (!(await confirmDialog(`Leave "${sp.name}"?`, 'Its pages disappear from your Dogear. An owner of the space can invite you again.', { ok: 'Leave', danger: true }))) return;
  try { await store.leaveSpace(sp.id); toast('You left the space'); go('/'); } catch (err) { toast(`Not left: ${err.message}`); }
}

export function moveToSpaceMenu(anchor, p) {
  const here = store.spaceOf(p);
  const others = store.spaces.filter((sp) => sp.id !== here && store.canEdit(sp.id));
  if (!others.length) { toast('Make a shared space first (from the space menu at the top of the sidebar)'); return; }
  menu(anchor, [
    { heading: 'Move to space' },
    ...others.map((sp) => ({ label: spaceLabel(sp), onClick: () => {
      const n = store.subtree(p.id).length;
      store.moveToSpace(p.id, sp.id);
      store.setSpace(sp.id);
      toast(`Moved${n > 1 ? ` with ${n - 1} page${n === 2 ? '' : 's'} inside` : ''} to ${sp.kind === 'personal' ? 'Private' : sp.name}`);
    } })),
  ]);
}
