import { FloatType, HalfFloatType, Layers, NodeMaterial, PerspectiveCamera, QuadMesh, RenderPipeline, RenderTarget, Vector2, Vector3, type Scene, type WebGPURenderer } from 'three/webgpu';
import { cameraFar, cameraNear, perspectiveDepthToViewZ, Fn, If, Loop, agxToneMapping, atan, builtinAOContext, builtinShadowContext, convertToTexture, exp, float, floor, fract, hash, interleavedGradientNoise, isBackgroundDepth, log2, luminance, max, min, mix, mrt, normalView, packNormalToRGB, pass, pow, rand, sRGBTransferOETF, sample, saturate, screenCoordinate, screenUV, smoothstep, texture, texture3D, uniform, unpackRGBToNormal, uv, vec2, vec3, vec4 } from './tsl.ts';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { sss } from 'three/addons/tsl/display/SSSNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { lut3D } from 'three/addons/tsl/display/Lut3DNode.js';
import { F, materialVelocity, type N } from './frame.ts';
import { buildLut } from './lut.ts';
import type { Quality } from './quality.ts';
import { LAYER_BEAUTY, LAYER_PREPASS } from './water.ts';

const layers = (...l: number[]): Layers => { const x = new Layers(); x.disableAll(); l.forEach((i) => x.enable(i)); return x; };

/** 1x1 adapted luminance, metered from last frame's HDR image. */
class AutoExposure {
  private a = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false }); private b = this.a.clone();
  private prev: N = texture(this.a.texture); readonly current: N = texture(this.a.texture); private quad: QuadMesh; readonly rate = uniform(1);
  constructor(source: N) {
    this.a.texture.name = this.b.texture.name = 'exposure'; const m = new NodeMaterial(); m.name = 'Auto exposicao';
    m.fragmentNode = Fn(() => {
      let sum: N = float(0), w = 0;
      for (let y = 0; y < 5; y++) for (let x = 0; x < 8; x++) { const u = (x + 0.5) / 8, v = (y + 0.5) / 5, k = Math.exp(-(((u - 0.5) * 2) ** 2) - ((v - 0.55) * 1.8) ** 2); w += k; sum = sum.add(log2(max(luminance(source.sample(vec2(u, v)).level(0).rgb), 0.002)).mul(k)); }
      const l = sum.div(w).clamp(-5, 5); return vec4(mix(this.prev.sample(vec2(0.5)).level(0).r, l, this.rate), 0, 0, 1);
    })();
    this.quad = new QuadMesh(m); this.quad.name = 'Auto exposicao';
  }
  update(r: WebGPURenderer, rate: number): void { this.rate.value = rate; this.prev.value = this.a.texture; r.setRenderTarget(this.b); this.quad.render(r); r.setRenderTarget(null); [this.a, this.b] = [this.b, this.a]; this.current.value = this.a.texture; }
  dispose(): void { this.a.dispose(); this.b.dispose(); this.quad.material && (this.quad.material as NodeMaterial).dispose(); }
}

export class Pipeline {
  private pipe: RenderPipeline; private exposure: AutoExposure | null = null; private disposables: { dispose(): void }[] = [];
  /** Screen-space occlusion (GTAO x contact shadow) that the water samples explicitly. */
  occlusion: N | null = null;
  readonly sunScreen = uniform(new Vector3()); readonly flash = uniform(0); readonly blurScale = uniform(1); readonly ev = uniform(0);
  private first = true; private lut = buildLut(); private tmp = new Vector3(); private size = new Vector2();
  private prePass: N = null; private scenePass: N = null;

  constructor(private renderer: WebGPURenderer, private scene: Scene, private camera: PerspectiveCamera, private sun: N) { this.pipe = new RenderPipeline(renderer); this.pipe.outputColorTransform = false; }

