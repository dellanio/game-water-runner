/** One goal at a time, always within reach of the next minute of running. The list repeats with higher targets. */
export type MissionKind = 'coin' | 'portal' | 'slide' | 'jump' | 'ramp' | 'clean' | 'near' | 'trial';
export interface Mission { kind: MissionKind; goal: number; text: string; /** Seconds of current income. */ reward: number }

const s = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const LIST: readonly [MissionKind, number, number, (n: number) => string][] = [
  ['coin', 15, 10, (n) => `Pegue ${n} gotas douradas`], ['jump', 2, 1, (n) => `Pule ${s(n, 'barreira', 'barreiras')}`], ['portal', 3, 1, (n) => `Atravesse ${s(n, 'portal', 'portais')}`], ['ramp', 1, 1, (n) => `Decole de ${s(n, 'rampa', 'rampas')}`],
  ['clean', 12, 6, (n) => `Passe ${n} obstáculos sem bater`], ['slide', 2, 1, (n) => `Deslize por baixo ${s(n, 'vez', 'vezes')}`], ['near', 2, 1, (n) => `Desvie por um triz ${s(n, 'vez', 'vezes')}`], ['trial', 1, 0, () => 'Vença o desafio do rio sem bater'],
];
export function missionAt(n: number): Mission { const [kind, base, more, text] = LIST[n % LIST.length], tier = Math.min(6, Math.floor(n / LIST.length)), goal = base + more * tier; return { kind, goal, text: text(goal), reward: 8 + tier * 2 }; }
