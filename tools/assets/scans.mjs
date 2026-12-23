// Photogrammetry surfaces (Poly Haven / Texture Haven, CC0), packed as two texture arrays: albedo and normal.xy + roughness.
// Source: the npm mirror inside aframe-enviropacks@0.10.0, whose Readme states the licence of every file.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import sharp from 'sharp';
const TARBALL = 'https://registry.npmjs.org/aframe-enviropacks/-/aframe-enviropacks-0.10.0.tgz';
/** Layer order is shared with src/render/surface.ts. */
export const LAYERS = [['sandstone_cracks', 'AO'], ['rock_05', 'ao'], ['mossy_rock', 'ao'], ['forrest_ground_03', 'AO'], ['aerial_grass_rock', 'ao'], ['bark_brown_02', 'ao']];

export async function fetchScans(cache) {
  const dir = path.join(cache, 'package/asset'); if (fs.existsSync(path.join(dir, 'rock_05_2k_jpg'))) return dir;
  fs.mkdirSync(cache, { recursive: true }); const tgz = path.join(cache, 'scans.tgz'), r = await fetch(TARBALL); if (!r.ok) throw new Error(`scans: HTTP ${r.status}`); fs.writeFileSync(tgz, Buffer.from(await r.arrayBuffer()));
  execFileSync('tar', ['xzf', tgz, '-C', cache]); fs.unlinkSync(tgz); return dir;
}

const raw = (f, n, ch) => sharp(f).resize(n, n, { kernel: 'lanczos3' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true }).then(({ data, info }) => (k) => data[k * info.channels + Math.min(ch ?? 0, info.channels - 1)]);
const rgb = async (f, n) => { const { data } = await sharp(f).resize(n, n, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return data; };
/** Returns RGBA slices for both arrays plus the mean linear albedo of each layer, used to tint without losing the photo. */
export async function surfaces(dir, n) {
  const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), srgb = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055), albedo = [], detail = [], mean = [];
  for (const [name, ao] of LAYERS) {
    const f = (s) => path.join(dir, `${name}_2k_jpg`, `${name}_${s}_2k.jpg`), [c, nm, ro, oc] = await Promise.all([rgb(f('diff'), n), rgb(f('nor'), n), raw(f('rough'), n), raw(f(ao), n)]);
    const a = new Uint8Array(n * n * 4), d = new Uint8Array(n * n * 4), m = [0, 0, 0];
    // low-frequency lighting baked in the photos makes tiling obvious: divide it out against a heavy blur, keep 30%
    const s = 24, small = await sharp(Buffer.from(c), { raw: { width: n, height: n, channels: 3 } }).resize(s, s, { kernel: 'cubic' }).raw().toBuffer(), avg = [0, 1, 2].map((k) => { let t = 0; for (let i = 0; i < s * s; i++) t += lin(small[i * 3 + k]); return t / (s * s); });
    const low = (x, y, k) => { const u = (x / n) * s - 0.5, v = (y / n) * s - 0.5, X = Math.floor(u), Y = Math.floor(v), fx = u - X, fy = v - Y, g = (i, j) => lin(small[((((Y + j) % s) + s) % s * s + (((X + i) % s) + s) % s) * 3 + k]); return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy; };
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x, cav = 0.45 + 0.55 * (oc(i) / 255); for (let k = 0; k < 3; k++) { const v = lin(c[i * 3 + k]) * cav * Math.pow(avg[k] / low(x, y, k), 0.7); m[k] += v; a[i * 4 + k] = Math.max(0, Math.min(255, srgb(v))); } a[i * 4 + 3] = 255; d.set([nm[i * 3], nm[i * 3 + 1], ro(i), 255], i * 4); }
    albedo.push(a); detail.push(d); mean.push(m.map((v) => +(v / (n * n)).toFixed(4)));
  }
  return { albedo, detail, mean };
}
