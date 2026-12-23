// Water breaking up: a flipbook of one side of a splash and a tileable foam field, both baked from thousands of simulated drops and bubbles.
import { pfbm, rng } from './textures.mjs';
const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** One frame grid of `cols` x `rows` tiles, `size` px each. The jet leaves the lower left corner and fans up and to the right.
 *  R: opacity, G: white water (0 = clear sheet, 1 = aerated), B: light from the drop's own shape, A: soft mist. */
export function flipbook(size, cols, rows, variants) {
  const W = size * cols, H = size * rows, out = new Uint8Array(W * H * 4), frames = (cols * rows) / variants;
  for (let v = 0; v < variants; v++) {
    const R = rng(977 + v * 131), g = () => Math.sqrt(-2 * Math.log(R() + 1e-9)) * Math.cos(TAU * R());
    // fingers: each is a jet with its own angle and speed; drops along it share the motion, so it stretches into a thread and then beads
    const fingers = Array.from({ length: 74 }, (_, i) => { const k = (i + R() * 0.9) / 74, a = 0.06 + k * 1.3 + g() * 0.03, big = R() ** 1.6; return { a, s: (0.36 + 0.64 * big) * (1.04 - 0.34 * Math.abs(k - 0.42)), w: 0.0022 + R() ** 2 * 0.011, n: 150 + 520 * big, sway: g() * 0.05, late: R() * 0.12 }; });
    const drops = []; for (const f of fingers) for (let i = 0; i < f.n; i++) { const t = R() ** 0.5, fat = R(); drops.push({ a: f.a + g() * f.w * (0.5 + 1.6 * t * t) + f.sway * t * t, s: f.s * (0.1 + 0.9 * t) * (1 + g() * 0.01), r: 0.0007 + 0.0052 * fat ** 13 + (t > 0.96 ? 0.0022 * R() : 0), jx: g() * 0.03, jy: g() * 0.03, late: f.late, t }); }
    for (let i = 0; i < 5200; i++) { const t = R() ** 0.6, k = R(); drops.push({ a: 0.02 + k * 1.42 + g() * 0.05, s: (0.3 + 0.72 * R()) * (1.04 - 0.34 * Math.abs(k - 0.42)) * (0.25 + 0.75 * t), r: 0.0006 + 0.0011 * R(), jx: g() * 0.05, jy: g() * 0.05, late: 0, t: 1 }); } // spray fine as dust
    // clear sheet that spans the fingers near the root and tears open as it ages
    const tear = pfbm(5, 4, 40 + v), fine = pfbm(17, 3, 60 + v);
    for (let q = 0; q < frames; q++) {
      const age = (q + 0.55) / frames, life = age ** 0.8, T = new Float32Array(size * size), L = new Float32Array(size * size), M = new Float32Array(size * size), idx = v * frames + q, ox = (idx % cols) * size, oy = Math.floor(idx / cols) * size;
      const at = (a, s) => { const drag = (1 - Math.exp(-1.7 * life)) / 1.7 * 2.35, d = s * drag; return [0.035 + Math.cos(a) * d * 0.97, 0.03 + Math.sin(a) * d * 1.12 - 0.36 * life * life]; };
      for (const d of drops) {
        const l = clamp(life - d.late * 0.4) ** 1.5, [x0, y0] = at(d.a, d.s), x = x0 + d.jx * l * 1.7, y = y0 + d.jy * l * 1.7, r = d.r * (1.15 - 0.45 * life) * size, px = x * size, py = (1 - y) * size; if (px < -r || py < -r || px > size + r || py > size + r) continue;
        const [x1, y1] = at(d.a, d.s * 1.035), dx = (x1 - x0) * size, dy = -(y1 - y0) * size, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, st = 1 + 7 * (1 - life) ** 1.5 + (d.t > 0.9 ? 0.3 : 1.4), rr = Math.ceil(r * st + 1.5);
        for (let j = Math.max(0, Math.floor(py - rr)); j <= Math.min(size - 1, py + rr); j++) for (let i = Math.max(0, Math.floor(px - rr)); i <= Math.min(size - 1, px + rr); i++) {
          const ex = i + 0.5 - px, ey = j + 0.5 - py, u = (ex * ux + ey * uy) / st, w = -ex * uy + ey * ux, e = Math.hypot(u, w), cov = clamp(r - e + 0.6) * Math.min(1, r * 1.1); if (cov <= 0) continue; const o = j * size + i, n = clamp(e / Math.max(r, 0.7)); T[o] += cov * (0.3 + 0.36 * life); L[o] = Math.max(L[o], cov * (0.45 + 0.55 * clamp(0.4 - (ex * 0.45 + ey * 0.75) / Math.max(r, 1) + 0.35 * n)));
        }
        const mr = r * 3 + size * 0.012 * (0.4 + life), mi = 0.034 * (0.3 + life); for (let j = Math.max(0, Math.floor(py - mr)); j <= Math.min(size - 1, py + mr); j += 2) for (let i = Math.max(0, Math.floor(px - mr)); i <= Math.min(size - 1, px + mr); i += 2) { const e = Math.hypot(i - px, j - py) / mr; if (e < 1) { const c = (1 - e) ** 2 * mi; for (const o of [j * size + i, j * size + i + 1, (j + 1) * size + i, (j + 1) * size + i + 1]) if (o < T.length) M[o] += c; } }
      }
      const reach = at(0.7, 1.0), far = Math.hypot(...reach);
      for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const o = j * size + i, x = (i + 0.5) / size - 0.035, y = 1 - (j + 0.5) / size - 0.03 + 0.36 * life * life, rad = Math.hypot(x, y) / far, ang = Math.atan2(y, x), n = tear((ang * 0.5 + 1) % 1, (rad * 0.5 + 0.3) % 1), f = fine((ang * 2.1 + 1) % 1, (rad * 0.13 + 0.1) % 1);
        const film = ss(0.02, 0.1, ang) * ss(1.5, 1.3, ang) * ss(1.0, 0.25, rad + (n - 0.5) * 1.1 + life * 0.95) * 0.5, rib = 0.12 + 0.88 * ss(0.44, 0.62, f), edge = clamp(film * 4) * clamp(1 - film * 2.2);
        const a = 1 - Math.exp(-T[o] * 1.35), sheet = film * (0.25 + 0.75 * rib), op = 1 - (1 - a) * (1 - sheet), w = clamp((a * 1.05 + edge * 0.5 + sheet * rib * 0.5) / Math.max(op, 0.02) * Math.min(1, op * 3)), k = ((oy + j) * W + ox + i) * 4, border = ss(0, 4, Math.min(i, j, size - 1 - i, size - 1 - j) + 0.5);
        out[k] = op * border * 255; out[k + 1] = w * 255; out[k + 2] = clamp(Math.max(L[o], sheet * (0.35 + 0.5 * rib)) * 0.95 + 0.04) * 255; out[k + 3] = clamp(1 - Math.exp(-M[o] * 1.5)) * border * 255;
      }
    }
  }
  return out;
}

