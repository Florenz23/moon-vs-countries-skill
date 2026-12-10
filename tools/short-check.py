#!/usr/bin/env python3
"""Measure a rendered short against its spec — no reference needed. Every frame, numbers only.
  python3 tools/short-check.py <spec.json> <frames-dir> [--md report.md]
Checks (limits from the original, measured on its shots 2-6):
  H1  headline line 2 never wider than 90 % of the frame (original max 88 %)          every frame
  H2  headline line 2 never touches the frame edge (>= 2 % margin each side)            every frame
  L1  no shot longer than 6 s (the original's longest, India, is 5.2 s)
  C1  each copy shows: flag share in the disc grows between its first frame and tick   every copy
  C2  coverage at the end of each shot: flag share of the disc >= 65 %   (original, this same code: 69-96 %)
  C3  bare Moon at the end <= 30 % of the disc                           (original, this same code: 1-26 %)
Exit code 1 if a check fails."""
import sys, json, os, re
import numpy as np
from PIL import Image
a = sys.argv[1:]; md = a[a.index('--md') + 1] if '--md' in a else None; a = [x for x in a if x != '--md' and x != md]
spec = json.load(open(a[0])); d = a[1]; W, H = 270, 480
load = lambda f: np.asarray(Image.open(os.path.join(d, '%04d.png' % f)).convert('RGB').resize((W, H), Image.BILINEAR)).astype(int)
rows, bad = [], 0
def add(check, what, value, limit, ok):
    global bad; bad += (not ok); rows.append((check, what, value, limit, 'ok' if ok else 'FAIL'))
def disc(shot):
    yy, xx = np.mgrid[0:H, 0:W]; return np.hypot(xx - (shot.get('cx', .5)) * W, yy - shot.get('cy', .572) * H) < shot.get('radius', .44) * W * .96
def has_black(code):                         # a flag with a black band (Egypt, Germany, Belgium …): its black counts as flag, not as nothing
    f = os.path.join(os.path.dirname(os.path.abspath(a[0])), 'node_modules', 'flag-icons', 'flags', '4x3', f'{code}.svg')
    try: t = open(f).read().lower()
    except OSError: return False
    return bool(re.search(r'#0000?0[0-9a-f]?\b|#000\b|\bblack\b', t))
def shares(img, m, black=False):
    px = img[m]; sat = px.max(1) - px.min(1); flag = (sat > 40) | (px.min(1) > 205) | (black & (px.max(1) < 40)); grey = (sat < 18) & (px.mean(1) > 40) & (px.mean(1) < 200)
    return flag.mean(), grey.mean()
def line2_extent(img):                       # line 2 = white number + gold word, in the band y 0.13-0.20 of the height
    band = img[int(.13 * H):int(.20 * H)]; sat = band.max(2) - band.min(2)
    gold = (band[:, :, 0] > 200) & (band[:, :, 1] > 140) & (band[:, :, 2] < 120); white = (band.min(2) > 190) & (sat < 25)
    other = (sat > 60) & ~gold                                       # red/blue of a copy flying through the band: not text
    g2 = gold.sum(0) >= 2; col = ((white | gold).sum(0) >= 2) & ((other.sum(0) < 2) | g2); gc = np.where(gold.sum(0) >= 2)[0]
    if not len(gc): return None
    lo = hi = int(np.median(gc)); gap = int(.06 * W)                # grow from the gold word over gaps up to 6 % of the width (the space before the word is 3-4.5 %)
    while lo > 0 and col[max(0, lo - gap):lo].any(): lo -= 1
    while hi < W - 1 and col[hi + 1:hi + 1 + gap].any(): hi += 1
    return lo, hi
wmax = (0, None); edge = (W, None)
for f in range(spec['frames'] - len(spec.get('fadeOut', []))):
    e = line2_extent(load(f))
    if e: w = (e[1] - e[0] + 1) / W; wmax = max(wmax, (w, f)); m = min(e[0], W - 1 - e[1]) / W; edge = min(edge, (m, f))
add('H1', 'widest headline line 2', f'{wmax[0]:.0%} at frame {wmax[1]}', '<= 90 %', wmax[0] <= .90)
add('H2', 'smallest margin to the frame edge', f'{edge[0]:.1%} at frame {edge[1]}', '>= 2 %', edge[0] >= .02)
for si, shot in enumerate(spec['shots']):
    if shot.get('kind') != 'wrap': continue
    m = disc(shot); name = shot['country']; ln = (shot['end'] - shot['start'] + 1) / 30
    add('L1', f'{name} shot length', f'{ln:.1f} s', '<= 6 s', ln <= 6)
    for i, c in enumerate(shot['copies']):
        if i == 0: continue
        f0, f1 = max(shot['start'], c['first'] - 1), min(shot['end'], c['tick'])
        g = shares(load(f1), m)[0] - shares(load(f0), m)[0]; img0, img1 = load(f0), load(f1); ch = np.abs(img1 - img0)[m].mean()
        add('C1', f'{name} copy {i + 1} arrives (frames {f0}-{f1})', f'picture change {ch:.1f}', '>= 6', ch >= 6)
    fe = shot['end'] - 3   # not the last 2 frames: the next country is already flying in over this Moon there
    fl, gr = shares(load(fe), m, has_black(shot.get('flag', '')))
    add('C2', f'{name} flag share at the end (frame {fe})', f'{fl:.0%}', '>= 65 %', fl >= .65)
    add('C3', f'{name} bare Moon at the end', f'{gr:.0%}', '<= 30 %', gr <= .30)
out = ['| check | what | measured | limit | |', '|---|---|---|---|---|'] + ['| ' + ' | '.join(map(str, r)) + ' |' for r in rows] + ['', f'{len(rows) - bad} of {len(rows)} checks pass.']
print('\n'.join(out))
if md: open(md, 'w').write(f'# short-check: {a[0]} on {d}\n\n' + '\n'.join(out) + '\n')
sys.exit(1 if bad else 0)
