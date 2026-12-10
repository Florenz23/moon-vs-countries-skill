---
name: moon-vs-countries
description: Make a 9:16 Three.js short that shows how many times a country fits on the Moon — copies of the country, flag on top, fly onto a spinning Moon one by one while a headline counts up ("THE MOON FITS 3 BRAZILS") and ends on the exact fraction ("4.5 BRAZILS"). Use whenever someone asks for a "Moon vs <country> vs <country>" short, a size-comparison short of countries on the Moon, or gives a line like "Moon vs Brazil vs Australia", even without saying Three.js.
---

# Moon vs countries

One line in, one rendered short out: `"Moon vs Brazil vs Australia"` → `short.mp4` (1080×1920, 30 fps, silent), `short-sfx.mp4` (with sound effects made by code) and a measured `check.md`.
Everything is local and free: Three.js in headless Chrome (Playwright), Natural Earth outlines (`world-atlas`), flags (`flag-icons`).

## Make one

```bash
.claude/skills/moon-vs-countries/scripts/new-moon-short.sh "Moon vs Brazil vs Australia"
```

Run it from the repo folder. The short lands in `shorts/brazil-vs-australia/` (or pass an empty folder as the second argument). The first run installs the dependencies (`pnpm install`, or `npm install` without pnpm). It copies the app into the folder, writes `short.json` (the whole timeline), renders every frame and runs the checks.
About 1 minute per 5 s of video. Then **read `check.md`**; a failed check is a real problem, not noise.

## What it decides, and from what

| Decision | Source |
|---|---|
| How many times each country fits (the fraction at the end) | The real outline wrapped onto the Moon with an equal-area map, official area (`data/areas.json`) — the page reports it, nothing is typed in |
| Copies shown | `floor(fits)` labelled copies, plus one unlabelled copy when the remainder is ≥ 0.75 (as the original does: 4.9 → 5 copies, 4.5 → 4) |
| Many copies (small countries) | At most 12 landing moments (the original's longest shot has 12); beyond that the later moments drop a growing batch at once and the headline jumps (1, 2, 3, 6, 10 … 156 UKs) — the shot stays ~4 s |
| Fraction | One decimal; a value that would round up to a whole number is cut down instead (3.95 → "3.9", never "4.0") |
| Outline rules | From `look.json` for countries already worked out (USA: Alaska and Hawaii moved in as insets — without them the copy's centre sits in the Pacific and the land lands on the rim) |
| Rhythm | Measured on the original: cut flash on the shot's first frame, next country already flying in 3 frames before the cut, copy 2 about 19 frames after the cut then one every 10, headline ticks 5 frames after a copy appears, fraction 19 frames after the last copy, 11 frames hold |
| Where copies land | `place: "auto"`: each copy lands on the side facing the camera when it arrives, at the free spot farthest from the copies already there; later copies are pulled toward the side that faces us when the shot ends (the Moon turns ~100° after the last landing), and the second half may land anywhere on that side |
| Moon spin | Slow → fast → slow (2 → 6.5 → 6 → 1.5 °/frame, measured on the original's fitted shots) |
| Look | The tuned look in `look.json` (60° lens, light, glow, motion blur, flag colours where measured) |
| Headline | Line 2 shrinks to fit 87 % of the width, its pop never grows past 88 % (measured) |

## Names

Countries are matched to Natural Earth names, case-insensitive (`Brazil`, `Russia`, `Canada`, `Mexico`, …). Aliases: USA/US/America, UK/Britain/England, DRC/Congo, South Korea, UAE.
The headline says what was typed, upper-cased; USA → "USAs", UK → "UKs" like the original.
A name that is not found stops with the list of valid names: fix the spelling, don't guess a different country.

## Checks (`tools/short-check.py`, every frame, numbers only)

H1 headline ≤ 90 % of the width · H2 ≥ 2 % margin to the edge · L1 no shot longer than 6 s · C1 every copy visibly arrives · C2 flag share at the end ≥ 65 % · C3 bare Moon at the end ≤ 30 % (measured 3 frames before the cut: the next country is already flying in over the last 2).
The limits are the original's own values measured with the same code (flag share 69–96 %, bare Moon 1–26 %).
A country that fits less than once (e.g. Asia, Africa) is outside this format: say so instead of forcing it.

## Rules

- Measure, don't eyeball: if something looks off, write a number for it first (add a check), then fix.
- Sound: `tools/sfx.py` makes the effects from the timeline (whoosh per copy, rising pop per count, hit on the fraction, swish on cuts) — no samples, nothing downloaded. Music from a library needs the user's OK on the specific file before downloading (`--music track.wav` mixes it in); anything billed (ElevenLabs etc.) needs explicit OK.
- Never copy another channel's audio, logo, face gag or name.

## Tested

- "Moon vs Mexico vs Argentina vs China" (19, 13 and 4 copies): found the end-coverage check reading a covered frame and late copies missing the end view; fixed.
- "Moon vs UK vs Kazakhstan vs USA" (156, 14, 4): found a 27 s UK shot, the USA landing on the rim, and 47 % bare Moon with 156 tiny copies; fixed (at most 12 landing moments, outline rules, wider late placement).
- "Moon vs Egypt vs Peru vs Japan": the release test, from an empty folder.

## Files

- `scripts/new-moon-short.sh` — the whole run.
- `tools/sfx.py` — sound effects from the timeline, `--mux` puts them into the mp4.
- `look.json` — the tuned look and per-country rules every short starts from.
- In the app: `tools/new-short.mjs` (line → `short.json`), `render.mjs` (frames + mp4), `tools/short-check.py` (measure), `src/main.js` (the scene; `__paint(frame)` draws one frame, deterministic).
