import { Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import { Fn, If, abs, cameraFar, cameraNear, cameraPosition, clamp, dot, exp, float, interleavedGradientNoise, max, min, mix, normalize, perspectiveDepthToViewZ, positionLocal, positionView, positionWorld, pow, reflect, saturate, screenCoordinate, screenUV, smoothstep, sqrt, texture, transformNormalToView, varying, vec2, vec3, vec4, viewportDepthTexture, viewportSharedTexture } from './tsl.ts';
import { B, F, SCROLL_PERIOD, trackPosition, type N } from './frame.ts';
import type { Atmosphere } from './atmosphere.ts';
import type { Textures } from './materials.ts';
import type { Reflection } from './reflection.ts';
import { churned, follow, wake, wakeHeight, wakeSlope, waterGeometry } from './wake.ts';

export const LAYER_BEAUTY = 1, LAYER_PREPASS = 2;
const tile = (n: number): number => n / SCROLL_PERIOD;

/** Waves, runner wake and footprint: slope (x, z), foam cover, churn. */
function surface(t: Textures, p: N, lift: N): N {
  const a = texture(t.waterA) as N, foam = texture(t.foam) as N;
  return Fn(() => {
    const T = F.time as N, xz = p.xz, dist = positionWorld.sub(cameraPosition).length(), n = (q: N): N => q.xy.mul(2).sub(1);
    // long lazy swell, wind waves in two crossing trains, capillary ripple; gusts leave glassy patches between them
    const swell = n(a.sample(xz.mul(tile(9)).add(vec2(T.mul(0.004), T.mul(-0.006))))), mid = n(a.sample(xz.yx.mul(tile(34)).add(vec2(T.mul(-0.012), T.mul(0.01))))), wind = n(a.sample(xz.mul(tile(97)).add(vec2(T.mul(0.026), T.mul(0.021))))), fine = n(a.sample(xz.yx.mul(tile(311)).add(vec2(T.mul(-0.07), T.mul(0.05)))));
    const gust = smoothstep(0.36, 0.62, foam.sample(xz.mul(tile(17)).add(vec2(T.mul(0.004), 0))).a), near = exp(dist.div(-70)), slope: N = swell.mul(0.05).add(mid.yx.mul(0.065)).add(wind.mul(gust.mul(0.075).add(0.02)).mul(mix(0.35, 1, near))).add(fine.yx.mul(gust.mul(0.055).add(0.008)).mul(near)).toVar();
    // the wake is real relief (see wake.ts); on top of it the churned water boils at every scale
    const k = F.factor as N, w = wake(positionWorld.x, positionWorld.z), churn = churned(w).toVar(); slope.addAssign(lift); slope.addAssign(wind.yx.add(fine).mul(churn.mul(0.42).add(w.wall.mul(0.3))));
    // foam thins out behind the runner: solid at the feet, then torn rafts, then lace. The pattern drifts with the slope so it never looks printed
    const drift = slope.mul(0.012), f1 = foam.sample(xz.mul(vec2(1, mix(1, 0.62, k))).mul(tile(262)).add(drift)), f2 = foam.sample(xz.yx.mul(tile(83)).sub(drift)), cut = float(1).sub(churn.mul(mix(0.95, 1.24, k))).add(float(0.5).sub(f2.a).mul(0.34));
    // threads of foam drawn up the glassy face of a turn
    const thread = foam.sample(vec2(xz.y.mul(tile(1150)), w.wall.mul(0.16).sub(T.mul(0.35)))).r, cover = max(smoothstep(cut, cut.add(0.2), f1.r.mul(0.72).add(f2.r.mul(0.3))).mul(smoothstep(0.02, 0.16, churn)), smoothstep(0.52, 0.86, thread.add(w.wall.mul(0.12))).mul(w.wall).mul(0.32));
    // ring ripples from each footfall while still walking
    const r = vec2(w.dx, positionWorld.z).length(), air = smoothstep(1.2, 0.2, (F.runner as N).y), ring = (r.mul(16).sub(T.mul(11)) as N).sin().mul(exp(r.mul(-1.8))).mul(smoothstep(0.3, 0.05, k)).mul(air); slope.addAssign(vec2(w.dx, positionWorld.z).div(max(r, 0.05)).mul(ring).mul(0.22));
    // supersonic shock flattens a disc of water that races outwards
    const shockR = (F.shock as N).mul(70), sd = exp(r.sub(shockR).div(5).pow(2).negate()).mul(exp((F.shock as N).mul(-1.2))); slope.addAssign(vec2(w.dx, positionWorld.z).div(max(r, 0.05)).mul(sd).mul(0.8));
    return vec4(slope, max(cover, sd.mul(0.7)), churn);
  })();
}

export function createWater(t: Textures, sky: Atmosphere, mirror: Reflection, occlusion: N | null): { main: Mesh; pre: Mesh; dispose(): void } {
  const geo = waterGeometry(), across = follow(positionLocal.x, positionLocal.z).add((F.runner as N).x), raised = vec3(across, wakeHeight(across, positionLocal.z), positionLocal.z), lift = varying(wakeSlope(across, positionLocal.z));
  const p = trackPosition, foamMap = texture(t.foam) as N;
  const m = new MeshStandardNodeMaterial(); m.name = 'Water'; m.userData.scrolls = true; (m as N).setupEnvironment = () => null; // reflections come from the mirror pass, not from image-based light
  m.positionNode = raised;
  const wall: N = varying(wake(across, positionLocal.z).wall), s = surface(t, p, vec2(lift.x, lift.y.negate())).toVar(), N3: N = normalize(vec3(s.x.negate(), 1, s.y));
  const viewZAt = (uvN: N): N => perspectiveDepthToViewZ(viewportDepthTexture(uvN, float(0) as N).r as N, cameraNear, cameraFar);
  const colorAt = (uvN: N): N => (viewportSharedTexture(uvN, float(0) as N) as N).rgb;
  const wz = positionView.z, dist: N = positionView.length(), spread = smoothstep(4, 260, dist).mul(0.05).add(0.004).add(s.w.mul(0.2)); // slope variance lost to minification, plus the boil of the wake: it scatters the sun instead of mirroring its disc

  const shade = Fn(() => {
    const V = normalize(cameraPosition.sub(positionWorld)).toVar(), rayScale = dist.div(wz.negate()), sunUp = saturate((F.sunDir as N).y), sunC = F.sunColor as N, skyC = F.skyColor as N;
    // --- refraction with depth-based absorption
    const straight = viewZAt(screenUV).toVar(), gap = max(wz.sub(straight), 0), off = N3.xz.mul(vec2(0.32, 0.18)).mul(min(gap, 1.4)).div(max(wz.negate(), 1)).mul(1.6);
    const uvR = clamp(screenUV.add(off), 0.001, 0.999).toVar(), zR = viewZAt(uvR).toVar();
    If(zR.greaterThan(wz.sub(0.02)), () => { uvR.assign(screenUV); zR.assign(straight); });
    const path = max(wz.sub(zR), 0).mul(rayScale).min(60).toVar(), light = sunC.mul(sunUp.add(0.08)).mul(0.3).add(skyC.mul(0.5)), inscatter = mix(B.shallow, B.deep, smoothstep(0.5, 9, path)).mul(light);
    const body = colorAt(uvR).mul(exp(path.mul(B.absorb))).add(inscatter.mul(float(1).sub(exp(path.mul(-0.6))))).toVar();
    // low sun shining through the thin tops of steep waves
    const white = vec3(dot(sunC, vec3(0.3, 0.55, 0.15))), through = mix(sunC, white, wall.min(1)); body.addAssign((B.crest as N).mul(vec3(0.8, 1, 1.2)).mul(through).mul(pow(saturate(dot(V, (F.sunDir as N).negate().add(N3.mul(0.35)))), 4)).mul(saturate(s.xy.length().mul(3))).mul(wall.min(1).mul(-0.36).add(0.44)).mul(abs(F.carve as N).mul(-0.6).add(1)));
    // and through the glassy wall of a turn: it stands between the sun and the camera, so it glows from inside, more where it is thin
    body.addAssign((B.shallow as N).mul(1.7).mul(vec3(0.75, 1, 1.12)).mul(through).mul(pow(saturate(dot(V, (F.sunDir as N).negate())), 2).mul(0.5).add(0.12)).mul(pow(wall, 2.5)).mul(0.5));
    // --- reflection: follow the true reflected ray of the wave into the mirrored scene. Two stochastic slopes per pixel stand in for the waves too small to see
    const look = (jx: N, jy: N): N => {
      const n = normalize(vec3(N3.x.div(N3.y).add(jx.mul(spread)), 1, N3.z.div(N3.y).add(jy.mul(spread)))), r = reflect(V.negate(), n), R = normalize(vec3(r.x, abs(r.y).add(0.004), r.z)), c = (mirror.viewProj as N).mul(vec4(positionWorld.add(R.mul(90)), 1)).toVar(), q = c.xy.div(c.w), uvM = vec2(q.x.mul(0.5).add(0.5), q.y.mul(-0.5).add(0.5));
      const inside = smoothstep(1, 0.93, abs(q.x)).mul(smoothstep(1, 0.93, abs(q.y))).mul(c.w.greaterThan(0).select(1, 0)); return mix(sky.dome(R).rgb, (mirror.node as N).sample(clamp(uvM, 0.002, 0.998)).level(smoothstep(20, 300, dist).mul(1.5)).rgb, inside);
    };
    const j = interleavedGradientNoise(screenCoordinate.xy.add((F.time as N).mul(60).mod(64).floor().mul(5.588))), j2 = interleavedGradientNoise(screenCoordinate.yx.add((F.time as N).mul(60).mod(61).floor().mul(3.77)));
    const refl = min(look(j.sub(0.5).mul(2), j2.sub(0.5).mul(2)).add(look(j2.sub(0.5).mul(2), j.sub(0.5).mul(-2))).mul(0.5), mix(12, 2.2, saturate(s.w.mul(1.6)))), nv = max(dot(N3, V), 0.001), rough = spread.mul(2.6);
    const fres = float(0.02).add(pow(nv.oneMinus(), exp(rough.mul(-2.69)).mul(5)).mul(0.98).div(pow(rough, 1.5).mul(22.7).add(1))).min(0.96).mul(wall.min(1).mul(-0.45).add(1));
    // --- foam: a thin broken line at the shore, a collar around obstacles, the wake
    const shore = gap.mul(rayScale), ft = foamMap.sample(p.xz.mul(tile(262)).add(N3.xz.mul(0.03)).add((F.time as N).mul(0.004))).toVar(), fn = ft.r, line = smoothstep(0.16, 0.0, shore).mul(smoothstep(0.62, 0.86, fn.add(smoothstep(0.06, 0, shore).mul(0.3)))).mul(smoothstep(70, 15, dist)).mul(0.4);
    // whatever stands in the way breaks the current: a bright collar keeps dark obstacles readable on dark water
    const collar = smoothstep(2.6, 0.5, shore).mul(smoothstep(0.55, 0.8, fn.mul(0.6).add(smoothstep(2.4, 0, shore).mul(0.62)))).mul(1.35).mul(smoothstep(150, 70, dist)).mul(smoothstep(10.4, 8.8, abs(positionWorld.x))), foam = saturate(line.add(collar).add(s.z)).toVar();
    // foam is a bed of bubbles: it has its own shading, leans towards the light on every slope and lets the river show where it is thin
    const facing = max(saturate(dot(N3, F.sunDir as N).mul(1.5).add(0.32)), wall.mul(0.9)) /* sun comes through the lip */, bed = ft.g.mul(0.62).add(0.5).mul(mix(0.62, 1.1, smoothstep(0.1, 0.9, ft.b)));
    const lit = sunC.mul(sunUp.mul(0.24).add(0.035)).mul(facing.mul(0.75).add(0.4)).add(skyC.mul(0.62)).mul(bed), milk = (B.shallow as N).mul(1.7).add(vec3(0.05, 0.07, 0.07)).mul(light), wet = mix(body, body.mul(0.6).add(milk.mul(0.55)), s.w.mul(0.55)), out = mix(mix(wet, refl, fres), lit.mul(vec3(0.88, 0.92, 0.92)), foam.mul(0.86)).toVar();
    if (occlusion) out.mulAssign(mix(0.55, 1, occlusion));
    return vec4(out, foam);
  })().toVar();

  m.normalNode = transformNormalToView(N3); m.colorNode = vec4(vec3(shade.a.mul(0.12)), 1); m.roughnessNode = mix(mix(sqrt(spread.mul(0.55)).clamp(0.075, 0.24), 0.62, smoothstep(0.03, 0.4, s.w)), 0.95, shade.a); m.metalnessNode = float(0); m.emissiveNode = shade.rgb;
  const main = new Mesh(geo, m); main.name = 'Agua'; main.renderOrder = 10; main.receiveShadow = true; main.frustumCulled = false; main.layers.set(LAYER_BEAUTY);
  // the pre-pass only needs depth, normal and motion: a cheap stand-in on its own layer
  const pm = new MeshBasicNodeMaterial(); pm.name = 'Water prepass'; pm.userData.scrolls = true; pm.fog = false; pm.positionNode = raised; pm.normalNode = transformNormalToView(vec3(0, 1, 0)); pm.colorNode = vec4(0, 0, 0, 1);
  const pre = new Mesh(geo, pm); pre.name = 'Agua prepass'; pre.frustumCulled = false; pre.layers.set(LAYER_PREPASS);
  return { main, pre, dispose() { geo.dispose(); m.dispose(); pm.dispose(); } };
}
