import { BufferAttribute, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3, type BufferGeometry, type Material } from 'three/webgpu';
import type { Kit } from '../render/assets.ts';
import { foliageMaterial, propMaterial, riverbedMaterial, seabedMaterial, type Textures } from '../render/materials.ts';
import type { PhaseId } from '../sim/phases.ts';
import { hash } from '../sim/rng.ts';
import { RIVERS, beachAt, groundHeight, halfWidth } from './river.ts';
import { Wildlife } from './wildlife.ts';
import { LANE, type Row, type Track } from '../sim/track.ts';

const UP = new Vector3(0, 1, 0), CHUNK = 120, FAR_CHUNK = 700, WALL = 62;
type RiverPhase = Exclude<PhaseId, 'laguna'>;
interface Item { kind: string; at: number; x: number; y: number; sx: number; sy: number; sz: number; yaw: number }

interface Part { lods: (BufferGeometry | undefined)[]; material: Material; shadow?: number }
/** One InstancedMesh per (kind, LOD, material); matrices are rebuilt each frame relative to the runner. */
class Pool {
  readonly meshes: InstancedMesh[] = []; private byLod: InstancedMesh[][] = [[], [], []]; private n = [0, 0, 0];
  constructor(parts: Part[], private cap: number, private radius: number) {
    for (const p of parts) p.lods.forEach((g, i) => { if (!g) return; const m = new InstancedMesh(g, p.material, cap); m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; m.castShadow = i < (p.shadow ?? 2); m.receiveShadow = true; m.count = 0; m.visible = false; this.byLod[i].push(m); this.meshes.push(m); });
  }
  begin(): void { this.n.fill(0); }
  add(m: Matrix4, distance: number, scale: number, bias: number): void { const s = distance / (this.radius * scale * bias), l = s < 12 ? 0 : s < 40 ? 1 : 2; if (this.n[l] < this.cap) { for (const i of this.byLod[l]) i.setMatrixAt(this.n[l], m); this.n[l]++; } }
  end(): void { this.byLod.forEach((ms, i) => { for (const m of ms) { m.count = this.n[i]; m.visible = this.n[i] > 0; if (m.visible) m.instanceMatrix.needsUpdate = true; } }); }
  dispose(): void { for (const m of this.meshes) { m.removeFromParent(); m.dispose(); } }
}
/** [LOD radius, capacity]: a kind drops a level of detail at 12 and 40 radii. */
const FLORA: Record<string, [number, number]> = { sumauma: [6, 40], arvore0: [3.2, 220], arvore1: [3.2, 220], acai: [2.6, 160], moita: [1.5, 420], capim: [1.2, 420], vitoria: [1.6, 60], copa: [1, 150], toco: [1.2, 60], paredao0: [0.9, 60], paredao1: [0.9, 60], paredao2: [0.9, 60], pedra0: [1, 200], pedra1: [1, 200], lajedo: [1.8, 60], barca: [2, 40], mandacaru: [1.8, 140], xique: [1.3, 140], juazeiro: [2.4, 90], caatinga: [1.4, 260], capimseco: [1.1, 340] };

