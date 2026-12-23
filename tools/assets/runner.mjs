import { V, hex, mix3, smooth, cone, ellipsoid, tube, noise, compose, mesh, join } from './sdf.mjs';

// Runner "Íris": original character. Faces -Z, 1.72 m. Metalness doubles as a surface tag below 0.1: 0.02 knit fabric, 0.05 hair, 0.08 skin.
const FABRIC = 0.02, HAIR = 0.05, SKIN = 0.08;
export const runnerBones = {
  hips: [null, V(0, 0.93, 0)], spine: ['hips', V(0, 1.04, 0.005)], chest: ['spine', V(0, 1.2, 0.01)], neck: ['chest', V(0, 1.4, 0.015)], head: ['neck', V(0, 1.47, 0.005)],
  armL: ['chest', V(-0.165, 1.345, 0.01)], foreL: ['armL', V(-0.345, 1.15, 0.01)], handL: ['foreL', V(-0.5, 0.96, -0.01)],
  armR: ['chest', V(0.165, 1.345, 0.01)], foreR: ['armR', V(0.345, 1.15, 0.01)], handR: ['foreR', V(0.5, 0.96, -0.01)],
  legL: ['hips', V(-0.09, 0.9, 0)], shinL: ['legL', V(-0.1, 0.5, -0.01)], footL: ['shinL', V(-0.1, 0.1, 0.02)],
  legR: ['hips', V(0.09, 0.9, 0)], shinR: ['legR', V(0.1, 0.5, -0.01)], footR: ['shinR', V(0.1, 0.1, 0.02)],
  pony: ['head', V(0, 1.69, 0.115)], pony2: ['pony', V(0, 1.62, 0.33)],
};
const C = { coral: hex(0xff4a30), deep: hex(0xb8242c), navy: hex(0x18264f), navy2: hex(0x24376e), white: hex(0xf5f1e8), gold: hex(0xffb52e), skin: hex(0xd89468), blush: hex(0xc96f55), lip: hex(0xa8483f), hair: hex(0xf2e6d0), root: hex(0xb99a78), tip: hex(0xff7d68), dark: hex(0x1a1013), iris: hex(0x1fb6c4), cyan: hex(0x3fe0e8) };

