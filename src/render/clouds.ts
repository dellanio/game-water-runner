import { ClampToEdgeWrapping, Data3DTexture, HalfFloatType, LinearFilter, NodeMaterial, QuadMesh, RenderTarget, RepeatWrapping, RGFormat, type Texture, type WebGPURenderer } from 'three/webgpu';
import { Break, Fn, If, Loop, dot, exp, float, interleavedGradientNoise, max, min, mix, pow, saturate, screenCoordinate, smoothstep, texture, texture3D, uniform, uv, vec2, vec3, vec4 } from './tsl.ts';
import { B, F, type N } from './frame.ts';

/** 48³ tiling volume: R = billowy inverted Worley, G = finer erosion detail. Built once at load (~0.1 s). */
function cloudVolume(n = 48): Data3DTexture {
  const worley = (cells: number, seed: number): ((x: number, y: number, z: number) => number) => {
    const p = new Float32Array(cells ** 3 * 3); let s = seed; for (let i = 0; i < p.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) | 0; p[i] = (s >>> 8) / 16777216; }
    return (x, y, z) => { const X = x * cells, Y = y * cells, Z = z * cells, a = Math.floor(X), b = Math.floor(Y), c = Math.floor(Z); let d = 9; for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const q = (((c + k + cells) % cells) * cells * cells + ((b + j + cells) % cells) * cells + ((a + i + cells) % cells)) * 3, u = a + i + p[q] - X, v = b + j + p[q + 1] - Y, w = c + k + p[q + 2] - Z; d = Math.min(d, u * u + v * v + w * w); } return 1 - Math.min(1, Math.sqrt(d)); };
  };
  const a = worley(3, 7), b = worley(7, 11), c = worley(14, 23), d = new Uint8Array(n ** 3 * 2); let o = 0;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, v = y / n, w = z / n, f = b(u, v, w), h = c(u, v, w); d[o++] = 255 * (a(u, v, w) * 0.6 + f * 0.3 + h * 0.1); d[o++] = 255 * (f * 0.55 + h * 0.45); }
  const t = new Data3DTexture(d, n, n, n); t.format = RGFormat; t.minFilter = t.magFilter = LinearFilter; t.wrapS = t.wrapT = t.wrapR = RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; t.name = 'cloud-noise'; return t;
}

const BASE = 1150, TOP = 2700, STRIPS = 64;

