// Minimal SDF toolkit + surface nets mesher. All game geometry is authored here.
export const V = (x, y, z) => [x, y, z];
export const hex = (h) => [16, 8, 0].map((s) => { const c = ((h >> s) & 255) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
export const mix = (a, b, t) => a + (b - a) * t;
export const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export const smin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

// Tapered capsule between two points (exact, after Inigo Quilez's derivation)
export function cone(a, b, r1, r2 = r1) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const l2 = bx * bx + by * by + bz * bz, rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const yy = px * bx + py * by + pz * bz, zz = yy - l2;
    const qx = px * l2 - bx * yy, qy = py * l2 - by * yy, qz = pz * l2 - bz * yy;
    const x2 = qx * qx + qy * qy + qz * qz, y2 = yy * yy * l2, z2 = zz * zz * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
    if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
    return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
  };
}
export const ellipsoid = (c, r) => (x, y, z) => {
  const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
  const k0 = Math.hypot(px, py, pz), k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
};
export const box = (c, h, r = 0) => (x, y, z) => {
  const qx = Math.abs(x - c[0]) - h[0] + r, qy = Math.abs(y - c[1]) - h[1] + r, qz = Math.abs(z - c[2]) - h[2] + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
};
// Convex planform (x,z) polygon extruded in y: used for wings and fins
export function slab(poly, y0, thick, axis = 'y') {
  return (x, y, z) => {
    const u = axis === 'y' ? x : y, w = z, h = axis === 'y' ? y : x;
    let d = Infinity, inside = true;
    for (let i = 0; i < poly.length; i++) {
      const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length];
      const ex = bx - ax, ez = bz - az, t = clamp(((u - ax) * ex + (w - az) * ez) / (ex * ex + ez * ez));
      d = Math.min(d, Math.hypot(u - ax - ex * t, w - az - ez * t));
      if (ex * (w - az) - ez * (u - ax) < 0) inside = false;
    }
    const s = inside ? -d : d, v = Math.abs(h - y0) - thick;
    return Math.min(Math.max(s, v), 0) + Math.hypot(Math.max(s, 0), Math.max(v, 0)) - 0.01;
  };
}

// --- noise ---
const H = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 0x5bd1e995); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
export function noise(x, y, z) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const u = f(x - X), v = f(y - Y), w = f(z - Z), l = (a, b, t) => a + (b - a) * t;
  return l(l(l(H(X, Y, Z), H(X + 1, Y, Z), u), l(H(X, Y + 1, Z), H(X + 1, Y + 1, Z), u), v), l(l(H(X, Y, Z + 1), H(X + 1, Y, Z + 1), u), l(H(X, Y + 1, Z + 1), H(X + 1, Y + 1, Z + 1), u), v), w) * 2 - 1;
}
export const fbm = (x, y, z, o = 4) => { let a = 0.5, s = 0; for (let i = 0; i < o; i++) { s += a * noise(x, y, z); x = x * 2.03 + 7.1; y = y * 2.03 + 3.7; z = z * 2.03 + 1.3; a *= 0.5; } return s; };
export function cell(x, y, z) { // F1 distance and cell id
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let d = 9, id = 0;
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) {
    const a = X + i, b = Y + j, c = Z + k, q = Math.hypot(a + H(a, b, c) - x, b + H(b, c, a) - y, c + H(c, a, b) - z);
    if (q < d) { d = q; id = H(a + 9, b, c); }
  }
  return [d, id];
}

