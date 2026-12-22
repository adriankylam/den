// Review queue, change history, people and roles, tree settings, everyone (owner), my account,
// notifications.
import { esc, h, $, $$, ICONS, toast, relTime, dateTime, menu, confirmDialog } from './ui.js';
import { factLabel } from './gedcom.js';
import { LISTS as HISTORY } from './history.js';
import { state, api, atLeast, sync, loadMe } from './store.js';
import { T, href, recHref, nameOf, recLink, personLink } from './fmt.js';
import { statusWord } from './views.js';
import { formDialog, pickPerson } from './edit.js';
import { DISPLAY_DEFAULTS, DISPLAY_CHOICES, treeDefaults, applyPrefs } from './prefs.js';

const ROLE_INFO = {
  viewer: ['Viewer', 'Browses the tree. Living people show as "Private".'],
  member: ['Family member', 'Also sees living relatives (all, or within a few steps of themselves) and can comment.'],
  editor: ['Editor', 'Can add and change people, pictures and sources. Changes wait for a reviewer unless trusted.'],
  reviewer: ['Reviewer', 'Sees everyone except "managers only", and approves or rejects editors\' changes.'],
  manager: ['Manager', 'Everything: people and roles, settings, import and export.'],
};
export const roleName = (r) => (ROLE_INFO[r] || [r])[0];

// ---------- A line-by-line comparison of two record texts ----------
function diff(a, b) {
  const A = (a || '').split('\n'); const B = (b || '').split('\n');
  const n = A.length; const m = B.length;
  if (n * m > 400000) return `<pre class="pg-diff">${esc(b || '(deleted)')}</pre>`;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0; let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { out.push(`<span class="same">${esc(A[i]) || ' '}</span>`); i++; j++; } else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { out.push(`<ins>${esc(B[j])}</ins>`); j++; } else { out.push(`<del>${esc(A[i])}</del>`); i++; }
  }
  // Keep two unchanged lines around each change; fold the rest.
  const changed = out.map((l) => !l.startsWith('<span class="same">'));
  const keep = out.map((_, k) => changed.slice(Math.max(0, k - 2), k + 3).some(Boolean));
  const shown = [];
  for (let k = 0; k < out.length; k++) {
    if (keep[k]) shown.push(out[k]);
    else if (shown[shown.length - 1] !== '<span class="fold">⋯</span>') shown.push('<span class="fold">⋯</span>');
  }
  return `<pre class="pg-diff">${shown.join('')}</pre>`;
}

function setCard(s, { review = false } = {}) {
  const items = s.items.map((i) => `<div class="pg-change-item"><div class="pg-change-what"><span class="pg-op ${i.op}">${i.op === 'add' ? 'Added' : i.op === 'delete' ? 'Deleted' : 'Changed'}</span> ${T().has(i.xref) ? recLink(i.xref) : `<span>${esc(i.xref)}</span>`}</div>
    ${i.old !== undefined || i.new !== undefined ? `<details${review ? ' open' : ''}><summary class="small">Show the change</summary>${diff(i.old, i.new)}</details>` : ''}</div>`).join('');
  const mine = s.author === state.me.email;
  return `<article class="pg-card pg-change" data-id="${s.id}">
    <header><span class="pg-status ${s.status}">${esc(statusWord(s.status))}</span> <strong>${esc(s.summary)}</strong>
      <div class="muted small">${esc(s.authorName || s.author)} · <span title="${esc(dateTime(s.at))}">${esc(relTime(s.at))}</span>${s.reviewer && s.reviewer !== s.author ? ` · reviewed by ${esc(s.reviewerName || s.reviewer)}` : ''}${s.reason ? ` · “${esc(s.reason)}”` : ''}</div>
      ${s.note ? `<p class="pg-change-note">${esc(s.note)}</p>` : ''}</header>
    ${items}
    <footer class="pg-row">
      ${s.status === 'pending' && atLeast('reviewer') ? `<button type="button" class="btn small primary" data-do="accept">${ICONS.check}<span>Accept</span></button><button type="button" class="btn small" data-do="reject">Reject</button>` : ''}
      ${s.status === 'pending' && mine ? '<button type="button" class="btn small ghost" data-do="withdraw">Withdraw</button>' : ''}
      ${s.status === 'accepted' && atLeast('reviewer') ? `<button type="button" class="btn small ghost" data-do="undo">${ICONS.history}<span>Undo</span></button>` : ''}
    </footer></article>`;
}

