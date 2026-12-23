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
  /** 1 while a rival runs on the right: that wing folds down so it never hides them. */ rival: uniform(0),
  shock: uniform(9), vapor: uniform(0), resolution: uniform(new Vector2(1, 1)),
  viewProj: uniform(new Matrix4()), prevViewProj: uniform(new Matrix4()),
};

/** Look of the current river; swapped by applyBiome(). */
export const B = {
  shallow: uniform(new Vector3()), deep: uniform(new Vector3()), absorb: uniform(new Vector3()), crest: uniform(new Vector3()),
  /** Horizon and zenith tints, light bounced from the ground, cloud cover offset, inverse fog distances (all heights, low haze). */
  horizon: uniform(new Vector3()), zenith: uniform(new Vector3()), bounce: uniform(new Vector3()), sunBounce: uniform(new Vector3()), clouds: uniform(0), fog: uniform(new Vector2()), haze: uniform(new Vector3(1, 1, 1)),
};
type V3 = [number, number, number];
interface Look { shallow: V3; deep: V3; absorb: V3; crest: V3; horizon: V3; zenith: V3; bounce: V3; sunBounce: V3; clouds: number; fog: [number, number]; haze: V3; /** Sun elevation in degrees: mean and swing. */ sun: [number, number] }
export const LOOKS: Record<PhaseId, Look> = {
  laguna: { shallow: [0.03, 0.5, 0.47], deep: [0.006, 0.17, 0.33], absorb: [-1.05, -0.085, -0.06], crest: [0.02, 0.3, 0.26], horizon: [0.66, 1.02, 1.2], zenith: [0.9, 1.06, 1.14], bounce: [0.12, 0.3, 0.3], sunBounce: [0.06, 0.105, 0.1], clouds: 0, fog: [1 / 7000, 1 / 3400], haze: [1, 1, 1], sun: [31, 21] },
  // silty, tea-coloured water under humid white-green air
  amazonia: { shallow: [0.23, 0.2, 0.075], deep: [0.075, 0.085, 0.03], absorb: [-0.62, -0.55, -1.25], crest: [0.2, 0.17, 0.05], horizon: [0.92, 1.03, 0.92], zenith: [0.96, 1.05, 1.02], bounce: [0.1, 0.17, 0.07], sunBounce: [0.045, 0.06, 0.022], clouds: 0.05, fog: [1 / 2300, 1 / 750], haze: [0.93, 1.03, 0.95], sun: [38, 17] },
  // deep emerald reservoir between red walls, dry air, hard light
  'sao-francisco': { shallow: [0.02, 0.36, 0.23], deep: [0.004, 0.13, 0.115], absorb: [-0.95, -0.15, -0.2], crest: [0.02, 0.28, 0.17], horizon: [0.84, 0.99, 1.12], zenith: [0.82, 1.0, 1.2], bounce: [0.27, 0.17, 0.11], sunBounce: [0.11, 0.065, 0.04], clouds: -0.05, fog: [1 / 5200, 1 / 2400], haze: [1.06, 0.99, 0.94], sun: [47, 15] },
};
export function applyBiome(id: PhaseId): void { const l = LOOKS[id]; for (const k of ['shallow', 'deep', 'absorb', 'crest', 'horizon', 'zenith', 'bounce', 'sunBounce', 'haze'] as const) B[k].value.set(...l[k]); B.clouds.value = l.clouds; B.fog.value.set(...l.fog); }

/** World position in track space: x across, y up, z increasing along the run. Stable while the world scrolls. */
export const trackPosition: N = Fn(() => vec3(positionWorld.x, positionWorld.y, F.scroll.sub(positionWorld.z)))();

/** Motion vector of anything that moves rigidly with the world (instancing-safe). */
const currentClip: N = varying(F.viewProj.mul(vec4(positionWorld, 1)));
const previousClip: N = varying(F.prevViewProj.mul(vec4(positionWorld.sub(vec3(0, 0, F.scrollDelta)), 1)));
export const scrollVelocity: N = vec2(currentClip.xy.div(currentClip.w).sub(previousClip.xy.div(previousClip.w)));

/** Velocity for the pre-pass: world objects opt in to scrollVelocity through userData; vertex-animated things glued to the runner are `still`. */
export const materialVelocity: N = Fn((_: unknown, builder: N) => (builder.material.userData.scrolls ? scrollVelocity : builder.material.userData.still ? vec2(0) : velocity))();
