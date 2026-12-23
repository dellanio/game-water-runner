import { V, hex, mix3, smooth, cone, ellipsoid, box, slab, noise, fbm, cell, compose, mesh, smin } from './sdf.mjs';

// ---------- Cheetah ----------
export const cheetahBones = {
  body: [null, V(0, 0.72, 0)], fore: ['body', V(0, 0.74, -0.25)], rear: ['body', V(0, 0.74, 0.28)], neck: ['fore', V(0, 0.84, -0.46)], head: ['neck', V(0, 1.0, -0.68)],
  fL: ['fore', V(-0.09, 0.68, -0.4)], fL2: ['fL', V(-0.09, 0.38, -0.38)], fR: ['fore', V(0.09, 0.68, -0.4)], fR2: ['fR', V(0.09, 0.38, -0.38)],
  bL: ['rear', V(-0.09, 0.7, 0.42)], bL2: ['bL', V(-0.09, 0.4, 0.4)], bR: ['rear', V(0.09, 0.7, 0.42)], bR2: ['bR', V(0.09, 0.4, 0.4)],
  tail: ['rear', V(0, 0.8, 0.52)], tail2: ['tail', V(0, 0.78, 0.86)],
};
export function cheetah() {
  const gold = hex(0xe8a23c), cream = hex(0xfbe8c2), dark = hex(0x20150f);
  const fur = (x, y, z, n) => {
    const [d, id] = cell(x * 15, y * 15, z * 15); const base = mix3(gold, cream, smooth(0.1, 0.75, -n[1]));
    return d < 0.3 + id * 0.12 && n[1] > -0.55 ? dark : base;
  };
  const p = [], add = (bone, f, o = {}) => p.push({ bone, f, paint: fur, rough: 0.8, k: 0.06, falloff: 0.03, ...o });
  add('fore', ellipsoid(V(0, 0.72, -0.27), V(0.125, 0.17, 0.25))); add('body', cone(V(0, 0.74, -0.2), V(0, 0.77, 0.28), 0.12, 0.095)); add('rear', ellipsoid(V(0, 0.75, 0.36), V(0.115, 0.14, 0.2)));
  add('neck', cone(V(0, 0.8, -0.42), V(0, 0.98, -0.66), 0.095, 0.072)); add('head', ellipsoid(V(0, 1.02, -0.73), V(0.078, 0.078, 0.095)));
  add('head', ellipsoid(V(0, 0.99, -0.82), V(0.042, 0.036, 0.05)), { paint: (x, y, z) => (z < -0.85 && y > 0.99 ? dark : cream) });
  for (const s of [-1, 1]) {
    const S = s < 0 ? 'L' : 'R', x = s * 0.09;
    add('head', ellipsoid(V(s * 0.055, 1.1, -0.7), V(0.026, 0.028, 0.012)), { k: 0.015 }); add('head', ellipsoid(V(s * 0.043, 1.035, -0.808), V(0.012, 0.012, 0.01)), { k: 0, priority: 0.004, paint: () => dark, rough: 0.2 });
    add('f' + S, cone(V(x, 0.68, -0.4), V(x, 0.38, -0.38), 0.07, 0.036)); add('f' + S + 2, cone(V(x, 0.38, -0.38), V(x, 0.06, -0.4), 0.034, 0.026)); add('f' + S + 2, ellipsoid(V(x, 0.035, -0.43), V(0.036, 0.032, 0.055)), { k: 0.03 });
    add('b' + S, cone(V(x, 0.7, 0.42), V(x, 0.42, 0.37), 0.098, 0.042)); add('b' + S + 2, cone(V(x, 0.4, 0.38), V(x, 0.24, 0.47), 0.038, 0.028)); add('b' + S + 2, cone(V(x, 0.24, 0.47), V(x, 0.05, 0.42), 0.028, 0.024)); add('b' + S + 2, ellipsoid(V(x, 0.035, 0.39), V(0.036, 0.032, 0.055)), { k: 0.03 });
  }
  add('tail', cone(V(0, 0.8, 0.5), V(0, 0.76, 0.86), 0.036, 0.028)); add('tail2', cone(V(0, 0.76, 0.86), V(0, 0.86, 1.2), 0.028, 0.03), { paint: (x, y, z) => (Math.sin(z * 55) > 0.1 ? dark : cream) });
  const bones = Object.keys(cheetahBones);
  return { bones, ...mesh({ min: V(-0.2, -0.02, -0.92), max: V(0.2, 1.17, 1.28), res: 0.0125, ...compose(p, bones) }) };
}

