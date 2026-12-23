// Photogrammetry models from Poly Haven (CC0): canyon cliffs, boulders and a dead trunk. Downloaded once into node_modules/.cache and decimated here.
import fs from 'node:fs'; import path from 'node:path'; import { NodeIO } from '@gltf-transform/core'; import sharp from 'sharp';
const UA = { 'User-Agent': 'asset-build/1.0' };
async function get(url, file) { if (!fs.existsSync(file)) { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(await r.arrayBuffer())); } return file; }

/** Returns { pos, nor, uv, idx, dir, id } in metres, y up. */
export async function photoscan(cache, id, res) {
  const dir = path.join(cache, `${id}_${res}`), gltf = path.join(dir, `${id}.gltf`);
  if (!fs.existsSync(gltf)) { const f = (await (await fetch(`https://api.polyhaven.com/files/${id}`, { headers: UA })).json()).gltf[res].gltf; await Promise.all(Object.entries(f.include).map(([k, v]) => get(v.url, path.join(dir, k)))); await get(f.url, gltf); }
  const p = (await new NodeIO().read(gltf)).getRoot().listMeshes()[0].listPrimitives()[0], a = (s) => Float32Array.from(p.getAttribute(s).getArray());
  return { id, res, dir, pos: a('POSITION'), nor: a('NORMAL'), uv: a('TEXCOORD_0'), idx: Uint32Array.from(p.getIndices().getArray()) };
}
/** Map every vertex; `f` returns the new position and `m` is the matching normal transform. */
export function warp(s, f, m = (n) => n, flip = false) {
  const pos = new Float32Array(s.pos.length), nor = new Float32Array(s.nor.length); for (let i = 0; i < pos.length; i += 3) { const v = [s.pos[i], s.pos[i + 1], s.pos[i + 2]]; pos.set(f(...v), i); const n = m([s.nor[i], s.nor[i + 1], s.nor[i + 2]], v), l = Math.hypot(...n) || 1; nor.set([n[0] / l, n[1] / l, n[2] / l], i); }
  const idx = s.idx.slice(); if (flip) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; return { ...s, pos, nor, idx };
}
/** RGBA slices: colour with cavity darkening, and normal.xy + roughness. */
export async function maps(s, colour, relief) {
  const f = (k) => path.join(s.dir, 'textures', `${s.id}_${k}_${s.res}.jpg`), rgb = async (k, n) => (await sharp(f(k)).resize(n, n, { kernel: 'lanczos3' }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })).data;
  const [c, ao, nm, arm] = await Promise.all([rgb('diff', colour), rgb('arm', colour), rgb('nor_gl', relief), rgb('arm', relief)]), a = new Uint8Array(colour * colour * 4), d = new Uint8Array(relief * relief * 4), lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), srgb = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055), mean = [0, 0, 0];
  for (let i = 0; i < colour * colour; i++) { const cav = 0.35 + 0.65 * (ao[i * 3] / 255); for (let k = 0; k < 3; k++) { const v = lin(c[i * 3 + k]) * cav; mean[k] += v; a[i * 4 + k] = Math.min(255, srgb(v)); } a[i * 4 + 3] = 255; }
  for (let i = 0; i < relief * relief; i++) d.set([nm[i * 3], nm[i * 3 + 1], arm[i * 3 + 1], 255], i * 4);
  return { colour: a, relief: d, mean: mean.map((v) => +(v / (colour * colour)).toFixed(4)) };
}
