import { ClampToEdgeWrapping, Data3DTexture, LinearFilter, RGBAFormat } from 'three/webgpu';

/** 32³ grade in display space: deep neutral blacks, slightly cool shadows, warm highlights, restrained chroma. */
export function buildLut(size = 32): Data3DTexture {
  const d = new Uint8Array(size ** 3 * 4), s = (x: number) => Math.min(1, Math.max(0, x)); let o = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    let c = [r, g, b].map((v) => v / (size - 1)); const l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    const chroma = Math.max(...c) - Math.min(...c), sat = 1.24 - 0.3 * chroma; c = c.map((v) => l + (v - l) * sat);
    c = c.map((v) => { const x = s(v), k = x * x * (3 - 2 * x); return (x + (k - x) * 0.9) ** 1.1; });
    const sh = (1 - l) ** 3, hi = l ** 2; c[0] += -0.004 * sh + 0.018 * hi; c[1] += 0.001 * sh + 0.006 * hi; c[2] += 0.01 * sh - 0.016 * hi;
    for (const v of c) d[o++] = Math.round(s(v) * 255); d[o++] = 255;
  }
  const t = new Data3DTexture(d, size, size, size); t.format = RGBAFormat; t.minFilter = t.magFilter = LinearFilter; t.wrapS = t.wrapT = t.wrapR = ClampToEdgeWrapping; t.needsUpdate = true; t.name = 'grade'; return t;
}
