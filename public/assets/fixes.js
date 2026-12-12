// Data fixes (webtrees "data fixes"): tidy-ups across the whole tree. Each one first lists what
// it would change, then sends the changes in sets of up to 100 records (they wait for review
// if your changes normally do).
import { esc, $, ICONS, toast, confirmDialog } from './ui.js';
import { state, change, atLeast, canPublish } from './store.js';
import { T, recLink, nameOf } from './fmt.js';
import { parse, write, first, all } from './gedcom.js';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
function stamp(n) {
  const d = new Date();
  n.children = n.children.filter((c) => c.tag !== 'CHAN');
  n.children.push({ tag: 'CHAN', value: '', children: [{ tag: 'DATE', value: `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`, children: [] }] });
  return n;
}
const walk = (n, fn) => { for (const c of n.children || []) { fn(c, n); walk(c, fn); } };

export const FIXES = {
  replace: {
    title: 'Search and replace',
    about: 'Change text everywhere it appears: in names, places or anywhere.',
    form: () => `<label class="field">Find<input name="find" required></label><label class="field">Replace with<input name="with"></label>
      <label class="field">In<select name="in"><option value="PLAC">Places</option><option value="NAME">Names</option><option value="NOTE">Notes</option><option value="*">Everything</option></select></label>
      <label class="pg-switch"><input type="checkbox" name="whole"> Whole words only</label><label class="pg-switch"><input type="checkbox" name="case"> Match capitals</label>`,
    run(n, o) {
      if (!o.find) return false;
      const flags = o.case ? 'g' : 'gi';
      const q = o.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(o.whole ? `\\b${q}\\b` : q, flags);
      let changed = false;
      walk(n, (c) => {
        if (o.in !== '*' && c.tag !== o.in && !(o.in === 'NAME' && ['GIVN', 'SURN', 'NICK'].includes(c.tag))) return;
        if (typeof c.value !== 'string' || /^@[^@]+@$/.test(c.value) || !re.test(c.value)) return;
        re.lastIndex = 0;
        c.value = c.value.replace(re, o.with || '');
        changed = true;
      });
      return changed;
    },
  },
  places: {
    title: 'Rename a place',
    about: 'Change one part of place names, for example "Vic" to "Victoria", wherever it appears in a place.',
    form: () => '<label class="field">Part of a place<input name="old" required placeholder="Vic"></label><label class="field">Becomes<input name="new" required placeholder="Victoria"></label>',
    run(n, o) {
      if (!o.old) return false;
      let changed = false;
      walk(n, (c) => {
        if (c.tag !== 'PLAC' || !c.value) return;
        const parts = c.value.split(',').map((p) => p.trim());
        const next = parts.map((p) => (p.toLowerCase() === o.old.toLowerCase() ? o.new : p));
        if (next.join(', ') !== parts.join(', ')) { c.value = next.join(', '); changed = true; }
      });
      return changed;
    },
  },
  deaths: {
    title: 'Mark people as dead',
    about: 'Add "died" (with no date) to people born so long ago they must have died, so they are not treated as living.',
    form: () => `<label class="field">Born more than this many years ago<input name="years" type="number" value="${Number(state.info.settings.maxAge) || 110}" min="80" max="200"></label>`,
    types: ['INDI'],
    run(n, o, x) {
      const p = T().person(x);
      const y = new Date().getFullYear() - (Number(o.years) || 110);
      if (!p || p.by == null || p.by >= y || p.dead) return false;
      if (n.children.some((c) => ['DEAT', 'BURI', 'CREM'].includes(c.tag))) return false;
      n.children.push({ tag: 'DEAT', value: 'Y', children: [] });
      return true;
    },
  },
  slashes: {
    title: 'Tidy name slashes and spaces',
    about: 'Surnames go between slashes ("John /Smith/"). This removes extra spaces and puts slashes in the usual place.',
    form: () => '',
    types: ['INDI'],
    run(n) {
      let changed = false;
      for (const nm of all(n, 'NAME')) {
        const parts = nm.value.split('/');
        if (parts.length !== 3) continue;
        const v = [parts[0].trim(), `/${parts[1].trim()}/`, parts[2].trim()].filter((x) => x && x !== '').join(' ').replace(/\s+/g, ' ');
        if (v !== nm.value) { nm.value = v; changed = true; }
      }
      return changed;
    },
  },
  duplicates: {
    title: 'Remove duplicate links',
    about: 'Links that appear twice in the same record (two lines pointing to the same family, source or picture).',
    form: () => '',
    run(n) {
      let changed = false;
      const dedupe = (node) => {
        const seen = new Set();
        const before = node.children.length;
        node.children = node.children.filter((c) => {
          if (!/^@[^@]+@$/.test(c.value || '') || (c.children || []).length) return true;
          const k = `${c.tag} ${c.value}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        if (node.children.length !== before) changed = true;
        for (const c of node.children) dedupe(c);
      };
      dedupe(n);
      return changed;
    },
  },
  emptyfacts: {
    title: 'Remove empty facts',
    about: 'Facts with nothing in them at all (no date, place, value or details), often left by other programs.',
    form: () => '',
    run(n) {
      // Only facts that mean nothing when empty ("1 DEAT" alone means "died", so it stays).
      const EMPTY_OK = new Set(['OCCU', 'RESI', 'EDUC', 'RELI', 'EVEN', 'FACT', 'CENS', 'EMIG', 'IMMI', 'NATU', 'GRAD', 'RETI', 'PROB', 'WILL', 'ORDN', 'CONF', 'NOTE', 'TITL', 'DSCR', 'NATI']);
      const before = n.children.length;
      n.children = n.children.filter((c) => !(EMPTY_OK.has(c.tag) && !c.value && !(c.children || []).length));
      return n.children.length !== before;
    },
  },
};

export function fixesTab() {
  return `<p class="muted small">Tidy-ups across the whole tree. Each one shows what it would change first.${canPublish() ? '' : ' Your changes will wait for a reviewer.'}</p>
    <div class="pg-cards">${Object.entries(FIXES).map(([id, f]) => `<details class="pg-card pg-report-card"><summary><strong>${esc(f.title)}</strong><span class="muted small">${esc(f.about)}</span></summary>
      <form data-fix="${id}">${f.form()}<button class="btn small">${ICONS.search}<span>Show what would change</span></button></form></details>`).join('')}</div>
    <div data-fixout></div>`;
}

export function wireFixes(el) {
  if (!atLeast('editor')) return;
  for (const form of el.querySelectorAll('[data-fix]')) form.onsubmit = (e) => {
    e.preventDefault();
    const id = form.dataset.fix;
    const o = Object.fromEntries(new FormData(form));
    for (const cb of form.querySelectorAll('input[type=checkbox]')) o[cb.name] = cb.checked;
    preview($('[data-fixout]', el), id, o);
  };
}

function preview(out, id, o) {
  const f = FIXES[id];
  const ops = [];
  for (const r of T().recs.values()) {
    if (r.stub || (f.types && !f.types.includes(r.type))) continue;
    const n = parse(r.gedcom);
    if (!f.run(n, o, r.xref)) continue;
    const next = write(stamp(n));
    if (next.trim() !== r.gedcom.trim()) ops.push({ op: 'put', xref: r.xref, base: r.rev, gedcom: next, before: r.gedcom });
  }
  const diff = (a, b) => { const A = a.split('\n'); const B = b.split('\n'); return [...A.filter((l) => !B.includes(l) && !/^\d CHAN|^2 DATE|^3 TIME/.test(l)).map((l) => `<div class="del">− ${esc(l)}</div>`), ...B.filter((l) => !A.includes(l) && !/^\d CHAN|^2 DATE|^3 TIME/.test(l)).map((l) => `<div class="add">+ ${esc(l)}</div>`)].slice(0, 8).join(''); };
  out.innerHTML = `<h2>${esc(f.title)}: ${ops.length} ${ops.length === 1 ? 'record' : 'records'}</h2>
    ${ops.length ? `<p><button type="button" class="btn primary" data-apply>${ICONS.check || ''}<span>Change ${ops.length} ${ops.length === 1 ? 'record' : 'records'}</span></button></p>
    <table class="pg-table"><tbody>${ops.slice(0, 300).map((op) => `<tr><td>${recLink(op.xref)}</td><td class="pg-diff small">${diff(op.before, op.gedcom)}</td></tr>`).join('')}</tbody></table>${ops.length > 300 ? `<p class="muted small">And ${ops.length - 300} more.</p>` : ''}` : '<p class="muted">Nothing to change.</p>'}`;
  out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const b = $('[data-apply]', out);
  if (b) b.onclick = async () => {
    if (!await confirmDialog(`${f.title}?`, `${ops.length} records will change. Each change can be undone from Recent changes.`, { ok: 'Change them' })) return;
    b.disabled = true;
    let done = 0;
    try {
      for (let i = 0; i < ops.length; i += 100) {
        await change(ops.slice(i, i + 100).map(({ op, xref, base, gedcom }) => ({ op, xref, base, gedcom })), `${f.title}${i ? ` (part ${i / 100 + 1})` : ''}`);
        done += Math.min(100, ops.length - i);
        b.querySelector('span').textContent = `Changed ${done} of ${ops.length}…`;
      }
      toast(`${f.title}: ${done} records changed`);
      out.innerHTML = `<p>${esc(f.title)}: ${done} records changed.</p>`;
    } catch (err) { toast(err.message); b.disabled = false; }
  };
  void nameOf; void first;
}
