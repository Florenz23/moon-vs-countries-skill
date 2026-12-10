// node tools/new-short.mjs "Moon vs Brazil vs Australia" [--out short.json] [--look-from short.json]
// Writes the whole timeline of a new "how many countries fit on the Moon" short from one line: which countries, how many copies,
// when each lands, when the headline counts, the fraction at the end, how the Moon spins, where each copy sits (auto placement).
// The number of copies is not typed in: the page wraps each real outline onto the Moon and reports how many times it fits.
import { chromium } from 'playwright'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const outFile = opt('--out') || 'short.json', lookFrom = opt('--look-from'), line = args.join(' ');
if (!/vs/i.test(line)) { console.error('usage: node tools/new-short.mjs "Moon vs Brazil vs Australia"'); process.exit(1); }

// ---------- names -> outline name (world-atlas), flag code (flag-icons), what the headline says ----------
const ALIAS = { usa: 'United States of America', us: 'United States of America', 'united states': 'United States of America', america: 'United States of America',
  uk: 'United Kingdom', britain: 'United Kingdom', 'great britain': 'United Kingdom', england: 'United Kingdom', drc: 'Dem. Rep. Congo', congo: 'Dem. Rep. Congo',
  'dr congo': 'Dem. Rep. Congo', 'south korea': 'South Korea', korea: 'South Korea', uae: 'United Arab Emirates' };
const SAY = { 'United States of America': ['USA', 'USAs'], 'United Kingdom': ['UK', 'UKs'], 'Dem. Rep. Congo': ['DR CONGO', 'DR CONGOS'] };
const FLAGNAME = { 'Dem. Rep. Congo': 'Democratic Republic of the Congo' };
const world = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/world-atlas/countries-50m.json'), 'utf8')).objects.countries.geometries.map(g => g.properties.name);
const flags = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/flag-icons/country.json'), 'utf8'));
const names = line.split(/\s+vs\.?\s+/i).map(s => s.trim()).filter(s => s && !/^(the )?moon$/i.test(s));
const countries = names.map(n => {
  const key = n.toLowerCase(), name = ALIAS[key] ?? world.find(w => w.toLowerCase() === key); if (!name) throw new Error(`no outline for "${n}" (world-atlas names, e.g. ${world.slice(0, 5).join(', ')} …)`);
  const f = flags.find(x => x.name === (FLAGNAME[name] ?? name)); if (!f) throw new Error(`no flag for ${name}`);
  const up = n.toUpperCase(), [one, many] = SAY[name] ?? [up.length <= 3 ? up : up, up.length <= 3 ? up + 's' : up + (up.endsWith('S') ? 'ES' : 'S')];
  return { name, flag: f.code, one, many };
});

// ---------- look: the tuned look of the remake (or another spec's) ----------
const base = JSON.parse(fs.readFileSync(path.join(root, lookFrom || 'short.json'), 'utf8'));
const look = base.look ?? {};
const SOFT = Object.fromEntries((base.shots || []).filter(s => s.flagColors).map(s => [s.flag, s.flagColors]));   // flag colours measured on the original, where we have them
const soften = code => SOFT[code] ?? { '#ffffff': '#e4e4e4' };                                                  // otherwise: the original's white is never pure white
// outline rules the remake already worked out for a country (USA: Alaska and Hawaii moved in as insets, else the copy's centre sits in the Pacific)
const SHAPE = Object.fromEntries((base.shots || []).filter(s => s.country).map(s => [s.country, Object.fromEntries(['insets', 'emblem', 'flagBox', 'areaKm2'].filter(k => s[k] != null).map(k => [k, s[k]]))]));

