import { BufferAttribute, RepeatWrapping, SRGBColorSpace, type BufferGeometry, Mesh as MeshClass, type Mesh, type SkinnedMesh, type Texture, type WebGPURenderer } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { PhaseId } from '../sim/phases.ts';
import type { Textures } from './materials.ts';

export interface Assets { textures: Textures; runner: SkinnedMesh; cheetah: SkinnedMesh; racer: Mesh; jet: Mesh; world: Map<string, BufferGeometry[]> }

/** Meshopt files store int16 positions in [-1, 1]; baking the node scale into them would overflow, so go to floats first. */
export function dequantize(g: BufferGeometry): BufferGeometry {
  const out = g.clone(); for (const k of ['position', 'normal']) { const a = g.getAttribute(k), f = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) f.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3); out.setAttribute(k, new BufferAttribute(f, 3)); } return out;
}

const DEMO = import.meta.env.MODE === 'demo';
/** One binary asset. The page host of the demo build only serves web formats, so there each file travels as base64 inside JSON. */
async function bytes(f: string): Promise<ArrayBuffer> {
  const r = await fetch(`${import.meta.env.BASE_URL}assets/${f}${DEMO ? '.json' : ''}`); if (!r.ok) throw new Error(`${f}: ${r.status}`); if (!DEMO) return r.arrayBuffer();
  const s = atob(((await r.json()) as { base64: string }).base64), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b.buffer;
}
const model = async (f: string) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await bytes(f), '');
const image = async (ktx: KTX2Loader, f: string): Promise<Texture> => { const b = await bytes(f); return new Promise((ok, no) => ktx.parse(b, ok, no)); };

export interface Kit { props: Map<string, BufferGeometry[]>; animals: Map<string, Mesh>; rival: SkinnedMesh | Mesh | null; leaves: Texture }
/** Geometry of one river, fetched the first time it is visited. Names are kind[_wood|_leaf]_lod for props and plain for animals. */
export async function loadKit(renderer: WebGPURenderer, phase: PhaseId): Promise<Kit> {
  const ktx = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer);
  const [g, leaves] = await Promise.all([model({ laguna: 'lago.glb', amazonia: 'amazonia.glb', 'sao-francisco': 'sertao.glb' }[phase]), image(ktx, 'folhas.ktx2')]); ktx.dispose(); leaves.anisotropy = 4; leaves.colorSpace = SRGBColorSpace;
  const props = new Map<string, BufferGeometry[]>(), animals = new Map<string, Mesh>(), rivalName = { laguna: '', amazonia: 'onca', 'sao-francisco': 'carcara' }[phase]; let rival: SkinnedMesh | Mesh | null = null; g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => { const m = o as Mesh; if (!m.isMesh) return; const lod = /^(.+)_([012])$/.exec(m.name); if (m.name === rivalName && (m as SkinnedMesh).isSkinnedMesh) { rival = m; return; } const geo = dequantize(m.geometry).applyMatrix4(m.matrixWorld); if (lod) { const l = props.get(lod[1]) ?? []; l[+lod[2]] = geo; props.set(lod[1], l); } else { const c = new MeshClass(geo); c.name = m.name; animals.set(m.name, c); if (m.name === rivalName) rival = new MeshClass(geo); } });
  if (rivalName && !rival) throw new Error(`asset ausente: ${rivalName}`); return { props, animals, rival, leaves };
}

export async function loadAssets(renderer: WebGPURenderer, progress: (f: number) => void): Promise<Assets> {
  const ktx = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer);
  let done = 0; const step = async <T>(p: Promise<T>): Promise<T> => { const r = await p; progress(++done / 6); return r; };
  const tex = async (f: string) => { const t = await image(ktx, f); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; return t; };
  const [waterA, masks, albedo, relief, chars, props] = await Promise.all([step(tex('water_a.ktx2')), step(tex('masks.ktx2')), step(tex('superficie_cor.ktx2')), step(tex('superficie_rel.ktx2')), step(model('characters.glb')), step(model('world.glb'))]);
  ktx.dispose(); albedo.colorSpace = SRGBColorSpace;
  const find = <T>(root: { getObjectByName(n: string): unknown }, n: string): T => { const o = root.getObjectByName(n); if (!o) throw new Error(`asset ausente: ${n}`); return o as T; };
  const world = new Map<string, BufferGeometry[]>(); props.scene.updateMatrixWorld(true);
  for (const k of ['rock0', 'rock1', 'rock2', 'reef', 'portal']) world.set(k, [0, 1, 2].map((i) => { const m = find<Mesh>(props.scene, `${k}_${i}`); return dequantize(m.geometry).applyMatrix4(m.matrixWorld); }));
  return { textures: { waterA, masks, albedo, relief }, runner: find(chars.scene, 'runner'), cheetah: find(chars.scene, 'cheetah'), racer: find(chars.scene, 'racer'), jet: find(chars.scene, 'jet'), world };
}
