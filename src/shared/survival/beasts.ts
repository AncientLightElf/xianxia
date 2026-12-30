import { CREATURES, type CreatureId } from '../layout';
import type { Biome } from '../islands';
import type { Drop } from './nodes';

/** Animals that roam the land. Lair guardians are the creatures of the world layout. */
export type WildId = 'crane' | 'deer' | 'horse' | 'wolf' | 'frostWolf';
export interface WildKind {
  name: string;
  health: number; damage: number;
  /** Level at the valley; the land adds more with distance. */
  level: number;
  walk: number; run: number;
  temper: 'shy' | 'calm' | 'hostile';
  /** How close the player may come before it reacts. */
  sense: number;
  herd: readonly [min: number, max: number];
  scale: number;
  drops: readonly Drop[];
  tames?: MountId;
}
const d = (id: string, min: number, max = min, chance?: number): Drop => ({ id, min, max, ...(chance !== undefined && { chance }) });

export const WILD: Record<WildId, WildKind> = {
  crane: { name: 'Marsh Crane', health: 8, damage: 0, level: 1, walk: 0.7, run: 4.2, temper: 'shy', sense: 5, herd: [2, 4], scale: 0.62, drops: [d('feather', 2, 5), d('rawMeat', 1), d('bone', 1, 1, 0.5)] },
  deer: { name: 'Sacred Deer', health: 34, damage: 0, level: 2, walk: 1.1, run: 7.4, temper: 'shy', sense: 11, herd: [2, 4], scale: 0.56, drops: [d('hide', 2, 3), d('rawMeat', 2, 4), d('bone', 1, 2), d('antler', 1, 1, 0.4), d('essence', 1, 1, 0.12)], tames: 'stag' },
  horse: { name: 'Wild Horse', health: 60, damage: 0, level: 3, walk: 1.3, run: 8.5, temper: 'calm', sense: 4.5, herd: [2, 3], scale: 1, drops: [d('hide', 2, 4), d('rawMeat', 3, 5)], tames: 'horse' },
  wolf: { name: 'Grey Wolf', health: 46, damage: 7, level: 3, walk: 1.2, run: 6.2, temper: 'hostile', sense: 15, herd: [1, 3], scale: 0.55, drops: [d('hide', 1, 3), d('rawMeat', 1, 3), d('bone', 1, 2), d('wolfFang', 1, 2, 0.6)] },
  frostWolf: { name: 'Frost Wolf', health: 120, damage: 13, level: 14, walk: 1.3, run: 6.8, temper: 'hostile', sense: 18, herd: [1, 3], scale: 0.7, drops: [d('frostFur', 1, 3), d('rawMeat', 1, 3), d('wolfFang', 1, 2), d('northernIce', 1, 2, 0.5), d('beastCore', 1, 1, 0.2)], tames: 'wolf' },
};
export const HABITAT: Record<Biome, readonly (readonly [WildId, number])[]> = {
  meadow: [['deer', 4], ['crane', 3], ['horse', 2], ['wolf', 2]], blossom: [['deer', 4], ['crane', 4], ['horse', 2]], autumn: [['deer', 4], ['wolf', 3], ['horse', 1]],
  tropic: [['crane', 4], ['deer', 3], ['wolf', 1]], snow: [['frostWolf', 5], ['deer', 1]], desert: [['horse', 3], ['wolf', 2]], ash: [['wolf', 2]],
};

