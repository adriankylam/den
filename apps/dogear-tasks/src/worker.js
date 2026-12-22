// Dogear Tasks: see wrangler.jsonc and README. Everything here is reached through bindings.
export { DogearTasks } from './entry.js';
export { Reminders } from './reminders.js';

// No public address; if a route is ever added by mistake, answer nothing useful.
export default {
  fetch() { return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } }); },
};
