import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'; import { encodeToKTX2 } from 'ktx2-encoder'; import sharp from 'sharp';
import { hex } from './assets/sdf.mjs'; import * as M from './assets/models.mjs'; import * as P from './assets/flora.mjs'; import * as A from './assets/fauna.mjs'; import * as T from './assets/textures.mjs'; import { fetchScans, surfaces } from './assets/scans.mjs'; import * as H from './assets/photoscan.mjs'; import * as W from './assets/splash.mjs'; import * as I from './assets/iris.mjs';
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
/** Same for photogrammetry: keeps the texture layout and the shape of the open rim. */
function thin(s, tris, err) {
  const n = s.pos.length / 3, attr = new Float32Array(n * 5); for (let i = 0; i < n; i++) { attr.set(s.nor.subarray(i * 3, i * 3 + 3), i * 5); attr.set(s.uv.subarray(i * 2, i * 2 + 2), i * 5 + 3); }
  const [idx, e] = MeshoptSimplifier.simplifyWithAttributes(s.idx, s.pos, 3, attr, 5, [0.3, 0.3, 0.3, 1.5, 1.5], null, Math.min(tris * 3, s.idx.length), err, []), map = new Int32Array(n).fill(-1), keep = [], I = idx.map((v) => (map[v] < 0 && ((map[v] = keep.length), keep.push(v)), map[v]));
  const pick = (a, k) => { const o = new Float32Array(keep.length * k); keep.forEach((v, i) => o.set(a.subarray(v * k, v * k + k), i * k)); return o; }; return { pos: pick(s.pos, 3), nor: pick(s.nor, 3), uv: pick(s.uv, 2), idx: I, err: e };
}
async function glb(file, entries, opt = {}) {
  const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(), mat = doc.createMaterial('m').setRoughnessFactor(1).setMetallicFactor(0);
  const skins = new Map(); // entries that name the same `skin` hang on one skeleton
  for (const { name, m, rig, skin: share = name } of entries) {
    const acc = (a, t) => doc.createAccessor().setType(t).setArray(a).setBuffer(buf), prim = doc.createPrimitive().setMaterial(mat).setIndices(acc(m.idx, 'SCALAR')).setAttribute('POSITION', acc(m.pos, 'VEC3')).setAttribute('NORMAL', acc(m.nor, 'VEC3')).setAttribute('TEXCOORD_0', acc(m.uv, 'VEC2')); if (m.col) prim.setAttribute('COLOR_0', acc(m.col, 'VEC3'));
    const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)); scene.addChild(node);
    if (rig) {
      const names = Object.keys(rig), J = new Uint8Array(m.weights.length * 4), W = new Float32Array(m.weights.length * 4);
      m.weights.forEach((w, i) => { const s = w.reduce((a, b) => a + b[1], 0); w.forEach(([b, v], k) => { J[i * 4 + k] = b; W[i * 4 + k] = v / s; }); });
      prim.setAttribute('JOINTS_0', acc(J, 'VEC4')).setAttribute('WEIGHTS_0', acc(W, 'VEC4'));
      if (skins.has(share)) node.setSkin(skins.get(share)); else {
      const nodes = {}, ibm = new Float32Array(names.length * 16), skin = doc.createSkin(name + '_rig');
      names.forEach((b, i) => { const [par, p] = rig[b], pp = par ? rig[par][1] : [0, 0, 0]; nodes[b] = doc.createNode(b).setTranslation([p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]]); (par ? nodes[par] : scene).addChild(nodes[b]); skin.addJoint(nodes[b]); ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1], i * 16); });
      skin.setInverseBindMatrices(acc(ibm, 'MAT4')); node.setSkin(skin); skins.set(share, skin); }
    }
    console.log(name.padEnd(14), (m.idx.length / 3 | 0) + ' tris', m.err?.toFixed(4));
  }
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', ...opt })); await io.write(path.join(out, file), doc); console.log('->', file, fs.statSync(path.join(out, file)).size);
}
const half = (s, n) => { const h = n / 2, o = new Uint8Array(h * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) for (let c = 0; c < 4; c++) o[(y * h + x) * 4 + c] = (s[(y * 2 * n + x * 2) * 4 + c] + s[(y * 2 * n + x * 2 + 1) * 4 + c] + s[((y * 2 + 1) * n + x * 2) * 4 + c] + s[((y * 2 + 1) * n + x * 2 + 1) * 4 + c]) / 4; return o; };
async function pack(name, slices, o, n) { // KTX2 arrays: the encoder's public API has no array mode, so drive it directly
  const dist = new URL('../node_modules/ktx2-encoder/dist/', import.meta.url), mod = await (await import(new URL('node/NodeBasisEncoder.js', dist).href)).nodeEncoder.init(), { applyInputOptions } = await import(new URL('applyInputOptions.js', dist).href);
  const e = new mod.BasisEncoder(); applyInputOptions({ generateMipmap: true, ...o }, e); if (slices.length > 1) e.setTexType(1); slices.forEach((s, i) => e.setSliceSourceImage(i, s, n, n, 0)); const buf = new Uint8Array(n * n * 4 * slices.length * 2), len = e.encode(buf); e.delete(); if (!len) throw new Error('encode ' + name); fs.writeFileSync(path.join(out, name + '.ktx2'), buf.slice(0, len)); console.log(name, len); }
