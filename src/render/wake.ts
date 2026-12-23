import { PlaneGeometry, type BufferAttribute } from 'three/webgpu';
import { abs, exp, max, min, mix, saturate, sin, smoothstep, sqrt, vec2 } from './tsl.ts';
import { F, type N } from './frame.ts';

/** The curve the runner left on the water, as a cubic through where she was 1.5, 3.6 and 7 metres ago. */
export class Trail {
  private at: number[] = []; private x: number[] = [];
  private was(d: number): number { const { at, x } = this, last = at.length - 1, p = at[last] - d; let i = last; while (i > 0 && at[i - 1] > p) i--; if (i === 0) return x[0]; const t = Math.max(0, Math.min(1, (p - at[i - 1]) / Math.max(1e-6, at[i] - at[i - 1]))); return x[i - 1] + (x[i] - x[i - 1]) * t; }
  update(position: number, x: number): void {
    const { at, x: xs } = this, n = at.length; if (n && (position < at[n - 1] || position > at[n - 1] + 30)) at.length = xs.length = 0;
    if (at.length > 1 && position - at[at.length - 2] < 0.05) { at[at.length - 1] = position; xs[xs.length - 1] = x; } else { at.push(position); xs.push(x); } while (at.length > 2 && at[1] < position - 8) { at.shift(); xs.shift(); }
    const z = [1.5, 3.6, 7], g = z.map((d) => (this.was(d) - x) / d), s = (g[1] - g[0]) / (z[1] - z[0]), c = ((g[2] - g[1]) / (z[2] - z[1]) - s) / (z[2] - z[0]), b = s - c * (z[0] + z[1]); F.path.value.set(g[0] - z[0] * (b + z[0] * c), b, c);
  }
}

