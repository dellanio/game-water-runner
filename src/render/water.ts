import { Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PlaneGeometry } from 'three/webgpu';
import { Fn, If, abs, cameraFar, cameraNear, cameraPosition, clamp, dot, exp, float, interleavedGradientNoise, max, min, mix, normalize, perspectiveDepthToViewZ, positionView, positionWorld, pow, reflect, saturate, screenCoordinate, screenUV, smoothstep, sqrt, texture, transformNormalToView, vec2, vec3, vec4, viewportDepthTexture, viewportSharedTexture } from './tsl.ts';
import { B, F, SCROLL_PERIOD, trackPosition, type N } from './frame.ts';
import type { Atmosphere } from './atmosphere.ts';
import type { Textures } from './materials.ts';
import type { Reflection } from './reflection.ts';

export const LAYER_BEAUTY = 1, LAYER_PREPASS = 2;
const tile = (n: number): number => n / SCROLL_PERIOD;

/** Waves, runner wake and footprint: slope (x, z), foam, shock front. */
function surface(t: Textures, p: N): N {
  const a = texture(t.waterA) as N, masks = texture(t.masks) as N;
  return Fn(() => {
    const T = F.time as N, xz = p.xz, dist = positionWorld.sub(cameraPosition).length(), n = (q: N): N => q.xy.mul(2).sub(1);
    // long lazy swell, wind waves in two crossing trains, capillary ripple; gusts leave glassy patches between them
    const swell = n(a.sample(xz.mul(tile(9)).add(vec2(T.mul(0.004), T.mul(-0.006))))), mid = n(a.sample(xz.yx.mul(tile(34)).add(vec2(T.mul(-0.012), T.mul(0.01))))), wind = n(a.sample(xz.mul(tile(97)).add(vec2(T.mul(0.026), T.mul(0.021))))), fine = n(a.sample(xz.yx.mul(tile(311)).add(vec2(T.mul(-0.07), T.mul(0.05)))));
    const gust = smoothstep(0.36, 0.62, masks.sample(xz.mul(tile(17)).add(vec2(T.mul(0.004), 0))).g), near = exp(dist.div(-70)), slope: N = swell.mul(0.05).add(mid.yx.mul(0.065)).add(wind.mul(gust.mul(0.075).add(0.02)).mul(mix(0.35, 1, near))).add(fine.yx.mul(gust.mul(0.055).add(0.008)).mul(near)).toVar();
    // wake: bow waves open behind the runner; angle tightens with speed
    const k = F.factor as N, dx = positionWorld.x.sub((F.runner as N).x), z = max(positionWorld.z as N, 0), air = smoothstep(1.2, 0.2, (F.runner as N).y);
    const width = z.mul(mix(0.5, 0.2, k)).add(0.16).add(sqrt(z).mul(0.16)), side = abs(dx).div(width), life = exp(z.mul(mix(-0.35, -0.035, k))).mul(smoothstep(0.0, 0.12, k)).mul(air).mul(smoothstep(-0.25, 0.1, positionWorld.z as N));
    const crest = exp(side.sub(1).mul(5).pow(2).negate()).mul(life); slope.x.addAssign(dx.sign().mul(crest).mul(0.55)); slope.y.addAssign(crest.mul(0.25));
    // two bent cell layers cut by soft noise: foam drifts in ragged rafts, never in a honeycomb
    const raft = masks.sample(xz.mul(tile(83)).add(slope.mul(0.03))).rg, bend = raft.sub(0.5).mul(0.22), f1 = masks.sample(vec2(xz.x, xz.y.mul(mix(1, 0.35, k))).mul(tile(310)).add(bend).add(slope.mul(0.05))).b, f2 = masks.sample(xz.yx.mul(tile(743)).sub(bend).add(slope.mul(0.05))).b;
    const churn = smoothstep(1.15, 0.15, side).mul(life).mul(mix(0.5, 1, k)), edge = crest.mul(1.1);
    const wake = smoothstep(0.38, 0.95, f1.mul(0.34).add(f2.mul(0.34)).add(raft.y.mul(0.72)).add(churn.add(edge).mul(0.95)).sub(0.54)).mul(saturate(churn.add(edge).mul(2.4)));
    // ring ripples from each footfall while still walking
    const r = vec2(dx, positionWorld.z).length(), ring = (r.mul(16).sub(T.mul(11)) as N).sin().mul(exp(r.mul(-1.8))).mul(smoothstep(0.3, 0.05, k)).mul(air); slope.addAssign(vec2(dx, positionWorld.z).div(max(r, 0.05)).mul(ring).mul(0.22));
    // supersonic shock flattens a disc of water that races outwards
    const shockR = (F.shock as N).mul(70), sd = exp(r.sub(shockR).div(5).pow(2).negate()).mul(exp((F.shock as N).mul(-1.2))); slope.addAssign(vec2(dx, positionWorld.z).div(max(r, 0.05)).mul(sd).mul(0.8));
    return vec4(slope, wake, sd);
  })();
}

