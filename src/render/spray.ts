import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Group, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, NormalBlending, PlaneGeometry, Vector4 } from 'three/webgpu';
import { Fn, abs, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, dot, exp, float, floor, fract, hash, instanceIndex, int, max, min, mix, normalWorld, normalize, positionLocal, positionWorld, pow, saturate, sin, smoothstep, sqrt, texture, transformNormalToView, uniformArray, uv, varying, vec2, vec3, vec4 } from './tsl.ts';
import { softParticles } from 'three/addons/tsl/utils/SoftParticles.js';
import { B, F, type N } from './frame.ts';
import type { Textures } from './materials.ts';
import { lip } from './wake.ts';
import { LAYER_BEAUTY, LAYER_PREPASS } from './water.ts';

/** How open the wings are: nothing at a walk, huge past highway speed. */
const wing: N = smoothstep(0.2, 0.74, F.factor as N);
const grounded: N = smoothstep(1.6, 0.0, (F.runner as N).y);

/** Water lit by the sun (forward-scattering) and by the sky IBL average. */
const waterLight: N = (dir: N, thickness: N) => { const mu = dot(dir, F.sunDir as N), s = F.sunColor as N, k = F.skyColor as N; return s.mul(saturate((F.sunDir as N).y).mul(0.2).add(0.05)).add(k.mul(0.6)).add(s.mul(pow(saturate(mu), 8).mul(0.62).add(pow(saturate(mu), 2).mul(0.1))).mul(thickness.mul(0.75).oneMinus())); };

/** A turn feeds the outer side and starves the inner one. */
const turn = (side: N | number): { out: N; inn: N } => { const lee = (F.carve as N).mul(side).negate(); return { out: max(lee, 0), inn: max(lee.negate(), 0) }; };

const RUNNER = F.runner as N, sideways: N = RUNNER.x.sub((F.runnerPrev as N).x).div(max(F.dt as N, 0.001));
/** Solid parts also write "no motion" to the pre-pass, otherwise TAA and motion blur smear them with the water behind. */
function still(g: BufferGeometry, m: MeshBasicNodeMaterial, solid: N): Mesh { const pm = new MeshBasicNodeMaterial({ depthWrite: false, side: DoubleSide }); pm.name = 'Spray prepass'; pm.userData.still = true; pm.fog = false; pm.positionNode = m.positionNode; pm.normalNode = transformNormalToView(vec3(0, 1, 0)); pm.colorNode = vec4(0, 0, 0, 1); pm.maskNode = solid; const pre = new Mesh(g, pm); pre.frustumCulled = false; pre.renderOrder = 20; pre.layers.set(LAYER_PREPASS); pre.name = 'Asa prepass'; return pre; }

