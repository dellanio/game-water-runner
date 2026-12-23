import { Group, Mesh, type Material } from 'three/webgpu';
import { faunaMaterial, type Textures } from '../render/materials.ts';
import type { Kit } from '../render/assets.ts';
import { hash } from '../sim/rng.ts';
import type { PhaseId } from '../sim/phases.ts';
import { RIVERS, beachAt, groundHeight, halfWidth } from './river.ts';

/** How each species moves; numbers are rest-pose metres. */
const MATERIALS = (t: Textures): Record<string, Material> => {
  const still = (root: number, joint: number, coat = 1) => faunaMaterial(t, 'idle', { root, joint, coat }), bird = (o: object) => faunaMaterial(t, 'flap', { coat: 0.25, ...o });
  return { sucuri: faunaMaterial(t, 'snake', { coat: 0 }), jacare: faunaMaterial(t, 'swim', { coat: 0.2, rate: 1.6, swing: 0.1, root: 0 }), boto: faunaMaterial(t, 'dolphin', { coat: 0.12, rate: 7, swing: 0.1 }), dourado: faunaMaterial(t, 'swim', { coat: 0, rate: 16, swing: 0.35, root: 1 }),
    capivara: still(0.35, 0.8), bugio: still(0.02, 0.4), bode: still(0.4, 0.8), jumento: still(0.6, 1.2), tatu: still(0.1, 0.4, 0.2), calango: still(0.05, 0.16, 0),
    arara: bird({ root: 0.045, joint: 0.25, rate: 9.5 }), tucano: bird({ root: 0.045, joint: 0.16, rate: 12 }), garca: bird({ root: 0.05, joint: 0.36, rate: 5.2, swing: 0.6 }), carcara: bird({ root: 0.055, joint: 0.28, rate: 6, swing: 0.45, lift: 0.16 }), asabranca: bird({ root: 0.035, joint: 0.14, rate: 17, swing: 0.8 }) };
};
interface Flock { kind: string; count: number; y: number; x: number; sway: number; speed: number; scale: number; spread: number }
const FLOCKS: Record<PhaseId, Flock[]> = {
  laguna: [{ kind: 'garca', count: 5, y: 3.4, x: -13, sway: 4, speed: 0.55, scale: 1.35, spread: 2.6 }, { kind: 'garca', count: 3, y: 8, x: 17, sway: 6, speed: 0.5, scale: 1.35, spread: 3 }],
  amazonia: [{ kind: 'arara', count: 5, y: 7.5, x: -9, sway: 6, speed: 0.7, scale: 1.7, spread: 2.1 }, { kind: 'garca', count: 4, y: 4.2, x: 12, sway: 3, speed: 0.55, scale: 1.35, spread: 3.2 }, { kind: 'tucano', count: 3, y: 9.5, x: 8, sway: 8, speed: 0.6, scale: 1.9, spread: 2.6 }, { kind: 'arara', count: 2, y: 13, x: 15, sway: 9, speed: 0.4, scale: 1.7, spread: 1.8 }],
  'sao-francisco': [{ kind: 'carcara', count: 2, y: 12, x: -8, sway: 10, speed: 0.6, scale: 2, spread: 6 }, { kind: 'asabranca', count: 9, y: 8, x: 9, sway: 7, speed: 0.72, scale: 1.8, spread: 1.5 }, { kind: 'garca', count: 3, y: 3.6, x: -13, sway: 2, speed: 0.5, scale: 1.35, spread: 3 }, { kind: 'carcara', count: 1, y: 7, x: 15, sway: 4, speed: 0.45, scale: 1.8, spread: 1 }],
};
const SHORE: Record<PhaseId, { kind: string; n: [number, number]; scale: number }[]> = {
  laguna: [{ kind: 'capivara', n: [2, 5], scale: 1.4 }, { kind: 'capivara', n: [1, 2], scale: 1.3 }],
  amazonia: [{ kind: 'capivara', n: [2, 4], scale: 1.45 }, { kind: 'jacare', n: [1, 2], scale: 0.95 }, { kind: 'capivara', n: [1, 3], scale: 1.35 }, { kind: 'bugio', n: [1, 1], scale: 1.6 }],
  'sao-francisco': [{ kind: 'bode', n: [2, 4], scale: 1.3 }, { kind: 'jumento', n: [1, 2], scale: 1.2 }, { kind: 'tatu', n: [1, 2], scale: 1.9 }, { kind: 'calango', n: [2, 3], scale: 3.4 }],
};
const SLOT = 34, LEAP = 2.1;

