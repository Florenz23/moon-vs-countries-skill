#!/usr/bin/env bash
# new-moon-short.sh "<Moon vs A vs B ...>" [empty-folder]
# Makes a "how many countries fit on the Moon" short in an empty folder (default: shorts/<a-vs-b>): copies the Three.js app,
# writes the timeline from the line, renders every frame to short.mp4, measures it (check.md) and adds sound effects (short-sfx.mp4).
# Free: no API, no account.
set -euo pipefail
LINE="${1:?usage: new-moon-short.sh \"Moon vs Brazil vs Australia\" [empty-folder]}"
APP="$(cd "$(dirname "$0")/../../../.." && pwd)"          # the repo this skill lives in
SLUG="$(printf '%s' "$LINE" | tr '[:upper:]' '[:lower:]' | sed -E 's/^ *(the )?moon +vs\.? +//; s/[^a-z0-9]+/-/g; s/^-+|-+$//g')"
DEST="${2:-$APP/shorts/$SLUG}"
mkdir -p "$DEST"; DEST="$(cd "$DEST" && pwd)"
if [ -n "$(ls -A "$DEST" 2>/dev/null)" ] && [ ! -f "$DEST/.moon-short" ]; then echo "not empty: $DEST" >&2; exit 1; fi
touch "$DEST/.moon-short"
# 0. dependencies (three, outlines, flags, fonts, playwright), once, in the repo
if [ ! -d "$APP/node_modules/three" ]; then
  (cd "$APP" && if command -v pnpm >/dev/null; then pnpm install --silent; else npm install --silent; fi)
fi
# 1. the app: page, renderer, scene code, Moon picture, country areas, the tools, the tuned look
mkdir -p "$DEST/src" "$DEST/assets" "$DEST/data" "$DEST/tools"
cp "$APP/index.html" "$APP/render.mjs" "$APP/package.json" "$DEST/"
cp "$APP/src/main.js" "$APP/src/geo.js" "$DEST/src/"; cp "$APP/assets/"* "$DEST/assets/"; cp "$APP/data/areas.json" "$DEST/data/"
cp "$APP/tools/new-short.mjs" "$APP/tools/short-check.py" "$APP/tools/sfx.py" "$DEST/tools/"
cp "$APP/look.json" "$DEST/look-from.json"
cd "$DEST"
ln -sfn "$APP/node_modules" node_modules
# 2. the timeline from one line
node tools/new-short.mjs "$LINE" --out short.json --look-from look-from.json
# 3. every frame, then the mp4
N=$(python3 -c "import json;print(json.load(open('short.json'))['frames']-1)")
node render.mjs index.html frames-out range 0 "$N" --mp4 short.mp4 | tail -1
# 4. measure (exit code 1 if a check fails; the table is in check.md either way)
python3 tools/short-check.py short.json frames-out --md check.md || echo "SOME CHECKS FAILED — see check.md"
# 5. sound effects made by code from the timeline (no samples, nothing downloaded)
python3 tools/sfx.py short.json sfx.wav --mux short.mp4 short-sfx.mp4 | tail -1
echo "done: $DEST/short.mp4 and short-sfx.mp4"