// ---------- Hydro racer: low wedge car on twin floats ----------
export function racer() {
  const body = hex(0x5b2be0), acc = hex(0xffc62e), glass = hex(0x0a1626), dark = hex(0x15161c), p = [];
  const add = (f, color, o = {}) => p.push({ f, color, k: 0.1, rough: 0.28, metal: 0.35, ...o });
  add(cone(V(0, 0.5, -1.9), V(0, 0.62, 1.4), 0.2, 0.42), body, { paint: (x) => (Math.abs(Math.abs(x) - 0.14) < 0.045 ? acc : body) });
  add(ellipsoid(V(0, 0.52, 0.15), V(0.85, 0.24, 1.9)), body, { k: 0.25, paint: (x) => (Math.abs(Math.abs(x) - 0.14) < 0.045 ? acc : body) });
  add(ellipsoid(V(0, 0.82, 0.1), V(0.42, 0.32, 0.8)), glass, { k: 0.03, rough: 0.06, metal: 0, priority: 0.01 });
  for (const s of [-1, 1]) {
    add(ellipsoid(V(s * 0.92, 0.36, 1.15), V(0.24, 0.36, 0.62)), body, { k: 0.18 }); add(ellipsoid(V(s * 0.85, 0.32, -1.1), V(0.2, 0.3, 0.55)), body, { k: 0.18 });
    add(cone(V(s * 0.93, 0.12, -1.7), V(s * 0.93, 0.12, 1.7), 0.05, 0.13), dark, { k: 0.05, rough: 0.5 }); add(box(V(s * 0.7, 0.98, 1.75), V(0.04, 0.24, 0.2), 0.02), dark, { k: 0.04 });
    add(cone(V(s * 0.3, 0.52, 1.5), V(s * 0.3, 0.52, 2.0), 0.15, 0.13), dark, { k: 0.03, rough: 0.3, metal: 0.9 }); add(ellipsoid(V(s * 0.3, 0.52, 2.02), V(0.1, 0.1, 0.12)), hex(0x7df6ff), { k: 0, priority: 0.02 });
  }
  add(box(V(0, 1.2, 1.82), V(0.95, 0.035, 0.24), 0.03), acc, { k: 0.03 });
  return mesh({ min: V(-1.3, -0.1, -2.25), max: V(1.3, 1.36, 2.25), res: 0.03, ...compose(p) });
}

