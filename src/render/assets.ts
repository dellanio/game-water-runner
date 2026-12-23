import { BufferAttribute, ClampToEdgeWrapping, RepeatWrapping, SRGBColorSpace, type BufferGeometry, Mesh as MeshClass, type Mesh, type Object3D, type SkinnedMesh, type Texture, type WebGPURenderer } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { PhaseId } from '../sim/phases.ts';
import type { Maps, Textures } from './materials.ts';

export type RunnerPart = 'body' | 'gear' | 'hair' | 'scarf' | 'lens';
export interface Assets { textures: Textures; /** Body, gear, hair, collar and lens on one skeleton. */ runner: Record<RunnerPart, SkinnedMesh>; cheetah: SkinnedMesh; racer: Mesh; jet: Mesh; world: Map<string, BufferGeometry[]> }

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

/** Collects kind_lod meshes as plain geometry in metres. */
function lods(root: Object3D, into: Map<string, BufferGeometry[]>): Map<string, BufferGeometry[]> { root.updateMatrixWorld(true); root.traverse((o) => { const m = o as Mesh, k = m.isMesh && /^(.+)_([012])$/.exec(m.name); if (!k) return; const l = into.get(k[1]) ?? []; l[+k[2]] = dequantize(m.geometry).applyMatrix4(m.matrixWorld); into.set(k[1], l); }); return into; }

export interface Kit { props: Map<string, BufferGeometry[]>; animals: Map<string, Mesh>; rival: SkinnedMesh | Mesh | null; leaves: Texture; /** Photo of the canyon walls. */ wall: Maps | null }
/** Geometry of one river, fetched the first time it is visited. Names are kind[_wood|_leaf]_lod for props and plain for animals. */
export async function loadKit(renderer: WebGPURenderer, phase: PhaseId): Promise<Kit> {
  const ktx = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer);
  const canyon = phase === 'sao-francisco', [g, leaves, cliffs, color, relief] = await Promise.all([model({ laguna: 'lago.glb', amazonia: 'amazonia.glb', 'sao-francisco': 'sertao.glb' }[phase]), image(ktx, 'folhas.ktx2'), canyon ? model('canion.glb') : null, canyon ? image(ktx, 'canion_cor.ktx2') : null, canyon ? image(ktx, 'canion_rel.ktx2') : null]); ktx.dispose();
  const wall = color && relief ? { color, relief } : null; if (wall) { wall.color.colorSpace = SRGBColorSpace; wall.color.anisotropy = 8; wall.relief.anisotropy = 4; } leaves.anisotropy = 4; leaves.colorSpace = SRGBColorSpace;
  const props = new Map<string, BufferGeometry[]>(), animals = new Map<string, Mesh>(), rivalName = { laguna: '', amazonia: 'onca', 'sao-francisco': 'carcara' }[phase]; let rival: SkinnedMesh | Mesh | null = null; if (cliffs) lods(cliffs.scene, props); g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => { const m = o as Mesh; if (!m.isMesh) return; const lod = /^(.+)_([012])$/.exec(m.name); if (m.name === rivalName && (m as SkinnedMesh).isSkinnedMesh) { rival = m; return; } const geo = dequantize(m.geometry).applyMatrix4(m.matrixWorld); if (lod) { const l = props.get(lod[1]) ?? []; l[+lod[2]] = geo; props.set(lod[1], l); } else { const c = new MeshClass(geo); c.name = m.name; animals.set(m.name, c); if (m.name === rivalName) rival = new MeshClass(geo); } });
  if (rivalName && !rival) throw new Error(`asset ausente: ${rivalName}`); return { props, animals, rival, leaves, wall };
}

export async function loadAssets(renderer: WebGPURenderer, progress: (f: number) => void): Promise<Assets> {
  const ktx = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer);
  let done = 0; const step = async <T>(p: Promise<T>): Promise<T> => { const r = await p; progress(++done / 14); return r; };
  const tex = async (f: string) => { const t = await image(ktx, f); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; return t; };
  const [irisColor, irisRelief, iris, foam, splash, scanColor, scanRelief, scans, waterA, masks, albedo, relief, chars, props] = await Promise.all([step(tex('iris_cor.ktx2')), step(tex('iris_rel.ktx2')), step(model('iris.glb')), step(tex('espuma.ktx2')), step(tex('respingo.ktx2')), step(tex('escaneado_cor.ktx2')), step(tex('escaneado_rel.ktx2')), step(model('escaneado.glb')), step(tex('water_a.ktx2')), step(tex('masks.ktx2')), step(tex('superficie_cor.ktx2')), step(tex('superficie_rel.ktx2')), step(model('characters.glb')), step(model('world.glb'))]);
  ktx.dispose(); splash.wrapS = splash.wrapT = ClampToEdgeWrapping; splash.anisotropy = 1; albedo.colorSpace = scanColor.colorSpace = irisColor.colorSpace = SRGBColorSpace;
  const find = <T>(root: { getObjectByName(n: string): unknown }, n: string): T => { const o = root.getObjectByName(n); if (!o) throw new Error(`asset ausente: ${n}`); return o as T; };
  const world = lods(scans.scene, lods(props.scene, new Map()));
  return { textures: { waterA, masks, foam, splash, albedo, relief, scanned: { color: scanColor, relief: scanRelief }, iris: { color: irisColor, relief: irisRelief } }, runner: { body: find(iris.scene, 'runner'), gear: find(iris.scene, 'runner_gear'), hair: find(iris.scene, 'runner_hair'), scarf: find(iris.scene, 'runner_scarf'), lens: find(iris.scene, 'runner_lens') }, cheetah: find(chars.scene, 'cheetah'), racer: find(chars.scene, 'racer'), jet: find(chars.scene, 'jet'), world };
}
