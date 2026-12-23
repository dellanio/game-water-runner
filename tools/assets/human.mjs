// Íris, the runner: MakeHuman's parametric body (CC0, packaged on npm as ara3d-data) shaped, posed on the game's skeleton and dressed.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { gunzipSync } from 'node:zlib';
import { V, smooth } from './sdf.mjs';
const PACK = 'ara3d-data', VERSION = '1.4.0', TYPES = { Uint32Array, Float32Array, Uint8Array, Uint16Array };
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => add(a, b, -1), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(...a), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** The npm package is 100 MB of wardrobe; only the files used here are kept. */
export async function human(cache) {
  const dir = path.join(cache, `${PACK}-${VERSION}`), root = path.join(dir, 'package/assets');
  if (!fs.existsSync(path.join(root, 'targets.pack'))) { const r = await fetch(`https://registry.npmjs.org/${PACK}/-/${PACK}-${VERSION}.tgz`); if (!r.ok) throw new Error(`${PACK}: HTTP ${r.status}`); fs.mkdirSync(dir, { recursive: true }); const tgz = path.join(dir, 'p.tgz'); fs.writeFileSync(tgz, Buffer.from(await r.arrayBuffer())); execFileSync('tar', ['-xzf', tgz, '-C', dir, ...['LICENSE.txt', 'base.pack', 'targets.pack', 'proxies', 'textures'].map((f) => `package/assets/${f}`)]); fs.rmSync(tgz); }
  const read = (f) => { const b = gunzipSync(fs.readFileSync(path.join(root, f))), n = b.readUInt32LE(4), h = JSON.parse(b.subarray(8, 8 + n)), o = { meta: h.meta }; for (const a of h.arrays) { const T = TYPES[a.type]; o[a.name] = new T(b.buffer.slice(b.byteOffset + 8 + n + a.offset, b.byteOffset + 8 + n + a.offset + a.length * T.BYTES_PER_ELEMENT)); } return o; };
  return { root, read, base: read('base.pack'), targets: read('targets.pack') };
}
/** Sum of weighted MakeHuman targets over the base mesh; decimetres, facing +z. */
export function morph({ base, targets: t }, recipe) {
  const P = Float32Array.from(base.positions), i16 = (v) => (v << 16) >> 16; // vertex ids and offsets are both stored as running differences
  for (const [name, w] of Object.entries(recipe)) { const e = t.meta.targets[name]; if (!e) throw new Error(`alvo ausente: ${name}`); const [s, n, k] = e; let v = 0, x = 0, y = 0, z = 0; for (let i = s; i < s + n; i++) { v += t.idx[i]; x += t.xlo[i] | (t.xhi[i] << 8); y += t.ylo[i] | (t.yhi[i] << 8); z += t.zlo[i] | (t.zhi[i] << 8); P[v * 3] += i16(x) * k * w; P[v * 3 + 1] += i16(y) * k * w; P[v * 3 + 2] += i16(z) * k * w; } }
  return P;
}
/** Our bone for each MakeHuman bone; the ones that straddle a joint are split. */
function owner(n) {
  const S = n.endsWith('.L') ? 'L' : 'R', k = n.replace(/\.[LR]$/, '');
  if (/^(root|pelvis)/.test(k)) return [['hips', 1]]; if (k === 'spine05') return [['hips', 0.75], ['spine', 0.25]]; if (k === 'spine04') return [['hips', 0.2], ['spine', 0.8]]; if (k === 'spine03') return [['spine', 0.85], ['chest', 0.15]];
  if (/^(spine0[12]|breast|clavicle)/.test(k)) return [['chest', 1]]; if (k === 'shoulder01') return [['chest', 0.55], ['arm' + S, 0.45]]; if (/^upperarm/.test(k)) return [['arm' + S, 1]]; if (/^lowerarm/.test(k)) return [['fore' + S, 1]]; if (/^(wrist|metacarpal|finger)/.test(k)) return [['hand' + S, 1]];
  if (/^upperleg/.test(k)) return [['leg' + S, 1]]; if (/^lowerleg/.test(k)) return [['shin' + S, 1]]; if (/^(foot|toe)/.test(k)) return [['foot' + S, 1]]; if (k === 'neck01') return [['chest', 0.35], ['neck', 0.65]]; if (k === 'neck02') return [['neck', 1]]; if (k === 'neck03') return [['neck', 0.5], ['head', 0.5]]; return [['head', 1]];
}
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qrot = (q, v) => { const t = cross(q, v).map((x) => x * 2); return add(add(v, t, q[3]), cross(q, t)); }, qaxis = (a, w) => { const s = Math.sin(w / 2), u = unit(a); return [u[0] * s, u[1] * s, u[2] * s, Math.cos(w / 2)]; };
const qfrom = (a, b) => { const u = unit(a), v = unit(b), c = cross(u, v), q = [...c, 1 + dot(u, v)], l = Math.hypot(...q); return q.map((x) => x / l); };

