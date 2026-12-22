#!/usr/bin/env python3
"""Makes Howl's own alert sounds (synthesised here, not sampled from anywhere).

    python3 tools/sounds.py OUT_DIR

Writes OUT_DIR/<name>.wav (16-bit mono, 22,050 Hz). The same files go to public/sounds/
(web previews) and to the Dogear app (ios/Dogear/Sounds/). iOS plays notification sounds
up to 30 seconds long; the long ones here are about 20 s.
"""
import sys, wave, numpy as np

SR = 22050
def t(d): return np.arange(int(SR * d)) / SR
def env(n, a=0.005, r=0.08):
    e = np.ones(n); ai = max(1, int(SR * a)); ri = max(1, int(SR * r))
    e[:ai] = np.linspace(0, 1, ai); e[-ri:] *= np.linspace(1, 0, ri); return e
def tone(f, d, shape='sine', decay=0.0, a=0.005, r=0.08, vib=0.0):
    x = t(d)
    fr = f if callable(f) else (lambda x, f=f: np.full_like(x, f))
    freq = fr(x) * (1 + vib * np.sin(2 * np.pi * 5.5 * x))
    ph = 2 * np.pi * np.cumsum(freq) / SR
    if shape == 'sine': y = np.sin(ph)
    elif shape == 'tri': y = 2 / np.pi * np.arcsin(np.sin(ph))
    elif shape == 'bell': y = np.sin(ph) + 0.5 * np.sin(2.76 * ph) + 0.25 * np.sin(5.4 * ph)
    else: y = np.sin(ph) + 0.3 * np.sin(2 * ph)
    if decay: y *= np.exp(-x * decay)
    return y * env(len(x), a, r)
def gap(d): return np.zeros(int(SR * d))
def seq(*parts): return np.concatenate(parts)
def mix(*parts):
    n = max(len(p) for p in parts); out = np.zeros(n)
    for p in parts: out[:len(p)] += p
    return out
def glide(f0, f1, d, curve=1.0): return lambda x: f0 + (f1 - f0) * (x / d) ** curve
def noise(d, decay=30):
    x = t(d); rng = np.random.default_rng(7); return rng.uniform(-1, 1, len(x)) * np.exp(-x * decay) * env(len(x), 0.001, 0.02)

def howl():  # rising then falling wolf-like glide, soft
    up = tone(glide(380, 720, 0.55, 0.7), 0.55, 'warm', vib=0.012, a=0.06, r=0.01)
    down = tone(glide(720, 520, 0.6), 0.6, 'warm', vib=0.018, a=0.005, r=0.3)
    return seq(up, down)
def bark(): return seq(mix(tone(glide(520, 300, 0.09), 0.09, 'warm', r=0.03), noise(0.05, 60) * 0.3), gap(0.09), mix(tone(glide(560, 320, 0.1), 0.1, 'warm', r=0.04), noise(0.05, 60) * 0.3))
def yip(): return seq(tone(glide(900, 1400, 0.07), 0.07, 'sine', r=0.02), gap(0.05), tone(glide(1000, 1600, 0.08), 0.08, 'sine', r=0.03))
def chime(): return mix(tone(1046.5, 1.4, 'bell', decay=3), seq(gap(0.14), tone(1318.5, 1.3, 'bell', decay=3)), seq(gap(0.28), tone(1568, 1.2, 'bell', decay=3)))
def ping(): return tone(1760, 0.6, 'sine', decay=7, r=0.1)
def pop(): return tone(glide(300, 900, 0.06, 0.5), 0.07, 'sine', r=0.03) * 1.0
def tick(): return seq(noise(0.02, 200), gap(0.12), noise(0.02, 200))
def bell(): return tone(880, 2.0, 'bell', decay=2.2, r=0.4)
def rise(): return seq(*[tone(f, 0.11, 'tri', r=0.03) for f in (523, 659, 784, 1046)])
def fall(): return seq(*[tone(f, 0.11, 'tri', r=0.03) for f in (1046, 784, 659, 523)])
def knock(): k = lambda: mix(tone(glide(180, 120, 0.08), 0.08, 'sine', decay=40), noise(0.03, 120) * 0.4); return seq(k(), gap(0.12), k(), gap(0.3), k())
def ripple(): return mix(*[seq(gap(i * 0.06), tone(1200 + 180 * i, 0.5, 'sine', decay=8)) for i in range(6)]) * 0.6
def whistle(): return seq(tone(glide(1200, 2000, 0.22), 0.22, 'sine', a=0.02, r=0.02), gap(0.06), tone(glide(1400, 1100, 0.3), 0.3, 'sine', a=0.01, r=0.1))
def echo():
    b = tone(988, 0.25, 'bell', decay=10)
    return mix(b, seq(gap(0.25), b * 0.5), seq(gap(0.5), b * 0.25), seq(gap(0.75), b * 0.12))
def siren():
    up = tone(glide(600, 1100, 1.0), 1.0, 'warm', a=0.02, r=0.02)
    down = tone(glide(1100, 600, 1.0), 1.0, 'warm', a=0.02, r=0.02)
    return np.tile(seq(up, down), 10)
def alarm():
    beep = seq(tone(1320, 0.12, 'tri', r=0.01), gap(0.06), tone(1320, 0.12, 'tri', r=0.01), gap(0.06), tone(1320, 0.12, 'tri', r=0.01), gap(0.5))
    return np.tile(beep, 20)
def patrol():
    two = seq(tone(740, 0.35, 'warm', a=0.01, r=0.02), tone(988, 0.35, 'warm', a=0.01, r=0.02))
    return np.tile(two, 28)
def vibrate(): return gap(0.5)

SOUNDS = dict(howl=howl, bark=bark, yip=yip, chime=chime, ping=ping, pop=pop, tick=tick, bell=bell, rise=rise, fall=fall,
              knock=knock, ripple=ripple, whistle=whistle, echo=echo, siren=siren, alarm=alarm, patrol=patrol, vibrate=vibrate)

def write(path, y):
    peak = np.max(np.abs(y)) or 1
    y = (y / peak * 0.85 * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(y.tobytes())

if __name__ == '__main__':
    out = sys.argv[1]
    for name, fn in SOUNDS.items():
        write(f'{out}/{name}.wav', fn())
