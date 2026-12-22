// How two people are related, in plain English ("your great-aunt", "second cousin once
// removed", "father-in-law"), and the shortest chain of people between them.

const ordinal = (n) => ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][n] || `${n}th`;
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : n === 3 ? 'three times' : `${n} times`);
const greats = (n) => (n <= 0 ? '' : n === 1 ? 'great-' : n === 2 ? 'great-great-' : `${n}× great-`);

function word(sex, m, f, x) { return sex === 'M' ? m : sex === 'F' ? f : x; }

// Every ancestor of x with how many generations up (0 = x), keeping the closest.
function ancestors(tree, x, max = 30) {
  const out = new Map([[x, 0]]);
  let frontier = [x];
  for (let g = 1; g <= max && frontier.length; g++) {
    const next = [];
    for (const p of frontier) for (const q of tree.parents(p)) if (!out.has(q)) { out.set(q, g); next.push(q); }
    frontier = next;
  }
  return out;
}

// Blood relationship of b to a: { a: gens from a up, b: gens from b up, via, half } or null.
function blood(tree, a, b) {
  if (a === b) return { a: 0, b: 0, via: a };
  const A = ancestors(tree, a);
  const B = ancestors(tree, b);
  let best = null;
  for (const [x, gb] of B) {
    if (!A.has(x)) continue;
    const ga = A.get(x);
    if (!best || ga + gb < best.a + best.b) best = { a: ga, b: gb, via: x };
  }
  if (!best) return null;
  // Half siblings/cousins: the common ancestor's partner isn't also a common ancestor.
  if (best.a > 0 && best.b > 0) {
    const both = [...A.keys()].filter((x) => B.has(x) && A.get(x) === best.a && B.get(x) === best.b);
    best.half = both.length < 2;
  }
  return best;
}

function name(r, sex) {
  const { a, b, half } = r;
  const h = half ? 'half-' : '';
  if (a === 0 && b === 0) return 'the same person';
  if (a === 0) { // b is a descendant of a
    if (b === 1) return word(sex, 'son', 'daughter', 'child');
    if (b === 2) return word(sex, 'grandson', 'granddaughter', 'grandchild');
    return `${greats(b - 2)}${word(sex, 'grandson', 'granddaughter', 'grandchild')}`;
  }
  if (b === 0) { // b is an ancestor of a
    if (a === 1) return word(sex, 'father', 'mother', 'parent');
    if (a === 2) return word(sex, 'grandfather', 'grandmother', 'grandparent');
    return `${greats(a - 2)}${word(sex, 'grandfather', 'grandmother', 'grandparent')}`;
  }
  if (a === 1 && b === 1) return `${h}${word(sex, 'brother', 'sister', 'sibling')}`;
  if (a === 1) { // b descends from a's sibling
    const w = word(sex, 'nephew', 'niece', 'nibling');
    return `${h}${greats(b - 2)}${w}`;
  }
  if (b === 1) { // b is a sibling of a's ancestor
    const w = word(sex, 'uncle', 'aunt', 'pibling');
    return `${h}${greats(a - 2)}${w}`;
  }
  const degree = Math.min(a, b) - 1;
  const removed = Math.abs(a - b);
  return `${h}${ordinal(degree)} cousin${removed ? ` ${times(removed)} removed` : ''}`;
}

