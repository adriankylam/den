// Linked iPhones. A link is made on the web page (behind Access), shown once as a QR code, and
// Collar keeps only the hash of its key. The app sends the key as "Authorization: Bearer sz1_..."
// to /api/app/v1/*, which can read status and history and unlink itself, nothing else.

import { ownerDevice } from '../../../packages/kit/owner-devices.js';

const KEY = /^Bearer (sz1_[A-Za-z0-9]{40})$/;

export const cleanName = (name) => String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'iPhone';

// iPhones linked before Collar kept them are still in the Durable Object. Each moves to Collar
// when it is next seen, or when the list is opened.
export const old = (flock) => ({
  find: (hash) => flock.oldDevice(hash),
  all: () => flock.oldDevices(),
  remove: (id) => flock.removeOldDevice(id),
});

// { id, name } for a request from a linked iPhone, or null.
export async function deviceFrom(request, env, flock) {
  const key = KEY.exec(request.headers.get('authorization') || '')?.[1];
  return key ? ownerDevice(env, key, old(flock)) : null;
}

export const pairLink = (origin, key, name) => `schnauzer://pair?server=${encodeURIComponent(origin)}&token=${key}&name=${encodeURIComponent(name)}`;