export type MountId = 'horse' | 'stag' | 'wolf' | 'lizard' | 'lion' | 'skyBeast' | 'crane' | 'roc' | 'wraith' | 'thunder' | 'celestial' | 'tortoise';
export type MountClass = 'ground' | 'flying' | 'aquatic';
export interface MountKind {
  name: string; class: MountClass;
  /** Character level needed to tame and ride it. */
  level: number;
  rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'divine';
  health: number; stamina: number;
  speed: number; sprint: number;
  /** Extra kilograms carried while it is out. */
  carry: number;
  ability: string;
  /** Feed value that wins it over. */
  trust: number;
}
export const MOUNTS: Record<MountId, MountKind> = {
  horse: { name: 'Spirit Horse', class: 'ground', level: 1, rarity: 'common', health: 160, stamina: 120, speed: 10, sprint: 14, carry: 60, ability: 'Tireless on roads', trust: 40 },
  stag: { name: 'Sacred Stag', class: 'ground', level: 6, rarity: 'uncommon', health: 180, stamina: 130, speed: 10.5, sprint: 14.5, carry: 50, ability: 'Finds herbs: gathering yields more', trust: 60 },
  wolf: { name: 'Frost Wolf King', class: 'ground', level: 15, rarity: 'rare', health: 260, stamina: 150, speed: 11, sprint: 15.5, carry: 50, ability: 'Shields its rider from cold', trust: 90 },
  lizard: { name: 'Giant Jade Lizard', class: 'ground', level: 24, rarity: 'rare', health: 420, stamina: 140, speed: 10, sprint: 13.5, carry: 160, ability: 'Carries the heaviest loads', trust: 110 },
  lion: { name: 'Celestial Winged Lion', class: 'flying', level: 30, rarity: 'epic', health: 420, stamina: 170, speed: 11, sprint: 15, carry: 70, ability: 'Rides and flies', trust: 140 },
  skyBeast: { name: 'Heavenly Qilin', class: 'ground', level: 36, rarity: 'legendary', health: 500, stamina: 200, speed: 12, sprint: 17, carry: 90, ability: 'Its presence gathers qi', trust: 160 },
  crane: { name: 'Spirit Crane', class: 'flying', level: 20, rarity: 'rare', health: 200, stamina: 150, speed: 9, sprint: 12, carry: 20, ability: 'Light and enduring in the air', trust: 90 },
  roc: { name: 'Void Roc', class: 'flying', level: 45, rarity: 'legendary', health: 620, stamina: 220, speed: 9, sprint: 12, carry: 120, ability: 'Climbs without effort', trust: 200 },
  wraith: { name: 'Wraith Dragon', class: 'flying', level: 42, rarity: 'epic', health: 560, stamina: 200, speed: 9, sprint: 12, carry: 80, ability: 'Rides the night wind', trust: 180 },
  thunder: { name: 'Thunder Dragon', class: 'flying', level: 60, rarity: 'divine', health: 1200, stamina: 300, speed: 9, sprint: 12, carry: 150, ability: 'Outruns the storm', trust: 320 },
  celestial: { name: 'Celestial Dragon', class: 'flying', level: 58, rarity: 'divine', health: 1200, stamina: 300, speed: 9, sprint: 12, carry: 150, ability: 'Untouched by fire', trust: 320 },
  tortoise: { name: 'Ancient Guardian Tortoise', class: 'aquatic', level: 18, rarity: 'epic', health: 900, stamina: 260, speed: 13, sprint: 15, carry: 220, ability: 'Swims any sea', trust: 120 },
};
/** Airspeed of a flying mount, before its level. */
export const airSpeedOf = (id: MountId): number => (id === 'thunder' || id === 'celestial' ? 30 : id === 'crane' ? 19 : 22);

export interface Mount { kind: MountId; level: number; xp: number; loyalty: number; health: number; stamina: number; hunger: number }
export const newMount = (kind: MountId): Mount => ({ kind, level: 1, xp: 0, loyalty: 30, health: MOUNTS[kind].health, stamina: MOUNTS[kind].stamina, hunger: 0 });
export const mountXpFor = (level: number): number => 60 * level ** 1.5;
export const MAX_MOUNT_LEVEL = 30;
export const mountPace = (m: Mount): number => (1 + 0.008 * (m.level - 1)) * (m.hunger > 90 ? 0.7 : 1) * (0.9 + 0.1 * (m.loyalty / 100));
export function trainMount(m: Mount, xp: number): boolean {
  m.xp += xp;
  let grown = false;
  while (m.level < MAX_MOUNT_LEVEL && m.xp >= mountXpFor(m.level)) {
    m.xp -= mountXpFor(m.level);
    m.level++;
    grown = true;
  }
  return grown;
}

const DRAGON = [d('dragonScale', 3, 6), d('dragonHorn', 1, 2), d('dragonEssence', 1, 2), d('dragonCore', 1, 1, 0.5), d('heavenlyEssence', 1, 2)];
const STONE = [d('rock', 8, 16), d('crystalOre', 2, 5), d('spiritStone', 2, 4), d('beastCore', 1)];
const CELESTIAL = [d('essence', 3, 6), d('ancientJade', 2, 4), d('spiritCrystal', 1, 3), d('heavenlyEssence', 1, 1, 0.6)];

