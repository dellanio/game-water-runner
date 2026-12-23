import { DirectionalLight, type PerspectiveCamera, type Scene } from 'three/webgpu';
import { PCFShadowFilter, Fn, If, float, interleavedGradientNoise, ivec2, max, reference, saturate, screenCoordinate, texture, textureLoad, vec2, vogelDiskSample, renderGroup } from './tsl.ts';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import type { Quality } from './quality.ts';
import type { N } from './frame.ts';

/** Percentage-closer soft shadows: blocker search, penumbra estimate, variable Vogel-disk PCF. */
const pcss: N = Fn(({ depthTexture, shadowCoord, shadow }: N, builder: N) => {
  if (!builder.renderer.backend.isWebGPUBackend) return PCFShadowFilter({ depthTexture, shadowCoord, shadow } as N);
  const size: N = reference('mapSize', 'vec2', shadow).setGroup(renderGroup), phi = interleavedGradientNoise(screenCoordinate.xy).mul(6.2832), z = shadowCoord.z, blockers = float(0).toVar(), sum = float(0).toVar(), lit = float(1).toVar();
  const search = 7;
  for (let i = 0; i < 6; i++) {
    const p = shadowCoord.xy.mul(size).add(vogelDiskSample(i, 6, phi).mul(search)).clamp(vec2(0), size.sub(1)), d: N = textureLoad(depthTexture, ivec2(p)).r;
    If(d.lessThan(z.sub(0.0004)), () => { blockers.addAssign(1); sum.addAssign(d); });
  }
  If(blockers.greaterThan(0), () => {
    const gap = z.sub(sum.div(blockers)), radius = max(saturate(gap.mul(9)).mul(search), 1.1).div(size.x); let acc: N = float(0);
    for (let i = 0; i < 9; i++) acc = acc.add((texture(depthTexture, shadowCoord.xy.add(vogelDiskSample(i, 9, phi).mul(radius))) as N).compare(z));
    lit.assign(acc.div(9));
  });
  return lit;
});

export class Sun {
  readonly light = new DirectionalLight(0xffffff, 1);
  private csm: CSMShadowNode | null = null; private fov = 0;
  constructor(private scene: Scene, private camera: PerspectiveCamera) {
    const s = this.light.shadow; this.light.castShadow = true; this.light.name = 'Sol'; s.bias = -0.0002; s.normalBias = 0.03; s.radius = 2.2; s.camera.near = 1; s.camera.far = 420;
    scene.add(this.light, this.light.target);
  }
  configure(q: Quality): void {
    this.csm?.dispose();
    const s = this.light.shadow; s.mapSize.set(q.shadowSize, q.shadowSize); (s as N).filterNode = pcss;
    const csm = new CSMShadowNode(this.light, { cascades: q.cascades, maxFar: q.shadowFar, mode: 'practical', lightMargin: 90 }); csm.fade = true;
    this.csm = csm; (s as N).shadowNode = csm; this.fov = 0; (this.scene as N).needsUpdate = true;
  }
  /** While frozen, another camera reuses the last shadow maps instead of drawing every cascade again. */
  freeze(on: boolean): void { for (const l of (this.csm as N)?.lights ?? []) l.shadow.autoUpdate = !on; }
  update(dir: { x: number; y: number; z: number }): void {
    this.light.position.set(dir.x * 100, dir.y * 100, dir.z * 100);
    if (this.csm && Math.abs(this.camera.fov - this.fov) > 1.5) { this.fov = this.camera.fov; this.csm.updateFrustums(); }
  }
}
