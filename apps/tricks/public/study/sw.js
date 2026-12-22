// Tricks Study offline support (scope /study/), through the shared service
// worker engine (shared/mini-sw.X.Y.Z.js, from the mini-apps template; see its
// README, "Offline"). The page and the files it loads are saved on install.
// Only the Study page itself is answered: links out to the courses or the
// other tools go to the network (the courses have their own worker at /sw.js).
// Versioned files (/study/assets/name.<hash>.ext, /assets/, /shared/,
// /icons/) are cache-first; the live shared stylesheet is network-first with
// the last copy offline; the app switcher's list is never cached.
self.MINI_SW = {
  name: 'tricks-study',
  version: 'v1',
  pages: ['/study/'],
  navigate: /^\/study\/(index\.html)?$/,
};
importScripts('/shared/mini-sw.1.0.0.js');
