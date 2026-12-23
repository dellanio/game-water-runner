import { DoubleSide, MeshStandardNodeMaterial } from 'three/webgpu';
import { attribute, cameraViewMatrix, cos, cross, dFdx, dFdy, dot, float, fract, fwidth, int, interleavedGradientNoise, inversesqrt, luminance, max, mix, normalMap, normalView, normalViewGeometry, normalize, positionView, positionViewDirection, positionWorld, pow, saturate, screenCoordinate, sin, smoothstep, sqrt, texture, uv, vec2, vec3, vec4 } from './tsl.ts';
import { heroFlash, wrapped, type Maps } from './materials.ts';
import { F, type N } from './frame.ts';

const sunView = (): N => cameraViewMatrix.transformDirection(F.sunDir as N);
/** Surface frame of a texture layout from screen derivatives, so it follows the skinning. */
function frame(st: N, n: N): { t: N; b: N } {
  const q0 = dFdx(positionView), q1 = dFdy(positionView), a = dFdx(st), b = dFdy(st), x = cross(q1, n), y = cross(n, q0), T = x.mul(a.x).add(y.mul(b.x)), B = x.mul(a.y).add(y.mul(b.y)), k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
  return { t: T.mul(k), b: B.mul(k) };
}
/** Silhouette light every character shares, plus the red flash of a hit. */
const edgeLight = (c: N, n: N, rim: number): N => {
  const nv = saturate(dot(n, positionViewDirection)), L = sunView(), edge = smoothstep(0.62, 0.86, nv.oneMinus()), side = saturate(dot(n, L).mul(0.5).add(0.62));
  return (F.sunColor as N).mul(0.13).mul(pow(saturate(dot(positionViewDirection, L.negate()).add(0.35)), 2)).add((F.skyColor as N).mul(0.12)).mul(edge).mul(side).mul(c.add(0.08)).mul(rim).add(vec3(1, 0.2, 0.15).mul(heroFlash).mul(0.6));
};

/** Suit, skin and gear. The arrays come from tools/assets/iris.mjs: layer 0 is the body, layer 1 what she wears. Relief holds normal xy, roughness and how much of the texel is skin. */
export function irisMaterial(maps: Maps, layer: 0 | 1): MeshStandardNodeMaterial {
  const m = wrapped(new MeshStandardNodeMaterial()); m.name = layer ? 'Iris equipamento' : 'Iris'; m.userData.focus = true;
  const pick = (t: Maps['color']): N => (texture(t, uv()) as N).depth(int(layer)).bias(-0.7), c = pick(maps.color).rgb.toVar(), d = pick(maps.relief).toVar(), xy = d.xy.mul(2).sub(1), skin = d.w, wet = smoothstep(1.15, 0.1, positionWorld.y);
  m.colorNode = vec4(mix(c.mul(0.84), c.mul(vec3(0.84, 0.76, 0.72)), skin).mul(mix(1, 0.8, wet.mul(skin.oneMinus()))), 1); m.normalNode = normalMap(vec3(xy, sqrt(saturate(float(1).sub(dot(xy, xy))))).mul(0.5).add(0.5), vec2(1)); m.roughnessNode = d.z.mul(mix(1, 0.72, wet)).clamp(0.05, 1); m.metalnessNode = float(0);
  // light travels through skin: the terminator turns red and thin parts glow against the sun
  const L = sunView(), nl = dot(normalView, L), bleed = saturate(nl.add(0.32).div(1.32)).sub(saturate(nl)).max(0), glow = (F.sunColor as N).mul(c).mul(vec3(1, 0.26, 0.12)).mul(bleed).mul(0.2).mul(skin);
  m.emissiveNode = edgeLight(c, normalView, layer ? 0.5 : 0.75).add(glow); return m;
}