export class World {
  readonly group = new Group(); private pools = new Map<string, Pool>(); private near = new Map<number, Item[]>(); private far = new Map<number, Item[]>(); private horizon: Item[] = [];
  private m = new Matrix4(); private q = new Quaternion(); private p = new Vector3(); private s = new Vector3(); lodBias = 1; stats = { instances: 0, chunks: 0 };
  private bed!: Mesh; private beds = new Map<PhaseId, Material>(); private walls = new Map<number, Item[]>(); private lives = new Map<PhaseId, Wildlife>(); private tops = new Map<string, number>(); phase: PhaseId = 'laguna'; get wildlife(): Wildlife | undefined { return this.lives.get(this.phase); }
  constructor(geos: Map<string, BufferGeometry[]>, private t: Textures, private seed = 7) {
    const mat = propMaterial(t), big = propMaterial(t, 9), arch = propMaterial(t, 2.5), radius: Record<string, number> = { rock0: 0.8, rock1: 1, rock2: 0.7, reef: 1.8, mesa0: 3, mesa1: 4, mesa2: 2.6, arch: 4, portal: 2.4 };
    for (const [k, g] of geos) { const pool = new Pool([{ lods: g, material: k.startsWith('mesa') ? big : k === 'arch' ? arch : mat }], k.startsWith('rock') ? 220 : 60, radius[k]); this.pools.set(k, pool); this.group.add(...pool.meshes); }
    const plane = new PlaneGeometry(2, 1, 150, 190), pos = plane.getAttribute('position') as BufferAttribute; // denser near the camera
    for (let i = 0; i < pos.count; i++) { const u = pos.getX(i), v = pos.getY(i) + 0.5; pos.setXYZ(i, Math.sign(u) * (Math.abs(u) * 40 + Math.abs(u) ** 3 * 860), 0, 24 - v * 90 - v ** 3 * 1900); }
    plane.computeVertexNormals(); this.bed = new Mesh(plane, seabedMaterial(t)); this.bed.name = 'Fundo'; this.bed.receiveShadow = true; this.bed.frustumCulled = false; this.group.add(this.bed); this.beds.set('laguna', this.bed.material as Material);
    for (let i = 0; i < 26; i++) { const r = (n: number) => hash(seed, i, n, 77), side = i % 2 ? 1 : -1; this.horizon.push({ kind: `mesa${Math.floor(r(1) * 3)}`, at: (i / 26) * 9000, x: side * (650 + r(2) * 2600), y: -4, sx: 90 + r(3) * 110, sy: 130 + r(4) * 170, sz: 90 + r(5) * 100, yaw: r(6) * 6.28 }); }
  }

  /** Adds a river's props and animals the first time it is visited. */
  install(phase: RiverPhase, kit: Kit): void {
    if (this.lives.has(phase)) return; const leaf = foliageMaterial(kit.leaves), wood = propMaterial(this.t, 0.5, 0), stone = propMaterial(this.t, 0.5, 0.35), cliff = propMaterial(this.t, 7, 0.55), kinds = new Set([...kit.props.keys()].map((k) => k.replace(/_(wood|leaf)$/, '')));
    for (const k of kinds) { const [radius, cap] = FLORA[k], parts: Part[] = [], solid = kit.props.get(k), w = kit.props.get(`${k}_wood`), l = kit.props.get(`${k}_leaf`); if (solid) parts.push({ lods: solid, material: k.startsWith('paredao') ? cliff : /pedra|lajedo/.test(k) ? stone : wood, shadow: k === 'copa' ? 0 : k.startsWith('paredao') ? 3 : 2 }); if (w) parts.push({ lods: w, material: wood }); if (l) parts.push({ lods: l, material: leaf, shadow: /moita|capim/.test(k) ? 1 : 2 }); const p = new Pool(parts, cap, radius); this.pools.set(k, p); this.group.add(...p.meshes); }
    for (const k of ['pedra0', 'pedra1']) { const g = kit.props.get(k)?.[0]; if (g) { let top = 0; const a = g.getAttribute('position'); for (let i = 0; i < a.count; i++) if (Math.hypot(a.getX(i), a.getZ(i)) < 0.22) top = Math.max(top, a.getY(i)); this.tops.set(k, top); } }
    this.beds.set(phase, riverbedMaterial(this.t, phase)); const life = new Wildlife(kit, this.t, phase); life.group.visible = false; if (phase === 'sao-francisco') life.perch = (slot, side) => this.perch(slot, side); this.lives.set(phase, life); this.group.add(life.group);
  }
  setPhase(phase: PhaseId): void { this.phase = phase; this.near.clear(); this.far.clear(); this.walls.clear(); this.bed.material = this.beds.get(phase)!; for (const [k, l] of this.lives) l.group.visible = k === phase; }
  private perch(slot: number, side: number): { x: number; y: number; at: number } | null { const b = this.shoreRock(slot, side); return b ? { x: b.x, y: b.y + (this.tops.get(b.kind) ?? 0.8) * b.sy - 0.04, at: b.at } : null; }
  /** One sizeable boulder per side every 34 m, close to the water: the lizards' basking spot. */
  private shoreRock(slot: number, side: number): Item | null { if (slot < 1) return null; const r = (n: number) => hash(this.seed + 5, slot, side + 3, n), at = slot * 34 + r(1) * 20, R = RIVERS['sao-francisco'], s = 1.3 + r(2) * 1.5, x = halfWidth(R, side, at) - R.beach * beachAt(side, at) - 0.5 - r(3) * 2; return { kind: r(4) < 0.5 ? 'pedra0' : 'pedra1', at, x: side * x, y: -0.35, sx: s * 1.35, sy: s, sz: s * 1.35, yaw: r(5) * 6.28 }; }

