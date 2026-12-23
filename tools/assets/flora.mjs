// Plants, canyon walls and river obstacles for the Brazilian phases. Wood is swept tubes, foliage is alpha-tested cards from the leaf atlas.
import { V, hex, mix, mix3, clamp, smooth, cone, ellipsoid, box, tube, noise, fbm, compose, mesh, join, smin } from './sdf.mjs';
import { rng } from './textures.mjs';

const TAU = Math.PI * 2, add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => add(a, b, -1), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a), norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const vec = { add, sub, dot, len, norm, cross };
export class Builder { // raw triangle mesh with the same layout the SDF mesher outputs
  p = []; n = []; c = []; u = []; i = [];
  v(p, n, c, u) { this.p.push(...p); this.n.push(...n); this.c.push(...c); this.u.push(...u); return this.p.length / 3 - 1; }
  tri(...a) { this.i.push(...a); }
  get out() { return { pos: new Float32Array(this.p), nor: new Float32Array(this.n), col: new Float32Array(this.c), uv: new Float32Array(this.u), idx: new Uint32Array(this.i), weights: null }; }
}
/** Tapered limb through [x,y,z,r] points; shape(angle, t) can flute the radius. */
export function sweep(b, pts, sides, color, { shape = () => 1, rough = 0.92 } = {}) {
  let side = norm(Math.abs(norm(sub(pts[1], pts[0]))[1]) > 0.9 ? [1, 0, 0] : cross([0, 1, 0], sub(pts[1], pts[0]))), prev = -1; const pos = [];
  pts.forEach((q, k) => {
    const d = norm(sub(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)])), f = norm(cross(side, d)); side = norm(cross(d, f)); const t = k / (pts.length - 1), first = b.p.length / 3;
    for (let j = 0; j <= sides; j++) { const a = (j / sides) * TAU, r = q[3] * shape(a, t, q), o = norm(add(side.map((x) => x * Math.cos(a)), f, Math.sin(a))); pos.push(add(q, o, r)); b.v(add(q, o, r), o, typeof color === 'function' ? color(add(q, o, r), t, a) : color, [rough, 0]); }
    if (prev >= 0) for (let j = 0; j < sides; j++) b.tri(prev + j, first + j, prev + j + 1, prev + j + 1, first + j, first + j + 1); prev = first;
  });
}
const CELL = (i) => { const x = i % 4, y = Math.floor(i / 4), e = 0.004; return [x / 4 + e, y / 3 + e, (x + 1) / 4 - e, (y + 1) / 3 - e]; }; // glTF uv: v grows downwards
/** Card whose stem sits at `o` and grows along `up`; normals come from the crown so light wraps the whole tree. */
export function card(b, o, up, side, w, h, cell, tint, normal, bend = 0) {
  const [u0, v0, u1, v1] = CELL(cell), seg = bend ? 3 : 1, face = norm(cross(side, up)); let last = null;
  for (let k = 0; k <= seg; k++) { const t = k / seg, c = add(add(o, up, h * t), [0, -1, 0], bend * t * t), n = norm(add(normal, face, 0.15)), r = [-1, 1].map((s) => b.v(add(c, side, (s * w) / 2), n, tint.map((x) => x * (0.72 + 0.28 * t)), [s < 0 ? u0 : u1, mix(v1, v0, t)])); if (last) b.tri(last[0], last[1], r[0], last[1], r[1], r[0]); last = r; }
}
const crownCards = (b, R, blobs, count, size, cell, tint, keep, grow) => {
  for (let i = 0; i < count; i++) {
    const q = blobs[i % blobs.length], z = R() * 1.5 - 0.5, a = R() * TAU, s = Math.sqrt(Math.max(0, 1 - z * z)), d = [Math.cos(a) * s, z, Math.sin(a) * s], rr = 0.55 + 0.5 * R() ** 0.6, roll = R() * TAU, sz = size * (0.75 + R() * 0.5), hue = R(); if (i >= count * keep) continue;
    const c = [q[0] + d[0] * q[3] * rr, q[1] + d[1] * q[4] * rr, q[2] + d[2] * q[3] * rr], out = norm([d[0], d[1] * 0.8 + 0.25, d[2]]), t0 = norm(cross(out, Math.abs(out[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), t1 = cross(out, t0), up = norm(add(add(t0.map((x) => x * Math.cos(roll)), t1, Math.sin(roll)), out, 0.55)), side = norm(cross(up, out)), ao = 0.34 + 0.66 * smooth(-0.55, 0.75, d[1] * 0.75 + (rr - 0.8));
    card(b, add(c, up, -sz * grow * 0.5), up, side, sz * grow, sz * grow * 1.15, cell, mix3(tint[0], tint[1], hue).map((x) => x * ao), norm([d[0], d[1] + 0.35, d[2]]));
  }
};
const L = [{ sides: 12, keep: 1, grow: 1 }, { sides: 6, keep: 0.42, grow: 1.42 }, { sides: 4, keep: 0.13, grow: 2.3 }];

/** Broadleaf rainforest tree. h in metres; emergent = sumaúma with plank buttresses and an umbrella crown. */
export function broadleaf(seed, h, lod, { emergent = false, cell = 0, tint = [[0.8, 1, 0.62], [1.05, 1.08, 0.6]], bark = hex(0x8d8371), spread = 0.34, cards = 170, size = 3.4, moss = hex(0x5f6f3a), low = 0.52 } = {}) {
  const R = rng(seed * 977 + 5), w = new Builder(), f = new Builder(), q = L[lod], r0 = h * (emergent ? 0.026 : 0.017), lean = (R() - 0.5) * h * 0.08, blobs = [];
  const barkC = (p) => { const s = 0.5 + 0.5 * noise(p[0] * 3, p[1] * 0.5, p[2] * 3); return mix3(mix3(bark, bark.map((x) => x * 0.45), s), moss, 0.55 * smooth(h * 0.3, 0, p[1]) * s).map((x) => x); };
  const trunkTop = h * (emergent ? 0.72 : 0.6), T = []; for (let i = 0; i <= 9; i++) { const t = (i / 9) ** 1.35; T.push([lean * t * t + noise(t * 3, seed, 0) * h * 0.012, t * trunkTop - 0.6, noise(seed, t * 3, 4) * h * 0.012, r0 * (1.25 - 0.62 * t)]); }
  const n = 5 + Math.floor(R() * 3), ph = R() * TAU; sweep(w, T, emergent ? q.sides * 3 : q.sides, barkC, { shape: (a, t, p) => { const y = Math.max(0, p[1]) / (h * (emergent ? 0.15 : 0.05)); return 1 + (emergent ? 4.2 : 1.1) * Math.exp(-y * 2.3) * Math.abs(Math.cos((a * n) / 2 + ph)) ** 7; } });
  const nb = emergent ? 9 : 7; for (let i = 0; i < nb; i++) { const a = (i / nb) * TAU + R(), st = T[9 - (i % 3)], out = h * spread * (0.55 + R() * 0.5) * (emergent ? 1.15 : 1), rise = h * (emergent ? 0.1 + R() * 0.08 : 0.08 + R() * 0.22), e = [st[0] + Math.cos(a) * out, st[1] + rise, st[2] + Math.sin(a) * out], m = add(st, sub(e, st), 0.5); m[1] += h * 0.02; if (lod < 2) sweep(w, [[...st.slice(0, 3), r0 * 0.5], [...m, r0 * 0.32], [...e, r0 * 0.1]], Math.max(4, q.sides / 2), barkC); blobs.push([e[0], e[1] + h * 0.03, e[2], h * (0.13 + R() * 0.05), h * (emergent ? 0.055 : 0.1)]); }
  blobs.push([T[9][0], trunkTop + h * 0.17, T[9][2], h * 0.17, h * (emergent ? 0.08 : 0.14)]); if (!emergent && low < 0.6) for (let i = 0; i < 4; i++) { const a = R() * TAU; blobs.push([Math.cos(a) * h * 0.16, h * (low + R() * 0.12), Math.sin(a) * h * 0.16, h * 0.13, h * 0.1]); }
  crownCards(f, R, blobs, cards, size, cell, tint, q.keep, q.grow);
  if (emergent && lod < 2) for (let i = 0; i < 9; i++) { const bl = blobs[i % blobs.length], a = R() * TAU, s = [Math.cos(a), 0, Math.sin(a)]; card(f, [bl[0], bl[1] - h * 0.24, bl[2]], [0, 1, 0], s, 2.6, h * 0.24, 6, [0.75, 0.85, 0.6], [0.2, 0.8, 0.2]); } // lianas
  return { wood: w.out, leaf: f.out };
}
export function acai(seed, lod) { // clumping palm: slim ringed stems and arching feather fronds
  const R = rng(seed * 131 + 9), w = new Builder(), f = new Builder(), stems = 4;
  for (let s = 0; s < stems; s++) {
    const a = (s / stems) * TAU + R(), h = 9 + R() * 6, lx = Math.cos(a), lz = Math.sin(a), top = [lx * (0.4 + h * 0.13), h, lz * (0.4 + h * 0.13)], P = []; for (let i = 0; i <= 6; i++) { const t = i / 6; P.push([lx * (0.4 + h * 0.13 * t * t), h * t - 0.4, lz * (0.4 + h * 0.13 * t * t), 0.1 - 0.03 * t]); }
    sweep(w, P, lod ? 5 : 8, (p) => mix3(hex(0x9b968a), hex(0x5d5a4e), Math.sin(p[1] * 22) > 0.6 ? 1 : 0.2)); if (lod < 2) sweep(w, [[...top, 0.09], [top[0], h + 1.1, top[2], 0.05]], lod ? 5 : 8, hex(0x6f8a3c));
    const n = lod === 2 ? 6 : 11; for (let i = 0; i < n; i++) { const b = (i / n) * TAU + R() * 0.4, el = 0.15 + ((i * 7) % 11) / 11 * 0.95, d = norm([Math.cos(b) * Math.cos(el), Math.sin(el), Math.sin(b) * Math.cos(el)]), l = 3.1 + R() * 0.7; card(f, [top[0], h + 0.9, top[2]], d, norm(cross(d, [0, 1, 0])), 1.5 * (lod === 2 ? 1.5 : 1), l, 1, mix3([0.75, 0.95, 0.6], [1.05, 1.05, 0.6], R()), norm([d[0], 0.9, d[2]]), 1.25 - el * 0.55); }
  }
  return { wood: w.out, leaf: f.out };
}
/** Conifer: `umbrella` = mature araucária (bare trunk, candelabra crown), otherwise a skirted pine. Trunks run 3 m below ground so groves can sit on slopes. */
export function conifer(seed, h, lod, { umbrella = false, tint = [[0.62, 0.8, 0.72], [0.95, 1, 0.78]], at = [0, 0, 0], into } = {}) {
  const R = rng(seed * 443 + 19), w = into?.w ?? new Builder(), f = into?.f ?? new Builder(), q = L[lod], r0 = h * 0.014 + 0.08, bark = (p) => mix3(hex(0x7d6a58), hex(0x3b2f27), 0.5 + 0.5 * noise(p[0] * 5, p[1] * 1.6, p[2] * 5)), o = (x, y, z) => [x + at[0], y + at[1], z + at[2]];
  sweep(w, [[...o(0, -3, 0), r0 * 1.35], [...o(0, h * 0.35, 0), r0], [...o(0, h * 0.75, 0), r0 * 0.62], [...o(0, h * (umbrella ? 0.93 : 0.99), 0), r0 * (umbrella ? 0.35 : 0.1)]], [9, 5, 3][lod], bark);
  const bough = (y, a, len, rise, wide, ao, droop) => { const d = norm([Math.cos(a), rise, Math.sin(a)]), side = [-Math.sin(a), 0, Math.cos(a)], c = mix3(tint[0], tint[1], R()).map((x) => x * ao), n = norm([d[0], 0.75, d[2]]); card(f, o(d[0] * 0.05, y, d[2] * 0.05), d, side, len * wide * q.grow ** 0.5, len, 8, c, n, len * droop); if (lod === 0) card(f, o(d[0] * 0.05, y, d[2] * 0.05), d, norm(add(side, [0, 1, 0], 0.9)), len * wide * 0.8, len * 0.95, 8, c.map((x) => x * 0.9), n, len * droop); };
  if (umbrella) { const rows = [7, 5, 3][lod]; for (let k = 0; k < rows; k++) { const t = k / Math.max(1, rows - 1), y = h * (0.7 + 0.24 * t), n = [11, 8, 6][lod], reach = h * (0.27 - 0.13 * t); for (let i = 0; i < n; i++) { const a = (i / n) * TAU + k * 1.1 + R() * 0.3, x = Math.cos(a), z = Math.sin(a), up = 0.1 + t * 0.16, tip = [x * reach * 0.72, y + h * up * 0.55, z * reach * 0.72]; if (lod < 2) sweep(w, [[...o(0, y, 0), r0 * 0.3], [...o(tip[0] * 0.6, y + h * 0.012, tip[2] * 0.6), r0 * 0.2], [...o(...tip), r0 * 0.1]], 3, bark); for (let j = 0; j < [6, 4, 2][lod]; j++) { const b = a + (R() - 0.5) * 2.4, e = 0.15 + R() * 1, dd = [Math.cos(b) * Math.cos(e), Math.sin(e), Math.sin(b) * Math.cos(e)], s = h * (0.105 + R() * 0.035) * q.grow ** 0.55; card(f, o(tip[0] * (0.78 + R() * 0.22), tip[1] - s * 0.15, tip[2] * (0.78 + R() * 0.22)), dd, norm(cross(dd, [0.1, 1, 0.2])), s * 0.75, s, 8, mix3(tint[0], tint[1], R()).map((v) => v * (0.62 + t * 0.38)), norm([x * 0.6, 1, z * 0.6]), s * 0.1); } } } }
  else { const rows = [17, 9, 5][lod], lean = 0.85 + R() * 0.3; for (let k = 0; k < rows; k++) { const t = (k + R() * 0.35) / rows, y = h * (0.1 + 0.88 * t), len = h * 0.235 * lean * (1 - t) ** 0.72 + h * 0.03, n = lod === 2 ? 4 : lod ? 5 : 7; for (let i = 0; i < n; i++) bough(y, (i / n) * TAU + k * 2.4 + R() * 0.35, len * (0.78 + R() * 0.36), 0.18 + t * 0.7, lod === 2 ? 0.95 : 0.62, 0.42 + 0.58 * t ** 0.6, 0.34 - t * 0.2); } }
  return { wood: w.out, leaf: f.out };
}
/** Distant forest edge: ~62 m of mixed conifers merged into one draw. */
export function grove(seed, lod) {
  const R = rng(seed * 97 + 41), into = { w: new Builder(), f: new Builder() }, n = 26; for (let i = 0; i < n; i++) { const z = (i / n - 0.5) * 64 + (R() - 0.5) * 4, x = R() ** 1.2 * 26, h = 9 + R() * 8 + x * 0.12, u = R() < 0.24; conifer(seed * 100 + i, u ? h * 1.25 : h, lod, { umbrella: u, at: [x, x * 0.075, z], into }); }
  return { wood: into.w.out, leaf: into.f.out };
}
export function understory(seed, lod) { // heliconia, ferns and saplings that hide the ground line
  const R = rng(seed * 389 + 3), f = new Builder(), n = [30, 14, 6][lod], g = [1, 1.35, 2][lod];
  for (let i = 0; i < 30; i++) { const a = R() * TAU, rr = R() * 1.5, e = 0.55 + R() * 0.8, h = (1.3 + R() * 1.6) * g, k = R(), t = R(); if (i >= n) continue; const d = norm([Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]), fern = k < 0.4; card(f, [Math.cos(a) * rr * 0.5, -0.15, Math.sin(a) * rr * 0.5], d, norm(cross(d, [0, 1, 0])), h * (fern ? 0.5 : 0.36), h, fern ? 7 : k < 0.75 ? 2 : 0, mix3([0.62, 0.85, 0.5], [1, 1.1, 0.6], t), norm([d[0], 1.2, d[2]]), h * 0.32); }
  return { leaf: f.out };
}
export function tuft(seed, lod, tint, cell = 3, h = 1.1) { const R = rng(seed * 71 + 1), f = new Builder(), n = [12, 6, 3][lod], g = [1, 1.3, 1.9][lod]; for (let i = 0; i < 12; i++) { const a = R() * TAU, x = R() - 0.5, z = R() - 0.5, s = 0.8 + R() * 0.5, hh = R(); if (i >= n) continue; card(f, [x * 1.3, -0.12, z * 1.3], norm([x * 0.35, 1, z * 0.35]), [Math.cos(a), 0, Math.sin(a)], h * 0.95 * s * g, h * s, cell, mix3(tint[0], tint[1], hh), [0, 1, 0]); } return { leaf: f.out }; }
export function dryShrub(seed, lod) { // leafless caatinga: grey tangled branches with a hint of green
  const R = rng(seed * 53 + 17), w = new Builder(), f = new Builder(), c = (p) => mix3(hex(0xa8998a), hex(0x6b5c50), 0.5 + 0.5 * noise(p[0] * 5, p[1] * 5, p[2] * 5));
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + R(), e = 0.7 + R() * 0.5, l = 1.5 + R() * 1.2, d = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], tip = [d[0] * l, d[1] * l, d[2] * l], m = add([tip[0] * 0.5, tip[1] * 0.45, tip[2] * 0.5], [noise(i, 1, seed), 0, noise(i, 5, seed)], 0.35); if (lod < 2) sweep(w, [[0, -0.1, 0, 0.07], [...m, 0.045], [...tip, 0.012]], lod ? 3 : 5, c); for (let k = 0; k < [7, 4, 2][lod]; k++) { const t = 0.35 + R() * 0.65, b = R() * TAU, o = [tip[0] * t, tip[1] * t, tip[2] * t], up = norm([d[0] + Math.cos(b) * 0.7, d[1] + 0.3, d[2] + Math.sin(b) * 0.7]); card(f, o, up, norm(cross(up, [Math.cos(b + 1), 0.2, Math.sin(b + 1)])), 1.0 * [1, 1.3, 2][lod], 1.25 * [1, 1.2, 1.7][lod], 5, mix3([1, 0.95, 0.85], [0.8, 0.85, 0.65], R()), norm([d[0], 0.8, d[2]])); } }
  return lod < 2 ? { wood: w.out, leaf: f.out } : { leaf: f.out };
}
/** Ribbed columnar cactus: mandacaru (tall candelabrum) or xique-xique (sprawling). */
export function cactus(seed, tall) {
  const R = rng(seed * 211 + 7), arms = [], T = (pts) => arms.push(pts);
  if (tall) { T([[0, -0.3, 0, 0.2], [0, 1.2, 0, 0.17], [0.03, 2.6, 0, 0.15], [0, 4.6, 0.03, 0.115]]); for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU + R() * 0.7, y = 1.1 + R() * 1.3, o = 0.42 + R() * 0.35, h = 1.3 + R() * 1.9, c = Math.cos(a), s = Math.sin(a); T([[c * 0.08, y, s * 0.08, 0.1], [c * o * 0.8, y + 0.16, s * o * 0.8, 0.115], [c * o, y + 0.6, s * o, 0.12], [c * (o + 0.05), y + h, s * (o + 0.05), 0.09]]); } }
  else for (let i = 0; i < 11; i++) { const a = (i / 11) * TAU + R(), o = 0.35 + R() * 0.75, h = 0.45 + R() * 0.85, c = Math.cos(a), s = Math.sin(a); T([[c * 0.1, -0.08, s * 0.1, 0.065], [c * o * 0.65, 0.08, s * o * 0.65, 0.075], [c * o, 0.3, s * o, 0.08], [c * (o + 0.06), 0.3 + h, s * (o + 0.06), 0.06]]); }
  const green = hex(0x5d8a4a), blue = hex(0x7ba382), old = hex(0x8a7a5c), f = arms.map((p) => tube(p, 3)), ax = arms.map((p) => p[3]);
  const sdf = (x, y, z) => { let d = Infinity, k = 0; f.forEach((g, i) => { const v = g(x, y, z); if (v < d) { d = v; k = i; } }); const t = ax[k], q = clamp((y - arms[k][0][1]) / (t[1] - arms[k][0][1])), p = [mix(arms[k][2][0], t[0], q), 0, mix(arms[k][2][2], t[2], q)]; return d + 0.02 * Math.abs(Math.sin(Math.atan2(z - p[2], x - p[0]) * 3)) ** 1.5 * (y > arms[k][2][1] ? 1 : 0.4) - 0.008; };
  const M = tall ? 0.95 : 1.35; return mesh({ min: V(-M, -0.3, -M), max: V(M, tall ? 4.85 : 1.75, M), res: tall ? 0.03 : 0.022, slack: 0.05, sdf, shade: (x, y, z, n) => { const rib = smooth(0, 0.02, sdf(x + n[0] * 0.03, y + n[1] * 0.03, z + n[2] * 0.03) - 0.022); let c = mix3(green.map((v) => v * 0.55), mix3(green, blue, 0.5 + 0.5 * noise(x * 2, y, z * 2)), 1 - rib * 0.5); if (Math.abs(Math.sin(y * 34)) > 0.93 && n[1] < 0.6) c = mix3(c, hex(0xe8dcae), 0.45 * rib); return { color: tall ? mix3(old, c, smooth(0.2, 1.3, y + noise(x * 4, y * 3, z * 4) * 0.3)) : c, rough: 0.62 }; } });
}
export function lily(lod) { // vitória-régia: upturned rims, radial ribs, one flower
  const b = new Builder(), N = [40, 20, 10][lod], pads = [[0, 0, 1.15], [1.95, 0.7, 0.85], [-1.4, 1.35, 0.95], [0.5, -1.9, 0.75], [-1.75, -0.9, 0.62], [1.75, -1.15, 0.5]], g = hex(0x6f9c3a), e = hex(0x9c3f3c);
  for (const [px, pz, r] of pads) { const rings = [[0, 0.02], [0.45, 0.025], [0.9, 0.03], [0.985, 0.06], [1, 0.15]], base = []; rings.forEach(([q, y], k) => { base.push(b.p.length / 3); for (let j = 0; j <= N; j++) { const a = (j / N) * TAU, notch = 1 - 0.13 * Math.exp(-((Math.min(a, TAU - a) / 0.07) ** 2)), rib = Math.abs(Math.sin(a * 9)) < 0.18 ? 1 : 0; b.v([px + Math.cos(a) * r * q * notch, y, pz + Math.sin(a) * r * q * notch], k === 4 ? [-Math.cos(a) * 0.8, 0.6, -Math.sin(a) * 0.8] : [0, 1, 0], k === 4 ? e : mix3(mix3(g, hex(0xb9c95a), rib * 0.5), e, k === 3 ? 0.5 : 0), [0.42, 0]); } }); for (let k = 0; k < 4; k++) for (let j = 0; j < N; j++) { const o = base[k] + j, q = base[k + 1] + j; b.tri(o, o + 1, q, o + 1, q + 1, q); } }
  if (lod < 2) for (let k = 0; k < 3; k++) for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + k * 0.3, el = 0.45 + k * 0.38, d = [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)], s = [-Math.sin(a), 0, Math.cos(a)], o = [1.25, 0.07, 1.75], l = 0.24, c = mix3(hex(0xffffff), hex(0xf08fb4), k * 0.45), A = b.v(o, [0, 1, 0], c, [0.5, 0]), B = b.v(add(add(o, d, l * 0.6), s, 0.05), [0, 1, 0], c, [0.5, 0]), C = b.v(add(o, d, l), [0, 1, 0], c, [0.5, 0]), D = b.v(add(add(o, d, l * 0.6), s, -0.05), [0, 1, 0], c, [0.5, 0]); b.tri(A, B, C, A, C, D, A, C, B, A, D, C); }
  return b.out;
}
export function canopy(seed) { // 60 m of distant forest edge, one lumpy mass; unit = 10 m
  const R = rng(seed * 607 + 1), P = [], G = new Map(), top = (z) => 1.75 + noise(z * 0.9, seed, 1) * 0.65 + noise(z * 2.3, seed, 5) * 0.3; for (let i = 0; i < 190; i++) { const z = (R() - 0.5) * 6.4, x = R() * 1.5 - 0.35, h = top(z) * (0.12 + 0.88 * R() ** 0.7) * (0.8 + 0.2 * smooth(-0.4, 0.5, x)); P.push([x, h, z, 0.24 + R() * 0.3]); }
  for (const p of P) for (let k = Math.floor((p[2] - 0.8) * 2); k <= Math.floor((p[2] + 0.8) * 2); k++) G.set(k, [...(G.get(k) ?? []), p]);
  const sdf = (x, y, z) => { let d = Math.max(Math.abs(x - 0.7) - 0.65, y - top(z) * 0.72, -y - 0.4, Math.abs(z) - 3.1); for (const p of G.get(Math.floor(z * 2)) ?? []) d = smin(d, Math.hypot(x - p[0], (y - p[1]) * 1.2, z - p[2]) - p[3], 0.05); return d + fbm(x * 6, y * 6, z * 6 + seed, 3) * 0.15 + Math.abs(noise(x * 15, y * 15, z * 15)) * 0.05; };
  return mesh({ min: V(-0.9, -0.3, -3.5), max: V(1.7, 3.9, 3.5), res: 0.07, slack: 0.25, sdf, shade: (x, y, z, n) => { const cav = smooth(-0.02, 0.16, sdf(x + n[0] * 0.2, y + n[1] * 0.2, z + n[2] * 0.2)), h = 0.5 + 0.5 * noise(x * 1.7 + seed, y * 1.7, z * 1.7), c = mix3(hex(0x2f5a1f), hex(0x7f9f3c), h); return { color: mix3(hex(0x0f2410), c, cav * (0.35 + 0.65 * smooth(0, 1.6, y)) * (0.7 + 0.3 * n[1])), rough: 0.95 }; } });
}
export function snag(seed) { // drowned stump with roots: lane obstacle, ~2.4 m wide
  const R = rng(seed * 31 + 11), p = [], bark = hex(0x7a6450), dark = hex(0x34271d), wood = hex(0xc49a68), moss = hex(0x6d8a35), put = (pts, k = 0.12) => p.push({ f: tube(pts, 4), k });
  put([[0, -0.6, 0, 0.62], [0.03, 0.4, 0, 0.5], [0.1, 1.2, 0.05, 0.42], [0.14, 1.9 + R() * 0.3, 0.08, 0.36]]); for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU + R() * 0.5, l = 0.95 + R() * 0.45, c = Math.cos(a), s = Math.sin(a); put([[c * 0.25, 0.55, s * 0.25, 0.2], [c * l * 0.6, 0.22, s * l * 0.6, 0.15], [c * l, -0.15, s * l, 0.09], [c * l * 1.2, -0.5, s * l * 1.2, 0.05]], 0.2); }
  put([[0.1, 1.15, 0, 0.16], [0.55, 1.5, 0.1, 0.12], [0.85, 2.05, 0.05, 0.05]]); put([[0.05, 0.9, 0, 0.14], [-0.5, 1.15, -0.1, 0.1], [-0.8, 1.55, 0.05, 0.03]]);
  const f0 = (x, y, z) => { let d = Infinity; for (const q of p) d = d === Infinity ? q.f(x, y, z) : smin(d, q.f(x, y, z), q.k); d = Math.max(d, y - 1.95 - noise(x * 7, seed, z * 7) * 0.22); return d; }, sdf = (x, y, z) => f0(x, y, z) - Math.abs(noise(Math.atan2(z, x) * 5, y * 0.9, seed)) * 0.07 + fbm(x * 6, y * 2, z * 6, 3) * 0.05;
  return mesh({ min: V(-1.75, -0.55, -1.75), max: V(1.75, 2.35, 1.75), res: 0.042, slack: 0.12, sdf, shade: (x, y, z, n) => { const cav = smooth(-0.03, 0.05, sdf(x + n[0] * 0.07, y + n[1] * 0.07, z + n[2] * 0.07)), g = 0.5 + 0.5 * noise(x * 9, y * 1.5, z * 9); let c = mix3(dark, mix3(bark, bark.map((v) => v * 1.5), g), cav); if (n[1] > 0.45 && y > 1.5) c = mix3(wood, dark, 0.5 + 0.5 * Math.sin(Math.hypot(x - 0.14, z - 0.08) * 55) > 0.7 ? 0.5 : 0.1); return { color: mix3(c, moss, smooth(0.15, 0.8, n[1]) * smooth(0.35, 0.65, 0.5 + 0.5 * noise(x * 3, y * 3, z * 3)) * (y < 1.5 ? 0.85 : 0.2)), rough: 0.9 }; } });
}

