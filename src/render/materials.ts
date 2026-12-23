import { DoubleSide, MeshStandardNodeMaterial, PhysicalLightingModel, type Texture } from 'three/webgpu';
import { BRDF_Lambert, Fn, abs, attribute, cameraViewMatrix, diffuseColor, dot, float, fract, max, mix, normalView, normalWorldGeometry, normalize, positionViewDirection, pow, saturate, sin, smoothstep, texture, transformNormalToView, uniform, uv, vec2, vec3, vec4, vertexColor, vertexStage, positionLocal } from './tsl.ts';
import { F, SCROLL_PERIOD, trackPosition, type N } from './frame.ts';

export interface Textures { waterA: Texture; waterB: Texture; rock: Texture; sand: Texture; masks: Texture }
const tile = (n: number): number => n / SCROLL_PERIOD;

/** Triplanar normal in track space, whiteout blend. Texel density is constant across every rock. */
const triplanar: N = (map: N, p: N, n: N, s: number, k: number) => Fn(() => {
  const w = pow(abs(n), 4).toVar(); w.divAssign(w.x.add(w.y).add(w.z));
  const t = (q: N): N => map.sample(q.mul(s)).xyz.mul(2).sub(1);
  const a = t(p.zy), b = t(p.xz), c = t(p.xy);
  return normalize(n.add(vec3(0, a.y, a.x).mul(w.x).add(vec3(b.x, 0, b.y).mul(w.y)).add(vec3(c.x, c.y, 0).mul(w.z)).mul(k)));
})();

/** Animated caustics: two scrolling layers, min-combined, focused by depth. */
export const caustics: N = (masks: N, p: N, depth: N) => {
  const a = masks.sample(p.xz.mul(tile(200)).add(vec2((F.time as N).mul(0.03), (F.time as N).mul(0.021)))).a, b = masks.sample(p.xz.mul(tile(163)).sub(vec2((F.time as N).mul(0.024), (F.time as N).mul(-0.017)))).a;
  return a.min(b).mul(3.4).add(a.mul(b).mul(4)).mul(smoothstep(0.02, 0.5, depth)).mul(smoothstep(7, 1, depth));
};

/** Sandstone and gold props: vertex paint + tiling PBR detail + wet band + underwater caustics. */
export function propMaterial(t: Textures, band = 0.5): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial(); m.name = 'Prop'; m.userData.scrolls = true;
  const p = trackPosition, rock = texture(t.rock), masks = texture(t.masks) as N, rm = uv(), n = normalWorldGeometry, stone = rm.y.oneMinus();
  const cav = masks.sample(vec2(p.x.add(p.z), p.y).mul(tile(340))).r, wet = smoothstep(0.42, 0.04, p.y.add(sin(p.x.mul(2).add((F.time as N).mul(1.3))).mul(0.05))).mul(stone);
  const warp = masks.sample(vec2(p.x.add(p.z.mul(0.7)), p.y.mul(2)).mul(tile(Math.max(1, Math.round(60 / band))))).g, phase = p.y.div(band).add(warp.mul(2.2)), b1 = smoothstep(-0.35, 0.5, sin(phase.mul(6.2832))), b2 = smoothstep(0.2, 0.9, sin(phase.mul(16.3)));
  const layers = mix(vec3(0.72, 0.52, 0.47), vec3(1.12, 1.08, 1), b1).mul(mix(1, 0.86, b2)), upright = smoothstep(0.85, 0.5, n.y);
  const base = (vertexColor() as N).rgb.mul(mix(vec3(1), layers, stone.mul(upright))).mul(mix(1, cav.mul(0.85).add(0.62), stone)).mul(mix(1, 0.66, wet));
  m.colorNode = vec4(base, 1);
  m.normalNode = transformNormalToView(mix(n, triplanar(rock, p, n, tile(300), 0.85), stone));
  m.roughnessNode = mix(rm.x.mul(mix(1, cav.mul(0.5).add(0.72), stone)), 0.16, wet).clamp(0.05, 1);
  m.metalnessNode = rm.y;
  const under = max(p.y.negate(), 0);
  m.emissiveNode = base.mul(caustics(masks, p, under)).mul(F.sunColor as N).mul(0.16).add(vec3(1, 0.62, 0.16).mul(rm.y).mul(sin((F.time as N).mul(3)).mul(0.12).add(0.5)));
  return m;
}