const only = process.argv[2], want = (k) => !only || only === k;
const lod = (name, m, t, e = [0.01, 0.05, 0.2]) => t.map((n, i) => ({ name: `${name}_${i}`, m: simplify(m, n, e[i]) })), plant = (name, f) => [0, 1, 2].flatMap((l) => Object.entries(f(l)).map(([part, m]) => ({ name: `${name}_${part}_${l}`, m }))), one = (name, m, n) => ({ name, m: simplify(m, n, 0.0025) });
if (want('amazonia')) await glb('amazonia.glb', [
  ...plant('sumauma', (l) => P.broadleaf(3, 42, l, { emergent: true, cards: 260, size: 5.2, spread: 0.36, bark: hex(0xb0a794) })), ...plant('arvore0', (l) => P.broadleaf(1, 21, l)), ...plant('arvore1', (l) => P.broadleaf(8, 26, l, { spread: 0.27, tint: [[0.62, 0.86, 0.55], [0.86, 1.05, 0.55]], size: 3.8, bark: hex(0x75634f) })),
  ...plant('acai', (l) => P.acai(2, l)), ...plant('moita', (l) => P.understory(4, l)), ...plant('capim', (l) => P.tuft(5, l, [[0.62, 0.95, 0.5], [0.85, 1.1, 0.55]])), ...[0, 1, 2].map((l) => ({ name: `vitoria_${l}`, m: P.lily(l) })), ...lod('copa', P.canopy(1), [9000, 2400, 700]), ...lod('toco', P.snag(1), [6000, 1500, 320]),
  one('onca', A.onca(), 36000), one('sucuri', A.sucuri(), 34000), one('jacare', A.jacare(), 24000), one('boto', A.boto(), 5000), one('capivara', A.capivara(), 7000), one('bugio', A.bugio(), 7000), one('arara', A.arara(), 7000), one('tucano', A.tucano(), 7000), one('garca', A.garca(), 6500)].map((e) => (e.name === 'onca' ? { ...e, rig: M.cheetahBones } : e)));
if (want('sertao')) await glb('sertao.glb', [
  ...lod('lajedo', P.ledge(), [3500, 900, 220]), ...lod('barca', P.barca(), [12000, 3500, 700], [0.003, 0.02, 0.1]),
  ...lod('mandacaru', P.cactus(2, true), [8000, 2000, 420]), ...lod('xique', P.cactus(6, false), [6000, 1500, 320]), ...plant('juazeiro', (l) => P.broadleaf(11, 7.5, l, { cell: 4, size: 1.55, cards: 190, spread: 0.36, low: 0.42, tint: [[0.8, 0.95, 0.62], [1.05, 1.1, 0.7]], bark: hex(0x75604c), moss: hex(0x75604c) })), ...plant('caatinga', (l) => P.dryShrub(3, l)), ...plant('capimseco', (l) => P.tuft(9, l, [[1.15, 0.95, 0.6], [1.3, 1.1, 0.75]], 3, 0.8)),
  one('carcara', A.carcara(), 11000), one('calango', A.calango(), 6000), one('bode', A.bode(), 9000), one('jumento', A.jumento(), 10000), one('garca', A.garca(), 6500), one('asabranca', A.asabranca(), 6000), one('dourado', A.dourado(), 3500), one('tatu', A.tatu(), 5000)]);
if (want('lago')) await glb('lago.glb', [
  ...plant('pinheiro', (l) => P.conifer(3, 14, l)), ...plant('pinheiro2', (l) => P.conifer(8, 9, l, { tint: [[0.72, 0.88, 0.66], [1.05, 1.05, 0.72]] })), ...plant('araucaria', (l) => P.conifer(5, 19, l, { umbrella: true })), ...plant('bosque0', (l) => P.grove(1, Math.min(2, l + 1))), ...plant('bosque1', (l) => P.grove(2, Math.min(2, l + 1))),
  ...plant('salgueiro', (l) => P.broadleaf(6, 8, l, { cell: 11, size: 1.5, cards: 210, spread: 0.33, low: 0.3, tint: [[0.8, 0.85, 0.7], [1.1, 1, 0.75]], bark: hex(0x8a8378), moss: hex(0x6b7046) })), ...plant('taboa', (l) => P.tuft(3, l, [[0.8, 0.9, 0.7], [1.1, 1.05, 0.8]], 9, 1.9)), ...plant('relva', (l) => P.tuft(12, l, [[0.7, 0.85, 0.6], [1.1, 1.05, 0.8]], 10, 0.95)),
  one('capivara', A.capivara(), 7000), one('garca', A.garca(), 6500), one('dourado', A.dourado(), 3500)]);
