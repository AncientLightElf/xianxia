import type { CharacterState } from '../shared/motor';

export const SAVE_VERSION = 1;

/** Durable character data. The same record is what a server database would hold. */
export interface CharacterRecord {
  version: number;
  name: string;
  state: Pick<CharacterState, 'x' | 'y' | 'z' | 'yaw' | 'health' | 'stamina'>;
  discovered: string[];
  savedAt: number;
}

/** Swap this implementation for a server-backed one when persistence moves online. */
export interface CharacterStore {
  load(): Promise<CharacterRecord | null>;
  save(record: CharacterRecord): Promise<void>;
}

const KEY = 'immortal-realms/character';

const isRecord = (v: unknown): v is CharacterRecord => {
  const r = v as CharacterRecord | null;
  return !!r && r.version === SAVE_VERSION && typeof r.name === 'string' && Array.isArray(r.discovered)
    && !!r.state && ([r.state.x, r.state.y, r.state.z, r.state.yaw, r.state.health, r.state.stamina]).every(Number.isFinite);
};

export class LocalCharacterStore implements CharacterStore {
  async load(): Promise<CharacterRecord | null> {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      return isRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  async save(record: CharacterRecord): Promise<void> {
    try {
      localStorage.setItem(KEY, JSON.stringify(record));
    } catch {
      // Private browsing or a full quota: the session simply stays unsaved.
    }
  }
}
