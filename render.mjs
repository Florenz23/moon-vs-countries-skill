// node render.mjs index.html <outdir> range a b [--mp4 out/name.mp4] [--scale 0.5]   -> <outdir>/0000.png …, optional mp4
// node render.mjs index.html <outdir> frames f1 f2 …                                  -> <outdir>/NNNN.png for those frames only
// 1080x1920, 30 fps. window.__paint(frame) draws one frame into canvas#out; deterministic. Serves this folder over http
// (ES modules do not load from file://). Adapted from the EN-66 build (3d-scene-real-video/render.mjs).
import { chromium } from 'playwright'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
const W = 1080, H = 1920, FPS = 30;
const args = process.argv.slice(2), mi = args.indexOf('--mp4'), mp4 = mi >= 0 ? args.splice(mi, 2)[1] : null;
const [page, out, mode, ...rest] = args; fs.mkdirSync(out, { recursive: true });
const T = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(root)) { r.writeHead(403); return r.end(); }
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); });
await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }); let errs = 0, fatal = null;
p.on('pageerror', e => { errs++; if (!fatal) fatal = e.message; console.log('ERR', e.message); });
p.on('console', m => m.type() === 'error' ? (errs++, console.log('CONSOLE', m.text())) : process.env.LOG && console.log('LOG', m.text()));
p.on('response', r => r.status() >= 400 && console.log('HTTP', r.status(), r.url()));
await p.goto(`http://127.0.0.1:${srv.address().port}/${page}`);
for (let i = 0; i < 300 && !(await p.evaluate('!!window.__ready')); i++) { if (fatal) { console.log('page failed to load:', fatal); process.exit(1); } await new Promise(r => setTimeout(r, 200)); }
const n = f => String(f).padStart(4, '0');
const shot = async f => { await p.evaluate(f => window.__paint(f), +f); await p.screenshot({ path: `${out}/${n(f)}.png`, clip: { x: 0, y: 0, width: W, height: H } }); };
const frames = mode === 'range' ? Array.from({ length: +rest[1] - +rest[0] + 1 }, (_, i) => +rest[0] + i) : rest.map(Number);
const t0 = Date.now(); for (const f of frames) await shot(f);
console.log(`${frames.length} frames, ${((Date.now() - t0) / frames.length).toFixed(0)} ms/frame, ${errs} page errors`);
await b.close(); srv.close();
if (mp4 && mode === 'range') { const a = +rest[0], z = +rest[1]; fs.mkdirSync(path.dirname(mp4), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-start_number', String(a), '-i', `${out}/%04d.png`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '14', '-r', String(FPS), '-frames:v', String(z - a + 1), mp4], { stdio: 'inherit' });
  console.log('wrote', mp4); }
if (errs) process.exitCode = 1;
