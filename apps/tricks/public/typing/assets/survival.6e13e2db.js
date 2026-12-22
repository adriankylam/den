/* Typefall survival: words close in on the core; type them to shoot them down. */
(function () {
  'use strict';

  var W = window.TF_WORDS, Store = window.TFStore;
  var $ = function (id) { return document.getElementById(id); };
  var reduceMq = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduce = { get matches() { return reduceMq.matches || Store.data.settings.motion === 'reduce'; } };
  var DIFF = { easy: [0.75, 1.3], normal: [1, 1], hard: [1.25, 0.8] };
  var FONT = 'ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, "Liberation Mono", monospace';
  var C = {
    bg0: '#10141a', bg1: '#07090c', ink: '#e7e5df', dim: 'rgba(231,229,223,.55)',
    accent: '#7ee2a8', accent2: '#4cc2ff', boss: '#f2c14e', danger: '#ff6b5e', pill: 'rgba(255,255,255,.06)'
  };

  var canvas, ctx, stage, overlay, input;
  var w = 0, h = 0, dpr = 1, scale = 1;
  var active = false, raf = 0, last = 0;
  var G = null;

  // ---------- Setup ----------
  function resize() {
    var vv = window.visualViewport;
    if (document.body.classList.contains('playing') && vv) document.documentElement.style.setProperty('--vvh', vv.height + 'px');
    var r = stage.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = Math.max(1, r.width); h = Math.max(1, r.height);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    scale = Math.max(0.62, Math.min(1.15, Math.min(w, h * 1.3) / 760));
    if (G) { G.cx = w / 2; G.cy = h * (w < 640 ? 0.66 : 0.6); }
    if (!G || G.state !== 'play') draw(0);
  }

  function newGame() {
    var mode = Store.data.settings.gmode;
    G = {
      mode: mode, state: 'play', t: 0, wave: 0, score: 0, shields: 3, combo: 0, bestCombo: 0,
      hits: 0, misses: 0, letters: 0, playTime: 0,
      enemies: [], bullets: [], parts: [], rings: [], pops: [], dust: makeDust(),
      queue: [], spawnT: 0, target: null, shake: 0, flash: 0, banner: null, aim: -Math.PI / 2, danger: 0,
      cx: w / 2, cy: h * (w < 640 ? 0.66 : 0.6), interlude: 0
    };
    nextWave();
    hideOverlay();
    setPlaying(true);
    focusInput();
  }

  function makeDust() {
    var d = [];
    for (var i = 0; i < 60; i++) d.push({ x: Math.random(), y: Math.random(), z: 0.2 + Math.random() * 0.8, p: Math.random() * 6.28 });
    return d;
  }

  // ---------- Waves ----------
  function pool(min, max) {
    var src = W.COMMON.concat(W.LONG);
    return src.filter(function (x) { return x.length >= min && x.length <= max && /^[a-z]+$/.test(x); });
  }

  function nextWave() {
    G.wave++;
    var n = G.wave, boss = n % 5 === 0, glyph = G.mode === 'glyphs';
    var count = glyph ? Math.min(14 + n * 3, 48) : Math.min(5 + n * 2, 30);
    if (boss) count = Math.ceil(count / 2);
    var df = DIFF[Store.data.settings.difficulty] || DIFF.normal;
    G.waveSpeed = ((glyph ? 46 : 36) + n * (glyph ? 5 : 4.2)) * df[0];
    G.waveGap = Math.max(glyph ? 0.28 : 0.42, (glyph ? 1.1 : 2.0) * Math.pow(0.92, n - 1)) * (boss ? 1.7 : 1) * df[1];
    var min = Math.min(2 + Math.floor(n / 3), 6), max = Math.min(4 + Math.floor(n / 2), 12);
    G.pool = pool(min, max);
    G.queue = [];
    for (var i = 0; i < count; i++) G.queue.push({ boss: false });
    if (boss) G.queue.splice(Math.min(2, G.queue.length), 0, { boss: true });
    G.spawnT = 0.9;
    G.banner = { text: boss ? 'Wave ' + n + ' · Boss' : 'Wave ' + n, sub: boss ? 'Break its shell word by word' : '', t: 0, dur: 2.2 };
  }

  function chooseText() {
    var used = {};
    G.enemies.forEach(function (e) { if (!e.doomed) used[e.text[e.typed]] = 1; });
    var t = '';
    for (var tries = 0; tries < 14; tries++) {
      t = G.mode === 'glyphs' ? 'abcdefghijklmnopqrstuvwxyz'[(Math.random() * 26) | 0] : G.pool[(Math.random() * G.pool.length) | 0];
      if (!used[t[0]]) break;
    }
    return t;
  }

  function spawn(item) {
    var e = {
      text: '', typed: 0, born: G.t, doomed: false, boss: item.boss, hit: 0, x: 0, y: 0,
      speed: G.waveSpeed * scale * (0.85 + Math.random() * 0.3),
      wob: (Math.random() - 0.5) * 30, wobF: 1 + Math.random() * 1.5, ph: Math.random() * 6.28
    };
    if (item.boss) {
      var words = W.LONG.slice().sort(function () { return Math.random() - 0.5; }).slice(0, 3 + Math.floor(G.wave / 10));
      if (G.mode === 'glyphs') words = words.map(function (x) { return x.slice(0, 5); });
      e.words = words; e.hp = words.length; e.maxHp = words.length; e.text = words[0];
      e.speed *= 0.42; e.wob = 0;
    } else e.text = chooseText();

    // start fully on screen at the edge, coming from somewhere across the top half
    var ang = e.boss ? -Math.PI / 2 + (Math.random() - 0.5) * 0.8 : Math.PI + Math.random() * Math.PI + (Math.random() - 0.5) * 0.5;
    var dir = { x: Math.cos(ang), y: Math.sin(ang) };
    ctx.font = '600 ' + ((e.boss ? 26 : G.mode === 'glyphs' ? 24 : 19) * scale) + 'px ' + FONT;
    var half = ctx.measureText(e.boss ? longest(e.words) : e.text).width / 2;
    var ix = half + 22 * scale + (e.boss ? 34 * scale : 0), iy = 22 * scale + (e.boss ? half + 34 * scale : 0);
    var tx = dir.x > 0 ? (w - ix - G.cx) / dir.x : dir.x < 0 ? (ix - G.cx) / dir.x : Infinity;
    var ty = dir.y > 0 ? (h - iy - G.cy) / dir.y : dir.y < 0 ? (iy - G.cy) / dir.y : Infinity;
    var dist = Math.max(120 * scale, Math.min(tx, ty));
    e.ang = ang; e.dir = dir; e.dist = dist; e.start = dist;
    G.enemies.push(e);
  }
  function longest(a) { return a.reduce(function (m, x) { return x.length > m.length ? x : m; }, ''); }

  // ---------- Typing ----------
  function typeChar(ch) {
    if (!G || G.state !== 'play') return;
    ch = ch.toLowerCase();
    if (!/[a-z]/.test(ch)) return;
    var t = G.target;
    if (!t) {
      var best = null;
      G.enemies.forEach(function (e) {
        if (e.doomed || e.text[0] !== ch) return;
        if (!best || e.dist - (e.boss ? 40 : 0) < best.dist) best = e;
      });
      if (!best) return miss();
      G.target = t = best;
    }
    if (t.text[t.typed] !== ch) return miss();
    t.typed++;
    G.hits++; G.letters++; G.combo++;
    if (G.combo > G.bestCombo) G.bestCombo = G.combo;
    G.score += 10 * mult();
    var final = t.typed >= t.text.length;
    fire(t, final);
    if (final) {
      t.doomed = !t.boss || t.hp <= 1;
      if (t.boss) t.pendingWord = true;
      G.target = null;
    }
  }

  function mult() { return Math.min(8, 1 + Math.floor(G.combo / 12)); }

  function miss() {
    G.misses++;
    G.combo = 0;
    G.flash = 0.25;
    if (G.target) G.target.hit = 0.25;
  }

  function release() {
    if (G && G.target) { G.target.typed = 0; G.target = null; return true; }
    return false;
  }

  function fire(target, final) {
    var a = Math.atan2(target.y - G.cy, target.x - G.cx);
    var r = 30 * scale;
    G.bullets.push({ x: G.cx + Math.cos(a) * r, y: G.cy + Math.sin(a) * r, target: target, final: final, trail: [], v: 1500 * scale });
    G.recoil = 1;
  }

  // ---------- Update ----------
  function update(dt) {
    G.t += dt;
    if (G.banner) { G.banner.t += dt; if (G.banner.t > G.banner.dur) G.banner = null; }
    G.flash = Math.max(0, G.flash - dt);
    G.shake = Math.max(0, G.shake - dt * 2.5);
    G.recoil = Math.max(0, (G.recoil || 0) - dt * 8);
    updateParticles(dt);
    if (G.state !== 'play') return;
    G.playTime += dt;

    // spawning
    if (G.queue.length) {
      G.spawnT -= dt;
      if (G.spawnT <= 0) { spawn(G.queue.shift()); G.spawnT = G.waveGap * (0.7 + Math.random() * 0.6); }
    } else if (!G.enemies.length) {
      if (!G.interlude) {
        G.interlude = 2.2;
        var bonus = 50 * G.wave;
        G.score += bonus;
        G.banner = { text: 'Wave ' + G.wave + ' cleared', sub: '+' + bonus + ' bonus', t: 0, dur: 2 };
      }
      G.interlude -= dt;
      if (G.interlude <= 0) { G.interlude = 0; nextWave(); }
    }

    // enemies
    var closest = Infinity;
    for (var i = G.enemies.length - 1; i >= 0; i--) {
      var e = G.enemies[i];
      e.hit = Math.max(0, e.hit - dt);
      if (!e.doomed && !e.pendingWord) e.dist -= e.speed * dt * (G.target === e ? 0.92 : 1);
      if (e.knock) { e.dist = Math.min(e.start, e.dist + e.knock * dt); e.knock = Math.max(0, e.knock - dt * 600); }
      var p = e.dist / e.start;
      var wob = Math.sin(G.t * e.wobF + e.ph) * e.wob * scale * p;
      e.x = G.cx + e.dir.x * e.dist - e.dir.y * wob;
      e.y = G.cy + e.dir.y * e.dist + e.dir.x * wob;
      if (!e.doomed) closest = Math.min(closest, e.dist);
      if (e.dist < 34 * scale && !e.doomed) impact(e, i);
    }
    G.danger += ((closest < 170 * scale ? 1 : 0) - G.danger) * Math.min(1, dt * 4);

    // turret aim
    var aimAt = G.target || nearest();
    if (aimAt) {
      var want = Math.atan2(aimAt.y - G.cy, aimAt.x - G.cx);
      var diff = Math.atan2(Math.sin(want - G.aim), Math.cos(want - G.aim));
      G.aim += diff * Math.min(1, dt * 14);
    }

    // bullets
    for (var b = G.bullets.length - 1; b >= 0; b--) {
      var bl = G.bullets[b], tg = bl.target;
      var dx = tg.x - bl.x, dy = tg.y - bl.y, d = Math.hypot(dx, dy), step = bl.v * dt;
      bl.trail.push({ x: bl.x, y: bl.y });
      if (bl.trail.length > 7) bl.trail.shift();
      if (d <= step || G.enemies.indexOf(tg) < 0) {
        G.bullets.splice(b, 1);
        if (G.enemies.indexOf(tg) < 0) continue;
        tg.hit = 0.12;
        sparks(tg.x, tg.y, Math.atan2(dy, dx), 5, tg.boss ? C.boss : C.accent);
        if (bl.final) landFinal(tg);
      } else { bl.x += dx / d * step; bl.y += dy / d * step; }
    }
  }

  function nearest() {
    var n = null;
    G.enemies.forEach(function (e) { if (!e.doomed && (!n || e.dist < n.dist)) n = e; });
    return n;
  }

  function landFinal(e) {
    if (e.boss) {
      e.hp--; e.pendingWord = false;
      if (e.hp > 0) {
        e.knock = 260; e.typed = 0; e.text = e.words[e.maxHp - e.hp];
        ring(e.x, e.y, C.boss, 60);
        G.shake = Math.max(G.shake, 0.25);
        return;
      }
      G.score += 300 * Math.ceil(G.wave / 5) * mult();
      if (G.shields < 3) { G.shields++; G.banner = { text: 'Shield restored', sub: '', t: 0, dur: 1.6 }; }
      explode(e, 70, C.boss);
      ring(e.x, e.y, C.boss, 160);
      G.shake = Math.max(G.shake, 0.5);
    } else {
      explode(e, 18 + e.text.length * 3, C.accent);
      ring(e.x, e.y, C.accent, 46);
    }
    var gain = e.text.length * 5 * mult();
    G.score += gain;
    G.pops.push({ x: e.x, y: e.y, text: '+' + (gain + e.text.length * 10 * mult()), t: 0 });
    G.enemies.splice(G.enemies.indexOf(e), 1);
  }

  function impact(e, i) {
    G.enemies.splice(i, 1);
    if (G.target === e) G.target = null;
    G.shields--;
    G.combo = 0;
    G.shake = 0.6;
    G.flash = 0.5;
    explode(e, 30, C.danger);
    ring(G.cx, G.cy, C.danger, 120);
    if (e.boss) G.shields = 0;
    if (G.shields <= 0) gameOver();
  }

  // ---------- Particles ----------
  function sparks(x, y, ang, n, col) {
    if (reduce.matches) n = Math.ceil(n / 3);
    for (var i = 0; i < n; i++) {
      var a = ang + Math.PI + (Math.random() - 0.5) * 1.6, s = (120 + Math.random() * 240) * scale;
      G.parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.35 + Math.random() * 0.25, age: 0, col: col, size: 1.5 + Math.random() * 1.5 });
    }
  }
  function explode(e, n, col) {
    if (reduce.matches) n = Math.ceil(n / 3);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * 6.283, s = (60 + Math.random() * 320) * scale;
      G.parts.push({ x: e.x, y: e.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5 + Math.random() * 0.6, age: 0, col: col, size: 1.5 + Math.random() * 2.5,
        ch: Math.random() < 0.35 ? e.text[(Math.random() * e.text.length) | 0] : null, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10 });
    }
  }
  function ring(x, y, col, r) { G.rings.push({ x: x, y: y, col: col, r: r * scale, age: 0, life: 0.55 }); }

  function updateParticles(dt) {
    var i, p;
    for (i = G.parts.length - 1; i >= 0; i--) {
      p = G.parts[i]; p.age += dt;
      if (p.age > p.life) { G.parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - dt * 2.4; p.vy *= 1 - dt * 2.4;
      if (p.rot != null) p.rot += p.vr * dt;
    }
    for (i = G.rings.length - 1; i >= 0; i--) { G.rings[i].age += dt; if (G.rings[i].age > G.rings[i].life) G.rings.splice(i, 1); }
    for (i = G.pops.length - 1; i >= 0; i--) { G.pops[i].t += dt; if (G.pops[i].t > 0.9) G.pops.splice(i, 1); }
  }

  // ---------- Drawing ----------
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

  function draw(dt) {
    ctx.save();
    var bg = ctx.createRadialGradient(w / 2, h * 0.6, 10, w / 2, h * 0.6, Math.max(w, h) * 0.8);
    bg.addColorStop(0, C.bg0); bg.addColorStop(1, C.bg1);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    if (!G) { drawDustStatic(); ctx.restore(); return; }

    if (G.shake && !reduce.matches) {
      var s = G.shake * G.shake * 14;
      ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
    }
    drawDust(dt);
    drawRings();
    drawCore();
    drawGuide();
    G.enemies.forEach(drawEnemy);
    drawBullets();
    drawParts();
    drawPops();
    ctx.restore();
    if (G.danger > 0.02 || G.flash > 0) drawVignette();
    drawHud();
    drawBanner();
  }

  function drawDustStatic() {
    ctx.fillStyle = 'rgba(231,229,223,.25)';
    for (var i = 0; i < 50; i++) { ctx.fillRect((i * 97) % w, (i * 53) % h, 1.2, 1.2); }
  }

  function drawDust(dt) {
    var t = G.t;
    G.dust.forEach(function (d) {
      var y = ((d.y + t * 0.012 * d.z) % 1) * h;
      var x = d.x * w + Math.sin(t * 0.3 + d.p) * 8 * d.z;
      ctx.globalAlpha = 0.12 + d.z * 0.25;
      ctx.fillStyle = C.ink;
      ctx.fillRect(x, y, d.z * 1.8, d.z * 1.8);
    });
    ctx.globalAlpha = 1;
    // slow concentric grid around the core
    ctx.strokeStyle = 'rgba(126,226,168,0.05)';
    ctx.lineWidth = 1;
    for (var r = 1; r <= 6; r++) {
      var rr = (r * 110 + (G.t * 18) % 110) * scale;
      ctx.beginPath(); ctx.arc(G.cx, G.cy, rr, 0, 6.283); ctx.stroke();
    }
  }

  function drawCore() {
    var cx = G.cx, cy = G.cy, r = 22 * scale;
    var danger = G.danger;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    var glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 4);
    glow.addColorStop(0, danger > 0.5 ? 'rgba(255,107,94,.35)' : 'rgba(126,226,168,.32)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, cy, r * 4, 0, 6.283); ctx.fill();
    ctx.restore();

    // shield arcs, one per remaining shield, slowly turning
    var rot = G.t * 0.6;
    for (var i = 0; i < 3; i++) {
      var on = i < G.shields;
      var a0 = rot + i * (6.283 / 3) + 0.18, a1 = a0 + 6.283 / 3 - 0.36;
      ctx.beginPath(); ctx.arc(cx, cy, r + 12 * scale, a0, a1);
      ctx.strokeStyle = on ? C.accent : 'rgba(255,255,255,.08)';
      ctx.lineWidth = 3 * scale;
      ctx.lineCap = 'round';
      if (on) { ctx.save(); ctx.globalAlpha = 0.18; ctx.lineWidth = 9 * scale; ctx.stroke(); ctx.restore(); }
      ctx.stroke();
    }
    // barrel
    var rec = (G.recoil || 0) * 4 * scale;
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(G.aim);
    ctx.fillStyle = '#d8f7e5';
    roundRect(ctx, r * 0.5 - rec, -3.5 * scale, r * 0.95, 7 * scale, 3 * scale); ctx.fill();
    ctx.restore();
    // body
    var body = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 1, cx, cy, r);
    body.addColorStop(0, '#f3fff8'); body.addColorStop(0.5, C.accent); body.addColorStop(1, '#2a8f58');
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(cx, cy, r * (0.72 + Math.sin(G.t * 3) * 0.02), 0, 6.283); ctx.fill();
  }

  function drawGuide() {
    var t = G.target; if (!t) return;
    ctx.save();
    ctx.setLineDash([4 * scale, 7 * scale]);
    ctx.lineDashOffset = -G.t * 40;
    ctx.strokeStyle = 'rgba(126,226,168,.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(G.cx, G.cy); ctx.lineTo(t.x, t.y); ctx.stroke();
    ctx.restore();
  }

  function drawEnemy(e) {
    var size = (e.boss ? 26 : G.mode === 'glyphs' ? 24 : 19) * scale;
    ctx.font = '600 ' + size + 'px ' + FONT;
    var tw = ctx.measureText(e.text).width;
    var padX = 10 * scale, ph = size * 1.55;
    var appear = Math.min(1, (G.t - e.born) / 0.35);
    var locked = G.target === e;
    var jx = e.hit ? (Math.random() - 0.5) * 5 * e.hit * 8 : 0;
    var x = e.x - tw / 2 + jx, y = e.y;
    ctx.save();
    ctx.globalAlpha = easeOut(appear) * (e.doomed ? 0.6 : 1);
    // pill
    var col = e.boss ? C.boss : locked ? C.accent : null;
    ctx.fillStyle = e.boss ? 'rgba(242,193,78,.12)' : locked ? 'rgba(126,226,168,.12)' : C.pill;
    roundRect(ctx, x - padX, y - ph / 2, tw + padX * 2, ph, ph / 2); ctx.fill();
    if (col) {
      ctx.strokeStyle = col; ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.save(); ctx.globalAlpha = locked ? 0.22 : 0.12; ctx.lineWidth = 6; ctx.stroke(); ctx.restore();
    }
    // proximity tick: a thin arc showing how close it is
    var p = 1 - e.dist / e.start;
    if (!e.boss && p > 0.55) {
      ctx.fillStyle = 'rgba(255,107,94,' + ((p - 0.55) * 1.6).toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(x - padX - 6 * scale, y, 2.5 * scale, 0, 6.283); ctx.fill();
    }
    // letters
    ctx.textBaseline = 'middle';
    var typedPart = e.text.slice(0, e.typed), rest = e.text.slice(e.typed);
    ctx.fillStyle = e.boss ? 'rgba(242,193,78,.45)' : 'rgba(126,226,168,.55)';
    ctx.fillText(typedPart, x, y + 1);
    var tx = x + ctx.measureText(typedPart).width;
    ctx.fillStyle = e.boss ? C.boss : locked ? '#ffffff' : C.ink;
    ctx.fillText(rest, tx, y + 1);
    // boss shell
    if (e.boss) {
      var R = tw / 2 + 34 * scale;
      for (var i = 0; i < e.maxHp; i++) {
        var a0 = -Math.PI / 2 + i * 6.283 / e.maxHp + 0.08 + G.t * 0.4, a1 = a0 + 6.283 / e.maxHp - 0.16;
        ctx.beginPath(); ctx.arc(e.x, e.y, R, a0, a1);
        ctx.strokeStyle = i < e.hp ? C.boss : 'rgba(242,193,78,.12)';
        ctx.lineWidth = 3 * scale; ctx.lineCap = 'round';
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawBullets() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    G.bullets.forEach(function (b) {
      var col = b.target.boss ? C.boss : C.accent;
      for (var i = 1; i < b.trail.length; i++) {
        var p0 = b.trail[i - 1], p1 = b.trail[i];
        ctx.strokeStyle = col; ctx.globalAlpha = i / b.trail.length * 0.7;
        ctx.lineWidth = (i / b.trail.length) * 3 * scale;
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.35; ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(b.x, b.y, 7 * scale, 0, 6.283); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(b.x, b.y, 2.6 * scale, 0, 6.283); ctx.fill();
    });
    ctx.restore();
  }

  function drawParts() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    G.parts.forEach(function (p) {
      var k = 1 - p.age / p.life;
      ctx.globalAlpha = k;
      ctx.fillStyle = p.col;
      if (p.ch) {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.font = '600 ' + (14 * scale) + 'px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(p.ch, 0, 0); ctx.restore();
      } else {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * scale * (0.4 + k * 0.6), 0, 6.283); ctx.fill();
      }
    });
    ctx.restore();
    G.rings.forEach(function (r) {
      var k = r.age / r.life;
      ctx.strokeStyle = r.col; ctx.globalAlpha = (1 - k) * 0.8; ctx.lineWidth = 2.5 * (1 - k) + 0.5;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r * easeOut(k), 0, 6.283); ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }
  function drawRings() {}

  function drawPops() {
    ctx.font = '700 ' + (15 * scale) + 'px ' + FONT;
    ctx.textAlign = 'center';
    G.pops.forEach(function (p) {
      var k = p.t / 0.9;
      ctx.globalAlpha = 1 - k * k;
      ctx.fillStyle = C.accent;
      ctx.fillText(p.text, p.x, p.y - 26 * scale - easeOut(k) * 30 * scale);
    });
    ctx.globalAlpha = 1; ctx.textAlign = 'left';
  }

  function drawVignette() {
    var a = Math.max(G.danger * 0.35, G.flash * 1.2);
    var g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
    g.addColorStop(0, 'rgba(255,107,94,0)');
    g.addColorStop(1, 'rgba(255,107,94,' + Math.min(0.45, a).toFixed(3) + ')');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }

  function drawHud() {
    var pad = 18 * Math.max(scale, 0.8);
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 ' + (26 * scale + 4) + 'px ' + FONT;
    ctx.fillText(String(G.score), pad, pad);
    var m = mult();
    ctx.font = '600 ' + (12 * scale + 3) + 'px ' + FONT;
    ctx.fillStyle = m > 1 ? C.accent : C.dim;
    ctx.fillText('x' + m + '  combo ' + G.combo, pad, pad + 26 * scale + 10);
    // combo progress bar towards the next multiplier
    var bw = 120 * scale;
    ctx.fillStyle = 'rgba(255,255,255,.08)';
    roundRect(ctx, pad, pad + 26 * scale + 30, bw, 3, 1.5); ctx.fill();
    ctx.fillStyle = C.accent;
    roundRect(ctx, pad, pad + 26 * scale + 30, m >= 8 ? bw : bw * ((G.combo % 12) / 12), 3, 1.5); ctx.fill();

    ctx.textAlign = 'right';
    ctx.fillStyle = C.dim;
    ctx.font = '600 ' + (12 * scale + 3) + 'px ' + FONT;
    ctx.fillText('WAVE', w - pad, pad);
    ctx.fillStyle = '#fff';
    ctx.font = '700 ' + (22 * scale + 4) + 'px ' + FONT;
    ctx.fillText(String(G.wave), w - pad, pad + 16 * scale + 4);
    ctx.textAlign = 'left';
  }

  function drawBanner() {
    var b = G.banner; if (!b) return;
    var k = b.t / b.dur;
    var a = k < 0.15 ? k / 0.15 : k > 0.75 ? (1 - k) / 0.25 : 1;
    var y = h * 0.3 - (1 - easeOut(Math.min(1, k / 0.2))) * 16;
    ctx.save();
    ctx.globalAlpha = Math.max(0, a);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 ' + (34 * scale + 4) + 'px ' + FONT;
    ctx.fillStyle = '#fff';
    ctx.fillText(b.text, w / 2, y);
    if (b.sub) {
      ctx.font = '500 ' + (14 * scale + 3) + 'px ' + FONT;
      ctx.fillStyle = C.accent;
      ctx.fillText(b.sub, w / 2, y + 34 * scale + 6);
    }
    ctx.restore();
  }

  function roundRect(c, x, y, ww, hh, r) {
    r = Math.min(r, hh / 2, ww / 2);
    c.beginPath();
    c.moveTo(x + r, y); c.arcTo(x + ww, y, x + ww, y + hh, r); c.arcTo(x + ww, y + hh, x, y + hh, r);
    c.arcTo(x, y + hh, x, y, r); c.arcTo(x, y, x + ww, y, r); c.closePath();
  }

  // ---------- Loop ----------
  function frame(now) {
    raf = 0;
    if (!active) return;
    var dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    if (G) update(dt);
    draw(dt);
    if (G && (G.state === 'play' || G.parts.length || G.banner)) raf = requestAnimationFrame(frame);
  }
  function loop() { if (!raf && active) { last = performance.now(); raf = requestAnimationFrame(frame); } }

  // ---------- States and overlay ----------
  function setPlaying(on) {
    document.body.classList.toggle('playing', on);
    if (on && window.visualViewport) document.documentElement.style.setProperty('--vvh', window.visualViewport.height + 'px');
    requestAnimationFrame(resize);
    loop();
  }

  function pause() {
    if (!G || G.state !== 'play') return;
    G.state = 'paused';
    showOverlay('Paused', 'Take a breath. Your wave is waiting.', null, 'Resume');
    setPlaying(false);
  }
  function resume() {
    if (!G || G.state !== 'paused') return;
    G.state = 'play';
    hideOverlay();
    setPlaying(true);
    focusInput();
  }

  function gameOver() {
    G.state = 'over';
    if (window.MiniStats) window.MiniStats.event('survival_over', String(G.mode));
    var d = Store.data.survival;
    var best = d.best[G.mode] || { score: 0 };
    var isBest = G.score > best.score;
    var mins = Math.max(G.playTime, 1) / 60;
    var stats = { score: G.score, wave: G.wave, wpm: Math.round(G.letters / 5 / mins), acc: Math.round(G.hits / Math.max(1, G.hits + G.misses) * 100), combo: G.bestCombo, date: Date.now() };
    if (isBest) d.best[G.mode] = stats;
    d.games = (d.games || 0) + 1;
    d.last = stats;
    Store.save();
    setTimeout(function () {
      if (!G || G.state !== 'over') return;
      setPlaying(false);
      showOverlay(isBest && best.score ? 'New best!' : 'Core breached', '', stats, 'Play again');
    }, 900);
    loop();
  }

  function showOverlay(title, text, stats, btn) {
    $('g-title').textContent = title;
    $('g-text').textContent = text; $('g-text').hidden = !text;
    var gs = $('g-stats');
    if (stats) {
      gs.innerHTML = [['score', stats.score], ['wave', stats.wave], ['best combo', stats.combo], ['wpm', stats.wpm], ['accuracy', stats.acc + '%'], ['mode', G.mode === 'glyphs' ? 'letters' : 'words']]
        .map(function (p) { return '<div><span>' + p[0] + '</span><b>' + p[1] + '</b></div>'; }).join('');
      gs.hidden = false;
    } else gs.hidden = true;
    $('g-mode').hidden = !!(G && G.state === 'paused');
    $('g-start').innerHTML = btn + ' <kbd>Enter</kbd>';
    renderBest();
    overlay.classList.remove('gone');
    overlay.hidden = false;
  }
  function hideOverlay() { overlay.classList.add('gone'); }

  function renderBest() {
    var b = Store.data.survival.best, m = Store.data.settings.gmode;
    document.querySelectorAll('[data-gmode]').forEach(function (x) { x.setAttribute('aria-checked', String(x.dataset.gmode === m)); });
    var s = b[m];
    $('g-best').textContent = s ? 'Best (' + (m === 'glyphs' ? 'letters' : 'words') + '): ' + s.score + ' points, wave ' + s.wave : 'No best score yet for this mode.';
  }

  function startOrResume() {
    if (G && G.state === 'paused') resume(); else newGame();
  }

  function focusInput() {
    input.value = '';
    input.setAttribute('enterkeyhint', 'go');
    input.focus({ preventScroll: true });
  }

  // ---------- Input ----------
  function onInput() {
    if (!active) return;
    var v = input.value;
    input.value = '';
    if (!G || G.state !== 'play') return;
    for (var i = 0; i < v.length; i++) typeChar(v[i]);
  }

  function onKeyDown(e) {
    if (!active) return;
    var playing = G && G.state === 'play';
    if (e.key === 'Escape') { e.preventDefault(); if (playing && !release()) pause(); else if (G && G.state === 'paused') resume(); return; }
    if (e.key === 'Backspace') { if (playing) { e.preventDefault(); release(); } return; }
    if (e.key === 'Tab') { e.preventDefault(); newGame(); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (!playing) startOrResume(); return; }
  }

  function init() {
    canvas = $('game'); ctx = canvas.getContext('2d'); stage = $('stage'); overlay = $('g-overlay'); input = $('tf-input');
    input.addEventListener('input', onInput);
    input.addEventListener('keydown', onKeyDown);
    $('g-start').addEventListener('click', startOrResume);
    $('g-mode').addEventListener('click', function (e) {
      var b = e.target.closest('[data-gmode]'); if (!b) return;
      Store.data.settings.gmode = b.dataset.gmode; Store.save(); renderBest();
    });
    stage.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button')) return;
      if (G && G.state === 'play') { e.preventDefault(); focusInput(); }
    });
    input.addEventListener('blur', function () {
      // phones close the keyboard on blur; pause so nothing breaks through unseen
      if (active && G && G.state === 'play' && matchMedia('(pointer: coarse)').matches) setTimeout(function () { if (document.activeElement !== input) pause(); }, 150);
    });
    document.addEventListener('visibilitychange', function () { if (document.hidden) pause(); });
    window.addEventListener('resize', function () { if (active) resize(); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', function () { if (active) resize(); });
    renderBest();
  }

  window.TFSurvival = {
    init: init,
    show: function () {
      active = true;
      resize();
      if (!G || G.state === 'over') { if (!G) showOverlay('Survival', 'Words close in on your core. Type one to lock on and fire. Clear each wave before they break your three shields.', null, 'Start'); }
      else if (G.state === 'paused') showOverlay('Paused', 'Take a breath. Your wave is waiting.', null, 'Resume');
      draw(0);
      $('g-start').focus({ preventScroll: true });
    },
    hide: function () { pause(); active = false; setPlaying(false); },
    pause: pause,
    state: function () { return G; },
    playing: function () { return active && G && G.state === 'play'; }
  };
})();
