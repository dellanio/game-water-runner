import { BufferAttribute, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3, type BufferGeometry, type Material } from 'three/webgpu';
import type { Kit } from '../render/assets.ts';
import { SCANNED, bubbleMaterial, foliageMaterial, goldMaterial, mountainMaterial, propMaterial, riverbedMaterial, scannedMaterial, targetMaterial, type PropOptions, type Textures } from '../render/materials.ts';
import type { PhaseId } from '../sim/phases.ts';
import { hash } from '../sim/rng.ts';
import { RIVERS, beachAt, groundHeight, halfWidth, hill } from './river.ts';
import { SERRA, createSerra } from './serra.ts';
import { Wildlife } from './wildlife.ts';
import { EDGE, moverX, slotX, type Coin, type Row } from '../sim/track.ts';
import type { Game } from '../sim/game.ts';
import { gear } from './gear.ts';
import { LAYER_BEAUTY } from '../render/water.ts';

const UP = new Vector3(0, 1, 0), CHUNK = 120, WALL = 62;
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
/** [LOD radius, capacity, draw distance]: a kind drops a level of detail at 12 and 40 radii. */
const FLORA: Record<string, [number, number, number?]> = { sumauma: [6, 40], arvore0: [3.2, 260], arvore1: [3.2, 260], acai: [2.6, 160], moita: [1.5, 760, 330], capim: [1.2, 620, 260], vitoria: [1.6, 60], copa: [1, 150], toco: [1.2, 100], penhasco0: [2.4, 120], penhasco1: [2.4, 120], lajedo: [1.8, 90], barca: [2, 60], mandacaru: [1.8, 200, 900], xique: [1.3, 140], juazeiro: [2.4, 140, 1000], caatinga: [1.4, 420, 800], capimseco: [1.1, 420, 260], pinheiro: [2.4, 160], pinheiro2: [1.9, 200], araucaria: [3, 90], bosque0: [8, 130], bosque1: [8, 130], salgueiro: [2.4, 90], taboa: [1.4, 760, 300], relva: [1.1, 1100, 210] };
/** What each solid is made of: which scan, and how much of the sculpted paint survives over it. */
const STUFF: Record<string, PropOptions> = {
  rock: { scan: 'rock', top: 'moss', cover: 0.56, paint: 0.12 }, bark: { scan: 'bark', paint: 0.35, repeats: 512 }, toco: { scan: 'bark', top: 'moss', cover: 0.5, paint: 0.3, repeats: 512 }, painted: { scan: 'bark', paint: 1, bump: 0.45, repeats: 640 },
  stone: { scan: 'sandstone', band: 0.5, strata: 0.35, paint: 0.55 }, forest: { scan: 'moss', paint: 0.85, repeats: 128, bump: 1.6, matte: true }, gear: { scan: 'bark', paint: 0.55, repeats: 512 },
};
const stuffOf = (k: string): string => (k === 'lajedo' ? 'stone' : k === 'toco' ? 'toco' : k === 'copa' ? 'forest' : /mandacaru|xique|barca|vitoria/.test(k) ? 'painted' : 'bark');
type Plan = [kind: string, count: number, from: number, to: number, small: number, large: number][];
/** Planting per 120 m of bank and side: distance inland in metres, then scale range. */
const PLANTS: Record<PhaseId, Plan> = {
  laguna: [['pinheiro', 7, 9, 58, 0.7, 1.3], ['pinheiro2', 9, 6, 50, 0.6, 1.35], ['araucaria', 3, 10, 48, 0.75, 1.15], ['salgueiro', 3, 2.5, 12, 0.7, 1.25], ['taboa', 44, -2.6, 0.5, 0.75, 1.3], ['relva', 110, 0.1, 18, 0.8, 1.9], ['rock0', 7, -3.2, 9, 0.35, 1.7], ['rock1', 5, -4, 10, 0.35, 1.6], ['rock2', 9, -2.5, 6, 0.25, 1.1]],
  amazonia: [['sumauma', 1.5, 10, 20, 0.85, 1.15], ['arvore0', 11, 5, 19, 0.75, 1.25], ['arvore1', 10, 7, 22, 0.75, 1.2], ['acai', 6, 1.5, 9, 0.75, 1.15], ['moita', 34, 0.4, 9, 0.9, 1.9], ['moita', 22, 8, 17, 2, 3.8], ['capim', 40, -1.4, 1.4, 0.8, 1.5], ['vitoria', 1.6, -9, -4, 0.9, 1.4], ['toco', 0.7, -4, 0, 0.7, 1.1]],
  'sao-francisco': [['juazeiro', 2.2, 3.5, 9, 0.75, 1.25], ['mandacaru', 4, 2, 10, 0.7, 1.25], ['xique', 5, 1.2, 9, 0.7, 1.3], ['caatinga', 9, 1.5, 11, 0.7, 1.4], ['capimseco', 30, 0.6, 9, 0.6, 1.3], ['pedra0', 5, -2, 10, 0.3, 1.5], ['pedra1', 5, -2, 10, 0.3, 1.7]],
};

