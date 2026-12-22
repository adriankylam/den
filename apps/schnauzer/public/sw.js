// Schnauzer offline support, through the shared service worker engine
// (shared/mini-sw.X.Y.Z.js, from the mini-apps template; see its README,
// "Offline"). Only the empty page shell is saved, so Schnauzer opens offline and
// says it can't reach its data. Nothing behind Cloudflare Access is ever kept
// on the device: /api/ is never cached, and a redirect to the Access sign-in
// always reaches the browser instead of a saved copy.
// Schnauzer's /assets/ names carry no hash, so they are network-first too.
self.MINI_SW = {
  name: 'schnauzer',
  version: 'v1',
  pages: ['/'],
};
importScripts('/shared/mini-sw.1.0.0.js');
