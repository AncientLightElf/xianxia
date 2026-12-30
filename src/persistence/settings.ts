import type { QualityMode } from '../core/Quality';
import type { Language } from '../ui/i18n';
import type { TimeOfDay } from '../world/atmosphere';

export interface Settings { quality: QualityMode; fpsCap: 30 | 60; sensitivity: number; language: Language; autoFollow: boolean; time: TimeOfDay; sound: number }

const KEY = 'immortal-realms/settings';

export function loadSettings(): Settings {
  const defaults: Settings = { quality: 'auto', fpsCap: 60, sensitivity: 1, language: /^(id|ms)/i.test(navigator.language) ? 'id' : 'en', autoFollow: true, time: 'day', sound: 0.7 };
  try {
    return { ...defaults, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>) };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable; settings last for this session only.
  }
}