/** The liquid sheet peeling off each foot. It tears the way real sheets do: holes open, the rims between them stay as threads, the threads snap. */
function sheet(t: Textures, side: number): Mesh[] {
  const g = new PlaneGeometry(1, 1, 40, 14), m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }); m.name = 'Spray sheet';
  const foam = texture(t.foam) as N, u = uv().x, v = uv().y, T = F.time as N, { out, inn } = turn(side), k = wing.add(wing.oneMinus().mul(out).mul(0.5)), fold = side > 0 ? (F.rival as N) : float(0);
  const reach = mix(0.7, 3.5, k).mul(inn.mul(-0.4).add(1)), height = mix(0.3, 1.75, k).mul(mix(1, 0.4, fold)).mul(out.mul(-0.12).sub(inn.mul(0.6)).add(1)), back = mix(0.6, 2.7, k), open = pow(u, 0.7);
  const flap = sin(u.mul(9).sub(T.mul(17)).add(side)).mul(u).mul(0.09).add(sin(v.mul(7).add(u.mul(6)).sub(T.mul(23))).mul(u).mul(0.05));
  // a ballistic arc: up from the foot, over, and down again further out
  const arc = open.mul(open.oneMinus()).mul(2.2).add(open.mul(0.42)); const z = u.mul(u).mul(back).add(0.05), from = lip(z, side, out); m.positionNode = vec3(RUNNER.x.add(from.x).add(open.mul(reach).mul(v.mul(0.42).add(0.6)).add(0.1).add(flap.mul(0.5)).mul(side)), from.y.mul(arc.mul(0.6).add(0.4)).add(v.mul(height).mul(arc)).add(flap.mul(v)).add(0.01), z.add(v.mul(u).mul(0.5)));
  const flow = vec2(u.mul(0.36).sub(T.mul(mix(0.5, 1.1, k))), v.mul(0.46).add(side * 0.17)), f1 = foam.sample(flow), f2 = foam.sample(flow.mul(vec2(1.7, 3.1)).add(vec2(T.mul(-0.3), 0.4))), web = max(f1.r.mul(0.62).add(f2.r.mul(0.42)), f2.r.mul(0.9));
  const age = u.mul(0.74).add(v.mul(v).mul(0.4)), a = smoothstep(age.sub(0.04), age.add(0.1), web), rim = a.mul(smoothstep(age.add(0.34), age.add(0.06), web)), white = saturate(rim.mul(0.85).add(smoothstep(0.5, 0.75, f2.r).mul(0.5)).add(smoothstep(0.35, 0, v).mul(0.4)));
  const view = normalize(positionWorld.sub(cameraPosition)), shown = smoothstep(0, 0.05, u).mul(smoothstep(1, 0.7, u)).mul(smoothstep(0.02, 0.16, (F.factor as N).add(out.mul(0.08)))).mul(grounded).mul(inn.mul(-0.5).add(1));
  m.colorNode = Fn(() => vec4(waterLight(view, a.mul(0.6)).mul(mix((B.shallow as N).mul(1.6).add(vec3(0.1, 0.12, 0.12)), vec3(0.92, 0.95, 0.96), white)).mul(f2.g.mul(0.7).add(0.55)), 1))(); m.opacityNode = softParticles({ opacity: a.mul(mix(0.1, 0.78, white)).mul(shown), distance: 0.25 } as N);
  const mesh = new Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 21; mesh.layers.set(LAYER_BEAUTY); mesh.name = 'Asa'; return [mesh, still(g, m, a.mul(white).mul(shown).greaterThan(0.4))];
}

/** Bursts from the simulated flipbook, one after another like footfalls. Slot 0 is always the youngest, so they blend back to front without sorting.
 *  They stay lower than the line from the camera to anything floating 30 m ahead: the wave never hides an obstacle. */
