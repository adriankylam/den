// Kibble offline support, through the shared service worker engine
// (shared/mini-sw.X.Y.Z.js, from the mini-apps template; see its README,
// "Offline"). All the games are saved on install, so the whole app works
// without a connection.
//
// Versioned paths (js/, css/, assets/<version>/, shared/, common/,
// icons/*.vN.*) come from the cache; pages go to the network first and fall
// back to the saved copy offline, so an update is never hidden behind a stale
// copy. An unknown path falls back to its game, or Fetch. /api/ (sync across
// devices) is never cached. The live shared stylesheet is network-first with
// the last copy offline; the app switcher's list is never cached.
//
// The engine also finds the files each page loads, so FILES only has to name
// what pages pull in from scripts (module imports, word lists, manifest icons).
// Changing FILES or the template version reinstalls the worker; files the
// pages no longer use are pruned, so VERSION only needs a bump to start afresh.
self.MINI_SW = {
  name: 'kibble',
  version: '1.19.4',
  pages: ['/', '/letters/', '/sudoku/', '/nonograms/', '/minesweeper/', '/solitaire/', '/mahjong/', '/2048/'],
  files: [
    '/', '/2048/', '/sudoku/', '/manifest.v10.webmanifest', '/favicon.ico',
    '/css/style.v7.css', '/js/app.v6.js', '/js/words.v1.js',
    '/2048/assets/1.4.0/style.css', '/2048/assets/1.4.0/game.js', '/2048/assets/1.4.0/app.js',
    '/sudoku/assets/1.4.0/style.css', '/sudoku/assets/1.4.0/boards.js', '/sudoku/assets/1.4.0/app.js',
    '/letters/assets/1.3.1/style.css', '/letters/assets/1.3.1/words.js', '/letters/assets/1.3.1/letters.js', '/letters/assets/1.3.1/app.js',
    '/nonograms/assets/1.8.2/style.css', '/nonograms/assets/1.8.2/nonogram.js', '/nonograms/assets/1.8.2/puzzles.js', '/nonograms/assets/1.8.2/big.js', '/nonograms/assets/1.8.2/chapters.js', '/nonograms/assets/1.8.2/maker.js', '/nonograms/assets/1.8.2/app.js',
    '/minesweeper/assets/1.3.0/style.css', '/minesweeper/assets/1.3.0/mines.js', '/minesweeper/assets/1.3.0/app.js',
    '/solitaire/assets/1.4.0/style.css', '/solitaire/assets/1.4.0/cards.js', '/solitaire/assets/1.4.0/app.js',
    '/mahjong/assets/1.3.2/style.css', '/mahjong/assets/1.3.2/tiles.js', '/mahjong/assets/1.3.2/layouts.js', '/mahjong/assets/1.3.2/mahjong.js',
    '/mahjong/assets/1.3.2/daily.js', '/mahjong/assets/1.3.2/sound.js', '/mahjong/assets/1.3.2/app.js',
    '/shared/mini-backup.1.0.0.css', '/shared/mini.1.5.0.js', '/shared/mini-stats.1.2.0.js',
    '/common/kibble.1.2.0.css', '/common/kibble.1.3.0.js', '/common/game-head.1.1.0.css', '/common/options.1.0.0.css', '/common/options.1.1.0.js',
    '/common/sync.1.0.0.js', '/common/sync.1.0.0.css',
    '/icons/icon.v8.svg', '/icons/favicon.v8.ico', '/icons/apple-touch-icon.v8.png',
    '/icons/icon-192.v8.png', '/icons/icon-512.v8.png', '/icons/maskable-512.v8.png',
  ],
}
importScripts('/shared/mini-sw.1.0.0.js')