if (want('chars')) await glb('characters.glb', [{ name: 'cheetah', m: simplify(M.cheetah(), 12000, 0.006), rig: M.cheetahBones }, { name: 'racer', m: simplify(M.racer(), 9000) }, { name: 'jet', m: simplify(M.jet(), 9000) }]);
if (want('iris') || /^iris_/.test(only ?? '')) { // the runner: MakeHuman body, tailored and dressed; layer 0 is suit and skin, layer 1 everything she wears
  const x = await I.iris(path.join(out, '../../node_modules/.cache/scans')), g = I.wardrobe(x), e = (name, m) => ({ name, m, rig: x.rig, skin: 'iris' }), part = (k) => want('iris') || only === k; // iris_malha, iris_cor and iris_rel rebuild one file
  if (part('iris_malha')) await glb('iris.glb', [e('runner', { ...x.mesh, col: null }), e('runner_gear', g.gear), e('runner_hair', g.hair), e('runner_scarf', g.scarf), e('runner_lens', { ...g.lens })], { quantizeTexcoord: 16, quantizeNormal: 10 });
  if (only === 'iris_malha') process.exit(0); const [b, q] = [await I.bake(x, 2048), await I.gearMaps(x)]; if (part('iris_cor')) await pack('iris_cor', [b.colour, q.colour], { isUASTC: false, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, qualityLevel: 200 }, 2048);
  if (part('iris_rel')) await pack('iris_rel', [b.relief, q.relief], { isUASTC: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: true, enableRDO: true, rdoQualityLevel: 2.5 }, 2048);
}
if (want('world')) {
  await glb('world.glb', [...lod('rock0', P.graniteBoulder(2, 1.05), [5000, 1200, 260]), ...lod('rock1', P.graniteBoulder(7, 1.25), [5000, 1200, 260]), ...lod('rock2', P.graniteBoulder(9, 0.62), [5000, 1200, 260]), ...lod('reef', P.ledge(true), [3500, 900, 220]), ...lod('portal', M.portal(), [9000, 2200, 500])]);
}
if (want('tex')) {
  const ktx = async (name, rgba, n, { normal = false, uastc = normal } = {}) => {
    const png = await sharp(Buffer.from(rgba), { raw: { width: n, height: n, channels: 4 } }).png().toBuffer();
    const k = await encodeToKTX2(new Uint8Array(png), { isUASTC: uastc, generateMipmap: true, isNormalMap: normal, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: uastc, qualityLevel: 230, imageDecoder: async (b) => { const { data, info } = await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: new Uint8Array(data), width: info.width, height: info.height }; } });
    fs.writeFileSync(path.join(out, name + '.ktx2'), k); console.log(name, k.length);
  };
  const N = 512;
  const wa = T.waves(70, 2, 22, 11, 1.2, 1.5);
  await ktx('water_a', T.normalMap(T.field(N, wa), N, 2.2), N, { normal: true });
  const f1 = T.pfbm(6, 6, 3), r1 = T.pcell(9, 4), f2 = T.pfbm(3, 3, 8), rockH = T.field(N, (u, v) => { const w = f2(u, v) * 0.12, [a, b] = r1((u + w) % 1, (v + w) % 1); return f1(u, v) * 1.3 + Math.min(1, (b - a) * 5) * 0.22 + 0.12 * Math.sin((v * 14 + f2(u, v) * 2) * 6.2832); });
  // R: rock roughness/cavity  G: fbm for clouds  B: foam cells  A: caustics
  const cl = T.pfbm(4, 7, 40), fo = T.pcell(14, 9), fo2 = T.pcell(31, 10), ca = T.pcell(9, 14), cw = T.pfbm(5, 3, 77);
  await ktx('masks', T.pack(N, rockH.map((h) => h * 0.62), T.field(N, cl), T.field(N, (u, v) => { const [a, b] = fo(u, v), [c, d] = fo2(u, v); return 1 - Math.min(1, (b - a) * 2.4) * (0.55 + 0.45 * Math.min(1, (d - c) * 2.6)); }), T.field(N, (u, v) => { const w = cw(u, v) * 0.16, w2 = cw(v, u) * 0.16, [a, b] = ca((u + w) % 1, (v + w2) % 1); return Math.pow(1 - Math.min(1, (b - a) * 1.5), 4); })), N, { uastc: true });
}
if (want('folhas')) { // leaf atlas: colour bleeds under the transparent texels so mips stay clean
  const n = 1024, hh = 1536, { data } = await sharp(Buffer.from(P.leafAtlas())).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), d = new Uint8Array(data); let known = Uint8Array.from({ length: n * hh }, (_, i) => (d[i * 4 + 3] > 100 ? 1 : 0));
  for (let k = 0; k < 24; k++) { const nx = known.slice(); for (let y = 0; y < hh; y++) for (let x = 0; x < n; x++) { const o = y * n + x; if (known[o]) continue; let r = 0, g = 0, b = 0, c = 0; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= n || Y >= hh) continue; const q = Y * n + X; if (known[q]) { r += d[q * 4]; g += d[q * 4 + 1]; b += d[q * 4 + 2]; c++; } } if (c) { d.set([r / c, g / c, b / c], o * 4); nx[o] = 1; } } known = nx; }
  const png = await sharp(Buffer.from(d), { raw: { width: n, height: hh, channels: 4 } }).png().toBuffer(), k = await encodeToKTX2(new Uint8Array(png), { isUASTC: false, generateMipmap: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, qualityLevel: 200, imageDecoder: async (b) => { const { data, info } = await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: new Uint8Array(data), width: info.width, height: info.height }; } }); fs.writeFileSync(path.join(out, 'folhas.ktx2'), k); console.log('folhas', k.length);
}