  /** Step 1: geometry pre-pass and screen-space occlusion. Must run before the water material is created. */
  prepare(q: Quality): void {
    for (const d of this.disposables) d.dispose(); this.disposables = []; this.occlusion = null; this.exposure?.dispose(); this.exposure = null; this.first = true;
    const { scene, camera } = this;
    const near = (d: N): N => smoothstep(140, 50, perspectiveDepthToViewZ(d, cameraNear, cameraFar).negate()); // screen-space occlusion is meaningless on sub-pixel detail far away
    const pre: N = (this.prePass = pass(scene, camera)); pre.name = 'Pre-passe'; pre.transparent = false; pre.setLayers(layers(0, LAYER_PREPASS)); pre.setMRT(mrt({ output: vec4(packNormalToRGB(normalView), 1), velocity: materialVelocity })); this.disposables.push(pre);
    pre.renderTarget.depthTexture.type = FloatType; const vel: N = pre.getTexture('velocity'); vel.type = HalfFloatType;
    const depth = pre.getTextureNode('depth'), normal = pre.getTextureNode();
    const sc: N = (this.scenePass = pass(scene, camera)); sc.name = 'Cena HDR'; sc.setLayers(layers(0, LAYER_BEAUTY)); this.disposables.push(sc);
    let ctx: N = null;
    if (q.ao > 0) {
      const a: N = ao(depth, sample((p: N) => unpackRGBToNormal(normal.sample(p).rgb)) as N, camera); a.resolutionScale = q.ao; a.radius.value = 0.9; a.thickness.value = 1.2; a.samples.value = q.ao < 1 ? 10 : 16; a.useTemporalFiltering = q.taa; this.disposables.push(a);
      this.occlusion = mix(1, a.getTextureNode().sample(screenUV).r, near(depth.sample(screenUV).r)); ctx = builtinAOContext(this.occlusion);
    }
    if (q.contact > 0) {
      const s: N = sss(depth, camera, this.sun); s.resolutionScale = q.contact; s.maxDistance.value = 0.45; s.thickness.value = 0.06; s.quality.value = q.contact < 1 ? 0.4 : 0.6; s.shadowIntensity.value = 0.85; s.useTemporalFiltering = q.taa; this.disposables.push(s);
      const sv = mix(1, s.getTextureNode().sample(screenUV).r, near(depth.sample(screenUV).r)); this.occlusion = this.occlusion ? this.occlusion.mul(mix(1, sv, 0.6)) : sv; ctx = builtinShadowContext(sv, this.sun, ctx);
    }
    if (ctx) sc.contextNode = ctx;
  }

