// Scout offline support, through the shared service worker engine
// (shared/mini-sw.X.Y.Z.js, from the mini-apps template; see its README, "Offline").
// Every page you open is kept, so pages you have read stay readable offline. A book's
// "Save for offline" button (wiki.js) puts all of its pages and images into the same
// cache ahead of time. A page never opened shows a short "You're offline" notice.
// The editor (/edit/) and every /api/ call always go to the network.
// v2 (Dec 2026): the BookStack-style wiki; the old static guide pages are dropped.
self.MINI_SW = {
  name: 'scout',
  version: 'v2',
  pages: ['/'],
  fallback: () => null,
  skip: /^\/(?:edit|export|print)(?:\/|$)|\/export\//,
};
importScripts('/shared/mini-sw.1.0.0.js');
