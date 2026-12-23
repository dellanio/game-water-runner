import type { PhaseId } from './phases.ts';
import { hash } from './rng.ts';

export const LANE = 3.4;
export const LANES = [-1, 0, 1] as const;
/** rocks: go around. reef: jump. low: slide under. mover: crosses the river and stops nobody but the lane it reaches. ramp: launches. fall: a boulder drops on a marked lane. */
export type RowKind = 'rocks' | 'reef' | 'portal' | 'low' | 'mover' | 'ramp' | 'fall';
export type PowerId = 'ima' | 'escudo' | 'dobro';
/** `at` is in visual metres (see visualSpeed). blocked[i] is lane i-1; broken rows were smashed through. */
export interface Row {
  index: number; at: number; kind: RowKind; blocked: [boolean, boolean, boolean]; lane: number; done: boolean; broken?: boolean;
  /** Movers: side they come from, and metres of track per lane of drift. */ dir?: -1 | 1; pace?: number;
  /** Position inside the river's named trial, 0 to TRIAL - 1. */ trial?: number;
}
/** Golden drops mark the safe line; a few carry a power. `gone` counts seconds since the pick-up. */
export interface Coin { at: number; x: number; y: number; power?: PowerId; taken?: boolean; gone?: number }

export const JUMP_V = 7.4, RAMP_V = 12.5, GRAVITY = 17, TRIAL = 6;
const MIN_GAP = 20, CYCLE = 32, FIRST = 20;
/** Obstacle spacing is defined in seconds, so reaction time never shrinks with speed. */
export const gapSeconds = (factor: number): number => 2.3 - 0.55 * Math.min(1, factor);

type Mix = readonly (readonly [kind: RowKind, weight: number, from: number])[];
/** What each river throws at the runner, and the row from which it may appear: one new thing at a time. */
const MIX: Record<PhaseId, Mix> = {
  laguna: [['rocks', 34, 0], ['reef', 20, 4], ['ramp', 14, 6], ['low', 17, 9], ['mover', 15, 12]],
  amazonia: [['rocks', 26, 0], ['reef', 18, 4], ['ramp', 14, 6], ['low', 22, 7], ['mover', 20, 10]],
  'sao-francisco': [['rocks', 24, 0], ['reef', 15, 4], ['ramp', 14, 6], ['low', 16, 7], ['mover', 14, 10], ['fall', 17, 12]],
};
/** Six in a row, once in a while: the signature of each river. */
export const TRIALS: Record<PhaseId, { name: string; hint: string; rows: readonly RowKind[] }> = {
  laguna: { name: 'Corredeira de toras', hint: 'Seis toras atravessando. Passe limpo e leve o bônus', rows: ['mover'] },
  amazonia: { name: 'Túnel de cipós', hint: 'Pule, deslize, pule. Passe limpo e leve o bônus', rows: ['reef', 'low'] },
  'sao-francisco': { name: 'Chuva de pedras', hint: 'Fuja das faixas marcadas. Passe limpo e leve o bônus', rows: ['fall'] },
};
/** Where a mover is, `gap` metres before the runner reaches it: it arrives on its own lane exactly on time. */
export const moverX = (row: Row, gap: number): number => (row.lane - 1) * LANE + (row.dir ?? 1) * LANE * Math.min(row.lane === 1 ? 1.05 : 2.05, Math.max(-0.35, gap / (row.pace ?? 10)));

export class Track {
  rows: Row[] = []; coins: Coin[] = [];
  private next = 45; private index = 0; private last: RowKind = 'rocks'; private prevAt = 8;
  constructor(readonly seed = 7, readonly phase: PhaseId = 'laguna') {}

