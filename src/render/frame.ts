import { Color, Matrix4, Vector2, Vector3 } from 'three/webgpu';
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

/** World position in track space: x across, y up, z increasing along the run. Stable while the world scrolls. */
export const trackPosition: N = Fn(() => vec3(positionWorld.x, positionWorld.y, F.scroll.sub(positionWorld.z)))();

/** Motion vector of anything that moves rigidly with the world (instancing-safe). */
const currentClip: N = varying(F.viewProj.mul(vec4(positionWorld, 1)));
const previousClip: N = varying(F.prevViewProj.mul(vec4(positionWorld.sub(vec3(0, 0, F.scrollDelta)), 1)));
export const scrollVelocity: N = vec2(currentClip.xy.div(currentClip.w).sub(previousClip.xy.div(previousClip.w)));

/** Velocity for the pre-pass: world objects opt in to scrollVelocity through userData; vertex-animated things glued to the runner are `still`. */
export const materialVelocity: N = Fn((_: unknown, builder: N) => (builder.material.userData.scrolls ? scrollVelocity : builder.material.userData.still ? vec2(0) : velocity))();
