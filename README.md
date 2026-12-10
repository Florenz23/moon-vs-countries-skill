# Moon vs countries — a Claude Code skill

Type one line, get a 9:16 Three.js short: copies of each country, flag on top, fly onto a
spinning Moon one by one while the headline counts up ("THE MOON FITS 3 BRAZILS"), and the shot
ends on the exact fraction ("4.5 BRAZILS"). Then the next country.

```
Moon vs Brazil vs Australia
```

→ `short.mp4` (1080×1920, 30 fps), `short-sfx.mp4` (with sound effects made by code) and
`check.md` (measured checks), in about a minute per 5 seconds of video. Free, MIT, no API key, no sign-up.

## Install

```bash
git clone https://github.com/Florenz23/moon-vs-countries-skill
cd moon-vs-countries-skill
claude
```

Then type one line in Claude Code, for example *Moon vs Brazil vs Australia*. The skill
(`.claude/skills/moon-vs-countries/`) loads on its own; the first run installs the npm packages.
The short lands in `shorts/brazil-vs-australia/`.

Without Claude Code, the same thing by hand:

```bash
bash .claude/skills/moon-vs-countries/scripts/new-moon-short.sh "Moon vs Brazil vs Australia"
```

You need:
- Node 18+ and pnpm (or npm)
- Google Chrome (the renderer drives it headless through Playwright)
- ffmpeg
- Python 3 with `numpy` and `pillow`

Made and tested on macOS.

## How it decides

- **How many times a country fits** is measured, not typed in: the real outline (Natural Earth)
  is wrapped onto the Moon with an equal-area map and sized by the country's official area.
- **Copies**: one per whole fit, plus an unlabelled one when the rest is ≥ 0.75. Small countries
  (156 UKs) land in growing batches, so no shot runs longer than about 4 seconds.
- **Rhythm, spin and look** were measured frame by frame on a short of this format and tuned in `look.json`.
- **Checks** (`tools/short-check.py`) read every rendered frame: headline width and margins,
  shot length, every copy visibly lands, flag coverage and bare Moon at the end of each shot.
- **Sound** (`tools/sfx.py`): whoosh per copy, rising pop per count, hit on the fraction,
  swish on the cuts, all synthesised. The music is not included; `--music track.wav` mixes in your own.

Anything bigger than the Moon (Asia, Africa) is outside this format.

## What's inside

| path | what |
|---|---|
| `.claude/skills/moon-vs-countries/SKILL.md` | the skill Claude Code loads |
| `.claude/skills/moon-vs-countries/scripts/new-moon-short.sh` | the whole run: line → timeline → frames → mp4 → checks → sound |
| `src/main.js`, `src/geo.js` | the Three.js scene; `__paint(frame)` draws one frame, deterministic |
| `render.mjs` | renders every frame in headless Chrome and joins them with ffmpeg |
| `tools/new-short.mjs` | one line → `short.json`, the whole timeline |
| `tools/short-check.py` | the measured checks → `check.md` |
| `tools/sfx.py` | sound effects from the timeline |
| `look.json` | the tuned look and per-country rules (USA insets, flag colours) |
| `data/areas.json` | official country areas |

## Credits

Country outlines: [Natural Earth](https://www.naturalearthdata.com/) via `world-atlas`.
Flags: `flag-icons` (MIT). Moon texture: from the three.js examples, based on NASA imagery.

## License

MIT, see [LICENSE](LICENSE).
