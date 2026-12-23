import { PlaneGeometry, type BufferAttribute } from 'three/webgpu';
import { abs, exp, max, mix, saturate, sin, smoothstep, sqrt, vec2 } from './tsl.ts';
import { F, type N } from './frame.ts';

/** The runner's wake in track space: x across, z behind the feet. The same numbers raise the water in the vertex stage and whiten it in the fragment stage. */
export interface Wake { dx: N; z: N; /** 0 on the centre line, 1 on the bow crest. */ side: N; /** How much of the wake is left this far back. */ life: N; crest: N }
export function wake(x: N, zw: N): Wake {
  const k = F.factor as N, R = F.runner as N, z = max(zw, 0), air = smoothstep(1.2, 0.2, R.y), dx = x.sub(R.x);
  const width = z.mul(mix(0.5, 0.24, k)).add(0.16).add(sqrt(z).mul(0.2)), side = abs(dx).div(width), life = exp(z.mul(mix(-0.3, -0.03, k))).mul(smoothstep(0.0, 0.12, k)).mul(air).mul(smoothstep(-0.25, 0.1, zw));
  return { dx, z, side, life, crest: exp(side.sub(1).mul(mix(3.2, 4.4, smoothstep(0, 4, z))).pow(2).negate()).mul(life) };
}
/** Metres above the river: a trough where the feet press, two curling crests, and the mound of water closing behind them. */
export function wakeHeight(x: N, zw: N): N {
  const w = wake(x, zw), k = F.factor as N, T = F.time as N, s = zw.sub(T.mul(mix(2, 9, k))), lump = sin(s.mul(2.3).add(w.dx.mul(1.7))).mul(0.5).add(sin(s.mul(5.1).sub(w.dx.mul(3.1))).mul(0.3)).add(sin(s.mul(9.7).add(w.dx.mul(6))).mul(0.2)), size = smoothstep(0.03, 0.5, k);
  const crest = w.crest.mul(lump.mul(0.42).add(0.8)).mul(smoothstep(0, 0.7, w.z)).mul(mix(0.05, 0.34, size)), trough = smoothstep(0.95, 0, w.side).mul(w.life).mul(exp(w.z.mul(-0.7))).mul(-0.13).mul(size), mound = exp(w.dx.mul(1.9).pow(2).negate()).mul(smoothstep(0.7, 2.4, w.z)).mul(exp(max(w.z.sub(2.4), 0).mul(-0.42))).mul(w.life).mul(lump.mul(0.3).add(1)).mul(0.24).mul(size);
  const chop = lump.mul(smoothstep(1.2, 0.3, w.side)).mul(w.life).mul(0.05).mul(size); return crest.add(trough).add(mound).add(chop);
}
/** Slope by central difference, evaluated per vertex. */
export const wakeSlope = (x: N, z: N): N => { const e = 0.06; return vec2(wakeHeight(x.add(e), z).sub(wakeHeight(x.sub(e), z)), wakeHeight(x, z.add(e)).sub(wakeHeight(x, z.sub(e)))).div(2 * e); };
/** 1 where the water is churned white, before the foam pattern breaks it up. */
export const churned = (w: Wake): N => saturate(smoothstep(1.22, 0.1, w.side).mul(mix(0.8, 1.2, F.factor as N)).add(w.crest.mul(0.75).div(max(w.life, 1e-3))).mul(w.life).mul(smoothstep(0, 0.35, w.z).mul(0.5).add(0.5)));

/** One sheet to the horizon with its vertices gathered around the wake. */
export function waterGeometry(): PlaneGeometry {
  const g = new PlaneGeometry(2, 1, 96, 88); g.rotateX(-Math.PI / 2); const p = g.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < p.count; i++) { const u = p.getX(i), a = Math.abs(u), v = p.getZ(i) + 0.5; p.setXYZ(i, Math.sign(u) * (a < 0.9 ? (a / 0.9) * 7.5 : 7.5 + ((a - 0.9) / 0.1) ** 3 * 4500), 0, v < 0.08 ? -1.2 - ((0.08 - v) / 0.08) ** 3 * 4500 : v < 0.94 ? -1.2 + ((v - 0.08) / 0.86) * 12.5 : 11.3 + ((v - 0.94) / 0.06) ** 3 * 4500); }
  return g;
}
