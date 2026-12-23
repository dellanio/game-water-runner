import { BufferAttribute, EquirectangularReflectionMapping, LinearFilter, RepeatWrapping, type BufferGeometry, type Mesh, type SkinnedMesh, type Texture, type WebGPURenderer } from 'three/webgpu';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { Textures } from './materials.ts';

export interface Assets { textures: Textures; hdri: Texture; runner: SkinnedMesh; cheetah: SkinnedMesh; racer: Mesh; jet: Mesh; world: Map<string, BufferGeometry[]> }

/** Meshopt files store int16 positions in [-1, 1]; baking the node scale into them would overflow, so go to floats first. */
export function dequantize(g: BufferGeometry): BufferGeometry {
  const out = g.clone(); for (const k of ['position', 'normal']) { const a = g.getAttribute(k), f = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) f.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3); out.setAttribute(k, new BufferAttribute(f, 3)); } return out;
}

export async function loadAssets(renderer: WebGPURenderer, progress: (f: number) => void): Promise<Assets> {
  const url = (f: string) => `${import.meta.env.BASE_URL}assets/${f}`, ktx = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer), gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let done = 0; const step = async <T>(p: Promise<T>): Promise<T> => { const r = await p; progress(++done / 8); return r; };
  const tex = async (f: string) => { const t: Texture = await ktx.loadAsync(url(f)); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; return t; };
  const [waterA, waterB, rock, sand, masks, hdri, chars, props] = await Promise.all([step(tex('water_a.ktx2')), step(tex('water_b.ktx2')), step(tex('rock_n.ktx2')), step(tex('sand_n.ktx2')), step(tex('masks.ktx2')), step(new EXRLoader().loadAsync(url('sky.exr'))), step(gltf.loadAsync(url('characters.glb'))), step(gltf.loadAsync(url('world.glb')))]);
  ktx.dispose(); hdri.mapping = EquirectangularReflectionMapping; hdri.wrapS = RepeatWrapping; hdri.minFilter = hdri.magFilter = LinearFilter;
  const find = <T>(root: { getObjectByName(n: string): unknown }, n: string): T => { const o = root.getObjectByName(n); if (!o) throw new Error(`asset ausente: ${n}`); return o as T; };
  const world = new Map<string, BufferGeometry[]>(); props.scene.updateMatrixWorld(true);
  for (const k of ['rock0', 'rock1', 'rock2', 'reef', 'mesa0', 'mesa1', 'mesa2', 'arch', 'portal']) world.set(k, [0, 1, 2].map((i) => { const m = find<Mesh>(props.scene, `${k}_${i}`); return dequantize(m.geometry).applyMatrix4(m.matrixWorld); }));
  return { textures: { waterA, waterB, rock, sand, masks }, hdri, runner: find(chars.scene, 'runner'), cheetah: find(chars.scene, 'cheetah'), racer: find(chars.scene, 'racer'), jet: find(chars.scene, 'jet'), world };
}
