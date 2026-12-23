import { BufferAttribute, EquirectangularReflectionMapping, LinearFilter, RepeatWrapping, SRGBColorSpace, type BufferGeometry, Mesh as MeshClass, type Mesh, type SkinnedMesh, type Texture, type WebGPURenderer } from 'three/webgpu';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { PhaseId } from '../sim/phases.ts';
import type { Textures } from './materials.ts';

export interface Assets { textures: Textures; hdri: Texture; runner: SkinnedMesh; cheetah: SkinnedMesh; racer: Mesh; jet: Mesh; world: Map<string, BufferGeometry[]> }

/** Meshopt files store int16 positions in [-1, 1]; baking the node scale into them would overflow, so go to floats first. */
export function dequantize(g: BufferGeometry): BufferGeometry {
  const out = g.clone(); for (const k of ['position', 'normal']) { const a = g.getAttribute(k), f = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) f.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3); out.setAttribute(k, new BufferAttribute(f, 3)); } return out;
}

export interface Kit { props: Map<string, BufferGeometry[]>; animals: Map<string, Mesh>; rival: SkinnedMesh | Mesh; leaves: Texture }
/** Geometry of one river, fetched the first time it is visited. Names are kind[_wood|_leaf]_lod for props and plain for animals. */
export async function loadKit(renderer: WebGPURenderer, phase: Exclude<PhaseId, 'laguna'>): Promise<Kit> {
  const url = (f: string) => `${import.meta.env.BASE_URL}assets/${f}`, ktx = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer);
  const [g, leaves] = await Promise.all([new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url(phase === 'amazonia' ? 'amazonia.glb' : 'sertao.glb')), ktx.loadAsync(url('folhas.ktx2')) as Promise<Texture>]); ktx.dispose(); leaves.anisotropy = 4; leaves.colorSpace = SRGBColorSpace;
  const props = new Map<string, BufferGeometry[]>(), animals = new Map<string, Mesh>(), rivalName = phase === 'amazonia' ? 'onca' : 'carcara'; let rival: SkinnedMesh | Mesh | undefined; g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => { const m = o as Mesh; if (!m.isMesh) return; const lod = /^(.+)_([012])$/.exec(m.name); if (m.name === rivalName && (m as SkinnedMesh).isSkinnedMesh) { rival = m; return; } const geo = dequantize(m.geometry).applyMatrix4(m.matrixWorld); if (lod) { const l = props.get(lod[1]) ?? []; l[+lod[2]] = geo; props.set(lod[1], l); } else { const c = new MeshClass(geo); c.name = m.name; animals.set(m.name, c); if (m.name === rivalName) rival = new MeshClass(geo); } });
  if (!rival) throw new Error(`asset ausente: ${rivalName}`); return { props, animals, rival, leaves };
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
