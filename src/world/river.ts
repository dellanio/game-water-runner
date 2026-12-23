import { abs, float, max, sin, smoothstep } from '../render/tsl.ts';
import { SCROLL_PERIOD, type N } from '../render/frame.ts';
import type { PhaseId } from '../sim/phases.ts';

/** River cross-section, periodic along the track. The CPU places props with it and the GPU shapes the bed with the same numbers. */
export interface River { half: number; sway: number; depth: number; slope: number; rise: number; ramp: number; beach: number; /** Relief of the land behind the banks, in metres. */ hills: number; /** Broken rock piled behind the foot of a cliff, in metres: closes the gaps between scanned walls. */ talus: number }
export const RIVERS: Record<PhaseId, River> = {
  laguna: { half: 38, sway: 17, depth: 3.4, slope: 15, rise: 1.9, ramp: 13, beach: 9, hills: 95, talus: 0 },
  amazonia: { half: 24, sway: 8, depth: 2.7, slope: 13, rise: 1.7, ramp: 10, beach: 0, hills: 10, talus: 0 },
  'sao-francisco': { half: 30, sway: 9, depth: 5, slope: 8, rise: 1.3, ramp: 6, beach: 11, hills: 0, talus: 15 },
};
const W = (Math.PI * 2) / SCROLL_PERIOD, ss = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const halfWidth = (r: River, side: number, s: number): number => r.half + r.sway * (0.5 * Math.sin(3 * W * s + side * 1.7) + 0.3 * Math.sin(8 * W * s + side * 2.9) + 0.2 * Math.sin(17 * W * s + side));
export const beachAt = (side: number, s: number): number => ss(0.1, 0.75, Math.sin(6 * W * s + side * 2.2));
/** Distance past the waterline; negative is wet. */
export const inland = (r: River, side: number, s: number, x: number): number => Math.abs(x) - halfWidth(r, side, s) + r.beach * beachAt(side, s);
export const groundHeight = (r: River, e: number): number => (e < 0 ? -r.depth * (1 - ss(-r.slope, 0, e)) : r.rise * ss(0, r.ramp, e));

/** Rolling land behind the banks: 0..1 along the track, multiplied by `hills`. */
export const hill = (r: River, side: number, s: number, x: number): number => (r.hills ? ss(r.ramp + 10, 420, inland(r, side, s, x)) * (0.5 + 0.3 * Math.sin(2 * W * s + side * 1.3 + 0.9) + 0.2 * Math.sin(5 * W * s - side * 0.6 + Math.abs(x) * 0.011)) * r.hills : 0);

/** GPU twin of inland(). */
const bankNode = (r: River, x: N, s: N): N => {
  const side = x.sign(), w = (k: number, p: number): N => sin(s.mul(k * W).add(side.mul(p))), hw = float(r.half).add(w(3, 1.7).mul(0.5).add(w(8, 2.9).mul(0.3)).add(w(17, 1).mul(0.2)).mul(r.sway)); return abs(x).sub(hw);
};
export const inlandNode = (r: River, x: N, s: N): N => bankNode(r, x, s).add(smoothstep(0.1, 0.75, sin(s.mul(6 * W).add(x.sign().mul(2.2)))).mul(r.beach));
export function riverHeight(r: River, x: N, s: N): N { const e = inlandNode(r, x, s); return smoothstep(-r.slope, 0, e).oneMinus().mul(-r.depth).add(smoothstep(0, r.ramp, max(e, 0)).mul(r.rise)).add(r.hills ? smoothstep(r.ramp + 10, 420, e).mul(sin(s.mul(2 * W).add(x.sign().mul(1.3)).add(0.9)).mul(0.3).add(sin(s.mul(5 * W).sub(x.sign().mul(0.6)).add(abs(x).mul(0.011))).mul(0.2)).add(0.5)).mul(r.hills) : 0).add(r.talus ? smoothstep(10.5, 25, bankNode(r, x, s)).mul(r.talus) : 0); }
