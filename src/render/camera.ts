import { MathUtils, PerspectiveCamera, Vector3 } from 'three/webgpu';
import type { Game } from '../sim/game.ts';
import { EDGE } from '../sim/track.ts';
const { damp, lerp, smoothstep } = MathUtils;

/** Chase camera: spring follow, FOV tied to speed, trauma-based shake. */
export class ChaseCamera {
  readonly camera = new PerspectiveCamera(56, 1, 0.25, 9000); trauma = 0; private pos = new Vector3(0, 2.2, 6); private look = new Vector3(0, 1.3, -6); private t = 0; private kick = 0; private roll = 0;
  /** How far from the middle of the screen the runner gets when she reaches a bank, 0 to 1. */ share = 0.6;
  /** Capture override: fixed offset and target. */ override: { pos: [number, number, number]; look: [number, number, number]; fov: number } | null = null;
  constructor() { this.camera.layers.enableAll(); }
  punch(amount: number): void { this.trauma = Math.min(1, this.trauma + amount); this.kick = Math.max(this.kick, amount); }
  /** `over` lifts the view above whatever spans the river. */
  update(game: Game, dt: number, reduced: boolean, over = 0): void {
    const c = this.camera, k = game.factor, fast = smoothstep(k, 0.2, 1); this.t += dt; this.trauma = Math.max(0, this.trauma - dt * 1.3); this.kick = damp(this.kick, 0, 3, dt);
    const portrait = smoothstep(1.2 - c.aspect, 0, 0.6), half = Math.tan((c.fov * Math.PI) / 360) * c.aspect, dist = lerp(4.7, 6.1, fast) + (game.boost > 0 ? 0.55 : 0), h = lerp(1.95, 2.25, fast) + game.y * 0.35;
    // she crosses the screen while the camera only leans after her, less the wider the view
    const px = game.x * Math.max(0.12, 1 - (this.share * half * dist) / EDGE); this.roll = damp(this.roll, reduced ? 0 : game.carve * 0.06, 4.5, dt);
    this.pos.set(damp(this.pos.x, px, 7, dt), damp(this.pos.y, h, 7, dt), damp(this.pos.z, dist, 4, dt)); this.look.set(damp(this.look.x, lerp(px, game.x, 0.2) + game.vx * 0.06, 6, dt), damp(this.look.y, 1.12 + game.y * 0.3, 8, dt), -7);
    const rumble = smoothstep(k, 0.55, 1.05) * 0.16, s = reduced ? 0 : this.trauma ** 2 + rumble ** 2, n = (a: number) => Math.sin(this.t * 31 * a + a * 9) * 0.6 + Math.sin(this.t * 57 * a + a * 4) * 0.4;
    c.position.set(this.pos.x + n(1) * s * 0.35, this.pos.y + n(1.3) * s * 0.28 + over * Math.max(0, 3.45 - this.pos.y), this.pos.z); c.up.set(this.roll + n(0.8) * s * 0.04, 1, 0); c.lookAt(this.look.x, this.look.y, this.look.z);
    let fov = lerp(52, 82, smoothstep(k, 0.1, 1.05)) + portrait * 10 + (game.boost > 0 ? 5 : 0) + this.kick * 9; if (this.override) { const o = this.override; c.up.set(0, 1, 0); c.position.set(...o.pos); c.lookAt(...o.look); fov = o.fov; c.fov = fov; }
    c.fov = damp(c.fov, fov, 5, dt); c.updateProjectionMatrix(); c.updateMatrixWorld();
  }
  /** Where a point `across` of the way from the middle to the right edge of the screen falls, `z` metres behind the runner. */
  at(across: number, z: number): number { const c = this.camera; return this.pos.x + across * Math.tan((c.fov * Math.PI) / 360) * c.aspect * (this.pos.z - z); }
  /** Where the runner is on the screen, -1 to 1. */
  where(x: number): number { return (x - this.pos.x) / Math.max(1e-3, this.at(1, 0) - this.pos.x); }
  resize(w: number, h: number): void { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
}