// ---------- São Francisco canyon ----------
const RED = hex(0xc2512c), ORANGE = hex(0xe07f3e), CREAM = hex(0xf2c890), MAROON = hex(0x7c2f22), VARNISH = hex(0x43241f), LICHEN = hex(0xa89a55);
const canyonPaint = (x, y, z, n, h, f) => { const t = y / h, w = fbm(x * f * 0.3, y * f * 0.4, z * f * 0.3, 3) * 0.2, b = 0.5 + 0.5 * Math.sin((t + w * 0.4) * 21), b2 = 0.5 + 0.5 * Math.sin((t + w * 0.3) * 47 + 1); let c = mix3(mix3(RED, ORANGE, b), CREAM, smooth(0.62, 0.95, b2) * 0.55); c = mix3(c, MAROON, smooth(0.7, 0.98, 1 - b2) * 0.45); const streak = smooth(0.12, 0.5, noise(x * f * 1.6, y * f * 0.12, z * f * 1.6)) * (1 - Math.abs(n[1])); c = mix3(c, VARNISH, streak * 0.5); return mix3(c, LICHEN, smooth(0.6, 0.9, n[1]) * 0.35); };
/** Canyon wall segment, 72 m of river front (z), 44 m tall, facing -x. Unit = 10 m. */
export function wall(seed) {
  const o = seed * 19.7, H = 4.4, hard = (y) => 0.5 + 0.5 * Math.sin(y * 5.1 + Math.sin(y * 2.3 + seed) * 1.4);
  const f = (x, y, z) => {
    const end = smooth(2.7, 3.9, Math.abs(z)), but = noise(z * 0.55 + o, y * 0.09, 2) * 0.62 + noise(z * 1.35 + o, y * 0.14, 7) * 0.26, joint = Math.max(0, 1 - Math.abs(noise(z * 2.1 + o, y * 0.05, 3)) * 9) * 0.3, ledge = (hard(y) - 0.5) * 0.26 + Math.floor((y / H) * 3) * 0.2, talus = smooth(0.85, 0, y) * (0.42 + 0.25 * noise(z * 1.4, 0, o)), top = H + noise(z * 0.7 + o, x * 0.7, 1) * 0.36 + noise(z * 2.2, x * 2, o) * 0.12;
    const face = 0.55 + but + ledge + joint - talus + end * 0.75 - x, crack = Math.abs(Math.sin(y * 26 + fbm(z, y, x + o, 2) * 4)) * 0.022; return Math.max(face * 0.72, y - top, x - 2.6, Math.abs(z) - 3.9) + fbm(x * 2.6 + o, y * 2.2, z * 2.6, 4) * 0.13 + crack;
  };
  return mesh({ min: V(-0.9, -0.35, -4.1), max: V(2.75, 5.0, 4.1), res: 0.055, slack: 0.22, sdf: f, shade: (x, y, z, n) => { const cav = smooth(-0.05, 0.12, f(x + n[0] * 0.16, y + n[1] * 0.16, z + n[2] * 0.16)); let c = canyonPaint(x, y, z + o, n, H, 1); c = mix3(mix3(c, VARNISH, 0.62), c, cav); if (n[1] > 0.55) c = mix3(c, hex(0x9a8748), 0.5); return { color: mix3(hex(0xd9c3a0), c, smooth(0.04, 0.14, y + noise(z * 3, 0, x * 3) * 0.02)), rough: 0.92 }; } });
}
const granite = (x, y, z, n) => mix3(mix3(hex(0x8d8578), hex(0x5b554c), 0.5 + 0.5 * noise(x * 3, y * 3, z * 3)), hex(0x5e6a3c), smooth(0.55, 0.95, n[1]) * 0.45);
export function boulder(seed, h = 1, paint = (x, y, z, n, o) => canyonPaint(x, y, z + o, n, h * 1.3, 3)) { // rounded, fractured canyon rock
  const o = seed * 23.1, R = (i) => noise(o + i * 3.7, i * 1.9, seed) * 0.5 + 0.5, parts = []; for (let i = 0; i < 6; i++) parts.push(ellipsoid(V((R(i) - 0.5) * 0.8, h * (0.12 + R(i + 9) * 0.4), (R(i + 20) - 0.5) * 0.8), V(0.3 + R(i + 30) * 0.24, h * (0.26 + R(i + 40) * 0.24), 0.3 + R(i + 50) * 0.24)));
  const f = (x, y, z) => { let d = Infinity; for (const p of parts) d = d === Infinity ? p(x, y, z) : smin(d, p(x, y, z), 0.05); return d + Math.max(0, 1 - Math.abs(noise(x * 2.2 + o, y * 1.6, z * 2.2)) * 11) * 0.05 - fbm(x * 3 + o, y * 3, z * 3, 4) * 0.09 + Math.abs(Math.sin(y * 17 + noise(x * 2, y, z * 2) * 2)) * 0.012; };
  return mesh({ min: V(-0.95, -0.45, -0.95), max: V(0.95, h * 1.2, 0.95), res: 0.034, slack: 0.1, sdf: f, shade: (x, y, z, n) => { const cav = smooth(-0.03, 0.05, f(x + n[0] * 0.06, y + n[1] * 0.06, z + n[2] * 0.06)), c = paint(x, Math.max(y, 0), z, n, o); return { color: mix3(mix3(c, VARNISH, 0.6), c, cav), rough: 0.88 }; } });
}
export const graniteBoulder = (seed, h) => boulder(seed, h, granite);
export function ledge(grey = false) { // sandstone shelf across a lane: jump it
  const f = (x, y, z) => { let d = Infinity; for (const [c, r] of [[V(-0.7, 0.05, 0.05), V(0.95, 0.34, 0.48)], [V(0.7, 0.03, -0.05), V(1, 0.36, 0.44)], [V(0.05, 0.12, 0), V(0.7, 0.36, 0.4)]]) d = d === Infinity ? ellipsoid(c, r)(x, y, z) : smin(d, ellipsoid(c, r)(x, y, z), 0.08); return d + Math.abs(Math.sin(y * 34 + noise(x * 2, y, z * 2) * 2)) * 0.022 - fbm(x * 3 + 8, y * 5, z * 3, 4) * 0.1; };
  return mesh({ min: V(-1.8, -0.35, -0.7), max: V(1.8, 0.75, 0.7), res: 0.034, sdf: f, shade: (x, y, z, n) => ({ color: grey ? granite(x, y, z, n) : canyonPaint(x, Math.max(y, 0), z, n, 0.8, 3), rough: 0.86 }) });
}
/** Wooden river boat with an original carranca figurehead. Bow points to +z, towards the runner. */
export function barca() {
  const wood = hex(0x9a5f34), blue = hex(0x1f6fa8), white = hex(0xf4ecd8), red = hex(0xc22f2a), yellow = hex(0xf0b62e), black = hex(0x17120f), p = [], put = (f, color, o = {}) => p.push({ f, color, k: 0.03, rough: 0.6, ...o });
  const half = (z) => 0.72 * Math.sqrt(Math.max(0, 1 - (Math.abs(z + 0.25) / 2.35) ** 2.6)), sheer = (z) => 0.52 + 0.075 * z * z * (z > 0 ? 1.25 : 0.6);
  put((x, y, z) => { const w = half(z) * (0.72 + 0.28 * smooth(-0.35, 0.5, y)), o = Math.hypot(Math.max(Math.abs(x) - w, 0), Math.max(-0.3 - y, 0)) + Math.min(Math.max(Math.abs(x) - w, -0.3 - y), 0), shell = Math.max(Math.abs(o + 0.035) - 0.035, y - sheer(z)); return Math.max(shell, Math.abs(z + 0.25) - 2.35) * 0.8; }, wood, { rough: 0.55, paint: (x, y, z) => { const t = sheer(z) - y; return t < 0.07 ? yellow : t < 0.24 ? blue : t < 0.29 ? white : mix3(wood, black, 0.25 * Math.abs(Math.sin(y * 40)) + 0.15 * noise(x * 3, y * 12, z)); } });
  put(box(V(0, 0.02, -0.25), V(0.55, 0.03, 1.8), 0.01), wood); for (const z of [-1.5, -0.6, 0.5]) put(box(V(0, 0.42, z), V(0.66, 0.025, 0.12), 0.01), hex(0xb27a48), { k: 0.01 });
  for (const s of [-1, 1]) for (const z of [-1.55, 0.1]) put(cone(V(s * 0.6, 0.45, z), V(s * 0.55, 1.62, z), 0.03, 0.025), wood, { k: 0.01 }); put((x, y, z) => { const t = y - 1.72 + x * x * 0.38; return Math.max(Math.abs(t) - 0.03, Math.abs(x) - 0.78, Math.abs(z + 0.72) - 1.12) * 0.8; }, white, { k: 0.01, paint: (x, y, z) => (Math.sin(z * 14) > 0 ? white : blue) }); put(ellipsoid(V(0, 0.32, -0.95), V(0.36, 0.2, 0.42)), hex(0xc9b083), { k: 0.02 }); put(ellipsoid(V(0.12, 0.5, -0.05), V(0.2, 0.16, 0.2)), hex(0x7fa23a), { k: 0.02 });
  // carranca: wide-mouthed guardian with mane
  const c = V(0, 1.02, 2.12); put(tube([[0, 0.45, 1.75, 0.15], [0, 0.72, 1.98, 0.15], [0, 0.95, 2.05, 0.17]], 3), red, { k: 0.05 }); put(ellipsoid(c, V(0.2, 0.23, 0.2)), red, { k: 0.05, priority: 0.01, rough: 0.4 }); put(ellipsoid(V(0, 0.9, 2.28), V(0.17, 0.085, 0.13)), red, { k: 0.04, rough: 0.4 });
  put(ellipsoid(V(0, 0.905, 2.33), V(0.145, 0.05, 0.1)), white, { k: 0.002, priority: 0.012, paint: (x) => (Math.abs(Math.sin(x * 62)) < 0.3 ? black : white) }); put(ellipsoid(V(0, 1.02, 2.32), V(0.06, 0.05, 0.06)), red, { k: 0.02, rough: 0.4 });
  for (const s of [-1, 1]) { put(ellipsoid(V(s * 0.09, 1.1, 2.27), V(0.055, 0.055, 0.04)), white, { k: 0.004, priority: 0.012, rough: 0.2, paint: (x, y) => (Math.hypot(x - s * 0.09, y - 1.1) < 0.024 ? black : white) }); put(tube([[s * 0.02, 1.15, 2.3, 0.02], [s * 0.09, 1.19, 2.29, 0.025], [s * 0.17, 1.15, 2.22, 0.015]], 3), black, { k: 0.006, priority: 0.01 }); for (let i = 0; i < 5; i++) put(tube([[s * 0.1, 1.2 - i * 0.09, 2.03, 0.055], [s * 0.24, 1.16 - i * 0.1, 1.94, 0.045], [s * 0.27, 1.03 - i * 0.1, 1.86, 0.02]], 3), black, { k: 0.015 }); }
  return mesh({ min: V(-0.9, -0.35, -2.7), max: V(0.9, 1.85, 2.55), res: 0.026, slack: 0.03, ...compose(p) });
}

