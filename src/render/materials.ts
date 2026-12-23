import { DoubleSide, FrontSide, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PhysicalLightingModel, type Texture } from 'three/webgpu';
import { BRDF_Lambert, reflect, cameraPosition, Fn, abs, attribute, cameraViewMatrix, cos, diffuseColor, dot, exp, float, fract, fwidth, int, interleavedGradientNoise, luminance, max, mix, normalFlat, normalMap, normalView, normalWorldGeometry, normalize, positionGeometry, positionLocal, positionViewDirection, positionWorld, pow, saturate, screenCoordinate, sin, smoothstep, specularColor, specularColorBlended, specularF90, sqrt, texture, transformNormalToView, uniform, uv, varying, vec2, vec3, vec4, vertexColor, vertexStage } from './tsl.ts';
import { RIVERS, riverHeight } from '../world/river.ts';
import { blend, ground, scan, variation, type ScanId, type Surface } from './surface.ts';
import type { PhaseId } from '../sim/phases.ts';
import { F, SCROLL_PERIOD, trackPosition, type N } from './frame.ts';

export interface Textures { waterA: Texture; masks: Texture; /** Tileable foam field and splash flipbook, see tools/assets/splash.mjs. */ foam: Texture; splash: Texture; albedo: Texture; relief: Texture; scanned: Maps }
/** Colour (with cavities) and normal.xy + roughness of a photo-scanned model, on its own texture layout. */
export interface Maps { color: Texture; relief: Texture }
/** Layer order of escaneado_*.ktx2, with the grade that brings each scan into the river's light. */
export const SCANNED = { pedra0: { layer: 0, tint: [1.5, 1.3, 1.1] }, pedra1: { layer: 1, tint: [1.6, 1.35, 1.15] }, tora: { layer: 2, tint: [1.7, 1.5, 1.3] } } as const;
const tile = (n: number): number => n / SCROLL_PERIOD;

/** Animated caustics: two scrolling layers, min-combined, focused by depth. */
export const caustics: N = (masks: N, p: N, depth: N) => {
  const a = masks.sample(p.xz.mul(tile(200)).add(vec2((F.time as N).mul(0.03), (F.time as N).mul(0.021)))).a, b = masks.sample(p.xz.mul(tile(163)).sub(vec2((F.time as N).mul(0.024), (F.time as N).mul(-0.017)))).a;
  return a.min(b).mul(3.4).add(a.mul(b).mul(4)).mul(smoothstep(0.02, 0.5, depth)).mul(smoothstep(7, 1, depth));
};

