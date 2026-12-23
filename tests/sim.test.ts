import { RIVERS, beachAt, groundHeight, halfWidth, inland } from '../src/world/river.ts';
import { describe, expect, it } from 'vitest';
import { cost, UPGRADES } from '../src/sim/economy.ts';
import { formatDistance, formatKmh, formatNumber } from '../src/sim/format.ts';
import { Game } from '../src/sim/game.ts';
import { LIGHT, MACH1, MILESTONES, sunRate, visualSpeed } from '../src/sim/milestones.ts';
import { EDGE, SLOT, SLOTS, TRIAL, TRIALS, Track, clearance, gapSeconds, moverX, slotX, type Row, type RowKind } from '../src/sim/track.ts';
import { missionAt } from '../src/sim/missions.ts';
import { PHASES } from '../src/sim/phases.ts';

/** Robot player: buys greedily, dodges what it sees, misses `miss` of its reactions. */
function play(game: Game, until: (g: Game) => boolean, limit = 3600, miss = 0.1): number {
  const dt = 1 / 30; let t = 0, seen = -1;
  while (t < limit && !until(game)) {
    if (Math.floor(t * 2) !== Math.floor((t - dt) * 2)) for (const id of ['stride', 'hydro', 'burst', 'resonance'] as const) if (id === 'stride' || game.costOf(id) < game.costOf('stride') * 1.2) game.buy(id);
    const row = game.track.rows.find((r) => !r.done), eta = row ? (row.at - game.position) / game.visual : 9;
    if (row && row.index !== seen && eta < 1.1) {
      seen = row.index;
      if ((row.index * 7919) % 100 >= miss * 100) {
        if (row.kind === 'portal' || row.kind === 'ramp') game.head(slotX(row.lane));
        if (row.kind === 'rocks' || row.kind === 'mover' || row.kind === 'fall') game.head(row.blocked.map((b, i) => [b ? Infinity : Math.abs(slotX(i) - game.x), slotX(i)]).sort((a, b) => a[0] - b[0])[0][1]);
      }
    }
    if (row?.kind === 'reef' && eta < 0.42 && (row.index * 7919) % 100 >= miss * 100) game.jump();
    if (row?.kind === 'low' && eta < 0.35 && (row.index * 7919) % 100 >= miss * 100) game.slide();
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
      a.rows.forEach((r, i) => { if (!['reef', 'low'].includes(r.kind)) expect(r.blocked).toContain(false); if (i) expect((r.at - a.rows[i - 1].at) / v).toBeGreaterThan(gapSeconds(1) * 0.89); });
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
    const at = (jump: boolean) => { const g = new Game(); g.warp(20); g.combo = 3; g.track.rows = [{ index: 0, at: 6, kind: 'reef', blocked: Array(SLOTS).fill(true), lane: 2, done: false }]; if (jump) g.jump(); for (let i = 0; i < 24; i++) g.step(1 / 60); return g; };
    expect(at(false).combo).toBe(0); expect(at(false).speed).toBeLessThan(14); expect(at(true).combo).toBe(3);
  });
  it('origem flutuante: a distância continua precisa a 10^12 m', () => { const g = new Game(); g.warp(300); g.total = 1e12; g.step(1 / 60); expect(g.total - 1e12).toBeCloseTo(5, 1); });
  it('salva, carrega e rejeita dados corrompidos', () => { const g = new Game(); g.drops = 55; g.levels.stride = 4; const h = new Game(); expect(h.load(JSON.parse(JSON.stringify(g.save())))).toBe(true); expect(h.levels.stride).toBe(4); expect(h.load({ v: 1, drops: NaN })).toBe(false); expect(h.load(null)).toBe(false); });
});

