import { clamp } from '../math';
import type { Abilities } from '../motor';
import { cultivationOf } from '../cultivation';
import { broken, countOf, type Slots, type Stack } from './inventory';
import { ARMOR_PIECES, EQUIP_SLOTS, FIST, itemOf, TIERS, type Attributes, type EquipSlot, type Gear } from './items';
import { airSpeedOf, mountPace, MOUNTS, type Mount } from './beasts';

export type Equipment = Record<EquipSlot, Stack | null>;
export const emptyEquipment = (): Equipment => Object.fromEntries(EQUIP_SLOTS.map((s) => [s, null])) as Equipment;
/** Each enhancement level adds this share to damage, power and protection. */
export const PLUS_BONUS = 0.1;
export const plusFactor = (s: Stack | null | undefined): number => 1 + PLUS_BONUS * (s?.plus ?? 0);

const NONE: Attributes = { defense: 0, spirit: 0, health: 0, stamina: 0, speed: 0, fire: 0, ice: 0, lightning: 0, gather: 0, carry: 0, slots: 0 };

export function attributesOf(equipment: Equipment): Attributes {
  const total = { ...NONE };
  for (const slot of EQUIP_SLOTS) {
    const s = equipment[slot];
    // Storage rings keep working when worn out; losing what they hold would be cruel.
    if (!s || (broken(s) && !itemOf(s.id).stats?.slots)) continue;
    for (const [key, value] of Object.entries(itemOf(s.id).stats ?? {}) as [keyof Attributes, number][]) total[key] += value * (key === 'slots' || key === 'speed' ? 1 : plusFactor(s));
  }
  const tier = setTier(equipment);
  if (tier !== null) total.defense += Math.round(TIERS[tier]!.armor * SET_BONUS);
  return total;
}

/** A complete set of one tier protects this much better than its pieces. */
export const SET_BONUS = 0.2;
export function setTier(equipment: Equipment): number | null {
  const tiers = ARMOR_PIECES.map(({ slot }) => {
    const s = equipment[slot];
    return s && !broken(s) && !s.id.startsWith('wooden') ? itemOf(s.id).tier ?? null : null;
  });
  return tiers.every((t) => t !== null && t === tiers[0]) ? tiers[0]! : null;
}

/** Diminishing protection: `half` defence halves the damage, and nothing exceeds `cap`. */
export const DEFENSE = { half: 220, perLevel: 9, cap: 0.8 } as const;
export const damageAfter = (raw: number, defense: number, attackerLevel: number, resist = 0): number =>
  Math.max(1, raw * (1 - Math.min(DEFENSE.cap, defense / (defense + DEFENSE.half + DEFENSE.perLevel * attackerLevel))) * (1 - clamp(resist / (resist + 60), 0, 0.7)));

export interface Hand { stack: Stack | null; gear: Gear; power: number }
/** What the character fights and works with: bare hands when nothing fitting is held, or when it broke. */
export function handOf(stack: Stack | null, level: number): Hand {
  const gear = stack && !broken(stack) && (itemOf(stack.id).level ?? 1) <= level ? itemOf(stack.id).gear : undefined;
  return gear ? { stack, gear, power: plusFactor(stack) } : { stack: null, gear: FIST, power: 1 };
}

export const carryLimit = (level: number, a: Attributes, mount: Mount | null): number => 90 + level * 2 + a.carry + (mount ? MOUNTS[mount.kind].carry : 0);
export const maxHealth = (level: number, a: Attributes): number => Math.round(100 + (level - 1) * 6 + a.health);
export const maxStamina = (level: number, a: Attributes): number => Math.round(100 + (level - 1) * 1.5 + a.stamina);
export const maxSpirit = (level: number, a: Attributes): number => Math.round(60 + level * 4 + a.spirit * 0.5);
/** Strength of the body itself, on top of the weapon. */
export const mightOf = (level: number): number => 1 + 0.018 * (level - 1);

export interface Situation { level: number; attributes: Attributes; hand: Hand; load: number; mount: Mount | null; flyer: Mount | null; swimmer: Mount | null; veteran: boolean; bow: boolean; shield: number; cold: boolean }

/** Sword flight opens with the Foundation realm and grows with each great realm after it. */
export const FLIGHT_REALMS = [
  { level: 19, speed: 16, boost: 1.2, ceiling: 130, drain: 1.5 }, { level: 28, speed: 18, boost: 1.3, ceiling: 260, drain: 1 },
  { level: 37, speed: 21, boost: 1.35, ceiling: 620, drain: 0.5 }, { level: 46, speed: 24, boost: 1.35, ceiling: 620, drain: 0.25 }, { level: 55, speed: 27, boost: 1.4, ceiling: 620, drain: 0 }, { level: 64, speed: 30, boost: 1.5, ceiling: 620, drain: 0 },
] as const;
export const FLIGHT_LEVEL = FLIGHT_REALMS[0].level;
export const DASH_LEVEL = 10;

export function abilitiesOf(s: Situation): Abilities {
  const { level, attributes: a, mount, flyer, swimmer } = s;
  const own = [...FLIGHT_REALMS].reverse().find((r) => r.level <= level) ?? (s.veteran ? FLIGHT_REALMS[1] : null);
  const pace = mount ? mountPace(mount) : 1;
  return {
    health: maxHealth(level, a), stamina: maxStamina(level, a), spirit: maxSpirit(level, a),
    pace: (1 + a.speed) * (s.load > 1 ? Math.max(0.35, 1.3 - s.load * 0.6) : 1), jump: level >= DASH_LEVEL || s.veteran ? 1.22 : 1,
    dash: level >= DASH_LEVEL || s.veteran, wave: level >= DASH_LEVEL || s.veteran,
    mount: mount && { speed: MOUNTS[mount.kind].speed * pace, sprint: MOUNTS[mount.kind].sprint * pace },
    flight: flyer ? { speed: airSpeedOf(flyer.kind) * mountPace(flyer), boost: 1.25, ceiling: 620, drain: 0 } : own && { speed: own.speed, boost: own.boost, ceiling: own.ceiling, drain: own.drain },
    swim: swimmer && { speed: MOUNTS[swimmer.kind].speed * mountPace(swimmer), sprint: MOUNTS[swimmer.kind].sprint * mountPace(swimmer) },
    swing: s.hand.gear.swing, bow: s.bow, block: s.shield > 0, chill: s.cold ? 1 : 0,
  };
}

export const levelOf = (qi: number): number => cultivationOf(qi).level;
/** Best arrows in the bag, strongest first. */
export const bestArrow = (bag: Slots): string | null => [...TIERS.keys()].reverse().map((t) => `${TIERS[t]!.id}Arrow`).find((id) => countOf(bag, id) > 0) ?? null;