export interface PropOptions { scan?: ScanId; /** Second scan settling on upward faces, and how much of them it takes. */ top?: ScanId; cover?: number; /** Metres per colour band and band strength, for sedimentary rock. */ band?: number; strata?: number; /** 0 = the photo's own colour, 1 = the model's paint. */ paint?: number; repeats?: number; bump?: number; /** Vegetation seen from afar: no sheen at grazing angles. */ matte?: boolean }
/** Rock, bark and gold: scanned PBR detail over the model's painted tones, a dark wet band at the waterline and caustics under it. */
export function propMaterial(t: Textures, { scan: id = 'rock', top, cover = 0.5, band = 0.5, strata = 0, paint = 0.7, repeats = 330, bump = 1.1, matte = false }: PropOptions = {}): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial(); m.name = 'Prop'; m.userData.scrolls = true;
  const p = trackPosition, masks = texture(t.masks) as N, rm = uv(), n = normalWorldGeometry, stone = rm.y.oneMinus(), vc = (vertexColor() as N).rgb, blot = masks.sample(vec2(p.x.add(p.z.mul(0.6)), p.y.add(p.z.mul(0.25))).mul(tile(59))).g;
  const s = scan(t.albedo, t.relief, id, p, n, repeats, bump), tone = mix(vec3(luminance(vc)), vc, 0.86).mul(0.8); let color: N = mix(s.color, variation(s, id).mul(tone), paint), rough: N = s.rough, normal: N = s.normal;
  if (strata > 0) { const phase = p.y.div(band).add(blot.mul(1.6)), layers = mix(vec3(0.62, 0.48, 0.42), vec3(1.12, 1.06, 0.98), smoothstep(-0.35, 0.5, sin(phase.mul(6.2832)))).mul(mix(1, 0.84, smoothstep(0.2, 0.9, sin(phase.mul(16.3))))); color = color.mul(mix(vec3(1), layers, smoothstep(0.85, 0.5, n.y).mul(strata))); }
  if (top) { const g = scan(t.albedo, t.relief, top, p, n, repeats, bump), k = smoothstep(0.35, 0.65, n.y.mul(0.75).add(blot.sub(0.5).mul(1.3)).add(cover - 0.5)); color = mix(color, g.color, k); rough = mix(rough, g.rough, k); normal = mix(normal, g.normal, k); }
  if (matte) color = color.mul(mix(vec3(0.2, 0.26, 0.2), vec3(0.62, 0.66, 0.42), masks.sample(vec2(p.x.add(p.y), p.z.sub(p.y.mul(0.7))).mul(tile(137))).g)); // leaf clumps
  const wet = smoothstep(0.5, 0.05, p.y.add(blot.mul(0.3)).add(sin(p.x.mul(2).add((F.time as N).mul(1.3))).mul(0.03))).mul(stone), base = mix(vc, color.mul(blot.mul(0.5).add(0.76)), stone).mul(mix(1, 0.42, wet)).toVar();
  m.colorNode = vec4(base, 1); m.normalNode = transformNormalToView(normalize(mix(n, normal, stone.mul(mix(1, 0.75, wet))))); if (matte) dull(m); m.roughnessNode = matte ? float(1) : mix(mix(rm.x, rough, stone), 0.13, wet.mul(0.9)).clamp(0.05, 1); m.metalnessNode = rm.y;
  m.emissiveNode = base.mul(caustics(masks, p, max(p.y.negate(), 0))).mul(F.sunColor as N).mul(saturate((F.sunDir as N).y)).mul(0.16).add(vec3(1, 0.55, 0.13).mul(rm.y).mul(sin((F.time as N).mul(3)).mul(0.08).add(0.3)));
  return m;
}

/** Photogrammetry: the photo carries the detail, so the shader only grades it, wets the waterline and, on canyon walls, adds what the river leaves behind. */
export function scannedMaterial(t: Textures, maps: Maps, { layer, tint = [1, 1, 1], wall = false }: { layer?: number; tint?: readonly number[]; wall?: boolean } = {}): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial(); m.name = wall ? 'Paredao' : 'Escaneado'; m.userData.scrolls = true; const masks = texture(t.masks) as N, p = trackPosition, pick = (x: Texture): N => { const n = texture(x, uv()) as N; return layer === undefined ? n : n.depth(int(layer)); };
  const photo = pick(maps.color).rgb, d = pick(maps.relief).rgb.toVar(), xy = d.xy.mul(2).sub(1), blot = masks.sample(vec2(p.x.add(p.z.mul(0.6)), p.y.add(p.z.mul(0.25))).mul(tile(59))).g; let color: N = mix(vec3(luminance(photo)), photo, wall ? 1.25 : 1.1).max(0).mul(vec3(tint[0], tint[1], tint[2])), rough: N = d.z;
  if (wall) {
    // broad iron-red and ochre beds, desert varnish running down from the ledges, and the pale band left by the reservoir
    const along = p.z.add(p.x.mul(0.35)), bed = masks.sample(vec2(along.mul(tile(5)), p.y.mul(0.021).add(blot.mul(0.03)))).g, run = masks.sample(vec2(along.mul(tile(83)), p.y.mul(0.0055))).g, high = smoothstep(4, 16, p.y);
    color = color.mul(mix(vec3(0.86, 0.78, 0.74), vec3(1.2, 1.02, 0.86), smoothstep(0.34, 0.62, bed))).mul(mix(1, 0.52, smoothstep(0.56, 0.72, run).mul(high))); color = mix(color, vec3(luminance(color)).mul(vec3(1.75, 1.6, 1.4)).add(0.02), smoothstep(2.6, 0.9, p.y.add(blot.mul(1.2))).mul(0.62));
  }
  const wet = smoothstep(0.55, 0.05, p.y.add(blot.mul(0.35)).add(sin(p.x.mul(2).add((F.time as N).mul(1.3))).mul(0.03))), base = color.mul(blot.mul(0.4).add(0.8)).mul(mix(1, 0.4, wet)).toVar();
  m.colorNode = vec4(base, 1); m.normalNode = normalMap(vec3(xy, sqrt(saturate(float(1).sub(dot(xy, xy))))).mul(0.5).add(0.5), vec2(wall ? 1.25 : 1.1)); m.roughnessNode = mix(rough.max(0.55), 0.14, wet.mul(0.9)); m.metalnessNode = float(0);
  m.emissiveNode = base.mul(caustics(masks, p, max(p.y.negate(), 0))).mul(F.sunColor as N).mul(saturate((F.sunDir as N).y)).mul(0.16); return m;
}

