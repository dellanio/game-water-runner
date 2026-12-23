// Deterministic captures + per-pass GPU timings. Usage: npm run shots -- [name...] [--webgl] [--size=1280x720] [--q=high] [--url=...] [--out=dir]
import { createRequire } from 'node:module'; import { execSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d, only = process.argv.slice(2).filter((a) => !a.startsWith('--')), webgl = process.argv.includes('--webgl'), clean = process.argv.includes('--limpo');
const require = createRequire(import.meta.url); let pw; try { pw = require('playwright'); } catch { pw = require(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }
const [w, h] = arg('size', '1280x720').split('x').map(Number), out = arg('out', 'docs/shots'), url = arg('url', 'http://localhost:5173/'), q = arg('q', 'high'), settle = +arg('settle', 10); fs.mkdirSync(out, { recursive: true });
const K = 1 / 3.6;
const SHOTS = {
  walk: { v: 5 * K, sim: 240, sun: 0.6 }, run: { v: 34 * K, sim: 300, sun: 0.9 }, cheetah: { v: 108 * K, sim: 200, sun: 1.1, rival: ['cheetah', -13] }, racer: { v: 246 * K, sim: 220, sun: 1.5, rival: ['racer', -13] },
  jet: { v: 885 * K, sim: 260, sun: 0.4, rival: ['jet', -13] }, mach1: { v: 346, sim: 260, sun: 0.2, mach: 0.32 }, sunset: { v: 90 * K, sim: 500, sun: 4.6 },
  portal: { v: 70 * K, sim: 300, sun: 1.0, row: 'portal' }, reef: { v: 70 * K, sim: 300, sun: 1.0, row: 'reef' },
  amazonia: { fase: 'amazonia', v: 64 * K, sim: 420, sun: 1.2 }, sucuri: { fase: 'amazonia', v: 60 * K, sim: 300, sun: 0.9, row: 'reef' }, onca: { fase: 'amazonia', v: 76 * K, sim: 460, sun: 1.5, rival: ['onca', -11] }, jacare: { fase: 'amazonia', v: 50 * K, sim: 500, sun: 1.0, row: 'jacare' }, margem: { fase: 'amazonia', v: 30 * K, sim: 700, sun: 1.1, cam: { pos: [2, 2.6, 4], look: [18, 3.2, -16], fov: 52 } },
  canion: { fase: 'sao-francisco', v: 64 * K, sim: 420, sun: 1.2 }, carcara: { fase: 'sao-francisco', v: 66 * K, sim: 620, sun: 0.8, rival: ['carcara', -11] }, barca: { fase: 'sao-francisco', v: 50 * K, sim: 300, sun: 1.0, row: 'barca' }, praia: { fase: 'sao-francisco', v: 30 * K, sim: 900, sun: 1.1, cam: { pos: [-2, 2.6, 4], look: [-20, 3, -16], fov: 52 } },
  ceu: { v: 34 * K, sim: 60, sun: 0.9, cam: { pos: [0, 9, 0], look: [0, 14, -10], fov: 88 } }, margemserra: { v: 30 * K, sim: 700, sun: 1.1, cam: { pos: [2, 2.2, 4], look: [22, 3.4, -20], fov: 48 } },
  tronco: { v: 60 * K, sim: 300, sun: 1.0, row: 'tronco' }, tora: { v: 60 * K, sim: 300, sun: 1.0, row: 'toracruza' }, rampa: { v: 66 * K, sim: 300, sun: 1.0, row: 'ramp' }, cipos: { fase: 'amazonia', v: 60 * K, sim: 300, sun: 0.9, row: 'cipos' }, jacarecruza: { fase: 'amazonia', v: 60 * K, sim: 300, sun: 0.9, row: 'jacarecruza' }, voo: { fase: 'amazonia', v: 60 * K, sim: 300, sun: 0.9, row: 'ramp' }, pinguela: { fase: 'sao-francisco', v: 60 * K, sim: 300, sun: 1.1, row: 'pinguela' }, barcacruza: { fase: 'sao-francisco', v: 60 * K, sim: 300, sun: 1.1, row: 'barcacruza' }, pedras: { fase: 'sao-francisco', v: 60 * K, sim: 300, sun: 1.1, row: 'fall', gap: 27 },
  desliza: { v: 60 * K, sim: 300, sun: 6.0, slide: true, cam: { pos: [2.6, 1.0, -3.0], look: [0, 0.6, 0], fov: 42 } }, salto: { v: 60 * K, sim: 300, sun: 1.0, land: true },
  sob: { v: 60 * K, sim: 300, sun: 1.0, row: 'tronco', gap: 2.6, slide: true },
  back: { v: 34 * K, sim: 300, sun: 1.1, cam: { pos: [0.9, 1.5, 2.7], look: [0, 0.95, 0], fov: 36 } }, face: { v: 34 * K, sim: 312, sun: 6.0, cam: { pos: [0.45, 1.5, -1.25], look: [0, 1.42, -0.2], fov: 30 } },
  hero: { v: 60 * K, sim: 300, sun: 6.0, cam: { pos: [2.6, 1.1, -3.1], look: [0, 0.72, 0], fov: 42 } },
};
const args = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-webgpu-adapter=swiftshader', '--use-vulkan=swiftshader', '--disable-vulkan-surface', '--use-angle=swiftshader', '--ignore-gpu-blocklist'];
const b = await pw.chromium.launch({ args }), page = await b.newPage({ viewport: { width: w, height: h } }), errs = []; page.setDefaultTimeout(240000);
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && errs.length < 40) errs.push(m.text().slice(0, 1500)); }); page.on('pageerror', (e) => errs.push('PAGE ' + (e.stack || e.message || String(e)) + JSON.stringify(e)));
const boot = async (fase) => { await page.goto(`${url}?manual&q=${q}${webgl ? '&webgl' : ''}${fase ? `&fase=${fase}` : ''}`); try { await page.waitForFunction(() => window.wr, null, { timeout: 200000 }); } catch { console.log('sem wr', errs.join('\n')); await b.close(); process.exit(1); } if (clean) await page.addStyleTag({ content: 'body > :not(canvas) { visibility: hidden }' }); return page.evaluate(() => wr.backend); };
let backend = ''; const report = {};
for (const [name, s] of Object.entries(SHOTS)) {
  if (only.length && !only.includes(name)) continue; const t = Date.now(); backend = await boot(s.fase); // fresh page: no state leaks between shots
  const r = await page.evaluate(async ({ s, settle }) => {
    const g = wr.game; g.warp(s.v); g.levels.stride += 1; g.speed = s.v; g.sun = s.sun; g.stun = 1e9; g.combo = 4; g.drops = 1234; g.lane = 0; const hold = () => { g.speed = s.v; g.boost = 0; if (s.slide) g.sliding = 0.7; };
    const st = g.step.bind(g); if (!wr.patched) { wr.patched = true; wr.st = st; } g.step = (dt) => { hold(); wr.st(dt); hold(); g.drain(); }; wr.sim(s.sim); if (s.row) { let r; while (!(r = g.track.rows.find((x) => wr.rowLooks(x) === s.row && x.at > g.position + 20))) wr.sim(30); g.position = r.at - (s.gap ?? 17); const l = r.blocked.findIndex(Boolean); g.lane = r.kind === 'rocks' ? (l === 0 ? 0 : -1) : 0; g.x = g.lane * 3.4; wr.sim(1); } wr.chase.trauma = 0; wr.chase.override = s.cam ?? null; g.stun = 0; if (s.rival) wr.rivals.show(...s.rival); wr.sim(1); wr.syncSun(true); g.stun = 0; if (s.land) { wr.impacts.add(g.x, g.position, 2.4); wr.sim(9); }
    if (s.mach) { wr.mach(); wr.F.shock.value = 0; wr.hud.say('MACH 1', 'Barreira do som quebrada', true); wr.sim(Math.round(s.mach * 60) - 4); } for (const r of g.track.rows) if (r.at < g.position + 9) r.done = r.broken = true;
    if (s.rival) { const z = s.rival[1]; wr.rivals.z = z; } await wr.frame(settle); wr.timer.reset(); wr.timer.active = true; await wr.frame(3); wr.timer.active = false; await wr.renderer.backend.device?.queue?.onSubmittedWorkDone?.(); await new Promise((r) => setTimeout(r, 1200)); return { ms: wr.timer.report(3), kmh: Math.round(g.speed * 3.6), inst: wr.world.stats.instances };
  }, { s, settle });
  await page.screenshot({ path: `${out}/${name}${webgl ? '-webgl' : ''}.png` }); report[name] = r; console.log(name, Date.now() - t, 'ms', JSON.stringify(r));
}
console.log([...new Set(errs)].join('\n---\n')); fs.writeFileSync(`${out}/timings-${webgl ? 'webgl2' : 'webgpu'}.json`, JSON.stringify({ backend, size: [w, h], quality: q, report }, null, 1)); await b.close();
