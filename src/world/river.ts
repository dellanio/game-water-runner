import { abs, float, max, sin, smoothstep } from '../render/tsl.ts';
import { SCROLL_PERIOD, type N } from '../render/frame.ts';
import type { PhaseId } from '../sim/phases.ts';

/** River cross-section, periodic along the track. The CPU places props with it and the GPU shapes the bed with the same numbers. */
export interface River { half: number; sway: number; depth: number; slope: number; rise: number; ramp: number; beach: number }
export const RIVERS: Record<Exclude<PhaseId, 'laguna'>, River> = {
  amazonia: { half: 24, sway: 8, depth: 2.7, slope: 13, rise: 1.7, ramp: 10, beach: 0 },
  'sao-francisco': { half: 30, sway: 9, depth: 5, slope: 8, rise: 1.3, ramp: 6, beach: 11 },
};
const W = (Math.PI * 2) / SCROLL_PERIOD, ss = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const halfWidth = (r: River, side: number, s: number): number => r.half + r.sway * (0.5 * Math.sin(3 * W * s + side * 1.7) + 0.3 * Math.sin(8 * W * s + side * 2.9) + 0.2 * Math.sin(17 * W * s + side));
export const beachAt = (side: number, s: number): number => ss(0.1, 0.75, Math.sin(6 * W * s + side * 2.2));
/** Distance past the waterline; negative is wet. */
export const inland = (r: River, side: number, s: number, x: number): number => Math.abs(x) - halfWidth(r, side, s) + r.beach * beachAt(side, s);
export const groundHeight = (r: River, e: number): number => (e < 0 ? -r.depth * (1 - ss(-r.slope, 0, e)) : r.rise * ss(0, r.ramp, e));

export function riverHeight(r: River, x: N, s: N): N {
  const side = x.sign(), w = (k: number, p: number): N => sin(s.mul(k * W).add(side.mul(p))), hw = float(r.half).add(w(3, 1.7).mul(0.5).add(w(8, 2.9).mul(0.3)).add(w(17, 1).mul(0.2)).mul(r.sway)), e = abs(x).sub(hw).add(smoothstep(0.1, 0.75, w(6, 2.2)).mul(r.beach));
  return smoothstep(-r.slope, 0, e).oneMinus().mul(-r.depth).add(smoothstep(0, r.ramp, max(e, 0)).mul(r.rise));
}
