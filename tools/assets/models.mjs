import { V, hex, mix3, smooth, cone, ellipsoid, box, slab, cell, compose, mesh } from './sdf.mjs';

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
export function portal() { // golden waypoint, inner radius ~1.55
  const g = hex(0xffc24a), w = hex(0xfff0c8), p = [];
  p.push({ f: (x, y, z) => { const q = Math.hypot(x, y) - 1.8, a = Math.atan2(y, x), tw = 0.035 * Math.sin(a * 24 + Math.atan2(z, q) * 2); return Math.hypot(q, z) - 0.13 - tw; }, color: g, rough: 0.24, metal: 1, k: 0.05 });
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8, c = Math.cos(a), s = Math.sin(a), l = i % 2 ? 2.35 : 2.2; p.push({ f: cone(V(c * 1.85, s * 1.85, 0), V(c * l, s * l, 0.12), 0.15, 0.02), color: g, rough: 0.24, metal: 1, k: 0.09 }); p.push({ f: ellipsoid(V(c * 1.8, s * 1.8, -0.13), V(0.075, 0.075, 0.05)), color: w, rough: 0.1, metal: 0.2, k: 0.01, priority: 0.01 }); }
  return mesh({ min: V(-2.5, -2.5, -0.35), max: V(2.5, 2.5, 0.35), res: 0.036, ...compose(p) });
}
