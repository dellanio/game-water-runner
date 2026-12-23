import { BufferAttribute, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3, type BufferGeometry, type Material } from 'three/webgpu';
import { propMaterial, seabedMaterial, type Textures } from '../render/materials.ts';
import { hash } from '../sim/rng.ts';
import { LANE, type Row, type Track } from '../sim/track.ts';

const UP = new Vector3(0, 1, 0), CHUNK = 120, FAR_CHUNK = 700;
interface Item { kind: string; at: number; x: number; y: number; sx: number; sy: number; sz: number; yaw: number }

/** One InstancedMesh per (kind, LOD); matrices are rebuilt each frame relative to the runner. */
class Pool {
  readonly lods: InstancedMesh[]; private n = [0, 0, 0];
  constructor(geos: BufferGeometry[], material: Material, private cap: number, private radius: number) {
    this.lods = geos.map((g, i) => { const m = new InstancedMesh(g, material, cap); m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; m.castShadow = i < 2; m.receiveShadow = true; m.count = 0; return m; });
  }
  begin(): void { this.n.fill(0); }
  add(m: Matrix4, distance: number, scale: number, bias: number): void { const s = distance / (this.radius * scale * bias), l = s < 12 ? 0 : s < 40 ? 1 : 2; if (this.n[l] < this.cap) this.lods[l].setMatrixAt(this.n[l]++, m); }
  end(): void { this.lods.forEach((m, i) => { m.count = this.n[i]; m.visible = this.n[i] > 0; m.instanceMatrix.needsUpdate = true; }); }
}

export class World {
  readonly group = new Group(); private pools = new Map<string, Pool>(); private near = new Map<number, Item[]>(); private far = new Map<number, Item[]>(); private horizon: Item[] = [];
  private m = new Matrix4(); private q = new Quaternion(); private p = new Vector3(); private s = new Vector3(); lodBias = 1; stats = { instances: 0, chunks: 0 };
  constructor(geos: Map<string, BufferGeometry[]>, t: Textures, private seed = 7) {
    const mat = propMaterial(t), big = propMaterial(t, 9), arch = propMaterial(t, 2.5), radius: Record<string, number> = { rock0: 0.8, rock1: 1, rock2: 0.7, reef: 1.8, mesa0: 3, mesa1: 4, mesa2: 2.6, arch: 4, portal: 2.4 };
    for (const [k, g] of geos) { const pool = new Pool(g, k.startsWith('mesa') ? big : k === 'arch' ? arch : mat, k.startsWith('rock') ? 220 : 60, radius[k]); this.pools.set(k, pool); this.group.add(...pool.lods); }
    const plane = new PlaneGeometry(2, 1, 150, 190), pos = plane.getAttribute('position') as BufferAttribute; // denser near the camera
    for (let i = 0; i < pos.count; i++) { const u = pos.getX(i), v = pos.getY(i) + 0.5; pos.setXYZ(i, Math.sign(u) * (Math.abs(u) * 40 + Math.abs(u) ** 3 * 860), 0, 24 - v * 90 - v ** 3 * 1900); }
    plane.computeVertexNormals(); const bed = new Mesh(plane, seabedMaterial(t)); bed.name = 'Fundo'; bed.receiveShadow = true; bed.frustumCulled = false; this.group.add(bed);
    for (let i = 0; i < 26; i++) { const r = (n: number) => hash(seed, i, n, 77), side = i % 2 ? 1 : -1; this.horizon.push({ kind: `mesa${Math.floor(r(1) * 3)}`, at: (i / 26) * 9000, x: side * (650 + r(2) * 2600), y: -4, sx: 90 + r(3) * 110, sy: 130 + r(4) * 170, sz: 90 + r(5) * 100, yaw: r(6) * 6.28 }); }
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
  private stream(cache: Map<number, Item[]>, size: number, position: number, ahead: number, make: (c: number) => Item[], behind: number): void {
    const a = Math.floor((position - behind) / size), b = Math.floor((position + ahead) / size); for (const k of cache.keys()) if (k < a || k > b) cache.delete(k);
    for (let c = a; c <= b; c++) { let list = cache.get(c); if (!list) cache.set(c, (list = c < 0 ? [] : make(c))); for (const i of list) this.put(i, position - i.at); }
  }
  update(track: Track, position: number, factor: number, time: number): void {
    this.stats.instances = 0; for (const p of this.pools.values()) p.begin();
    this.stream(this.near, CHUNK, position, 720, (c) => this.nearChunk(c), 14); this.stream(this.far, FAR_CHUNK, position, 3500, (c) => this.farChunk(c), 60);
    for (const h of this.horizon) { const z = 2500 - ((((h.at - position * 0.35) % 9000) + 9000) % 9000); this.put({ ...h, y: h.y - Math.max(0, -z - 5200) * 0.03 }, z); }
    for (const row of track.rows) this.row(row, position, factor, time);
    for (const p of this.pools.values()) p.end(); this.stats.chunks = this.near.size + this.far.size;
  }
  private row(row: Row, position: number, factor: number, time: number): void {
    const z = position - row.at, grow = 1 + Math.max(0, factor - 0.4) * 1.5, r = (n: number) => hash(this.seed + 2, row.index, n); if (z > 12 || row.broken) return;
    if (row.kind === 'portal') { this.put({ kind: 'portal', at: 0, x: (row.lane - 1) * LANE, y: 1.75 + Math.sin(time * 2 + row.index) * 0.08, sx: 0.92, sy: 0.92, sz: 0.92 * grow, yaw: 0 }, z, 2 * grow); return; }
    row.blocked.forEach((b, i) => { if (!b) return; const x = (i - 1) * LANE; if (row.kind === 'reef') this.put({ kind: 'reef', at: 0, x, y: -0.05, sx: 1.12, sy: 1.05, sz: 1.1, yaw: r(i) < 0.5 ? 0 : Math.PI }, z, 2 * grow); else this.put({ kind: `rock${Math.floor(r(i + 4) * 2)}`, at: 0, x: x + (r(i + 7) - 0.5) * 0.4, y: -0.2, sx: 1.7, sy: (1.7 + r(i + 1) * 0.7) * grow, sz: 1.7, yaw: r(i + 2) * 6.28 }, z, 2 * grow); });
  }
}
