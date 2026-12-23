import { LANE } from '../src/sim/track.ts';
import { RIVERS, beachAt, groundHeight, halfWidth, inland } from '../src/world/river.ts';
import { describe, expect, it } from 'vitest';
import { cost, UPGRADES } from '../src/sim/economy.ts';
import { formatDistance, formatKmh, formatNumber } from '../src/sim/format.ts';
import { Game } from '../src/sim/game.ts';
import { LIGHT, MACH1, MILESTONES, sunRate, visualSpeed } from '../src/sim/milestones.ts';
import { gapSeconds, Track } from '../src/sim/track.ts';

/** Robot player: buys greedily, dodges what it sees, misses `miss` of its reactions. */
function play(game: Game, until: (g: Game) => boolean, limit = 3600, miss = 0.1): number {
  const dt = 1 / 30; let t = 0, seen = -1;
  while (t < limit && !until(game)) {
    if (Math.floor(t * 2) !== Math.floor((t - dt) * 2)) for (const id of ['stride', 'hydro', 'burst', 'resonance'] as const) if (id === 'stride' || game.costOf(id) < game.costOf('stride') * 1.2) game.buy(id);
    const row = game.track.rows.find((r) => !r.done), eta = row ? (row.at - game.position) / game.visual : 9;
    if (row && row.index !== seen && eta < 1.1) {
      seen = row.index;
      if ((row.index * 7919) % 100 >= miss * 100) {
        if (row.kind === 'portal') game.lane = row.lane - 1;
        if (row.kind === 'rocks') game.lane = [game.lane, 0, -1, 1].find((l) => !row.blocked[l + 1])!;
      }
    }
    if (row?.kind === 'reef' && eta < 0.42 && (row.index * 7919) % 100 >= miss * 100) game.jump();
    game.step(dt); t += dt;
  }
  return t;
}

describe('formato', () => {
  it('usa notação legível em pt-BR', () => {
    expect(formatNumber(1234)).toBe('1.234'); expect(formatNumber(1_500_000)).toBe('1,50 mi'); expect(formatNumber(999_999_999)).toBe('1,00 bi');
    expect(formatNumber(1e40)).toMatch(/e40$/); expect(formatNumber(Infinity)).toBe('∞');
    expect(formatKmh(MACH1)).toBe('1.235'); expect(formatDistance(1500)).toBe('1,50 km');
  });
});

describe('velocidade', () => {
  it('a velocidade visual é contínua, crescente e menor que a real', () => {
    let prev = 0; for (let v = 1; v < 1e4; v *= 1.05) { const s = visualSpeed(v); expect(s).toBeGreaterThan(prev); expect(s).toBeLessThanOrEqual(v); prev = s; }
    expect(visualSpeed(40.0001)).toBeCloseTo(visualSpeed(40), 3);
  });
  it('o Sol acelera com a velocidade e para na luz', () => { expect(sunRate(300)).toBeGreaterThan(sunRate(3)); expect(sunRate(LIGHT)).toBe(0); });
  it('marcos em ordem crescente', () => { const s = MILESTONES.map((m) => m.speed); expect([...s].sort((a, b) => a - b)).toEqual(s); });
});

describe('pista', () => {
  it('é determinística, sempre tem saída e mantém o tempo de reação', () => {
    for (const v of [1.4, 30, 126]) {
      const a = new Track(3), b = new Track(3); a.update(0, v, 1, 20_000); b.update(0, v, 1, 20_000); expect(a.rows).toEqual(b.rows);
      a.rows.forEach((r, i) => { if (r.kind === 'rocks') expect(r.blocked).toContain(false); if (i) expect((r.at - a.rows[i - 1].at) / v).toBeGreaterThan(gapSeconds(1) * 0.89); });
    }
  });
  it('descarta o que ficou para trás', () => { const t = new Track(); for (let p = 0; p < 1e5; p += 50) t.update(p, 100, 1, 500); expect(t.rows.length).toBeLessThan(12); expect(t.rows[0].at).toBeGreaterThan(1e5 - 100); });
});

describe('economia', () => {
  it('custos crescem', () => { for (const u of UPGRADES) expect(cost(u.id, 5)).toBeGreaterThan(cost(u.id, 4)); });
  it('não compra sem gotas', () => { const g = new Game(); expect(g.buy('stride')).toBe(false); expect(g.levels.stride).toBe(0); });
  it('Mach 1 em 8 a 20 min; o eco encurta a corrida seguinte', () => {
    const g = new Game(), log: string[] = []; let t = 0;
    for (const id of ['run', 'cheetah', 'racer', 'jet', 'mach1']) { t += play(g, (x) => x.reached.has(id)); log.push(`${id} ${(t / 60).toFixed(1)}min`); }
    console.log(log.join('  ')); expect(t).toBeGreaterThan(8 * 60); expect(t).toBeLessThan(20 * 60);
    expect(g.prestige()).toBe(true); expect(play(g, (x) => x.reached.has('mach1'))).toBeLessThan(t);
  });
});

