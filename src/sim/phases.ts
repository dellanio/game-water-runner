import { KMH, MILESTONES, type Milestone } from './milestones.ts';

export type PhaseId = 'laguna' | 'amazonia' | 'sao-francisco';
export interface Phase { id: PhaseId; name: string; place: string; /** Milestone that opens it. */ unlock: string | null; unlockHint: string; milestones: readonly Milestone[] }

/** Each phase swaps the animal milestone for its own; the rest of the road to Mach 1 is shared. */
const withAnimal = (m: Milestone): readonly Milestone[] => MILESTONES.map((x) => (x.id === 'cheetah' ? m : x));
export const PHASES: readonly Phase[] = [
  { id: 'laguna', name: 'Laguna', place: 'Serra ao amanhecer', unlock: null, unlockHint: '', milestones: MILESTONES },
  { id: 'amazonia', name: 'Rio Amazonas', place: 'Floresta alagada', unlock: 'cheetah', unlockHint: '110 km/h', milestones: withAnimal({ id: 'onca', name: 'Onça-pintada', speed: 80 * KMH, rival: 'onca', toast: 'A dona da mata ficou para trás' }) },
  { id: 'sao-francisco', name: 'Rio São Francisco', place: 'Cânion da Bahia', unlock: 'racer', unlockHint: '250 km/h', milestones: withAnimal({ id: 'carcara', name: 'Carcará', speed: 70 * KMH, rival: 'carcara', toast: 'Pegou, matou, comeu poeira' }) },
];
export const phaseOf = (id: PhaseId): Phase => PHASES.find((p) => p.id === id)!;
export const isPhase = (s: unknown): s is PhaseId => PHASES.some((p) => p.id === s);
