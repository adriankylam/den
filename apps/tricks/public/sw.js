// Tricks courses offline support (scope /), through the shared service worker
// engine (shared/mini-sw.X.Y.Z.js, from the mini-apps template; see its README,
// "Offline"). The courses are one page (/) with hash routes, so saving it and
// the files it loads makes every course and lesson work offline. The printable
// cheat sheets (/sheets/) are saved too. Cheat-sheet translations and Docker
// reference pages are kept once opened.
// Study and Typing have their own workers (/study/sw.js, /typing/sw.js), so
// this one leaves their pages alone. Versioned files (/assets/, /shared/,
// /icons/) are cache-first; the live shared stylesheet is network-first with
// the last copy offline; the app switcher's list is never cached.
self.MINI_SW = {
  name: 'tricks-courses',
  version: 'v1',
  pages: ['/', '/sheets/'],
  navigate: /^\/(?!study\/|typing\/)/,
  skip: /^\/(study|typing)\//,
};
importScripts('/shared/mini-sw.1.0.0.js');