async function act(id, what, el, reload) {
  let body = {};
  if (what === 'reject') {
    const v = await formDialog('Reject this change?', '<label class="field">Reason (the author sees this)<input name="reason" autocomplete="off"></label>', { ok: 'Reject' });
    if (!v) return;
    body = { reason: v.reason };
  }
  if (what === 'undo' && !await confirmDialog('Undo this change?', 'The records go back to how they were before it.', { ok: 'Undo' })) return;
  try {
    await api('POST', `/trees/${state.treeId}/changes/${id}/${what}`, body);
  } catch (err) {
    if (err.code === 'conflict' && await confirmDialog('Changed since', `${err.message}`, { ok: what === 'undo' ? 'Undo anyway' : 'Accept anyway', danger: true })) {
      try { await api('POST', `/trees/${state.treeId}/changes/${id}/${what}`, { ...body, force: true }); } catch (e2) { toast(e2.message); return; }
    } else { if (err.code !== 'conflict') toast(err.message); return; }
  }
  toast({ accept: 'Published', reject: 'Rejected', withdraw: 'Withdrawn', undo: 'Undone' }[what]);
  await sync().catch(() => {});
  reload();
}

export function reviewPage() {
  return { title: 'Review', html: `<div class="pg-page wide"><h1>Waiting for review</h1><p class="muted small">${atLeast('reviewer') ? 'Changes suggested by editors. Accept to publish them.' : 'Your suggested changes that a reviewer hasn\'t looked at yet.'}</p><div data-list><p class="muted">Loading…</p></div></div>`,
    wire: (el) => { const load = async () => { const box = $('[data-list]', el); try { const d = await api('GET', `/trees/${state.treeId}/changes?status=pending`); box.innerHTML = d.sets.length ? d.sets.map((s) => setCard(s, { review: true })).join('') : '<p class="muted">Nothing is waiting.</p>'; } catch (err) { box.innerHTML = `<p class="bad">${esc(err.message)}</p>`; } }; wireCards(el, load); load(); } };
}

export function changesPage(params) {
  const xref = params.get('xref');
  const mine = params.get('mine') === '1';
  return { title: 'Changes', html: `<div class="pg-page wide"><h1>${xref ? `Changes to ${esc(T().has(xref) ? nameOf(xref) : xref)}` : 'Recent changes'}</h1>
    <nav class="pg-tabs"><a class="${!mine && !xref ? 'on' : ''}" href="${href('/changes')}">Everyone</a><a class="${mine ? 'on' : ''}" href="${href('/changes?mine=1')}">Mine</a></nav>
    <div data-list><p class="muted">Loading…</p></div><p><button type="button" class="btn small ghost" data-more hidden>Older</button></p></div>`,
  wire: (el) => {
    let before = '';
    const box = $('[data-list]', el); const more = $('[data-more]', el);
    const load = async (append = false) => {
      const q = new URLSearchParams(); if (xref) q.set('xref', xref); if (mine) q.set('mine', '1'); if (append && before) q.set('before', before);
      try {
        const d = await api('GET', `/trees/${state.treeId}/changes?${q}`);
        const html = d.sets.map((s) => setCard(s)).join('');
        if (append) box.insertAdjacentHTML('beforeend', html); else box.innerHTML = html || '<p class="muted">No changes yet.</p>';
        before = d.sets.length ? d.sets[d.sets.length - 1].id : before;
        more.hidden = d.sets.length < 30;
      } catch (err) { box.innerHTML = `<p class="bad">${esc(err.message)}</p>`; }
    };
    more.onclick = () => load(true);
    wireCards(el, () => load());
    load();
  } };
}

function wireCards(el, reload) {
  $('.pg-page', el).addEventListener('click', (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    act(b.closest('[data-id]').dataset.id, b.dataset.do, el, reload);
  });
}