/** Hair, brows and lashes: cards cut out by a hashed threshold, lit as a volume, with the two shifted highlights of real strands. */
export function irisHairMaterial(maps: Maps): MeshStandardNodeMaterial {
  const m = wrapped(new MeshStandardNodeMaterial({ side: DoubleSide })); m.name = 'Iris cabelo'; m.userData.focus = true; const tex = (texture(maps.color, uv()) as N).depth(int(1)).bias(-0.5), d = (texture(maps.relief, uv()) as N).depth(int(1)), n = normalViewGeometry, blond = smoothstep(0.02, 0.09, luminance(tex.rgb)), c = tex.rgb.toVar();
  const mip = max(fwidth(uv().x), fwidth(uv().y)).mul(2048).log2().max(0); m.opacityNode = tex.a.mul(mip.mul(0.12).add(1)); m.alphaTestNode = mix(0.38, interleavedGradientNoise(screenCoordinate.xy.add((F.time as N).mul(60).mod(64).floor().mul(5.588))).mul(0.8).add(0.1), F.hashed as N);
  m.colorNode = c; m.normalNode = n; m.roughnessNode = float(0.62); m.metalnessNode = float(0);
  const V: N = positionViewDirection, L = sunView(), H = normalize(L.add(V)), T = frame(uv(), n).b, shift = d.x.sub(0.5).mul(0.5), band = (o: number, e: number): N => { const th = dot(normalize(T.add(n.mul(shift.add(o)))), H); return pow(sqrt(saturate(float(1).sub(th.mul(th)))), e); };
  const lit = saturate(dot(n, L).add(0.35)), through = pow(saturate(dot(V, L.negate())), 4).mul(0.22);
  m.emissiveNode = (F.sunColor as N).mul(blond).mul(vec3(0.9, 0.85, 0.7).mul(band(0.1, 110)).mul(0.055).add(c.mul(band(-0.12, 20)).mul(0.09)).mul(lit).add(c.mul(c.add(0.3)).mul(through))).add(vec3(1, 0.2, 0.15).mul(heroFlash).mul(0.4)); return m;
}

/** Clear polycarbonate: almost nothing face on, sky at grazing angles. */
export function irisLensMaterial(): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }); m.name = 'Iris lente'; m.userData.focus = true; const f = pow(saturate(dot(normalView, positionViewDirection)).oneMinus(), 4);
  m.colorNode = vec3(0.02, 0.025, 0.03); m.roughnessNode = float(0.04); m.metalnessNode = float(0); m.opacityNode = f.mul(0.5).add(0.1); m.emissiveNode = (F.skyColor as N).mul(f.mul(0.5).add(0.03)); return m;
}

/** Stocking stitch: two leaning strands per column. `q` counts columns and rows; returns the height and its slope in q. */
function stitch(q: N): { h: N; slope: N } {
  const at = (p: N): N => { const x = fract(p.x).sub(0.5), a = x.abs().mul(2), row = fract(p.y.sub(a.mul(0.75))).sub(0.5).mul(2), strand = sqrt(saturate(float(1).sub(row.mul(row).mul(0.92)))), body = sqrt(saturate(float(1).sub(a.mul(2).sub(1).pow(2).mul(0.85)))); return strand.mul(body); };
  const e = 0.06, h = at(q); return { h, slope: vec2(at(q.add(vec2(e, 0))).sub(h), at(q.add(vec2(0, e))).sub(h)).div(e) };
}
function wool(m: MeshStandardNodeMaterial, q: N, n: N): MeshStandardNodeMaterial {
  const s = stitch(q), near = smoothstep(0.85, 0.25, max(fwidth(q.x), fwidth(q.y))), { t, b } = frame(q, n), N1 = normalize(n.sub(t.mul(s.slope.x).add(b.mul(s.slope.y)).mul(near.mul(0.3)))), fuzz = pow(saturate(dot(N1, positionViewDirection)).oneMinus(), 2.5), yarn = sin(q.x.mul(2.3)).mul(sin(q.y.mul(1.7))).mul(0.05).add(1), c = vec3(0.5, 0.215, 0.022).mul(mix(0.66, s.h.mul(0.75).add(0.35), near)).mul(yarn).toVar();
  m.colorNode = vec4(c, 1); m.normalNode = N1; m.roughnessNode = float(0.95); m.metalnessNode = float(0);
  m.emissiveNode = c.mul((F.skyColor as N).mul(0.3).add((F.sunColor as N).mul(pow(saturate(dot(positionViewDirection, sunView().negate())), 3)).mul(0.16))).mul(fuzz.add(0.08)).add(vec3(1, 0.2, 0.15).mul(heroFlash).mul(0.5)); return m;
}
/** The part wound around the neck. */
export const irisCollarMaterial = (): MeshStandardNodeMaterial => { const m = wrapped(new MeshStandardNodeMaterial()); m.name = 'Iris gola'; m.userData.focus = true; return wool(m, uv(), normalViewGeometry); };