/** The runner's wake in track space: x across, z behind the feet. The same numbers raise the water in the vertex stage and whiten it in the fragment stage. */
export interface Wake { dx: N; z: N; /** 0 on the centre line, 1 on the bow crest. */ side: N; /** How much of the wake is left this far back. */ life: N; crest: N; /** The wall of water a turn throws up on its outer side. */ wall: N; /** Where that wall is white. */ broken: N; /** 1 on the outer side of a turn, -1 on the inner one. */ lee: N }
const bend = (z: N): N => { const P = F.path as N, q = min(z, 8); return q.mul(P.x.add(q.mul(P.y.add(q.mul(P.z))))); };
/** The wall of a turn, `z` metres behind the feet: how far out its lip runs, how much of it stands, and how high that is. */
const lipOut = (z: N): N => z.mul(0.34).add(0.3);
const stands = (zw: N): N => smoothstep(-0.6, 1.9, zw).mul(exp(max(max(zw, 0).sub(1.7), 0).mul(mix(-0.5, -0.24, F.factor as N)))).mul(smoothstep(0.12, 0.85, abs(F.carve as N))).mul(smoothstep(0.02, 0.14, F.factor as N)).mul(smoothstep(1.2, 0.2, (F.runner as N).y));
const tall: N = mix(0.18, 0.5, smoothstep(0.03, 0.5, F.factor as N));
/** Where spray leaves the water on one side of the runner: her feet, or the lip of the wave when that side is the outer one. x is relative to her. */
export const lip = (z: N, side: N | number, out: N): { x: N; y: N } => ({ x: bend(max(z, 0)).add(lipOut(z).mul(out).mul(side)), y: stands(z).mul(tall).mul(out).mul(0.92) });
/** Bends the sheet along the trail and lines its columns up with the lip of a turn, so the ridge follows edges instead of cutting across them in teeth. Takes a column of the sheet, gives metres from the runner. */
export function follow(column: N, zw: N): N {
  const z = max(zw, 0), C = F.carve as N, out = C.greaterThan(0).select(-1, 1) as N /* never 0: that would fold the river onto one line */, u = column.mul(out), home = 1.4, to = mix(home, lipOut(z), smoothstep(0, 0.12, abs(C)));
  return bend(z).add(u.greaterThan(0).select(min(u, home).mul(to.div(home)).add(max(u.sub(home), 0)), u).mul(out));
}
export function wake(x: N, zw: N): Wake {
  const k = F.factor as N, R = F.runner as N, C = F.carve as N, z = max(zw, 0), air = smoothstep(1.2, 0.2, R.y), dx = x.sub(R.x).sub(bend(z));
  const width = z.mul(mix(0.5, 0.24, k)).add(0.16).add(sqrt(z).mul(0.2)), side = abs(dx).div(width), life = exp(z.mul(mix(-0.3, -0.03, k))).mul(smoothstep(0.0, 0.12, k)).mul(air).mul(smoothstep(-0.25, 0.1, zw));
  // hollow and steep inside, where the edge cuts; long and round outside, where it falls back
  const u = dx.mul(C.sign()).negate(), at = u.sub(lipOut(z)), inner = exp(min(at, 0).div(z.mul(0.09).add(0.2))), outer = exp(max(at, 0).div(z.mul(0.2).add(0.4)).pow(2).negate()), up = stands(zw);
  // the lip breaks white and slides down the back; the face stays glass, with a few torn threads
  const broken = exp(min(at, 0).div(z.mul(0.025).add(0.06))).mul(exp(z.mul(-0.07))).mul(exp(max(at, 0).div(z.mul(0.22).add(0.62)).pow(2).negate()));
  return { dx, z, side, life, crest: exp(side.sub(1).mul(mix(3.2, 4.4, smoothstep(0, 4, z))).pow(2).negate()).mul(life), wall: inner.mul(outer).mul(up), broken: broken.mul(up), lee: u.sign().mul(abs(C)) };
}
/** Metres above the river: a trough where the feet press, two curling crests, the mound of water closing behind them, and the wall a turn lifts. */
export function wakeHeight(x: N, zw: N): N {
  const w = wake(x, zw), k = F.factor as N, T = F.time as N, s = zw.sub(T.mul(mix(2, 9, k))), lump = sin(s.mul(2.3).add(w.dx.mul(1.7))).mul(0.5).add(sin(s.mul(5.1).sub(w.dx.mul(3.1))).mul(0.3)).add(sin(s.mul(9.7).add(w.dx.mul(6))).mul(0.2)), size = smoothstep(0.03, 0.5, k);
  const crest = w.crest.mul(lump.mul(0.42).add(0.8)).mul(smoothstep(0, 0.7, w.z)).mul(mix(0.05, 0.34, size)).mul(w.lee.mul(0.6).add(1)), trough = smoothstep(0.95, 0, w.side).mul(w.life).mul(exp(w.z.mul(-0.7))).mul(-0.13).mul(size).mul(abs(w.lee).add(1)), mound = exp(w.dx.mul(1.9).pow(2).negate()).mul(smoothstep(0.7, 2.4, w.z)).mul(exp(max(w.z.sub(2.4), 0).mul(-0.42))).mul(w.life).mul(lump.mul(0.3).add(1)).mul(0.24).mul(size);
  const chop = lump.mul(smoothstep(1.2, 0.3, w.side)).mul(w.life).mul(0.05).mul(size), wall = w.wall.mul(lump.mul(0.34).add(sin(s.mul(7.9).add(w.dx.mul(5)).add(sin(s.mul(3.1)).mul(1.4))).mul(0.09)).add(0.95)).mul(tall); return crest.add(trough).add(mound).add(chop).add(wall);
}
/** Slope by central difference, evaluated per vertex. */
export const wakeSlope = (x: N, z: N): N => { const e = 0.06; return vec2(wakeHeight(x.add(e), z).sub(wakeHeight(x.sub(e), z)), wakeHeight(x, z.add(e)).sub(wakeHeight(x, z.sub(e)))).div(2 * e); };
/** 1 where the water is churned white, before the foam pattern breaks it up. */
export const churned = (w: Wake): N => saturate(smoothstep(1.22, 0.1, w.side).mul(mix(0.8, 1.2, F.factor as N)).add(w.crest.mul(0.75).div(max(w.life, 1e-3))).mul(w.life).mul(smoothstep(0, 0.35, w.z).mul(0.5).add(0.5)).mul(smoothstep(0.02, 0.4, w.wall).mul(-0.92).add(1)).add(w.broken));

/** One sheet to the horizon with its vertices gathered around the wake; the material slides it along with the runner. */
export function waterGeometry(): PlaneGeometry {
  const g = new PlaneGeometry(2, 1, 96, 88); g.rotateX(-Math.PI / 2); const p = g.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < p.count; i++) { const u = p.getX(i), a = Math.abs(u), v = p.getZ(i) + 0.5; p.setXYZ(i, Math.sign(u) * (a < 0.9 ? (a / 0.9) * 7.5 : 7.5 + ((a - 0.9) / 0.1) ** 3 * 4500), 0, v < 0.08 ? -1.2 - ((0.08 - v) / 0.08) ** 3 * 4500 : v < 0.94 ? -1.2 + ((v - 0.08) / 0.86) * 12.5 : 11.3 + ((v - 0.94) / 0.06) ** 3 * 4500); }
  return g;
}
