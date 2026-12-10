// A 9:16 short, drawn one frame at a time: window.__paint(frame) is the whole API (render.mjs calls it once per frame).
// Nothing depends on wall-clock time, so every frame comes out the same on every run.
// What happens when is NOT in this file: it is in short.json (shots, landings, spin, headline), so the same code plays any comparison.
import * as THREE from 'three';
import { loadWorld, flatCountry, makeWrap, slabGeometry, coveredShare, MOON_AREA, laea, R_MOON } from './geo.js';

export const W = 1080, H = 1920;
const D = Math.PI / 180, q = new URLSearchParams(location.search);
const spec = await (await fetch(q.get('spec') || 'short.json')).json(), look = Object.assign(spec.look || {}, JSON.parse(q.get('look') || '{}'));
const out = document.getElementById('out'), ctx = out.getContext('2d');
const gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); gl.setSize(W, H, false); gl.setPixelRatio(1); gl.setClearColor(0x000000, 0);
gl.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(look.fov ?? 30, W / H, 0.1, 100);   // look.fov: a wide lens close to the Moon bulges its middle
const acc = document.createElement('canvas'); acc.width = W; acc.height = H; const actx = acc.getContext('2d');   // motion blur: sub-frames are averaged here

// ---------- background: black, a fixed sparse starfield, a halo in the flag's colour ----------
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const stars = (() => { const r = rng(69), a = []; for (let i = 0; i < (look.stars ?? 140); i++) a.push([r() * W, r() * H, 0.6 + r() * r() * 1.5, 0.25 + r() * 0.6]); return a; })();
function background(shot) {
  ctx.globalAlpha = 1; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  for (const [x, y, s, a] of stars) { ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.beginPath(); ctx.arc(x, y, s, 0, 7); ctx.fill(); }
  const h = shot.halo ?? look.halo;
  if (h) { const cx = (shot.cx ?? 0.5) * W + (h.dx || 0) * W, cy = (shot.cy ?? 0.572) * H + (h.dy || 0) * W, r0 = (shot.radius ?? 0.44) * W, g = ctx.createRadialGradient(cx, cy, r0 * 0.9, cx, cy, r0 * (h.reach || 1.45));
    g.addColorStop(0, `rgba(${h.rgb},${h.alpha})`); g.addColorStop(1, `rgba(${h.rgb},0)`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
}

// ---------- the Moon ----------
const moonImg = new Image(); moonImg.src = 'assets/moon_1024.jpg'; await moonImg.decode();
const moonTex = (contrast, blur) => { const c = document.createElement('canvas'); c.width = moonImg.width; c.height = moonImg.height; const x = c.getContext('2d');
  x.filter = `contrast(${contrast}) blur(${blur}px)`; x.drawImage(moonImg, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const tex = moonTex(look.moonContrast ?? 1, look.moonBlur ?? 0);
const tilt = new THREE.Group(), moon = new THREE.Group(); scene.add(tilt); tilt.add(moon);            // tilt = the spin axis; moon.rotation.y = the spin
const moonMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0, color: new THREE.Color().setScalar(look.moonGain ?? 1) });
const moonKnee = { value: 99 };   // highlight knee (linear light): above it brightness grows at 30 %; 99 = off. The flat Asia shot sets it (its Moon had a blown hot spot)
if (look.moonLimb) moonMat.onBeforeCompile = sh => {   // the original's Moon darkens toward its edge (outer ring 78 vs 152 here), its flags do not: darken by the angle to the viewer, Moon only
  sh.uniforms.moonKnee = moonKnee;
  sh.fragmentShader = 'uniform float moonKnee;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `float ndv = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
    outgoingLight *= mix(${look.moonLimb.min.toFixed(3)}, 1.0, smoothstep(0.0, ${look.moonLimb.k.toFixed(3)}, ndv));
    outgoingLight = min(outgoingLight, vec3(moonKnee)) + max(outgoingLight - vec3(moonKnee), 0.0) * 0.3;
    #include <opaque_fragment>`); };
const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), moonMat); if (look.moonTurn) moonMesh.quaternion.fromArray(look.moonTurn); moon.add(moonMesh);   // moonTurn: which side of the Moon faces us (fitted to the reference's craters)
const amb = new THREE.AmbientLight(0xffffff, look.ambient ?? 0.9), sun = new THREE.DirectionalLight(0xffffff, look.sun ?? 2.2); sun.position.set(...(look.sunFrom ?? [-3, 4, 6])); scene.add(amb, sun);
function frameMoon(radiusFrac, cx, cy) {
  const alpha = Math.atan(radiusFrac * 2 * (W / H) * Math.tan(cam.fov * Math.PI / 360)); cam.position.set(0, 0, 1 / Math.sin(alpha)); cam.lookAt(0, 0, 0);
  cam.setViewOffset(W, H, -(cx - 0.5) * W, -(cy - 0.5) * H, W, H);
}

// ---------- countries ----------
async function flagTexture(code, recolor, emblem) {
  const img = new Image(); img.src = `node_modules/flag-icons/flags/4x3/${code}.svg`; await img.decode();
  const c = document.createElement('canvas'); c.width = 1024; c.height = 768; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 1024, 768);
  if (recolor) {   // {"#ff9933": "#f7996b"}: every pixel moves by the shift of the listed colour it is nearest to (keeps anti-aliased edges smooth)
    const hex = h => { const n = parseInt(h.slice(1), 16); return { r: (n >> 16) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 }; }, from = Object.keys(recolor).map(hex), to = Object.values(recolor).map(hex), d = x.getImageData(0, 0, 1024, 768), a = d.data;
    for (let i = 0; i < a.length; i += 4) { const r = a[i] / 255, g = a[i + 1] / 255, b = a[i + 2] / 255; let wsum = 0, dr = 0, dg = 0, db = 0;
      from.forEach((f, k) => { const w = 1 / (1e-4 + ((r - f.r) ** 2 + (g - f.g) ** 2 + (b - f.b) ** 2) ** 2); wsum += w; dr += w * (to[k].r - f.r); dg += w * (to[k].g - f.g); db += w * (to[k].b - f.b); });
      a[i] = 255 * Math.min(1, Math.max(0, r + dr / wsum)); a[i + 1] = 255 * Math.min(1, Math.max(0, g + dg / wsum)); a[i + 2] = 255 * Math.min(1, Math.max(0, b + db / wsum)); }
    x.putImageData(d, 0, 0); }
  if (emblem) {    // {"box": [x, y, w, h], "scale": [sx, sy]} in flag fractions: redraw that part of the flag bigger about its own centre, clipped to the box (India: the reference's wheel fills the white band)
    const [bx, by, bw, bh] = emblem.box, [sx, sy] = emblem.scale, k = document.createElement('canvas'); k.width = 1024; k.height = 768; k.getContext('2d').drawImage(c, 0, 0);
    x.save(); x.beginPath(); x.rect(bx * 1024, by * 768, bw * 1024, bh * 768); x.clip(); x.imageSmoothingQuality = 'high';
    x.drawImage(k, bx * 1024, by * 768, bw * 1024, bh * 768, (bx + bw / 2 - bw * sx / 2) * 1024, (by + bh / 2 - bh * sy / 2) * 768, bw * sx * 1024, bh * sy * 768); x.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const lerpArr = (a, x) => { const i = Math.max(0, Math.min(a.length - 1, x)), i0 = Math.floor(i), i1 = Math.min(a.length - 1, i0 + 1); return a[i0] + (a[i1] - a[i0]) * (i - i0); };
// no reference to fit: each copy lands on the side facing the camera when it arrives, at the free spot farthest from the copies already there
function autoPlace(shot, seed) { const r = rng(seed), placed = [], out = [], v = (lon, lat) => [Math.sin(lon * D) * Math.cos(lat * D), Math.sin(lat * D), Math.cos(lon * D) * Math.cos(lat * D)];
  const endV = v(-lerpArr(shot.spin, shot.end - 3 - shot.start), 0), n = shot.copies.length;   // the side that faces us when the shot ends: later copies fill it
  shot.copies.forEach((c, i) => { const front = -lerpArr(shot.spin, (c.first + 3) - shot.start); let best = null, bs = -1e9;   // lon that faces +Z (the camera) when it lands
    const late = i / Math.max(1, n - 1) > 0.5;   // the second half may also land anywhere that will face us at the end (many small copies: the end view must fill up)
    for (let dl = late ? -180 : -70; dl <= (late ? 175 : 70); dl += 5) for (let lat = -65; lat <= 65; lat += 5) { const p = v(front + dl, lat); if (Math.abs(dl) > 70 && p[0] * endV[0] + p[1] * endV[1] + p[2] * endV[2] < Math.cos(80 * D)) continue; const free = placed.length ? Math.min(...placed.map(q => Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))))) : 0;
      const sc = free - 0.004 * Math.hypot(Math.min(Math.abs(dl), 70), lat) + (shot.endPull ?? 0.8) * (i / Math.max(1, n - 1)) * (p[0] * endV[0] + p[1] * endV[1] + p[2] * endV[2]);   /* free: radians to the nearest copy; a small pull back to the middle of the face */ if (sc > bs) { bs = sc; best = { lon: front + dl, lat, roll: i === 0 ? 0 : Math.round(r() * 60 - 30) }; } }
    if (i === 0) best = { lon: front, lat: 0, roll: 0 }; placed.push(v(best.lon, best.lat)); out.push(best); }); return out; }