/** The loose end, animated in the vertex stage. It leaves to one side: blown straight back it would cover her from the chase camera.
 * `along` runs from the nape (0) to the fringe (1), `across` from -1 to 1. */
export function scarfMaterial(anchor: N): MeshStandardNodeMaterial {
  const m = wrapped(new MeshStandardNodeMaterial({ side: DoubleSide })); m.name = 'Cachecol'; m.userData.focus = true; m.userData.still = true; const t = F.time as N, k = F.factor as N, W = attribute('across', 'float') as N, A = attribute('along', 'float') as N;
  const freq = k.mul(8).add(4.5), len = mix(0.75, 1.15, k), run = smoothstep(0.02, 0.42, k), drift = (F.runner as N).x.sub((F.runnerPrev as N).x).mul(3);
  const at = (a: N, w: N): N => {
    const wave = sin(a.mul(6.4).sub(t.mul(freq))).mul(a).mul(mix(0.06, 0.12, k)), wave2 = sin(a.mul(4.1).sub(t.mul(freq.mul(0.8))).add(1.7)).mul(a).mul(mix(0.06, 0.17, k)), roll = sin(a.mul(4.6).sub(t.mul(freq.mul(0.7)))).mul(0.55).add(0.45).mul(smoothstep(0, 0.25, a)), half = mix(0.036, 0.06, smoothstep(0, 0.3, a));
    const pleat = sin(w.mul(4.2).add(a.mul(5))).mul(0.016).mul(smoothstep(1.05, 0.3, a)), side = w.mul(half);
    return anchor.add(vec3(wave2.mul(0.7).add(a.mul(len).mul(mix(0.3, 0.62, run))).add(side.mul(cos(roll))).sub(drift.mul(a)), a.mul(len).mul(mix(-0.8, 0.16, run)).add(wave).add(side.mul(sin(roll))).add(pleat), a.mul(len).mul(mix(0.3, 0.8, run)).add(pleat.mul(0.6))));
  };
  const p = at(A, W).toVar(), e = 0.02, ta = at(A.add(e), W).sub(p), tw = at(A, W.add(e)).sub(p); m.positionNode = p; const nv: N = cameraViewMatrix.transformDirection(normalize(cross(ta, tw))).toVarying(), facing = nv.mul(dot(nv, positionViewDirection).greaterThanEqual(0).select(1, -1));
  const a = A.toVarying(), w = W.toVarying(); wool(m, vec2(w.mul(8), a.mul(84)), normalize(facing));
  // fringe: the last hand's breadth splits into yarn tassels
  const lane = fract(w.mul(6.5).add(sin(a.mul(60).add(w.mul(20))).mul(0.12))).sub(0.5).abs(); m.opacityNode = smoothstep(0.93, 0.945, a).mul(smoothstep(0.24, 0.3, lane)).oneMinus(); m.alphaTestNode = float(0.5); return m;
}