// ---------- People and roles (managers) ----------
export function membersPage() {
  return { title: 'People', html: `<div class="pg-page wide"><div class="pg-chart-head"><h1>Who can see this tree</h1><span class="pg-grow"></span><button type="button" class="btn primary" data-invite>${ICONS.plus}<span>Invite someone</span></button></div>
    <details class="pg-help"><summary>What the roles mean</summary><dl>${Object.values(ROLE_INFO).map(([n, d]) => `<dt>${n}</dt><dd>${d}</dd>`).join('')}</dl></details>
    <div data-list><p class="muted">Loading…</p></div></div>`,
  wire: (el) => {
    const box = $('[data-list]', el);
    let data = null;
    const load = async () => {
      try {
        data = await api('GET', `/trees/${state.treeId}/members`);
        box.innerHTML = `<table class="pg-table"><thead><tr><th>Person</th><th>Role</th><th>Linked to</th><th>Last seen</th><th></th></tr></thead><tbody>${data.members.map((m) => `<tr data-email="${esc(m.email)}">
          <td><strong>${esc(m.name || m.email)}</strong><div class="muted small">${esc(m.email)}${m.paused ? ' · paused' : ''}${m.status === 'invited' ? ' · not signed in yet' : ''}</div></td>
          <td>${esc(roleName(m.role))}${m.role === 'editor' && m.trusted ? ' <span class="pg-badge">trusted</span>' : ''}${['member', 'editor'].includes(m.role) && m.steps ? `<div class="muted small">living relatives within ${m.steps} steps</div>` : ''}${m.everyTree ? '<div class="muted small">every tree</div>' : ''}</td>
          <td>${m.person && T().has(m.person) ? personLink(m.person, { span: false }) : '<span class="muted">Not linked</span>'}</td>
          <td class="muted small">${m.lastSeen ? esc(relTime(m.lastSeen)) : 'Not yet'}</td>
          <td><button type="button" class="icon-btn small" data-menu>${ICONS.dots}</button></td></tr>`).join('')}</tbody></table>`;
      } catch (err) { box.innerHTML = `<p class="bad">${esc(err.message)}</p>`; }
    };
    $('[data-invite]', el).onclick = () => memberForm(null, load);
    box.onclick = (e) => {
      const b = e.target.closest('[data-menu]');
      if (!b) return;
      const email = b.closest('[data-email]').dataset.email;
      const m = data.members.find((x) => x.email === email);
      menu(b, [
        { label: m.everyTree ? 'Link to their entry' : 'Change role or link', icon: ICONS.pencil, onClick: () => memberForm(m, load) },
        !m.everyTree && { label: 'Remove from this tree', icon: ICONS.trash, danger: true, onClick: async () => {
          if (!await confirmDialog(`Remove ${m.name || m.email}?`, 'They lose access to this tree straight away.', { ok: 'Remove', danger: true })) return;
          try { const r = await api('DELETE', `/trees/${state.treeId}/members/${encodeURIComponent(email)}`); accessNote(r.access); load(); } catch (err) { toast(err.message); }
        } },
      ].filter(Boolean), { align: 'end' });
    };
    load();
  } };
}

// Collar adds invited people to the Access group; if it couldn't, say so.
function accessNote(a) {
  if (!a || a.ok !== false) return;
  toast(a.code === 'not_set_up' ? 'Invited. Adrian adds them to Cloudflare Access so they can sign in.' : `Invited, but the Access group wasn't updated (${a.code || 'error'}). Adrian adds them by hand.`, { ms: 8000 });
}