/** Soap-thin bubble of water: around the powers on the river, and around the runner while the shield lasts. */
export function bubbleMaterial(t: Textures): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false }); m.name = 'Bolha'; const n = normalWorldGeometry, V = normalize(cameraPosition.sub(positionWorld)), rim = pow(saturate(dot(n, V)).oneMinus(), 2.4), swirl = (texture(t.masks) as N).sample(vec2(n.x.mul(0.21).add((F.time as N).mul(0.03)), n.y.mul(0.27).sub((F.time as N).mul(0.05)))).g, glint = pow(saturate(dot(reflect(V.negate(), n), F.sunDir as N)), 60);
  m.colorNode = vec4(mix(vec3(0.35, 0.85, 0.95), vec3(0.95, 0.8, 0.55), smoothstep(0.35, 0.65, swirl)).mul((F.skyColor as N).mul(1.4).add((F.sunColor as N).mul(0.1))).add((F.sunColor as N).mul(glint)), 1); m.opacityNode = saturate(rim.mul(0.62).add(0.03).add(glint)); return m;
}
/** Liquid gold for drops and arrows: lit from within so it reads against the sun, the shade and the foam alike. */
export function goldMaterial(): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial(); m.name = 'Ouro'; m.userData.scrolls = true; const V = normalize(cameraPosition.sub(positionWorld)), face = saturate(dot(normalWorldGeometry, V)), beat = sin((F.time as N).mul(5).add(positionWorld.z.mul(0.6))).mul(0.12).add(0.95);
  m.colorNode = vec4(1, 0.62, 0.12, 1); m.metalnessNode = float(1); m.roughnessNode = float(0.16); m.emissiveNode = mix(vec3(1.5, 0.98, 0.3), vec3(1, 0.36, 0.02), smoothstep(0.15, 0.85, face)).mul(beat).mul((F.skyColor as N).b.mul(0.9).add(0.35)); return m;
}
/** Where a boulder is about to land: a pulsing ring on the water with a curtain of light over it, so it also reads from a grazing camera. */
export function targetMaterial(): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }); m.name = 'Alvo'; m.colorNode = vec4(vec3(1, 0.2, 0.06).mul(1.5), 1); m.opacityNode = sin((F.time as N).mul(13)).mul(0.25).add(0.7).mul(pow(uv().y.oneMinus(), 1.6)); return m;
}