// ---------- Jet: forward-canard delta, original silhouette ----------
export function jet() {
  const grey = hex(0xb9c6d6), dk = hex(0x3c4a63), acc = hex(0xff5238), glass = hex(0x0d1a2c), p = [];
  const skin = (x, y, z) => (Math.abs(Math.sin(z * 1.7)) < 0.03 ? dk : z < -6.6 ? dk : Math.abs(x) > 3.4 ? acc : grey);
  const add = (f, o = {}) => p.push({ f, paint: skin, color: grey, k: 0.35, rough: 0.35, metal: 0.55, ...o });
  add(cone(V(0, 0, -7.6), V(0, 0.15, -3), 0.06, 0.62)); add(cone(V(0, 0.15, -3), V(0, 0.1, 4.6), 0.62, 0.66)); add(ellipsoid(V(0, 0.68, -3.4), V(0.4, 0.46, 1.5)), { k: 0.08, rough: 0.05, metal: 0, priority: 0.03, paint: () => glass });
  add(slab([[0, -2.6], [4.6, 2.9], [4.6, 3.8], [0, 4.4], [-4.6, 3.8], [-4.6, 2.9]], 0, 0.05), { k: 0.25 }); add(slab([[0, -4.4], [1.9, -3.1], [1.9, -2.7], [0, -2.7], [-1.9, -2.7], [-1.9, -3.1]], 0.3, 0.03), { k: 0.12 });
  for (const s of [-1, 1]) {
    add(cone(V(s * 0.75, -0.12, -1.6), V(s * 0.62, 0, 5), 0.5, 0.48), { k: 0.25 }); add(slab([[0.3, 2.4], [2.5, 4.7], [2.5, 5.4], [0.3, 4.9]].map(([a, b]) => [a, b]), s * 0.95, 0.035, 'x'), { k: 0.1, paint: (x, y) => (y > 1.7 ? acc : grey) });
    add(ellipsoid(V(s * 0.62, 0, 5.35), V(0.38, 0.38, 0.4)), { k: 0, priority: 0.05, paint: () => hex(0xffd9a0) });
  }
  return mesh({ min: V(-4.9, -0.85, -7.9), max: V(4.9, 2.75, 5.9), res: 0.085, ...compose(p) });
}