  private bankChunk(c: number): Item[] { // planting: [kind, count, inland from, to, scale from, to]
    const forest = this.phase === 'amazonia', R = RIVERS[this.phase as RiverPhase], out: Item[] = [], plan: [string, number, number, number, number, number][] = forest
      ? [['sumauma', 1.5, 10, 20, 0.85, 1.15], ['arvore0', 7, 5, 17, 0.75, 1.25], ['arvore1', 7, 7, 20, 0.75, 1.2], ['acai', 6, 1.5, 9, 0.75, 1.15], ['moita', 24, 0.4, 9, 0.9, 1.9], ['capim', 22, -1.4, 1.4, 0.8, 1.5], ['vitoria', 1.6, -9, -4, 0.9, 1.4], ['toco', 0.7, -4, 0, 0.7, 1.1]]
      : [['juazeiro', 2.2, 3.5, 9, 0.75, 1.25], ['mandacaru', 4, 2, 10, 0.7, 1.25], ['xique', 5, 1.2, 9, 0.7, 1.3], ['caatinga', 9, 1.5, 11, 0.7, 1.4], ['capimseco', 18, 0.6, 9, 0.6, 1.3], ['pedra0', 4, -2, 9, 0.35, 1.3], ['pedra1', 4, -2, 9, 0.35, 1.5]];
    plan.forEach(([kind, n, d0, d1, s0, s1], k) => { for (const side of [-1, 1]) for (let i = 0; i < n; i++) {
      const r = (q: number) => hash(this.seed + 11 + k, c * 2 + (side > 0 ? 1 : 0), i, q); if (n - i < 1 && r(0) > n - i) continue; const at = (c + r(1)) * CHUNK, d = d0 + (d1 - d0) * r(2) ** (d0 > 0 ? 1.25 : 1), beach = beachAt(side, at), rock = kind.startsWith('pedra'); if (!forest && !rock && (beach < 0.55 || d > 1 + 10 * beach)) continue;
      const edge = halfWidth(R, side, at) - R.beach * beach, s = s0 + (s1 - s0) * r(3), y = kind === 'vitoria' ? 0.01 : groundHeight(R, d) - (rock ? 0.25 * s : kind === 'toco' ? 0.5 : 0.12); if (edge + d < 7.5) continue; out.push({ kind, at, x: side * (edge + d), y: Math.max(y, -1.4), sx: s * (rock ? 1.3 : 1), sy: s * (0.88 + r(4) * 0.24), sz: s * (rock ? 1.3 : 1), yaw: r(5) * 6.28 });
    } });
    if (!forest) for (const side of [-1, 1]) { for (let i = 0; i < 7; i++) { const r = (q: number) => hash(this.seed + 40, c * 2 + (side > 0 ? 1 : 0), i, q), at = (c + r(1)) * CHUNK, s = 0.9 + r(3) * 1.1; out.push({ kind: r(2) < 0.35 ? 'mandacaru' : r(2) < 0.75 ? 'caatinga' : 'juazeiro', at, x: side * (halfWidth(R, side, at) + 15 + r(4) * 7), y: 41.5, sx: s, sy: s, sz: s, yaw: r(5) * 6.28 }); } }
    return out;
  }
  /** Forest edge or canyon face: overlapping modules that follow both banks to the horizon. */
  private wallChunk(c: number): Item[] {
    const forest = this.phase === 'amazonia', R = RIVERS[this.phase as RiverPhase], out: Item[] = []; for (const side of [-1, 1]) { const r = (n: number) => hash(this.seed + 21, c, side + 2, n), at = (c + 0.5) * WALL, x = side * (halfWidth(R, side, at) + (forest ? 15 : 4.5)), s = forest ? 9.5 + r(1) * 3.5 : 10; out.push({ kind: forest ? 'copa' : `paredao${Math.floor(r(2) * 3)}`, at, x, y: forest ? 0.4 : -1, sx: s, sy: forest ? 9 + r(3) * 4 : 9.6 + r(3) * 1.6, sz: forest ? 10.6 : 9.4, yaw: side > 0 ? 0 : Math.PI }); if (forest) out.push({ kind: 'copa', at: at + 31, x: side * (halfWidth(R, side, at + 31) + 34), y: 3, sx: 13, sy: 13 + r(4) * 5, sz: 13, yaw: (side > 0 ? 0 : Math.PI) + (r(5) - 0.5) * 0.2 }); } return out;
  }
  private nearChunk(c: number): Item[] {
    const out: Item[] = [], r = (i: number, n: number) => hash(this.seed, c, i, n), n = 5 + Math.floor(r(0, 9) * 5);
    for (let i = 0; i < n; i++) {
      const side = r(i, 1) < 0.5 ? -1 : 1, d = 9.5 + r(i, 2) ** 1.7 * 85, big = 0.8 + r(i, 3) ** 2 * 4.2 * Math.min(1, d / 26), at = c * CHUNK + r(i, 4) * CHUNK;
      out.push({ kind: `rock${Math.floor(r(i, 5) * 3)}`, at, x: side * (d + big), y: -0.25 * big, sx: big * 1.3, sy: big * (0.9 + r(i, 6) * 0.8), sz: big * 1.3, yaw: r(i, 7) * 6.28 });
      if (r(i, 8) < 0.5) out.push({ kind: `rock${Math.floor(r(i, 10) * 3)}`, at: at + big * (r(i, 11) * 2 - 1) * 1.4, x: side * (d + big + big * (r(i, 12) * 2 - 1)), y: -0.1, sx: big * 0.5, sy: big * 0.42, sz: big * 0.5, yaw: r(i, 13) * 6.28 });
    }
    return out;
  }
  private farChunk(c: number): Item[] {
    const out: Item[] = [], r = (i: number, n: number) => hash(this.seed + 1, c, i, n);
    for (let i = 0; i < 5; i++) { const side = i % 2 ? 1 : -1, s = 16 + r(i, 1) ** 1.5 * 46; out.push({ kind: `mesa${Math.floor(r(i, 2) * 3)}`, at: (c + r(i, 3)) * FAR_CHUNK, x: side * (70 + s * 3.4 + r(i, 4) * 430), y: -s * 0.05, sx: s, sy: s * (1.35 + r(i, 5) * 1.1), sz: s, yaw: r(i, 6) * 6.28 }); }
    if (c > 0 && r(9, 1) < 0.75) out.push({ kind: 'arch', at: (c + 0.35 + r(9, 2) * 0.4) * FAR_CHUNK, x: 0, y: -0.4, sx: 8.5, sy: 8, sz: 8.5, yaw: (r(9, 3) - 0.5) * 0.3 });
    return out;
  }
  private put(i: Item, z: number, bias = 1): void {
    this.q.setFromAxisAngle(UP, i.yaw); this.m.compose(this.p.set(i.x, i.y, z), this.q, this.s.set(i.sx, i.sy, i.sz)); this.pools.get(i.kind)!.add(this.m, Math.hypot(i.x, z), Math.max(i.sx, i.sy), this.lodBias * bias); this.stats.instances++;
  }
  private stream(cache: Map<number, Item[]>, size: number, position: number, ahead: number, make: (c: number) => Item[], behind: number, first = 0): void {
    const a = Math.floor((position - behind) / size), b = Math.floor((position + ahead) / size); for (const k of cache.keys()) if (k < a || k > b) cache.delete(k);
    for (let c = a; c <= b; c++) { let list = cache.get(c); if (!list) cache.set(c, (list = c < first ? [] : make(c))); for (const i of list) this.put(i, position - i.at); }
  }
  update(track: Track, position: number, factor: number, time: number, visual = 10): void {
    this.stats.instances = 0; for (const p of this.pools.values()) p.begin(); const life = this.wildlife; life?.begin();
    if (this.phase !== 'laguna') {
      this.stream(this.near, CHUNK, position, 620, (c) => this.bankChunk(c), 24); this.stream(this.walls, WALL, position, 3000, (c) => this.wallChunk(c), 70, -2);
      if (this.phase === 'sao-francisco') for (let k = Math.max(1, Math.floor((position - 20) / 34)); k * 34 < position + 420; k++) for (const side of [-1, 1]) { const b = this.shoreRock(k, side); if (b) this.put(b, position - b.at); }
      life?.update(position, visual, time);
    } else { this.stream(this.near, CHUNK, position, 720, (c) => this.nearChunk(c), 14); this.stream(this.far, FAR_CHUNK, position, 3500, (c) => this.farChunk(c), 60);
    for (const h of this.horizon) { const z = 2500 - ((((h.at - position * 0.35) % 9000) + 9000) % 9000); this.put({ ...h, y: h.y - Math.max(0, -z - 5200) * 0.03 }, z); } }
    for (const row of track.rows) this.row(row, position, factor, time);
    for (const p of this.pools.values()) p.end(); life?.end(); this.stats.chunks = this.near.size + this.far.size;
  }
  /** What a row looks like in the current river. */
  looks(row: Row): string { const r = (n: number) => hash(this.seed + 2, row.index, n), i = row.blocked.indexOf(true); return row.kind !== 'rocks' ? row.kind : this.phase === 'amazonia' ? (r(i + 11) < 0.5 ? 'jacare' : 'toco') : this.phase === 'sao-francisco' ? (r(i + 11) < 0.4 ? 'barca' : 'pedra') : 'rocks'; }
  private row(row: Row, position: number, factor: number, time: number): void {
    const z = position - row.at, grow = 1 + Math.max(0, factor - 0.4) * 1.5, r = (n: number) => hash(this.seed + 2, row.index, n); if (z > 12 || row.broken) return;
    if (row.kind === 'portal') { this.put({ kind: 'portal', at: 0, x: (row.lane - 1) * LANE, y: 1.75 + Math.sin(time * 2 + row.index) * 0.08, sx: 0.92, sy: 0.92, sz: 0.92 * grow, yaw: 0 }, z, 2 * grow); return; }
    if (this.phase === 'amazonia') {
      if (row.kind === 'reef') { this.wildlife?.sucuri(z, r(1) < 0.5); return; }
      row.blocked.forEach((b, i) => { if (!b) return; if (r(i + 11) < 0.5 && factor < 0.8) this.wildlife?.jacare(i - 1, z); else this.put({ kind: 'toco', at: 0, x: (i - 1) * LANE, y: -0.12, sx: 1, sy: 0.95 * grow, sz: 1, yaw: r(i + 2) * 6.28 }, z, 2 * grow); }); return;
    }
    if (this.phase === 'sao-francisco') {
      row.blocked.forEach((b, i) => { if (!b) return; const x = (i - 1) * LANE; if (row.kind === 'reef') this.put({ kind: 'lajedo', at: 0, x, y: -0.05, sx: 1.12, sy: 1.05, sz: 1.1, yaw: r(i) < 0.5 ? 0 : Math.PI }, z, 2 * grow); else if (r(i + 11) < 0.4) this.put({ kind: 'barca', at: 0, x, y: 0.02 + Math.sin(time * 1.4 + row.index) * 0.04, sx: 1.15, sy: 1.15, sz: 1.15, yaw: (r(i + 3) - 0.5) * 0.2 }, z, 2 * grow); else this.put({ kind: `pedra${Math.floor(r(i + 4) * 2)}`, at: 0, x: x + (r(i + 7) - 0.5) * 0.4, y: -0.2, sx: 1.55, sy: (1.9 + r(i + 1) * 0.6) * grow, sz: 1.55, yaw: r(i + 2) * 6.28 }, z, 2 * grow); }); return;
    }
    row.blocked.forEach((b, i) => { if (!b) return; const x = (i - 1) * LANE; if (row.kind === 'reef') this.put({ kind: 'reef', at: 0, x, y: -0.05, sx: 1.12, sy: 1.05, sz: 1.1, yaw: r(i) < 0.5 ? 0 : Math.PI }, z, 2 * grow); else this.put({ kind: `rock${Math.floor(r(i + 4) * 2)}`, at: 0, x: x + (r(i + 7) - 0.5) * 0.4, y: -0.2, sx: 1.7, sy: (1.7 + r(i + 1) * 0.7) * grow, sz: 1.7, yaw: r(i + 2) * 6.28 }, z, 2 * grow); });
  }
}
