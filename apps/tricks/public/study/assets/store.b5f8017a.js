/* Saved state in localStorage ("cramble:v1") and the queries the views share. */
(function () {
  'use strict';
  var KEY = 'cramble:v1';
  var Core = window.StudyCore;
  var BUILTIN = window.StudyDecks.concat(window.StudyBanks || []);

  var DEFAULTS = {
    newPerDay: 10, maxReviews: 200, reverse: false, order: 'mixed',
    autoAdvance: true, sound: false, strict: false, textSize: 'm', motion: 'system',
    quizLen: 10, quizMode: 'mc', quizDir: 'f'
  };

  function blank() { return { v: 1, decks: [], hidden: {}, cards: {}, days: {}, quiz: {}, dom: {}, exams: {}, settings: Object.assign({}, DEFAULTS) }; }

  var Store = {
    data: blank(),
    load: function () {
      var d;
      try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { d = null; }
      var b = blank();
      if (d && typeof d === 'object') {
        ['decks', 'hidden', 'cards', 'days', 'quiz', 'dom', 'exams'].forEach(function (k) { if (d[k] && typeof d[k] === 'object') b[k] = d[k]; });
        if (!Array.isArray(b.decks)) b.decks = [];
        b.settings = Object.assign({}, DEFAULTS, d.settings || {});
      }
      Store.data = b;
      return b;
    },
    save: function () {
      try { localStorage.setItem(KEY, JSON.stringify(Store.data)); return true; }
      catch (e) { document.dispatchEvent(new CustomEvent('study:savefail')); return false; }
    },
    replace: function (d) { localStorage.setItem(KEY, JSON.stringify(d)); return Store.load(); },
    clear: function () { var s = Store.data.settings; Store.data = blank(); Store.data.settings = s; Store.save(); },
    KEY: KEY,

    // ---------- Decks ----------
    all: function (withHidden) {
      var h = Store.data.hidden;
      return BUILTIN.filter(function (d) { return withHidden || !h[d.id]; }).concat(Store.data.decks);
    },
    deck: function (id) {
      for (var i = 0; i < BUILTIN.length; i++) if (BUILTIN[i].id === id) return BUILTIN[i];
      for (i = 0; i < Store.data.decks.length; i++) if (Store.data.decks[i].id === id) return Store.data.decks[i];
      return null;
    },
    addDeck: function (deck) { Store.data.decks.push(deck); Store.save(); return deck; },
    removeDeck: function (id) {
      var d = Store.deck(id); if (!d) return;
      if (d.builtin) Store.data.hidden[id] = true;
      else Store.data.decks = Store.data.decks.filter(function (x) { return x.id !== id; });
      if (!d.builtin) Object.keys(Store.data.cards).forEach(function (k) { if (k.indexOf(id + '|') === 0) delete Store.data.cards[k]; });
      delete Store.data.quiz[id];
      if (!d.builtin) { delete Store.data.dom[id]; delete Store.data.exams[id]; }
      Store.save();
    },
    copyDeck: function (id) {
      var d = Store.deck(id);
      var copy = Core.cleanDeck(JSON.parse(Core.toJSON([d])).decks[0]);
      if (!d.builtin) copy.name += ' copy';
      return Store.addDeck(copy);
    },

    // ---------- Progress ----------
    // Each card has a forward state ("f": front shown) and, with reverse cards on, a reverse one ("r").
    key: function (deckId, cardId, dir) { return deckId + '|' + cardId + '|' + (dir || 'f'); },
    state: function (deckId, cardId, dir) { return Store.data.cards[Store.key(deckId, cardId, dir)] || null; },
    dirs: function (card) { return Store.data.settings.reverse && !(card && Core.isQ(card)) ? ['f', 'r'] : ['f']; },

    counts: function (deck, today) {
      var out = { total: 0, due: 0, fresh: 0, learning: 0, young: 0, mature: 0 };
      deck.cards.forEach(function (c) {
        Store.dirs(c).forEach(function (dir) {
          var s = Store.state(deck.id, c.id, dir), st = Core.stage(s);
          out.total++;
          if (st === 'new') out.fresh++; else out[st]++;
          if (s && s.seen && s.due <= today) out.due++;
        });
      });
      return out;
    },

    day: function (today) {
      var k = Core.dayKey(today);
      return Store.data.days[k] || (Store.data.days[k] = { r: 0, c: 0, n: 0, q: 0, t: 0 });
    },
    peekDay: function (today) { return Store.data.days[Core.dayKey(today)] || { r: 0, c: 0, n: 0, q: 0, t: 0 }; },
    newLeft: function (today) { return Math.max(0, Store.data.settings.newPerDay - Store.peekDay(today).n); },

    // The cards to study now: everything due (oldest first, up to the review limit),
    // then new cards up to what's left of today's new-card limit.
    queue: function (decks, today, extraNew) {
      var due = [], fresh = [];
      decks.forEach(function (deck) {
        deck.cards.forEach(function (c) {
          Store.dirs(c).forEach(function (dir) {
            var s = Store.state(deck.id, c.id, dir);
            var item = { deck: deck, card: c, dir: dir };
            if (!s || !s.seen) fresh.push(item);
            else if (s.due <= today) { item.over = today - s.due; due.push(item); }
          });
        });
      });
      due.sort(function (a, b) { return b.over - a.over; });
      due = due.slice(0, Store.data.settings.maxReviews || 1e9);
      Core.shuffle(due);
      // forward cards before reverse ones, and take new cards from each deck in turn
      fresh.forEach(function (f, i) { f.order = i; });
      var seenPerDeck = {};
      fresh.forEach(function (f) { var k = f.deck.id + f.dir; f.rank = seenPerDeck[k] = (seenPerDeck[k] || 0) + 1; });
      fresh.sort(function (a, b) { return (a.dir === b.dir ? 0 : a.dir === 'f' ? -1 : 1) || a.rank - b.rank || a.order - b.order; });
      fresh = fresh.slice(0, Store.newLeft(today) + (extraNew || 0));
      if (Store.data.settings.order === 'mixed') {
        // spread new cards through the reviews
        var out = due.slice(), step = fresh.length ? Math.max(1, Math.floor((due.length + fresh.length) / fresh.length)) : 1;
        fresh.forEach(function (f, i) { out.splice(Math.min(out.length, i * step + 1), 0, f); });
        return out;
      }
      return due.concat(fresh);
    },

    grade: function (item, grade, today) {
      var k = Store.key(item.deck.id, item.card.id, item.dir);
      var before = Store.data.cards[k] || null;
      var after = Core.review(before, grade, today);
      Store.data.cards[k] = after;
      var day = Store.day(today);
      day.r++;
      if (grade > 0) day.c++;
      if (!before || !before.seen) day.n++;
      Store.save();
      return { key: k, before: before, after: after, wasNew: !before || !before.seen, grade: grade };
    },
    ungrade: function (rec, today) {
      if (rec.before) Store.data.cards[rec.key] = rec.before; else delete Store.data.cards[rec.key];
      var day = Store.day(today);
      day.r = Math.max(0, day.r - 1);
      if (rec.grade > 0) day.c = Math.max(0, day.c - 1);
      if (rec.wasNew) day.n = Math.max(0, day.n - 1);
      Store.save();
    },
    addTime: function (ms, today) { Store.day(today).t += Math.min(ms, 120000); },

    streak: function (today) {
      var n = 0, d = today;
      var active = function (day) { var x = Store.data.days[Core.dayKey(day)]; return x && (x.r || x.q); };
      if (!active(d)) d--; // today doesn't break a streak until it's over
      while (active(d)) { n++; d--; }
      return n;
    },

    // ---------- Topic areas ----------
    // Right and total answers per topic area (domain) from quizzes and exams.
    tally: function (deckId, card, ok) {
      if (!card.domain) return;
      var d = Store.data.dom[deckId] || (Store.data.dom[deckId] = {});
      var x = d[card.domain] || (d[card.domain] = { r: 0, n: 0 });
      x.n++; if (ok) x.r++;
    },
    // Topic areas for a deck: its declared domains plus any found on cards, with scores.
    domains: function (deck) {
      var seen = {}, out = [];
      (deck.domains || []).forEach(function (d) { if (!seen[d.name]) { seen[d.name] = 1; out.push({ name: d.name, weight: d.weight }); } });
      deck.cards.forEach(function (c) { if (c.domain && !seen[c.domain]) { seen[c.domain] = 1; out.push({ name: c.domain }); } });
      var score = Store.data.dom[deck.id] || {};
      out.forEach(function (d) {
        d.cards = deck.cards.filter(function (c) { return c.domain === d.name; }).length;
        var x = score[d.name]; d.r = x ? x.r : 0; d.n = x ? x.n : 0;
        d.pct = d.n ? Math.round(d.r / d.n * 100) : null;
      });
      return out;
    },
    logExam: function (deckId, rec) {
      var list = Store.data.exams[deckId] || (Store.data.exams[deckId] = []);
      list.push(rec);
      if (list.length > 30) list.splice(0, list.length - 30);
    },

    // ---------- Text for a card side ----------
    prompt: function (deck, dir) { return deck.ask ? deck.ask[dir === 'r' ? 1 : 0] : ''; },
    sides: function (item) {
      var c = item.card;
      return item.dir === 'r' ? { q: c.back, a: c.front } : { q: c.front, a: c.back };
    }
  };

  Store.load();
  window.StudyStore = Store;
})();