function body(bones) {
  // Vertex colour only marks garments; seams, stripes and hems are drawn per pixel by runnerPaint() in the game shader.
  const p = [], add = (bone, f, color, o = {}) => p.push({ bone, f, color, falloff: 0.032, ...o });
  const K = { rough: 0.6, metal: FABRIC }, S = K, J = { rough: 0.5, metal: FABRIC };
  add('hips', ellipsoid(V(0, 0.945, 0), V(0.128, 0.1, 0.092)), C.navy, { k: 0.05, ...S });
  add('spine', ellipsoid(V(0, 1.06, 0.002), V(0.1, 0.13, 0.074)), C.navy, { k: 0.07, ...S });
  add('chest', ellipsoid(V(0, 1.235, 0.006), V(0.128, 0.142, 0.09)), C.coral, { k: 0.035, ...J });
  add('chest', ellipsoid(V(0, 1.345, 0.014), V(0.13, 0.052, 0.064)), C.coral, { k: 0.06, ...J });
  add('neck', cone(V(0, 1.385, 0.018), V(0, 1.5, 0.006), 0.046, 0.041), C.skin, { k: 0.03, rough: 0.46, metal: SKIN });
  add('chest', (x, y, z) => { const q = Math.hypot(x, (z - 0.016) * 1.05) - 0.056 - (y - 1.41) * -0.1; return Math.max(Math.hypot(q, 0) - 0.007, Math.abs(y - 1.412 - z * 0.2) - 0.022) * 0.9; }, C.white, { k: 0.006, rough: 0.5, metal: FABRIC, priority: 0.003 });
  for (const s of [-1, 1]) {
    const S1 = s < 0 ? 'L' : 'R', v = (x, y, z, r) => (r === undefined ? V(s * x, y, z) : [s * x, y, z, r]);
    add('hips', ellipsoid(v(0.062, 0.885, 0.05), V(0.074, 0.082, 0.066)), C.navy, { k: 0.045, ...S });
    add('chest', ellipsoid(v(0.05, 1.262, -0.056), V(0.052, 0.05, 0.042)), C.coral, { k: 0.045, ...J });
    add('chest', ellipsoid(v(0.062, 1.3, 0.066), V(0.052, 0.07, 0.026)), C.coral, { k: 0.05, ...J });
    add('chest', cone(v(0.028, 1.415, 0.022), v(0.135, 1.362, 0.014), 0.03, 0.04), C.coral, { k: 0.05, ...J });
    // sleeve, elbow and forearm with real muscle taper
    add('arm' + S1, tube([v(0.158, 1.35, 0.01, 0.052), v(0.205, 1.305, 0.01, 0.047), v(0.265, 1.24, 0.008, 0.043), v(0.345, 1.15, 0.01, 0.034)]), C.coral, { k: 0.032, rough: 0.5, metal: FABRIC });
    add('fore' + S1, tube([v(0.345, 1.15, 0.01, 0.034), v(0.39, 1.095, 0.008, 0.0365), v(0.445, 1.03, 0, 0.029), v(0.503, 0.957, -0.01, 0.0215)]), C.navy, { k: 0.018, ...K });
    // glove: flattened palm, four curled fingers, thumb
    const hx = 0.503, hy = 0.957, dx = 0.63, dy = -0.776, pt = (t, side, z, r) => v(hx + dx * t - dy * side * -1, hy + dy * t + dx * side * -1, z, r);
    add('hand' + S1, (x, y, z) => { const X = s * x - hx, Y = y - hy, t = X * dx + Y * dy, u = -X * dy + Y * dx, w = z + 0.013; return ellipsoid(V(0.042, 0, 0), V(0.05, 0.0165, 0.033))(t, u, w); }, C.white, { k: 0.014, rough: 0.55, metal: FABRIC, paint: (x, y, z, n) => (n[0] * s * -dy + n[1] * dx > 0.55 ? C.coral : C.white) });
    [-0.026, -0.009, 0.0085, 0.025].forEach((z, i) => { const l = [0.92, 1.05, 1, 0.8][i], z0 = z - 0.013; add('hand' + S1, tube([pt(0.072, 0, z0, 0.0096), pt(0.072 + 0.03 * l, 0.004, z0, 0.0092), pt(0.072 + 0.05 * l, 0.017, z0, 0.0084), pt(0.072 + 0.054 * l, 0.034, z0, 0.0072)]), i > 1 ? C.white : C.white, { k: 0.004, rough: 0.55, metal: FABRIC }); });
    add('hand' + S1, tube([pt(0.018, 0.004, -0.034, 0.012), pt(0.046, 0.012, -0.056, 0.0105), pt(0.074, 0.018, -0.06, 0.0085)]), C.white, { k: 0.01, rough: 0.55, metal: FABRIC });
    // legs
    const L = K;
    add('leg' + S1, tube([v(0.083, 0.91, 0.002, 0.078), v(0.088, 0.78, -0.004, 0.073), v(0.096, 0.63, -0.008, 0.058), v(0.1, 0.5, -0.008, 0.044)]), C.navy, { k: 0.035, ...L });
    add('leg' + S1, ellipsoid(v(0.094, 0.735, -0.03), V(0.052, 0.14, 0.05)), C.navy, { k: 0.04, ...L }); add('leg' + S1, ellipsoid(v(0.088, 0.69, 0.034), V(0.048, 0.13, 0.04)), C.navy, { k: 0.04, ...L });
    add('shin' + S1, ellipsoid(v(0.1, 0.505, -0.03), V(0.034, 0.04, 0.026)), C.navy2, { k: 0.03, ...L });
    add('shin' + S1, tube([v(0.1, 0.5, -0.006, 0.043), v(0.101, 0.385, 0.012, 0.043), v(0.1, 0.25, 0.014, 0.031), v(0.1, 0.12, 0.02, 0.026)]), C.navy, { k: 0.022, ...L });
    add('shin' + S1, ellipsoid(v(0.092, 0.385, 0.034), V(0.032, 0.09, 0.03)), C.navy, { k: 0.035, ...L }); add('shin' + S1, ellipsoid(v(0.112, 0.4, 0.03), V(0.028, 0.08, 0.028)), C.navy, { k: 0.035, ...L });
    // running shoe: knit collar, sculpted upper, rockered foam sole
    add('foot' + S1, tube([v(0.1, 0.135, 0.022, 0.033), v(0.1, 0.1, 0.024, 0.037), v(0.1, 0.07, 0.02, 0.041)]), C.white, { k: 0.012, rough: 0.55, metal: FABRIC });
    add('foot' + S1, tube([v(0.1, 0.066, 0.042, 0.037), v(0.101, 0.072, -0.02, 0.041), v(0.104, 0.058, -0.085, 0.038), v(0.106, 0.052, -0.135, 0.027)]), C.white, { k: 0.02, rough: 0.5, metal: FABRIC });
    add('foot' + S1, (x, y, z) => { const X = Math.abs(x) - 0.103 , zz = z + 0.04, w = 0.041 - zz * zz * 0.7 + (z < -0.05 ? 0.005 : 0), top = 0.032 + Math.max(0, -z - 0.09) * 0.25, d = Math.max(Math.hypot(Math.max(Math.abs(X) - w + 0.014, 0), Math.max(Math.abs(zz) - 0.112, 0)) - 0.014, Math.abs(y - top) - 0.02); return s * x > 0 ? d * 0.85 : 1; }, C.cyan, { k: 0.004, rough: 0.32, paint: (x, y) => (y > 0.044 ? C.white : C.cyan) });
  }
  return mesh({ min: V(-0.62, -0.01, -0.21), max: V(0.62, 1.47, 0.16), res: 0.006, slack: 0.03, ...compose(p, bones) });
}