export class World {
  readonly group = new Group(); private pools = new Map<string, Pool>(); private near = new Map<number, Item[]>(); private stuff = new Map<string, Material>(); private serra: Mesh;
  private m = new Matrix4(); private q = new Quaternion(); private p = new Vector3(); private s = new Vector3(); lodBias = 1; stats = { instances: 0, chunks: 0 };
  private bed!: Mesh; private beds = new Map<PhaseId, Material>(); private walls = new Map<number, Item[]>(); private lives = new Map<PhaseId, Wildlife>(); private tops = new Map<string, number>(); /** Highest point of a cliff scan per slice of its length. */ private rims = new Map<string, [number, number, number][]>(); phase: PhaseId = 'laguna'; get wildlife(): Wildlife | undefined { return this.lives.get(this.phase); }
  constructor(private geos: Map<string, BufferGeometry[]>, private t: Textures, private seed = 7) {
    const rock = this.solid('rock'), radius: Record<string, number> = { rock0: 0.8, rock1: 1, rock2: 0.7, reef: 1.8, portal: 2.4, pedra0: 1.4, pedra1: 1.4, tora: 1.6 };
    for (const [k, g] of geos) { const scan = SCANNED[k as keyof typeof SCANNED], pool = new Pool([{ lods: g, material: scan ? scannedMaterial(t, t.scanned, scan) : rock }], /^(rock|pedra)/.test(k) ? 300 : 90, radius[k]); this.pools.set(k, pool); this.group.add(...pool.meshes); }
    const what: Record<string, string> = { tronco0: 'toco', tronco1: 'bark', rampa: 'gear' }, gold = goldMaterial();
    for (const [k, lods] of gear()) { const glass = k === 'bolha' || k === 'alvo', pool = new Pool([{ lods, material: k === 'bolha' ? bubbleMaterial(t) : k === 'alvo' ? targetMaterial() : k === 'gota' || k === 'seta' ? gold : this.solid(what[k] ?? 'painted'), shadow: glass || k === 'seta' ? 0 : 2 }], k === 'gota' ? 120 : 24, 1); if (glass) for (const m of pool.meshes) { m.layers.set(LAYER_BEAUTY); m.renderOrder = k === 'alvo' ? 12 : 27; m.receiveShadow = false; } this.pools.set(k, pool); this.group.add(...pool.meshes); }
    const plane = new PlaneGeometry(2, 1, 150, 190), pos = plane.getAttribute('position') as BufferAttribute; // denser near the camera
    for (let i = 0; i < pos.count; i++) { const u = pos.getX(i), v = pos.getY(i) + 0.5; pos.setXYZ(i, Math.sign(u) * (Math.abs(u) * 40 + Math.abs(u) ** 3 * 860), 0, 24 - v * 90 - v ** 3 * 1900); }
    plane.computeVertexNormals(); this.bed = new Mesh(plane); this.bed.name = 'Fundo'; this.bed.receiveShadow = true; this.bed.frustumCulled = false; this.group.add(this.bed); this.serra = createSerra(mountainMaterial(t)); this.group.add(this.serra);
  }

