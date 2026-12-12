/* Mahjong sounds for Kibble, made on the fly with Web Audio (no sound files).
 * MahjongSound.play(name) for 'pick', 'match', 'nope', 'shuffle', 'win',
 * 'lose', 'tick'. MahjongSound.music(on) starts or stops a quiet tune made of
 * soft notes from a pentatonic scale. Nothing plays until the page has had a
 * tap or key press, as browsers require. */
(function (root) {
  'use strict';

  var ctx = null, master = null, musicGain = null, musicTimer = 0, musicOn = false;

  function audio() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.35; master.connect(ctx.destination);
    musicGain = ctx.createGain(); musicGain.gain.value = 0.0; musicGain.connect(master);
    return ctx;
  }

  function tone(freq, start, dur, type, vol, out) {
    var c = ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol || 0.3, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g); g.connect(out || master);
    o.start(start); o.stop(start + dur + 0.05);
  }

  var SOUNDS = {
    pick: function (t) { tone(880, t, 0.08, 'triangle', 0.18); },
    match: function (t) { tone(660, t, 0.12, 'triangle', 0.22); tone(990, t + 0.07, 0.18, 'triangle', 0.2); },
    nope: function (t) { tone(180, t, 0.12, 'square', 0.08); },
    shuffle: function (t) { for (var i = 0; i < 6; i++) tone(300 + Math.random() * 500, t + i * 0.04, 0.05, 'triangle', 0.1); },
    win: function (t) { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, t + i * 0.12, 0.35, 'triangle', 0.22); }); },
    lose: function (t) { [392, 330, 262].forEach(function (f, i) { tone(f, t + i * 0.16, 0.3, 'sine', 0.2); }); },
    tick: function (t) { tone(1200, t, 0.03, 'square', 0.05); },
  };

  function play(name) {
    if (!audio() || !SOUNDS[name]) return;
    SOUNDS[name](ctx.currentTime + 0.01);
  }

  // A slow walk over a pentatonic scale, a note every so often.
  var SCALE = [261.6, 293.7, 329.6, 392.0, 440.0, 523.3, 587.3, 659.3];
  var step = 3;
  function nextNote() {
    if (!musicOn || !ctx) return;
    step = Math.max(0, Math.min(SCALE.length - 1, step + [-2, -1, -1, 0, 1, 1, 2][Math.floor(Math.random() * 7)]));
    var t = ctx.currentTime + 0.05;
    tone(SCALE[step], t, 2.4, 'sine', 0.16, musicGain);
    if (Math.random() < 0.35) tone(SCALE[step] / 2, t, 3.2, 'sine', 0.1, musicGain);
    musicTimer = setTimeout(nextNote, 900 + Math.random() * 1400);
  }
  function music(on) {
    musicOn = !!on;
    clearTimeout(musicTimer);
    if (!musicOn) { if (musicGain) musicGain.gain.setTargetAtTime(0, ctx.currentTime, 0.3); return; }
    if (!audio()) return;
    musicGain.gain.setTargetAtTime(0.5, ctx.currentTime, 0.5);
    nextNote();
  }

  root.MahjongSound = { play: play, music: music };
})(typeof self !== 'undefined' ? self : this);
