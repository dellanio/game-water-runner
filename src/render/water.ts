import { Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PlaneGeometry } from 'three/webgpu';
import { Break, Fn, If, Loop, abs, cameraFar, cameraNear, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, dot, exp, float, getScreenPosition, interleavedGradientNoise, max, min, mix, normalize, perspectiveDepthToViewZ, positionView, positionWorld, pow, reflect, saturate, screenCoordinate, screenUV, smoothstep, sqrt, texture, transformNormalToView, vec2, vec3, vec4, viewportDepthTexture, viewportSharedTexture } from './tsl.ts';
import { F, SCROLL_PERIOD, trackPosition, type N } from './frame.ts';
import type { Atmosphere } from './atmosphere.ts';
import type { Textures } from './materials.ts';
import type { Quality } from './quality.ts';

export const LAYER_BEAUTY = 1, LAYER_PREPASS = 2;
const tile = (n: number): number => n / SCROLL_PERIOD;

/** Waves, runner wake and footprint, returned as (nx, nz, foam). */
function surface(t: Textures, p: N): N {
  const a = texture(t.waterA) as N, b = texture(t.waterB) as N, masks = texture(t.masks) as N;
  return Fn(() => {
    const T = F.time as N, xz = p.xz, dist = positionWorld.sub(cameraPosition).length(), n = (q: N): N => q.xy.mul(2).sub(1);
    const big = n(a.sample(xz.mul(tile(13)).add(vec2(T.mul(0.008), T.mul(-0.011))))), mid = n(a.sample(xz.mul(tile(61)).add(vec2(T.mul(-0.022), T.mul(0.018))))), fine = n(b.sample(xz.yx.mul(tile(171)).add(vec2(T.mul(0.041), T.mul(0.033)))));
    const calm = exp(dist.div(-130)), slope: N = big.mul(0.1).add(mid.mul(mix(0.03, 0.15, calm))).add(fine.mul(mix(0.0, 0.13, calm))).toVar();
    // wake: bow waves open behind the runner; angle tightens with speed
    const k = F.factor as N, dx = positionWorld.x.sub((F.runner as N).x), z = max(positionWorld.z as N, 0), ground = smoothstep(1.2, 0.2, (F.runner as N).y);
    const width = z.mul(mix(0.5, 0.2, k)).add(0.16).add(sqrt(z).mul(0.16)), side = abs(dx).div(width), life = exp(z.mul(mix(-0.35, -0.035, k))).mul(smoothstep(0.0, 0.12, k)).mul(ground).mul(smoothstep(-0.25, 0.1, positionWorld.z as N));
    const crest = exp(side.sub(1).mul(5).pow(2).negate()).mul(life); slope.x.addAssign(dx.sign().mul(crest).mul(0.55)); slope.y.addAssign(crest.mul(0.25));
    const f1 = masks.sample(vec2(xz.x, xz.y.mul(mix(1, 0.35, k))).mul(tile(150)).add(slope.mul(0.05))).b, f2 = masks.sample(xz.mul(tile(410)).add(slope.mul(0.05))).b;
    const churn = smoothstep(1.15, 0.15, side).mul(life).mul(mix(0.5, 1, k)), edge = crest.mul(1.1);
    const wake = smoothstep(0.38, 0.95, f1.mul(0.7).add(f2.mul(0.4)).add(churn.add(edge).mul(0.95)).sub(0.42)).mul(saturate(churn.add(edge).mul(2.4)));
    // ring ripples from each footfall while still walking
    const r = vec2(dx, positionWorld.z).length(), ring = (r.mul(16).sub(T.mul(11)) as N).sin().mul(exp(r.mul(-1.8))).mul(smoothstep(0.3, 0.05, k)).mul(ground); slope.addAssign(vec2(dx, positionWorld.z).div(max(r, 0.05)).mul(ring).mul(0.22));
    // supersonic shock flattens a disc of water that races outwards
    const shockR = (F.shock as N).mul(70), sd = exp(r.sub(shockR).div(5).pow(2).negate()).mul(exp((F.shock as N).mul(-1.2))); slope.addAssign(vec2(dx, positionWorld.z).div(max(r, 0.05)).mul(sd).mul(0.8));
    return vec4(slope, wake, sd);
  })();
}