/** Ray-marched cumulus baked into a half-dome panorama: full volumetric lighting for the price of one texture read. Re-baked strip by strip as the sun moves. */
export class CloudDome {
  private a: RenderTarget; private b: RenderTarget; private quad: QuadMesh; private strip = STRIPS; readonly node: N; private readonly live = uniform(0);
  constructor(masks: Texture, sky: (d: N) => N, uvToDir: (p: N) => N, width = 2048, steps = 44) {
    this.a = new RenderTarget(width, width / 4, { type: HalfFloatType, depthBuffer: false }); this.b = this.a.clone();
    for (const r of [this.a, this.b]) { r.texture.wrapS = RepeatWrapping; r.texture.wrapT = ClampToEdgeWrapping; r.texture.minFilter = r.texture.magFilter = LinearFilter; r.texture.generateMipmaps = false; r.texture.name = 'cloud-dome'; }
    this.node = texture(this.a.texture); const vol = texture3D(cloudVolume()) as N, map = texture(masks) as N;
    const density: N = (p: N, fine: boolean): N => {
      const h = p.y.sub(BASE).div(TOP - BASE), drift = vec2(this.live.mul(0.004), 0), cov = map.sample(p.xz.div(9500).add(drift)).level(0).g.mul(0.72).add(map.sample(p.zx.div(3400).add(0.31)).level(0).g.mul(0.28)), c = saturate(cov.sub(float(0.6).sub((B.clouds as N).mul(0.21))).mul(8));
      const prof = smoothstep(0, 0.09, h).mul(smoothstep(c.mul(0.85).add(0.16), c.mul(0.4), h)), n = vol.sample(p.div(1900)).level(0).r, d = saturate(c.mul(prof).mul(1.25).sub(float(1).sub(n).mul(0.62)));
      return fine ? saturate(d.sub(vol.sample(p.div(520)).level(0).g.oneMinus().mul(d.oneMinus()).mul(0.55))) : d;
    };
    const m = new NodeMaterial(); m.name = 'Nuvens';
    m.fragmentNode = Fn(() => {
      const d = uvToDir(uv()).toVar(), back = sky(d).toVar(), y = max(d.y, 0.004), t0 = float(BASE).div(y), t1 = min(float(TOP).div(y), t0.add(11000)), ds = t1.sub(t0).div(steps), L = F.sunDir as N, sun = F.sunColor as N, mu = dot(d, L);
      const hg = (g: number): N => float(1 - g * g).div(pow(float(1 + g * g).sub(mu.mul(2 * g)), 1.5)), phase = min(hg(0.78).mul(0.32).add(hg(0.35).mul(0.5)).add(hg(-0.2).mul(0.3)), 9), top = sky(vec3(0.1, 0.95, 0.1)).toVar(), side = sky(vec3(d.x, 0.16, d.z).normalize()).toVar();
      const T = float(1).toVar(), acc = vec3(0).toVar(), dist = float(0).toVar(), jit = interleavedGradientNoise(screenCoordinate.xy);
      If(t0.lessThan(60000), () => {
        Loop({ start: 0, end: steps, type: 'int', name: 'c' }, ({ c: i }: N) => {
          const t = t0.add(ds.mul(float(i).add(jit))), p = d.mul(t).toVar(), rho = density(p, true).toVar();
          If(rho.greaterThan(0.004), () => {
            const tau = float(0).toVar(); for (const [s, w] of [[45, 70], [140, 130], [340, 260], [800, 620]]) tau.addAssign(density(p.add(L.mul(s)), false).mul(w)); tau.mulAssign(0.03);
            const h = saturate(p.y.sub(BASE).div(TOP - BASE)), powder = float(1).sub(exp(rho.mul(-5))).mul(0.7).add(0.3), lit = exp(tau.negate()).mul(phase).add(exp(tau.mul(-0.22)).mul(0.24)).mul(powder);
            const S = sun.mul(lit).mul(0.17).add(top.mul(h.mul(0.5).add(rho.oneMinus().mul(0.34)).add(0.1))).add(side.mul(0.22)), tr = exp(rho.mul(ds).mul(-0.03)); acc.addAssign(S.mul(T).mul(float(1).sub(tr))); dist.addAssign(t.mul(T).mul(float(1).sub(tr))); T.mulAssign(tr);
          });
          If(T.lessThan(0.015), () => { Break(); });
        });
      });
      // high veil, then aerial perspective towards the horizon
      const q = d.xz.div(max(d.y, 0.03).add(0.16)).mul(0.1), hi = map.sample(q.mul(vec2(1, 0.42)).add(this.live.mul(0.002))).level(0).g, veil = smoothstep(0.5, 0.8, hi).mul(smoothstep(0.1, 0.4, d.y)).mul(0.42), far = exp(dist.div(max(T.oneMinus(), 0.01)).div(-26000)), high = mix(back, sun.mul(0.14).add(back.mul(0.75)), veil);
      const c = mix(back.mul(T.oneMinus()), acc, far).add(high.mul(T)); return vec4(c, mix(1, T, smoothstep(0.005, 0.03, d.y)));
    })();
    this.quad = new QuadMesh(m); this.quad.name = 'Nuvens';
  }
  /** Whole dome at once: phase change or first frame. */
  bake(r: WebGPURenderer): void { this.live.value = (F.time.value as number) % 3000; this.draw(r, this.a); this.node.value = this.a.texture; this.strip = STRIPS; }
  /** Starts a progressive refresh unless one is running. */
  refresh(): void { if (this.strip >= STRIPS) { this.strip = 0; this.live.value = (F.time.value as number) % 3000; } }
  tick(r: WebGPURenderer): void {
    if (this.strip >= STRIPS) return; const w = this.b.width / STRIPS; this.b.scissor.set(this.strip * w, 0, w, this.b.height); this.b.scissorTest = true; this.draw(r, this.b); this.b.scissorTest = false;
    if (++this.strip === STRIPS) { [this.a, this.b] = [this.b, this.a]; this.node.value = this.a.texture; }
  }
  private draw(r: WebGPURenderer, target: RenderTarget): void { const old = r.getRenderTarget(), auto = r.autoClear; r.autoClear = false; r.setRenderTarget(target); this.quad.render(r); r.setRenderTarget(old); r.autoClear = auto; }
}
