import { BoxGeometry, BufferAttribute, CylinderGeometry, ExtrudeGeometry, IcosahedronGeometry, LatheGeometry, Matrix4, Euler, Quaternion, RingGeometry, Shape, TorusGeometry, TubeGeometry, CatmullRomCurve3, Vector2, Vector3, type BufferGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash } from '../sim/rng.ts';

type RGB = [number, number, number];
const WOOD: RGB = [0.3, 0.2, 0.12], PALE: RGB = [0.46, 0.35, 0.23], ROPE: RGB = [0.5, 0.4, 0.26], GOLD: RGB = [1, 0.66, 0.16];
/** Same vertex layout as the sculpted props: colour, and uv = (roughness, metal). Metal glows a little, so gold always reads as "take this". */
function part(g: BufferGeometry, color: RGB | ((x: number, y: number, z: number) => RGB), { at = [0, 0, 0], turn = [0, 0, 0], size = [1, 1, 1], rough = 0.8, metal = 0 }: { at?: number[]; turn?: number[]; size?: number[]; rough?: number; metal?: number } = {}): BufferGeometry {
  const o = g.index ? g.toNonIndexed() : g; o.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...(turn as [number, number, number]))), new Vector3(...size))); const p = o.getAttribute('position'), c = new Float32Array(p.count * 3), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { c.set(typeof color === 'function' ? color(p.getX(i), p.getY(i), p.getZ(i)) : color, i * 3); uv.set([rough, metal], i * 2); } o.setAttribute('color', new BufferAttribute(c, 3)); o.setAttribute('uv', new BufferAttribute(uv, 2)); for (const k of Object.keys(o.attributes)) if (!['position', 'normal', 'color', 'uv'].includes(k)) o.deleteAttribute(k); return o;
}
const join = (l: BufferGeometry[]): BufferGeometry[] => { const g = mergeGeometries(l)!; return [g, g, g]; };
const plank = (w: number, h: number, d: number, seed: number, at: number[], turn: number[] = [0, 0, 0]): BufferGeometry => { const k = 0.75 + hash(3, seed, 1) * 0.5, c = PALE.map((v) => v * k) as RGB; return part(new BoxGeometry(w, h, d), c, { at: [at[0] + (hash(3, seed, 2) - 0.5) * 0.05, at[1] + (hash(3, seed, 3) - 0.5) * 0.02, at[2]], turn: [turn[0], turn[1] + (hash(3, seed, 4) - 0.5) * 0.03, turn[2]] }); };

