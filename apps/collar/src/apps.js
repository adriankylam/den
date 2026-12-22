// The apps that use Collar and the role names each one understands, lowest first. Collar only
// stores role strings; each app decides what a role may do (and its own extra rules such as
// Pedigree's living-people privacy). Kennel's People tab reads this list for its pickers.
// Add an app here, then give its Worker a service binding with props { app: '<id>' }.

export const APPS = {
  pedigree: {
    name: 'Pedigree',
    url: 'https://pedigree.adrianlam.com/', // domain not final yet
    scope: 'tree', // scope = a tree id, '*' = every tree
    roles: ['viewer', 'member', 'editor', 'reviewer', 'manager'],
  },
  dogear: {
    name: 'Dogear',
    url: 'https://dogear.adrianlam.com/',
    scope: 'space', // scope = a space id ('personal:<userId>' or a shared space), '*' = all
    roles: ['viewer', 'editor', 'owner'],
    ownerToken: 'dg1_', // Adrian's own phones (the iPhone app shows owner screens for this prefix)
  },
  park: {
    name: 'Park',
    url: 'https://park.adrianlam.com/',
    scope: 'board',
    roles: ['viewer', 'editor', 'owner'],
  },
  chow: { // shown as Satchel since 18 Dec 2026 (the app id stays chow)
    name: 'Satchel',
    url: 'https://satchel.adrianlam.com/',
    scope: 'household', // scope = a household id, '*' = every household
    roles: ['viewer', 'cook', 'editor', 'owner'],
  },
  paws: {
    name: 'Paws',
    url: 'https://paws.adrianlam.com/',
    scope: 'app',
    roles: ['reader'],
  },
  schnauzer: { // only Adrian uses it: here for its linked phones, nobody can be invited
    name: 'Schnauzer',
    url: 'https://schnauzer.adrianlam.com/',
    scope: 'app',
    roles: [],
    ownerOnly: true,
    ownerToken: 'sz1_',
  },
};

// App-wide admin: a grant of this role at scope '*' (the owner is admin everywhere).
export const ADMIN_ROLE = 'admin';

export function appRoles(app) {
  const a = APPS[app];
  if (a && a.ownerOnly) return [];
  return a ? [...a.roles, ADMIN_ROLE] : null;
}

// The highest of several role names for an app, by its declared order (admin on top).
export function highestRole(app, roles) {
  const order = appRoles(app) || [];
  let best = null;
  for (const r of roles) if (order.indexOf(r) > order.indexOf(best)) best = r;
  return best;
}