  private kind(i: number, trial: number, h: (n: number) => number): RowKind {
    if (trial >= 0) { const t = TRIALS[this.phase].rows; return t[trial % t.length]; }
    if (i % 5 === 3) return 'portal'; if (this.last === 'ramp') return 'rocks'; // time to land
    const pool = MIX[this.phase].filter(([k, , from]) => i >= from && (k === 'rocks' || k !== this.last)); let r = h(1) * pool.reduce((s, [, w]) => s + w, 0);
    for (const [k, w] of pool) if ((r -= w) < 0) return k; return 'rocks';
  }
  update(position: number, vSpeed: number, factor: number, lookahead: number): void {
    while (this.rows.length && this.rows[0].at < position - 30) this.rows.shift();
    this.coins = this.coins.filter((c) => c.at > position - 8 && (c.gone ?? 0) < 0.25);
    while (this.next < position + lookahead) {
      const i = this.index++, h = (n: number): number => hash(this.seed, i, n), slot = i >= FIRST ? i % CYCLE - FIRST : -1, trial = slot >= 0 && slot < TRIAL ? slot : -1, kind = this.kind(i, trial, h), blocked: Row['blocked'] = [false, false, false]; let lane = Math.floor(h(2) * 3);
      if (kind === 'mover' && trial > 0) lane = (this.rows[this.rows.length - 1].lane + 1 + Math.floor(h(2) * 2)) % 3;
      if (kind === 'reef' || kind === 'low') blocked.fill(true); if (kind === 'rocks' || kind === 'mover' || kind === 'fall') blocked[lane] = true;
      if ((kind === 'rocks' && i > 10 && h(4) > 0.6) || (kind === 'fall' && i > 14 && h(4) > 0.45)) blocked[(lane + 1) % 3] = true;
      const row: Row = { index: i, at: this.next, kind, blocked, lane, done: false }; if (trial >= 0) row.trial = trial;
      if (kind === 'mover') { row.dir = lane === 0 ? 1 : lane === 2 ? -1 : h(7) < 0.5 ? -1 : 1; row.pace = Math.max(5, vSpeed * 0.8); }
      this.rows.push(row); this.trail(row, vSpeed, h); this.last = kind; this.prevAt = row.at;
      this.next += Math.max(MIN_GAP, vSpeed * gapSeconds(factor) * (0.9 + 0.35 * h(3)));
    }
  }
  /** Drops draw the way through: an arc over what must be jumped, a low line under what must be slid, a straight one on a free lane. */
  private trail(row: Row, v: number, h: (n: number) => number): void {
    const { kind, at } = row, air = Math.max(v, 4.5), power = row.index % 9 === 7 ? (['ima', 'escudo', 'dobro'] as const)[Math.floor(h(9) * 3)] : undefined; if (h(5) > (kind === 'ramp' || power ? 1 : 0.68)) return;
    const free = [0, 1, 2].filter((l) => !row.blocked[l]), lane = kind === 'portal' || kind === 'ramp' ? row.lane : free.length ? free[Math.floor(h(6) * free.length)] : Math.floor(h(6) * 3), x = (lane - 1) * LANE, list: Coin[] = [];
    if (kind === 'ramp') for (const t of [0.14, 0.34, 0.54, 0.74, 0.94, 1.14, 1.32]) list.push({ at: at + t * air, x, y: 0.9 + RAMP_V * t - (GRAVITY / 2) * t * t });
    else if (kind === 'reef') for (let j = 0; j < 5; j++) { const t = (j - 2) * 0.13; list.push({ at: at + t * air, x, y: 0.85 + JUMP_V ** 2 / (2 * GRAVITY) - (GRAVITY / 2) * t * t }); }
    else { const step = Math.max(1.5, v * 0.085), under = kind === 'low'; for (let j = 0; j < 6; j++) list.push({ at: under ? at + (j - 2.5) * step : at - (5 - j) * step - Math.max(2.5, v * 0.22), x, y: under ? 0.45 : 0.75 }); }
    if (power) list[kind === 'ramp' || kind === 'reef' ? 2 : 5].power = power; this.coins.push(...list.filter((c) => c.at > this.prevAt + 3));
  }
}