function head(bones) {
  const p = [], add = (bone, f, color, o = {}) => p.push({ bone, f, color, falloff: 0.02, ...o });
  const skin = (x, y, z) => mix3(C.skin, C.blush, 0.45 * Math.exp(-(((Math.abs(x) - 0.045) / 0.02) ** 2) - ((y - 1.545) / 0.016) ** 2) * (z < -0.04 ? 1 : 0));
  const F = { rough: 0.46, metal: SKIN, paint: skin };
  add('head', ellipsoid(V(0, 1.605, 0.01), V(0.083, 0.095, 0.098)), C.skin, { k: 0.02, ...F });
  add('head', ellipsoid(V(0, 1.568, -0.03), V(0.07, 0.088, 0.072)), C.skin, { k: 0.04, ...F });
  add('head', ellipsoid(V(0, 1.503, -0.062), V(0.027, 0.02, 0.026)), C.skin, { k: 0.045, ...F });
  add('neck', cone(V(0, 1.44, 0.012), V(0, 1.53, 0.008), 0.041, 0.042), C.skin, { k: 0.025, ...F });
  add('head', tube([[0, 1.592, -0.094, 0.006], [0, 1.57, -0.105, 0.0075], [0, 1.555, -0.112, 0.0098]]), C.skin, { k: 0.016, ...F });
  for (const s of [-1, 1]) {
    const v = (x, y, z, r) => (r === undefined ? V(s * x, y, z) : [s * x, y, z, r]);
    add('head', ellipsoid(v(0.036, 1.546, -0.068), V(0.026, 0.022, 0.02)), C.skin, { k: 0.03, ...F });
    add('head', ellipsoid(v(0.0325, 1.581, -0.098), V(0.021, 0.014, 0.016)), C.skin, { k: 0.012, cut: true });
    add('head', ellipsoid(v(0.033, 1.58, -0.079), V(0.0185, 0.0165, 0.0165)), C.white, { k: 0.001, rough: 0.1, metal: SKIN });
    add('head', tube([v(0.0135, 1.583, -0.0925, 0.0016), v(0.026, 1.5965, -0.0965, 0.0026), v(0.042, 1.5945, -0.0885, 0.003), v(0.055, 1.587, -0.075, 0.002)]), C.skin, { k: 0.004, ...F });
    add('head', tube([v(0.017, 1.612, -0.0955, 0.0028), v(0.034, 1.619, -0.091, 0.0034), v(0.055, 1.611, -0.073, 0.0016)]), C.skin, { k: 0.006, ...F });
    add('head', tube([v(0.079, 1.6, 0.006, 0.008), v(0.09, 1.594, 0.016, 0.009), v(0.087, 1.57, 0.012, 0.009), v(0.079, 1.555, 0.004, 0.0065)]), C.skin, { k: 0.008, ...F });
    add('head', ellipsoid(v(0.084, 1.549, 0.003), V(0.005, 0.005, 0.005)), C.gold, { k: 0, rough: 0.2, metal: 1, priority: 0.004 });
  }
  add('head', tube([[-0.021, 1.526, -0.084, 0.0024], [-0.007, 1.5295, -0.0955, 0.0042], [0.007, 1.5295, -0.0955, 0.0042], [0.021, 1.526, -0.084, 0.0024]]), C.skin, { k: 0.004, ...F });
  add('head', tube([[-0.015, 1.522, -0.085, 0.0026], [0, 1.5195, -0.0935, 0.0055], [0.015, 1.522, -0.085, 0.0026]]), C.skin, { k: 0.003, ...F });
  // --- hair: grooved cap combed towards the clasp, then individual locks
  const tone = (x, y, z) => { const g = 0.5 + 0.5 * noise(x * 90, y * 60, z * 22); return mix3(mix3(C.hair, C.root, 0.42 * g + 0.4 * smooth(0.1, 0.085, z) * smooth(1.66, 1.58, y)), C.tip, smooth(0.34, 0.68, z + (1.7 - y) * 0.25)); };
  const H = { rough: 0.38, metal: HAIR, paint: tone };
  add('head', (x, y, z) => { const cap = ellipsoid(V(0, 1.614, 0.014), V(0.093, 0.104, 0.108))(x, y, z), a = Math.atan2(x, (y - 1.69) * 0.83 - (z - 0.115) * 0.55), far = smooth(0.02, 0.06, Math.hypot(x, y - 1.69, z - 0.115)), groove = far * (0.0024 * Math.sin(a * 26 + noise(x * 20, y * 20, z * 20) * 1.6) + 0.001 * Math.sin(a * 57)); const line = -z - 0.045 - (y - 1.6) * 0.62 + Math.abs(x) * -0.12, nape = 1.555 - y - z * 0.1; return Math.max(cap - groove, line * 0.8, nape * 0.8); }, C.hair, { k: 0.006, ...H, priority: 0.002 });
  const lock = (bone, pts, o = {}) => add(bone, tube(pts, 5), C.hair, { k: 0.004, ...H, ...o });
  // fringe swept from her left to right, side locks in front of the ears
  lock('head', [[0.03, 1.7, -0.045, 0.012], [0.0, 1.692, -0.084, 0.0155], [-0.04, 1.655, -0.107, 0.012], [-0.068, 1.607, -0.094, 0.002]]);
  lock('head', [[0.035, 1.7, -0.045, 0.012], [0.022, 1.69, -0.088, 0.015], [-0.012, 1.656, -0.113, 0.0115], [-0.034, 1.62, -0.108, 0.002]]);
  lock('head', [[0.03, 1.7, -0.04, 0.012], [-0.03, 1.69, -0.07, 0.015], [-0.068, 1.645, -0.078, 0.012], [-0.087, 1.585, -0.058, 0.002]]);
  lock('head', [[0.038, 1.7, -0.045, 0.012], [0.052, 1.68, -0.08, 0.014], [0.064, 1.645, -0.084, 0.011], [0.074, 1.6, -0.072, 0.002]]);
  for (const s of [-1, 1]) { lock('head', [[s * 0.07, 1.655, -0.04, 0.011], [s * 0.089, 1.6, -0.042, 0.0095], [s * 0.089, 1.54, -0.046, 0.007], [s * 0.078, 1.485, -0.05, 0.0012]]); lock('head', [[s * 0.078, 1.65, -0.025, 0.01], [s * 0.095, 1.595, -0.022, 0.008], [s * 0.096, 1.55, -0.02, 0.005], [s * 0.093, 1.52, -0.022, 0.001]]); }
  // ponytail: clasp plus a fan of tapered locks
  add('head', (x, y, z) => { const Z = z - 0.122 - (y - 1.69) * 0.35; return Math.max(Math.abs(Math.hypot(x, y - 1.69) - 0.032) - 0.0065, Math.abs(Z) - 0.013) * 0.9; }, C.gold, { k: 0.002, rough: 0.22, metal: 1, priority: 0.006 });
  let seed = 3; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < 17; i++) {
    const a = i * 2.4, q = Math.sqrt(i / 17), ox = Math.cos(a) * q, oy = Math.sin(a) * q, len = 0.86 + R() * 0.14 - q * 0.1, w = 0.0165 - q * 0.004, wave = R() * 0.012;
    const at = (t, r) => { const z = 0.115 + t * 0.56 * len, sp = Math.sin(Math.min(1, t * 1.25) * Math.PI) * 0.045 + 0.02, y = 1.692 + 0.05 * Math.sin(t * 2.4) - t * t * 0.2; return [ox * sp + Math.sin(t * 7 + i) * wave * t * 1.6, y + oy * sp * 0.95 + Math.cos(t * 6 + i) * wave * t, z, r]; };
    const pts = [at(0, w * 0.75), at(0.2, w), at(0.42, w * 1.02), at(0.64, w * 0.82), at(0.84, w * 0.48), at(1, 0.001)]; add('pony', tube(pts, 4), C.hair, { k: 0.006, ...H, falloff: 0.03, weight: (x, y, z) => ({ pony2: smooth(0.26, 0.42, z), pony: 1 - smooth(0.26, 0.42, z) }) });
  }
  return mesh({ min: V(-0.115, 1.425, -0.13), max: V(0.115, 1.79, 0.71), res: 0.0032, slack: 0.012, ...compose(p, bones) });
}
export const runnerParts = () => { const bones = Object.keys(runnerBones); return [body(bones), head(bones)]; };
export { join };
