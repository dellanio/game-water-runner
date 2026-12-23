import { BufferAttribute, BufferGeometry, Group, Mesh, MathUtils, Quaternion, Vector3, type Bone, type Material, type SkinnedMesh } from 'three/webgpu';
import { uniform } from '../render/tsl.ts';
import { irisCollarMaterial, irisHairMaterial, irisLensMaterial, irisMaterial, scarfMaterial } from '../render/iris.ts';
import { LAYER_BEAUTY } from '../render/water.ts';
import { characterMaterial, heroFlash, vehicleMaterial, faunaMaterial, type Textures } from '../render/materials.ts';
import { F } from '../render/frame.ts';
import type { Assets } from '../render/assets.ts';
import type { Game } from '../sim/game.ts';
import type { RivalKind } from '../sim/milestones.ts';

const RUNNER = ['hips', 'spine', 'chest', 'neck', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR', 'pony', 'pony2'] as const;
const CHEETAH = ['body', 'fore', 'rear', 'neck', 'head', 'fL', 'fL2', 'fR', 'fR2', 'bL', 'bL2', 'bR', 'bR2', 'tail', 'tail2'] as const;
const { lerp, smoothstep, clamp, damp } = MathUtils;

function rig<K extends string>(mesh: SkinnedMesh, names: readonly K[]): { group: Group; b: Record<K, Bone> } {
  const group = new Group(), bones = mesh.skeleton.bones; if (bones.length !== names.length) throw new Error('esqueleto inesperado');
  group.add(bones[0], mesh); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; return { group, b: Object.fromEntries(names.map((n, i) => [n, bones[i]])) as Record<K, Bone> };
}

export class Runner {
  readonly group: Group; private b: Record<(typeof RUNNER)[number], Bone>; private hipsY: number; private phase = 0; private air = 0; private low = 0; private surf = 0; private side = 1; private anchor = uniform(new Vector3()); private tmp = new Vector3(); private joint = new Vector3(); private hip = new Quaternion(); readonly scarf: Mesh;
  /** Fires on every footfall. */ onStep: () => void = () => undefined;
  constructor(a: Assets) {
    const R = a.runner, maps = a.textures.iris, r = rig(R.body, RUNNER); this.group = r.group; this.b = r.b; this.hipsY = r.b.hips.position.y; this.group.name = 'Iris';
    R.body.material = irisMaterial(maps, 0); R.gear.material = irisMaterial(maps, 1); R.hair.material = irisHairMaterial(maps); R.scarf.material = irisCollarMaterial(); R.lens.material = irisLensMaterial();
    for (const m of [R.gear, R.hair, R.scarf, R.lens]) { m.frustumCulled = false; m.castShadow = m.receiveShadow = m !== R.lens; this.group.add(m); } R.lens.layers.set(LAYER_BEAUTY);
    const S = 56, C = 8, g = new BufferGeometry(), al: number[] = [], ac: number[] = [], pos: number[] = [], idx: number[] = []; for (let i = 0; i <= S; i++) for (let j = 0; j <= C; j++) { const w = (j / C) * 2 - 1; al.push(i / S); ac.push(w); pos.push(w * 0.07, 0, i / S); } for (let i = 0; i < S; i++) for (let j = 0; j < C; j++) { const o = i * (C + 1) + j, q = o + C + 1; idx.push(o, o + 1, q, o + 1, q + 1, q); }
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('along', new BufferAttribute(new Float32Array(al), 1)); g.setAttribute('across', new BufferAttribute(new Float32Array(ac), 1)); g.setIndex(idx); g.computeVertexNormals();
    this.scarf = new Mesh(g, scarfMaterial(this.anchor)); this.scarf.frustumCulled = false; this.scarf.castShadow = this.scarf.receiveShadow = true; this.scarf.name = 'Cachecol';
  }
  update(game: Game, dt: number): void {
    const b = this.b, k = game.factor, walk = 1 - smoothstep(k, 0.05, 0.32), dash = smoothstep(k, 0.5, 0.78), cadence = lerp(1.7, 4.6, smoothstep(k, 0, 0.6)), old = this.phase; this.phase += dt * cadence * Math.PI; if (game.y === 0 && this.surf < 0.5 && Math.floor(old / Math.PI) !== Math.floor(this.phase / Math.PI)) this.onStep();
    this.air = damp(this.air, game.y > 0.02 ? 1 : 0, 14, dt); const air = this.air, p = this.phase, amp = lerp(0.42, 1.02, 1 - walk) * (1 - air * 0.6), lean = lerp(0.04, 0.62, smoothstep(k, 0.05, 0.85));
    const leg = (thigh: Bone, shin: Bone, foot: Bone, o: number, lead: number) => {
      const s = Math.sin(p + o), c = Math.cos(p + o), swing = Math.max(0, c); thigh.rotation.set(lerp(s * amp + lerp(0.02, 0.3, 1 - walk), lead ? 1.25 : -0.35, air), 0, 0); shin.rotation.x = -lerp(0.12 + swing * lerp(0.75, 1.75, 1 - walk) + Math.max(0, -s) * 0.25 * (1 - walk), lead ? 1.5 : 0.75, air); foot.rotation.x = lerp(-0.1 - Math.max(0, -s) * 0.55, -0.5, air);
    };
    leg(b.legL, b.shinL, b.footL, 0, 1); leg(b.legR, b.shinR, b.footR, Math.PI, 0);
    const arm = (up: Bone, fore: Bone, side: number, o: number) => {
      const s = Math.sin(p + o); up.rotation.set(lerp(s * amp * 0.95 + 0.1, -1.72 + Math.sin(p * 2 + o) * 0.05, dash), 0, side * lerp(0.62, 0.4, dash)); fore.rotation.set(lerp(lerp(0.3, 1.55, 1 - walk) + s * 0.2, 0.1, dash), 0, side * lerp(0.05, -0.1, dash)); if (air > 0.01) up.rotation.z = lerp(up.rotation.z, -side * 0.5, air * (1 - dash * 0.6));
    };
    arm(b.armL, b.foreL, 1, Math.PI); arm(b.armR, b.foreR, -1, 0);
    const speed = smoothstep(k, 0.02, 0.45), bank = -game.carve * lerp(0.2, 0.68, speed) * (1 - air * 0.45), heading = clamp(Math.atan2(game.vx, game.visual + 5), -0.75, 0.75); b.hips.position.y = this.hipsY - lerp(0.015, 0.1, 1 - walk) + Math.abs(Math.sin(p)) * lerp(0.03, 0.07, 1 - walk) * (1 - dash * 0.6); b.hips.rotation.set(-lean * 0.45, Math.sin(p) * 0.12 * (1 - dash), 0); b.spine.rotation.set(-lean * 0.35, -Math.sin(p) * 0.1 * (1 - dash), 0); b.chest.rotation.set(-lean * 0.3, -Math.sin(p) * 0.12 * (1 - dash), 0); b.neck.rotation.x = lean * 0.45; b.head.rotation.set(lean * 0.42, bank * 0.5, 0);
    // surf: in a hard turn she stops striding and rides the edge, chest to the turn, the inner hand on the water, the outer arm up
    this.surf = damp(this.surf, smoothstep(Math.abs(game.carve), 0.4, 0.82) * smoothstep(k, 0.06, 0.2) * (1 - air), 9, dt); if (Math.abs(game.carve) > 0.12) this.side = damp(this.side, Math.sign(game.carve), 16, dt); const ride = this.surf * Math.min(1, Math.abs(this.side) * 1.4);
    if (ride > 0.005) {
      const right = this.side > 0, m = right ? 1 : -1, mix = (r: { x: number; y: number; z: number }, x: number, y = 0, z = 0) => { r.x = lerp(r.x, x, ride); r.y = lerp(r.y, y * m, ride); r.z = lerp(r.z, z * m, ride); }, hum = Math.sin(this.phase * 2.3) * 0.025, [up, upFore, low, lowFore] = right ? [b.armL, b.foreL, b.armR, b.foreR] : [b.armR, b.foreR, b.armL, b.foreL];
      b.hips.position.y = lerp(b.hips.position.y, 0.6 + hum * 0.4, ride); mix(b.hips.rotation, -0.34, -0.55); mix(b.spine.rotation, -0.16 + hum, -0.12, 0.08); mix(b.chest.rotation, -0.08, -0.12, 0.12); b.neck.rotation.x = lerp(b.neck.rotation.x, 0.24, ride); mix(b.head.rotation, 0.2, 0.36, 0.14);
      mix(up.rotation, 0.05 + hum * 2, 0, -1.25); mix(upFore.rotation, 0.3, 0, -0.2); mix(low.rotation, 0.6 - hum * 2, 0, -0.12); mix(lowFore.rotation, 0.35, 0, 0.1);
      // both feet stay on the water however far she leans: the outer leg reaches, the inner one folds
      const plant = (thigh: Bone, shin: Bone, foot: Bone, x: number, z: number) => {
        const A = 0.395, B = 0.425, c = Math.cos(bank), s = Math.sin(bank), y = 0.075, t = this.tmp.set(x * c + y * s, y * c - x * s, z), hips = this.hip.setFromEuler(b.hips.rotation), joint = this.joint.copy(thigh.position).applyQuaternion(hips).add(b.hips.position), d = t.sub(joint).applyQuaternion(hips.invert()), L = clamp(d.length(), 0.3, A + B - 0.012); d.normalize();
        const fold = Math.PI - Math.acos(clamp((A * A + B * B - L * L) / (2 * A * B), -1, 1)), lead = Math.acos(clamp((A * A + L * L - B * B) / (2 * A * L), -1, 1)), roll = Math.asin(clamp(d.x / Math.cos(lead), -0.9, 0.9)), pitch = Math.atan2(d.z, d.y) - Math.atan2(Math.sin(lead), -Math.cos(roll) * Math.cos(lead)), turn = Math.atan2(Math.sin(pitch), Math.cos(pitch));
        thigh.rotation.set(lerp(thigh.rotation.x, turn, ride), 0, lerp(thigh.rotation.z, roll, ride)); shin.rotation.x = lerp(shin.rotation.x, -fold, ride); foot.rotation.x = lerp(foot.rotation.x, fold - turn - b.hips.rotation.x, ride);
      };
      if (right) { plant(b.legL, b.shinL, b.footL, -0.12, -0.42); plant(b.legR, b.shinR, b.footR, 0.1, 0.36); } else { plant(b.legR, b.shinR, b.footR, 0.12, -0.42); plant(b.legL, b.shinL, b.footL, -0.1, 0.36); }
    }
    this.low = damp(this.low, game.sliding > 0 && game.y < 0.3 ? 1 : 0, 20, dt); const low = this.low;
    if (low > 0.005) { // skid: sitting back on one bent leg, the other cutting the water ahead
      const to = (r: { x: number; y: number; z: number }, x: number, y = 0, z = 0) => { r.x = lerp(r.x, x, low); r.y = lerp(r.y, y, low); r.z = lerp(r.z, z, low); }, shake = Math.sin(this.phase * 3) * 0.03;
      b.hips.position.y = lerp(b.hips.position.y, 0.4 + shake * 0.15, low); to(b.hips.rotation, 0.6, 0.3); to(b.spine.rotation, -0.16, -0.12); to(b.chest.rotation, -0.18, -0.1); b.neck.rotation.x = lerp(b.neck.rotation.x, -0.12, low); to(b.head.rotation, -0.12, 0);
      to(b.legL.rotation, 0.72 + shake); to(b.shinL.rotation, -0.12); to(b.footL.rotation, -0.84); to(b.legR.rotation, 1.2); to(b.shinR.rotation, -2.2 + shake); to(b.footR.rotation, 0.42); to(b.armL.rotation, 0.75, 0, 0.75); to(b.foreL.rotation, 0.5); to(b.armR.rotation, -0.95, 0, -0.85); to(b.foreR.rotation, 0.25);
    }
    const sway = Math.sin(p) * lerp(0.05, 0.16, 1 - walk), bounce = Math.sin(p * 2 + 0.8), droop = lerp(-0.95, 0.12, smoothstep(k, 0.02, 0.4)); b.pony.rotation.set(droop * 0.6 + bounce * 0.07, sway - bank * 0.6, 0); b.pony2.rotation.set(droop * 0.35 + Math.sin(p * 2 - 0.4) * 0.12, sway * 1.4 - bank * 0.5, 0);
    const stun = game.stun > 0 ? Math.max(0, game.stun - 0.7) : 0; this.group.position.set(game.x, game.y, 0); this.group.rotation.set(0, -heading, bank + Math.sin(game.stun * 30) * stun * 0.22, 'YXZ'); heroFlash.value = stun;
    this.group.updateMatrixWorld(true); b.neck.getWorldPosition(this.tmp); this.anchor.value.set(this.tmp.x, this.tmp.y + 0.005, this.tmp.z + 0.085);
  }
}

export const furRival = (): Material => characterMaterial(0.45);
export const flyingRival = (t: Textures): Material => { const m = faunaMaterial(t, 'flap', { root: 0.055, joint: 0.28, rate: 7, swing: 0.5, lift: 0.14, coat: 0.25 }); m.userData.scrolls = false; m.userData.still = true; return m; };

/** A rival keeps pace just ahead, then falls behind once its speed is beaten. */
export class Rivals {
  readonly group = new Group(); private models: Partial<Record<RivalKind, Group>>; private cats: Partial<Record<RivalKind, Record<(typeof CHEETAH)[number], Bone>>> = {}; active: RivalKind | null = null; private z = 0; private beaten = false; private phase = 0; private shownFor = new Set<string>();
  constructor(a: Assets) {
    const c = rig(a.cheetah, CHEETAH); this.cats.cheetah = c.b; a.cheetah.material = characterMaterial(0.7); const wrap = (m: Mesh) => { const g = new Group(); m.material = vehicleMaterial(); m.castShadow = m.receiveShadow = true; g.add(m); return g; };
    this.models = { cheetah: c.group, racer: wrap(a.racer), jet: wrap(a.jet) }; c.group.scale.setScalar(1.7); this.models.jet!.scale.setScalar(1.15); for (const m of Object.values(this.models)) { m.visible = false; this.group.add(m); }
  }
  /** Phase rivals arrive with their river's assets. */
  install(kind: 'onca' | 'carcara', mesh: SkinnedMesh | Mesh, material: Material): void {
    if (this.models[kind]) return; mesh.material = material; let g: Group; if (kind === 'onca') { const r = rig(mesh as SkinnedMesh, CHEETAH); g = r.group; this.cats.onca = r.b; g.scale.setScalar(1.6); } else { g = new Group(); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; g.add(mesh); g.scale.setScalar(2.5); } g.visible = false; this.models[kind] = g; this.group.add(g);
  }
  reset(): void { this.shownFor.clear(); this.hide(); }
  private hide(): void { if (this.active) this.models[this.active]!.visible = false; this.active = null; }
  show(kind: RivalKind, z = -26): void { if (!this.models[kind]) return; this.hide(); this.active = kind; this.z = z; this.beaten = false; this.shownFor.add(kind); this.models[kind]!.visible = true; }
  /** Player beat the milestone: let the rival drop back through the frame. */
  defeat(kind: RivalKind): void { if (this.active !== kind) this.show(kind, -10); this.beaten = this.active === kind; }
  /** `limit` keeps the rival on the screen of a phone held upright. */
  update(game: Game, dt: number, time: number, limit: (z: number) => number): void {
    const next = game.next; if (!this.active && next?.rival && !this.shownFor.has(next.rival) && game.speed > next.speed * 0.78) this.show(next.rival, -60); F.rival.value = damp(F.rival.value, this.active && this.active !== 'jet' ? 1 : 0, 4, dt); if (!this.active) return;
    const kind = this.active, m = this.models[kind]!; if (this.beaten) { this.z += dt * (6 + Math.max(0, this.z + 10) * 1.4); if (this.z > 26) return this.hide(); } else this.z = damp(this.z, -13 - (next ? (1 - game.speed / next.speed) * 40 : 0), 1.1, dt);
    if (kind === 'jet') { m.position.set(3.6 + Math.sin(time * 0.7) * 0.8, 7.4 + Math.sin(time * 1.1) * 0.35, this.z - 9); m.rotation.set(0.02, 0, 0.16 + Math.sin(time * 0.7) * 0.07); }
    else if (kind === 'racer') { m.position.set(Math.min(9.6, limit(this.z)), 0.02 + Math.sin(time * 11) * 0.035, this.z); m.rotation.set(0.035 + Math.sin(time * 9) * 0.01, 0, 0); }
    else if (kind === 'carcara') { m.position.set(Math.min(8.8, limit(this.z)) + Math.sin(time * 0.8) * 0.5, 2.5 + Math.sin(time * 1.3) * 0.3, this.z + 3); m.rotation.set(0.05, 0.05, Math.sin(time * 0.8 + 1) * 0.16); }
    else {
      this.phase += dt * (kind === 'onca' ? 13 : 15); const p = this.phase, c = this.cats[kind]!, s = Math.sin(p), g = (u: Bone, l: Bone, o: number, a: number) => { u.rotation.x = Math.sin(p + o) * a; l.rotation.x = -Math.max(0, Math.cos(p + o)) * 1.3 - 0.1; };
      g(c.fL, c.fL2, 0, 1.05); g(c.fR, c.fR2, 0.5, 1.05); g(c.bL, c.bL2, Math.PI, 1.1); g(c.bR, c.bR2, Math.PI + 0.5, 1.1); c.fore.rotation.x = s * 0.2; c.rear.rotation.x = -s * 0.28; c.neck.rotation.x = -s * 0.15 - 0.1; c.head.rotation.x = 0.1; c.tail.rotation.set(0.25 + s * 0.2, Math.sin(p * 0.5) * 0.3, 0); c.tail2.rotation.x = 0.2 - s * 0.2; m.position.set(Math.min(9.3, limit(this.z)), 0.06 + Math.max(0, Math.cos(p)) * 0.16, this.z);
    }
  }
}