// ---------- World ----------
const ROSE = hex(0xe58f97), ROSE_D = hex(0xb5606e), SAND = hex(0xe9b27a), SAND_L = hex(0xf6d3a0), OCHRE = hex(0xc97b48), RUST = hex(0xa4553a), MOSS = hex(0x86b35a);
const strata = (x, y, z, h, f) => { // painted sandstone: rose waterline, warm body, sunlit cap. Fine bands are drawn in the shader so LODs keep them
  const t = y / h, w = fbm(x * f * 0.35, y * f * 0.35, z * f * 0.35, 3) * 0.16, b = 0.5 + 0.5 * Math.sin((t + w) * 7), b2 = 0.4;
  let c = mix3(mix3(OCHRE, SAND, b), RUST, b2 * 0.32); c = mix3(c, SAND_L, smooth(0.7, 1, t + w) * 0.7); return mix3(mix3(ROSE_D, ROSE, b), c, smooth(0.1, 0.36, t + w * 0.8));
};
export function rock(seed, h = 1) { // unit rock: ~1 wide, h tall, base sunk
  const o = seed * 17.3, parts = [], R = (i) => noise(o + i * 3.7, i * 1.9, seed) * 0.5 + 0.5;
  parts.push(box(V(0, h * 0.3, 0), V(0.42, h * 0.5, 0.4), 0.2));
  for (let i = 1; i < 5; i++) parts.push(box(V((R(i) - 0.5) * 0.7, h * (0.1 + R(i + 9) * 0.35), (R(i + 20) - 0.5) * 0.7), V(0.16 + R(i + 30) * 0.16, h * (0.22 + R(i + 40) * 0.3), 0.16 + R(i + 50) * 0.16), 0.09));
  const f = (x, y, z) => { let d = Infinity; const wx = x + noise(x * 2 + o, y * 2, z * 2) * 0.1, wz = z + noise(x * 2, y * 2 + o, z * 2) * 0.1; for (const p of parts) d = d === Infinity ? p(wx, y, wz) : smin(d, p(wx, y, wz), 0.08); d += Math.abs(Math.sin(y / h * 19 + fbm(x * 2, y, z * 2 + o) * 3)) * 0.018; return d - fbm(x * 4 + o, y * 4, z * 4, 4) * 0.07; };
  return mesh({ min: V(-0.85, -0.45, -0.85), max: V(0.85, h * 1.2, 0.85), res: 0.034, sdf: f, shade: (x, y, z, n) => { const cav = smooth(-0.03, 0.05, f(x + n[0] * 0.06, y + n[1] * 0.06, z + n[2] * 0.06)); let c = strata(x, Math.max(y, 0), z, h, 3); c = mix3(mix3(c, ROSE_D, 0.55), c, cav); return { color: c, rough: y < 0.07 ? 0.35 : 0.86 }; } });
}
export function mesa(seed, sx, sz, h) { // unit in tens of metres
  const o = seed * 31.7;
  const f = (x, y, z) => {
    const er = fbm(x * 0.9 + o, y * 0.18, z * 0.9, 4) * 0.55 + Math.abs(noise(x * 2.4 + o, 0, z * 2.4)) * 0.2, t = y / h;
    const step = 0.12 * Math.sin(t * 24) * smooth(0, 0.2, t), taper = 1.32 - 0.36 * smooth(0, 0.35, t) - 0.05 * t;
    const r = Math.hypot(x / sx, z / sz) - taper; let d = r * Math.min(sx, sz) * 0.8 + er + step * 0.35; d = Math.max(d, y - h - noise(x * 0.8 + o, 1, z * 0.8) * 0.12); return d;
  };
  return mesh({ min: V(-sx * 1.9, -0.3, -sz * 1.9), max: V(sx * 1.9, h * 1.15, sz * 1.9), res: 0.085, sdf: f, shade: (x, y, z, n) => { let c = strata(x, Math.max(y, 0), z, h, 1.1); if (n[1] > 0.6 && y > h * 0.55) c = mix3(c, MOSS, 0.7 * smooth(0.6, 0.85, n[1])); return { color: c, rough: 0.9 }; } });
}
export function arch() {
  const f = (x, y, z) => {
    const e = fbm(x * 0.8, y * 0.8, z * 0.8 + 5, 4) * 0.45, q = Math.hypot(x / 1.35, y / 1.15 - 0.15); const ring = Math.max(Math.abs(q - 2.05) - 0.52 - 0.25 * smooth(1.4, 0, y), Math.abs(z) - 0.75 + 0.1 * y * 0.4);
    return ring * 0.9 + e + 0.05 * Math.sin(y * 8);
  };
  return mesh({ min: V(-4.4, -0.3, -1.5), max: V(4.4, 3.8, 1.5), res: 0.075, sdf: f, shade: (x, y, z) => ({ color: strata(x, Math.max(y, 0), z, 3.4, 1.1), rough: 0.88 }) });
}
export function reef() { // low hurdle: jump over it. 3 m wide, 0.55 tall
  const f = (x, y, z) => Math.min(cone(V(-1.25, 0.1, 0.05), V(1.25, 0.14, -0.05), 0.33, 0.3)(x, y, z), box(V(0.35, 0.2, 0), V(0.5, 0.32, 0.3), 0.14)(x, y, z)) - fbm(x * 3 + 4, y * 3, z * 3, 4) * 0.12;
  return mesh({ min: V(-1.8, -0.3, -0.6), max: V(1.8, 0.75, 0.6), res: 0.034, sdf: f, shade: (x, y, z) => ({ color: strata(x, Math.max(y, 0), z, 0.55, 3), rough: y < 0.08 ? 0.35 : 0.85 }) });
}
export function portal() { // golden waypoint, inner radius ~1.55
  const g = hex(0xffc24a), w = hex(0xfff0c8), p = [];
  p.push({ f: (x, y, z) => { const q = Math.hypot(x, y) - 1.8, a = Math.atan2(y, x), tw = 0.035 * Math.sin(a * 24 + Math.atan2(z, q) * 2); return Math.hypot(q, z) - 0.13 - tw; }, color: g, rough: 0.24, metal: 1, k: 0.05 });
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8, c = Math.cos(a), s = Math.sin(a), l = i % 2 ? 2.35 : 2.2; p.push({ f: cone(V(c * 1.85, s * 1.85, 0), V(c * l, s * l, 0.12), 0.15, 0.02), color: g, rough: 0.24, metal: 1, k: 0.09 }); p.push({ f: ellipsoid(V(c * 1.8, s * 1.8, -0.13), V(0.075, 0.075, 0.05)), color: w, rough: 0.1, metal: 0.2, k: 0.01, priority: 0.01 }); }
  return mesh({ min: V(-2.5, -2.5, -0.35), max: V(2.5, 2.5, 0.35), res: 0.036, ...compose(p) });
}
