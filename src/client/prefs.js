// Reading settings (text size, width, font, line spacing, focus mode), applied before the
// page paints so it doesn't jump. Kept on this device only (localStorage).
(function () {
  try {
    var p = JSON.parse(localStorage.getItem('scout-prefs') || '{}');
    var d = document.documentElement;
    ['size', 'width', 'font', 'leading'].forEach(function (k) { if (p[k]) d.setAttribute('data-' + k, p[k]); });
    if (p.focus) d.setAttribute('data-focus', '');
  } catch (e) { /* private mode: defaults */ }
})();