export function createWater(t: Textures, sky: Atmosphere, q: Quality, occlusion: N | null): { main: Mesh; pre: Mesh; dispose(): void } {
  const geo = new PlaneGeometry(9000, 9000); geo.rotateX(-Math.PI / 2);
  const p = trackPosition, masks = texture(t.masks) as N;
  const m = new MeshStandardNodeMaterial(); m.name = 'Water'; m.userData.scrolls = true; m.envMapIntensity = 0;
  const s = surface(t, p).toVar(), N3: N = normalize(vec3(s.x, 1, s.y));
  const viewZAt = (uvN: N): N => perspectiveDepthToViewZ(viewportDepthTexture(uvN, float(0) as N).r as N, cameraNear, cameraFar);
  const colorAt = (uvN: N): N => (viewportSharedTexture(uvN, float(0) as N) as N).rgb;

  const shade = Fn(() => {
    const V = normalize(cameraPosition.sub(positionWorld)).toVar(), wz = positionView.z.toVar(), rayScale = positionView.length().div(wz.negate()), sunUp = saturate((F.sunDir as N).y);
    // --- refraction with depth-based absorption
    const straight = viewZAt(screenUV).toVar(), gap = max(wz.sub(straight), 0), off = N3.xz.mul(vec2(0.32, 0.18)).mul(min(gap, 1.4)).div(max(wz.negate(), 1)).mul(1.6);
    const uvR = clamp(screenUV.add(off), 0.001, 0.999).toVar(), zR = viewZAt(uvR).toVar();
    If(zR.greaterThan(wz.sub(0.02)), () => { uvR.assign(screenUV); zR.assign(straight); });
    const path = max(wz.sub(zR), 0).mul(rayScale).min(60).toVar(), absorb = exp(path.mul(vec3(-0.62, -0.075, -0.052))), sunC = F.sunColor as N, skyC = F.skyColor as N;
    const shallow = vec3(0.03, 0.5, 0.47), deep = vec3(0.006, 0.17, 0.33), inscatter = mix(shallow, deep, smoothstep(2, 26, path)).mul(sunC.mul(sunUp).mul(0.17).add(skyC.mul(0.3)));
    const body = colorAt(uvR).mul(absorb).add(inscatter.mul(float(1).sub(exp(path.mul(-0.21))))).toVar();
    // light through wave crests
    body.addAssign(vec3(0.02, 0.3, 0.26).mul(sunC).mul(pow(saturate(dot(V, (F.sunDir as N).negate().add(N3.mul(0.35)))), 4)).mul(0.25));
    // --- reflection: SSR with sky fallback
    const R0 = reflect(V.negate(), N3), R = normalize(vec3(R0.x, abs(R0.y).add(0.015), R0.z)).toVar(), clear = sky.sky(R), refl: N = sky.clouds(R, clear).toVar();
    if (q.ssrSteps > 0) {
      const Rv = cameraViewMatrix.transformDirection(R), o = positionView, len = max(wz.negate().mul(1.6), 14), noise = interleavedGradientNoise(screenCoordinate.xy.add((F.time as N).mul(60).mod(64).floor().mul(5.588))), prev = float(0).toVar();
      Loop({ start: 0, end: q.ssrSteps, type: 'int', name: 's' }, ({ s: i }: N) => {
        const f = float(i).add(noise).add(0.4).div(q.ssrSteps), d = f.mul(f).mul(len), pv = o.add(Rv.mul(d)).toVar();
        If(pv.z.greaterThan(-0.4), () => { Break(); });
        const suv: N = getScreenPosition(pv as N, cameraProjectionMatrix as N).toVar();
        If(suv.x.lessThan(0).or(suv.x.greaterThan(1)).or(suv.y.lessThan(0)).or(suv.y.greaterThan(1)), () => { Break(); });
        const sz = viewZAt(suv), delta = sz.sub(pv.z).toVar();
        If(delta.greaterThan(0.02).and(delta.lessThan(d.sub(prev).mul(1.6).add(0.5))).and(sz.greaterThan(-1800)), () => {
          const e = smoothstep(0, 0.12, suv.x).mul(smoothstep(1, 0.88, suv.x)).mul(smoothstep(0, 0.1, suv.y)).mul(smoothstep(1, 0.95, suv.y));
          refl.assign(mix(refl, colorAt(suv), e)); Break();
        });
        prev.assign(d);
      });
    }
    const dist = wz.negate(), nv = saturate(dot(N3, V)), fres = float(0.02).add(pow(nv.oneMinus(), 5).mul(0.98)).mul(mix(1, 0.72, smoothstep(20, 400, dist))).min(0.8);
    // --- foam: shoreline intersection + wake
    const shore = max(wz.sub(straight), 0).mul(rayScale), fn = masks.sample(p.xz.mul(tile(230)).add(N3.xz.mul(0.06)).add((F.time as N).mul(0.01))).b;
    const line = smoothstep(0.75, 0.0, shore).mul(smoothstep(0.5, 0.86, fn.add(smoothstep(0.34, 0, shore).mul(0.55)))).mul(smoothstep(380, 120, dist)), foam = saturate(line.add(s.z).add(s.w.mul(0.7))).toVar();
    const lit = sunC.mul(sunUp).mul(0.17).add(skyC.mul(0.42)), out = mix(mix(body, refl, fres), lit.mul(vec3(0.95, 1, 1)), foam.mul(0.92)).toVar();
    if (occlusion) out.mulAssign(mix(0.45, 1, occlusion));
    return vec4(out, foam);
  })().toVar();

  m.normalNode = transformNormalToView(N3); m.colorNode = vec4(vec3(shade.a.mul(0.12)), 1); m.roughnessNode = mix(mix(0.09, 0.22, smoothstep(30, 500, positionView.z.negate())), 0.95, shade.a); m.metalnessNode = float(0); m.emissiveNode = shade.rgb;
  const main = new Mesh(geo, m); main.name = 'Agua'; main.renderOrder = 10; main.receiveShadow = true; main.frustumCulled = false; main.layers.set(LAYER_BEAUTY);
  // the pre-pass only needs depth, normal and motion: a cheap stand-in on its own layer
  const pm = new MeshBasicNodeMaterial(); pm.name = 'Water prepass'; pm.userData.scrolls = true; pm.fog = false; pm.normalNode = transformNormalToView(vec3(0, 1, 0)); pm.colorNode = vec4(0, 0, 0, 1);
  const pre = new Mesh(geo, pm); pre.name = 'Agua prepass'; pre.frustumCulled = false; pre.layers.set(LAYER_PREPASS);
  return { main, pre, dispose() { geo.dispose(); m.dispose(); pm.dispose(); } };
}