/** Lagoon floor: sandbars under the lanes falling away to deep water. */
export const seabedHeight: N = Fn(([x, z, masks]: N[]) => {
  const a = masks.sample(vec2(x, z).mul(tile(9))).level(2).g, b = masks.sample(vec2(x, z).mul(tile(38))).level(1).g, d = abs(x);
  const shelf = smoothstep(9, 46, d.add(a.sub(0.5).mul(38))).mul(4.6).add(smoothstep(60, 400, d).mul(9));
  return float(-1.05).sub(shelf).add(a.sub(0.5).mul(1.5)).add(b.sub(0.5).mul(0.55)).min(-0.45);
});
export function seabedMaterial(t: Textures): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial(); m.name = 'Seabed'; m.userData.scrolls = true;
  const masks = texture(t.masks) as N, sand = texture(t.sand) as N, z = (F.scroll as N).sub(positionLocal.z);
  m.positionNode = vec3(positionLocal.x, seabedHeight(positionLocal.x, z, masks), positionLocal.z);
  const p = trackPosition, depth = p.y.negate(), s = sand.sample(p.xz.mul(tile(230))).xyz.mul(2).sub(1), blot = masks.sample(p.xz.mul(tile(21))).g;
  const base = mix(vec3(0.86, 0.71, 0.49), vec3(0.5, 0.47, 0.36), smoothstep(1, 5, depth)).mul(blot.mul(0.55).add(0.72)).mul(mix(1, vec3(0.42, 0.55, 0.4), smoothstep(0.56, 0.7, blot).mul(0.7)));
  m.colorNode = vec4(base, 1); m.roughnessNode = float(0.95); m.metalnessNode = float(0);
  m.normalNode = transformNormalToView(normalize(vec3(s.x.mul(0.9), 1, s.y.mul(0.9))));
  m.emissiveNode = base.mul(caustics(masks, p, depth)).mul(F.sunColor as N).mul(saturate((F.sunDir as N).y)).mul(0.2);
  return m;
}

/** Physically based specular with a two-tone diffuse ramp: the character reads as drawn but sits in the same light. */
class ToonPhysicalLightingModel extends (PhysicalLightingModel as N) {
  direct(input: N, builder: N): void {
    const { lightDirection, lightColor, reflectedLight } = input, before = reflectedLight.directDiffuse.toVar();
    super.direct(input, builder);
    const nl = dot(normalView, lightDirection), ramp = smoothstep(-0.06, 0.1, nl).mul(0.62).add(smoothstep(0.42, 0.56, nl).mul(0.3));
    reflectedLight.directDiffuse.assign(before.add(lightColor.mul(ramp).mul((BRDF_Lambert as N)({ diffuseColor: diffuseColor.rgb }))));
  }
}
export const heroFlash = uniform(0);
export function characterMaterial(rim = 1): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial(); m.name = 'Character'; const rm = uv(), c = (vertexColor() as N).rgb;
  (m as N).setupLightingModel = () => new (ToonPhysicalLightingModel as N)();
  m.colorNode = vec4(c, 1); m.roughnessNode = rm.x.clamp(0.05, 1); m.metalnessNode = rm.y;
  const nv = saturate(dot(normalView, positionViewDirection)), sunView: N = cameraViewMatrix.transformDirection(F.sunDir as N), edge = smoothstep(0.62, 0.82, nv.oneMinus()), side = saturate(dot(normalView, sunView).mul(0.5).add(0.62));
  m.emissiveNode = (F.sunColor as N).mul(0.16).add(vec3(0.05, 0.3, 0.32)).mul(edge).mul(side).mul(c.add(0.25)).mul(rim).add(vec3(1, 0.2, 0.15).mul(heroFlash).mul(0.6));
  return m;
}
/** Rivals and vehicles: glossier, no toon ramp for hard surfaces. */
export function vehicleMaterial(): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial(); m.name = 'Vehicle'; const rm = uv(); m.colorNode = vec4((vertexColor() as N).rgb, 1); m.roughnessNode = rm.x.clamp(0.04, 1); m.metalnessNode = rm.y; return m;
}

/** Scarf ribbon, animated in the vertex stage. uv.x runs along its length. */
export function scarfMaterial(anchor: N): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ side: DoubleSide }); m.name = 'Scarf'; m.userData.still = true; const a: N = attribute('along', 'float'), w: N = attribute('across', 'float'), t = F.time as N, k = F.factor as N;
  const freq = k.mul(9).add(5), wave = sin(a.mul(7).sub(t.mul(freq))).mul(a).mul(mix(0.07, 0.13, k)), wave2 = sin(a.mul(4.3).sub(t.mul(freq.mul(0.8))).add(1.7)).mul(a).mul(mix(0.05, 0.16, k));
  const lift = mix(-0.75, 0.12, smoothstep(0.02, 0.45, k)), len = mix(0.75, 1.35, k);
  m.positionNode = anchor.add(vec3(wave2.add(w.mul(0.075).mul(a.mul(0.5).add(0.6))).sub((F.runner as N).x.sub((F.runnerPrev as N).x).mul(a).mul(3)), a.mul(len).mul(lift).add(wave).add(w.mul(sin(a.mul(5).sub(t.mul(freq)))).mul(0.03)), a.mul(len).mul(mix(0.35, 1, smoothstep(0.02, 0.4, k)))));
  const stripe = smoothstep(0.03, 0.05, abs(fract(a.mul(1)).sub(0.86)));
  m.colorNode = vec4(mix(vec3(0.95, 0.93, 0.85), vec3(1, 0.47, 0.03), stripe), 1); m.roughnessNode = float(0.8); m.emissiveNode = vec3(0.12, 0.045, 0).mul(vertexStage(a) as N);
  return m;
}
