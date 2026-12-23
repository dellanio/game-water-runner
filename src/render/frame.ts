import { Color, Matrix4, Vector2, Vector3 } from 'three/webgpu';
import type { PhaseId } from '../sim/phases.ts';
import { Fn, positionWorld, uniform, varying, velocity, vec2, vec3, vec4 } from './tsl.ts';

/** TSL nodes are dynamically typed; one alias keeps that explicit. */
export type N = any;

/** Period of every scrolling pattern, in metres. Texture tiles are SCROLL_PERIOD / integer. */
export const SCROLL_PERIOD = 1024;

/** Per-frame values shared by all shaders. Positions are relative to the runner (floating origin). */
export const F = {
  time: uniform(0), dt: uniform(1 / 60),
  /** Track position modulo SCROLL_PERIOD, and how far it moved this frame. */
  scroll: uniform(0), scrollDelta: uniform(0),
  speed: uniform(1.4), factor: uniform(0),
  sunDir: uniform(new Vector3(0.3, 0.6, -0.5).normalize()), sunColor: uniform(new Color(4, 3.7, 3.2)), skyColor: uniform(new Color(0.5, 0.7, 1)),
  runner: uniform(new Vector3()), runnerPrev: uniform(new Vector3()),
  /** Carving, -1 to 1 (positive: turning right, so the wave rises on the left); and the curve she left on the water: x(z) - x(0) = z (a + z (b + z c)). */ carve: uniform(0), path: uniform(new Vector3()),
  /** 1 while a rival runs on the right: that wing folds down so it never hides them. */ rival: uniform(0),
  /** 0 while the mirror renders, so the sun disc is not counted twice. */ disc: uniform(1),
  /** 1 when temporal anti-aliasing can resolve hashed transparency. */ hashed: uniform(1),
  shock: uniform(9), vapor: uniform(0), resolution: uniform(new Vector2(1, 1)),
  viewProj: uniform(new Matrix4()), prevViewProj: uniform(new Matrix4()),
};

/** Look of the current river; swapped by applyBiome(). */
export const B = {
  shallow: uniform(new Vector3()), deep: uniform(new Vector3()), absorb: uniform(new Vector3()), crest: uniform(new Vector3()),
  /** Sky tint, light bounced from the ground (sky and sun shares), cloud cover, inverse fog distances (all heights, low haze), fog tint, ground mist: density and scale height. */
  zenith: uniform(new Vector3()), bounce: uniform(new Vector3()), sunBounce: uniform(new Vector3()), clouds: uniform(0), fog: uniform(new Vector2()), haze: uniform(new Vector3(1, 1, 1)), mist: uniform(new Vector2()),
};
type V3 = [number, number, number];
interface Look { shallow: V3; deep: V3; absorb: V3; crest: V3; zenith: V3; bounce: V3; sunBounce: V3; clouds: number; fog: [number, number]; haze: V3; mist: [number, number]; /** Sun in degrees: mean elevation, elevation swing, azimuth swing around straight ahead. */ sun: [number, number, number]; /** Exposure bias in stops. */ ev: number }
/** Everything is lit by a low sun ahead of the runner: long reflections, glowing edges, readable silhouettes. */
export const LOOKS: Record<PhaseId, Look> = {
  // mountain lake at dawn: green-black water, warm mist
  laguna: { shallow: [0.058, 0.108, 0.098], deep: [0.012, 0.036, 0.03], absorb: [-0.85, -0.42, -0.52], crest: [0.028, 0.07, 0.078], zenith: [1, 1, 1], bounce: [0.16, 0.18, 0.17], sunBounce: [0.05, 0.05, 0.035], clouds: 0.62, fog: [1 / 15000, 1 / 4200], haze: [1.02, 1, 0.98], mist: [1, 2.6], sun: [9, 4, 38], ev: 0 },
  // tannin water, humid air, light broken by the canopy
  amazonia: { shallow: [0.092, 0.074, 0.034], deep: [0.018, 0.018, 0.01], absorb: [-0.85, -1, -1.6], crest: [0.2, 0.095, 0.018], zenith: [0.98, 1.02, 1], bounce: [0.07, 0.1, 0.05], sunBounce: [0.02, 0.028, 0.012], clouds: 0.7, fog: [1 / 4600, 1 / 1500], haze: [0.98, 1.02, 0.97], mist: [0.85, 4], sun: [19, 6, 24], ev: 0 },
  // emerald reservoir at the foot of red walls, dry air
  'sao-francisco': { shallow: [0.05, 0.16, 0.11], deep: [0.006, 0.05, 0.043], absorb: [-1, -0.3, -0.36], crest: [0.03, 0.12, 0.07], zenith: [0.98, 1, 1.04], bounce: [0.22, 0.15, 0.1], sunBounce: [0.09, 0.05, 0.028], clouds: 0.45, fog: [1 / 7500, 1 / 3600], haze: [1.05, 0.99, 0.94], mist: [0.4, 2.2], sun: [24, 7, 26], ev: 0 },
};
export function applyBiome(id: PhaseId): void { const l = LOOKS[id]; for (const k of ['shallow', 'deep', 'absorb', 'crest', 'zenith', 'bounce', 'sunBounce', 'haze'] as const) B[k].value.set(...l[k]); B.clouds.value = l.clouds; B.fog.value.set(...l.fog); B.mist.value.set(...l.mist); }

/** World position in track space: x across, y up, z increasing along the run. Stable while the world scrolls. */
export const trackPosition: N = Fn(() => vec3(positionWorld.x, positionWorld.y, F.scroll.sub(positionWorld.z)))();

/** Motion vector of anything that moves rigidly with the world (instancing-safe). */
const currentClip: N = varying(F.viewProj.mul(vec4(positionWorld, 1)));
const previousClip: N = varying(F.prevViewProj.mul(vec4(positionWorld.sub(vec3(0, 0, F.scrollDelta)), 1)));
export const scrollVelocity: N = vec2(currentClip.xy.div(currentClip.w).sub(previousClip.xy.div(previousClip.w)));

/** Velocity for the pre-pass: world objects opt in to scrollVelocity through userData; vertex-animated things glued to the runner are `still`. The third channel marks what the lens follows (`focus`). */
export const materialVelocity: N = Fn((_: unknown, builder: N) => vec4(builder.material.userData.scrolls ? scrollVelocity : builder.material.userData.still ? vec2(0) : velocity, builder.material.userData.focus ? 1 : 0, 1))();