// ---------- Leaf atlas: 4 x 3 cells, drawn as vectors ----------
export function leafAtlas() {
  const W = 256, H = 512, out = [], R = rng(4242), col = (a, b, t, k = 1) => `rgb(${a.map((v, i) => Math.round(clamp(mix(v, b[i], t) * k, 0, 255))).join()})`;
  const leaf = (x, y, l, w, deg, c, rib) => `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${deg.toFixed(1)})"><path d="M0 0C${w} ${-l * 0.25} ${w * 0.85} ${-l * 0.7} 0 ${-l}C${-w * 0.85} ${-l * 0.7} ${-w} ${-l * 0.25} 0 0Z" fill="${c}"/><path d="M0 0L0 ${-l * 0.9}" stroke="${rib}" stroke-width="${Math.max(0.8, w * 0.1)}" opacity=".7"/></g>`;
  const cell = (i, body) => out.push(`<svg x="${(i % 4) * W}" y="${Math.floor(i / 4) * H}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`);
  const cluster = (n, l, w, a, b, rib) => { let s = `<path d="M128 508C120 400 134 300 126 120" stroke="#5a4632" stroke-width="7" fill="none"/>`; for (let i = 0; i < 9; i++) { const y = 440 - i * 38, k = i % 2 ? 1 : -1; s += `<path d="M128 ${y}q${k * 45} -22 ${k * 88} -66" stroke="#5a4632" stroke-width="3.5" fill="none"/>`; } for (let i = 0; i < n; i++) { const t = i / n, ang = R() * TAU, rr = Math.sqrt(R()), x = 128 + Math.cos(ang) * rr * 92, y = 265 + Math.sin(ang) * rr * 205, d = (Math.atan2(x - 128, -(y - 420)) * 180) / Math.PI + (R() - 0.5) * 90; s += leaf(x, y, l * (0.75 + R() * 0.5), w * (0.8 + R() * 0.4), d, col(a, b, R(), 0.5 + t * 0.6), rib); } return s; };
  const frond = (n, l, w, droop, a, b) => { let s = ''; for (let i = 0; i < n; i++) { const t = i / (n - 1), y = 500 - t * 480, ll = l * Math.sin(Math.PI * (0.12 + t * 0.82)) ** 0.7; for (const k of [-1, 1]) s += leaf(128, y, ll, w, k * (droop - t * droop * 0.55 + (R() - 0.5) * 9), col(a, b, R(), 0.72 + R() * 0.35), 'rgb(150,175,80)'); } return s + `<path d="M128 510L128 14" stroke="#8a9a48" stroke-width="5"/>`; };
  cell(0, cluster(120, 62, 17, [38, 88, 24], [104, 150, 44], 'rgb(150,185,90)')); cell(1, frond(44, 122, 5.5, 82, [46, 100, 30], [110, 150, 50]));
  { let s = `<path d="M128 508C20 420 26 130 128 8C230 130 236 420 128 508Z" fill="rgb(74,132,44)"/>`; for (let i = 0; i < 30; i++) for (const k of [-1, 1]) { const y = 480 - i * 15; s += `<path d="M128 ${y}Q${128 + k * 60} ${y - 26} ${128 + k * 108} ${y - 70}" stroke="${i % 2 ? 'rgb(104,160,62)' : 'rgb(50,102,32)'}" stroke-width="5" fill="none" opacity=".55"/>`; } cell(2, `<clipPath id="b"><path d="M128 508C20 420 26 130 128 8C230 130 236 420 128 508Z"/></clipPath><g clip-path="url(#b)">${s}</g><path d="M128 510L128 20" stroke="rgb(176,196,104)" stroke-width="8"/>`); }
  { let s = ''; for (let i = 0; i < 46; i++) { const x = 40 + R() * 176, l = 210 + R() * 270, dx = (R() - 0.5) * 170, w = 4 + R() * 4; s += `<path d="M${x - w} 510Q${x} ${510 - l * 0.6} ${x + dx} ${510 - l}Q${x + w * 0.6} ${510 - l * 0.55} ${x + w} 510Z" fill="${col([120, 140, 60], [190, 190, 100], R(), 0.7 + R() * 0.35)}"/>`; } cell(3, s); }
  cell(4, cluster(250, 34, 12, [66, 96, 40], [132, 148, 70], 'rgb(160,175,100)'));
  { let s = ''; const br = (x, y, a, l, w, d) => { const X = x + Math.sin(a) * l, Y = y - Math.cos(a) * l; s += `<path d="M${x} ${y}Q${(x + X) / 2 + (R() - 0.5) * l * 0.3} ${(y + Y) / 2} ${X} ${Y}" stroke="${col([112, 96, 82], [170, 154, 136], R())}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`; if (d) for (let i = 0; i < 3; i++) br(x + (X - x) * (0.45 + i * 0.27), y + (Y - y) * (0.45 + i * 0.27), a + (R() - 0.5) * 1.7, l * (0.55 + R() * 0.15), w * 0.62, d - 1); else if (R() < 0.3) s += leaf(X, Y, 22, 8, (a * 180) / Math.PI, col([122, 130, 62], [176, 160, 84], R()), 'rgb(170,170,100)'); }; br(128, 508, 0, 190, 11, 4); br(128, 420, 0.5, 130, 8, 3); br(128, 420, -0.5, 130, 8, 3); cell(5, s); }
  { let s = ''; for (let i = 0; i < 9; i++) { const x = 22 + i * 27, l = 280 + R() * 230; s += `<path d="M${x} 0Q${x + 14} ${l / 2} ${x + (R() - 0.5) * 16} ${l}" stroke="#6b5a40" stroke-width="3.5" fill="none"/>`; for (let k = 0; k < l / 15; k++) s += leaf(x + (R() - 0.5) * 10, k * 15, 24, 9, 180 + (R() - 0.5) * 130, col([52, 96, 32], [118, 150, 60], R(), 0.6 + R() * 0.5), 'rgb(150,180,90)'); } cell(6, s); }
  cell(7, frond(58, 88, 9, 74, [58, 116, 36], [140, 176, 66]));
  { // conifer bough: drooping side twigs bristling with needles
    let s = ''; const needle = (x, y, a, l, c) => { s += `<path d="M${x.toFixed(1)} ${y.toFixed(1)}L${(x + Math.sin(a) * l).toFixed(1)} ${(y - Math.cos(a) * l).toFixed(1)}" stroke="${c}" stroke-width="${(1.5 + R() * 1.1).toFixed(1)}" stroke-linecap="round"/>`; };
    const twig = (x, y, a, l) => { const X = x + Math.sin(a) * l, Y = y - Math.cos(a) * l; s += `<path d="M${x} ${y}L${X} ${Y}" stroke="#4d3b28" stroke-width="3"/>`; const n = l / 3.1; for (let i = 0; i < n; i++) { const t = i / n, k = i % 2 ? 1 : -1; needle(x + (X - x) * t, y + (Y - y) * t, a + k * (0.5 + R() * 0.5), 11 + R() * 9, col([26, 52, 26], [92, 122, 52], R() * (0.35 + t * 0.65), 0.7 + t * 0.45)); } };
    s += '<path d="M128 510L128 20" stroke="#4d3b28" stroke-width="7"/>'; for (let i = 0; i < 15; i++) { const t = i / 14, l = 108 * Math.sin(Math.PI * (0.2 + t * 0.76)) ** 0.8 + 8; for (const k of [-1, 1]) twig(128, 496 - t * 470, k * (1.12 - t * 0.75 + (R() - 0.5) * 0.22), l * (0.8 + R() * 0.3)); } twig(128, 60, 0, 44); cell(8, s);
  }
  { // cattail: strap leaves and brown spikes
    let s = ''; for (let i = 0; i < 30; i++) { const x = 34 + R() * 188, l = 300 + R() * 190, dx = (R() - 0.5) * 120, w = 3.5 + R() * 3; s += `<path d="M${x - w} 512Q${x} ${512 - l * 0.6} ${x + dx} ${512 - l}Q${x + w * 0.6} ${512 - l * 0.55} ${x + w} 512Z" fill="${col([64, 84, 36], [168, 160, 86], R(), 0.7 + R() * 0.4)}"/>`; }
    for (let i = 0; i < 6; i++) { const x = 44 + i * 33 + R() * 12, h = 330 + R() * 130, dx = (R() - 0.5) * 24; s += `<path d="M${x} 512Q${x} ${512 - h * 0.5} ${x + dx} ${512 - h - 44}" stroke="rgb(150,146,84)" stroke-width="3.4" fill="none"/><rect x="${x + dx * 0.86 - 6.5}" y="${512 - h}" width="13" height="${58 + R() * 24}" rx="6.5" fill="${col([74, 42, 22], [116, 72, 38], R())}"/>`; } cell(9, s);
  }
  { // meadow grass gone to seed
    let s = ''; for (let i = 0; i < 70; i++) { const x = 26 + R() * 204, l = 150 + R() * 250, dx = (R() - 0.5) * 150, w = 2 + R() * 2.4; s += `<path d="M${x - w} 512Q${x} ${512 - l * 0.6} ${x + dx} ${512 - l}Q${x + w * 0.6} ${512 - l * 0.55} ${x + w} 512Z" fill="${col([70, 92, 36], [176, 164, 84], R() ** 1.3, 0.62 + R() * 0.45)}"/>`; }
    for (let i = 0; i < 15; i++) { const x = 40 + R() * 176, l = 330 + R() * 150, dx = (R() - 0.5) * 80, X = x + dx, Y = 512 - l; s += `<path d="M${x} 512Q${x} ${512 - l * 0.6} ${X} ${Y}" stroke="rgb(176,158,94)" stroke-width="2" fill="none"/>`; for (let k = 0; k < 13; k++) s += leaf(X - dx * k * 0.006 + (k % 2 ? 2 : -2), Y + k * 6, 14, 3.6, (k % 2 ? 1 : -1) * 24, col([150, 120, 66], [214, 190, 126], R()), 'rgb(150,130,80)'); } cell(10, s);
  }
  cell(11, cluster(110, 30, 13, [92, 104, 34], [196, 158, 58], 'rgb(200,180,100)')); return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1536">${out.join('')}</svg>`;
}
export { join };