export function createWater(t: Textures, sky: Atmosphere, mirror: Reflection, occlusion: N | null): { main: Mesh; pre: Mesh; dispose(): void } {
  const geo = new PlaneGeometry(9000, 9000); geo.rotateX(-Math.PI / 2);
  const p = trackPosition, masks = texture(t.masks) as N;
  const m = new MeshStandardNodeMaterial(); m.name = 'Water'; m.userData.scrolls = true; (m as N).setupEnvironment = () => null; // reflections come from the mirror pass, not from image-based light
  const s = surface(t, p).toVar(), N3: N = normalize(vec3(s.x.negate(), 1, s.y));
  const viewZAt = (uvN: N): N => perspectiveDepthToViewZ(viewportDepthTexture(uvN, float(0) as N).r as N, cameraNear, cameraFar);
  const colorAt = (uvN: N): N => (viewportSharedTexture(uvN, float(0) as N) as N).rgb;
  const wz = positionView.z, dist: N = positionView.length(), spread = smoothstep(4, 260, dist).mul(0.05).add(0.004); // slope variance lost to minification

  const shade = Fn(() => {
    const V = normalize(cameraPosition.sub(positionWorld)).toVar(), rayScale = dist.div(wz.negate()), sunUp = saturate((F.sunDir as N).y), sunC = F.sunColor as N, skyC = F.skyColor as N;
    // --- refraction with depth-based absorption
    const straight = viewZAt(screenUV).toVar(), gap = max(wz.sub(straight), 0), off = N3.xz.mul(vec2(0.32, 0.18)).mul(min(gap, 1.4)).div(max(wz.negate(), 1)).mul(1.6);
    const uvR = clamp(screenUV.add(off), 0.001, 0.999).toVar(), zR = viewZAt(uvR).toVar();
    If(zR.greaterThan(wz.sub(0.02)), () => { uvR.assign(screenUV); zR.assign(straight); });
    const path = max(wz.sub(zR), 0).mul(rayScale).min(60).toVar(), light = sunC.mul(sunUp.add(0.08)).mul(0.3).add(skyC.mul(0.5)), inscatter = mix(B.shallow, B.deep, smoothstep(0.5, 9, path)).mul(light);
    const body = colorAt(uvR).mul(exp(path.mul(B.absorb))).add(inscatter.mul(float(1).sub(exp(path.mul(-0.6))))).toVar();
    // low sun shining through the thin tops of steep waves
    body.addAssign((B.crest as N).mul(sunC).mul(pow(saturate(dot(V, (F.sunDir as N).negate().add(N3.mul(0.35)))), 4)).mul(saturate(s.xy.length().mul(3))).mul(0.5));
    // --- reflection: follow the true reflected ray of the wave into the mirrored scene. Two stochastic slopes per pixel stand in for the waves too small to see
    const look = (jx: N, jy: N): N => {
      const n = normalize(vec3(N3.x.div(N3.y).add(jx.mul(spread)), 1, N3.z.div(N3.y).add(jy.mul(spread)))), r = reflect(V.negate(), n), R = normalize(vec3(r.x, abs(r.y).add(0.004), r.z)), c = (mirror.viewProj as N).mul(vec4(positionWorld.add(R.mul(90)), 1)).toVar(), q = c.xy.div(c.w), uvM = vec2(q.x.mul(0.5).add(0.5), q.y.mul(-0.5).add(0.5));
      const inside = smoothstep(1, 0.93, abs(q.x)).mul(smoothstep(1, 0.93, abs(q.y))).mul(c.w.greaterThan(0).select(1, 0)); return mix(sky.dome(R).rgb, (mirror.node as N).sample(clamp(uvM, 0.002, 0.998)).level(smoothstep(20, 300, dist).mul(1.5)).rgb, inside);
    };
    const j = interleavedGradientNoise(screenCoordinate.xy.add((F.time as N).mul(60).mod(64).floor().mul(5.588))), j2 = interleavedGradientNoise(screenCoordinate.yx.add((F.time as N).mul(60).mod(61).floor().mul(3.77)));
    const refl = min(look(j.sub(0.5).mul(2), j2.sub(0.5).mul(2)).add(look(j2.sub(0.5).mul(2), j.sub(0.5).mul(-2))).mul(0.5), 12), nv = max(dot(N3, V), 0.001), rough = spread.mul(2.6);
    const fres = float(0.02).add(pow(nv.oneMinus(), exp(rough.mul(-2.69)).mul(5)).mul(0.98).div(pow(rough, 1.5).mul(22.7).add(1))).min(0.96);
    // --- foam: a thin broken line at the shore, a collar around obstacles, the wake
    const shore = gap.mul(rayScale), fn = masks.sample(p.xz.mul(tile(230)).add(N3.xz.mul(0.06)).add((F.time as N).mul(0.01))).b, line = smoothstep(0.16, 0.0, shore).mul(smoothstep(0.7, 0.98, fn.add(smoothstep(0.06, 0, shore).mul(0.25)))).mul(smoothstep(70, 15, dist)).mul(0.4);
    // whatever stands in the running lanes breaks the current: a bright collar keeps dark obstacles readable on dark water
    const collar = smoothstep(2.6, 0.5, shore).mul(smoothstep(0.32, 0.62, fn.mul(0.5).add(smoothstep(2.4, 0, shore).mul(0.7)))).mul(1.35).mul(smoothstep(150, 70, dist)).mul(smoothstep(8.2, 6.8, abs(positionWorld.x))), foam = saturate(line.add(collar).add(s.z).add(s.w.mul(0.7))).toVar();
    const lit = sunC.mul(sunUp.mul(0.24).add(0.035)).add(skyC.mul(0.62)), out = mix(mix(body, refl, fres), lit.mul(vec3(0.86, 0.9, 0.9)), foam.mul(0.68)).toVar();
    if (occlusion) out.mulAssign(mix(0.55, 1, occlusion));
    return vec4(out, foam);
  })().toVar();

  m.normalNode = transformNormalToView(N3); m.colorNode = vec4(vec3(shade.a.mul(0.12)), 1); m.roughnessNode = mix(sqrt(spread.mul(0.55)).clamp(0.075, 0.24), 0.95, shade.a); m.metalnessNode = float(0); m.emissiveNode = shade.rgb;
  const main = new Mesh(geo, m); main.name = 'Agua'; main.renderOrder = 10; main.receiveShadow = true; main.frustumCulled = false; main.layers.set(LAYER_BEAUTY);
  // the pre-pass only needs depth, normal and motion: a cheap stand-in on its own layer
  const pm = new MeshBasicNodeMaterial(); pm.name = 'Water prepass'; pm.userData.scrolls = true; pm.fog = false; pm.normalNode = transformNormalToView(vec3(0, 1, 0)); pm.colorNode = vec4(0, 0, 0, 1);
  const pre = new Mesh(geo, pm); pre.name = 'Agua prepass'; pre.frustumCulled = false; pre.layers.set(LAYER_PREPASS);
  return { main, pre, dispose() { geo.dispose(); m.dispose(); pm.dispose(); } };
}
