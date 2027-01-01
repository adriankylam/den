// Settings: appearance, offline copy, reminders, linked devices, API keys, import and export.
import { esc } from '/share/render.js';
import { store, api } from './store.js';
import { $, h, menu, ICONS, toast, confirmDialog, promptDialog, relTime, dateTime } from './ui.js';
import { importFiles, exportAll } from './transfer.js';
import { tasks } from './taskstore.js';
import { IN_APP, main, settings, saveSettings, go, openPage, closeCurrent } from './shell.js';
import { lookup, titleOf, findPages, newPage, uploadFile } from './pages.js';
import { markActive } from './sidebar.js';

// ---------- Spaces (private, plus shared ones such as Family) ----------
function showOfflineStatus() {
  const el = $('[data-offline-status]', main);
  if (!el) return;
  el.textContent = !settings.offline ? 'Off: pages you have opened before still open offline.'
    : store.offlineLeft ? `Copying pages to this device: ${store.offlineLeft} to go.`
    : store.offlineAt ? 'Every page is on this device.' : 'Copying pages to this device…';
}
store.addEventListener('offline', showOfflineStatus);

// ---------- Reminders (Web Push) ----------
async function setupReminders() {
  const sec = $('[data-reminders]', main);
  if (!sec) return;
  const status = $('[data-push-status]', sec);
  const on = $('[data-act="push-on"]', sec);
  const off = $('[data-act="push-off"]', sec);
  const test = $('[data-act="push-test"]', sec);
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (!supported) {
    on.hidden = true;
    status.textContent = /iPhone|iPad/.test(navigator.userAgent) && !standalone
      ? 'On an iPhone: Share › Add to Home Screen, open Dogear from there, then turn reminders on.'
      : 'This browser can\'t show reminders.';
    return;
  }
  const reg = await navigator.serviceWorker.ready;
  const show = async () => {
    const sub = await reg.pushManager.getSubscription();
    on.hidden = !!sub; off.hidden = !sub; test.hidden = !sub;
    status.textContent = Notification.permission === 'denied' ? 'Notifications are blocked for Dogear in this browser\'s settings.'
      : sub ? 'On for this device.' : 'Off for this device.';
  };
  on.onclick = async () => {
    on.disabled = true;
    try {
      if ((await Notification.requestPermission()) !== 'granted') { await show(); return; }
      const { key } = await api('GET', '/api/v1/push/key');
      const raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((key.length + 3) % 4)), (c) => c.charCodeAt(0));
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
      const name = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'Computer';
      await api('POST', '/api/v1/push/subscribe', { subscription: sub.toJSON(), name });
      toast('Reminders are on for this device');
    } catch (err) { toast(`Couldn't turn reminders on: ${err.message}`); }
    on.disabled = false;
    show();
  };
  off.onclick = async () => {
    const sub = await reg.pushManager.getSubscription();
    if (sub) { await api('POST', '/api/v1/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
    show();
  };
  test.onclick = async () => {
    try { const r = await api('POST', '/api/v1/push/test'); toast(r.sent ? 'Sent. It should appear in a few seconds.' : 'No device got it. Turn reminders off and on again.'); }
    catch (err) { toast(err.message); }
  };
  show();
}

// ---------- Linked phones and tablets ----------
async function loadDevices() {
  const list = $('.de-devices', main);
  if (!list) return;
  try {
    const { devices } = await api('GET', '/api/v1/devices');
    list.innerHTML = devices.length ? devices.map((d) => `<li data-id="${esc(d.id)}"><span class="de-dev-name">${esc(d.name)}</span>
      <span class="muted small">Linked ${esc(dateTime(d.created_at))} · ${d.last_used_at ? `last used ${esc(relTime(d.last_used_at))}` : 'not used yet'}</span>
      <button type="button" class="btn small danger" data-act="unlink">Remove</button></li>`).join('') : '<li class="muted small">No devices linked yet.</li>';
  } catch (err) { list.innerHTML = `<li class="muted small">${esc(err.message)}</li>`; }
  list.onclick = async (e) => {
    const b = e.target.closest('[data-act="unlink"]');
    if (!b) return;
    const li = b.closest('li');
    if (!(await confirmDialog('Remove this device?', `${$('.de-dev-name', li).textContent} is signed out at once. Your notes stay in your account.`, { ok: 'Remove', danger: true }))) return;
    try { await api('DELETE', `/api/v1/devices/${li.dataset.id}`); loadDevices(); } catch (err) { toast(err.message); }
  };
  $('[data-act="link-device"]', main).onclick = linkDevice;
}

async function linkDevice() {
  const name = await promptDialog('Link a device', { label: 'Device name', value: 'iPhone', ok: 'Make a link code' });
  if (!name) return;
  let out;
  try { out = await api('POST', '/api/v1/devices', { name }); } catch (err) { toast(err.message); return; }
  const { default: qrcode } = await import('/assets/vendor/qrcode-generator.2.0.4.js');
  const qr = qrcode(0, 'M');
  qr.addData(out.pair);
  qr.make();
  const dlg = h(`<dialog class="de-dialog de-pair"><h2>Scan with the Dogear app</h2>
    <p class="muted small">Open Dogear on ${esc(name)} and tap <b>Scan link code</b>. This code works once: it is shown only now.</p>
    <div class="de-qr">${qr.createSvgTag({ cellSize: 5, margin: 4, scalable: true })}</div>
    <details><summary class="small">Can't scan? Copy the code instead</summary><div class="de-share-link"><input readonly aria-label="Link code" value="${esc(out.pair)}"><button type="button" class="btn small" data-copy>Copy</button></div></details>
    <div class="de-dialog-actions"><button type="button" class="btn primary" data-close>Done</button></div></dialog>`);
  document.body.append(dlg);
  dlg.querySelector('[data-copy]').onclick = async () => { await navigator.clipboard.writeText(out.pair); toast('Copied'); };
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
  dlg.addEventListener('close', () => { dlg.remove(); loadDevices(); });
  dlg.showModal();
}

// ---------- Share, history ----------
// A Leash board from Park becomes a database: one row per card, its list as Status.
async function importLeash(anchor) {
  let boards;
  try { boards = (await api('GET', '/api/v1/park/leash')).boards; } catch (err) {
    toast(err.code === 'not_set_up' ? 'Park is not connected yet (see the README)' : err.message || 'Park could not be reached');
    return;
  }
  if (!boards.length) { toast('There are no Leash boards in Park yet'); return; }
  menu(anchor, boards.map((b) => ({ label: b.title || 'Untitled board', icon: ICONS.board, onClick: async () => {
    toast('Importing…', { ms: 60000 });
    try {
      const out = await api('POST', `/api/v1/park/leash/${encodeURIComponent(b.id)}/import`, {});
      await store.sync();
      toast(`Imported ${out.rows} card(s)`);
      openPage(out.page.id);
    } catch (err) { toast(`Import failed: ${err.message}`); }
  } })));
}

async function importVikunja(file, includeDone) {
  toast('Importing from Vikunja…', { ms: 60000 });
  try {
    const out = await api('POST', `/api/v1/import/vikunja?done=${includeDone ? 1 : 0}&tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || '')}`,
      file, { raw: true, headers: { 'content-type': file.type || 'application/octet-stream' } });
    await tasks.sync();
    const left = [out.skipped.attachments && `${out.skipped.attachments} attachment(s)`, out.skipped.assignees && `${out.skipped.assignees} assignee(s)`].filter(Boolean);
    toast(`Imported ${out.tasks} task(s) (${out.open} open) in ${out.projects} project(s)${left.length ? `. Not brought over: ${left.join(', ')}` : ''}`, { ms: 10000 });
    go('/tasks');
  } catch (err) { toast(`Import failed: ${err.message}`, { ms: 10000 }); }
}

async function loadKeys() {
  const list = $('.de-keys', main);
  if (!list) return;
  try {
    const { keys } = await api('GET', '/api/v1/keys');
    list.innerHTML = keys.length ? keys.map((k) => `<li data-id="${esc(k.id)}"><span class="de-dev-name">${esc(k.name)}</span>
      <span class="muted small">${k.scope === 'calendar' ? 'Adds calendar events' : k.scope === 'list' ? `One list: ${esc(k.list || 'deleted')}` : 'Tasks'} · made ${esc(dateTime(k.created_at))} · ${k.last_used_at ? `last used ${esc(relTime(k.last_used_at))}` : 'not used yet'}</span>
      <button type="button" class="btn small danger" data-act="revoke">Remove</button></li>`).join('') : '<li class="muted small">No API keys yet.</li>';
  } catch (err) { list.innerHTML = `<li class="muted small">${esc(err.message)}</li>`; }
  list.onclick = async (e) => {
    const b = e.target.closest('[data-act="revoke"]');
    if (!b) return;
    const li = b.closest('li');
    if (!(await confirmDialog('Remove this API key?', `Anything using "${$('.de-dev-name', li).textContent}" stops working at once.`, { ok: 'Remove', danger: true }))) return;
    try { await api('DELETE', `/api/v1/keys/${li.dataset.id}`); loadKeys(); } catch (err) { toast(err.message); }
  };
  $('[data-act="new-key"]', main).onclick = newKey;
}

// -> { name, scope, list_id } or null.
function askKey() {
  // Every collection, shared spaces first: a family list is what this is for.
  const lists = [...tasks.projects.values()].filter((p) => !p.archived).map((p) => ({ ...p, sp: store.spaceInfo(p.space_id) }))
    .sort((a, b) => (a.sp && a.sp.kind === 'personal' ? 1 : 0) - (b.sp && b.sp.kind === 'personal' ? 1 : 0) || a.name.localeCompare(b.name));
  return new Promise((resolve) => {
    const d = h(`<dialog class="de-dialog"><form method="dialog"><h2>Make an API key</h2>
      <label class="field">It can<select name="scope"><option value="tasks">Add, list and tick off tasks</option><option value="calendar">Add calendar events</option>${lists.length ? '<option value="list">Use one to-do list</option>' : ''}</select></label>
      <label class="field" data-list hidden>List<select name="list_id">${lists.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.sp ? ` (${esc(p.sp.name)})` : ''}</option>`).join('')}</select></label>
      <label class="field">Name<input name="name" maxlength="60" autocomplete="off" value="Shortcuts"></label>
      <div class="de-dialog-actions"><button type="button" class="btn" data-cancel>Cancel</button><button class="btn primary" value="yes">Make key</button></div></form></dialog>`);
    const f = d.querySelector('form');
    const scope = f.elements.namedItem('scope');
    const name = f.elements.namedItem('name');
    // The suggested name follows the choice until someone types their own.
    scope.onchange = () => {
      if (['Shortcuts', 'Home Assistant', ''].includes(name.value)) name.value = scope.value === 'tasks' ? 'Shortcuts' : 'Home Assistant';
      d.querySelector('[data-list]').hidden = scope.value !== 'list';
    };
    d.querySelector('[data-cancel]').onclick = () => d.close('no');
    d.addEventListener('close', () => { resolve(d.returnValue === 'yes' ? { name: name.value, scope: scope.value, ...(scope.value === 'list' ? { list_id: f.elements.namedItem('list_id').value } : {}) } : null); d.remove(); });
    document.body.append(d);
    d.showModal();
  });
}

async function newKey() {
  const want = await askKey();
  if (!want) return;
  let out;
  try { out = await api('POST', '/api/v1/keys', want); } catch (err) { toast(err.message); return; }
  const dlg = h(`<dialog class="de-dialog de-pair"><h2>Your API key</h2>
    <p class="muted small">Copy it now: it is shown only once. Anyone with it can ${want.scope === 'calendar' ? 'add events to your calendars' : want.scope === 'list' ? `see and change everything on the list "${esc(out.key.list)}"` : 'add, see and tick off your tasks'}, so keep it private.</p>
    <div class="de-share-link"><input readonly aria-label="API key" value="${esc(out.secret)}"><button type="button" class="btn small" data-copy>Copy</button></div>
    <p class="muted small">Address: <code>${esc(out.base)}</code></p>
    <div class="de-dialog-actions"><button type="button" class="btn primary" data-close>Done</button></div></dialog>`);
  document.body.append(dlg);
  dlg.querySelector('[data-copy]').onclick = async () => { await navigator.clipboard.writeText(out.secret); toast('Copied'); };
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
  dlg.addEventListener('close', () => { dlg.remove(); loadKeys(); });
  dlg.showModal();
}

// ---------- Settings, import, export ----------
export function showSettings() {
  closeCurrent();
  document.title = 'Settings · Dogear';
  const t = store.totals;
  const lim = store.limits;
  const pct = (a, b) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0);
  const mb = (n) => `${(n / 1024 / 1024).toFixed(n > 100 * 1024 * 1024 ? 0 : 1)} MB`;
  main.innerHTML = `<div class="de-pagebar"><button type="button" class="icon-btn de-menu-btn" data-act="side" aria-label="Show the sidebar">${ICONS.menu}</button><nav class="de-crumbs"><span class="de-crumb current">${ICONS.settings} Settings</span></nav></div>
    <div class="de-panel de-settings">
      <h1>Settings</h1>
      <nav class="de-tabs" role="tablist" aria-label="Settings sections">
        <button type="button" role="tab" data-pane-btn="general">General</button>
        <button type="button" role="tab" data-pane-btn="transfer">Import and export</button>
        ${IN_APP ? '' : `<button type="button" role="tab" data-pane-btn="connect">${store.isOwner ? 'Devices and API keys' : 'Devices'}</button>`}
        ${store.isOwner ? '<button type="button" role="tab" data-pane-btn="storage">Storage</button>' : ''}
      </nav>

      <div data-pane="general" role="tabpanel">
      <section class="de-card"><h2>Appearance</h2><p class="muted small">Saved on this device. Light or dark follows your device. The theme button in the apps menu (top right) can force light or dark in all your apps for a few hours.</p>
        <label class="field">Font<select data-set="font"><option value="sans">Sans serif</option><option value="serif">Serif</option><option value="mono">Monospace</option></select></label>
        <label class="de-switch"><input type="checkbox" data-set="wide"><span>Full width pages</span></label>
        <label class="de-switch"><input type="checkbox" data-set="small"><span>Smaller text</span></label></section>
      <section class="de-card"><h2>Tasks</h2>
        <label class="field">When nothing is due today, My tasks also shows<select data-undated><option value="inbox">Inbox tasks</option><option value="all">Inbox and every collection</option><option value="none">Nothing more</option></select></label>
        <p class="muted small">Only tasks without a date. Saved with your account, so it's the same on every device.</p></section>
      <section class="de-card"><h2>Offline</h2>
        <label class="de-switch"><input type="checkbox" data-set="offline"><span>Keep every page on this device, so all of them open offline</span></label>
        <p class="muted small" data-offline-status></p></section>
      <section class="de-card" data-reminders ${IN_APP || !store.isOwner ? 'hidden' : ''}><h2>Reminders</h2><p class="muted small">Tasks with a time send a notification at that time to each device where reminders are on.</p>
        <p class="small" data-push-status></p>
        <div class="de-row"><button type="button" class="btn" data-act="push-on">Turn on reminders on this device</button>
        <button type="button" class="btn" data-act="push-off" hidden>Turn off on this device</button>
        <button type="button" class="btn ghost" data-act="push-test" hidden>Send a test</button></div></section>
      <section class="de-card"><h2>Keyboard</h2><p class="muted small">Press <kbd>?</kbd> anywhere for every shortcut. The essentials: <kbd>Ctrl</kbd>+<kbd>K</kbd> find, <kbd>Alt</kbd>+<kbd>N</kbd> new page, <kbd>/</kbd> in a block for the block menu, <kbd>[[</kbd> to link a page.</p></section>
      </div>

      <div data-pane="transfer" role="tabpanel" hidden>
      <section class="de-card"><h2>Import</h2>
        <ul class="de-choices">
          <li><div><strong>Files</strong><p class="muted small">Markdown, CSV (becomes a database), a .zip of those (folders become nested pages) or a Dogear backup. They go under a new "Imported" page.</p></div>
            <button type="button" class="btn" data-act="import">${ICONS.import} Choose files…</button></li>
          <li ${store.isOwner ? '' : 'hidden'}><div><strong>Vikunja tasks</strong><p class="muted small">The zip from Vikunja's "Export your data". Importing it again updates those tasks instead of copying them.</p>
            <label class="de-switch inline small"><input type="checkbox" checked data-vk-done><span>Include finished tasks</span></label></div>
            <button type="button" class="btn" data-act="import-vikunja">${ICONS.import} Choose zip…</button>
            <input type="file" accept=".zip,.json,application/zip,application/json" data-vk-file hidden></li>
          <li ${store.isOwner ? '' : 'hidden'}><div><strong>Leash board</strong><p class="muted small">A board from Park becomes a database with a board view.</p></div>
            <button type="button" class="btn" data-act="import-leash">${ICONS.board} Pick a board…</button></li>
        </ul></section>
      <section class="de-card"><h2>Export</h2><p class="muted small">Everything as a .zip: one Markdown file per page, a CSV per database, your pictures and files, and a full backup that Import can read back.</p>
        <div class="de-row"><button type="button" class="btn" data-act="export">${ICONS.export} Export everything</button> <label class="de-switch inline"><input type="checkbox" checked data-files><span>Include pictures and files</span></label></div></section>
      </div>

      <div data-pane="connect" role="tabpanel" hidden>
      <section class="de-card" data-devices ${IN_APP ? 'hidden' : ''}><h2>iPhone and iPad</h2><p class="muted small">Link the Dogear app on a phone or tablet. Each device gets its own key, so removing one signs only that device out.</p>
        <ul class="de-devices"></ul>
        <button type="button" class="btn" data-act="link-device">${ICONS.plus} Link a device…</button></section>
      <section class="de-card" data-keys ${IN_APP || !store.isOwner ? 'hidden' : ''}><h2>API keys</h2><p class="muted small">For Shortcuts, Zapier, IFTTT, n8n, Home Assistant or your own scripts. A key can use your tasks, use one to-do list, or only add calendar events, never anything else.</p>
        <ul class="de-devices de-keys"></ul>
        <button type="button" class="btn" data-act="new-key">${ICONS.plus} Make an API key…</button>
        <details class="small de-api-more"><summary>How to use a key</summary><p class="muted">Address <code>${esc(location.origin)}/api/ext/v1</code>, header <code>Authorization: Bearer dgk_…</code></p><pre class="de-api-help">With a tasks key:
GET  /tasks?view=today      today and overdue
GET  /tasks?view=upcoming   the next 7 days
     (also view=overdue, inbox, open; &amp;project=Home; &amp;tz=Australia/Melbourne)
POST /tasks                 {"text": "Buy milk tomorrow 5pm #Home @shops p1"}
     or {"title": "…", "due": "2026-12-24", "time": "09:00", "project": "Home"}
POST /tasks/ID/complete     tick off (a repeating task moves on)
POST /tasks/ID/reopen
GET  /projects

With a calendar key:
POST /events                {"title": "Dentist", "date": "2027-01-20", "time": "15:30", "calendar": "Family"}
     also end_date, end_time, place, notes, reminders (minutes before); no time = all day

With a key for one list:
GET    /list                its open items, and those ticked off in the last day
POST   /list/items          {"title": "Milk", "due": "2027-01-20", "time": "09:00", "notes": "…"}
PATCH  /list/items/ID       any of title, notes, due, time, done (true or false)
DELETE /list/items/ID</pre></details></section>
      </div>

      <div data-pane="storage" role="tabpanel" hidden>
      <section class="de-card"><h2>Storage</h2>${t && lim ? `
        <div class="de-meter"><span>Pages</span><meter min="0" max="100" low="70" high="90" value="${pct(t.pages, lim.pages)}"></meter><span>${t.pages.toLocaleString()} of ${lim.pages.toLocaleString()}</span></div>
        <div class="de-meter"><span>Text</span><meter min="0" max="100" low="70" high="90" value="${pct(t.bytes, lim.totalBytes)}"></meter><span>${mb(t.bytes)} of ${mb(lim.totalBytes)}</span></div>
        <div class="de-meter"><span>Files</span><meter min="0" max="100" low="70" high="90" value="${pct(t.file_bytes, lim.totalFileBytes)}"></meter><span>${mb(t.file_bytes)} of ${(lim.totalFileBytes / 1024 ** 3).toFixed(0)} GB · ${t.files} files</span></div>` : '<p class="muted">Connect to see storage.</p>'}</section>
      <section class="de-card"><h2>Sync</h2><p class="muted small">Waiting to sync: ${store.pendingCount()} change(s). Last synced ${store.lastSync ? relTime(store.lastSync) : 'not yet'}.</p></section>
      </div>
    </div>`;
  $('[data-set="font"]', main).value = settings.font;
  const und = $('[data-undated]', main);
  und.value = tasks.goals().undated || 'inbox';
  und.onchange = () => { tasks.setGoals({ undated: und.value }); toast('Saved'); };
  $('[data-set="wide"]', main).checked = settings.wide;
  $('[data-set="small"]', main).checked = settings.small;
  $('[data-set="offline"]', main).checked = !!settings.offline;
  showOfflineStatus();
  // Tabs: the last one used opens again.
  const tabBtns = [...main.querySelectorAll('[data-pane-btn]')];
  const pick = (name) => {
    if (!tabBtns.some((b) => b.dataset.paneBtn === name)) name = 'general';
    main.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== name; });
    tabBtns.forEach((b) => { b.setAttribute('aria-selected', String(b.dataset.paneBtn === name)); b.tabIndex = b.dataset.paneBtn === name ? 0 : -1; });
    sessionStorage.setItem('dogear:settings-tab', name);
  };
  const tabs = $('.de-tabs', main);
  tabs.addEventListener('click', (e) => { const b = e.target.closest('[data-pane-btn]'); if (b) pick(b.dataset.paneBtn); });
  tabs.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = tabBtns.indexOf(document.activeElement);
    const next = tabBtns[(i + (e.key === 'ArrowRight' ? 1 : tabBtns.length - 1)) % tabBtns.length];
    pick(next.dataset.paneBtn); next.focus();
  });
  pick(sessionStorage.getItem('dogear:settings-tab') || 'general');
  $('.de-panel', main).addEventListener('change', (e) => {
    const k = e.target.dataset.set;
    if (!k) return;
    settings[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    saveSettings();
  });
  $('[data-act="import"]', main).addEventListener('click', () => {
    const input = h('<input type="file" multiple accept=".md,.markdown,.txt,.csv,.zip,.json" hidden>');
    document.body.append(input);
    input.addEventListener('change', async () => {
      const files = [...input.files];
      input.remove();
      if (!files.length) return;
      toast('Importing…', { ms: 60000 });
      try {
        const out = await importFiles(files, { newPage, fileUpload: uploadFile, findByTitle: (t) => findPages(t, 1).find((p) => titleOf(p).toLowerCase() === t.toLowerCase())?.id });
        toast(`Imported ${out.pages} page(s)`);
        if (out.root) openPage(out.root);
      } catch (err) { toast(`Import failed: ${err.message}`); }
    });
    input.click();
  });
  $('[data-act="import-leash"]', main).addEventListener('click', (e) => importLeash(e.target.closest('button')));
  const vkFile = $('[data-vk-file]', main);
  $('[data-act="import-vikunja"]', main).addEventListener('click', () => vkFile.click());
  vkFile.addEventListener('change', () => { if (vkFile.files[0]) importVikunja(vkFile.files[0], $('[data-vk-done]', main).checked); vkFile.value = ''; });
  $('[data-act="export"]', main).addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    b.disabled = true;
    try { await exportAll({ lookup, files: $('[data-files]', main).checked, onProgress: (t2) => toast(t2, { ms: 60000 }) }); toast('Export ready'); }
    catch (err) { toast(`Export failed: ${err.message}`); }
    b.disabled = false;
  });
  if (!IN_APP) { loadDevices(); if (store.isOwner) { loadKeys(); setupReminders(); } }
  markActive();
}