/** River bed, banks and the rolling land behind them, splatted from scans by height and moisture. */
export function riverbedMaterial(t: Textures, phase: PhaseId): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ side: DoubleSide }); /* the mirror camera sees banks from below */ m.name = 'Riverbed'; m.userData.scrolls = true; const masks = texture(t.masks) as N, z = (F.scroll as N).sub(positionLocal.z), x = positionLocal.x, R = RIVERS[phase];
  const height = (x: N, z: N): N => { const g = (n: number, l: number): N => masks.sample(vec2(x, z).mul(tile(n))).level(l).g.sub(0.5); return riverHeight(R, x, z).add(g(38, 1).mul(0.5)).add(g(150, 1).mul(0.2)); };
  const y0 = height(x, z), e = 0.9; m.positionNode = vec3(x, y0, positionLocal.z); const n = varying(normalize(vec3(y0.sub(height(x.add(e), z)), e, height(x, z.add(e)).sub(y0))));
  const p = trackPosition, blot = masks.sample(p.xz.mul(tile(57))).g, wide = masks.sample(p.xz.mul(tile(11))).g, wet = smoothstep(0.42, 0.03, p.y.add(blot.sub(0.5).mul(0.35))), G = (id: ScanId, r = 330): Surface => ground(t.albedo, t.relief, id, p, r, 1.1);
  const lawn = smoothstep(0.42, 0.6, blot.mul(0.6).add(wide.mul(0.4))), sand = G(phase === 'sao-francisco' ? 'sandstone' : 'soil'), land = phase === 'sao-francisco' ? blend(sand, G('soil', 290), lawn) : blend(sand, G('grass', 170), lawn.add(smoothstep(0.5, 1.6, p.y).mul(0.4)));
  const tint = { laguna: vec3(0.82, 0.8, 0.72), amazonia: vec3(0.52, 0.45, 0.36), 'sao-francisco': vec3(0.78, 0.6, 0.46) }[phase], far = smoothstep(60, 260, abs(p.x)), forest = vec3(0.035, 0.05, 0.02).mul(wide.mul(1.6).add(0.3)), base = mix(land.color.mul(tint), forest, far.mul(phase === 'sao-francisco' ? 0.35 : 0.8)).mul(blot.mul(0.6).add(0.7)).mul(mix(1, 0.4, wet)).mul(R.talus ? mix(vec3(1), vec3(0.62, 0.42, 0.33), smoothstep(1.7, 3.4, p.y)) : vec3(1)).toVar();
  m.colorNode = vec4(base, 1); m.roughnessNode = mix(land.rough.max(0.6), 0.5, wet); m.metalnessNode = float(0); m.normalNode = transformNormalToView(normalize(n.add(land.normal))); m.emissiveNode = base.mul(caustics(masks, p, p.y.negate())).mul(F.sunColor as N).mul(saturate((F.sunDir as N).y)).mul(0.14); return m;
}
/** Ranges on the horizon. They never get closer, so they live in camera space and only the haze changes. */
export function mountainMaterial(t: Textures): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial(); m.name = 'Serra'; m.userData.still = true; const p = positionLocal, n = normalWorldGeometry, vc = (vertexColor() as N).rgb, s = scan(t.albedo, t.relief, 'moss', p, n, 5, 1.3), sun = (texture(t.masks) as N).sample(p.xz.div(3300).add((F.time as N).mul(0.0006))).level(2).g;
  // patches of sunlight sliding over the slopes under broken cloud
  m.colorNode = vec4(vc.mul(luminance(variation(s, 'moss')).mul(0.6).add(0.4)).mul(smoothstep(0.42, 0.58, sun).mul(0.75).add(0.4)), 1); m.normalNode = transformNormalToView(s.normal); m.roughnessNode = float(0.95); m.metalnessNode = float(0); return m;
}
/** Leaf masses shadow themselves: without this, Fresnel turns every backlit crown white at grazing angles. */
function dull(m: MeshStandardNodeMaterial): void { (m as N).setupSpecular = () => { (specularColor as N).assign(vec3(0.02)); (specularColorBlended as N).assign(vec3(0.02)); (specularF90 as N).assign(0.05); }; }
/** Leaf cards: crown-shaped normals, light glowing through the blades, wind that grows with height. */
export function foliageMaterial(atlas: Texture, masks: Texture): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ side: DoubleSide }); m.name = 'Foliage'; m.userData.scrolls = true; dull(m); const tex = texture(atlas) as N, t = F.time as N, w = positionLocal, track = (F.scroll as N).sub(w.z);
  const gust = sin(track.mul((Math.PI * 2 * 24) / SCROLL_PERIOD).add(w.x.mul(0.21)).add(t.mul(1.3))), flutter = sin(track.mul((Math.PI * 2 * 260) / SCROLL_PERIOD).add(w.x.mul(2.3)).add(w.y.mul(1.9)).add(t.mul(4.1))), amp = smoothstep(0.2, 14, w.y); m.positionNode = w.add(vec3(gust.mul(0.22).mul(amp).add(flutter.mul(0.035)), flutter.mul(0.03), flutter.mul(0.03)));
  const mip = max(fwidth(uv().x), fwidth(uv().y)).mul(1024).log2().max(0); m.opacityNode = tex.a.mul(mip.mul(0.1).add(1)); /* hashed cut-off: minified needles average to partial coverage, which TRAA resolves into soft edges */ m.alphaTestNode = mix(0.42, interleavedGradientNoise(screenCoordinate.xy.add((F.time as N).mul(60).mod(64).floor().mul(5.588))).mul(0.8).add(0.1), saturate(mip.sub(0.5).mul(0.6)).mul(F.hashed as N)); const raw = tex.rgb.mul((vertexColor() as N).rgb), age = (texture(masks) as N).sample(vec2(w.x.add(w.z.mul(0.7)), w.y).mul(0.11)).g, c = mix(vec3(luminance(raw)), raw, 0.8).mul(mix(vec3(0.62, 0.7, 0.55), vec3(1.05, 0.92, 0.62), smoothstep(0.35, 0.7, age))).mul(0.62).toVar(); m.colorNode = c; m.roughnessNode = float(0.92); m.metalnessNode = float(0); m.normalNode = transformNormalToView(normalWorldGeometry);
  const V: N = positionViewDirection, L: N = cameraViewMatrix.transformDirection(F.sunDir as N), through = pow(saturate(dot(V, L.negate())), 5).mul(0.42).add(pow(saturate(dot(V, L.negate())), 2).mul(0.2)).add(0.03); m.emissiveNode = c.mul(c.add(0.35)).mul(vec3(1.75, 1.9, 0.6)).mul(F.sunColor as N).mul(through).mul(0.24).mul(luminance((vertexColor() as N).rgb).clamp(0.2, 1)); return m;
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
/** Wrapped diffuse: skin and cloth let light bleed past the terminator, the way scattering materials do. */
class WrappedPhysicalLightingModel extends (PhysicalLightingModel as N) {
  direct(input: N, builder: N): void {
    const { lightDirection, lightColor, reflectedLight } = input, before = reflectedLight.directDiffuse.toVar();
    super.direct(input, builder);
    const nl = dot(normalView, lightDirection), ramp = saturate(nl.add(0.16).div(1.16));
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
  (m as N).setupLightingModel = () => new (WrappedPhysicalLightingModel as N)();
  m.colorNode = vec4(mix(vec3(luminance(c)), c, 0.84).mul(0.9), 1); m.roughnessNode = rm.x.clamp(0.05, 1); m.metalnessNode = rm.y;
  const nv = saturate(dot(normalView, positionViewDirection)), sunView: N = cameraViewMatrix.transformDirection(F.sunDir as N), edge = smoothstep(0.62, 0.82, nv.oneMinus()), side = saturate(dot(normalView, sunView).mul(0.5).add(0.62));
  m.emissiveNode = (F.sunColor as N).mul(0.13).mul(pow(saturate(dot(positionViewDirection, sunView.negate()).add(0.35)), 2)).add((F.skyColor as N).mul(0.12)).mul(edge).mul(side).mul(c.add(0.12)).mul(rim).add(vec3(1, 0.2, 0.15).mul(heroFlash).mul(0.6));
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