async function memberForm(m, reload) {
  let person = m ? m.person : null;
  const v = await formDialog(m ? `Change ${m.name || m.email}` : 'Invite someone', `
    ${m ? '' : '<label class="field">Email<input name="email" type="email" required autocomplete="off" placeholder="they sign in with a code sent here"></label>'}
    <label class="field">Name<input name="name" value="${esc(m ? m.name : '')}" autocomplete="off"></label>
    ${m && m.everyTree ? `<p class="muted small">${esc(roleName(m.role))} in every tree. Change that in Kennel's People tab.</p><input type="hidden" name="role" value="${esc(m.role)}">` : ''}<div class="pg-radios"${m && m.everyTree ? ' hidden' : ''}>${Object.entries(ROLE_INFO).map(([k, [n, d]]) => `<label class="pg-radio"><input type="radio" name="role" value="${k}"${(m ? m.role : 'member') === k ? ' checked' : ''}><span><strong>${n}</strong><span class="muted small">${d}</span></span></label>`).join('')}</div>
    <div class="field">This person in the tree <div class="pg-row"><span data-who>${person && T().has(person) ? esc(nameOf(person)) : '<span class="muted">Not linked</span>'}</span><button type="button" class="btn small" data-pick>Choose</button><button type="button" class="btn small ghost" data-clear>Clear</button></div><span class="muted small">Lets them see "how am I related" and limits by steps.</span></div>
    <label class="field">Living relatives they can see<select name="steps"><option value="0">All of them</option>${[1, 2, 3, 4, 5, 6, 8, 10].map((n) => `<option value="${n}"${m && m.steps === n ? ' selected' : ''}>Within ${n} steps (${n === 1 ? 'parents, partner, children' : n === 2 ? 'adds grandparents, siblings, grandchildren' : n === 3 ? 'adds aunts, uncles, nieces, nephews' : n === 4 ? 'adds first cousins' : 'wider family'})</option>`).join('')}</select></label>
    <label class="pg-switch"><input type="checkbox" name="trusted"${m && m.trusted ? ' checked' : ''}> Trusted editor: changes go live without review</label>`, { ok: m ? 'Save' : 'Invite', onOpen: (d) => {
    d.querySelector('[data-pick]').onclick = async (e) => { const p = await pickPerson(e.target); if (p) { person = p; d.querySelector('[data-who]').textContent = nameOf(p); } };
    d.querySelector('[data-clear]').onclick = () => { person = null; d.querySelector('[data-who]').innerHTML = '<span class="muted">Not linked</span>'; };
  } });
  if (!v) return;
  const body = { name: v.name, ...(m && m.everyTree ? {} : { role: v.role }), person, steps: Number(v.steps) || 0, trusted: !!v.trusted };
  try {
    if (m) await api('PATCH', `/trees/${state.treeId}/members/${encodeURIComponent(m.email)}`, body);
    else {
      const r = await api('POST', `/trees/${state.treeId}/members`, { ...body, email: v.email });
      accessNote(r.access);
      inviteText(v.email, v.name);
    }
    reload();
  } catch (err) { toast(err.message); }
}

function inviteText(email, name) {
  const url = location.origin;
  const text = `Hi${name ? ` ${name.split(' ')[0]}` : ''}, I've added you to our family tree. Open ${url} and sign in with this email address (${email}); you'll get a code by email. No password needed.`;
  formDialog('Let them know', `<p class="muted small">The app can't email people itself. Send them this:</p><textarea rows="5" readonly>${esc(text)}</textarea>`, { ok: 'Copy', onOpen: (d) => d.querySelector('textarea').select() })
    .then((r) => { if (r) navigator.clipboard.writeText(text).then(() => toast('Copied')); });
}

// ---------- Tree settings ----------
const RULE_TAGS = ['OCCU', 'RESI', 'EDUC', 'RELI', 'SSN', 'IDNO', 'NATI', 'DSCR', 'CENS', 'EMIG', 'IMMI', 'NATU', 'DEAT', 'BURI', 'CAUS', 'MARR', 'DIV', 'ADOP', 'EVEN', 'FACT', 'NOTE', 'OBJE', 'SOUR', 'ADDR', 'PHON', 'EMAIL'];
function ruleRow(tag, role) {
  return `<div class="pg-row" data-rule><select name="tag" aria-label="Fact">${RULE_TAGS.concat(RULE_TAGS.includes(tag) ? [] : [tag]).map((t) => `<option value="${t}"${t === tag ? ' selected' : ''}>${esc(factLabel(t))}</option>`).join('')}</select>
    <span class="small">hidden from anyone below</span><select name="role" aria-label="Role">${['member', 'editor', 'reviewer', 'manager'].map((r) => `<option value="${r}"${r === role ? ' selected' : ''}>${esc(roleName(r))}</option>`).join('')}</select>
    <button type="button" class="icon-btn small" data-droprule aria-label="Take away">×</button></div>`;
}

export function settingsPage() {
  const s = state.info.settings;
  return { title: 'Tree settings', html: `<div class="pg-page"><h1>Tree settings</h1>
    <form class="pg-form" data-form>
      <label class="field">Name<input name="name" value="${esc(state.info.name)}"></label>
      <label class="field">About this tree<textarea name="description" rows="2" maxlength="500" placeholder="For example: The Hartleys of Ballarat and their families">${esc(s.description || '')}</textarea><span class="muted small">Shown at the top of the dashboard.</span></label>
      <div class="field">Home person<div class="pg-row"><span data-home>${state.info.home && T().has(state.info.home) ? esc(nameOf(state.info.home)) : '<span class="muted">Not set</span>'}</span><button type="button" class="btn small" data-pick>Choose</button></div><span class="muted small">Charts and the home page start from them.</span></div>
      <h2>Privacy for viewers</h2>
      <label class="pg-radio"><input type="radio" name="privateAs" value="private"${s.privateAs !== 'hidden' ? ' checked' : ''}><span><strong>Show living people as "Private"</strong><span class="muted small">Keeps the tree's shape so viewers can see how the dead connect.</span></span></label>
      <label class="pg-radio"><input type="radio" name="privateAs" value="hidden"${s.privateAs === 'hidden' ? ' checked' : ''}><span><strong>Leave them out</strong><span class="muted small">Viewers don't know they exist.</span></span></label>
      <label class="pg-switch"><input type="checkbox" name="viewersSeeDead"${s.viewersSeeDead ? ' checked' : ''}> Viewers can see people who have died</label>
      <label class="pg-switch"><input type="checkbox" name="viewersSeeSources"${s.viewersSeeSources ? ' checked' : ''}> Viewers can see sources and repositories</label>
      <label class="field">Count people as living until this age<input name="maxAge" type="number" min="80" max="150" value="${Number(s.maxAge) || 110}"><span class="muted small">Anyone with no recorded death who was born less than this many years ago (or who has no dates at all) counts as living.</span></label>
      <h2>Hide some facts</h2>
      <p class="muted small">Facts of these kinds are hidden from everyone below the role you choose, on every person (for example, hide occupations from viewers).</p>
      <div data-rules>${Object.entries(s.factRules || {}).map(([tag, role]) => ruleRow(tag, role)).join('')}</div>
      <button type="button" class="btn small" data-addrule>${ICONS.plus}<span>Add a rule</span></button>
      <h2>Contact</h2>
      <label class="field">"Contact the tree manager" goes to<select name="contact"><option value="">Every manager</option>${s.contact ? `<option value="${esc(s.contact)}" selected>${esc(s.contact)}</option>` : ''}</select></label>
      <h2>Historic events</h2>
      <p class="muted small">Shown among a person's facts during their lifetime.</p>
      ${Object.entries(HISTORY).map(([id, l]) => `<label class="pg-switch"><input type="checkbox" name="hist-${id}"${(s.historic || []).includes(id) ? ' checked' : ''}> ${esc(l.label)}</label>`).join('')}
      <h2>New relatives' surnames</h2>
      <label class="field">When you add a child or parents, fill in the surname by<select name="surnameTradition">${SURNAME_TRADITIONS.map(([v, l]) => `<option value="${v}"${(s.surnameTradition || 'paternal') === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><span class="muted small">It's only a starting point: you can change the surname in the form.</span></label>
      <h2>How the tree looks</h2>
      <p class="muted small">The starting choices for everyone. Each person can change them for themselves in My account › Display.</p>
      ${displayFields(s.display || {}, false)}
      <h2>Home page</h2>
      <p class="muted small">Choose what the home page shows with <a href="${href('')}">Home</a> › Arrange.</p>
      <div class="pg-row"><button class="btn primary">Save</button></div>
    </form>
    ${state.me.admin ? `<section class="pg-sec danger"><h2>Delete this tree</h2><p class="muted small">Removes every record, picture, comment and member. This can't be undone.</p><button type="button" class="btn danger" data-delete>${ICONS.trash}<span>Delete tree</span></button></section>` : ''}</div>`,
  wire: (el) => {
    api('GET', `/trees/${state.treeId}/contacts`).then((d) => {
      const sel = $('[name=contact]', el);
      if (sel) sel.innerHTML = `<option value="">Every manager</option>${d.people.filter((p) => p.manager).map((p) => `<option value="${esc(p.email)}"${p.email === s.contact ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}`;
    }).catch(() => {});
    $('[data-addrule]', el).onclick = () => { $('[data-rules]', el).insertAdjacentHTML('beforeend', ruleRow('OCCU', 'member')); };
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-droprule]'); if (b) b.closest('[data-rule]').outerHTML = ''; });
    let home = state.info.home;
    $('[data-pick]', el).onclick = async (e) => { const p = await pickPerson(e.target); if (p) { home = p; $('[data-home]', el).textContent = nameOf(p); } };
    $('[data-form]', el).onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        const factRules = {};
        for (const row of $$('[data-rule]', el)) { const tag = $('[name=tag]', row).value; const role = $('[name=role]', row).value; if (tag) factRules[tag] = role; }
        await api('PATCH', `/trees/${state.treeId}`, { name: f.get('name'), home, settings: { privateAs: f.get('privateAs'), viewersSeeDead: !!f.get('viewersSeeDead'), viewersSeeSources: !!f.get('viewersSeeSources'),
          maxAge: Number(f.get('maxAge')) || 110, contact: f.get('contact') || '', factRules, historic: Object.keys(HISTORY).filter((id) => f.get(`hist-${id}`)),
          description: f.get('description') || '', surnameTradition: f.get('surnameTradition') || 'paternal', display: readDisplay(e.target) } });
        await loadMe(); state.info = state.me.trees.find((t) => t.id === state.treeId);
        applyPrefs();
        toast('Saved');
      } catch (err) { toast(err.message); }
    };
    const del = $('[data-delete]', el);
    if (del) del.onclick = async () => {
      const v = await formDialog('Delete this tree?', `<p>Type <strong>${esc(state.info.name)}</strong> to confirm.</p><label class="field"><input name="confirm" autocomplete="off"></label>`, { ok: 'Delete for good' });
      if (!v) return;
      try { await api('DELETE', `/trees/${state.treeId}`, { confirm: v.confirm }); await loadMe(); location.hash = '#/'; toast('Deleted'); } catch (err) { toast(err.message); }
    };
  } };
}