const world = await loadWorld(), areas = await (await fetch('data/areas.json')).json();
// where a copy sits on the Moon: the slab's own centre is at +Z with north up; lon/lat move it, roll turns it around its centre
const poseQuat = p => new THREE.Quaternion().setFromEuler(new THREE.Euler(-p.lat * D, p.lon * D, 0, 'YXZ')).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -p.roll * D));
// no poses given -> spread the copies evenly (Fibonacci sphere), the first one facing the camera, each with its own roll
function spread(n, seed) { const r = rng(seed), g = Math.PI * (3 - Math.sqrt(5)), a = [{ lon: 0, lat: 0, roll: 0 }];
  for (let i = 1; i < n; i++) { const y = 1 - 2 * (i + 0.5) / n, lon = ((i * g / D + 180) % 360) - 180; a.push({ lon, lat: Math.asin(y) / D, roll: Math.round(r() * 360) }); } return a; }

window.__info = { shots: [] };
for (const [si, shot] of spec.shots.entries()) {
  if (shot.kind !== 'wrap') continue;
  const feat = world.find(f => f.properties.name === shot.country); if (!feat) throw new Error('no outline for ' + shot.country);
  const flat0 = flatCountry(feat, { areaKm2: shot.areaKm2 ?? areas[shot.country], insets: shot.insets || [] });
  // shot.stretch [sx, sy]: 1,1 = the true size. Anything else is a deliberate departure (e.g. to match a reference that draws the country bigger)
  shot.build = (sx = 1, sy = 1) => { const flat = { ...flat0, polys: flat0.polys.map(p => p.map(r => r.map(c => [c[0] * sx, c[1] * sy]))), bbox: { w: flat0.bbox.w * sx, h: flat0.bbox.h * sy }, area: flat0.area * sx * sy };
    const wrap = makeWrap(flat), g = slabGeometry(flat, wrap, { thick: look.thick ?? 0.035, uvBox: shot.flagBox });
    g.clearGroups(); g.addGroup(0, g.userData.topIndexCount, 0); g.addGroup(g.userData.topIndexCount, g.index.count - g.userData.topIndexCount, 1); g.userData.flat = flat; g.userData.wrap = wrap; return g; };
  const geom = shot.build(...(shot.stretch ?? [1, 1])), flat = geom.userData.flat, wrap = geom.userData.wrap, share = coveredShare(geom);
  const flagTex = await flagTexture(shot.flag, shot.flagColors, shot.emblem);
  const top = new THREE.MeshStandardMaterial({ map: flagTex, roughness: look.flagRough ?? 0.7, metalness: 0, side: THREE.DoubleSide, color: new THREE.Color().setScalar(look.flagGain ?? 1),
    emissive: new THREE.Color(1, 1, 1), emissiveMap: flagTex, emissiveIntensity: look.flagFlat ?? 0 });   // flagFlat: share of the flag's colour that ignores the light (the reference's flags stay bright to the limb, its Moon does not)
  const side = new THREE.MeshStandardMaterial({ color: look.wall ?? 0xe9e9e9, roughness: 0.9, side: THREE.DoubleSide });
  // spin: an angle per frame. Either given (fitted to a reference) or built from a speed profile in deg/frame
  if (!shot.spin && !shot.orient) { shot.spin = []; let a = 0; const k = shot.spinKeys ?? [[shot.start, 0.3], [shot.end, 0.3]];
    for (let f = shot.start; f <= shot.end; f++) { let i = 0; while (i < k.length - 2 && f >= k[i + 1][0]) i++; const [f0, v0] = k[i], [f1, v1] = k[i + 1], u = Math.min(1, Math.max(0, (f - f0) / (f1 - f0)));
      shot.spin.push(a); a += v0 + (v1 - v0) * u; } }
  const poses = shot.poses ?? (shot.place === 'auto' && shot.spin ? autoPlace(shot, 100 + si) : spread(shot.copies.length, 100 + si));
  shot.group = new THREE.Group(); shot.group.visible = false; moon.add(shot.group);
  shot.meshes = shot.copies.map((c, i) => { const m = new THREE.Mesh(geom, [top, side]); m.userData.q = poseQuat(poses[i]); m.quaternion.copy(m.userData.q); m.userData.lift = 1 + i * (look.stack ?? 0.004); shot.group.add(m); return m; });
  window.__info.shots.push({ country: shot.country, trueAreaKm2: flat0.area, areaKm2: flat.area, outlineAreaKm2: flat.geomArea, moonFits: MOON_AREA / flat.area, coveredShare: share, fitsFromMesh: 1 / share, wrap: wrap.kind, wrapFits: wrap.fits, verts: geom.userData.verts });
}
// ---------- the flat-map shot: a continent cut out of a satellite picture at the Moon's own scale, the Moon in front of it ----------
const flatScene = new THREE.Scene(), flatCam = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10), layer = document.createElement('canvas'); layer.width = W; layer.height = H; const lctx = layer.getContext('2d');
for (const shot of spec.shots) {
  if (shot.kind !== 'flat') continue;
  const [lon0, lat0] = shot.center ?? [90, 40], span = shot.spanKm ?? 14000, N = 2048, RE = 6371, names = new Set(shot.countries), clip = shot.clipLonMin ?? {};
  const mk = document.createElement('canvas'); mk.width = mk.height = N; const mx = mk.getContext('2d'); mx.fillStyle = '#000'; mx.fillRect(0, 0, N, N); mx.fillStyle = '#fff';
  for (const f of world) { if (!names.has(f.properties.name)) continue; const cl = clip[f.properties.name];
    for (const poly of (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)) { mx.beginPath();
      for (const ring of poly) { const r = cl != null ? ring.filter(([lo]) => lo >= cl || lo < -160) : ring; if (r.length < 4) continue;
        r.forEach(([lo, la], i) => { const q = laea(lo, la, lon0, lat0, RE), x = (q[0] / span + 0.5) * N, y = (0.5 - q[1] / span) * N; i ? mx.lineTo(x, y) : mx.moveTo(x, y); }); mx.closePath(); }
      mx.fill('evenodd'); } }
  const maskTex = new THREE.CanvasTexture(mk); maskTex.channel = 1; const eim = new Image(); eim.src = shot.texture ?? 'assets/earth_atmos_2048.jpg'; await eim.decode(); const ec = document.createElement('canvas'); ec.width = eim.width; ec.height = eim.height; const ex = ec.getContext('2d'); ex.drawImage(eim, 0, 0);
  if (shot.mapCurve) { const { gamma = 1, gain = [1, 1, 1] } = shot.mapCurve, d = ex.getImageData(0, 0, ec.width, ec.height), p = d.data, lut = gain.map(k => Uint8ClampedArray.from({ length: 256 }, (_, i) => 255 * Math.pow(i / 255, gamma) * k));   // the satellite picture is dark: lift it with a curve measured against the reference's map
    const sat = shot.mapCurve.sat ?? 1, grade = shot.mapCurve.grade;   /* grade: [[brightness, kR, kG, kB], ...] colour multipliers by brightness, matched band by band to the reference's map */
    const gradeAt = y => { if (y <= grade[0][0]) return grade[0].slice(1); for (let k = 1; k < grade.length; k++) if (y <= grade[k][0]) { const a = grade[k - 1], b2 = grade[k], t = (y - a[0]) / (b2[0] - a[0]); return [1, 2, 3].map(c => a[c] + (b2[c] - a[c]) * t); } return grade[grade.length - 1].slice(1); };
    for (let i = 0; i < p.length; i += 4) { let r = lut[0][p[i]], gg = lut[1][p[i + 1]], b = lut[2][p[i + 2]]; if (sat !== 1) { const y = 0.3 * r + 0.59 * gg + 0.11 * b; r = y + (r - y) * sat; gg = y + (gg - y) * sat; b = y + (b - y) * sat; }
      if (grade) { const k = gradeAt((r + gg + b) / 3); r *= k[0]; gg *= k[1]; b *= k[2]; } p[i] = r; p[i + 1] = gg; p[i + 2] = b; } ex.putImageData(d, 0, 0); }
  if (shot.snow) {   /* real snow from a winter picture (NASA Blue Marble, January), only north of `lat` (fading in over `soft` degrees), tinted to the reference's snow colour */
    const { src, lat = 65, soft = 4, lo = 150, hi = 215, gain = [1, 1, 1] } = shot.snow, sim = new Image(); sim.src = src; await sim.decode();
    const sc = document.createElement('canvas'); sc.width = ec.width; sc.height = ec.height; const sx = sc.getContext('2d'); sx.drawImage(sim, 0, 0, ec.width, ec.height);
    const s = sx.getImageData(0, 0, ec.width, ec.height).data, d = ex.getImageData(0, 0, ec.width, ec.height), p = d.data, sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let y = 0; y < ec.height; y++) { const la = 90 - (y + 0.5) / ec.height * 180, wl = sm(lat, lat + soft, la); if (wl <= 0) continue;
      for (let x = 0; x < ec.width; x++) { const i = (y * ec.width + x) * 4, mn = Math.min(s[i], s[i + 1], s[i + 2]), w = wl * sm(lo, hi, mn) * (1 - sm(20, 45, Math.max(s[i], s[i + 1], s[i + 2]) - mn));
        if (w > 0) for (let c = 0; c < 3; c++) p[i + c] = p[i + c] * (1 - w) + s[i + c] * gain[c] * w; } }
    ex.putImageData(d, 0, 0); }
  const earth = new THREE.CanvasTexture(ec); earth.colorSpace = THREE.SRGBColorSpace; earth.anisotropy = 8;
  const g = new THREE.PlaneGeometry(span, span, 200, 200), P = g.attributes.position, uv = [], s0 = Math.sin(lat0 * D), c0 = Math.cos(lat0 * D);
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), rho = Math.hypot(x, y), c = 2 * Math.asin(Math.min(1, rho / (2 * RE))), sc = Math.sin(c), cc = Math.cos(c);   // inverse equal-area map: plane km -> lon/lat -> where to look in the satellite picture
    const la = rho ? Math.asin(cc * s0 + y * sc * c0 / rho) : lat0 * D, lo = lon0 * D + (rho ? Math.atan2(x * sc, rho * c0 * cc - y * s0 * sc) : 0); uv.push(((lo / D + 540) % 360) / 360, (la / D + 90) / 180); }
  g.setAttribute('uv1', g.attributes.uv.clone()); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (shot.moonLook) shot.moonTexture = moonTex(shot.moonLook.contrast ?? 1, shot.moonLook.blur ?? 0);   // the small Moon in front of the map: its own contrast/softness
  shot.map = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: earth, alphaMap: maskTex, transparent: true, color: new THREE.Color().setScalar(shot.mapGain ?? 1) })); shot.map.visible = false; flatScene.add(shot.map);
}
function faceArt(cx, cy, r) {            // my own gag for the last beat: the Moon puts on sunglasses and grins (the original uses a meme face that is not mine to use)
  ctx.save(); ctx.translate(cx, cy); ctx.lineJoin = ctx.lineCap = 'round';
  ctx.fillStyle = '#f4ead2'; ctx.strokeStyle = '#111'; ctx.lineWidth = r * 0.07; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#111'; for (const sx of [-1, 1]) { ctx.beginPath(); ctx.roundRect(sx * r * 0.42 - r * 0.33, -r * 0.42, r * 0.66, r * 0.42, r * 0.14); ctx.fill(); }
  ctx.beginPath(); ctx.moveTo(-r * 0.12, -r * 0.3); ctx.lineTo(r * 0.12, -r * 0.3); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-r * 0.75, -r * 0.33); ctx.lineTo(-r * 0.98, -r * 0.45); ctx.moveTo(r * 0.75, -r * 0.33); ctx.lineTo(r * 0.98, -r * 0.45); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = r * 0.05; for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sx * r * 0.42 - r * 0.2, -r * 0.33); ctx.lineTo(sx * r * 0.42 - r * 0.05, -r * 0.33); ctx.stroke(); }
  ctx.strokeStyle = '#111'; ctx.lineWidth = r * 0.07; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(-r * 0.5, r * 0.28); ctx.quadraticCurveTo(0, r * 0.42, r * 0.58, r * 0.16); ctx.quadraticCurveTo(r * 0.2, r * 0.8, -r * 0.5, r * 0.28); ctx.fill(); ctx.stroke();
  ctx.restore();
}
function paintFlat(shot, frame) {
  const R = shot.radius ?? 0.167, cx = shot.cx ?? 0.5, cy = shot.cy ?? 0.594, kmpp = R_MOON / (R * W), t = frame - shot.start, [mxk, myk] = shot.mapAt ?? [0, 0];
  background(shot);
  const draw3d = () => { lctx.clearRect(0, 0, W, H);
    flatCam.left = -cx * W * kmpp; flatCam.right = (1 - cx) * W * kmpp; flatCam.top = cy * H * kmpp; flatCam.bottom = -(1 - cy) * H * kmpp; flatCam.updateProjectionMatrix();
    shot.map.visible = true; shot.map.position.set(mxk, myk, 0); gl.render(flatScene, flatCam); lctx.drawImage(gl.domElement, 0, 0); shot.map.visible = false;
    if (shot.moonTexture) { moonMat.map = shot.moonTexture; moonMat.color.setScalar(shot.moonLook.gain ?? look.moonGain ?? 1); } moonKnee.value = shot.moonLook?.knee ?? 99;
    frameMoon(R, cx, cy); tilt.rotation.set(0, 0, 0); moon.rotation.set(shot.moonTilt ?? 0.25, (shot.spin0 ?? 40) * D + t * (shot.spinDeg ?? 0.45) * D, (shot.moonRoll ?? 0) * D); gl.render(scene, cam); lctx.drawImage(gl.domElement, 0, 0); moonKnee.value = 99; if (shot.moonTexture) { moonMat.map = tex; moonMat.color.setScalar(look.moonGain ?? 1); } };   // moonRoll: turn the face upright (near side, maria up-left)
  draw3d();
  // the shot opens zoomed in and pulls back fast (blurred along the zoom), then eases to rest
  const zk = shot.zoom ?? [2.28, 1.9, 1.6, 1.38, 1.22, 1.11, 1.08, 1.06, 1.045, 1.03, 1.02, 1.012, 1.006, 1.002], z = x => lerpArr([...zk, 1], Math.max(0, x)) * (1 + (shot.drift ?? 0) * Math.max(0, x - zk.length)), n = t < zk.length ? 8 : 1;   // drift: after the zoom the picture keeps creeping in, like a camera never quite at rest
  for (let i = 0; i < n; i++) { const zz = z(t + ((i + 0.5) / n - 0.5) * (shot.zoomShutter ?? 0.9)); ctx.save(); ctx.globalAlpha = 1 / (i + 1); ctx.translate(cx * W, cy * H); ctx.scale(zz, zz); ctx.translate(-cx * W, -cy * H); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(layer, 0, 0); ctx.restore(); }
  const fl = shot.flashUnderText ? shot.flash?.[t] : 0; if (fl) { ctx.save(); if (shot.flashAdd) ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = `rgba(255,255,255,${fl})`; ctx.fillRect(0, 0, W, H); ctx.restore(); }   // flashAdd: light added on top keeps the colours (the original's map stays green under its flash)   // the original's headline sits above its cut flash
  const L = shot.lines ?? [], S = shot.text ?? {};
  if (L[0]) drawLine(L[0].map(([tx, c]) => [tx, c ?? T.white]), S.size1 ?? 95, S.base1 ?? 190, 1, S.track1 ?? 0);
  if (L[1]) drawLine(L[1].map(([tx, c]) => [tx, c ?? T.white]), S.size2 ?? 70, S.base2 ?? 320, 1, S.track2 ?? 0);
  const lb = shot.label; if (lb && frame >= lb.from && frame <= lb.to) drawLine([[lb.text, T.white]], lb.size ?? 45, lb.base ?? 1392, 1);
  const fc = shot.face; if (fc && frame >= fc.from) { const k = frame - fc.from, pop = fc.pop ?? [1.4, 1.22, 1.1, 1.03]; faceArt(cx * W, cy * H, R * W * (fc.size ?? 1.02) * (k < pop.length ? pop[k] : 1)); }
}

