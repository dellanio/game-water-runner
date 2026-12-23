export const KMH = 1 / 3.6;
export const MACH1 = 343;
export const LIGHT = 299_792_458;

export type RivalKind = 'cheetah' | 'racer' | 'jet' | 'onca' | 'carcara';
export interface Milestone { id: string; name: string; speed: number; rival?: RivalKind; locked?: boolean; toast: string }

export const MILESTONES: readonly Milestone[] = [
  { id: 'run', name: 'Corrida', speed: 20 * KMH, toast: 'A água começa a sustentar você' },
  { id: 'cheetah', name: 'Guepardo', speed: 110 * KMH, rival: 'cheetah', toast: 'Você deixou o guepardo para trás' },
  { id: 'racer', name: 'Carro', speed: 250 * KMH, rival: 'racer', toast: 'Motor nenhum acompanha' },
  { id: 'jet', name: 'Caça a jato', speed: 900 * KMH, rival: 'jet', toast: 'Você passou por baixo do caça' },
  { id: 'mach1', name: 'Mach 1', speed: MACH1, toast: 'Barreira do som quebrada' },
  { id: 'mach5', name: 'Mach 5', speed: MACH1 * 5, locked: true, toast: '' },
  { id: 'orbit', name: 'Velocidade orbital', speed: 7900, locked: true, toast: '' },
  { id: 'light', name: 'Velocidade da luz', speed: LIGHT, locked: true, toast: '' },
];

/** The slice ends a little past Mach 1. */
export const SLICE_SPEED_CAP = MACH1 * 1.3;

/** On-screen speed: 1:1 up to 40 m/s, logarithmic beyond so obstacles stay readable. */
const KNEE = 40;
export const visualSpeed = (v: number): number => (v <= KNEE ? v : KNEE + KNEE * Math.log(v / KNEE));

/** 0 at walking pace, 1 at Mach 1. Drives every speed effect (log scale). */
export const speedFactor = (v: number): number => Math.min(1.15, Math.max(0, Math.log(Math.max(v, 1.4) / 1.4) / Math.log(MACH1 / 1.4)));

/** Sun angular speed in rad/s: accelerates with speed and freezes at light speed. */
export function sunRate(v: number): number {
  const beta = Math.min(1, v / LIGHT);
  return ((Math.PI * 2) / 900) * (1 + (v / 40) ** 0.7) * Math.sqrt(1 - beta * beta);
}
