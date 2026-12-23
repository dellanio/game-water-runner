import { BufferAttribute, BufferGeometry, Mesh, type Material } from 'three/webgpu';
import type { PhaseId } from '../sim/phases.ts';
import { hash } from '../sim/rng.ts';

const smooth = (t: number): number => t * t * (3 - 2 * t);
/** Value noise on an angle that wraps at `n`, so the ring closes. */
const noise = (a: number, r: number, n: number, seed: number): number => { const i = Math.floor(a), j = Math.floor(r), u = smooth(a - i), v = smooth(r - j), h = (x: number, y: number): number => hash(seed, ((x % n) + n) % n, y, 5); return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v; };
/** Ridged multifractal: sharp crests, eroded flanks. */
const ridge = (a: number, r: number): number => { let s = 0, w = 0.56, k = 1, prev = 1; for (let o = 0; o < 6; o++) { const n = 1 - Math.abs(noise(a * 9 * k, r * 1.25 * k, 9 * k, 31 + o) * 2 - 1); s += n * n * w * prev; prev = n; w *= 0.52; k *= 2; } return s; };

/** Closed ring of mountains, 2.4 to 7 km away, denser in front of the camera. It follows the runner, who can never reach it. */
export function createSerra(material: Material): Mesh {
  const S = 420, R = 26, pos = new Float32Array((S + 1) * (R + 1) * 3), col = new Float32Array(pos.length), idx: number[] = [], H = new Float32Array((S + 1) * (R + 1));
  for (let j = 0; j <= R; j++) for (let i = 0; i <= S; i++) {
    const u = (i / S) * 2 - 1, a = (Math.sign(u) * Math.abs(u) ** 1.25 + 1) / 2, ang = a * Math.PI * 2 + Math.PI / 2, v = j / R, d = 2400 + 4600 * v ** 1.15, o = j * (S + 1) + i, near = Math.sin(Math.PI * Math.min(1, v * 1.02)) ** 0.8;
    // a pass opens straight ahead, where the river comes from
    const gap = 1 - 0.35 * Math.exp(-(((a - 0.5) / 0.045) ** 2)), h = ridge(a % 1, v * 3.4) * near * (760 + 1250 * v) * gap; H[o] = h; pos.set([Math.cos(ang) * d, h - 40, Math.sin(ang) * d], o * 3); if (i < S && j < R) { const q = o + S + 1; idx.push(o, o + 1, q, o + 1, q + 1, q); }
  }
  for (let j = 0; j <= R; j++) for (let i = 0; i <= S; i++) {
    const o = j * (S + 1) + i, q = j * (S + 1) + Math.min(S, i + 1), dx = Math.hypot(pos[q * 3] - pos[o * 3], pos[q * 3 + 2] - pos[o * 3 + 2]) || 40, steep = Math.min(1, Math.abs(H[q] - H[o]) / dx / 0.9), hgt = Math.min(1, H[o] / 1300), n = hash(3, i, j, 9), forest = [0.026, 0.042, 0.022], grass = [0.1, 0.1, 0.045], rock = [0.13, 0.12, 0.11], g = Math.min(1, Math.max(0, (hgt - 0.45) * 2.6 + (n - 0.5) * 0.4)), k = Math.max(0, steep * 1.5 - 0.55) * Math.min(1, hgt * 2);
    col.set(forest.map((c, m) => { const b = c + (grass[m] - c) * g; return (b + (rock[m] - b) * Math.min(1, k)) * (0.8 + n * 0.4); }), o * 3);
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('color', new BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); const m = new Mesh(g, material); m.name = 'Serra'; m.frustumCulled = false; return m;
}
/** Height of the range and turn of the ring per river. */
export const SERRA: Record<PhaseId, [number, number]> = { laguna: [1, 0], amazonia: [0.3, 2.1], 'sao-francisco': [0.45, 0.3] };