// ---------- headline ----------
const font = look.font ?? 'Open Sans';
try { const ff = new FontFace('Open Sans', 'url(node_modules/@fontsource/open-sans/files/open-sans-latin-800-normal.woff2)', { weight: '800' }); document.fonts.add(await ff.load()); } catch (e) { console.error('font', e.message); }
const T = Object.assign({ line1Size: 70, line1Base: 168, line2Size: 130, line2Base: 324, white: '#ffffff', gold: '#f5cb3f', pop: [1.069, 1.038, 1.017], track1: 2, popBig: [1.22, 1.165, 1.12, 1.085, 1.05, 1.03, 1.01], track: 0, maxW: 0.867, popMaxW: 0.88 }, look.text || {});
function drawLine(parts, size, base, scale, track = 0, fit = false) {
  ctx.save(); ctx.font = `800 ${size}px "${font}"`; ctx.textBaseline = 'alphabetic'; if ('letterSpacing' in ctx) ctx.letterSpacing = track + 'px';
  const w = parts.reduce((s, [t]) => s + ctx.measureText(t).width, 0), capMid = base - size * 0.357;
  if (fit) scale = Math.min(scale * Math.min(1, T.maxW * W / w), T.popMaxW * W / w);   // like the original: a long line shrinks to ~87 % of the width, and its pop never grows past ~88 %
  ctx.translate(W / 2, capMid); ctx.scale(scale, scale); ctx.translate(-w / 2, size * 0.357);
  ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
  let x = 0; for (const [t, col] of parts) { ctx.fillStyle = col; ctx.fillText(t, x, 0); x += ctx.measureText(t).width; } ctx.restore();
}
function headline(shot, f) {
  if (look.text === false) return;
  let label = shot.copies[0].label, since = 99, big = false;
  for (const e of [...shot.copies.map(c => ({ at: c.tick, label: c.label })), ...(shot.reveal ? [{ at: shot.reveal.at, label: shot.reveal.label, big: true }] : [])])
    if (e.at != null && f >= e.at) { if (e.label) label = e.label; since = f - e.at; big = !!e.big; }
  const curve = big ? T.popBig : T.pop, s = since < curve.length ? curve[since] : 1, [num, ...rest] = label.split(' ');
  drawLine([[shot.title ?? 'THE MOON FITS', T.white]], T.line1Size, T.line1Base, 1, T.track1);
  drawLine([[num + ' ', T.white], [rest.join(' '), T.gold]], T.line2Size, T.line2Base, s, 0, true);
}

