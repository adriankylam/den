/* Stats: totals, a 16-week activity heatmap, the review forecast and a table per deck. */
(function () {
  'use strict';
  var Core = window.StudyCore, Store = window.StudyStore, UI = window.StudyUI;
  var $ = UI.$, esc = UI.esc;

  function render() {
    var t = Core.dayOf(), days = Store.data.days, decks = Store.all();
    var totals = { fresh: 0, learning: 0, young: 0, mature: 0, due: 0 };
    decks.forEach(function (d) { var c = Store.counts(d, t); Object.keys(totals).forEach(function (k) { totals[k] += c[k]; }); });

    var r30 = 0, c30 = 0, all = 0, mins = 0, quizzes = 0, best = 0, run = 0;
    for (var i = 0; i < 30; i++) { var x = days[Core.dayKey(t - i)]; if (x) { r30 += x.r; c30 += x.c; } }
    var keys = Object.keys(days).sort();
    keys.forEach(function (k) { all += days[k].r; mins += days[k].t; quizzes += days[k].q; });
    // longest streak
    var prev = null;
    keys.forEach(function (k) {
      if (!(days[k].r || days[k].q)) return;
      var n = Math.round(Date.parse(k) / 864e5);
      run = prev !== null && n === prev + 1 ? run + 1 : 1; prev = n; best = Math.max(best, run);
    });

    $('st-tiles').innerHTML = [
      ['Current streak', UI.plural(Store.streak(t), 'day')], ['Longest streak', UI.plural(best, 'day')],
      ['Cards learned', totals.young + totals.mature], ['Mature (3 weeks+)', totals.mature],
      ['Accuracy, 30 days', r30 ? Math.round(c30 / r30 * 100) + '%' : '–'], ['Reviews, all time', all],
      ['Quizzes', quizzes], ['Time studying', mins >= 3600000 ? (mins / 3600000).toFixed(1) + ' h' : Math.round(mins / 60000) + ' min']
    ].map(function (x) { return '<div class="tile"><span>' + x[0] + '</span><b>' + x[1] + '</b></div>'; }).join('');

    // Heatmap: 16 columns of weeks (Monday first), today in the last column.
    var dow = (new Date(t * 864e5).getUTCDay() + 6) % 7;
    var start = t - dow - 15 * 7, cells = '', active = 0;
    for (var w = 0; w < 16; w++) {
      for (var dd = 0; dd < 7; dd++) {
        var day = start + w * 7 + dd, x2 = days[Core.dayKey(day)], n = x2 ? x2.r + x2.q * 5 : 0;
        if (day > t) { cells += '<i class="future"></i>'; continue; }
        if (n) active++;
        var l = n === 0 ? 0 : n < 10 ? 1 : n < 30 ? 2 : n < 80 ? 3 : 4;
        var label = new Date(day * 864e5).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }) + ': ' + (x2 ? UI.plural(x2.r, 'review') + (x2.q ? ', ' + UI.plural(x2.q, 'quiz', 'quizzes') : '') : 'nothing');
        cells += '<i data-l="' + l + '" title="' + esc(label) + '"' + (day === t ? ' class="today"' : '') + '></i>';
      }
    }
    $('st-heat').innerHTML = cells;
    $('st-heat').setAttribute('aria-label', 'Activity heatmap: studied on ' + UI.plural(active, 'day') + ' in the last 16 weeks.');

    // Forecast: reviews due over the next 14 days (anything overdue counts today).
    var f = [];
    for (i = 0; i < 14; i++) f.push(0);
    decks.forEach(function (d) {
      d.cards.forEach(function (c) {
        Store.dirs(c).forEach(function (dir) {
          var s = Store.state(d.id, c.id, dir);
          if (s && s.seen) { var k2 = Math.max(0, s.due - t); if (k2 < 14) f[k2]++; }
        });
      });
    });
    var max = Math.max.apply(null, f.concat([1]));
    $('st-forecast').innerHTML = f.map(function (n, i) {
      var label = i === 0 ? 'Today' : i === 1 ? 'Tmrw' : new Date((t + i) * 864e5).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' });
      return '<div class="fc" title="' + esc(label) + ': ' + UI.plural(n, 'card') + '"><span class="fc-n">' + (n || '') + '</span><div class="fc-bar" data-h="' + Math.round(n / max * 100) + '"></div><span class="fc-l">' + label + '</span></div>';
    }).join('');
    $('st-forecast').querySelectorAll('.fc-bar').forEach(function (b) { b.style.height = Math.max(2, +b.dataset.h) + '%'; });

    $('st-decks').innerHTML = decks.length ? '<div class="table-scroll"><table class="data"><thead><tr><th>Deck</th><th class="num">New</th><th class="num">Learning</th><th class="num">Young</th><th class="num">Mature</th><th class="num">Due</th><th class="num">Best quiz</th></tr></thead><tbody>' +
      decks.map(function (d) {
        var c = Store.counts(d, t), q = Store.data.quiz[d.id];
        return '<tr><td><span class="dot c-' + esc(d.color || 'violet') + '"></span>' + esc(d.name) + '</td><td class="num">' + c.fresh + '</td><td class="num">' + c.learning + '</td><td class="num">' + c.young + '</td><td class="num">' + c.mature + '</td><td class="num">' + c.due + '</td><td class="num">' + (q ? q.best + '%' : '–') + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="muted small-note">Learning: missed recently or seen once. Young: due within 3 weeks. Mature: 3 weeks or more between reviews.</p>' : '<p class="empty">No decks.</p>';
  }

  window.StudyStats = { init: function () {}, show: render, hide: function () {} };
})();