const SURNAME_TRADITIONS = [
  ['paternal', "Father's surname (most English-speaking families)"],
  ['matrilineal', "Mother's surname"],
  ['spanish', "Father's first surname, then mother's first surname"],
  ['portuguese', "Mother's last surname, then father's last surname"],
  ['icelandic', "Father's given name + \"sson\" (change to -dóttir for daughters)"],
  ['none', 'Leave it empty'],
];

// ---------- Display choices (My account and Tree settings) ----------
const BOOL_LABELS = {
  surnameCaps: ['Surnames in capitals', 'Mary Ellen HARTLEY'],
  showAges: ['Ages beside events', 'How old someone was at each event'],
  relEvents: ["Relatives' events on a person's page", 'Marriages, children born, parents who died'],
  histEvents: ["Historic events on a person's page", 'Wars, monarchs, prime ministers in their lifetime'],
  chartPhotos: ['Photos in chart boxes', 'Otherwise initials only'],
};
const CHOICE_LABELS = { dateFormat: 'Dates', nameOrder: 'Names', startPage: 'Start on', density: 'Spacing', treeAncestors: 'Tree opens with ancestors', treeDescendants: 'Tree opens with descendants' };

// values: the saved choices; forUser: offers "Tree's choice" (empty) as the first option.
function displayFields(values, forUser) {
  const fallback = (k) => treeDefaults()[k] ?? DISPLAY_DEFAULTS[k];
  const current = (k) => (values[k] !== undefined ? values[k] : forUser ? '' : DISPLAY_DEFAULTS[k]);
  const optsFor = (k) => (BOOL_LABELS[k] ? [[true, 'On'], [false, 'Off']] : DISPLAY_CHOICES[k]);
  const word = (k, v) => { const c = optsFor(k).find(([x]) => String(x) === String(v)); return c ? c[1] : String(v); };
  const field = (k) => {
    const label = BOOL_LABELS[k] ? `${esc(BOOL_LABELS[k][0])}<span class="muted small">${esc(BOOL_LABELS[k][1])}</span>` : esc(CHOICE_LABELS[k]);
    const cur = String(current(k));
    const opts = optsFor(k).map(([v, l]) => `<option value="${esc(String(v))}"${cur === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('');
    return `<label class="field">${label}<select name="d-${k}">${forUser ? `<option value=""${cur === '' ? ' selected' : ''}>Tree's choice (${esc(word(k, fallback(k)))})</option>` : ''}${opts}</select></label>`;
  };
  return `<div class="pg-grid2">${['dateFormat', 'nameOrder', 'startPage', 'density', 'treeAncestors', 'treeDescendants', ...Object.keys(BOOL_LABELS)].map(field).join('')}</div>`;
}
function readDisplay(form) {
  const out = {};
  for (const el of form.querySelectorAll('select[name^="d-"]')) {
    const k = el.name.slice(2);
    if (el.value === '') continue;
    out[k] = BOOL_LABELS[k] ? el.value === 'true' : typeof DISPLAY_DEFAULTS[k] === 'number' ? Number(el.value) : el.value;
  }
  return out;
}

// ---------- My account ----------
const ACCOUNT_TABS = [['profile', 'Profile'], ['display', 'Display'], ['notifications', 'Notifications'], ['devices', 'Phones and browsers'], ['data', 'Your data']];

export function accountPage() {
  const me = state.me;
  const p = me.prefs || {};
  const k = p.kinds || {};
  const tab = new URLSearchParams(location.hash.split('?')[1] || '').get('tab') || 'profile';
  const kind = (id, label) => `<label class="pg-switch"><input type="checkbox" data-kind="${id}"${k[id] !== false ? ' checked' : ''}> ${label}</label>`;
  const trees = me.trees || [];
  const body = {
    profile: `<form class="pg-form" data-name>
        <label class="field">Your name<input name="name" value="${esc(me.name)}" maxlength="80"><span class="muted small">Shown on your comments, changes and messages.</span></label>
        <div class="field">Email<div>${esc(me.email)}</div><span class="muted small">You sign in with this address. To change it, ask Adrian.</span></div>
        <div class="pg-row"><button class="btn primary">Save</button></div></form>
      <section class="pg-sec"><h2>Your family trees</h2>${trees.length ? `<table class="pg-table"><thead><tr><th>Tree</th><th>Your role</th><th>You in the tree</th></tr></thead><tbody>${trees.map((t) => `<tr><td><a href="#/t/${esc(t.id)}">${esc(t.name)}</a></td><td>${esc(roleName(t.role))}</td><td>${t.person ? `<a href="#/t/${esc(t.id)}/x/${esc(t.person)}">${state.treeId === t.id && T() && T().has(t.person) ? esc(nameOf(t.person)) : 'Your page'}</a>` : '<span class="muted small">Not linked. A manager links you to your own entry.</span>'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">You aren\'t in a family tree yet.</p>'}</section>
      <section class="pg-sec"><h2>Messages</h2><label class="pg-switch"><input type="checkbox" data-msgs${p.messages !== false ? ' checked' : ''}> Other members can send me messages</label><p class="muted small">Tree managers can always write to you.</p></section>
      <section class="pg-sec"><h2>Sign out</h2><p class="muted small">Signs you out of Pedigree in this browser.</p><a class="btn" href="/cdn-cgi/access/logout">Sign out</a></section>`,
    display: `<form class="pg-form" data-display><p class="muted small">How Pedigree looks for you, on every device. "Tree's choice" follows what the tree's managers picked.</p>
        ${displayFields(p.display || {}, true)}
        <div class="pg-row"><button class="btn primary">Save</button><button type="button" class="btn ghost" data-reset>Use the tree's choices for everything</button></div></form>`,
    notifications: `<section class="pg-sec"><h2>Tell me about</h2>
      ${kind('comment', 'New comments where I take part')}${kind('pending', 'Changes waiting for my review')}${kind('accepted', 'My changes accepted')}${kind('rejected', 'My changes not accepted')}${kind('birthday', 'Birthdays and anniversaries')}${kind('news', 'News in my trees')}${kind('message', 'Messages to me')}${kind('member', 'New members in my trees')}</section>
      <section class="pg-sec"><h2>This device</h2><div data-push class="pg-row"><button type="button" class="btn small" data-act="push-on">Turn on for this device</button><button type="button" class="btn small" data-act="push-off" hidden>Turn off for this device</button><button type="button" class="btn small ghost" data-act="push-test" hidden>Send a test</button><span class="muted small" data-push-status></span></div>
      ${me.owner ? `<label class="pg-switch"><input type="checkbox" data-email${p.email ? ' checked' : ''}> Also email me (the owner's address only)</label>` : ''}</section>`,
    devices: `<section class="pg-sec"><h2>iPhone app</h2><p class="muted small">Link the Pedigree app on your iPhone by scanning a code. Each phone gets its own key, which you can remove here.</p><div data-devices><p class="muted">Loading…</p></div><button type="button" class="btn small" data-link>${ICONS.plus}<span>Link an iPhone</span></button></section>
      <section class="pg-sec"><h2>This browser</h2><p class="muted small">Pedigree keeps a copy of the trees you open here so they load fast and work offline.</p><button type="button" class="btn small ghost" data-forget>Forget the copy on this device</button></section>`,
    data: `<section class="pg-sec"><h2>Download your data</h2><p class="muted small">One file with your account, your changes, comments, journal, favourites and messages. The family tree itself is under Tools › Export (managers).</p><a class="btn" href="/api/v1/me/export" download>${ICONS.download || ''}<span>Download (JSON)</span></a></section>
      <section class="pg-sec"><h2>Leaving</h2><p class="muted small">To stop using Pedigree, ask a manager to take you out of the tree. Your comments and changes stay in the tree's history.</p></section>`,
  };
  return { title: 'My account', html: `<div class="pg-page"><h1>My account</h1>
    <nav class="pg-tabs" aria-label="Sections">${ACCOUNT_TABS.map(([id, l]) => `<a href="#/account?tab=${id}" class="${id === tab ? 'on' : ''}">${l}</a>`).join('')}</nav>
    ${body[tab] || body.profile}</div>`,
  wire: (el) => {
    const f = $('[data-name]', el);
    if (f) f.onsubmit = async (e) => { e.preventDefault(); try { await api('PATCH', '/me', { name: new FormData(e.target).get('name') }); await loadMe(); toast('Saved'); } catch (err) { toast(err.message); } };
    const msgs = $('[data-msgs]', el);
    if (msgs) msgs.onchange = async () => { try { await api('PATCH', '/me', { prefs: { messages: msgs.checked } }); await loadMe(); toast('Saved'); } catch (err) { toast(err.message); } };
    const disp = $('[data-display]', el);
    if (disp) {
      disp.onsubmit = async (e) => { e.preventDefault(); try { await api('PATCH', '/me', { prefs: { display: readDisplay(disp) } }); await loadMe(); applyPrefs(); toast('Saved'); } catch (err) { toast(err.message); } };
      $('[data-reset]', disp).onclick = async () => { try { await api('PATCH', '/me', { prefs: { display: {} } }); await loadMe(); applyPrefs(); toast('Saved'); window.dispatchEvent(new HashChangeEvent('hashchange')); } catch (err) { toast(err.message); } };
    }
    el.querySelectorAll('[data-kind]').forEach((cb) => { cb.onchange = async () => { const kinds = {}; el.querySelectorAll('[data-kind]').forEach((c) => { kinds[c.dataset.kind] = c.checked; }); await api('PATCH', '/me', { prefs: { kinds } }); await loadMe(); }; });
    const em = $('[data-email]', el); if (em) em.onchange = async () => { await api('PATCH', '/me', { prefs: { email: em.checked } }); await loadMe(); };
    if ($('[data-push]', el)) setupPush(el);
    if ($('[data-devices]', el)) { loadDevices(el); $('[data-link]', el).onclick = () => linkDevice(el); }
    const fg = $('[data-forget]', el);
    if (fg) fg.onclick = async () => { const { forgetAll } = await import('./store.js'); await forgetAll(); toast('Forgotten. It downloads again next time.'); };
  } };
}

async function setupPush(el) {
  const sec = $('[data-push]', el);
  const status = $('[data-push-status]', sec);
  const on = $('[data-act="push-on"]', sec); const off = $('[data-act="push-off"]', sec); const test = $('[data-act="push-test"]', sec);
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (!supported) { on.hidden = true; status.textContent = /iPhone|iPad/.test(navigator.userAgent) && !standalone ? 'On an iPhone: use the Pedigree app, or Share › Add to Home Screen.' : 'This browser can\'t show notifications.'; return; }
  const reg = await navigator.serviceWorker.ready;
  const show = async () => { const sub = await reg.pushManager.getSubscription(); on.hidden = !!sub; off.hidden = !sub; test.hidden = !sub; status.textContent = Notification.permission === 'denied' ? 'Blocked in this browser\'s settings.' : sub ? 'On for this device.' : 'Off for this device.'; };
  on.onclick = async () => {
    on.disabled = true;
    try {
      if ((await Notification.requestPermission()) !== 'granted') { await show(); return; }
      const { key } = await api('GET', '/push/key');
      const raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((key.length + 3) % 4)), (c) => c.charCodeAt(0));
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
      await api('POST', '/push/subscribe', { subscription: sub.toJSON() });
      toast('Notifications are on for this device');
    } catch (err) { toast(`Couldn't turn them on: ${err.message}`); }
    on.disabled = false; show();
  };
  off.onclick = async () => { const sub = await reg.pushManager.getSubscription(); if (sub) { await api('POST', '/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); } show(); };
  test.onclick = async () => { try { const r = await api('POST', '/push/test'); toast(r.sent ? 'Sent' : 'No device got it'); } catch (err) { toast(err.message); } };
  show();
}

async function loadDevices(el) {
  const box = $('[data-devices]', el);
  try {
    const d = await api('GET', '/devices');
    box.innerHTML = d.devices.length ? `<ul class="pg-list">${d.devices.map((x) => `<li>${esc(x.name)} <span class="muted small">linked ${esc(relTime(Date.parse(x.createdAt)))}${x.usedAt ? `, used ${esc(relTime(Date.parse(x.usedAt)))}` : ''}</span> <button type="button" class="btn small ghost danger" data-unlink="${esc(x.id)}">Remove</button></li>`).join('')}</ul>` : '<p class="muted small">No phones linked.</p>';
    box.onclick = async (e) => { const b = e.target.closest('[data-unlink]'); if (!b) return; await api('DELETE', `/devices/${b.dataset.unlink}`); loadDevices(el); };
  } catch (err) { box.innerHTML = `<p class="muted small">${esc(err.message)}</p>`; }
}

async function linkDevice(el) {
  try {
    const d = await api('POST', '/devices', { name: 'iPhone' });
    const { default: qrcode } = await import('/assets/vendor/qrcode-generator.2.0.4.js');
    const qr = qrcode(0, 'M'); qr.addData(d.pair); qr.make();
    await formDialog('Link your iPhone', `<p class="muted small">Open the Pedigree app and scan this code. It works once and only shows now.</p><div class="pg-qr">${qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true })}</div>`, { ok: 'Done' });
    loadDevices(el);
  } catch (err) { toast(err.message); }
}

// ---------- Notifications ----------
export function notificationsPage() {
  return { title: 'Notifications', html: '<div class="pg-page"><h1>Notifications</h1><div data-list><p class="muted">Loading…</p></div></div>',
    wire: async (el) => {
      const box = $('[data-list]', el);
      try {
        const d = await api('GET', '/notifications');
        const trees = Object.fromEntries(state.me.trees.map((t) => [t.id, t.name]));
        box.innerHTML = d.notifications.length ? `<ul class="pg-notes">${d.notifications.map((n) => `<li class="${n.read ? '' : 'unread'}"><a href="${n.xref ? `#/t/${n.tree}/x/${encodeURIComponent(n.xref)}` : n.kind === 'pending' ? `#/t/${n.tree}/review` : n.tree ? `#/t/${n.tree}/changes?mine=1` : '#/'}">${esc(n.text)}</a><div class="muted small">${esc(trees[n.tree] || '')} · ${esc(relTime(n.at))}</div></li>`).join('')}</ul>` : '<p class="muted">Nothing yet.</p>';
        if (d.notifications.some((n) => !n.read)) { await api('POST', '/notifications/read', { upto: d.notifications[0].id }); state.me.unread = 0; window.dispatchEvent(new Event('pg-unread')); }
      } catch (err) { box.innerHTML = `<p class="bad">${esc(err.message)}</p>`; }
    } };
}

// ---------- New tree ----------
export async function newTree() {
  const v = await formDialog('New family tree', '<label class="field">Name<input name="name" required placeholder="e.g. Lam family" autocomplete="off"></label><p class="muted small">Next, import a GEDCOM file or start adding people.</p>', { ok: 'Create' });
  if (!v) return;
  try { const r = await api('POST', '/trees', { name: v.name }); await loadMe(); location.hash = `#/t/${r.id}/tools/import`; } catch (err) { toast(err.message); }
}

export { h };
