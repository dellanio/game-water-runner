import type { Texture } from 'three/webgpu';
import { abs, int, max, mix, normalize, pow, smoothstep, texture, vec2, vec3 } from './tsl.ts';
import { SCROLL_PERIOD, type N } from './frame.ts';

/** Photo-scanned surfaces, in the layer order of tools/assets/scans.mjs, with their mean linear albedo. */
export const SCAN = { sandstone: 0, rock: 1, moss: 2, soil: 3, grass: 4, bark: 5 } as const;
export type ScanId = keyof typeof SCAN;
const MEAN: Record<ScanId, [number, number, number]> = { sandstone: [0.5431, 0.3051, 0.1513], rock: [0.2042, 0.136, 0.0843], moss: [0.1506, 0.1438, 0.0932], soil: [0.2478, 0.1619, 0.1009], grass: [0.1269, 0.0915, 0.0204], bark: [0.1028, 0.0845, 0.0505] };
export interface Surface { color: N; normal: N; rough: N }
const tile = (n: number): number => n / SCROLL_PERIOD;

/** Triplanar read of one scan (OpenGL normals; track z runs against world z). `n` is repeats per 1024 m, so patterns survive the floating origin. Returns plain nodes: call inside a Fn or a material slot. */
export function scan(albedo: Texture, relief: Texture, id: ScanId, p: N, normal: N, n = 330, bump = 1): Surface {
  const w0 = pow(abs(normal), 5), w = w0.div(w0.x.add(w0.y).add(w0.z)), layer = int(SCAN[id]), uv = [p.zy, p.xz, p.xy].map((q: N) => q.mul(tile(n)));
  const c = uv.map((q) => (texture(albedo, q) as N).depth(layer).rgb), d = uv.map((q) => (texture(relief, q) as N).depth(layer).rgb), s = d.map((q: N) => q.xy.mul(2).sub(1).mul(vec2(bump, -bump)));
  return { color: c[0].mul(w.x).add(c[1].mul(w.y)).add(c[2].mul(w.z)), rough: d[0].b.mul(w.x).add(d[1].b.mul(w.y)).add(d[2].b.mul(w.z)), normal: normalize(normal.add(vec3(0, s[0].y, s[0].x.negate()).mul(w.x)).add(vec3(s[1].x, 0, s[1].y.negate()).mul(w.y)).add(vec3(s[2].x, s[2].y, 0).mul(w.z))) };
}
/** Same scan on flat ground: one projection. */
export function ground(albedo: Texture, relief: Texture, id: ScanId, p: N, n = 330, bump = 1): Surface {
  const layer = int(SCAN[id]), q = p.xz.mul(tile(n)), d = (texture(relief, q) as N).depth(layer).rgb, s = d.xy.mul(2).sub(1); return { color: (texture(albedo, q) as N).depth(layer).rgb, rough: d.b, normal: vec3(s.x.mul(bump), 0, s.y.mul(bump)) };
}
/** The photo's own variation around 1, so a sculpted model can keep its painted tones. */
export const variation = (s: Surface, id: ScanId): N => s.color.div(vec3(...MEAN[id]));
/** Height-aware blend: the rougher, darker surface stays in the cracks of the other one. */
export function blend(a: Surface, b: Surface, k: N): Surface { const m = smoothstep(0.32, 0.68, k.add(b.rough.sub(a.rough).mul(0.35))); return { color: mix(a.color, b.color, m), rough: mix(a.rough, b.rough, m), normal: mix(a.normal, b.normal, m) }; }
export const upward = (n: N): N => max(n.y, 0);
