// Country outline (Natural Earth, lon/lat) -> a curved slab that covers its TRUE share of the Moon.
//   1. project the country to a flat equal-area map in km (Lambert azimuthal, centred on the country)
//   2. scale so the flat area equals the official area in km²
//   3. wrap the flat shape onto a sphere of the Moon's radius with an equal-area mapping
//      (Lambert azimuthal for compact countries, sinusoidal along the long axis for stretched ones like Russia)
// Equal-area in, equal-area out: the slab covers area/moonArea of the sphere, whatever the shape looks like.
import * as THREE from 'three';
import { feature } from 'topojson-client';

export const R_EARTH = 6371.0088, R_MOON = 1737.4, MOON_AREA = 4 * Math.PI * R_MOON * R_MOON;   // 37.93 million km²
const D = Math.PI / 180;
const vec = (lon, lat) => [Math.cos(lat * D) * Math.sin(lon * D), Math.sin(lat * D), Math.cos(lat * D) * Math.cos(lon * D)];

export function laea(lon, lat, lon0, lat0, R = R_EARTH) {            // sphere -> plane, km
  const l = (lon - lon0) * D, p = lat * D, p0 = lat0 * D;
  const k = Math.sqrt(2 / (1 + Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l)));
  return [R * k * Math.cos(p) * Math.sin(l), R * k * (Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l))];
}
const ringArea = r => { let a = 0; for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const centroidLL = rings => { let s = [0, 0, 0]; for (const r of rings) for (const [lo, la] of r) { const v = vec(lo, la); s[0] += v[0]; s[1] += v[1]; s[2] += v[2]; }
  const n = Math.hypot(...s); return [Math.atan2(s[0], s[2]) / D, Math.asin(s[1] / n) / D]; };
const angDist = (a, b) => { const u = vec(...a), v = vec(...b); return Math.acos(Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])) * R_EARTH; };

export async function loadWorld(url = 'node_modules/world-atlas/countries-50m.json') {
  const topo = await (await fetch(url)).json(); return feature(topo, topo.objects.countries).features;
}

// -> { polys: [[outer, hole, ...]] in km (north up, centred), area (km², after scaling), bbox, geomArea }
export function flatCountry(feat, { areaKm2 = null, insets = [], clipLonMin = null } = {}) {
  let polys = (feat.geometry.type === 'Polygon' ? [feat.geometry.coordinates] : feat.geometry.coordinates).map(p => p.map(r => r.slice(0, -1)));
  if (clipLonMin != null) polys = polys.map(p => p.map(r => r.filter(([lo]) => lo >= clipLonMin || lo < -160)).filter(r => r.length > 3)).filter(p => p.length);
  // main part = the biggest polygon; far-away pieces (overseas territories) are dropped unless an inset rule claims them
  const info = polys.map(p => { const c = centroidLL([p[0]]); const f = p[0].map(([lo, la]) => laea(lo, la, c[0], c[1])); return { p, c, a: Math.abs(ringArea(f)), rad: Math.max(...f.map(q => Math.hypot(q[0], q[1]))) }; });
  info.sort((a, b) => b.a - a.a); const main = info[0], total = info.reduce((s, i) => s + i.a, 0);
  const groups = [{ parts: [], dx: 0, dy: 0 }, ...insets.map(i => ({ ...i, parts: [] }))];
  for (const i of info) {
    const g = insets.findIndex(s => i.c[0] >= s.lon[0] && i.c[0] <= s.lon[1] && i.c[1] >= s.lat[0] && i.c[1] <= s.lat[1]);
    if (g >= 0) groups[g + 1].parts.push(i);
    else if (i === main || (angDist(i.c, main.c) < main.rad * 1.25 + i.rad && i.a > total * 0.0004)) groups[0].parts.push(i);
  }
  const out = [];
  for (const g of groups) { if (!g.parts.length) continue;
    const c = centroidLL(g.parts.map(i => i.p[0]));
    for (const i of g.parts) out.push(i.p.map(r => r.map(([lo, la]) => { const q = laea(lo, la, c[0], c[1]); const k = g.scale ?? 1; return [q[0] * k + (g.dx || 0), q[1] * k + (g.dy || 0)]; })));   // an inset may be drawn smaller (scale) and is moved by dx, dy km
  }
  let geomArea = 0; for (const p of out) { geomArea += Math.abs(ringArea(p[0])); for (const h of p.slice(1)) geomArea -= Math.abs(ringArea(h)); }
  const s = areaKm2 ? Math.sqrt(areaKm2 / geomArea) : 1; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const p of out) for (const r of p) for (const q of r) { q[0] *= s; q[1] *= s; x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; for (const p of out) for (const r of p) for (const q of r) { q[0] -= cx; q[1] -= cy; }
  return { polys: out, area: geomArea * s * s, geomArea, bbox: { w: x1 - x0, h: y1 - y0 } };
}