/** Fits a proxy (hair, eyes, shoes) to the shaped body the way MakeHuman does: three anchors, weights and a scaled offset. */
export function fit(p, P, boneWeights) {
  const n = p.refs.length / 3, pos = new Float32Array(n * 3), s = p.meta.scale.map(([a, b, d], k) => Math.abs(P[a * 3 + k] - P[b * 3 + k]) / d), w = [];
  for (let i = 0; i < n; i++) { const m = new Map(); for (let j = 0; j < 3; j++) { const v = p.refs[i * 3 + j], q = p.weights[i * 3 + j]; for (let k = 0; k < 3; k++) pos[i * 3 + k] += P[v * 3 + k] * q; for (const [b, x] of boneWeights[v]) m.set(b, (m.get(b) ?? 0) + x * q); } for (let k = 0; k < 3; k++) pos[i * 3 + k] += p.offsets[i * 3 + k] * s[k]; w.push([...m].filter(([, x]) => x > 0.001)); }
  const faces = []; let o = 0; for (const c of p.faceSizes) { faces.push([...p.faceVerts.subarray(o, o + c)], [...p.faceUVs.subarray(o, o + c)]); o += c; }
  return { pos, w, faces, uvs: p.uvs };
}

/** Body and proxies in the game's frame: metres, facing -z, feet on the ground, arms 47 degrees down, fingers relaxed. `parts` are { pos, w } still in MakeHuman space; they are posed in place. */
export function pose(H, P, parts, height) {
  const { bones, joints } = H.base.meta, B = Object.fromEntries(bones.map((b) => [b.name, b])), at = (n) => { const l = joints[n], o = [0, 0, 0]; for (const v of l) for (let k = 0; k < 3; k++) o[k] += P[v * 3 + k] / l.length; return o; };
  const head = Object.fromEntries(bones.map((b) => [b.name, at(b.head)])), tail = Object.fromEntries(bones.map((b) => [b.name, at(b.tail)])), R = {}, T = {}, dirs = {};
  for (const [S, s] of [['L', 1], ['R', -1]]) { // directions in MakeHuman space (+z forward)
    dirs[`upperarm01.${S}`] = dirs[`upperarm02.${S}`] = [s * 0.18, -0.195, 0]; dirs[`lowerarm01.${S}`] = dirs[`lowerarm02.${S}`] = [s * 0.155, -0.19, 0.03]; dirs[`upperleg01.${S}`] = dirs[`upperleg02.${S}`] = [s * 0.012, -0.4, 0.01]; dirs[`lowerleg01.${S}`] = dirs[`lowerleg02.${S}`] = [s * 0.004, -0.4, -0.03];
  }
  const palm = {}; for (const S of ['L', 'R']) { const w = head[`wrist.${S}`], n = cross(sub(head[`finger2-1.${S}`], w), sub(head[`finger5-1.${S}`], w)); palm[S] = unit(dot(sub(tail[`finger1-3.${S}`], w), n) < 0 ? n.map((x) => -x) : n); }
  const order = [], seen = new Set(), visit = (b) => { if (seen.has(b.name)) return; if (b.parent) visit(B[b.parent]); seen.add(b.name); order.push(b); }; bones.forEach(visit);
  for (const b of order) {
    const n = b.name, pr = b.parent ? R[b.parent] : [0, 0, 0, 1]; let r = pr; const d = sub(tail[n], head[n]);
    if (dirs[n]) r = qmul(qfrom(qrot(pr, d), dirs[n]), pr); else if (/^foot/.test(n)) r = qfrom([d[0], 0, d[2]], [0.04 * Math.sign(d[0]), 0, 1]);
    const f = /^finger(\d)-(\d)\.(L|R)$/.exec(n); if (f) { const curl = f[1] === '1' ? [0.06, 0.18, 0.2][f[2] - 1] : [0.3, 0.42, 0.26][f[2] - 1] * (0.8 + 0.1 * +f[1]); r = qmul(qaxis(cross(qrot(pr, d), qrot(pr, palm[f[3]])), curl), pr); }
    R[n] = r; T[n] = b.parent ? add(T[b.parent], qrot(R[b.parent], sub(head[n], head[b.parent]))) : head[n];
  }
  const apply = ({ pos, w }) => { for (let i = 0; i < pos.length / 3; i++) { const v = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], o = [0, 0, 0]; let s = 0; for (const [b, x] of w[i]) { const n = bones[b].name, q = add(T[n], qrot(R[n], sub(v, head[n]))); s += x; for (let k = 0; k < 3; k++) o[k] += q[k] * x; } for (let k = 0; k < 3; k++) pos[i * 3 + k] = o[k] / s; } };
  parts.forEach(apply); let lo = 1e9, hi = -1e9; for (let i = 0; i < 13380; i++) { lo = Math.min(lo, parts[0].pos[i * 3 + 1]); hi = Math.max(hi, parts[0].pos[i * 3 + 1]); }
  const k = height / (hi - lo), z0 = T['upperleg01.L'][2], conv = ([x, y, z]) => V(-x * k, (y - lo) * k, -(z - z0) * k); for (const { pos } of parts) for (let i = 0; i < pos.length; i += 3) pos.set(conv([pos[i], pos[i + 1], pos[i + 2]]), i);
  const J = (n) => conv(T[n]), rig = { hips: [null, V(0, J('upperleg01.L')[1] + 0.03, 0)], spine: ['hips', J('spine04')], chest: ['spine', J('spine02')], neck: ['chest', J('neck01')], head: ['neck', J('head')] };
  for (const S of ['L', 'R']) { rig['arm' + S] = ['chest', J(`upperarm01.${S}`)]; rig['fore' + S] = ['arm' + S, J(`lowerarm01.${S}`)]; rig['hand' + S] = ['fore' + S, J(`wrist.${S}`)]; } for (const S of ['L', 'R']) { rig['leg' + S] = ['hips', J(`upperleg01.${S}`)]; rig['shin' + S] = ['leg' + S, J(`lowerleg01.${S}`)]; rig['foot' + S] = ['shin' + S, J(`foot.${S}`)]; }
  return rig;
}
/** Per-vertex [bone, weight] lists of the base mesh. */
export function boneWeights({ base }) { return Array.from({ length: base.wOff.length - 1 }, (_, i) => Array.from({ length: base.wOff[i + 1] - base.wOff[i] }, (_, k) => [base.wBone[base.wOff[i] + k], base.wVal[base.wOff[i] + k]])); }
/** MakeHuman weights to ours: at most four, normalised, on the runner's bone order. */
export function reduce(H, w, names) {
  const own = H.base.meta.bones.map((b) => owner(b.name).map(([n, x]) => [names.indexOf(n), x]));
  return w.map((l) => { const m = new Map(); for (const [b, x] of l) for (const [o, y] of own[b]) m.set(o, (m.get(o) ?? 0) + x * y); const t = [...m].sort((a, b) => b[1] - a[1]).slice(0, 4), s = t.reduce((a, b) => a + b[1], 0); return t.map(([b, x]) => [b, x / s]); });
}
export { add, sub, dot, cross, len, unit, smooth };
