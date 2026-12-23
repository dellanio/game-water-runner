import { hash } from './rng.ts';

export const LANE = 3.4;
export const LANES = [-1, 0, 1] as const;
export type RowKind = 'rocks' | 'reef' | 'portal';
/** `at` is in visual metres (see visualSpeed). blocked[i] is lane i-1; broken rows were smashed through. */
export interface Row { index: number; at: number; kind: RowKind; blocked: [boolean, boolean, boolean]; lane: number; done: boolean; broken?: boolean }

const MIN_GAP = 20;
/** Obstacle spacing is defined in seconds, so reaction time never shrinks with speed. */
export const gapSeconds = (factor: number): number => 2.3 - 0.55 * Math.min(1, factor);

export class Track {
  rows: Row[] = [];
  private next = 45;
  private index = 0;
  constructor(readonly seed = 7) {}

  update(position: number, vSpeed: number, factor: number, lookahead: number): void {
    while (this.rows.length && this.rows[0].at < position - 30) this.rows.shift();
    while (this.next < position + lookahead) {
      const i = this.index++, r = hash(this.seed, i, 1), lane = Math.floor(hash(this.seed, i, 2) * 3);
      const kind: RowKind = i % 5 === 3 ? 'portal' : r < 0.28 && i > 6 ? 'reef' : 'rocks';
      const blocked: Row['blocked'] = [false, false, false];
      if (kind === 'reef') blocked.fill(true);
      if (kind === 'rocks') { blocked[lane] = true; if (i > 10 && r > 0.62) blocked[(lane + 1) % 3] = true; }
      this.rows.push({ index: i, at: this.next, kind, blocked, lane, done: false });
      this.next += Math.max(MIN_GAP, vSpeed * gapSeconds(factor) * (0.9 + 0.35 * hash(this.seed, i, 3)));
    }
  }
}
