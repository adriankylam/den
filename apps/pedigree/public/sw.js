// Offline: the shared engine caches the app shell (never /api/, so family data stays in
// IndexedDB only, and only what this person may see).
self.MINI_SW = { name: 'pedigree', version: 'v2', pages: ['/'], files: ['/manifest.webmanifest'] };
importScripts('/shared/mini-sw.1.0.0.js');

// Notifications (Web Push from the Worker: reviews, comments, birthdays).
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Pedigree', {
    body: d.body || '', tag: d.tag, renotify: !!d.tag, data: { url: d.url || '/#/notifications' },
    icon: '/icons/icon-192.v3.png', badge: '/icons/icon-192.v3.png',
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) { await w.focus(); return w.navigate ? w.navigate(url).catch(() => null) : null; }
    }
    return self.clients.openWindow(url);
  })());
});
