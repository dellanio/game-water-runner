import { DoubleSide, FrontSide, MeshStandardNodeMaterial, PhysicalLightingModel, type Texture } from 'three/webgpu';
import { BRDF_Lambert, Fn, abs, exp, normalFlat, attribute, cameraViewMatrix, diffuseColor, dot, float, fract, fwidth, max, mix, normalView, normalWorldGeometry, normalize, positionViewDirection, pow, saturate, sin, smoothstep, sqrt, texture, transformNormalToView, uniform, uv, varying, vec2, vec3, vec4, vertexColor, vertexStage, positionLocal, cos, luminance, positionGeometry, positionWorld } from './tsl.ts';
import { RIVERS, riverHeight } from '../world/river.ts';
import type { PhaseId } from '../sim/phases.ts';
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
export function propMaterial(t: Textures, band = 0.5, strata = 1): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial(); m.name = 'Prop'; m.userData.scrolls = true;
  const p = trackPosition, rock = texture(t.rock), masks = texture(t.masks) as N, rm = uv(), n = normalWorldGeometry, stone = rm.y.oneMinus();
  const cav = masks.sample(vec2(p.x.add(p.z), p.y).mul(tile(340))).r, wet = smoothstep(0.42, 0.04, p.y.add(sin(p.x.mul(2).add((F.time as N).mul(1.3))).mul(0.05))).mul(stone);
  const warp = masks.sample(vec2(p.x.add(p.z.mul(0.7)), p.y.mul(2)).mul(tile(Math.max(1, Math.round(60 / band))))).g, phase = p.y.div(band).add(warp.mul(2.2)), b1 = smoothstep(-0.35, 0.5, sin(phase.mul(6.2832))), b2 = smoothstep(0.2, 0.9, sin(phase.mul(16.3)));
  const layers = mix(vec3(0.72, 0.52, 0.47), vec3(1.12, 1.08, 1), b1).mul(mix(1, 0.86, b2)), upright = smoothstep(0.85, 0.5, n.y);
  const base = (vertexColor() as N).rgb.mul(mix(vec3(1), layers, stone.mul(upright).mul(strata))).mul(mix(1, cav.mul(0.85).add(0.62), stone)).mul(mix(1, 0.66, wet));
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
/** River bed and banks: mud and leaf litter in the forest, pale and red sand in the canyon. */
export function riverbedMaterial(t: Textures, phase: Exclude<PhaseId, 'laguna'>): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial(); m.name = 'Riverbed'; m.userData.scrolls = true; const masks = texture(t.masks) as N, sand = texture(t.sand) as N, z = (F.scroll as N).sub(positionLocal.z), x = positionLocal.x, forest = phase === 'amazonia';
  const lump = masks.sample(vec2(x, z).mul(tile(38))).level(1).g.sub(0.5), small = masks.sample(vec2(x, z).mul(tile(150))).level(1).g.sub(0.5); m.positionNode = vec3(x, riverHeight(RIVERS[phase], x, z).add(lump.mul(forest ? 0.8 : 0.5)).add(small.mul(0.18)), positionLocal.z);
  const p = trackPosition, s = sand.sample(p.xz.mul(tile(230))).xyz.mul(2).sub(1), blot = masks.sample(p.xz.mul(tile(57))).g, fine = masks.sample(p.xz.mul(tile(310))).r, wet = smoothstep(0.35, 0.02, p.y);
  const land = forest ? mix(vec3(0.16, 0.095, 0.045), vec3(0.09, 0.15, 0.035), smoothstep(0.42, 0.62, blot)) : mix(vec3(0.62, 0.36, 0.19), vec3(0.5, 0.4, 0.17), smoothstep(0.5, 0.66, blot)), below = forest ? vec3(0.3, 0.2, 0.09) : vec3(0.6, 0.5, 0.33), base = mix(below, land, smoothstep(0.05, forest ? 0.4 : 0.9, p.y)).mul(fine.mul(0.8).add(0.65)).mul(mix(1, 0.6, wet)).toVar();
  m.colorNode = vec4(base, 1); m.roughnessNode = mix(0.95, 0.45, wet.mul(smoothstep(-0.05, 0.03, p.y))); m.metalnessNode = float(0); m.normalNode = transformNormalToView(normalize(vec3(s.x.mul(0.7), 1, s.y.mul(0.7)))); m.emissiveNode = base.mul(caustics(masks, p, p.y.negate())).mul(F.sunColor as N).mul(saturate((F.sunDir as N).y)).mul(forest ? 0.07 : 0.16); return m;
}
/** Leaf cards: crown-shaped normals, light glowing through the blades, wind that grows with height. */
export function foliageMaterial(atlas: Texture): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ side: DoubleSide }); m.name = 'Foliage'; m.userData.scrolls = true; const tex = texture(atlas) as N, t = F.time as N, w = positionLocal, track = (F.scroll as N).sub(w.z);
  const gust = sin(track.mul((Math.PI * 2 * 24) / SCROLL_PERIOD).add(w.x.mul(0.21)).add(t.mul(1.3))), flutter = sin(track.mul((Math.PI * 2 * 260) / SCROLL_PERIOD).add(w.x.mul(2.3)).add(w.y.mul(1.9)).add(t.mul(4.1))), amp = smoothstep(0.2, 14, w.y); m.positionNode = w.add(vec3(gust.mul(0.22).mul(amp).add(flutter.mul(0.035)), flutter.mul(0.03), flutter.mul(0.03)));
  const mip = max(fwidth(uv().x), fwidth(uv().y)).mul(1024).log2().max(0); m.opacityNode = tex.a.mul(mip.mul(0.16).add(1)); m.alphaTest = 0.42; const c = tex.rgb.mul((vertexColor() as N).rgb).toVar(); m.colorNode = c; m.roughnessNode = float(0.62); m.metalnessNode = float(0); m.normalNode = transformNormalToView(normalWorldGeometry);
  const V: N = positionViewDirection, L: N = cameraViewMatrix.transformDirection(F.sunDir as N), through = pow(saturate(dot(V, L.negate())), 3).mul(0.5).add(0.12); m.emissiveNode = c.mul(vec3(1.15, 1.25, 0.45)).mul(F.sunColor as N).mul(through).mul(0.16).mul(luminance((vertexColor() as N).rgb).clamp(0.2, 1)); return m;
}
export type Motion = 'idle' | 'flap' | 'snake' | 'swim' | 'dolphin';
/** Animals. Regular meshes (not instanced), so motion happens in object space; every individual gets its own beat through userData.beat. */
export function faunaMaterial(t: Textures, motion: Motion, { coat = 1, joint = 0.3, root = 0.05, rate = 7, swing = 0.55, lift = 0.12 } = {}): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ side: motion === 'flap' ? DoubleSide : FrontSide }); m.name = 'Fauna'; m.userData.scrolls = true; const p = positionLocal, T: N = (F.time as N).add((uniform(0) as N).onObjectUpdate(({ object }: N) => object.userData.beat ?? 0)), rm = uv();
  if (motion === 'flap') { const s = abs(p.x), w = max(s.sub(root), 0), q = T.mul(rate), glide = smoothstep(-0.2, 0.5, sin(T.mul(0.55))), a1 = sin(q).mul(swing).mul(glide.mul(0.85).add(0.15)).add(lift), a2 = sin(q.sub(1.15)).mul(swing).mul(0.75).mul(glide.mul(0.85).add(0.15)).sub(lift * 0.8), i = w.min(joint), o = max(w.sub(joint), 0); m.positionNode = vec3(p.x.sign().mul(s.min(root).add(cos(a1).mul(i)).add(cos(a1.add(a2)).mul(o))), p.y.add(sin(a1).mul(i)).add(sin(a1.add(a2)).mul(o)).sub(sin(q).mul(glide).mul(0.03)), p.z); }
  if (motion === 'snake') m.positionNode = p.add(vec3(0, sin(p.x.mul(1.5).sub(T.mul(1.9))).mul(0.045), sin(p.x.mul(1.05).sub(T.mul(1.5))).mul(0.2).mul(smoothstep(5.4, 2.5, p.x))));
  if (motion === 'swim') m.positionNode = p.add(vec3(sin(p.z.mul(2.1).add(T.mul(rate))).mul(max(p.z.mul(root).add(0.1), 0).pow(1.5)).mul(swing), 0, 0)); if (motion === 'dolphin') m.positionNode = p.add(vec3(0, sin(p.z.mul(2.2).add(T.mul(rate))).mul(max(p.z.add(0.2), 0)).mul(swing), 0));
  if (motion === 'idle') { const h = smoothstep(root, joint, p.z.negate()); m.positionNode = p.add(vec3(sin(T.mul(0.43)).mul(h).mul(0.05), sin(T.mul(0.7)).mul(h).mul(0.035).add(sin(T.mul(1.9)).mul(p.y).mul(0.006)), 0)); }
  const g = varying(positionGeometry), strand = (texture(t.masks) as N).sample(vec2(g.z.mul(1.6), g.y.add(g.x.mul(0.7)).mul(6))).r, base = (vertexColor() as N).rgb.mul(mix(1, strand.mul(1.1).add(0.55), coat * 0.7)).toVar(), wet = smoothstep(0.16, 0.02, positionWorld.y); m.colorNode = vec4(base.mul(mix(1, 0.7, wet)), 1); m.roughnessNode = mix(rm.x, 0.15, wet).clamp(0.05, 1); m.metalnessNode = float(0);
  // short fur catches the sky at grazing angles
  m.emissiveNode = base.mul(F.skyColor as N).mul(pow(saturate(dot(normalView, positionViewDirection)).oneMinus(), 3)).mul(0.5 * coat); return m;
}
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
    const nl = dot(normalView, lightDirection), ramp = smoothstep(-0.18, 0.3, nl).mul(0.62).add(smoothstep(0.35, 0.75, nl).mul(0.3));
    reflectedLight.directDiffuse.assign(before.add(lightColor.mul(ramp).mul((BRDF_Lambert as N)({ diffuseColor: diffuseColor.rgb }))));
  }
}
export const heroFlash = uniform(0);
/** Íris's outfit, drawn per pixel in the rest pose so seams stay crisp at any distance. `p` is the unposed position in metres. */
const runnerPaint: N = Fn(([base, p]: N[]) => {
  const c = base.toVar(), s = abs(p.x), y = p.y, z = p.z, dir = vec2(0.655, -0.755), a = dot(vec2(s.sub(0.165), y.sub(1.345)), dir);
  const ink = (d: N, half: number, color: N, mask: N): void => { const w = max(fwidth(d), 0.0004); c.assign(mix(c, color, smoothstep(w.mul(0.75).add(half), max(float(half).sub(w.mul(0.75)), 0), abs(d)).mul(mask.select(1, 0)))); };
  const area = (d: N, color: N, mask: N): void => { const w = max(fwidth(d), 0.0004); c.assign(mix(c, color, smoothstep(w.negate(), w, d).mul(mask.select(1, 0)))); };
  const coral = vec3(1, 0.069, 0.03), deep = vec3(0.45, 0.018, 0.026), navy = vec3(0.009, 0.019, 0.078), blue = vec3(0.022, 0.05, 0.2), white = vec3(0.91, 0.88, 0.8), gold = vec3(1, 0.46, 0.028);
  const arm = s.greaterThan(0.168).and(y.lessThan(1.4)), torso = arm.not().and(y.lessThan(1.392)), leg = torso.and(y.greaterThan(0.142)), foot = y.lessThan(0.142);
  // jacket over the bodysuit
  area(y.sub(1.118), coral, torso); area(float(1.118).sub(y), navy, leg); const yoke = y.sub(1.318).add(s.mul(0.22)); area(yoke, deep, torso); ink(yoke, 0.0035, white, torso.and(y.greaterThan(1.2)));
  ink(y.sub(1.123), 0.007, white, torso); ink(s, 0.0035, gold, torso.and(z.lessThan(0)).and(y.greaterThan(1.118))); ink(y.sub(1.19).sub(s.mul(0.6)), 0.007, white, torso.and(z.greaterThan(0)).and(yoke.lessThan(-0.012))); ink(y.sub(1.166).sub(s.mul(0.6)), 0.0035, gold, torso.and(z.greaterThan(0)));
  // bodysuit: contour panel, side stripe, knee band
  const curve = s.sub(float(0.088).sub(abs(y.sub(1.03)).mul(0.1)).add(smoothstep(0.95, 0.8, y).mul(0.02))); area(curve, blue, leg.and(y.greaterThan(0.79)).and(y.lessThan(1.116))); ink(curve, 0.0032, coral, leg.and(y.greaterThan(0.79)).and(y.lessThan(1.116)));
  ink(z.sub(0.006).sub(sin(y.mul(8)).mul(0.012)), 0.011, coral, leg.and(s.greaterThan(0.108)).and(y.lessThan(0.86))); area(float(0.79).sub(y).add(abs(z).mul(0.35)), navy, leg.and(s.lessThan(0.1085)).and(y.lessThan(0.83)));
  const knee = y.sub(0.585).sub(abs(z).mul(0.45)); ink(knee, 0.0035, gold, leg); ink(y.sub(0.2).add(z.mul(0.25)), 0.004, gold, leg); ink(y.sub(0.215).add(z.mul(0.25)), 0.0028, white, leg);
  // sleeve, cuff
  area(a.sub(0.205), navy, arm.and(a.lessThan(0.49))); ink(a.sub(0.198), 0.0065, white, arm); ink(a.sub(0.212), 0.0035, gold, arm); ink(a.sub(0.484), 0.005, gold, arm); ink(z.sub(0.004), 0.0045, white, arm.and(a.lessThan(0.19)).and(dot(vec2(s.sub(0.165), y.sub(1.345)), vec2(0.755, 0.655)).greaterThan(0)));
  // shoe
  const sole = y.lessThan(0.052), sl = z.add(0.028).sub(y.sub(0.06).mul(0.9)); area(y.sub(0.114), coral, foot); area(z.sub(0.05), deep, foot.and(sole.not())); ink(sl, 0.0055, coral, foot.and(sole.not()).and(y.lessThan(0.105))); ink(sl.add(0.022), 0.0055, coral, foot.and(sole.not()).and(y.lessThan(0.098)));
  return c;
});
/** Face painted per pixel over sculpted relief: eyes, lashes, brows, lips and a little blush. */
const facePaint: N = Fn(([base, p]: N[]) => {
  const skin = vec3(0.69, 0.3, 0.14), c = base.toVar(), s = abs(p.x), front = p.z.lessThan(-0.05).and(p.y.greaterThan(1.49)), w = max(fwidth(p.y).add(fwidth(p.x)), 0.0003);
  const put = (d: N, color: N, k = 1): void => { c.assign(mix(c, color, smoothstep(w, w.negate(), d).mul(k).mul(front.select(1, 0)))); }, ell = (cx: number, cy: number, rx: number, ry: number): N => vec2(s.sub(cx).div(rx), p.y.sub(cy).div(ry)).length().sub(1).mul(Math.min(rx, ry));
  c.assign(mix(c, skin, front.select(1, 0))); c.assign(mix(c, vec3(0.62, 0.17, 0.1), exp(vec2(s.sub(0.046).div(0.02), p.y.sub(1.55).div(0.014)).length().pow(2).negate()).mul(0.4).mul(front.select(1, 0))));
  const arc = (x0: number, x1: number, y: N, half: N): N => max(abs(p.y.sub(y)).sub(half), max(float(x0).sub(s), s.sub(x1))), u = s.sub(0.033).div(0.021);
  const lid = float(1.5945).sub(u.mul(u).mul(0.0085)).add(u.mul(0.0015)), low = float(1.569).add(u.mul(u).mul(0.007)).add(u.mul(0.002)), eye = max(max(p.y.sub(lid), low.sub(p.y)), abs(u).sub(1).mul(0.02));
  put(eye, vec3(0.86, 0.87, 0.86)); const iris = ell(0.0315, 1.5815, 0.0098, 0.0104), r = iris.div(0.0098).add(1); put(max(iris, eye), mix(vec3(0.02, 0.42, 0.5), vec3(0.004, 0.09, 0.14), smoothstep(0.35, 1, r).mul(smoothstep(1.578, 1.59, p.y).mul(0.6).add(0.4)))); put(max(ell(0.0315, 1.5815, 0.0047, 0.005), eye), vec3(0.004, 0.004, 0.006)); put(max(ell(0.0285, 1.5865, 0.0026, 0.0026), eye), vec3(1.6));
  put(arc(0.0125, 0.0565, lid.add(0.0012), float(0.0012).add(smoothstep(0.012, 0.05, s).mul(0.0016))), vec3(0.012, 0.008, 0.009)); put(arc(0.016, 0.053, low.sub(0.0006), float(0.0004)), vec3(0.2, 0.06, 0.04), 0.7); put(arc(0.016, 0.052, lid.add(0.0062), float(0.0004)), vec3(0.25, 0.09, 0.05), 0.7);
  put(arc(0.015, 0.058, float(1.6115).add(s.sub(0.015).mul(0.27)).sub(max(s.sub(0.043), 0).mul(0.75)), float(0.0031).sub(s.sub(0.015).mul(0.045))), vec3(0.13, 0.06, 0.035), 0.92);
  const top = float(1.5335).sub(s.mul(0.31)).sub(exp(s.div(0.003).pow(2).negate()).mul(0.0014)), bot = float(1.5145).add(s.mul(s).mul(25)); put(max(max(p.y.sub(top), bot.sub(p.y)), s.sub(0.0215)), vec3(0.42, 0.075, 0.062), 0.88); put(arc(-1, 0.021, float(1.5247).add(s.mul(0.06)), float(0.0006)), vec3(0.09, 0.012, 0.012), 0.9);
  put(ell(0.0062, 1.5505, 0.0026, 0.0014), vec3(0.22, 0.06, 0.03), 0.7);
  return c;
});
export function runnerMaterial(): MeshStandardNodeMaterial {
  const m = characterMaterial(), tag = uv().y, p = varying(attribute('rest', 'vec3')), fabric = smoothstep(0.012, 0.018, tag).mul(smoothstep(0.032, 0.026, tag)), hair = smoothstep(0.038, 0.044, tag).mul(smoothstep(0.062, 0.056, tag)), base = (vertexColor() as N).rgb;
  m.name = 'Iris'; const near = smoothstep(0.0022, 0.0006, fwidth(p.y)), knit = sin(p.y.mul(2600)).mul(sin(p.x.add(p.z).mul(2600))).mul(near);
  const skin = smoothstep(0.066, 0.072, tag).mul(smoothstep(0.095, 0.088, tag)), paint = mix(mix(base, runnerPaint(base, p).mul(knit.mul(0.12).add(1)), fabric), facePaint(base, p), skin); m.colorNode = vec4(paint, 1); m.metalnessNode = tag.greaterThan(0.1).select(tag, 0);
  // hair: two shifted anisotropic bands along the combed direction
  const T: N = cameraViewMatrix.transformDirection(vec3(0, -0.25, 0.97)), L: N = cameraViewMatrix.transformDirection(F.sunDir as N), H = normalize(L.add(positionViewDirection)), band = (shift: number, e: number): N => { const th = dot(normalize(T.add(normalView.mul(shift))), H); return pow(sqrt(max(float(1).sub(th.mul(th)), 0)), e); };
  m.emissiveNode = (m.emissiveNode as N).add((F.sunColor as N).mul(hair).mul(band(0.12, 90).mul(0.05).add(band(-0.1, 22).mul(0.035))).mul(saturate(dot(normalView, L).add(0.3))));
  return m;
}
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
  const m = new MeshStandardNodeMaterial({ side: DoubleSide }); m.name = 'Scarf'; m.normalNode = normalFlat; m.userData.still = true; const a: N = attribute('along', 'float'), w: N = attribute('across', 'float'), t = F.time as N, k = F.factor as N;
  const freq = k.mul(9).add(5), wave = sin(a.mul(7).sub(t.mul(freq))).mul(a).mul(mix(0.07, 0.13, k)), wave2 = sin(a.mul(4.3).sub(t.mul(freq.mul(0.8))).add(1.7)).mul(a).mul(mix(0.05, 0.16, k));
  const lift = mix(-0.75, 0.12, smoothstep(0.02, 0.45, k)), len = mix(0.75, 1.35, k);
  m.positionNode = anchor.add(vec3(wave2.add(w.mul(0.07).mul(a.mul(0.35).add(0.6))).sub((F.runner as N).x.sub((F.runnerPrev as N).x).mul(a).mul(3)), a.mul(len).mul(lift).add(wave).add(w.mul(sin(a.mul(5).sub(t.mul(freq)))).mul(0.012)), a.mul(len).mul(mix(0.35, 1, smoothstep(0.02, 0.4, k)))));
  const stripe = smoothstep(0.03, 0.05, abs(fract(a.mul(1)).sub(0.86)));
  m.colorNode = vec4(mix(vec3(0.95, 0.93, 0.85), vec3(1, 0.47, 0.03), stripe), 1); m.roughnessNode = float(0.8); m.emissiveNode = vec3(0.12, 0.045, 0).mul(vertexStage(a) as N);
  return m;
}