  private solid(k: string): Material { let m = this.stuff.get(k); if (!m) { m = propMaterial(this.t, STUFF[k]); this.stuff.set(k, m); } return m; }
  /** Adds a river's props and animals the first time it is visited. */
  install(phase: PhaseId, kit: Kit): void {
    if (this.lives.has(phase)) return; let wall: Material | undefined; const leaf = foliageMaterial(kit.leaves, this.t.masks), kinds = new Set([...kit.props.keys()].map((k) => k.replace(/_(wood|leaf)$/, '')));
    for (const k of kinds) { const [radius, cap] = FLORA[k], parts: Part[] = [], body = kit.props.get(k), w = kit.props.get(`${k}_wood`), l = kit.props.get(`${k}_leaf`); if (body) parts.push({ lods: body, material: k.startsWith('penhasco') ? (wall ??= scannedMaterial(this.t, kit.wall!, { wall: true, tint: [2.5, 2.05, 1.7] })) : this.solid(stuffOf(k)), shadow: k === 'copa' ? 0 : k.startsWith('penhasco') ? 3 : 2 }); if (w) parts.push({ lods: w, material: this.solid('bark'), shadow: k.startsWith('bosque') ? 0 : 2 }); if (l) parts.push({ lods: l, material: leaf, shadow: /moita|capim|relva|taboa|samambaia/.test(k) ? 1 : 2 }); const p = new Pool(parts, cap, radius); this.pools.set(k, p); this.group.add(...p.meshes); }
    for (const k of ['pedra0', 'pedra1']) { const g = this.geos.get(k)?.[0]; if (g && !this.tops.has(k)) { let top = 0; const a = g.getAttribute('position'); for (let i = 0; i < a.count; i++) if (Math.hypot(a.getX(i), a.getZ(i)) < 0.22) top = Math.max(top, a.getY(i)); this.tops.set(k, top); } }
    for (const k of ['penhasco0', 'penhasco1']) { const g = kit.props.get(k)?.[1]; if (!g) continue; const a = g.getAttribute('position'), rim: [number, number, number][] = Array.from({ length: 14 }, () => [0, -1, 0]); for (let i = 0; i < a.count; i++) { const b = Math.floor((a.getX(i) + 8.4) / 1.2); if (rim[b] && a.getY(i) > rim[b][1]) rim[b] = [a.getX(i), a.getY(i), a.getZ(i)]; } this.rims.set(k, rim); }
    this.beds.set(phase, riverbedMaterial(this.t, phase)); const life = new Wildlife(kit, this.t, phase); life.group.visible = false; if (phase === 'sao-francisco') life.perch = (slot, side) => this.perch(slot, side); this.lives.set(phase, life); this.group.add(life.group);
  }
  setPhase(phase: PhaseId): void { this.phase = phase; this.near.clear(); this.walls.clear(); this.bed.material = this.beds.get(phase)!; for (const [k, l] of this.lives) l.group.visible = k === phase; const [h, turn] = SERRA[phase]; this.serra.scale.set(1, h, 1); this.serra.rotation.y = turn; }
  private perch(slot: number, side: number): { x: number; y: number; at: number } | null { const b = this.shoreRock(slot, side); return b ? { x: b.x, y: b.y + (this.tops.get(b.kind) ?? 0.8) * b.sy - 0.04, at: b.at } : null; }
  /** One sizeable boulder per side every 34 m, close to the water: the lizards' basking spot. */
  private shoreRock(slot: number, side: number): Item | null { if (slot < 1) return null; const r = (n: number) => hash(this.seed + 5, slot, side + 3, n), at = slot * 34 + r(1) * 20, R = RIVERS['sao-francisco'], s = 0.9 + r(2) * 1.1, x = Math.max(EDGE + 2, halfWidth(R, side, at) - R.beach * beachAt(side, at) - 0.5 - r(3) * 2); return { kind: r(4) < 0.5 ? 'pedra0' : 'pedra1', at, x: side * x, y: -0.35, sx: s, sy: s, sz: s, yaw: r(5) * 6.28 }; }

