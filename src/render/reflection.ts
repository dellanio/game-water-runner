import { HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, PerspectiveCamera, Plane, RenderTarget, Vector2, Vector3, Vector4, WebGPUCoordinateSystem, type Scene, type WebGPURenderer } from 'three/webgpu';
import { texture, uniform } from './tsl.ts';
import { F, type N } from './frame.ts';

/** The world mirrored in the water plane (y = 0), rendered once per frame at reduced size. The water looks it up along the true reflected ray of every wave. */
export class Reflection {
  readonly target = new RenderTarget(4, 4, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
  readonly node: N = texture(this.target.texture); readonly viewProj = uniform(new Matrix4());
  private cam = new PerspectiveCamera(); private size = new Vector2(); private clip = new Plane(); private q = new Vector4(); private c = new Vector4(); private look = new Vector3(); private up = new Vector3();
  constructor(private scale: number) { this.target.texture.name = 'reflexo'; this.cam.layers.set(0); }
  render(r: WebGPURenderer, scene: Scene, camera: PerspectiveCamera): void {
    r.getDrawingBufferSize(this.size).multiplyScalar(this.scale).round(); if (this.target.width !== this.size.x || this.target.height !== this.size.y) this.target.setSize(Math.max(4, this.size.x), Math.max(4, this.size.y));
    const v = this.cam, p = v.projectionMatrix, e = p.elements; camera.getWorldDirection(this.look); this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    v.coordinateSystem = camera.coordinateSystem; v.position.set(camera.position.x, -camera.position.y, camera.position.z); v.up.set(-this.up.x, this.up.y, -this.up.z); v.lookAt(this.look.set(this.look.x, -this.look.y, this.look.z).add(v.position)); v.near = camera.near; v.far = camera.far; v.updateMatrixWorld();
    // a slightly wider lens, so steep waves still find the scene outside the main frame
    p.copy(camera.projectionMatrix); e[0] *= 0.86; e[5] *= 0.86; (this.viewProj.value as Matrix4).multiplyMatrices(p, v.matrixWorldInverse);
    // oblique near plane on the water surface (Lengyel): nothing under water leaks into the mirror
    this.clip.normal.set(0, 1, 0); this.clip.constant = 0.02; this.clip.applyMatrix4(v.matrixWorldInverse); const c = this.c.set(this.clip.normal.x, this.clip.normal.y, this.clip.normal.z, this.clip.constant), q = this.q;
    q.set((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); c.multiplyScalar(1 / c.dot(q)); e[2] = c.x; e[6] = c.y; e[10] = r.coordinateSystem === WebGPUCoordinateSystem ? c.z : c.z + 1; e[14] = c.w; v.projectionMatrixInverse.copy(p).invert();
    const name = scene.name, old = r.getRenderTarget(), disc = F.disc.value; scene.name = 'Reflexo'; F.disc.value = 0; r.setRenderTarget(this.target); r.render(scene, v); r.setRenderTarget(old); scene.name = name; F.disc.value = disc;
  }
  dispose(): void { this.target.dispose(); }
}
