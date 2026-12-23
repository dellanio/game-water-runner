import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'; import { encodeToKTX2 } from 'ktx2-encoder'; import sharp from 'sharp';
import * as M from './assets/models.mjs'; import * as R from './assets/runner.mjs'; import * as T from './assets/textures.mjs';
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/assets'); fs.mkdirSync(out, { recursive: true });
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

function simplify(m, tris, err = 0.02) {
  const n = m.pos.length / 3, attr = new Float32Array(n * 6); for (let i = 0; i < n; i++) { attr.set(m.nor.subarray(i * 3, i * 3 + 3), i * 6); attr.set(m.col.subarray(i * 3, i * 3 + 3), i * 6 + 3); }
  const [idx, e] = MeshoptSimplifier.simplifyWithAttributes(m.idx, m.pos, 3, attr, 6, [0.25, 0.25, 0.25, 0.6, 0.6, 0.6], null, Math.min(tris * 3, m.idx.length), err, []);
  const map = new Int32Array(n).fill(-1), keep = []; const I = idx.map((v) => (map[v] < 0 && ((map[v] = keep.length), keep.push(v)), map[v]));
  const pick = (a, s) => { const o = new Float32Array(keep.length * s); keep.forEach((v, i) => o.set(a.subarray(v * s, v * s + s), i * s)); return o; };
  return { ...m, pos: pick(m.pos, 3), nor: pick(m.nor, 3), col: pick(m.col, 3), uv: pick(m.uv, 2), idx: I, weights: m.weights && keep.map((v) => m.weights[v]), err: e };
}
async function glb(file, entries) {
  const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(), mat = doc.createMaterial('m').setRoughnessFactor(1).setMetallicFactor(0);
  for (const { name, m, rig } of entries) {
    const acc = (a, t) => doc.createAccessor().setType(t).setArray(a).setBuffer(buf), prim = doc.createPrimitive().setMaterial(mat).setIndices(acc(m.idx, 'SCALAR')).setAttribute('POSITION', acc(m.pos, 'VEC3')).setAttribute('NORMAL', acc(m.nor, 'VEC3')).setAttribute('COLOR_0', acc(m.col, 'VEC3')).setAttribute('TEXCOORD_0', acc(m.uv, 'VEC2'));
    const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)); scene.addChild(node);
    if (rig) {
      const names = Object.keys(rig), J = new Uint8Array(m.weights.length * 4), W = new Float32Array(m.weights.length * 4);
      m.weights.forEach((w, i) => { const s = w.reduce((a, b) => a + b[1], 0); w.forEach(([b, v], k) => { J[i * 4 + k] = b; W[i * 4 + k] = v / s; }); });
      prim.setAttribute('JOINTS_0', acc(J, 'VEC4')).setAttribute('WEIGHTS_0', acc(W, 'VEC4'));
      const nodes = {}, ibm = new Float32Array(names.length * 16), skin = doc.createSkin(name + '_rig');
      names.forEach((b, i) => { const [par, p] = rig[b], pp = par ? rig[par][1] : [0, 0, 0]; nodes[b] = doc.createNode(b).setTranslation([p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]]); (par ? nodes[par] : scene).addChild(nodes[b]); skin.addJoint(nodes[b]); ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1], i * 16); });
      skin.setInverseBindMatrices(acc(ibm, 'MAT4')); node.setSkin(skin);
    }
    console.log(name.padEnd(14), (m.idx.length / 3 | 0) + ' tris', m.err?.toFixed(4));
  }
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' })); await io.write(path.join(out, file), doc); console.log('->', file, fs.statSync(path.join(out, file)).size);
}
const only = process.argv[2], want = (k) => !only || only === k;
if (want('chars')) await glb('characters.glb', [{ name: 'runner', m: (([b, h]) => R.join(simplify(b, 30000, 0.0012), simplify(h, 44000, 0.0008)))(R.runnerParts()), rig: R.runnerBones }, { name: 'cheetah', m: simplify(M.cheetah(), 12000, 0.006), rig: M.cheetahBones }, { name: 'racer', m: simplify(M.racer(), 9000) }, { name: 'jet', m: simplify(M.jet(), 9000) }]);
if (want('world')) {
  const lod = (name, m, t) => t.map((n, i) => ({ name: `${name}_${i}`, m: simplify(m, n, [0.01, 0.05, 0.2][i]) }));
  await glb('world.glb', [...lod('rock0', M.rock(1, 1.1), [5000, 1200, 260]), ...lod('rock1', M.rock(2, 1.7), [5000, 1200, 260]), ...lod('rock2', M.rock(5, 0.7), [5000, 1200, 260]), ...lod('reef', M.reef(), [3500, 900, 220]), ...lod('mesa0', M.mesa(1, 1.5, 1.2, 2.2), [9000, 2200, 500]), ...lod('mesa1', M.mesa(3, 2.6, 1.3, 1.5), [9000, 2200, 500]), ...lod('mesa2', M.mesa(7, 0.8, 0.8, 2.9), [7000, 1800, 400]), ...lod('arch', M.arch(), [9000, 2200, 500]), ...lod('portal', M.portal(), [9000, 2200, 500])]);
}
if (want('tex')) {
  const ktx = async (name, rgba, n, { normal = false, uastc = normal } = {}) => {
    const png = await sharp(Buffer.from(rgba), { raw: { width: n, height: n, channels: 4 } }).png().toBuffer();
    const k = await encodeToKTX2(new Uint8Array(png), { isUASTC: uastc, generateMipmap: true, isNormalMap: normal, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: uastc, qualityLevel: 230, imageDecoder: async (b) => { const { data, info } = await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: new Uint8Array(data), width: info.width, height: info.height }; } });
    fs.writeFileSync(path.join(out, name + '.ktx2'), k); console.log(name, k.length);
  };
  const N = 512;
  const wa = T.waves(70, 2, 22, 11, 1.2, 1.5), wb = T.waves(80, 4, 40, 29, -0.4, 2.4);
  await ktx('water_a', T.normalMap(T.field(N, wa), N, 2.2), N, { normal: true }); await ktx('water_b', T.normalMap(T.field(N, wb), N, 1.6), N, { normal: true });
  const f1 = T.pfbm(6, 6, 3), r1 = T.pcell(9, 4), f2 = T.pfbm(3, 3, 8), rockH = T.field(N, (u, v) => { const w = f2(u, v) * 0.12, [a, b] = r1((u + w) % 1, (v + w) % 1); return f1(u, v) * 1.3 + Math.min(1, (b - a) * 5) * 0.22 + 0.12 * Math.sin((v * 14 + f2(u, v) * 2) * 6.2832); });
  await ktx('rock_n', T.normalMap(rockH, N, 7), N, { normal: true });
  const s1 = T.pfbm(48, 3, 21), sw = T.pfbm(4, 3, 5), sandH = T.field(N, (u, v) => Math.pow(0.5 + 0.5 * Math.sin((v * 16 + sw(u, v) * 3.2) * 6.2832), 1.6) * 0.9 + s1(u, v) * 0.35);
  await ktx('sand_n', T.normalMap(sandH, N, 3.2), N, { normal: true });
  // R: rock roughness/cavity  G: fbm for clouds  B: foam cells  A: caustics
  const cl = T.pfbm(4, 7, 40), fo = T.pcell(14, 9), fo2 = T.pcell(31, 10), ca = T.pcell(9, 14), cw = T.pfbm(5, 3, 77);
  await ktx('masks', T.pack(N, rockH.map((h) => h * 0.62), T.field(N, cl), T.field(N, (u, v) => { const [a, b] = fo(u, v), [c, d] = fo2(u, v); return 1 - Math.min(1, (b - a) * 2.4) * (0.55 + 0.45 * Math.min(1, (d - c) * 2.6)); }), T.field(N, (u, v) => { const w = cw(u, v) * 0.16, w2 = cw(v, u) * 0.16, [a, b] = ca((u + w) % 1, (v + w2) % 1); return Math.pow(1 - Math.min(1, (b - a) * 1.5), 4); })), N, { uastc: true });
}
if (want('hdri')) { const src = (await import('@pmndrs/assets/hdri/sky.exr.js')).default; fs.writeFileSync(path.join(out, 'sky.exr'), Buffer.from(src.split(',')[1], 'base64')); }
