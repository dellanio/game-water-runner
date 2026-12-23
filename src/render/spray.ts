import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Group, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, NormalBlending, PlaneGeometry } from 'three/webgpu';
import { Fn, abs, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, dot, exp, float, floor, fract, hash, instanceIndex, max, min, mix, normalWorld, normalize, positionLocal, positionWorld, pow, saturate, sin, smoothstep, sqrt, texture, transformNormalToView, uv, varying, vec2, vec3, vec4 } from './tsl.ts';
import { softParticles } from 'three/addons/tsl/utils/SoftParticles.js';
import { B, F, type N } from './frame.ts';
import type { Textures } from './materials.ts';
import { LAYER_BEAUTY, LAYER_PREPASS } from './water.ts';

/** How open the wings are: nothing at a walk, huge past highway speed. */
const wing: N = smoothstep(0.2, 0.74, F.factor as N);
const grounded: N = smoothstep(1.6, 0.0, (F.runner as N).y);

/** Water lit by the sun (forward-scattering) and by the sky IBL average. */
const waterLight: N = (dir: N, thickness: N) => { const mu = dot(dir, F.sunDir as N), s = F.sunColor as N, k = F.skyColor as N; return s.mul(saturate((F.sunDir as N).y).mul(0.2).add(0.05)).add(k.mul(0.6)).add(s.mul(pow(saturate(mu), 8).mul(0.62).add(pow(saturate(mu), 2).mul(0.1))).mul(thickness.mul(0.75).oneMinus())); };

/** One spray sheet per side: a curved fan peeling off the feet, shredded by noise at its rim. */
function sheet(t: Textures, side: number, layer: number): Mesh[] {
  const g = new PlaneGeometry(1, 1, 56, 26), m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }); m.name = 'Spray sheet';
  const masks = texture(t.masks) as N, u = uv().x, v = uv().y, T = F.time as N, k = wing, L = float(layer), fold = side > 0 ? (F.rival as N) : float(0);
  const reach = mix(1.1, 5.6, k).mul(L.mul(-0.22).add(1)), height = mix(0.45, 3.9, k).mul(L.mul(0.28).add(0.8)).mul(mix(1, 0.3, fold)), back = mix(0.8, 3.1, k).add(L.mul(0.7));
  const flap = sin(u.mul(9).sub(T.mul(17)).add(layer * 2)).mul(u).mul(0.16).add(sin(v.mul(7).add(u.mul(6)).sub(T.mul(23))).mul(u).mul(0.08));
  const open = pow(u, 0.72), y = v.mul(height).mul(sin(open.mul(2.25).min(1.75))).mul(1.02).add(flap.mul(v)), x = float(0.12).add(open.mul(reach).mul(v.mul(0.5).add(0.55))).add(flap.mul(0.6));
  m.positionNode = vec3((F.runner as N).x.add(x.mul(side)), y.add(0.015), u.mul(u).mul(back).add(v.mul(u).mul(0.7)).add(0.05));
  const stream = vec2(u.mul(1.15).sub(T.mul(mix(1.1, 2.6, k))), v.mul(0.62).add(layer * 0.31 + side * 0.17)), n1 = masks.sample(stream).g, n2 = masks.sample(stream.mul(vec2(0.9, 5.2)).add(vec2(T.mul(-0.5), 0.4))).g, n3 = masks.sample(stream.mul(vec2(3.1, 9)).add(vec2(T.mul(-0.9), 0.1))).g;
  const rim = u.mul(0.62).add(v.mul(v).mul(0.56)), body = n1.mul(0.5).add(n2.mul(0.45)).add(n3.mul(0.3)), edge = body.add(0.07).sub(rim), a = smoothstep(-0.05, 0.07, edge), lip = smoothstep(-0.03, 0.02, edge).mul(smoothstep(0.17, 0.04, edge)), streak = smoothstep(0.47, 0.64, n2.mul(0.55).add(n3.mul(0.45)));
  // cheap self-shadowing: brighter where the sheet thins out towards the sun
  const relief = saturate(n2.sub(masks.sample(stream.mul(vec2(0.9, 5.2)).add(vec2(T.mul(-0.5).add(0.012), 0.43))).g).mul(3.2).add(0.62));
  const view = normalize(positionWorld.sub(cameraPosition)), thick = saturate(a.mul(0.7).add(v.oneMinus().mul(0.4)));
  m.colorNode = Fn(() => { const body = (B.shallow as N).mul(1.6).add(vec3(0.1, 0.12, 0.12)), c = mix(body, vec3(0.92, 0.94, 0.95), saturate(streak.mul(0.75).add(lip).add(smoothstep(0.3, 0, v).mul(0.5)))); return vec4(waterLight(view, thick).mul(c).mul(relief), 1); })();
  m.opacityNode = softParticles({ opacity: a.mul(mix(0.12, 0.8, saturate(streak.mul(0.7).add(lip)))).mul(smoothstep(0, 0.05, u)).mul(smoothstep(0.02, 0.16, k)).mul(grounded).mul(smoothstep(1, 0.82, u)), distance: 0.35 } as N);
  const mesh = new Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 20 + layer; mesh.layers.set(LAYER_BEAUTY); mesh.name = 'Asa';
  // solid parts also write "no motion" to the pre-pass, otherwise TAA and motion blur smear them with the water behind
  const pm = new MeshBasicNodeMaterial({ depthWrite: false, side: DoubleSide }); pm.name = 'Spray prepass'; pm.userData.still = true; pm.fog = false; pm.positionNode = m.positionNode; pm.normalNode = transformNormalToView(vec3(0, 1, 0)); pm.colorNode = vec4(0, 0, 0, 1); pm.maskNode = a.mul(smoothstep(0.02, 0.16, k)).mul(grounded).greaterThan(0.45);
  const pre = new Mesh(g, pm); pre.frustumCulled = false; pre.renderOrder = 20; pre.layers.set(LAYER_PREPASS); pre.name = 'Asa prepass'; return [mesh, pre];
}