// ---------- how many times does each fit? ask the page (the real wrapped outline, not a formula) ----------
async function moonFits() {
  const tmp = path.join(root, 'out', 'new-short-probe.json'); fs.mkdirSync(path.dirname(tmp), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify({ frames: 1, look, shots: countries.map((c, i) => ({ kind: 'wrap', country: c.name, flag: c.flag, start: i, end: i, copies: [{ first: i, tick: i, label: '1' }] })) }));
  const T = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  let err = null; p.on('pageerror', e => { err = e.message; });
  await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?spec=out/new-short-probe.json`);
  for (let i = 0; i < 300 && !(await p.evaluate('!!window.__ready')); i++) { if (err) break; await new Promise(r => setTimeout(r, 200)); }
  const info = err ? null : await p.evaluate('window.__info'); await b.close(); srv.close(); fs.unlinkSync(tmp);
  if (!info) throw new Error('page failed: ' + err); return info.shots.map(s => s.moonFits);
}
const fits = await moonFits();

// ---------- the timeline, with the original's rhythm (measured on its shots 2-6) ----------
// cut flash on frame `start`; the first copy is already flying in 3 frames before the cut (drawn from 2 before);
// copy 2 lands ~19 frames after the cut, then one every 10; the headline ticks 5 frames after a copy appears;
// the fraction pops ~19 frames after the last copy; the shot holds ~11 frames on it. Moon: slow, fast, slow.
const say = F => { const r = F.toFixed(1); return Number.isInteger(+r) && +r > F ? (Math.floor(F * 10) / 10).toFixed(1) : r; };   // 3.95 -> "3.9", never a whole "4.0" that does not fit
// Moon spin: slow, fast, slow (2 -> 6.5 -> 6 -> 1.5 deg/frame, measured on the original), scaled down so a shot never turns more than the original's
// shots do (226-344 deg; India 403 over 157 frames). Unscaled, a 4 s shot with many copies turned ~600 deg and kept most copies on the far side:
// Mexico/Argentina/UK/Kazakhstan showed 31-37 % bare Moon through their second half, the original 9-15 % (tools/coverage-curve.py).
const MAXTURN = 340;
const spinFor = (start, end) => { const L = end - start, k = [[start, 2], [start + Math.round(0.3 * L), 6.5], [start + Math.round(0.75 * L), 6], [end, 1.5]];
  let turn = 0; for (let i = 1; i < k.length; i++) turn += (k[i][0] - k[i - 1][0]) * (k[i][1] + k[i - 1][1]) / 2;
  const f = Math.min(1, MAXTURN / turn); return k.map(([fr, v]) => [fr, +(v * f).toFixed(2)]); };
const shots = []; let t = 0;
countries.forEach((c, i) => {
  const F = fits[i], whole = Math.max(1, Math.floor(F)), extra = F - Math.floor(F) >= 0.75 ? 1 : 0, n = whole + extra;
  // at most MAXE landing moments (the original's longest shot has 12). Up to that, one copy each; beyond it the later moments
  // drop a growing batch at once and the headline jumps (1, 2, 3, 5, 9, 16 … UKs) — a 156-copy shot still lasts ~4 s.
  const MAXE = 12, E = Math.min(whole, MAXE), batch = Array(E).fill(1);
  if (whole > E) { const r = 1.45, w = batch.map((_, k) => k < 3 ? 0 : r ** k), ws = w.reduce((a, b) => a + b, 0); let left = whole - E;
    for (let k = 3; k < E; k++) { const add = k === E - 1 ? left : Math.min(left, Math.round((whole - E) * w[k] / ws)); batch[k] += add; left -= add; } }
  const gap = E > 6 ? Math.max(5, Math.round(80 / (E - 1))) : 10, start = t, copies = []; let count = 0;
  for (let k = 0; k < E + extra; k++) {
    const first = k === 0 ? (i === 0 ? start : start - 3) : start + 19 + (k - 1) * gap, m = k < E ? batch[k] : 1;
    for (let j = 0; j < m; j++) {
      const lab = k < E && j === m - 1 ? (count += m, `${count} ${count === 1 ? c.one : c.many}`) : null;   // one label per moment, on its last copy
      copies.push(i > 0 && k === 0 ? { first, shown: start - 2, tick: start, label: lab } : { first, tick: k === 0 ? start : first + 5, label: lab });
    }
  }
  const last = copies[copies.length - 1].first, revealAt = last + 19, end = revealAt + 11, L = end - start;
  shots.push({ kind: 'wrap', country: c.name, flag: c.flag, title: 'THE MOON FITS', start, end, copies, reveal: { at: revealAt, label: `${say(F)} ${c.many}` },
    radius: 0.446, cy: 0.5766, flagColors: soften(c.flag), ...SHAPE[c.name], place: 'auto', spinKeys: spinFor(start, end) });
  t = end + 1;
});
const spec = { about: `Generated by tools/new-short.mjs from: "${line}". Frames are 30 fps, 1080x1920. Copies, labels and the fraction come from the real outlines wrapped on the Moon.`,
  frames: t, fadeOut: [0.2, 0.42], look, shots };
fs.writeFileSync(path.resolve(outFile), JSON.stringify(spec, null, 1).replace(/\{\s+"first": (-?\d+),\s+("shown": -?\d+,\s+)?"tick": (\w+),\s+"label": ("[^"]*"|null)\s+\}/g, (m, f, s, k, l) => `{ "first": ${f}, ${s ? s.replace(/\s+/g, ' ') : ''}"tick": ${k}, "label": ${l} }`) + '\n');
for (const [i, s] of shots.entries()) console.log(`${s.country}: fits ${fits[i].toFixed(2)} -> ${s.copies.length} copies, frames ${s.start}-${s.end}, ends on "${s.reveal.label}"`);
console.log(`wrote ${outFile}: ${t} frames (${(t / 30).toFixed(1)} s)`);