/** A trunk brought down across the river. Its belly stays at 1.3 m over the lanes: a crouched runner fits, a standing one does not. */
function trunk(seed: number): BufferGeometry[] {
  const L = 16, rings = 64, seg = 18, g = new CylinderGeometry(1, 1, L, seg, rings, true), p = g.getAttribute('position'), n = (a: number, b: number) => Math.sin(a * 3.1 + seed) * Math.sin(b * 2.3 + seed * 2) * 0.5 + Math.sin(a * 7.3 + b * 5.1 + seed) * 0.3 + Math.sin(a * 17 + b * 13) * 0.2;
  for (let i = 0; i < p.count; i++) { const t = p.getY(i) / L, a = Math.atan2(p.getZ(i), p.getX(i)), r = (0.44 - t * 0.13) * (1 + n(a, t * 9) * 0.13 + Math.max(0, Math.sin(t * 23 + seed) - 0.86) * 0.9) + Math.max(0, Math.abs(t) - 0.42) * 1.6; p.setXYZ(i, t * L, 1.78 + Math.sin(a) * r + Math.sin(t * 5 + seed) * 0.09 - Math.cos(t * Math.PI) * 0.05, Math.cos(a) * r + Math.sin(t * 3.4 + seed) * 0.35); }
  g.computeVertexNormals(); const list = [part(g, (x, y) => { const k = 0.8 + 0.4 * hash(5, Math.floor(x * 3), Math.floor(y * 9)); return [WOOD[0] * k, WOOD[1] * k, WOOD[2] * k]; })];
  for (let i = 0; i < 9; i++) { const h = (q: number) => hash(seed, i, q), x = (h(1) - 0.5) * 13, up = 0.35 + h(2) * 0.6, l = 0.4 + h(3) * 0.9; list.push(part(new CylinderGeometry(0.02, 0.075, l, 7, 3), WOOD, { at: [x + Math.sin(h(4) * 6) * l * 0.2, 1.78 + up * l * 0.5 + 0.2, (h(5) - 0.5) * 0.5 + (h(4) - 0.5) * l * 0.5], turn: [(h(4) - 0.5) * 1.5, 0, (h(6) - 0.5) * 1.3] })); }
  return join(list);
}
/** Aerial roots hanging from the trunk. They stop above the slide line. */
function vines(seed: number): BufferGeometry[] {
  const list: BufferGeometry[] = []; for (let i = 0; i < 46; i++) { const h = (q: number) => hash(seed + 7, i, q), x = (h(1) - 0.5) * 13.5, z = (h(2) - 0.5) * 0.7, l = 0.35 + h(3) * 0.42, c: RGB = h(4) < 0.6 ? [0.16, 0.24, 0.07] : [0.3, 0.24, 0.13]; list.push(part(new TubeGeometry(new CatmullRomCurve3([new Vector3(x, 1.78, z), new Vector3(x + (h(5) - 0.5) * 0.2, 1.78 - l * 0.55, z + (h(6) - 0.5) * 0.15), new Vector3(x + (h(7) - 0.5) * 0.3, 1.78 - l, z + (h(8) - 0.5) * 0.2)]), 5, 0.012 + h(9) * 0.014, 4), c)); for (let j = 0; j < 4; j++) list.push(part(new IcosahedronGeometry(0.07, 0), [0.12 + h(20 + j) * 0.1, 0.26, 0.05], { at: [x + (h(10 + j) - 0.5) * 0.22, 1.78 - l * (0.35 + j * 0.2), z + (h(14 + j) - 0.5) * 0.2], turn: [h(j) * 6, h(j + 1) * 6, 0], size: [1, 0.3, 1.5] })); } return join(list);
}
/** Plank footbridge with ropes and the little flags of a São João party. */
function footbridge(): BufferGeometry[] {
  const list: BufferGeometry[] = [], W = 15.4, sag = (x: number): number => 1.72 - 0.2 * Math.cos((x / W) * Math.PI) + 0.12 * (x / (W / 2)) ** 2, FLAGS: RGB[] = [[1, 0.08, 0.05], [1, 0.74, 0.05], [0.05, 0.34, 0.95], [0.06, 0.62, 0.2], [1, 0.97, 0.9], [1, 0.24, 0.5]];
  for (let i = 0; i < 74; i++) { const x = (i / 73 - 0.5) * W; if (hash(8, i) > 0.05) list.push(plank(0.18, 0.09, 1.05 + hash(9, i) * 0.12, i, [x, sag(x) + 0.05, 0], [0, 0, 0.02])); }
  for (const z of [-0.46, 0.46]) { const pts = Array.from({ length: 17 }, (_, i) => { const x = (i / 16 - 0.5) * W; return new Vector3(x, sag(x), z); }); list.push(part(new TubeGeometry(new CatmullRomCurve3(pts), 60, 0.05, 7), ROPE)); }
  // two rows of flags: one under the deck, down to the slide line, and one strung over it, so the whole crossing reads as a wall with a gap below
  for (const [z, high] of [[0.6, 0], [-0.6, 0], [0.5, 1]] as const) { const line = (x: number): number => (high ? 2.62 - 0.34 * Math.cos((x / W) * Math.PI) : sag(x) - 0.02) - 0.07 * Math.abs(Math.sin((x / 2.2) * Math.PI)); list.push(part(new TubeGeometry(new CatmullRomCurve3(Array.from({ length: 41 }, (_, i) => { const x = (i / 40 - 0.5) * W; return new Vector3(x, line(x), z); })), 80, 0.012, 4), ROPE));
    for (let i = 0; i < 42; i++) { const x = ((i + 0.5) / 42 - 0.5) * W, s = new Shape([[-0.15, 0], [0.15, 0], [0.15, -0.36], [0, -0.23], [-0.15, -0.36]].map(([a, b]) => new Vector2(a, b))); list.push(part(new ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: false }), FLAGS[(i + (z > 0 ? 2 : 0) + high * 3) % 6], { at: [x, line(x), z], turn: [(hash(2, i, high) - 0.5) * 0.7, (hash(4, i, high) - 0.5) * 0.5, 0], rough: 0.7 })); } }
  for (const x of [-7.3, 7.3]) for (const z of [-0.5, 0.5]) list.push(part(new CylinderGeometry(0.11, 0.16, 5, 9, 6), WOOD, { at: [x, 0.4, z], turn: [0, 0, x > 0 ? -0.05 : 0.05] })); return join(list);
}
const arrow = (y: number, z: number, tilt: number, s = 1): BufferGeometry => part(new ExtrudeGeometry(new Shape([[-0.62, -0.3], [0, 0.22], [0.62, -0.3], [0.62, 0.02], [0, 0.54], [-0.62, 0.02]].map(([a, b]) => new Vector2(a * s, b * s))), { depth: 0.05, bevelEnabled: false }), GOLD, { at: [0, y, z], turn: [tilt, 0, 0], rough: 0.3, metal: 1 });
/** Floating plank ramp on two logs, with glowing arrows. */
function ramp(): BufferGeometry[] {
  const tilt = 0.27, list: BufferGeometry[] = []; for (let i = 0; i < 15; i++) { const d = i * 0.25; list.push(plank(2.6, 0.06, 0.235, 90 + i, [0, 0.02 + Math.sin(tilt) * d, 0.35 - Math.cos(tilt) * d], [tilt, 0, 0])); }
  for (const x of [-1.05, 1.05]) list.push(part(new BoxGeometry(0.12, 0.14, 3.7), WOOD, { at: [x, 0.42, -1.35], turn: [tilt, 0, 0] })); for (const [y, z, r] of [[0.1, -1.5, 0.28], [0.32, -2.9, 0.36]]) list.push(part(new CylinderGeometry(r, r, 2.9, 14, 1), PALE, { at: [0, y, z], turn: [0, 0, Math.PI / 2] }));
  for (let i = 0; i < 3; i++) { const d = 0.55 + i * 1.0; list.push(arrow(0.11 + Math.sin(tilt) * d, 0.35 - Math.cos(tilt) * d, tilt - Math.PI / 2)); } return join(list);
}
/** Two arrows hanging in the air over anything that launches. */
const lift = (): BufferGeometry[] => join([arrow(0, 0, 0, 1.05), arrow(0.55, 0, 0, 0.8)]);
const drop = (r: number): BufferGeometry => new LatheGeometry(Array.from({ length: 15 }, (_, i) => { const t = i / 14, a = t * Math.PI; return new Vector2(Math.max(0.0001, Math.sin(a) * r * (1 - 0.42 * t ** 1.6)), -Math.cos(a) * r * (t > 0.5 ? 1 + (t - 0.5) * 1.35 : 1)); }), 16);
const ICONS: Record<string, () => BufferGeometry[]> = {
  ima: () => { const c = (_: number, y: number): RGB => (y > 0.13 ? [0.92, 0.92, 0.9] : [0.9, 0.07, 0.06]); const pole = (x: number) => part(new CylinderGeometry(0.085, 0.085, 0.34, 14, 8), c, { at: [x, 0.09, 0], rough: 0.25 }); return join([part(new TorusGeometry(0.2, 0.085, 12, 26, Math.PI), c, { at: [0, -0.08, 0], turn: [Math.PI, 0, 0], rough: 0.25 }), pole(-0.2), pole(0.2)]); },
  escudo: () => { const sh = (k: number) => { const s = new Shape(); s.moveTo(0, 0.36 * k); s.quadraticCurveTo(0.16 * k, 0.27 * k, 0.31 * k, 0.26 * k); s.quadraticCurveTo(0.33 * k, -0.15 * k, 0, -0.38 * k); s.quadraticCurveTo(-0.33 * k, -0.15 * k, -0.31 * k, 0.26 * k); s.quadraticCurveTo(-0.16 * k, 0.27 * k, 0, 0.36 * k); return s; }; const o = { depth: 0.07, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 10 }; return join([part(new ExtrudeGeometry(sh(1), o), [0.92, 0.94, 0.95], { at: [0, 0, -0.035], rough: 0.25 }), part(new ExtrudeGeometry(sh(0.72), o), [0.05, 0.42, 0.72], { at: [0, 0, 0.0], size: [1, 1, 1.35], rough: 0.2 })]); },
  dobro: () => join([part(drop(0.2), GOLD, { at: [-0.16, -0.06, 0.05], metal: 1, rough: 0.2 }), part(drop(0.2), GOLD, { at: [0.17, 0.05, -0.05], metal: 1, rough: 0.2 })]),
};
/** Everything the challenges need that is not alive or scanned; built once at start-up. */
export function gear(): Map<string, BufferGeometry[]> {
  const ring = new RingGeometry(0.62, 1, 48, 1); ring.rotateX(-Math.PI / 2); const flat = ring.getAttribute('uv') as BufferAttribute; for (let i = 0; i < flat.count; i++) flat.setY(i, 0); const curtain = new CylinderGeometry(1, 0.98, 1.5, 48, 6, true).translate(0, 0.75, 0), target = mergeGeometries([ring, curtain])!; const ball = new IcosahedronGeometry(0.58, 4);
  return new Map([['tronco0', trunk(1)], ['tronco1', trunk(5)], ['cipo', vines(2)], ['pinguela', footbridge()], ['rampa', ramp()], ['seta', lift()], ['gota', join([part(drop(0.3), GOLD, { metal: 1, rough: 0.18 })])], ['alvo', [target, target, target]], ['bolha', [ball, ball, ball]], ...Object.entries(ICONS).map(([k, f]): [string, BufferGeometry[]] => [k, f()])]);
}
