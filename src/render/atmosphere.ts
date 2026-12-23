import { BackSide, ClampToEdgeWrapping, Color, DataTexture, HalfFloatType, LinearFilter, Mesh, MeshBasicNodeMaterial, NodeMaterial, PMREMGenerator, QuadMesh, RenderTarget, RepeatWrapping, Scene, SphereGeometry, Vector3, type Texture, type WebGPURenderer } from 'three/webgpu';
import { Fn, Loop, If, atan, cos, dot, exp, float, max, mix, normalize, positionWorldDirection, pow, saturate, sin, smoothstep, sqrt, texture, uv, vec2, vec3, vec4, cameraPosition, positionWorld, fog, luminance, asin } from './tsl.ts';
import { CloudDome } from './clouds.ts';
import { B, F, type N } from './frame.ts';

const PI = Math.PI, RE = 6360e3, RA = 6420e3, HR = 8000, HM = 1200;
const BR = [5.8e-6, 13.5e-6, 33.1e-6] as const, BM = 3.2e-6, BO = [0.65e-6, 1.88e-6, 0.085e-6] as const, SUN = 22;

/** Sun colour through the atmosphere, on the CPU (Chapman-style air mass). */
export function sunTransmittance(elevation: number, out: Color): Color {
  const deg = Math.max(elevation, 0.001) * 180 / PI, mass = 1 / (Math.sin(Math.max(elevation, 0.001)) + 0.50572 * (deg + 6.07995) ** -1.6364);
  const t = (i: 0 | 1 | 2) => Math.exp(-(BR[i] * HR + BM * 1.1 * HM + BO[i] * 9000) * mass);
  return out.setRGB(t(0), t(1), t(2));
}

const rayExit: N = Fn(([o, d, r]: N[]) => { const b = dot(o, d), c = dot(o, o).sub(r.mul(r)); return sqrt(max(b.mul(b).sub(c), 0)).sub(b); });

/** Rayleigh + Mie single scattering, ray-marched, with a cheap multiple-scattering lift. */
const scatter: N = Fn(([dir]: N[]) => {
  const o = vec3(0, RE + 300, 0), sun = F.sunDir as N, len = rayExit(o, dir, float(RA)), ds = len.div(14), mu = dot(dir, sun);
  const pr = mu.mul(mu).add(1).mul(3 / (16 * PI)), g = 0.76, pm = float((3 / (8 * PI)) * ((1 - g * g) / (2 + g * g))).mul(mu.mul(mu).add(1)).div(pow(float(1 + g * g).sub(mu.mul(2 * g)), 1.5));
  const br = vec3(...BR), bo = vec3(...BO), odR = float(0).toVar(), odM = float(0).toVar(), sumR = vec3(0).toVar(), sumM = vec3(0).toVar();
  Loop(14, ({ i }: N) => {
    const p = o.add(dir.mul(ds.mul(float(i).add(0.5)))), h = p.length().sub(RE), hr = exp(h.div(-HR)).mul(ds), hm = exp(h.div(-HM)).mul(ds);
    odR.addAssign(hr); odM.addAssign(hm);
    const ls = rayExit(p, sun, float(RA)).div(5), lr = float(0).toVar(), lm = float(0).toVar();
    Loop({ start: 0, end: 5, type: 'int', name: 'j' }, ({ j }: N) => { const q = p.add(sun.mul(ls.mul(float(j).add(0.5)))).length().sub(RE); lr.addAssign(exp(q.div(-HR)).mul(ls)); lm.addAssign(exp(q.div(-HM)).mul(ls)); });
    const tau = br.add(bo).mul(odR.add(lr)).add(float(BM * 1.1).mul(odM.add(lm))), att = exp(tau.negate());
    sumR.addAssign(att.mul(hr)); sumM.addAssign(att.mul(hm));
  });
  const single = sumR.mul(br).mul(pr).add(sumM.mul(BM).mul(pm)).mul(SUN), multi = sumR.mul(br).mul(SUN * 0.035);
  return single.add(multi);
});

/** Direction <-> LUT mapping: more texels near the horizon. */
const dirToUv: N = Fn(([d]: N[]) => { const el = asin(d.y.clamp(-1, 1)).div(PI / 2); return vec2(atan(d.z, d.x).div(2 * PI).add(0.5), sqrt(saturate(el))); });
const uvToDir: N = Fn(([p]: N[]) => { const az = p.x.sub(0.5).mul(2 * PI), el = p.y.mul(p.y).mul(PI / 2); return vec3(cos(az).mul(cos(el)), sin(el), sin(az).mul(cos(el))); });

export class Atmosphere {
  readonly lut = new RenderTarget(256, 128, { type: HalfFloatType, depthBuffer: false });
  readonly env = new Scene();
  private quad: QuadMesh; private pmrem: PMREMGenerator; private lutNode: N; private masks: N; readonly clouds: CloudDome;
  private lastLut = new Vector3(); private lastEnv = new Vector3(9, 9, 9);
  private envTarget: N = null; private lastDome = new Vector3();

