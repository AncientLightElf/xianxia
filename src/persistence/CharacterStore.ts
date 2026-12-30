import type { CharacterState } from '../shared/motor';
import type { SurvivalState } from '../shared/survival/state';

export const SAVE_VERSION = 1;
export const MAX_CHARACTERS = 3;
export const DEFAULT_BODY = 'wanglin';
export const NAME_LENGTH = { min: 2, max: 14 } as const;

/** Durable character data. The same record is what a server database would hold. */
export interface CharacterRecord {
  version: number;
  id: string;
  name: string;
  /** Which of the playable bodies this character wears. */
  body: string;
  /** Null until the character first enters the world. */
  state: Pick<CharacterState, 'x' | 'y' | 'z' | 'yaw' | 'health' | 'stamina' | 'qi' | 'stance'> & { spirit?: number } | null;
  discovered: string[];
  /** Bag, equipment, buildings and mounts. Absent on characters from before the survival age; checked by `parseSurvival`. */
  survival?: SurvivalState;
  savedAt: number;
}

export interface Roster { characters: CharacterRecord[]; selected: string }

/** Swap this implementation for a server-backed one when persistence moves online. */
export interface CharacterStore {
  load(): Promise<Roster>;
  save(roster: Roster): Promise<void>;
}

const KEY = 'immortal-realms/roster';
/** Single-character save of the first release. */
const LEGACY_KEY = 'immortal-realms/character';

export function createRecord(name: string, body: string): CharacterRecord {
  return { version: SAVE_VERSION, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, body, state: null, discovered: [], savedAt: 0 };
}

/** Accepts anything found in storage and returns a complete record, or null when it cannot be trusted. */
export function parseRecord(value: unknown): CharacterRecord | null {
  const r = value as Partial<CharacterRecord> | null;
  if (!r || typeof r !== 'object' || r.version !== SAVE_VERSION || typeof r.name !== 'string' || !Array.isArray(r.discovered)) return null;
  const s = r.state ?? null;
  if (s && ![s.x, s.y, s.z, s.yaw, s.health, s.stamina].every(Number.isFinite)) return null;
  return {
    ...createRecord(r.name.slice(0, NAME_LENGTH.max), typeof r.body === 'string' ? r.body : DEFAULT_BODY),
    ...(typeof r.id === 'string' && { id: r.id }),
    state: s && { x: s.x, y: s.y, z: s.z, yaw: s.yaw, health: s.health, stamina: s.stamina, qi: Number.isFinite(s.qi) ? Math.max(0, s.qi) : 0, stance: s.stance === 'flying' ? 'flying' : 'foot', ...(Number.isFinite(s.spirit) && { spirit: s.spirit! }) },
    discovered: r.discovered.filter((d) => typeof d === 'string'),
    ...(r.survival && typeof r.survival === 'object' && { survival: r.survival }),
    savedAt: Number(r.savedAt) || 0,
  };
}

export class LocalCharacterStore implements CharacterStore {
  async load(): Promise<Roster> {
    const stored = read(KEY) as Partial<Roster> | null;
    const raw = Array.isArray(stored?.characters) ? stored.characters : [read(LEGACY_KEY)];
    const characters = raw.map(parseRecord).filter((r) => r !== null).slice(0, MAX_CHARACTERS);
    if (characters.length === 0) characters.push(createRecord('Wang Lin', DEFAULT_BODY));
    const selected = characters.find((c) => c.id === stored?.selected) ?? characters[0]!;
    return { characters, selected: selected.id };
  }

  async save(roster: Roster): Promise<void> {
    try {
      localStorage.setItem(KEY, JSON.stringify(roster));
    } catch {
      // Private browsing or a full quota: the session simply stays unsaved.
    }
  }
}

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