/** What the guardians of the realms leave behind, and which of them will carry a rider instead. */
export const GUARDIANS: Record<CreatureId, { drops: readonly Drop[]; tames?: MountId }> = {
  frostPup: { drops: [d('hide', 1, 2), d('rawMeat', 1, 2), d('frostFur', 1, 1, 0.5)] },
  spiritCrane: { drops: [d('feather', 6, 12), d('rawMeat', 1, 2), d('essence', 1, 2)], tames: 'crane' },
  flameLizard: { drops: [d('hide', 2, 4), d('rawMeat', 2, 3), d('fireCrystal', 1, 1, 0.6)] },
  talismanGolem: { drops: [d('rock', 6, 12), d('ironOre', 3, 6), d('crystalOre', 1, 2), d('spiritStone', 1, 3)] },
  valleySpirit: { drops: [d('leather', 3, 5), d('rawMeat', 3, 5), d('antler', 1, 2), d('essence', 2, 4)], tames: 'stag' },
  steleTortoise: { drops: [d('shellPlate', 1, 3), d('northernIce', 2, 4), d('essence', 2, 5), d('ancientJade', 1, 2)], tames: 'tortoise' },
  cloudLion: { drops: [d('leather', 4, 6), d('feather', 8, 14), d('beastCore', 1, 2), d('essence', 2, 4)], tames: 'lion' },
  jadeMonitor: { drops: [d('leather', 5, 8), d('ancientJade', 2, 4), d('beastCore', 1, 2)], tames: 'lizard' },
  rootFiend: { drops: [d('spiritWood', 6, 12), d('essence', 2, 4), d('herb', 4, 8)] },
  frostWolf: { drops: [d('frostFur', 3, 6), d('northernIce', 2, 5), d('wolfFang', 2, 4), d('beastCore', 1, 2)], tames: 'wolf' },
  mountainApe: { drops: [d('leather', 5, 8), d('bone', 4, 8), d('beastCore', 1, 3)] },
  oathGuardian: { drops: STONE }, skyBeast: { drops: CELESTIAL, tames: 'skyBeast' },
  lavaGolem: { drops: [d('obsidianOre', 4, 8), d('fireCrystal', 2, 4), d('orichalcumOre', 2, 5), d('beastCore', 1, 2)] },
  kilnTitan: { drops: [d('obsidianOre', 4, 8), d('orichalcumOre', 3, 6), d('fireCrystal', 2, 5)] },
  tombKing: { drops: [d('boneShard', 4, 8), d('goldOre', 6, 12), d('ancientJade', 2, 5)] },
  furnaceWarden: { drops: [d('orichalcumOre', 4, 9), d('fireCrystal', 3, 6), d('beastCore', 2, 3)] },
  crimsonConstruct: { drops: [...STONE, d('orichalcumOre', 2, 5)] },
  voidRoc: { drops: [d('feather', 12, 24), d('phoenixFeather', 1, 2), d('fireCrystal', 2, 4), d('phoenixEssence', 1, 1, 0.5)], tames: 'roc' },
  briarMatriarch: { drops: [d('spiritWood', 10, 18), d('essence', 4, 8), d('heavenlyEssence', 1, 1, 0.7)] },
  celestialArbiter: { drops: [...CELESTIAL, d('divineCrystal', 1, 2)] },
  flameDragon: { drops: [...DRAGON, d('fireCrystal', 3, 6)], tames: 'celestial' }, stormDragon: { drops: DRAGON, tames: 'thunder' },
  thunderSaint: { drops: [...CELESTIAL, d('dragonEssence', 1, 2), d('divineCrystal', 1, 3)] },
};

export const guardianHealth = (id: CreatureId): number => Math.round(60 + CREATURES[id].level ** 1.75 * 5.5);
export const guardianDamage = (id: CreatureId): number => Math.round(5 + CREATURES[id].level * 1.7);
export const killXp = (level: number): number => 6 + level ** 1.45 * 2.2;
/** Growth of roaming animals away from the valley. */
export const wildScale = (base: number, level: number): number => base * (1 + 0.11 * Math.max(0, level - 1));