const TILES = 4, FRAMES = 8;
function bursts(t: Textures, count: number): Mesh[] {
  const base = new PlaneGeometry(1, 1, 3, 3), g = new InstancedBufferGeometry(); g.index = base.index; for (const k of ['position', 'uv']) g.setAttribute(k, base.getAttribute(k)); g.instanceCount = count * 2;
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }); m.name = 'Splash bursts';
  const id: N = float(instanceIndex), pairs = floor(id.div(2)), side = id.mod(2).greaterThan(0.5).select(1, -1), { out, inn } = turn(side), k = wing.add(wing.oneMinus().mul(out).mul(0.45)), life = mix(0.6, 0.5, wing), clock = (F.time as N).div(life).mul(count).add(side.mul(0.25)), age: N = pairs.add(fract(clock)).div(count), seed = floor(clock).sub(pairs), rnd = (n: number): N => hash(seed.mul(side.mul(3).add(17)).add(n * 131 + 5000));
  const fold = side.greaterThan(0).select(F.rival as N, 0), u = uv().x, v = uv().y, wide = mix(0.75, 4.3, k).mul(rnd(1).mul(0.5).add(0.72)).mul(inn.mul(-0.5).add(1)), tall = mix(0.55, 2.35, k).mul(rnd(2).mul(0.45).add(0.68)).mul(mix(1, 0.45, fold)).mul(out.mul(0.05).sub(inn.mul(0.6)).add(1)), back = mix(0.7, 3.1, k), z0 = age.mul(back).add(0.04), from = lip(z0, side, out);
  m.positionNode = vec3(RUNNER.x.add(from.x).add(side.mul(u.mul(wide).add(0.02).sub(out.mul(0.22)))), v.mul(tall).add(from.y.mul(u.mul(-0.7).add(1))).sub(0.03), z0.add(u.mul(u).mul(wide).mul(0.34)).add(v.mul(0.25)));
  const f = varying(age.mul(FRAMES - 1)), take = varying(rnd(3).greaterThan(0.5).select(FRAMES, 0)), tex = texture(t.splash) as N, frame = (n: N): N => { const i = floor(n.add(take).add(0.5)), q = vec2(i.mod(TILES), floor(i.div(TILES))); return tex.sample(q.add(vec2(u, v.oneMinus()).clamp(0.004, 0.996)).div(TILES)); };
  const shot = mix(frame(floor(f)), frame(floor(f).add(1).min(FRAMES - 1)), smoothstep(0, 1, fract(f))).toVar(), view = normalize(positionWorld.sub(cameraPosition)), near = smoothstep(0.9, 2.2, positionWorld.sub(cameraPosition).length());
  const alive = varying(smoothstep(0, 0.06, age).mul(smoothstep(1, 0.72, age)).mul(smoothstep(0.03, 0.2, F.factor as N)).mul(grounded)), solid = shot.r.mul(mix(0.3, 1, shot.g));
  m.colorNode = Fn(() => vec4(waterLight(view, shot.r.mul(0.55)).mul(mix((B.shallow as N).mul(1.7).add(vec3(0.08, 0.1, 0.1)), vec3(0.95, 0.97, 0.98), shot.g)).mul(shot.b.mul(1.15).add(0.2)), 1))(); m.opacityNode = softParticles({ opacity: max(solid.mul(mix(0.55, 0.86, shot.b)), shot.a.mul(0.5)).mul(alive).mul(near), distance: 0.18 } as N);
  const mesh = new Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 22; mesh.layers.set(LAYER_BEAUTY); mesh.name = 'Respingo'; return [mesh, still(g, m, solid.mul(alive).greaterThan(0.45))];
}

/** One-off splashes left on the track by landings, crashes and falling boulders: the same flipbook, opening to both sides. */
export class Impacts {
  readonly mesh: Mesh; private slots: { x: number; at: number; age: number; size: number }[]; private data = uniformArray(Array.from({ length: 8 }, () => new Vector4()), 'vec4') as N; private next = 0;
  constructor(t: Textures) {
    this.slots = this.data.array.map(() => ({ x: 0, at: 0, age: 9, size: 1 })); const base = new PlaneGeometry(1, 1), g = new InstancedBufferGeometry(); g.index = base.index; for (const k of ['position', 'uv']) g.setAttribute(k, base.getAttribute(k)); g.instanceCount = 32;
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }); m.name = 'Impacto'; const id: N = float(instanceIndex), s: N = this.data.element(int(id.div(4).floor())), side = id.mod(2).greaterThan(0.5).select(1, -1), layer = id.mod(4).div(2).floor(), age: N = s.w.sub(layer.mul(0.08)), u = uv().x, v = uv().y, size = s.z.mul(layer.mul(-0.3).add(1));
    m.positionNode = vec3(s.x.add(side.mul(u.mul(size).mul(1.15).sub(0.04))), v.mul(size).mul(layer.mul(0.35).add(1)).sub(0.03), s.y.add(layer.mul(0.35)).add(u.mul(u).mul(0.3)));
    const f = varying(age.clamp(0, 1).mul(FRAMES - 1)), take = varying(layer.mul(FRAMES)), tex = texture(t.splash) as N, frame = (n: N): N => { const i = floor(n.add(take).add(0.5)); return tex.sample(vec2(i.mod(TILES), floor(i.div(TILES))).add(vec2(u, v.oneMinus()).clamp(0.004, 0.996)).div(TILES)); }, shot = mix(frame(floor(f)), frame(floor(f).add(1).min(FRAMES - 1)), fract(f)).toVar(), alive = varying(age.greaterThan(0).select(smoothstep(1, 0.7, age), 0)), view = normalize(positionWorld.sub(cameraPosition));
    m.colorNode = Fn(() => vec4(waterLight(view, shot.r.mul(0.5)).mul(mix((B.shallow as N).mul(1.7).add(vec3(0.08, 0.1, 0.1)), vec3(0.95, 0.97, 0.98), shot.g)).mul(shot.b.mul(1.15).add(0.2)), 1))(); m.opacityNode = max(shot.r.mul(mix(0.3, 0.88, shot.g)), shot.a.mul(0.5)).mul(alive).mul(smoothstep(0.6, 1.6, positionWorld.sub(cameraPosition).length()));
    this.mesh = new Mesh(g, m); this.mesh.name = 'Impactos'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 19; this.mesh.layers.set(LAYER_BEAUTY);
  }
  add(x: number, at: number, size: number): void { this.slots[this.next] = { x, at, age: 0, size }; this.next = (this.next + 1) % this.slots.length; }
  update(position: number, dt: number): void { let any = false; this.slots.forEach((s, i) => { s.age += dt / (0.5 + s.size * 0.14); any ||= s.age < 1.2; this.data.array[i].set(s.x, position - s.at, s.size, s.age); }); this.mesh.visible = any; }
}