describe('surfe', () => {
  const ride = (g: Game, frames: number, dt = 1 / 60) => { const xs: number[] = [g.x]; for (let i = 0; i < frames; i++) { g.track.rows = []; g.step(dt); xs.push(g.x); } return xs; };
  const fast = () => { const g = new Game(); g.warp(20); return g; };
  it('segurar leva de uma margem à outra numa curva contínua, sem degraus e sem passar da beira', () => {
    const g = fast(); g.steer(-1); ride(g, 180); expect(g.x).toBeLessThan(-EDGE + 0.2); expect(g.x).toBeGreaterThanOrEqual(-EDGE);
    g.steer(1); const xs = ride(g, 240), v = xs.slice(1).map((x, i) => (x - xs[i]) * 60), a = v.slice(1).map((x, i) => (x - v[i]) * 60);
    expect(g.x).toBeGreaterThan(EDGE - 0.2); expect(g.x).toBeLessThanOrEqual(EDGE); expect(Math.min(...v)).toBeGreaterThan(-0.01); expect(Math.max(...a.map(Math.abs))).toBeLessThan(65); expect(Math.max(...v.slice(1).map((x, i) => Math.abs(x - v[i])))).toBeLessThan(1.1);
    const crossing = xs.findIndex((x) => x > EDGE - 1) / 60; expect(crossing).toBeGreaterThan(1.2); expect(crossing).toBeLessThan(2.4);
  });
  it('soltar deixa deslizar um pouco e para em qualquer lugar', () => { const g = fast(); g.steer(1); ride(g, 30); const at = g.x; g.steer(0); ride(g, 120); expect(g.x - at).toBeGreaterThan(0.4); expect(g.x - at).toBeLessThan(3); expect(Math.abs(g.vx)).toBeLessThan(0.05); const x = g.x; ride(g, 60); expect(g.x).toBeCloseTo(x, 1); });
  it('o dedo aponta um lugar e ela para nele; um toque anda um obstáculo', () => { const g = fast(); g.head(4.3); ride(g, 150); expect(g.x).toBeCloseTo(4.3, 1); g.head(99); ride(g, 150); expect(g.x).toBeCloseTo(EDGE, 1); g.head(0); ride(g, 150); g.nudge(-1); ride(g, 150); expect(g.x).toBeCloseTo(-SLOT, 1); });
  it('o corpo inclina para o lado da curva e volta ao centro na reta', () => { const g = fast(); g.steer(1); ride(g, 40); expect(g.carve).toBeGreaterThan(0.6); g.steer(-1); ride(g, 40); expect(g.carve).toBeLessThan(-0.6); g.steer(0); ride(g, 120); expect(Math.abs(g.carve)).toBeLessThan(0.05); });
  it('o resultado não depende dos quadros por segundo', () => { const end = (dt: number) => { const g = fast(); g.steer(1); ride(g, Math.round(0.8 / dt), dt); return g.x; }; expect(Math.abs(end(1 / 30) - end(1 / 120))).toBeLessThan(0.45); });
  it('sempre dá tempo: a passagem seguinte fica a no máximo dois obstáculos', () => { for (const p of PHASES) { const t = new Track(5, p.id); t.update(0, 60, 0.8, 30_000); let safe = 2; for (const r of t.rows) { if (!['reef', 'low'].includes(r.kind)) expect(clearance(r, slotX(r.lane))).toBeGreaterThan(0); expect(Math.abs(r.lane - safe)).toBeLessThanOrEqual(2); safe = r.lane; } expect(new Set(t.rows.map((r) => r.lane)).size).toBe(SLOTS); } });
  it('ficar parada no meio, na beira ou em qualquer reta não passa de graça', () => { const t = new Track(5); t.update(0, 60, 0.8, 30_000); const rows = t.rows.filter((r) => ['rocks', 'mover', 'fall'].includes(r.kind)); for (let x = -EDGE; x <= EDGE; x += 0.4) expect(rows.filter((r) => clearance(r, x) < 0).length / rows.length).toBeGreaterThan(0.2); });
  it('raspar no obstáculo paga; passar longe não', () => { const pass = (x: number) => { const g = fast(); g.x = x; g.track.coins = []; g.track.rows = [{ index: 0, at: 6, kind: 'rocks', blocked: [false, false, true, false, false], lane: 1, done: false }]; for (let i = 0; i < 30; i++) g.step(1 / 60); return g.events.some((e) => e.type === 'near'); }; expect(pass(1.8)).toBe(true); expect(pass(SLOT)).toBe(false); });
});

