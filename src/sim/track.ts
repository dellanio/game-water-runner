import type { PhaseId } from './phases.ts';
import { hash } from './rng.ts';

/** Obstacles stand in five slots, 3.4 m apart. The runner has no slots: she goes anywhere between the two edges. */
export const SLOT = 3.4, SLOTS = 5, EDGE = 7.4;
export const slotX = (i: number): number => (i - (SLOTS - 1) / 2) * SLOT;
/** rocks: go around. reef: jump. low: slide under. mover: crosses the river and stops whoever stands where it arrives. ramp: launches. fall: a boulder drops on a marked spot. */
export type RowKind = 'rocks' | 'reef' | 'portal' | 'low' | 'mover' | 'ramp' | 'fall';
export type PowerId = 'ima' | 'escudo' | 'dobro';
/** `at` is in visual metres (see visualSpeed). blocked[i] is slot i, lane the slot of a portal or ramp, or the free one the drops lead to; broken rows were smashed through. */
export interface Row {
  index: number; at: number; kind: RowKind; blocked: boolean[]; lane: number; done: boolean; broken?: boolean;
  /** Movers: side they come from, and metres of track per slot of drift. */ dir?: -1 | 1; pace?: number;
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
  laguna: { name: 'Corredeira de toras', hint: 'Toras atravessando o rio. Passe limpo e leve o bônus', rows: ['mover'] },
  amazonia: { name: 'Túnel de cipós', hint: 'Pule, deslize, pule. Passe limpo e leve o bônus', rows: ['reef', 'low'] },
  'sao-francisco': { name: 'Chuva de pedras', hint: 'Fuja dos alvos na água. Passe limpo e leve o bônus', rows: ['fall'] },
};
/** Where the mover aimed at slot `i` is, `gap` metres before the runner reaches it: it arrives exactly on time. */
export const moverX = (row: Row, i: number, gap: number): number => Math.max(-10.4, Math.min(10.4, slotX(i) + (row.dir ?? 1) * SLOT * Math.min(2.05, Math.max(-0.35, gap / (row.pace ?? 10)))));
/** Half the width a body needs to miss an obstacle, by kind; neighbours close the gap between them. */
const REACH = 1.45, MOVER = 1.85;
/** Metres between the runner and the nearest obstacle of a row: negative means contact. */
export function clearance(row: Pick<Row, 'blocked' | 'kind'>, x: number): number {
  let d = Infinity; row.blocked.forEach((b, i) => { if (!b) return; const o = x - slotX(i), joined = row.blocked[i + (o > 0 ? 1 : -1)]; d = Math.min(d, Math.abs(o) - (joined ? SLOT / 2 + 0.01 : row.kind === 'mover' ? MOVER : REACH)); }); return d;
}

export class Track {
  rows: Row[] = []; coins: Coin[] = [];
  private next = 45; private index = 0; private last: RowKind = 'rocks'; private prevAt = 8; /** The slot where the way through ran last. */ private safe = 2;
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
      const i = this.index++, h = (n: number): number => hash(this.seed, i, n), turn = i >= FIRST ? i % CYCLE - FIRST : -1, trial = turn >= 0 && turn < TRIAL ? turn : -1, kind = this.kind(i, trial, h), from = this.safe, dodge = kind === 'rocks' || kind === 'mover' || kind === 'fall', blocked: boolean[] = Array(SLOTS).fill(kind === 'reef' || kind === 'low');
      // the way through wanders from bank to bank, never further than two slots per row, so it is always one long curve
      const ways = [-2, -1, 1, 2, ...(dodge ? [] : [0])].map((d) => from + d).filter((l) => l >= 0 && l < SLOTS), dir = from === 2 ? (h(7) < 0.5 ? -1 : 1) : from < 2 ? 1 : -1; let lane = ways[Math.floor(h(2) * ways.length)];
      if (kind === 'mover') { blocked[from] = true; if (i > 14 && h(4) > 0.35 && from + 2 * dir >= 0 && from + 2 * dir < SLOTS) blocked[from + 2 * dir] = true; if (blocked[lane]) lane = from + (from > 0 && h(8) < 0.5 || from === SLOTS - 1 ? -1 : 1); }
      else if (dodge) { // stand where she comes from, then close more of the river as the run goes on
        blocked[from] = i < 3 || h(8) < 0.85; let more = (kind === 'fall' ? 1 : i < 6 ? 1 : 2) + (i > 14 && h(4) > 0.5 ? 1 : 0) + (blocked[from] ? 0 : 1); for (let n = 0; n < 12 && more > 0; n++) { const l = Math.floor(h(20 + n) * SLOTS); if (l !== lane && !blocked[l]) { blocked[l] = true; more--; } }
      }
      const row: Row = { index: i, at: this.next, kind, blocked, lane, done: false }; if (trial >= 0) row.trial = trial;
      if (kind === 'mover') { row.dir = dir; row.pace = Math.max(5, vSpeed * 0.8); }
      this.rows.push(row); this.trail(row, from, vSpeed, h); this.last = kind; this.prevAt = row.at; this.safe = lane;
      this.next += Math.max(MIN_GAP, vSpeed * gapSeconds(factor) * (0.9 + 0.35 * h(3)));
    }
  }
  /** Drops draw the way through: an arc over what must be jumped, a low line under what must be slid, and between obstacles the curve that carves from one opening to the next. */
  private trail(row: Row, from: number, v: number, h: (n: number) => number): void {
    const { kind, at } = row, air = Math.max(v, 4.5), power = row.index % 9 === 7 ? (['ima', 'escudo', 'dobro'] as const)[Math.floor(h(9) * 3)] : undefined; if (h(5) > (kind === 'ramp' || power ? 1 : 0.72)) return;
    const x = slotX(row.lane), list: Coin[] = [];
    if (kind === 'ramp') for (const t of [0.14, 0.34, 0.54, 0.74, 0.94, 1.14, 1.32]) list.push({ at: at + t * air, x, y: 0.9 + RAMP_V * t - (GRAVITY / 2) * t * t });
    else if (kind === 'reef') for (let j = 0; j < 5; j++) { const t = (j - 2) * 0.13; list.push({ at: at + t * air, x, y: 0.85 + JUMP_V ** 2 / (2 * GRAVITY) - (GRAVITY / 2) * t * t }); }
    else if (kind === 'low') { const step = Math.max(1.5, v * 0.085); for (let j = 0; j < 6; j++) list.push({ at: at + (j - 2.5) * step, x, y: 0.45 }); }
    else { const step = Math.max(1.6, v * 0.1), end = at - Math.max(2.5, v * 0.2), bend = Math.min(7 * step, end - this.prevAt - 3), x0 = slotX(from); for (let j = 0; j < 7; j++) { const t = Math.max(0, 1 - ((6 - j) * step) / bend), u = t * t * (3 - 2 * t); list.push({ at: end - (6 - j) * step, x: x0 + (x - x0) * u, y: 0.75 }); } }
    if (power) list[kind === 'ramp' || kind === 'reef' ? 2 : list.length - 1].power = power; this.coins.push(...list.filter((c) => c.at > this.prevAt + 3));
  }
}