/** Every living thing except the rival: shore animals tied to the track, flocks that drift past, fish and dolphins leaping alongside, and the ones that block the way. */
export class Wildlife {
  readonly group = new Group(); private pool = new Map<string, { all: Mesh[]; used: number }>(); /** Highest point of a boulder, set by the world: lizards bask on top. */ perch: ((slot: number, side: number) => { x: number; y: number; at: number } | null) | null = null; count = 0;
  constructor(kit: Kit, t: Textures, private phase: PhaseId) {
    const mats = MATERIALS(t); for (const [k, m] of kit.animals) { const n = k === 'asabranca' ? 9 : k === 'capivara' || k === 'bode' ? 12 : k === 'jacare' ? 28 : 8; /* an obstacle must never run out */ this.pool.set(k, { used: 0, all: Array.from({ length: n }, (_, i) => { const c = new Mesh(m.geometry, mats[k]); c.name = k; c.frustumCulled = true; c.castShadow = c.receiveShadow = true; c.visible = false; c.userData.beat = i * 2.37 + k.length; this.group.add(c); return c; }) }); }
    // animated vertices leave the rest-pose bounds
    for (const p of this.pool.values()) { const g = p.all[0].geometry; g.computeBoundingSphere(); g.boundingSphere!.radius *= 1.4; }
  }
  begin(): void { for (const p of this.pool.values()) p.used = 0; }
  take(kind: string, x: number, y: number, z: number, scale: number, yaw = 0): Mesh | null { const p = this.pool.get(kind), m = p?.all[p.used]; if (!p || !m) return null; p.used++; m.visible = true; m.position.set(x, y, z); m.rotation.set(0, yaw, 0, 'YXZ'); m.scale.setScalar(scale); return m; }
  update(position: number, visual: number, time: number): void {
    const r = RIVERS[this.phase], list = SHORE[this.phase];
    for (let k = Math.max(1, Math.floor((position - 14) / SLOT)); k * SLOT < position + 230; k++) {
      const h = (n: number) => hash(91, k, n), side = h(1) < 0.5 ? -1 : 1, sp = list[Math.floor(h(2) * list.length)], n = sp.n[0] + Math.floor(h(3) * (sp.n[1] - sp.n[0] + 1)), sand = this.phase === 'sao-francisco'; let at = k * SLOT + h(4) * 14;
      if (sp.kind === 'calango') { const q = this.perch?.(k, side); if (!q) continue; for (let i = 0; i < Math.min(n, 2); i++) this.take('calango', q.x + (i ? 0.35 : -0.1), q.y - i * 0.05, position - q.at + i * 0.3, sp.scale, side * (1.2 + i) + h(6)); continue; }
      if (sand) { for (let i = 0; i < 10 && beachAt(side, at) < 0.7; i++) at += 3.4; if (beachAt(side, at) < 0.7) continue; }
      for (let i = 0; i < n; i++) { const a = at + (i - n / 2) * 2.1 + h(10 + i), e = sp.kind === 'jacare' ? -1.4 : sp.kind === 'bugio' ? 1.2 : 1.1 + h(20 + i) * (sand ? 3.4 : 1.6), edge = halfWidth(r, side, a) - r.beach * beachAt(side, a), x = side * (edge + e); this.take(sp.kind, x, sp.kind === 'jacare' ? 0.02 : groundHeight(r, e) + (sp.kind === 'bugio' ? 0.25 : -0.02), position - a, sp.scale * (0.88 + h(30 + i) * 0.22), sp.kind === 'jacare' ? side * 1.9 : side * (0.6 + h(40 + i) * 1.9) + (h(50 + i) < 0.3 ? 2 : 0)); }
    }
    FLOCKS[this.phase].forEach((f, j) => { // birds fly the same way, a little slower than the runner, and loop back ahead
      const span = 170, travel = time * (3 + 0) + position * (1 - f.speed) + j * 47, lead = -span + 22 + (travel % span), trip = Math.floor(travel / span), cx = f.x * (hash(5, trip, j) < 0.3 ? -1 : 1) + Math.sin(time * 0.31 + j * 2 + trip) * f.sway; for (let i = 0; i < f.count; i++) { const w = i % 2 ? 1 : -1, d = Math.ceil(i / 2), m = this.take(f.kind, cx + w * d * f.spread + Math.sin(time * 0.9 + i * 2) * 0.35, f.y + Math.sin(time * 0.8 + i * 1.7) * 0.45 + d * 0.25, lead + d * f.spread * 0.9 + Math.sin(time * 0.6 + i) * 0.5, f.scale); if (m) { const v = Math.cos(time * 0.31 + j * 2 + trip) * f.sway * 0.31; m.rotation.set(0, -v * 0.13, -v * 0.13 + Math.sin(time + i) * 0.06); } }
    });
    for (let j = 0; j < 3; j++) { // boto or dourado: a clean arc beside the run, never across it
      const boto = this.phase === 'amazonia', t = time / LEAP + j * 0.37, n = Math.floor(t), u = (t - n) * LEAP, h = (q: number) => hash(17 + j, n, q); if (h(1) < 0.35) continue; const side = h(2) < 0.5 ? -1 : 1, v0 = boto ? 5.4 : 5, y = -0.75 + v0 * u - 4.6 * u * u; if (y < -1.6) continue;
      const m = this.take(boto ? 'boto' : 'dourado', side * (10 + h(3) * 4), y, -17 - h(4) * 16 + u * Math.min(9, visual * 0.3), boto ? 1 : this.phase === 'laguna' ? 0.9 : 1.5); if (m) m.rotation.set(Math.atan2(v0 - 9.2 * u, 6.5), side * 0.25, side * 0.15);
    }
  }
  end(): void { this.count = 0; for (const p of this.pool.values()) { p.all.forEach((m, i) => { m.visible = i < p.used; }); this.count += p.used; } }
  /** The anaconda spans the whole run; the caiman lies askew, so it closes one slot. */
  sucuri(z: number, flip: boolean): void { const m = this.take('sucuri', flip ? -0.1 : 0.1, 0, z, 1, flip ? Math.PI : 0); if (m) m.position.y = 0.08; }
  jacare(x: number, z: number, yaw: number): void { this.take('jacare', x, 0.06, z, 1.3, yaw); }
}