/** Stateless GPU droplets: position is a closed-form function of index and time, so both backends run them without compute. */
function droplets(count: number): Mesh {
  const base = new PlaneGeometry(1, 1), g = new InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.getAttribute('position')); g.setAttribute('uv', base.getAttribute('uv')); g.instanceCount = count;
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: NormalBlending }); m.name = 'Droplets';
  const id: N = float(instanceIndex), k = F.factor as N, T = F.time as N, h = (n: number): N => hash(id.add(n * 7919));
  const life = mix(0.45, 1.05, wing).mul(h(1).mul(0.6).add(0.55)), clock = T.div(life).add(h(2)), age = fract(clock).mul(life), seed = floor(clock).mul(17.13), r = (n: number): N => hash(id.mul(1.37).add(seed).add(n * 131)), side = h(3).greaterThan(0.5).select(1, -1);
  const isRim = h(4).lessThan(0.6), pw = r(1), vx = isRim.select(mix(1.4, 7.6, wing).mul(pw.mul(0.55).add(0.5)), mix(0.5, 3.4, wing).mul(r(2))), vy = mix(1.9, 8.6, wing).mul(r(3).mul(0.65).add(0.35)).mul(isRim.select(pw.mul(0.4).add(0.65), 0.6)), vz = mix(0.7, 6.5, k).mul(r(4).mul(0.9).add(0.35));
  const drag = float(1).sub(exp(age.mul(-1.5))).div(1.5), lag = (F.runner as N).x.sub((F.runnerPrev as N).x).div(max(F.dt as N, 0.001)).mul(age).mul(0.8);
  const wob = sin(age.mul(9).add(h(5).mul(20))).mul(0.07), c: N = vec3((F.runner as N).x.sub(lag).add(side.mul(vx.mul(drag).add(0.1))).add(wob), vy.mul(drag).sub(age.mul(age).mul(6.2)).add(0.04), vz.mul(age).add(0.05));
  const size = mix(0.007, 0.028, r(6).pow(4)).mul(mix(0.85, 1.7, wing)).mul(smoothstep(0, 0.05, age)).mul(smoothstep(1, 0.6, age.div(life))), vel: N = vec3(side.mul(vx), vy.sub(age.mul(12.4)), vz);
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
  const g = new Group(); g.name = 'Spray'; for (const s of [-1, 1]) for (const l of [0, 1]) g.add(...sheet(t, s, l)); g.add(droplets(particles), ...sonic(t)); return g;
}