// What b is to a, e.g. "great-aunt". Includes in-laws and step-relations one marriage away.
export function relationship(tree, a, b) {
  if (!a || !b) return null;
  if (a === b) return { text: 'the same person', kind: 'self' };
  const sex = (x) => { const p = tree.person(x); return p ? p.sex : 'U'; };
  const r = blood(tree, a, b);
  if (r) return { text: name(r, sex(b)), kind: 'blood', common: r.via, gens: r };
  // b is a spouse of a, or a spouse of a's relative ("husband of your cousin").
  for (const s of tree.spouses(b)) {
    if (s === a) return { text: word(sex(b), 'husband', 'wife', 'spouse'), kind: 'spouse' };
  }
  for (const s of tree.spouses(a)) {
    const r2 = blood(tree, s, b);
    if (!r2) continue;
    const base = name(r2, sex(b));
    if (r2.a === 1 && r2.b === 0) return { text: `${word(sex(b), 'father', 'mother', 'parent')}-in-law`, kind: 'inlaw' };
    if (r2.a === 1 && r2.b === 1) return { text: `${word(sex(b), 'brother', 'sister', 'sibling')}-in-law`, kind: 'inlaw' };
    if (r2.a === 0 && r2.b === 1) return { text: `step${word(sex(b), 'son', 'daughter', 'child')}`, kind: 'step' };
    return { text: `${word(sex(s), 'husband', 'wife', 'spouse')}'s ${base}`, kind: 'inlaw' };
  }
  for (const s of tree.spouses(b)) {
    const r2 = blood(tree, a, s);
    if (!r2) continue;
    if (r2.a === 0 && r2.b === 1) return { text: `${word(sex(b), 'son', 'daughter', 'child')}-in-law`, kind: 'inlaw' };
    if (r2.a === 1 && r2.b === 1) return { text: `${word(sex(b), 'brother', 'sister', 'sibling')}-in-law`, kind: 'inlaw' };
    if (r2.a === 1 && r2.b === 0) return { text: `step${word(sex(b), 'father', 'mother', 'parent')}`, kind: 'step' };
    return { text: `${word(sex(b), 'husband', 'wife', 'spouse')} of ${word(sex(s), 'his', 'her', 'their')} ${name(r2, sex(s))}`.replace(/ of (his|her|their) /, ' of your '), kind: 'inlaw' };
  }
  const p = path(tree, a, b);
  return p ? { text: `related through ${p.length - 2} ${p.length - 2 === 1 ? 'person' : 'people'}`, kind: 'distant' } : null;
}

// The shortest chain of people from a to b (parents, children and spouses as steps), or null.
export function path(tree, a, b, max = 40, { blocked = null, blood = false } = {}) {
  if (a === b) return [a];
  const prev = new Map([[a, null]]);
  let frontier = [a];
  for (let d = 0; d < max && frontier.length; d++) {
    const next = [];
    for (const x of frontier) {
      for (const y of [...tree.parents(x), ...tree.children(x), ...(blood ? [] : tree.spouses(x))]) {
        if (prev.has(y) || (blocked && blocked.has(y) && y !== b)) continue;
        prev.set(y, x);
        if (y === b) {
          const out = [b];
          let c = x;
          while (c) { out.unshift(c); c = prev.get(c); }
          return out;
        }
        next.push(y);
      }
    }
    frontier = next;
  }
  return null;
}

// Several different ways two people are connected, shortest first: block each person on a
// path found so far, one at a time, and look again.
export function paths(tree, a, b, { limit = 6, blood = false } = {}) {
  const first = path(tree, a, b, 40, { blood });
  if (!first) return [];
  const found = [first]; const keys = new Set([first.join('>')]);
  const queue = [first];
  let tries = 0;
  while (queue.length && found.length < limit && tries < 200) {
    const p = queue.shift();
    for (let i = 1; i < p.length - 1 && found.length < limit; i++) {
      tries++;
      const q = path(tree, a, b, 40, { blood, blocked: new Set([p[i]]) });
      if (q && !keys.has(q.join('>'))) { keys.add(q.join('>')); found.push(q); queue.push(q); }
    }
  }
  return found.sort((x, y) => x.length - y.length);
}

// The step between two neighbours in a chain: "father", "daughter", "wife"...
export function step(tree, from, to) {
  const sex = (tree.person(to) || {}).sex;
  if (tree.parents(from).includes(to)) return word(sex, 'father', 'mother', 'parent');
  if (tree.children(from).includes(to)) return word(sex, 'son', 'daughter', 'child');
  if (tree.spouses(from).includes(to)) return word(sex, 'husband', 'wife', 'spouse');
  return 'relative';
}
