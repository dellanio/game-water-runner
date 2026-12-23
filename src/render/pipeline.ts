import { FloatType, HalfFloatType, Layers, Matrix4, NodeMaterial, PerspectiveCamera, QuadMesh, RenderPipeline, RenderTarget, Vector2, Vector3, type Scene, type Texture, type WebGPURenderer } from 'three/webgpu';
import { abs, dot, normalize, perspectiveDepthToViewZ, positionView, Fn, If, Loop, agxToneMapping, atan, builtinAOContext, builtinShadowContext, convertToTexture, exp, float, floor, fract, hash, interleavedGradientNoise, isBackgroundDepth, log2, luminance, max, min, mix, mrt, normalView, packNormalToRGB, pass, pow, rand, sRGBTransferOETF, sample, saturate, screenCoordinate, screenUV, smoothstep, texture, texture3D, uniform, unpackRGBToNormal, uv, vec2, vec3, vec4 } from './tsl.ts';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { sss } from 'three/addons/tsl/display/SSSNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { lut3D } from 'three/addons/tsl/display/Lut3DNode.js';
import { B, F, SCROLL_PERIOD, materialVelocity, type N } from './frame.ts';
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
  readonly sunScreen = uniform(new Vector3()); readonly flash = uniform(0); readonly blurScale = uniform(1); readonly ev = uniform(0); private readonly invViewProj = uniform(new Matrix4()); private readonly eye = uniform(new Vector3()); private readonly near = uniform(0.25); private readonly far = uniform(9000);
  private first = true; private lut = buildLut(); private tmp = new Vector3(); private size = new Vector2();
  private masks: N; private prePass: N = null; private scenePass: N = null;

  constructor(private renderer: WebGPURenderer, private scene: Scene, private camera: PerspectiveCamera, private sun: N, masks: Texture) { this.masks = texture(masks); this.pipe = new RenderPipeline(renderer); this.pipe.outputColorTransform = false; }

  /** Step 1: geometry pre-pass and screen-space occlusion. Must run before the water material is created. */
  prepare(q: Quality): void {
    for (const d of this.disposables) d.dispose(); this.disposables = []; this.occlusion = null; this.exposure?.dispose(); this.exposure = null; this.first = true;
    const { scene, camera } = this;
    const near = smoothstep(140, 50, positionView.z.negate()); // screen-space occlusion is meaningless on sub-pixel detail far away. Uses positionView, not the depth texture: the water already sits at the 16-texture limit of WebGPU
    const pre: N = (this.prePass = pass(scene, camera)); pre.name = 'Pre-passe'; pre.transparent = false; pre.setLayers(layers(0, LAYER_PREPASS)); pre.setMRT(mrt({ output: vec4(packNormalToRGB(normalView), 1), velocity: materialVelocity })); this.disposables.push(pre);
    pre.renderTarget.depthTexture.type = FloatType; const vel: N = pre.getTexture('velocity'); vel.type = HalfFloatType;
    const depth = pre.getTextureNode('depth'), normal = pre.getTextureNode();
    const sc: N = (this.scenePass = pass(scene, camera)); sc.name = 'Cena HDR'; sc.setLayers(layers(0, LAYER_BEAUTY)); this.disposables.push(sc);
    let ctx: N = null;
    if (q.ao > 0) {
      const a: N = ao(depth, sample((p: N) => unpackRGBToNormal(normal.sample(p).rgb)) as N, camera); a.resolutionScale = q.ao; a.radius.value = 0.9; a.thickness.value = 1.2; a.samples.value = q.ao < 1 ? 10 : 16; a.useTemporalFiltering = q.taa; this.disposables.push(a);
      this.occlusion = mix(1, a.getTextureNode().sample(screenUV).r, near); ctx = builtinAOContext(this.occlusion);
    }
    if (q.contact > 0) {
      const s: N = sss(depth, camera, this.sun); s.resolutionScale = q.contact; s.maxDistance.value = 0.45; s.thickness.value = 0.06; s.quality.value = q.contact < 1 ? 0.4 : 0.6; s.shadowIntensity.value = 0.85; s.useTemporalFiltering = q.taa; this.disposables.push(s);
      const sv = mix(1, s.getTextureNode().sample(screenUV).r, near); this.occlusion = this.occlusion ? this.occlusion.mul(mix(1, sv, 0.6)) : sv; ctx = builtinShadowContext(sv, this.sun, ctx);
    }
    if (ctx) sc.contextNode = ctx;
  }

  /** Step 2: everything after the HDR scene. */
  build(q: Quality): void {
    const { camera } = this, sc = this.scenePass, pre = this.prePass, k = F.factor as N, depth = pre.getTextureNode('depth'), velocity = pre.getTextureNode('velocity');
    if (!q.taa) sc.setMRT(null); F.hashed.value = q.taa ? 1 : 0;
    let color: N = sc.getTextureNode();
    if (q.taa) { const t: N = traa(color, depth, velocity, camera); t.useSubpixelCorrection = false; this.disposables.push(t); color = t.getTextureNode ? t : color; color = convertToTexture(t.getTextureNode()); (color as N).passNode ??= t; }
    const resolved = color;
    this.exposure = new AutoExposure(sc.getTextureNode());

    if (q.motionSamples > 0) {
      const mb: N = Fn(() => {
        // the lens follows the runner, so she keeps only a trace of the smear
        const p = uv(), here = velocity.sample(p), raw = here.xy.mul(vec2(0.5, -0.5)).mul(this.blurScale).mul(here.z.mul(-0.82).add(1)), len = raw.length(), cap = mix(0.012, 0.034, saturate(k)), v = raw.mul(min(float(1), cap.div(max(len, 1e-5)))).toVar(), base = resolved.sample(p).toVar();
        If(len.greaterThan(0.0012), () => {
          const jitter = interleavedGradientNoise(screenCoordinate.xy).sub(0.5), acc = vec3(0).toVar(), w = float(0).toVar();
          Loop({ start: 0, end: q.motionSamples, type: 'int', name: 'm' }, ({ m }: N) => {
            const o = p.add(v.mul(float(m).add(jitter).div(q.motionSamples).sub(0.45))), there = velocity.sample(o).level(0), sv = there.xy.mul(vec2(0.5, -0.5)).length().mul(mix(there.z.oneMinus(), 1, here.z));
            // slow neighbours (the runner, rivals) must not smear into the moving background
            const weight = saturate(sv.div(max(len, 1e-5)).mul(1.4)).add(0.01); acc.addAssign(resolved.sample(o).level(0).rgb.mul(weight)); w.addAssign(weight);
          });
          base.assign(vec4(acc.div(w), 1));
        });
        return base;
      })();
      color = convertToTexture(mb.setName ? mb : mb); (color as N).name = 'MotionBlur'; this.disposables.push(color as N);
    }

    // ground mist marched through a thin slab over the water, carved into shafts by whatever stands between the camera and the sun
    let mist: N = null;
    if (q.mist > 0) {
      const world = (p: N, z: N): N => { const h = (this.invViewProj as N).mul(vec4(p.x.mul(2).sub(1), p.y.mul(-2).add(1), z, 1)); return h.xyz.div(h.w); };
      const march: N = Fn(() => {
        const p = uv(), zz = depth.sample(p).level(0).r, far = isBackgroundDepth(zz), o = this.eye as N, hit = world(p, far.select(0.5, zz)), d = normalize(hit.sub(o)).toVar(), len = far.select(900, hit.sub(o).length()).min(900).toVar(), noise = interleavedGradientNoise(screenCoordinate.xy.add((F.time as N).mul(60).mod(64).floor().mul(5.588)));
        // radial occlusion towards the sun
        const s = this.sunScreen as N, step = s.xy.sub(p).mul(0.8).div(16), at = p.add(step.mul(noise)).toVar(), open = float(0).toVar();
        Loop({ start: 0, end: 16, type: 'int', name: 'g' }, () => { const inside = at.x.greaterThan(0).and(at.x.lessThan(1)).and(at.y.greaterThan(0)).and(at.y.lessThan(1)); open.addAssign(isBackgroundDepth(depth.sample(at).level(0).r).and(inside).select(1, 0)); at.addAssign(step); });
        const shaft = mix(0.55, open.div(16).pow(1.4).mul(1.7), s.z), mu = dot(d, F.sunDir as N), glow = float(0.42).div(pow(float(1.49).sub(mu.mul(1.4)), 1.5)).mul(0.5).add(0.12);
        const H = (B.mist as N).y, top = H.mul(3.2), t1 = d.y.greaterThan(0).select(top.sub(o.y).max(0).div(max(d.y, 1e-4)), o.y.div(max(d.y.negate(), 1e-4))).min(len), T = float(1).toVar(), acc = float(0).toVar();
        Loop({ start: 0, end: q.mist, type: 'int', name: 'n' }, ({ n }: N) => {
          const a = float(n).add(noise).div(q.mist), t = a.mul(a).mul(t1), dt = a.mul(2).div(q.mist).mul(t1), w = o.add(d.mul(t)), xz = vec2(w.x, (F.scroll as N).sub(w.z)), wind = vec2((F.time as N).mul(0.0016), (F.time as N).mul(0.0008));
          const puff = this.masks.sample(xz.mul(14 / SCROLL_PERIOD).add(wind)).level(0).g.mul(0.62).add(this.masks.sample(xz.yx.mul(47 / SCROLL_PERIOD).add(vec2(w.y.mul(0.012), 0)).sub(wind.mul(2.3))).level(0).g.mul(0.38));
          // lanes stay readable: the mist gathers along the banks and in the distance
          const clearing = mix(smoothstep(4, 22, abs(w.x)), 1, smoothstep(90, 320, t)).mul(0.9).add(0.1), rho = smoothstep(0.44, 0.68, puff).mul(exp(max(w.y, 0).div(H).negate())).mul(clearing).mul(smoothstep(6, 40, t)).mul((B.mist as N).x).mul(0.02), tr = exp(rho.mul(dt).negate()); acc.addAssign(T.mul(float(1).sub(tr))); T.mulAssign(tr);
        });
        // thin beams in clear air as well
        const beam = shaft.mul(s.z).mul(exp(s.xy.sub(p).mul(vec2(1.6, 1)).length().mul(-2.6))).mul(0.03);
        return vec4((F.sunColor as N).mul(glow).mul(shaft).mul(0.24).add((F.skyColor as N).mul(0.5)).mul(acc).add((F.sunColor as N).mul(beam)), T);
      })();
      mist = convertToTexture(march, null, null, { resolutionScale: 0.5, type: HalfFloatType } as N); (mist as N).name = 'Nevoa'; this.disposables.push(mist);
    }

    const tex = convertToTexture(color), glow: N = q.bloom ? bloom(tex, 0.16, 0.62, 1.4) : null; if (glow) this.disposables.push(glow);
    const composite: N = Fn(() => {
      const p = uv(), c0 = p.sub(0.5), rad = c0.mul(vec2(1.25, 1)).length().mul(2), hi = smoothstep(0.62, 1.05, k), ca = c0.mul(rad.mul(rad)).mul(hi).mul(0.0055);
      const hdr = vec3((tex as N).sample(p.add(ca)).r, (tex as N).sample(p).g, (tex as N).sample(p.sub(ca)).b).toVar();
      if (q.taa) { // the temporal filter softens fine texture; relative contrast against the four neighbours brings it back without halos
        const px = vec2(1).div(F.resolution as N), lum = (x: number, y: number): N => luminance((tex as N).sample(p.add(px.mul(vec2(x, y)))).rgb), around = lum(1, 0).add(lum(-1, 0)).add(lum(0, 1)).add(lum(0, -1)).mul(0.25), here = luminance(hdr); hdr.mulAssign(here.sub(around).div(max(max(here, around), 1e-3)).mul(0.7).add(1).clamp(0.8, 1.22)); }
      if (glow) hdr.addAssign(glow.rgb); if (mist) { // depth-aware upsample keeps the half-resolution mist off nearby silhouettes
        const z0 = perspectiveDepthToViewZ(depth.sample(p).level(0).r, this.near, this.far).toVar(), sum = vec4(0).toVar(), w = float(1e-4).toVar(), px = vec2(1).div(F.resolution as N); for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const u = p.add(px.mul(vec2(x, y))), dz = abs(perspectiveDepthToViewZ(depth.sample(u).level(0).r, this.near, this.far).sub(z0)).div(max(abs(z0), 0.1)), k = exp(dz.mul(-24)).add(1e-3); sum.addAssign((mist as N).sample(u).mul(k)); w.addAssign(k); }
        const f = sum.div(w).toVar(); hdr.assign(hdr.mul(f.a.clamp(0, 1)).add(f.rgb)); }
      const avg = pow(2, this.exposure!.current.sample(vec2(0.5)).level(0).r as N), exposure = float(0.145).div(max(avg, 0.02)).clamp(0.12, 5).mul(pow(2, this.ev as N));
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
    this.invViewProj.value.copy(F.viewProj.value).invert(); this.eye.value.copy(camera.position); this.near.value = camera.near; this.far.value = camera.far;
    const s = this.tmp.copy(F.sunDir.value).multiplyScalar(1000).add(camera.position), front = camera.getWorldDirection(new Vector3()).dot(F.sunDir.value); s.project(camera); this.sunScreen.value.set(s.x * 0.5 + 0.5, 0.5 - s.y * 0.5, Math.max(0, front) ** 2);
    this.blurScale.value = Math.min(1.6, 1 / 60 / Math.max(dt, 1 / 240));
    this.renderer.getDrawingBufferSize(this.size); F.resolution.value.copy(this.size);
    this.pipe.render(); this.exposure?.update(this.renderer, this.first ? 1 : 1 - Math.exp(-dt * 1.6)); this.first = false;
  }
}