// flat km -> unit direction on the Moon. The slab's centre sits at +Z, its "up" at +Y.
export function makeWrap(flat) {
  let maxR = 0, sxx = 0, syy = 0, sxy = 0, n = 0;
  for (const p of flat.polys) for (const q of p[0]) { maxR = Math.max(maxR, Math.hypot(q[0], q[1])); sxx += q[0] * q[0]; syy += q[1] * q[1]; sxy += q[0] * q[1]; n++; }
  if (maxR < 1.8 * R_MOON) return { kind: 'azimuthal', fits: true, f: (x, y) => { const rho = Math.hypot(x, y); if (rho < 1e-9) return [0, 0, 1];
    const c = 2 * Math.asin(Math.min(1, rho / (2 * R_MOON))), s = Math.sin(c) / rho; return [x * s, y * s, Math.cos(c)]; } };
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), ct = Math.cos(-th), st = Math.sin(-th);           // long axis onto the equator
  let fits = true; const f = (x, y) => { const u = x * ct - y * st, v = x * st + y * ct, lat = v / R_MOON, cl = Math.cos(lat);
    if (Math.abs(lat) >= Math.PI / 2 || Math.abs(u) > Math.PI * R_MOON * cl) { fits = false; return [0, Math.sign(v), 0]; }
    const lon = u / (R_MOON * cl); const d = [cl * Math.sin(lon), Math.sin(lat), cl * Math.cos(lon)];
    return [d[0] * ct + d[1] * st, -d[0] * st + d[1] * ct, d[2]]; };                                   // turn back so north stays up at the centre
  for (const p of flat.polys) for (const q of p[0]) f(q[0], q[1]);
  return { kind: 'sinusoidal', fits, f };
}

// triangulate + subdivide (edges <= maxEdge km) so the slab can bend; returns flat triangles + boundary edges
function mesh2d(polys, maxEdge) {
  const V = [], T = [];
  for (const p of polys) { const base = V.length, pts = p.map(r => r.map(q => new THREE.Vector2(q[0], q[1])));
    const tris = THREE.ShapeUtils.triangulateShape(pts[0], pts.slice(1)); for (const r of p) for (const q of r) V.push([q[0], q[1]]);
    for (const t of tris) T.push([t[0] + base, t[1] + base, t[2] + base]); }
  for (let pass = 0; pass < 12; pass++) {
    const mid = new Map(), key = (a, b) => a < b ? a + '_' + b : b + '_' + a; let any = false;
    const long = (a, b) => Math.hypot(V[a][0] - V[b][0], V[a][1] - V[b][1]) > maxEdge;
    const m = (a, b) => { const k = key(a, b); if (!mid.has(k)) { V.push([(V[a][0] + V[b][0]) / 2, (V[a][1] + V[b][1]) / 2]); mid.set(k, V.length - 1); } return mid.get(k); };
    const next = [];
    for (const [a, b, c] of T) { const e = [long(a, b), long(b, c), long(c, a)], k = e[0] + e[1] + e[2];
      if (!k) { next.push([a, b, c]); continue; } any = true;
      if (k === 3) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); next.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]); }
      else if (k === 1) { const [p, q, r] = e[0] ? [a, b, c] : e[1] ? [b, c, a] : [c, a, b]; const pq = m(p, q); next.push([p, pq, r], [pq, q, r]); }
      else { const [p, q, r] = !e[0] ? [c, a, b] : !e[1] ? [a, b, c] : [b, c, a]; const pq = m(p, q), rp = m(r, p);   // edge qr is the short one
        next.push([p, pq, rp], [pq, q, r], [pq, r, rp]); } }
    T.length = 0; T.push(...next); if (!any) break;
  }
  for (const t of T) { const [a, b, c] = t; if ((V[b][0] - V[a][0]) * (V[c][1] - V[a][1]) - (V[c][0] - V[a][0]) * (V[b][1] - V[a][1]) < 0) { t[1] = c; t[2] = b; } }
  const cnt = new Map(); for (const [a, b, c] of T) for (const [p, q] of [[a, b], [b, c], [c, a]]) { const k = p < q ? p + '_' + q : q + '_' + p; cnt.set(k, (cnt.get(k) || 0) + 1); }
  const edges = []; for (const [a, b, c] of T) for (const [p, q] of [[a, b], [b, c], [c, a]]) if (cnt.get(p < q ? p + '_' + q : q + '_' + p) === 1) edges.push([p, q]);
  return { V, T, edges };
}