describe('desafios', () => {
  const row = (kind: RowKind, extra: Partial<Row> = {}): Row => ({ index: 0, at: 6, kind, blocked: Array.from({ length: SLOTS }, (_, i) => kind === 'low' || (i === 2 && kind !== 'ramp')), lane: 2, done: false, ...extra });
  const run = (r: Row, act: (g: Game) => void = () => undefined, frames = 30) => { const g = new Game(); g.warp(20); g.combo = 3; g.track.rows = [r]; g.track.coins = []; act(g); for (let i = 0; i < frames; i++) g.step(1 / 60); return g; };
  it('deslizar passa por baixo; ficar em pé ou pular bate', () => {
    expect(run(row('low'), (g) => g.slide()).combo).toBe(3); expect(run(row('low')).combo).toBe(0); expect(run(row('low'), (g) => g.jump()).combo).toBe(0);
  });
  it('baixar no ar derruba o corredor na água antes de deslizar', () => { const g = new Game(); g.jump(); for (let i = 0; i < 12; i++) g.step(1 / 60); g.slide(); let n = 0; while (g.y > 0) { g.step(1 / 60); n++; } expect(n).toBeLessThan(12); expect(g.sliding).toBeGreaterThan(0.5); });
  it('a rampa lança alto o bastante para voar sobre uma linha inteira', () => { let top = 0; const g = run(row('ramp')); for (let i = 0; i < 80; i++) { g.step(1 / 60); top = Math.max(top, g.y); } expect(top).toBeGreaterThan(4); expect(g.y).toBe(0); });
  it('o que atravessa o rio chega ao seu lugar na hora certa', () => { for (let i = 0; i < SLOTS; i++) { const r = row('mover', { dir: i < 2 ? 1 : -1, pace: 15 }); expect(moverX(r, i, 0)).toBeCloseTo(slotX(i)); expect(Math.abs(moverX(r, i, 200))).toBeLessThan(11); expect(Math.abs(moverX(r, i, 15) - moverX(r, i, 0))).toBeCloseTo(SLOT); } });
  it('o escudo gasta-se no lugar da velocidade', () => { const g = run(row('rocks'), (x) => { x.power.escudo = 1; }); expect(g.combo).toBe(3); expect(g.power.escudo).toBe(0); expect(g.speed).toBeGreaterThan(18); });
  it('gotas: só por onde ela passa, do rio inteiro com o ímã, em dobro com o poder', () => {
    const take = (x: number, act: (g: Game) => void = () => undefined) => run(row('rocks', { at: 400 }), (g) => { g.track.coins = [{ at: 4, x, y: 0.75 }]; act(g); }, 20).events.find((e) => e.type === 'coin');
    expect(take(0)).toBeTruthy(); expect(take(SLOT)).toBeUndefined(); expect(take(SLOT, (g) => { g.power.ima = 5; })).toBeTruthy(); const a = take(0), b = take(0, (g) => { g.power.dobro = 5; }); if (a?.type === 'coin' && b?.type === 'coin') expect(b.gain / a.gain).toBeCloseTo(2, 1); else throw new Error('sem gota');
  });
  it('cada rio tem seu desafio, de seis linhas seguidas e com saída', () => {
    for (const p of PHASES) { const t = new Track(9, p.id); t.update(0, 40, 0.7, 12_000); const set = t.rows.filter((r) => r.trial !== undefined); expect(set.length).toBeGreaterThanOrEqual(TRIAL * 2); expect(set.slice(0, TRIAL).map((r) => r.trial)).toEqual([0, 1, 2, 3, 4, 5]); expect(new Set(set.map((r) => r.kind))).toEqual(new Set(TRIALS[p.id].rows)); for (const k of ['rocks', 'reef', 'low', 'mover', 'ramp', 'portal'] as const) expect(t.rows.some((r) => r.kind === k)).toBe(true); t.rows.forEach((r, i) => { if (r.kind === 'ramp' && t.rows[i + 1]) expect(['reef', 'low']).not.toContain(r.trial === undefined && t.rows[i + 1].trial === undefined ? t.rows[i + 1].kind : 'rocks'); }); }
  });
  it('as gotas nunca levam para cima de um obstáculo', () => { for (const p of PHASES) { const t = new Track(4, p.id); t.update(0, 30, 0.6, 9000); expect(t.coins.length).toBeGreaterThan(100); for (const c of t.coins) for (const r of t.rows) if (Math.abs(r.at - c.at) < 2 && !['reef', 'low', 'ramp'].includes(r.kind)) expect(clearance(r, c.x)).toBeGreaterThan(0); } });
  it('missões avançam, pagam e ficam no save; saves antigos começam da primeira', () => {
    const g = new Game(), m = missionAt(0); g.warp(20); g.track.rows = [row('rocks', { at: 4000 })]; g.track.coins = Array.from({ length: m.goal }, (_, i) => ({ at: 2 + i, x: 0, y: 0.75 })); for (let i = 0; i < 90; i++) g.step(1 / 60); expect(g.missionIndex).toBe(1); expect(g.events.some((e) => e.type === 'mission')).toBe(true);
    const h = new Game(); h.load(JSON.parse(JSON.stringify(g.save()))); expect(h.missionIndex).toBe(1); const old = JSON.parse(JSON.stringify(g.save())); delete old.mission; const o = new Game(); expect(o.load(old)).toBe(true); expect(o.missionIndex).toBe(0);
  });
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
  it('as margens nunca invadem a pista e fecham o ciclo de 1024 m', () => {
    for (const r of Object.values(RIVERS)) for (const side of [-1, 1]) for (let s = 0; s < 1024; s += 4) { const edge = halfWidth(r, side, s) - r.beach * beachAt(side, s); expect(edge).toBeGreaterThan(EDGE + 2); expect(halfWidth(r, side, s + 1024)).toBeCloseTo(halfWidth(r, side, s), 6); expect(groundHeight(r, inland(r, side, s, 0))).toBeLessThan(-1); }
  });
});
