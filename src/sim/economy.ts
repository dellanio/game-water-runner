export type UpgradeId = 'stride' | 'burst' | 'hydro' | 'resonance';
export interface Upgrade { id: UpgradeId; name: string; desc: string; base: number; growth: number }

export const UPGRADES: readonly Upgrade[] = [
  { id: 'stride', name: 'Passada', desc: '+12% velocidade máxima', base: 3, growth: 1.26 },
  { id: 'burst', name: 'Explosão', desc: '+15% aceleração', base: 25, growth: 1.35 },
  { id: 'hydro', name: 'Hidrodinâmica', desc: '+20% gotas', base: 40, growth: 1.6 },
  { id: 'resonance', name: 'Ressonância', desc: '+10% bônus de portais', base: 60, growth: 1.5 },
];

export type Levels = Record<UpgradeId, number>;
export const zeroLevels = (): Levels => ({ stride: 0, burst: 0, hydro: 0, resonance: 0 });

const byId = Object.fromEntries(UPGRADES.map((u) => [u.id, u])) as Record<UpgradeId, Upgrade>;
export const cost = (id: UpgradeId, level: number): number => Math.ceil(byId[id].base * byId[id].growth ** level);
export const topSpeed = (l: Levels): number => 1.4 * 1.12 ** l.stride;
/** Seconds to close ~63% of the gap to top speed. */
export const accelTime = (l: Levels): number => 5 / 1.15 ** Math.min(l.burst, 16);
export const dropRate = (l: Levels, echoes: number): number => 1.2 ** l.hydro * (1 + 0.25 * echoes);
/** A portal is worth this many seconds of current income. */
export const portalSeconds = (l: Levels): number => 4 * (1 + 0.1 * l.resonance);
export const comboMultiplier = (combo: number): number => 1 + Math.min(combo, 10) * 0.1;
export const echoesFor = (runDistance: number): number => 1 + Math.floor(Math.sqrt(runDistance / 50_000));