/** Stateless GPU droplets: position is a closed-form function of index and time, so both backends run them without compute. */
function droplets(count: number): Mesh {
  const base = new PlaneGeometry(1, 1), g = new InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.getAttribute('position')); g.setAttribute('uv', base.getAttribute('uv')); g.instanceCount = count;
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: NormalBlending }); m.name = 'Droplets';
  const id: N = float(instanceIndex), k = F.factor as N, T = F.time as N, h = (n: number): N => hash(id.add(n * 7919));
  const life = mix(0.45, 1.05, wing).mul(h(1).mul(0.6).add(0.55)), clock = T.div(life).add(h(2)), age = fract(clock).mul(life), seed = floor(clock).mul(17.13), r = (n: number): N => hash(id.mul(1.37).add(seed).add(n * 131)), side = h(3).greaterThan(0.5).select(1, -1);
  const isRim = h(4).lessThan(0.6), pw = r(1), vx = isRim.select(mix(1.4, 7.4, wing).mul(pw.mul(0.55).add(0.5)), mix(0.5, 3.4, wing).mul(r(2))), vy = mix(1.9, 6.6, wing).mul(r(3).mul(0.65).add(0.35)).mul(isRim.select(pw.mul(0.4).add(0.65), 0.6)), vz = mix(0.7, 6.5, k).mul(r(4).mul(0.9).add(0.35));
  const drag = float(1).sub(exp(age.mul(-1.5))).div(1.5), lag = sideways.mul(age).mul(0.8), { out, inn } = turn(side), gain = out.mul(0.45).sub(inn.mul(0.5)).add(1);
  const wob = sin(age.mul(9).add(h(5).mul(20))).mul(0.07), c: N = vec3((F.runner as N).x.sub(lag).add(side.mul(vx.mul(gain).mul(drag).add(out.mul(0.4)).add(0.1))).add(wob), vy.mul(gain).mul(drag).sub(age.mul(age).mul(6.2)).add(out.mul(0.35)).add(0.04), vz.mul(age).add(0.05));
  const size = mix(0.005, 0.021, r(6).pow(5)).mul(mix(0.85, 1.6, wing)).mul(smoothstep(0, 0.05, age)).mul(smoothstep(1, 0.6, age.div(life))), vel: N = vec3(side.mul(vx), vy.sub(age.mul(12.4)), vz);
  const alive = smoothstep(0.05, 0.4, k).mul(1.02).greaterThan(h(8)).and(c.y.greaterThan(-0.02)).select(1, 0).mul(grounded.greaterThan(0.3).select(1, 0));
  m.vertexNode = Fn(() => {
    const vp = cameraViewMatrix.mul(vec4(c, 1)).toVar(), sv = cameraViewMatrix.mul(vec4(vel, 0)).xy, sp = max(sv.length(), 0.001), d = sv.div(sp), stretch = min(sp.mul(0.34), 3.4).add(1), q = positionLocal.xy;
    vp.xy.addAssign(d.mul(q.y.mul(stretch)).add(vec2(d.y, d.x.negate()).mul(q.x)).mul(size).mul(alive)); return cameraProjectionMatrix.mul(vp);
  })();
  const q = uv().sub(0.5).mul(2), rr = dot(q, q), view = varying(normalize(c.sub(cameraPosition))), glint = smoothstep(0.35, 0, q.sub(vec2(-0.25, 0.3)).length());
  m.colorNode = vec4(waterLight(view, float(0.2)).mul(mix(vec3(0.75, 0.8, 0.8), vec3(1.25), rr)).add((F.sunColor as N).mul(glint).mul(0.3)), 1); m.opacityNode = smoothstep(1, 0.7, rr).mul(mix(0.22, 0.8, rr)).add(glint.mul(0.5)).min(0.9);
  const mesh = new Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 24; mesh.layers.set(LAYER_BEAUTY); mesh.name = 'Gotas'; return mesh;
}