// The slab: top face at radius 1+thick, walls down to 1-sink (unit sphere = the Moon). uv = the flat bounding box, so one flag covers it.
export function slabGeometry(flat, wrap, { thick = 0.035, sink = 0.01, maxEdge = 150, uvBox = null } = {}) {
  const { V, T, edges } = mesh2d(flat.polys, maxEdge), pos = [], nor = [], uv = [], idx = [];
  const dirs = V.map(q => wrap.f(q[0], q[1])), ub = uvBox ?? [0, 0, 1, 1], uvs = V.map(q => [ub[0] + (q[0] / flat.bbox.w + 0.5) * (ub[2] - ub[0]), ub[1] + (q[1] / flat.bbox.h + 0.5) * (ub[3] - ub[1])]), top = 1 + thick, bot = 1 - sink;
  dirs.forEach((d, i) => { pos.push(d[0] * top, d[1] * top, d[2] * top); nor.push(d[0], d[1], d[2]); uv.push(uvs[i][0], uvs[i][1]); });
  for (const t of T) idx.push(t[0], t[1], t[2]);
  for (const [a, b] of edges) { const A = dirs[a], B = dirs[b], n0 = pos.length / 3;
    const e = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
    let N = [e[1] * m[2] - e[2] * m[1], e[2] * m[0] - e[0] * m[2], e[0] * m[1] - e[1] * m[0]]; const l = Math.hypot(...N) || 1; N = N.map(v => v / l);
    for (const [d, r, u] of [[A, top, uvs[a]], [B, top, uvs[b]], [A, bot, uvs[a]], [B, bot, uvs[b]]]) { pos.push(d[0] * r, d[1] * r, d[2] * r); nor.push(N[0], N[1], N[2]); uv.push(u[0], u[1]); }
    idx.push(n0, n0 + 2, n0 + 1, n0 + 1, n0 + 2, n0 + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.userData = { verts: V.length, tris: T.length, topIndexCount: T.length * 3 };
  return g;
}

// measured, not assumed: the top face's share of the unit sphere (triangle areas on the sphere / 4π)
export function coveredShare(geom) {
  const p = geom.attributes.position, ix = geom.index.array, n = geom.userData.topIndexCount, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); let s = 0;
  for (let i = 0; i < n; i += 3) { a.fromBufferAttribute(p, ix[i]).normalize(); b.fromBufferAttribute(p, ix[i + 1]).normalize(); c.fromBufferAttribute(p, ix[i + 2]).normalize();
    s += Math.abs(2 * Math.atan2(a.dot(b.clone().cross(c)), 1 + a.dot(b) + b.dot(c) + c.dot(a))); }
  return s / (4 * Math.PI);
}