// ---------- glow: what is bright near the Moon's edge spills light onto the black around it ----------
const gw = 270, gh = 480, glowC = document.createElement('canvas'), blurC = document.createElement('canvas'); glowC.width = blurC.width = gw; glowC.height = blurC.height = gh;
const gctx = glowC.getContext('2d', { willReadFrequently: true }), bctx = blurC.getContext('2d', { willReadFrequently: true });
const toLin = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
const toSrgb = v => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
let glowShot = null;                                                 // a shot may scale the glow (shot.glowK): the reference's halo is strong for India and Canada, almost none for Brazil and Russia
function glow(layer) {
  const g = look.glow; if (!g) return; const gk = glowShot?.glowK ?? 1; if (!gk) return; const [t0, t1] = g.threshold ?? [0.75, 0.92], sat = g.sat ?? 1.4;
  // 1. keep only what is very bright (the flag's saffron and white near the edge; the grey Moon stays dark), in linear light
  gctx.clearRect(0, 0, gw, gh); gctx.drawImage(layer, 0, 0, gw, gh); const src = gctx.getImageData(0, 0, gw, gh), p = src.data;
  for (let i = 0; i < p.length; i += 4) { const al = p[i + 3] / 255, r = toLin[p[i]] * al, gg = toLin[p[i + 1]] * al, b = toLin[p[i + 2]] * al, m = Math.max(r, gg, b), u = Math.min(1, Math.max(0, (m - t0) / (t1 - t0))), w = u * u * (3 - 2 * u);
    p[i] = 255 * Math.pow(r, sat) * w; p[i + 1] = 255 * Math.pow(gg, sat) * w; p[i + 2] = 255 * Math.pow(b, sat) * w; p[i + 3] = 255; }      // stored LINEAR (0-255) so the blur adds light, not paint
  gctx.putImageData(src, 0, 0);
  // 2. blur it wide, 3. scale, back to sRGB, add on top of the background
  for (const [sigma, k] of g.layers) {
    bctx.fillStyle = '#000'; bctx.fillRect(0, 0, gw, gh); bctx.filter = `blur(${sigma}px)`; bctx.drawImage(glowC, 0, 0); bctx.filter = 'none';
    const d = bctx.getImageData(0, 0, gw, gh), a = d.data;
    for (let i = 0; i < a.length; i += 4) { a[i] = toSrgb(Math.min(1, a[i] / 255 * k * gk)); a[i + 1] = toSrgb(Math.min(1, a[i + 1] / 255 * k * gk)); a[i + 2] = toSrgb(Math.min(1, a[i + 2] / 255 * k * gk)); }
    bctx.putImageData(d, 0, 0); ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(blurC, 0, 0, W, H); ctx.restore(); }
}