/** Prandtl-Glauert vapour cone and the expanding shock ring. */
function sonic(t: Textures): Mesh[] {
  const masks = texture(t.masks) as N, cone = new BufferGeometry(), S = 72, R = 14, pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let j = 0; j <= R; j++) for (let i = 0; i <= S; i++) { const v = j / R, a = (i / S) * Math.PI * 2, r = 0.32 + 2.5 * Math.sin((v * Math.PI) / 2) ** 0.8; pos.push(Math.cos(a) * r, Math.sin(a) * r, v * 1.5); uvs.push(i / S, v); if (j < R && i < S) { const o = j * (S + 1) + i; idx.push(o, o + 1, o + S + 1, o + 1, o + S + 2, o + S + 1); } }
  cone.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); cone.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2)); cone.setIndex(idx); cone.computeVertexNormals();
  const cm = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }); cm.name = 'Vapor cone'; const V = normalize(positionWorld.sub(cameraPosition)), p = positionLocal.mul(mix(0.5, 1.15, F.vapor as N)), u = uv();
  cm.positionNode = p.add(vec3((F.runner as N).x, (F.runner as N).y.add(1), -0.55));
  const n = masks.sample(vec2(u.x.mul(3), u.y.mul(0.8).sub((F.time as N).mul(2.4)))).g, facing = abs(dot(normalWorld, V)), shell = pow(facing.oneMinus(), 1.6).add(0.22);
  cm.colorNode = vec4(waterLight(V, float(0.3)).mul(1.15), 1); cm.opacityNode = saturate(smoothstep(0.3, 0.72, n.add(u.y.mul(0.25))).mul(shell).mul(smoothstep(0, 0.3, u.y)).mul(smoothstep(1, 0.8, u.y)).mul(F.vapor as N).mul(1.7)).mul(smoothstep(0.35, 0.7, positionWorld.y.add(0.6)));
  const c = new Mesh(cone, cm); c.name = 'Cone de vapor';
  const rm = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending }); rm.name = 'Shock ring'; const sh = F.shock as N, w = uv().sub(0.5).mul(2), rr = w.length(), scale = sqrt(sh).mul(15).add(1);
  rm.positionNode = vec3(positionLocal.x.mul(scale).add((F.runner as N).x), positionLocal.y.mul(scale).add(1.1), sh.mul(9).add(0.3));
  const ring = exp(rr.sub(0.9).mul(24).pow(2).negate()).add(exp(rr.sub(0.8).mul(14).pow(2).negate()).mul(0.3)); rm.colorNode = vec4((F.skyColor as N).add((F.sunColor as N).mul(0.12)), 1); rm.opacityNode = saturate(ring.mul(exp(sh.mul(-2.6))).mul(smoothstep(3, 1.5, sh)).mul(0.75));
  const r = new Mesh(new PlaneGeometry(2, 2), rm); r.name = 'Anel de choque';
  for (const x of [c, r]) { x.frustumCulled = false; x.renderOrder = 26; x.layers.set(LAYER_BEAUTY); } return [c, r];
}

export function createSpray(t: Textures, particles: number): Group {
  const g = new Group(); g.name = 'Spray'; for (const s of [-1, 1]) g.add(...sheet(t, s)); g.add(...bursts(t, particles > 4000 ? 7 : 5), droplets(particles), ...sonic(t)); return g;
}