  constructor(private renderer: WebGPURenderer, masks: Texture, domeWidth = 2048) {
    const t = this.lut.texture; t.wrapS = RepeatWrapping; t.wrapT = ClampToEdgeWrapping; t.minFilter = t.magFilter = LinearFilter; t.generateMipmaps = false; t.name = 'sky-lut';
    const m = new NodeMaterial(); m.name = 'Atmosphere LUT'; m.fragmentNode = Fn(() => vec4(scatter(uvToDir(uv())), 1))();
    this.quad = new QuadMesh(m); this.quad.name = 'Atmosphere LUT';
    this.lutNode = texture(t); this.masks = texture(masks); this.pmrem = new PMREMGenerator(renderer); this.clouds = new CloudDome(masks, (d) => this.sky(d), uvToDir, domeWidth);
    const em = new MeshBasicNodeMaterial({ side: BackSide }); em.fog = false; em.colorNode = this.envRadiance(positionWorldDirection);
    this.env.add(new Mesh(new SphereGeometry(10, 48, 24), em));
  }

  /** Clear sky radiance from the scattering table. */
  sky(d: N): N { const c = this.lutNode.sample(dirToUv(d)).level(0).rgb, l = luminance(c); return max(mix(vec3(l), c, 0.92), 0).mul(B.zenith); }
  /** Sky with clouds; alpha is how much of the sun gets through. `fray` bends the lookup so cloud edges keep detail finer than the panorama. */
  dome(d: N, fray = false): N { const u = dirToUv(vec3(d.x, max(d.y, 0.0005), d.z)); if (!fray) return this.clouds.node.sample(u).level(0); const w = (q: number, k: number): N => this.masks.sample(vec2(u.x.mul(q), u.y.mul(q * 0.3))).level(0).rg.sub(vec2(0.31, 0.5)).mul(k); return this.clouds.node.sample(u.add(w(24, 0.0045)).add(w(71, 0.0022))).level(0); }

  background(): N {
    return Fn(() => {
      const d = normalize(positionWorldDirection), s = this.dome(d, true), c = s.rgb.toVar(), mu = dot(d, F.sunDir as N), open = s.a;
      c.addAssign((F.sunColor as N).mul(smoothstep(0.99985, 0.99994, mu).mul(40).mul(F.disc).mul(open).add(pow(saturate(mu), 1400).mul(1.6).mul(open.mul(0.8).add(0.2))).add(pow(saturate(mu), 90).mul(0.12)))); return vec4(c, 1);
    })();
  }

  /** What lights the scene: the cloudy dome above, light bounced from water and banks below. */
  private envRadiance(d0: N): N {
    return Fn(() => {
      const d = normalize(d0), c = this.dome(d).rgb.toVar(); If(d.y.lessThan(0), () => { c.assign((F.sunColor as N).mul(saturate((F.sunDir as N).y)).mul(B.sunBounce).add(this.sky(vec3(d.x, 0.12, d.z).normalize()).mul(B.bounce))); }); return c;
    })();
  }

  /** Aerial perspective plus low haze over the water, coloured by the sky behind the object. */
  fogNode(): N {
    const v: N = positionWorld.sub(cameraPosition), dist = v.length(), d = v.div(dist), horizon = this.sky(normalize(vec3(d.x, max(d.y, 0.035), d.z)));
    const haze = float(1).sub(exp(dist.mul((B.fog as N).x.negate()))), low = float(1).sub(exp(dist.mul((B.fog as N).y.negate()))).mul(exp(max(positionWorld.y as N, 0).div(-60))), toSun = pow(saturate(dot(d, F.sunDir as N)), 8);
    return fog(horizon.mul(B.haze).add((F.sunColor as N).mul(toSun).mul(0.09)), saturate(haze.add(low.mul(0.4))).min(0.95));
  }

  /** Re-bakes the LUT and the PMREM only when the sun moved enough to matter. */
  update(scene: Scene, force = false): void {
    const s = F.sunDir.value as Vector3;
    if (force || s.angleTo(this.lastLut) > 0.004) {
      this.lastLut.copy(s); const rt = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(this.lut); this.quad.render(this.renderer); this.renderer.setRenderTarget(rt);
    }
    if (force) { this.lastDome.copy(s); this.clouds.bake(this.renderer); } else { if (s.angleTo(this.lastDome) > 0.012) { this.lastDome.copy(s); this.clouds.refresh(); } this.clouds.tick(this.renderer); }
    if (force || s.angleTo(this.lastEnv) > 0.055) {
      this.lastEnv.copy(s);
      this.envTarget = this.pmrem.fromScene(this.env, 0, 0.1, 50, { renderTarget: this.envTarget }); scene.environment = this.envTarget.texture;
    }
  }
}

/** 1x1 stand-in while a texture is missing (tests, failed downloads). */
export const solid = (r: number, g: number, b: number, a = 255): DataTexture => { const t = new DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.wrapS = t.wrapT = RepeatWrapping; t.needsUpdate = true; return t; };
