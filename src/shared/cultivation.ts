import { clamp } from './math';

/** Great realms of cultivation, nine stages each. */
export const REALMS = ['mortal', 'qiCondensation', 'foundation', 'goldenCore', 'nascentSoul', 'spiritSevering', 'ascension', 'immortal'] as const;
export type Realm = (typeof REALMS)[number];
const STAGES = 9;
const MAX_LEVEL = REALMS.length * STAGES;

/** Total qi required to stand at a level; each step costs a little more than the last. */
export const qiForLevel = (level: number): number => 30 * (level - 1) ** 1.7;

export interface Cultivation { level: number; realm: Realm; stage: number; /** Progress to the next level, 0..1. */ progress: number }

export function cultivationOf(qi: number): Cultivation {
  const level = clamp(Math.floor((Math.max(0, qi) / 30) ** (1 / 1.7) + 1 + 1e-9), 1, MAX_LEVEL);
  const [from, to] = [qiForLevel(level), qiForLevel(level + 1)];
  return { level, realm: REALMS[Math.floor((level - 1) / STAGES)]!, stage: ((level - 1) % STAGES) + 1, progress: clamp((qi - from) / (to - from), 0, 1) };
}

/** Multiplier on flight speed and endurance. */
export const powerOf = (qi: number): number => 1 + 0.012 * (cultivationOf(qi).level - 1);

export const QI_PER_LANDMARK = 25;