  private bankChunk(c: number): Item[] { // planting: [kind, count, inland from, to, scale from, to]
    const id = this.phase, canyon = id === 'sao-francisco', R = RIVERS[id], out: Item[] = [];
    PLANTS[id].forEach(([kind, n, d0, d1, s0, s1], k) => { for (const side of [-1, 1]) for (let i = 0; i < n; i++) {
      const r = (q: number) => hash(this.seed + 11 + k, c * 2 + (side > 0 ? 1 : 0), i, q); if (n - i < 1 && r(0) > n - i) continue; const reed = kind === 'taboa', rock = /pedra|rock/.test(kind); let at = (c + r(1)) * CHUNK; if (reed) at = (c + (Math.floor(r(1) * 4) + 0.5) / 4 + (r(6) - 0.5) * 0.2) * CHUNK; // reeds grow in stands
      const d = d0 + (d1 - d0) * r(2) ** (d0 > 0 ? 1.25 : 1), beach = beachAt(side, at); if (canyon && !rock && (beach < 0.55 || d > 1 + 10 * beach)) continue;
      const edge = halfWidth(R, side, at) - R.beach * beach, s = s0 + (s1 - s0) * r(3), x = side * (edge + d), y = kind === 'vitoria' ? 0.01 : groundHeight(R, d) + hill(R, side, at, x) - (rock ? 0.25 * s : kind === 'toco' ? 0.5 : 0.12); if (edge + d < EDGE + 2) continue; out.push({ kind, at, x, y: Math.max(y, reed ? -0.55 : -1.4), sx: s * (kind.startsWith('rock') ? 1.3 : 1), sy: s * (0.88 + r(4) * 0.24), sz: s * (kind.startsWith('rock') ? 1.3 : 1), yaw: r(5) * 6.28 });
    } });
    return out;
  }
  /** Forest edge or canyon face: overlapping modules that follow both banks to the horizon. */
  private wallChunk(c: number): Item[] {
    const forest = this.phase === 'amazonia', R = RIVERS[this.phase], out: Item[] = [];
    if (this.phase === 'laguna') { // broken conifer edge climbing the slopes, with meadows between the stands
      for (const side of [-1, 1]) for (let row = 0; row < 3; row++) { const r = (n: number) => hash(this.seed + 23, c, side + 2 + row * 5, n); if (r(1) < 0.24 - row * 0.06) continue; const at = (c + 0.5 + (r(2) - 0.5) * 0.4) * WALL, x = halfWidth(R, side, at) + 20 + row * 44 + r(3) * 12, s = 0.85 + r(4) * 0.4; out.push({ kind: `bosque${Math.floor(r(5) * 2)}`, at, x: side * x, y: groundHeight(R, 20) + hill(R, side, at, x) - 0.4, sx: s, sy: s * (0.9 + r(6) * 0.3), sz: s, yaw: side > 0 ? 0 : Math.PI }); } return out;
    }
    for (const side of [-1, 1]) {
      const r = (n: number) => hash(this.seed + 21, c, side + 2, n), at = (c + 0.5) * WALL;
      if (forest) { const s = 9.5 + r(1) * 3.5; out.push({ kind: 'copa', at, x: side * (halfWidth(R, side, at) + 21), y: 0.4, sx: s, sy: 9 + r(3) * 4, sz: 10.6, yaw: side > 0 ? 0 : Math.PI }, { kind: 'copa', at: at + 31, x: side * (halfWidth(R, side, at + 31) + 34), y: 3, sx: 13, sy: 13 + r(4) * 5, sz: 13, yaw: (side > 0 ? 0 : Math.PI) + (r(5) - 0.5) * 0.2 }); continue; }
      // two overlapping storeys of the same scanned cliff and its mirror image; each one turns with the bank
      for (const [tier, a, back, y, s] of [[0, at + (r(1) - 0.5) * 14, 12.5, -0.9, 3.9 + r(2) * 0.6], [1, at + 31 + (r(3) - 0.5) * 16, 21 + r(4) * 4, 13 + r(5) * 3, 4.2 + r(6) * 0.8]] as const) {
        const bend = (halfWidth(R, side, a + 12) - halfWidth(R, side, a - 12)) / 24, kind = `penhasco${(c + tier + (side > 0 ? 1 : 0)) & 1}`, wall: Item = { kind, at: a, x: side * (halfWidth(R, side, a) + back), y, sx: s * (1 + r(7 + tier) * 0.12), sy: s * (0.96 + r(9 + tier) * 0.2), sz: s, yaw: Math.atan2(-side, -bend) + (r(11 + tier) - 0.5) * 0.12 }; out.push(wall);
        const rim = this.rims.get(kind)!, cos = Math.cos(wall.yaw), sin = Math.sin(wall.yaw); // shrubs hold on to the rim and hide the joint between storeys
        for (let i = 0; i < (tier ? 9 : 7); i++) { const q = (n: number) => hash(this.seed + 40 + tier, c * 2 + (side > 0 ? 1 : 0), i, n), [lx, ly, lz] = rim[Math.floor(q(1) * rim.length)], X = lx * wall.sx, Z = lz * wall.sz - q(2) * 3, k = q(3), size = 0.8 + q(4) * 1.1; out.push({ kind: k < 0.22 ? 'mandacaru' : k < 0.75 ? 'caatinga' : 'juazeiro', at: a - (Z * cos - X * sin), x: wall.x + X * cos + Z * sin, y: y + ly * wall.sy - 0.35, sx: size, sy: size, sz: size, yaw: q(5) * 6.28 }); }
      }
    } return out;
  }
  private put(i: Item, z: number, bias = 1): void {
    this.q.setFromAxisAngle(UP, i.yaw); this.m.compose(this.p.set(i.x, i.y, z), this.q, this.s.set(i.sx, i.sy, i.sz)); const d = Math.hypot(i.x, z); if (d > (FLORA[i.kind]?.[2] ?? 1e9) * this.lodBias) return; this.pools.get(i.kind)!.add(this.m, d, Math.max(i.sx, i.sy), this.lodBias * bias); this.stats.instances++;
  }
  private stream(cache: Map<number, Item[]>, size: number, position: number, ahead: number, make: (c: number) => Item[], behind: number, first = 0): void {
    const a = Math.floor((position - behind) / size), b = Math.floor((position + ahead) / size); for (const k of cache.keys()) if (k < a || k > b) cache.delete(k);
    for (let c = a; c <= b; c++) { let list = cache.get(c); if (!list) cache.set(c, (list = c < first ? [] : make(c))); for (const i of list) this.put(i, position - i.at); }
  }
  update(game: Game, time: number): void {
    const { position, factor, visual, track } = game; this.stats.instances = 0; for (const p of this.pools.values()) p.begin(); const life = this.wildlife; life?.begin();
    this.stream(this.near, CHUNK, position, 620, (c) => this.bankChunk(c), 24); this.stream(this.walls, WALL, position, 3000, (c) => this.wallChunk(c), 70, -2);
    if (this.phase === 'sao-francisco') for (let k = Math.max(1, Math.floor((position - 20) / 34)); k * 34 < position + 420; k++) for (const side of [-1, 1]) { const b = this.shoreRock(k, side); if (b) this.put(b, position - b.at); }
    life?.update(position, visual, time); this.over = 0;
    for (const row of track.rows) this.row(row, position, factor, time, visual); for (const c of track.coins) this.coin(c, game, time);
    if (game.power.escudo > 0) this.put({ kind: 'bolha', at: 0, x: game.x, y: game.y + (game.sliding > 0 ? 0.55 : 0.92), sx: 1.45, sy: game.sliding > 0 ? 1.3 : 1.95, sz: 1.45, yaw: 0 }, 0);
    for (const p of this.pools.values()) p.end(); life?.end(); this.stats.chunks = this.near.size + this.walls.size;
  }
  private coin(c: Coin, game: Game, time: number): void {
    const gap = c.at - game.position, k = c.taken ? Math.min(1, (c.gone ?? 0) / 0.2) : game.power.ima > 0 ? Math.max(0, 1 - gap / (game.visual * 0.4 + 2)) ** 1.5 : 0; if (gap < -3 && !c.taken || k >= 1) return;
    const s = (c.power ? 1.15 : 1) * (c.taken ? 1 - k : 1), x = c.x + (game.x - c.x) * k, y = c.y + Math.sin(time * 3 + c.at) * 0.06 + (game.y + 0.9 - c.y) * k, z = c.taken ? -gap * (1 - k) : -gap, i: Item = { kind: c.power ?? 'gota', at: 0, x, y, sx: s, sy: s, sz: s, yaw: c.power ? Math.sin(time * 2) * 0.6 : 0 }; this.put(i, z, 3); if (c.power) this.put({ ...i, kind: 'bolha' }, z, 3);
  }
  /** What a row looks like in the current river. */
  looks(row: Row): string { const r = (n: number) => hash(this.seed + 2, row.index, n), i = row.blocked.indexOf(true); if (row.kind === 'low') return { laguna: 'tronco', amazonia: 'cipos', 'sao-francisco': 'pinguela' }[this.phase]; if (row.kind === 'mover') return { laguna: 'tora', amazonia: 'jacare', 'sao-francisco': 'barca' }[this.phase] + 'cruza'; return row.kind !== 'rocks' ? row.kind : this.phase === 'amazonia' ? (r(i + 11) < 0.5 ? 'jacare' : 'toco') : this.phase === 'sao-francisco' ? (r(i + 11) < 0.4 ? 'barca' : 'pedra') : 'rocks'; }
  /** 0 to 1 while something spans the river close to the camera: it rises to look over it. */ over = 0; /** A boulder hits the water: x, track position. */ onImpact: (x: number, at: number) => void = () => undefined; private landed = new WeakSet<Row>();
  private row(row: Row, position: number, factor: number, time: number, visual: number): void {
    const z = position - row.at, grow = 1 + Math.max(0, factor - 0.4) * 1.5, r = (n: number) => hash(this.seed + 2, row.index, n); if (z > 12 || row.broken) return;
    if (row.kind === 'portal') { this.put({ kind: 'portal', at: 0, x: slotX(row.lane), y: 1.75 + Math.sin(time * 2 + row.index) * 0.08, sx: 0.92, sy: 0.92, sz: 0.92 * grow, yaw: 0 }, z, 2 * grow); return; }
    const X = slotX(row.lane), amazon = this.phase === 'amazonia', canyon = this.phase === 'sao-francisco', at = (kind: string, x: number, y: number, s: number, yaw = 0, dz = 0, sy = s) => this.put({ kind, at: 0, x, y, sx: s, sy, sz: s, yaw }, z + dz, 2 * grow);
    if (row.kind === 'low') {
      const S = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); }; this.over = Math.max(this.over, S(-0.5 * visual - 3, -1, z) * (1 - S(7, 7.5 + 0.4 * visual, z)));
      at(canyon ? 'pinguela' : amazon ? 'tronco0' : 'tronco1', 0, 0, 1, r(1) < 0.5 || canyon ? 0 : Math.PI); if (amazon) { at('cipo', 0, 0, 1, r(1) < 0.5 ? 0 : Math.PI); for (let i = 0; i < 7; i++) at('moita', -9 + i * 3 + r(30 + i), 1.95, 0.24 + r(40 + i) * 0.2, r(50 + i) * 6); }
      for (const s of [-1, 1]) if (!canyon) at(amazon ? 'toco' : 'rock1', s * 10.4, amazon ? -0.15 : -0.3, amazon ? 1 : 2.3, r(20 + s) * 6.28); return;
    }
    if (row.kind === 'mover') { const d = row.dir ?? 1; row.blocked.forEach((b, i) => { if (!b) return; const x = moverX(row, i, -z), bob = Math.sin(time * 1.6 + row.index + i) * 0.04; if (amazon) this.wildlife?.take('jacare', x, 0.06, z, 1.12, d * 0.75); else if (canyon) at('barca', x, 0.02 + bob, 0.95, d * 0.8); else at('tora', x, 0.16 + bob, 1.6, Math.PI / 2 - d * 0.75); }); return; }
    if (row.kind === 'ramp') { at('rampa', X, 0, 1); at('seta', X, 2 + Math.sin(time * 4) * 0.12, 1, 0, -1.6); return; }
    if (row.kind === 'fall') {
      const land = Math.max(3, visual * 0.55), t = (-z - land) / Math.max(visual, 4), y = t > 0 ? 6.5 * t * t : 0; if (t <= 0 && z < 0 && !this.landed.has(row)) { this.landed.add(row); row.blocked.forEach((b, i) => { if (b) this.onImpact(slotX(i), row.at); }); }
      row.blocked.forEach((b, i) => { if (!b) return; const x = slotX(i); if (t > 0 && t < 3) at('alvo', x, 0.07, 1.35 + Math.min(t, 1) * 0.5); if (t < 2.2) this.put({ kind: `pedra${Math.floor(r(i + 4) * 2)}`, at: 0, x, y: y - 0.2, sx: 1.15, sy: 1.25 * grow, sz: 1.15, yaw: r(i + 2) * 6.28 + Math.max(0, t) * 3 }, z, 2 * grow); }); return;
    }
    if (this.phase === 'amazonia') {
      if (row.kind === 'reef') { this.wildlife?.sucuri(z, r(1) < 0.5); return; }
      row.blocked.forEach((b, i) => { if (!b) return; if (r(i + 11) < 0.5 && factor < 0.8) this.wildlife?.jacare(slotX(i), z, (r(i + 3) < 0.5 ? -1 : 1) * (0.4 + r(i + 5) * 0.35)); else this.put({ kind: 'toco', at: 0, x: slotX(i), y: -0.12, sx: 1, sy: 0.95 * grow, sz: 1, yaw: r(i + 2) * 6.28 }, z, 2 * grow); }); return;
    }
    if (this.phase === 'sao-francisco') {
      row.blocked.forEach((b, i) => { if (!b) return; const x = slotX(i); if (row.kind === 'reef') this.put({ kind: 'lajedo', at: 0, x, y: -0.05, sx: 1.12, sy: 1.05, sz: 1.1, yaw: r(i) < 0.5 ? 0 : Math.PI }, z, 2 * grow); else if (r(i + 11) < 0.4) this.put({ kind: 'barca', at: 0, x, y: 0.02 + Math.sin(time * 1.4 + row.index) * 0.04, sx: 1.15, sy: 1.15, sz: 1.15, yaw: (r(i + 3) < 0.5 ? -1 : 1) * (0.3 + r(i + 5) * 0.3) }, z, 2 * grow); else this.put({ kind: `pedra${Math.floor(r(i + 4) * 2)}`, at: 0, x: x + (r(i + 7) - 0.5) * 0.4, y: -0.2, sx: 1.12, sy: (1.3 + r(i + 1) * 0.4) * grow, sz: 1.12, yaw: r(i + 2) * 6.28 }, z, 2 * grow); }); return;
    }
    row.blocked.forEach((b, i) => { if (!b) return; const x = slotX(i); if (row.kind === 'reef') this.put({ kind: 'reef', at: 0, x, y: -0.05, sx: 1.12, sy: 1.05, sz: 1.1, yaw: r(i) < 0.5 ? 0 : Math.PI }, z, 2 * grow); else this.put({ kind: `rock${Math.floor(r(i + 4) * 2)}`, at: 0, x: x + (r(i + 7) - 0.5) * 0.4, y: -0.2, sx: 1.7, sy: (1.7 + r(i + 1) * 0.7) * grow, sz: 1.7, yaw: r(i + 2) * 6.28 }, z, 2 * grow); });
  }
}