// ---------- one frame ----------
const FLY = look.fly ?? [1.46, 1.33, 1.2, 1.1, 1.03];           // a copy's size on its first 5 visible frames (1 = on the Moon), measured on the original
const qTmp = new THREE.Quaternion();
const flyScale = (k, F = FLY) => k >= F.length ? 1 : lerpArr([...F, 1], Math.max(0, k));   // shot.fly overrides: shots 2-6 of the original land faster than India
function pose3d(shot, t) {                                       // t = frame, may be fractional (motion blur sub-frames)
  if (shot.orient) { const x = Math.max(0, Math.min(shot.orient.length - 1, t - shot.start)), i = Math.floor(x), j = Math.min(shot.orient.length - 1, i + 1);   // a fitted orientation per frame
    moon.quaternion.fromArray(shot.orient[i]).slerp(qTmp.fromArray(shot.orient[j]), x - i); tilt.rotation.set(0, 0, 0); }
  else { moon.rotation.set(0, lerpArr(shot.spin, t - shot.start) * D, 0); tilt.rotation.set((shot.tilt?.[0] ?? 0) * D, 0, (shot.tilt?.[1] ?? 0) * D); }
  shot.copies.forEach((c, i) => { const m = shot.meshes[i], k = t - c.first; m.visible = t - (c.shown ?? c.first) > -0.5;     // on its first frame a copy is there for the whole shutter (solid, not a ghost)
    m.scale.setScalar(flyScale(Math.max(0, k), shot.fly) * m.userData.lift); });
  shot.group.quaternion.identity();
  // the next shot's first copy is already in the air over this Moon on the last frames before the cut
  const next = spec.shots[spec.shots.indexOf(shot) + 1];
  if (next?.meshes && t - (next.copies[0].shown ?? next.copies[0].first) > -0.5) { const k = Math.max(0, t - next.copies[0].first); next.group.visible = true; next.meshes.forEach((m, i) => { m.visible = i === 0; m.scale.setScalar(flyScale(k, next.fly) * 1.03); });
    next.group.quaternion.copy(moon.quaternion).invert().multiply(qTmp.fromArray(next.orient?.[0] ?? [0, 0, 0, 1])); }
}
function paint3d(shot, f) {
  glowShot = shot;
  const n = look.blur === false ? 1 : (look.subframes ?? 8), shutter = look.shutter ?? 0.6;
  if (n === 1) { pose3d(shot, f); gl.render(scene, cam); glow(gl.domElement); ctx.drawImage(gl.domElement, 0, 0); return; }
  actx.clearRect(0, 0, W, H);
  for (let i = 0; i < n; i++) { pose3d(shot, f + ((i + 0.5) / n - 0.5) * shutter); gl.render(scene, cam); actx.globalCompositeOperation = 'lighter'; actx.globalAlpha = 1 / n; actx.drawImage(gl.domElement, 0, 0); }
  actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; glow(acc); ctx.drawImage(acc, 0, 0);
}
// holdFirst 2.75: the original repeats its first picture on frames 0-2; that picture is the landing at time 2.75
const holdTime = (shot, f) => (shot.holdFirst != null && f < shot.start + Math.ceil(shot.holdFirst)) ? shot.start + shot.holdFirst : f;
window.__paint = frame => {
  const shot = spec.shots.find(s => frame >= s.start && frame <= s.end) ?? spec.shots[spec.shots.length - 1];
  for (const s of spec.shots) if (s.group) s.group.visible = s === shot;
  if (shot.kind === 'flat') { moonMesh.quaternion.fromArray(look.moonTurn ?? [0, 0, 0, 1]); paintFlat(shot, frame); }
  else { moonMesh.quaternion.fromArray(shot.moonTurn ?? look.moonTurn ?? [0, 0, 0, 1]);   // which side of the Moon's own sphere faces us: per shot if fitted
    frameMoon(shot.radius ?? 0.44, shot.cx ?? 0.5, shot.cy ?? 0.572); background(shot); paint3d(shot, holdTime(shot, frame)); headline(shot, frame); }
  const fo = spec.fadeOut?.[frame - (spec.frames - spec.fadeOut.length)]; if (fo) { ctx.fillStyle = `rgba(255,255,255,${fo})`; ctx.fillRect(0, 0, W, H); }   // the short ends into white
  const fl = (shot.flash ?? look.cutFlash ?? [0.34, 0.25, 0.17, 0.08])[frame - shot.start];        // a cut is a white flash that fades over 4 frames (not on the very first shot)
  if (fl && shot !== spec.shots[0] && !shot.flashUnderText) { ctx.fillStyle = `rgba(255,255,255,${fl})`; ctx.fillRect(0, 0, W, H); }
};
// for tools/fit-poses.mjs: draw the 3D layer only, small, with a given spin angle and poses, and hand back the pixels
window.__fit = { spec, THREE, gl, scene, cam, moon, moonMesh, tilt, poseQuat, frameMoon, D, flyScale, holdTime };
window.__frames = spec.frames; window.__paint(+(q.get('f') || 0)); window.__ready = true;