if (want('scans')) { // photo-scanned surfaces as KTX2 arrays
  const cache = path.join(out, '../../node_modules/.cache/scans'), n = 1024, { albedo, detail, mean } = await surfaces(await fetchScans(cache), n);
  await pack('superficie_cor', albedo, { isUASTC: false, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, qualityLevel: 190 }, n);
  await pack('superficie_rel', detail.map((d) => half(d, n)), { isUASTC: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: true, enableRDO: true, rdoQualityLevel: 2 }, n / 2); console.log('medias', JSON.stringify(mean));
}
if (want('canion')) { // one drone scan of a jointed 20 m cliff, straightened, plus its mirror image: every canyon module is one of the two
  const cache = path.join(out, '../../node_modules/.cache/scans'), raw = await H.photoscan(cache, 'namaqualand_cliff_02', '4k'), K = 0.22, bend = (x) => Math.max(0, Math.abs(x) - 8) ** 2 * 0.12;
  const up = (sx) => H.warp(raw, (x, y, z) => [sx * (x - 0.4), y, z + K * y - bend(x - 0.4)], ([a, b, c]) => [sx * a, b - K * c, c], sx < 0);
  await glb('canion.glb', [1, -1].flatMap((sx, i) => [26000, 6000, 1100].map((n, l) => ({ name: `penhasco${i}_${l}`, m: thin(up(sx), n, [0.004, 0.015, 0.06][l]) }))));
  const m = await H.maps(raw, 3072, 2048); console.log('media', m.mean); await pack('canion_cor', [m.colour], { isUASTC: false, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, qualityLevel: 170 }, 3072); await pack('canion_rel', [m.relief], { isUASTC: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: true, enableRDO: true, rdoQualityLevel: 2.5 }, 2048);
}
if (want('escaneado')) { // boulders and a dead trunk shared by the rivers; layer order is SCANNED in src/render/materials.ts
  const cache = path.join(out, '../../node_modules/.cache/scans'), ids = ['namaqualand_boulder_03', 'namaqualand_boulder_04', 'dead_tree_trunk_02'], s = await Promise.all(ids.map((k) => H.photoscan(cache, k, '2k'))), m = []; for (const x of s) m.push(await H.maps(x, 1024, 512));
  await glb('escaneado.glb', [['pedra0', s[0], [5000, 1200, 260]], ['pedra1', s[1], [5000, 1200, 260]], ['tora', s[2], [7000, 1800, 400]]].flatMap(([k, x, t]) => t.map((n, l) => ({ name: `${k}_${l}`, m: thin(x, n, [0.006, 0.03, 0.12][l]) }))));
  console.log('medias', JSON.stringify(m.map((x) => x.mean))); await pack('escaneado_cor', m.map((x) => x.colour), { isUASTC: false, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, qualityLevel: 190 }, 1024); await pack('escaneado_rel', m.map((x) => x.relief), { isUASTC: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: true, enableRDO: true, rdoQualityLevel: 2 }, 512);
}
if (want('agua')) { // splash flipbook (4 x 4 tiles, two takes of eight frames) and the foam field
  const o = { isUASTC: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: true, enableRDO: true };
  await pack('respingo', [W.flipbook(512, 4, 4, 2)], { ...o, rdoQualityLevel: 3 }, 2048); await pack('espuma', [W.foam(1024)], { ...o, rdoQualityLevel: 1.5 }, 1024);
}
