/** Deterministic hash of integers to [0,1). Same seed, same world. */
export function hash(...n: number[]): number {
  let h = 0x811c9dc5;
  for (const v of n) { h = Math.imul(h ^ (v | 0), 0x01000193); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); }
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