  /** Step 2: everything after the HDR scene. */
  build(q: Quality): void {
    const { camera } = this, sc = this.scenePass, pre = this.prePass, k = F.factor as N, depth = pre.getTextureNode('depth'), velocity = pre.getTextureNode('velocity');
    if (!q.taa) sc.setMRT(null);
    let color: N = sc.getTextureNode();
    if (q.taa) { const t: N = traa(color, depth, velocity, camera); t.useSubpixelCorrection = false; this.disposables.push(t); color = t.getTextureNode ? t : color; color = convertToTexture(t.getTextureNode()); (color as N).passNode ??= t; }
    const resolved = color;
    this.exposure = new AutoExposure(sc.getTextureNode());

    if (q.motionSamples > 0) {
      const mb: N = Fn(() => {
        const p = uv(), raw = velocity.sample(p).xy.mul(vec2(0.5, -0.5)).mul(this.blurScale), len = raw.length(), cap = mix(0.012, 0.034, saturate(k)), v = raw.mul(min(float(1), cap.div(max(len, 1e-5)))).toVar(), base = resolved.sample(p).toVar();
        If(len.greaterThan(0.0012), () => {
          const jitter = interleavedGradientNoise(screenCoordinate.xy).sub(0.5), acc = vec3(0).toVar(), w = float(0).toVar();
          Loop({ start: 0, end: q.motionSamples, type: 'int', name: 'm' }, ({ m }: N) => {
            const o = p.add(v.mul(float(m).add(jitter).div(q.motionSamples).sub(0.45))), sv = velocity.sample(o).level(0).xy.mul(vec2(0.5, -0.5)).length();
            // slow neighbours (the runner, rivals) must not smear into the moving background
            const weight = saturate(sv.div(max(len, 1e-5)).mul(1.4)).add(0.01); acc.addAssign(resolved.sample(o).level(0).rgb.mul(weight)); w.addAssign(weight);
          });
          base.assign(vec4(acc.div(w), 1));
        });
        return base;
      })();
      color = convertToTexture(mb.setName ? mb : mb); (color as N).name = 'MotionBlur'; this.disposables.push(color as N);
    }

    let rays: N = null;
    if (q.godrays) {
      const mask: N = Fn(() => {
        const s = this.sunScreen as N, p = uv(), d = s.xy.sub(p).mul(0.85).div(22), noise = interleavedGradientNoise(screenCoordinate.xy), acc = float(0).toVar(), decay = float(1).toVar(), at = p.add(d.mul(noise)).toVar();
        Loop({ start: 0, end: 22, type: 'int', name: 'g' }, () => { const zz = depth.sample(at).level(0).r, inside = at.x.greaterThan(0).and(at.x.lessThan(1)).and(at.y.greaterThan(0)).and(at.y.lessThan(1)), sky = isBackgroundDepth(zz).and(inside).select(1, 0), lum = min(luminance(sc.getTextureNode().sample(at).level(0).rgb), 6); acc.addAssign(sky.mul(lum).mul(decay)); decay.mulAssign(0.955); at.addAssign(d); });
        const fall = exp(s.xy.sub(p).mul(vec2(1.6, 1)).length().mul(-2.6)); return vec4(vec3(acc.div(22).mul(fall).mul(s.z)), 1);
      })();
      rays = convertToTexture(mask, null, null, { resolutionScale: 0.5 } as N); (rays as N).name = 'GodRays'; this.disposables.push(rays);
    }

    const tex = convertToTexture(color), glow: N = q.bloom ? bloom(tex, 0.16, 0.62, 1.4) : null; if (glow) this.disposables.push(glow);
    const composite: N = Fn(() => {
      const p = uv(), c0 = p.sub(0.5), rad = c0.mul(vec2(1.25, 1)).length().mul(2), hi = smoothstep(0.62, 1.05, k), ca = c0.mul(rad.mul(rad)).mul(hi).mul(0.0055);
      const hdr = vec3((tex as N).sample(p.add(ca)).r, (tex as N).sample(p).g, (tex as N).sample(p.sub(ca)).b).toVar();
      if (glow) hdr.addAssign(glow.rgb); if (rays) hdr.addAssign((F.sunColor as N).mul(rays.r).mul(0.08));
      const avg = pow(2, this.exposure!.current.sample(vec2(0.5)).level(0).r as N), exposure = float(0.37).div(max(avg, 0.02)).clamp(0.12, 3.2).mul(pow(2, this.ev as N));
      hdr.mulAssign(exposure); const ldr = sRGBTransferOETF(agxToneMapping(max(hdr, 0) as N, float(1)) as N).toVar();
      const graded: N = (lut3D(vec4(saturate(ldr as N), 1) as N, texture3D(this.lut) as N, 32, float(1) as N) as N).rgb.toVar();
      // radial speed lines: only outside the central lane so obstacles stay clear
      const a = atan(c0.y, c0.x.mul(1.6)).div(Math.PI * 2).add(0.5), cells = float(170), id = floor(a.mul(cells)), tick = floor((F.time as N).mul(22)), h1 = hash(id.add(tick.mul(61))), h2 = hash(id.mul(3.1).add(tick.mul(17))), thin = smoothstep(0.5, 0.08, fract(a.mul(cells)).sub(0.5).abs()), start = h2.mul(0.5).add(0.72);
      const lines = thin.mul(h1.greaterThan(0.76).select(1, 0)).mul(smoothstep(start, start.add(0.45), rad)).mul(smoothstep(0.42, 1.0, k)); graded.assign(mix(graded, vec3(0.96, 1, 1), lines.mul(0.62)));
      graded.mulAssign(float(1).sub(smoothstep(0.75, 1.75, rad).mul(mix(0.24, 0.4, hi)))); graded.addAssign((rand(p.add(fract((F.time as N).mul(7.13)))) as N).sub(0.5).mul(hi).mul(0.035)); graded.assign(mix(graded, vec3(1), this.flash as N));
      return vec4(saturate(graded), 1);
    })();
    const out: N = q.taa ? composite : smaa(composite); if (!q.taa) this.disposables.push(out);
    this.pipe.outputNode = out; this.pipe.needsUpdate = true;

  }

  render(dt: number): void {
    const { camera } = this; camera.updateMatrixWorld();
    F.prevViewProj.value.copy(this.first ? F.viewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse) : F.viewProj.value); F.viewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const s = this.tmp.copy(F.sunDir.value).multiplyScalar(1000).add(camera.position), front = camera.getWorldDirection(new Vector3()).dot(F.sunDir.value); s.project(camera); this.sunScreen.value.set(s.x * 0.5 + 0.5, 0.5 - s.y * 0.5, Math.max(0, front) ** 2);
    this.blurScale.value = Math.min(1.6, 1 / 60 / Math.max(dt, 1 / 240));
    this.renderer.getDrawingBufferSize(this.size); F.resolution.value.copy(this.size);
    this.pipe.render(); this.exposure?.update(this.renderer, this.first ? 1 : 1 - Math.exp(-dt * 1.6)); this.first = false;
  }
}
