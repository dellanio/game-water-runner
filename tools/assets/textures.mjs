// Tileable textures, all derived from periodic functions.
const TAU = Math.PI * 2;
export function rng(s) { return () => ((s = Math.imul(s ^ (s >>> 15), 1 | s)), (s ^= s + Math.imul(s ^ (s >>> 7), 61 | s)), ((s ^ (s >>> 14)) >>> 0) / 4294967296); }
export function field(n, f) { const a = new Float32Array(n * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) a[y * n + x] = f(x / n, y / n); return a; }
export function pnoise(p, seed) { // periodic value noise with period p cells
  const r = rng(seed * 7919 + 13), t = Float32Array.from({ length: p * p }, r), s = (v) => v * v * v * (v * (v * 6 - 15) + 10);
  return (u, v) => { const x = u * p, y = v * p, X = Math.floor(x), Y = Math.floor(y), a = s(x - X), b = s(y - Y), g = (i, j) => t[((j % p) + p) % p * p + ((i % p) + p) % p]; return (g(X, Y) * (1 - a) + g(X + 1, Y) * a) * (1 - b) + (g(X, Y + 1) * (1 - a) + g(X + 1, Y + 1) * a) * b; };
}
export function pfbm(p, o, seed) { const L = Array.from({ length: o }, (_, i) => pnoise(p << i, seed + i)); return (u, v) => { let a = 0.5, s = 0, w = 0; for (const f of L) { s += a * f(u, v); w += a; a *= 0.5; } return s / w; }; }
export function pcell(p, seed) { const r = rng(seed * 104729 + 7), q = Float32Array.from({ length: p * p * 2 }, r); return (u, v) => { const x = u * p, y = v * p, X = Math.floor(x), Y = Math.floor(y); let a = 9, b = 9; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const k = ((((Y + j) % p) + p) % p * p + (((X + i) % p) + p) % p) * 2, d = Math.hypot(X + i + q[k] - x, Y + j + q[k + 1] - y); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return [a, b]; }; }
export function waves(count, kmin, kmax, seed, dir, spread, sharp) { // sum of integer-frequency waves => tiles perfectly
  const r = rng(seed), W = []; while (W.length < count) { const k = kmin * (kmax / kmin) ** r(), a = dir + (r() + r() - 1) * spread, i = Math.round(Math.cos(a) * k), j = Math.round(Math.sin(a) * k), m = Math.hypot(i, j); if (m >= 1) W.push([i, j, r() * TAU, 1 / m ** 1.25]); }
  const norm = Math.sqrt(W.reduce((s, w) => s + w[3] ** 2, 0) / 2); return (u, v) => { let h = 0; for (const [i, j, p, a] of W) { const s = Math.sin(TAU * (i * u + j * v) + p); h += a * (sharp ? 1 - 2 * Math.abs(s) ** 0.8 : s); } return h / norm; };
}
export function normalMap(h, n, strength) { const o = new Uint8Array(n * n * 4), g = (x, y) => h[((y + n) % n) * n + ((x + n) % n)]; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = (g(x - 1, y) - g(x + 1, y)) * strength, b = (g(x, y - 1) - g(x, y + 1)) * strength, l = Math.hypot(a, b, 1); o.set([(a / l * 0.5 + 0.5) * 255, (b / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], (y * n + x) * 4); } return o; }
export function pack(n, ...ch) { const o = new Uint8Array(n * n * 4); for (let i = 0; i < n * n; i++) for (let c = 0; c < 4; c++) o[i * 4 + c] = ch[c] ? Math.max(0, Math.min(255, ch[c][i] * 255)) : 255; return o; }
