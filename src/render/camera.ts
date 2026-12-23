import { MathUtils, PerspectiveCamera, Vector3 } from 'three/webgpu';
import type { Game } from '../sim/game.ts';
const { damp, lerp, smoothstep } = MathUtils;

/** Chase camera: spring follow, FOV tied to speed, trauma-based shake. */
export class ChaseCamera {
  readonly camera = new PerspectiveCamera(56, 1, 0.25, 9000); trauma = 0; private pos = new Vector3(0, 2.2, 6); private look = new Vector3(0, 1.3, -6); private t = 0; private kick = 0;
  /** Capture override: fixed offset and target. */ override: { pos: [number, number, number]; look: [number, number, number]; fov: number } | null = null;
  constructor() { this.camera.layers.enableAll(); }
  punch(amount: number): void { this.trauma = Math.min(1, this.trauma + amount); this.kick = Math.max(this.kick, amount); }
  /** `over` lifts the view above whatever spans the river. */
  update(game: Game, dt: number, reduced: boolean, over = 0): void {
    const c = this.camera, k = game.factor, fast = smoothstep(k, 0.2, 1); this.t += dt; this.trauma = Math.max(0, this.trauma - dt * 1.3); this.kick = damp(this.kick, 0, 3, dt);
    const portrait = smoothstep(1.2 - c.aspect, 0, 0.6), px = game.x * lerp(0.66, 1, portrait), dist = lerp(4.7, 6.1, fast) + (game.boost > 0 ? 0.55 : 0), h = lerp(1.95, 2.25, fast) + game.y * 0.35;
    this.pos.set(damp(this.pos.x, px, 8, dt), damp(this.pos.y, h, 7, dt), damp(this.pos.z, dist, 4, dt)); this.look.set(damp(this.look.x, game.x * 0.82, 9, dt), damp(this.look.y, 1.12 + game.y * 0.3, 8, dt), -7);
    const rumble = smoothstep(k, 0.55, 1.05) * 0.16, s = reduced ? 0 : this.trauma ** 2 + rumble ** 2, n = (a: number) => Math.sin(this.t * 31 * a + a * 9) * 0.6 + Math.sin(this.t * 57 * a + a * 4) * 0.4;
    c.position.set(this.pos.x + n(1) * s * 0.35, this.pos.y + n(1.3) * s * 0.28 + over * Math.max(0, 3.45 - this.pos.y), this.pos.z); c.up.set(Math.sin(-game.vx * 0.004) + n(0.8) * s * 0.04, 1, 0); c.lookAt(this.look.x, this.look.y, this.look.z);
    let fov = lerp(52, 82, smoothstep(k, 0.1, 1.05)) + portrait * 10 + (game.boost > 0 ? 5 : 0) + this.kick * 9; if (this.override) { const o = this.override; c.up.set(0, 1, 0); c.position.set(...o.pos); c.lookAt(...o.look); fov = o.fov; c.fov = fov; }
    c.fov = damp(c.fov, fov, 5, dt); c.updateProjectionMatrix(); c.updateMatrixWorld();
  }
  resize(w: number, h: number): void { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
}