describe('jogo', () => {
  it('bater custa velocidade e combo; pular o recife evita a batida', () => {
    const at = (jump: boolean) => { const g = new Game(); g.warp(20); g.combo = 3; g.track.rows = [{ index: 0, at: 6, kind: 'reef', blocked: [true, true, true], lane: 1, done: false }]; if (jump) g.jump(); for (let i = 0; i < 24; i++) g.step(1 / 60); return g; };
    expect(at(false).combo).toBe(0); expect(at(false).speed).toBeLessThan(14); expect(at(true).combo).toBe(3);
  });
  it('origem flutuante: a distância continua precisa a 10^12 m', () => { const g = new Game(); g.warp(300); g.total = 1e12; g.step(1 / 60); expect(g.total - 1e12).toBeCloseTo(5, 1); });
  it('salva, carrega e rejeita dados corrompidos', () => { const g = new Game(); g.drops = 55; g.levels.stride = 4; const h = new Game(); expect(h.load(JSON.parse(JSON.stringify(g.save())))).toBe(true); expect(h.levels.stride).toBe(4); expect(h.load({ v: 1, drops: NaN })).toBe(false); expect(h.load(null)).toBe(false); });
});

describe('assets', () => {
  it('bakes node scale into quantized geometry without int16 overflow', async () => {
    const { BufferAttribute, BufferGeometry, Matrix4 } = await import('three/webgpu'), { dequantize } = await import('../src/render/assets.ts');
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Int16Array([32767, 0, -32767]), 3, true)); g.setAttribute('normal', new BufferAttribute(new Int8Array([0, 127, 0]), 3, true));
    const p = dequantize(g).applyMatrix4(new Matrix4().makeScale(2.18, 2.18, 2.18)).getAttribute('position'); expect(p.getX(0)).toBeCloseTo(2.18, 3); expect(p.getZ(0)).toBeCloseTo(-2.18, 3);
  });
  it('abre as fases pela velocidade e volta a correr do zero no rio novo', () => {
    const g = new Game(); expect(g.setPhase('amazonia')).toBe(false); g.warp(115 / 3.6); g.step(1 / 60); expect(g.unlocked.has('amazonia')).toBe(true); expect(g.unlocked.has('sao-francisco')).toBe(false); g.drops = 77; const stride = g.levels.stride;
    expect(g.setPhase('amazonia')).toBe(true); expect(g.speed).toBeCloseTo(1.4); expect(g.position).toBe(0); expect(g.drops).toBe(77); expect(g.levels.stride).toBe(stride); expect(g.next?.rival).toBe('onca');
    g.stun = 1e9; for (let i = 0; i < 3000; i++) g.step(1 / 60); expect(g.reached.has('onca')).toBe(true); expect(g.next?.id).toBe('racer');
  });
  it('prestígio preserva os rios abertos; o save guarda a fase e aceita saves antigos', () => {
    const g = new Game(); g.warp(260 / 3.6); g.step(1 / 60); g.setPhase('sao-francisco'); g.reached.add('mach1'); g.prestige(); expect(g.unlocked.size).toBe(3); expect(g.phase).toBe('sao-francisco');
    const h = new Game(); h.load(JSON.parse(JSON.stringify(g.save()))); expect(h.phase).toBe('sao-francisco'); const old = JSON.parse(JSON.stringify(g.save())); delete old.phase; delete old.unlocked; old.reached = ['walk', 'cheetah']; const o = new Game(); expect(o.load(old)).toBe(true); expect(o.phase).toBe('laguna'); expect([...o.unlocked]).toEqual(['laguna', 'amazonia']); const bad = g.save() as unknown as Record<string, unknown>; bad.phase = 'marte'; const q = new Game(); q.load(bad); expect(q.phase).toBe('laguna');
  });
  it('as margens nunca invadem as faixas e fecham o ciclo de 1024 m', () => {
    for (const r of Object.values(RIVERS)) for (const side of [-1, 1]) for (let s = 0; s < 1024; s += 4) { const edge = halfWidth(r, side, s) - r.beach * beachAt(side, s); expect(edge).toBeGreaterThan(LANE * 1.5 + 2); expect(halfWidth(r, side, s + 1024)).toBeCloseTo(halfWidth(r, side, s), 6); expect(groundHeight(r, inland(r, side, s, 0))).toBeLessThan(-1); }
  });
});
