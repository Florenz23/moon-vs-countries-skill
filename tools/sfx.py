#!/usr/bin/env python3
"""Sound effects for a short, made by code from its timeline — no samples, no downloads, nothing billed.
  python3 tools/sfx.py <spec.json> <out.wav> [--mux video.mp4 out.mp4] [--music track.wav --music-gain 0.25]
What sounds where (every time comes from the spec, 30 fps):
  whoosh  each copy flying in (copy.first, or shown) — band-passed noise sweeping up then down, 0.32 s
  pop     each headline count (copy.tick with a label) — a short pitched blip, a little higher each count
  hit     the fraction (reveal.at) — low thump + bright ping
  swish   each cut (shot.start, not the first) — short airy noise under the white flash
  zoom    a flat shot's start (the zoom-out) — a long falling whoosh; face gag (face.from) — a pop; label — a tick
Deterministic: same spec, same file. 48 kHz stereo, 16-bit."""
import sys, json, wave
import numpy as np
SR = 48000; FPS = 30; rng = np.random.default_rng(69)
a = sys.argv[1:]; spec = json.load(open(a[0])); out = a[1]
opt = lambda k, n=1: a[a.index(k) + 1:a.index(k) + 1 + n] if k in a else None
N = int((spec['frames'] / FPS + 1.0) * SR); L = np.zeros(N); R = np.zeros(N)
t_ = lambda sec: np.arange(int(sec * SR)) / SR
def put(sig, at, pan=0.0, gain=1.0):
    i = int(at * SR); n = min(len(sig), N - i)
    if n <= 0: return
    L[i:i + n] += sig[:n] * gain * np.sqrt(0.5 * (1 - pan)); R[i:i + n] += sig[:n] * gain * np.sqrt(0.5 * (1 + pan))
def bandnoise(dur, f0, f1, q=2.0):          # noise through a band-pass whose centre glides f0 -> f1 (simple 2-pole resonator per sample)
    n = int(dur * SR); x = rng.standard_normal(n); y = np.zeros(n); fc = np.geomspace(f0, f1, n); y1 = y2 = 0.0
    for i in range(n):
        w = 2 * np.pi * fc[i] / SR; r = np.exp(-w / (2 * q)); y0 = (1 - r) * x[i] + 2 * r * np.cos(w) * y1 - r * r * y2; y[i] = y0; y2, y1 = y1, y0
    return y / (np.abs(y).max() + 1e-9)
env = lambda n, att, rel: np.minimum(1, np.arange(n) / max(1, att * SR)) * np.exp(-np.arange(n) / (rel * SR))
def whoosh(dur=0.32):
    n = int(dur * SR); s = np.concatenate([bandnoise(dur * 0.6, 400, 2400), bandnoise(dur * 0.4, 2400, 700)])[:n]; e = np.sin(np.pi * np.arange(n) / n) ** 1.5; return s * e
def pop(f=900):
    t = t_(0.09); return (np.sin(2 * np.pi * f * t * (1 + 0.6 * np.exp(-t * 60))) * np.exp(-t * 45) + 0.3 * rng.standard_normal(len(t)) * np.exp(-t * 400))
def hit():
    t = t_(0.9); low = np.sin(2 * np.pi * 55 * t * (1 + 1.5 * np.exp(-t * 18))) * np.exp(-t * 5); ping = sum(np.sin(2 * np.pi * f * t) / k for k, f in enumerate([1568, 2349, 3136], 1)) * np.exp(-t * 7) * 0.5
    return low + ping + 0.4 * bandnoise(0.9, 3000, 800, 1.0) * np.exp(-t * 14)
def swish(): t = t_(0.25); return bandnoise(0.25, 5000, 2000, 1.2) * np.exp(-t * 14) * np.minimum(1, t * 200)
def zoom(): t = t_(0.7); return bandnoise(0.7, 2600, 250, 1.5) * np.sin(np.pi * np.arange(len(t)) / len(t))
for si, sh in enumerate(spec['shots']):
    if si > 0: put(swish(), sh['start'] / FPS, 0, 0.35)
    if sh.get('kind') == 'wrap':
        for i, c in enumerate(sh['copies']):
            if si > 0 and i == 0: at = c.get('shown', c['first'])
            else: at = c['first']
            put(whoosh(), max(0, at - 1) / FPS, pan=float(np.clip(rng.normal(0, 0.35), -0.6, 0.6)), gain=0.55 if len(sh['copies']) < 8 else 0.4)
        k = 0
        for c in sh['copies']:
            if c.get('label') and c['tick'] != sh['start']: k += 1; put(pop(820 * 2 ** (min(k, 12) / 24)), c['tick'] / FPS, 0, 0.45)
        if sh.get('reveal'): put(hit(), sh['reveal']['at'] / FPS, 0, 0.8)
    else:
        put(zoom(), sh['start'] / FPS, 0, 0.6)
        if sh.get('label', {}).get('from'): put(pop(1200), sh['label']['from'] / FPS, 0, 0.35)
        if sh.get('face'): put(pop(660), sh['face']['from'] / FPS, 0, 0.5); put(pop(990), (sh['face']['from'] + 2) / FPS, 0, 0.35)
mus = opt('--music')
if mus:
    with wave.open(mus[0]) as w: m = np.frombuffer(w.readframes(w.getnframes()), np.int16).reshape(-1, w.getnchannels()) / 32768.0; assert w.getframerate() == SR, 'music must be 48 kHz wav'
    g = float(opt('--music-gain')[0]) if opt('--music-gain') else 0.25; n = min(N, len(m)); L[:n] += m[:n, 0] * g; R[:n] += m[:n, -1] * g
peak = max(np.abs(L).max(), np.abs(R).max(), 1e-9); k = 0.89 / peak; st = (np.stack([L, R], 1) * k * 32767).astype(np.int16)
with wave.open(out, 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(st.tobytes())
print(f'wrote {out}: {N / SR:.1f} s, peak normalised to -1 dB')
mx = opt('--mux', 2)
if mx:
    import subprocess; subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', mx[0], '-i', out, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', mx[1]], check=True); print('wrote', mx[1])