/** Tileable foam. R: how early a texel turns white as foam thins (rafts, then lace, then clear), G: bubble shading, B: height for relief, A: broad drift. */
export function foam(n) {
  const R = rng(4242), T = new Float32Array(n * n).fill(9), S = new Float32Array(n * n), warp = [pfbm(4, 4, 11), pfbm(4, 4, 12)], broad = pfbm(3, 5, 21), bent = pfbm(9, 4, 31), out = new Uint8Array(n * n * 4);
  // lace: cells of three sizes; walls are thick where the broad field is high
  const cells = (p, seed) => { const r = rng(seed), q = Float32Array.from({ length: p * p * 2 }, r), bin = (i, j) => ((((j % p) + p) % p) * p + (((i % p) + p) % p)) * 2; return (u, v) => { const x = u * p, y = v * p, X = Math.floor(x), Y = Math.floor(y); let a = 9, b = 9; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const k = bin(X + i, Y + j), d = Math.hypot(X + i + q[k] - x, Y + j + q[k + 1] - y); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return b - a; }; };
  const c1 = cells(13, 5), c2 = cells(31, 6), c3 = cells(83, 7);
  // bubbles: many tiny, few large, shaded as domes
  for (let q = 0; q < 90000; q++) { const x = R() * n, y = R() * n, r = 0.8 + 2.6 * R() ** 7, m = Math.ceil(r + 1); for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) { const e = Math.hypot(i, j) / r; if (e > 1) continue; const o = ((Math.floor(y + j) + n) % n) * n + ((Math.floor(x + i) + n) % n), h = Math.sqrt(1 - e * e); S[o] = Math.max(S[o], 0.35 + 0.65 * clamp(0.62 * h - (i * 0.3 + j * 0.5) / r + 0.25 * e)); } }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, w0 = warp[0](u, v) - 0.5, w1 = warp[1](u, v) - 0.5, uu = (u + w0 * 0.17 + 1) % 1, vv = (v + w1 * 0.17 + 1) % 1, b = clamp((broad(uu, vv) - 0.28) / 0.46), f = bent(uu, vv);
    const lace = Math.max(1 - ss(0, 0.16 + 0.3 * f, c1(uu, vv)), (1 - ss(0, 0.2 + 0.25 * f, c2(uu, vv))) * 0.86, (1 - ss(0, 0.3, c3(u, v))) * 0.52), h = clamp(b * 0.62 + lace * 0.4 - 0.02), o = y * n + x;
    out.set([h * 255, clamp(0.5 + S[o] * 0.34 + (f - 0.5) * 0.7) * 255, clamp(h * 0.7 + S[o] * 0.18 + f * 0.12) * 255, b * 255], o * 4);
  }
  return out;
}