/** Naive surface nets. sdf(x,y,z) -> distance; shade(x,y,z,n) -> {color,rough,metal,weights?} */
export function mesh({ min, max, res, sdf, shade, slack = 0 }) {
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / res) + 1), [nx, ny, nz] = n;
  const g = new Float32Array(nx * ny * nz), at = (i, j, k) => i + nx * (j + ny * k);
  const B = 6, far = B * res * 0.87 * 1.7 + 0.01; // coarse pass: blocks far from the surface keep one value
  for (let K = 0; K < nz; K += B) for (let J = 0; J < ny; J += B) for (let A = 0; A < nx; A += B) {
    const h = (B - 1) / 2, d = sdf(min[0] + (A + h) * res, min[1] + (J + h) * res, min[2] + (K + h) * res), skip = Math.abs(d) > far + (Math.abs(d) > far * 4 ? 0 : slack);
    for (let k = K; k < Math.min(nz, K + B); k++) for (let j = J; j < Math.min(ny, J + B); j++) for (let i = A; i < Math.min(nx, A + B); i++) g[at(i, j, k)] = skip ? d : sdf(min[0] + i * res, min[1] + j * res, min[2] + k * res);
  }
  const vid = new Int32Array(g.length).fill(-1), P = [], I = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let c = 0, sx = 0, sy = 0, sz = 0;
    for (let e = 0; e < 12; e++) {
      const ax = e >> 2, u = e & 1, v = (e >> 1) & 1;
      const a = [0, 0, 0]; a[(ax + 1) % 3] = u; a[(ax + 2) % 3] = v; const b = [...a]; b[ax] = 1;
      const d0 = g[at(i + a[0], j + a[1], k + a[2])], d1 = g[at(i + b[0], j + b[1], k + b[2])];
      if (d0 < 0 === d1 < 0) continue;
      const t = d0 / (d0 - d1); c++; sx += a[0] + (b[0] - a[0]) * t; sy += a[1] + (b[1] - a[1]) * t; sz += a[2] + (b[2] - a[2]) * t;
    }
    if (c) { vid[at(i, j, k)] = P.length / 3; P.push(min[0] + (i + sx / c) * res, min[1] + (j + sy / c) * res, min[2] + (k + sz / c) * res); }
  }
  const st = [1, nx, nx * ny];
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = at(i, j, k);
    for (let ax = 0; ax < 3; ax++) {
      const d0 = g[o], d1 = g[o + st[ax]]; if (d0 < 0 === d1 < 0) continue;
      const u = st[(ax + 1) % 3], v = st[(ax + 2) % 3], q = [vid[o - u - v], vid[o - v], vid[o], vid[o - u]];
      if (d0 < 0) I.push(q[0], q[1], q[2], q[0], q[2], q[3]); else I.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    }
  }
  const N = P.length / 3, pos = new Float32Array(P), nor = new Float32Array(N * 3), col = new Float32Array(N * 3), uv = new Float32Array(N * 2), W = [];
  const e = res * 0.6;
  for (let i = 0; i < N; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    let a = sdf(x + e, y, z) - sdf(x - e, y, z), b = sdf(x, y + e, z) - sdf(x, y - e, z), c = sdf(x, y, z + e) - sdf(x, y, z - e);
    const l = Math.hypot(a, b, c) || 1; nor.set([a / l, b / l, c / l], i * 3);
    const s = shade(x, y, z, [a / l, b / l, c / l]); col.set(s.color, i * 3); uv.set([s.rough, s.metal ?? 0], i * 2); if (s.weights) W.push(s.weights);
  }
  return { pos, nor, col, uv, idx: new Uint32Array(I), weights: W.length ? W : null };
}

/** Compose painted parts: [{f, bone, color, rough, metal, k, paint?}] */
export function compose(parts, bones) {
  const sdf = (x, y, z) => { let d = Infinity; for (const p of parts) { const v = p.f(x, y, z); d = p.cut ? Math.max(d, -v) : d === Infinity ? v : smin(d, v, p.k ?? 0.03); } return d; };
  const shade = (x, y, z, n) => {
    let best = Infinity, bp = parts[0]; const w = {};
    for (const p of parts) {
      if (p.cut) continue;
      const v = p.f(x, y, z), s = v - (p.priority ?? 0); if (s < best) { best = s; bp = p; }
      if (bones) { const q = Math.exp(-Math.max(v, -0.01) / (p.falloff ?? 0.018)), m = p.weight?.(x, y, z) ?? { [p.bone]: 1 }; for (const b in m) if (m[b] > 0.001) w[b] = Math.max(w[b] ?? 0, q * m[b]); }
    }
    const c = bp.paint ? bp.paint(x, y, z, n, bp) : bp.color;
    return { color: c, rough: bp.rough ?? 0.7, metal: bp.metal ?? 0, weights: bones && Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([b, v]) => [bones.indexOf(b), v]) };
  };
  return { sdf, shade };
}

/** Smooth tapered tube through points [[x,y,z,r],...], Catmull-Rom subdivided. One distance function, no seams. */
export function tube(pts, sub = 4) {
  const P = (i) => pts[Math.max(0, Math.min(pts.length - 1, i))], q = []; for (let i = 0; i < pts.length - 1; i++) for (let s = 0; s < sub; s++) { const t = s / sub, a = P(i - 1), b = P(i), c = P(i + 1), d = P(i + 2); q.push([0, 1, 2, 3].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3))); } q.push(P(pts.length));
  const segs = q.slice(1).map((b, i) => cone(q[i], b, Math.max(q[i][3], 0.0008), Math.max(b[3], 0.0008))), lo = [0, 1, 2].map((k) => Math.min(...q.map((p) => p[k] - p[3]))), hi = [0, 1, 2].map((k) => Math.max(...q.map((p) => p[k] + p[3])));
  return (x, y, z) => { const b = Math.hypot(Math.max(lo[0] - x, 0, x - hi[0]), Math.max(lo[1] - y, 0, y - hi[1]), Math.max(lo[2] - z, 0, z - hi[2])); if (b > 0.12 * (hi[2] - lo[2] + hi[1] - lo[1] + hi[0] - lo[0]) + 0.04) return b; let d = Infinity; for (const f of segs) d = Math.min(d, f(x, y, z)); return d; };
}
/** Concatenate meshes that share attributes and skeleton. */
export function join(...ms) {
  const cat = (k, T) => { const o = new T(ms.reduce((a, m) => a + m[k].length, 0)); let i = 0; for (const m of ms) { o.set(m[k], i); i += m[k].length; } return o; }; let base = 0; const idx = [];
  for (const m of ms) { for (const v of m.idx) idx.push(v + base); base += m.pos.length / 3; } return { pos: cat('pos', Float32Array), nor: cat('nor', Float32Array), col: cat('col', Float32Array), uv: cat('uv', Float32Array), idx: new Uint32Array(idx), weights: ms[0].weights && ms.flatMap((m) => m.weights) };
}
