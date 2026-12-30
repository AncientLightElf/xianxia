import { Button, MAX_HEALTH, MAX_STAMINA, type CharacterState } from '../shared/motor';
import type { InputManager } from '../input/InputManager';
import type { Settings } from '../persistence/settings';
import { t, setLanguage, type TextKey } from './i18n';
import { ICONS } from './icons';

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`HUD element ${selector} is missing`);
  return el;
};

export interface HudHandlers {
  mapOpened(): void;
  settingsChanged(settings: Settings): void;
  togglePerf(show: boolean): void;
  respawn(): void;
}

export class Hud {
  private readonly root = $('#hud');
  private readonly health = $('#bar-health');
  private readonly healthRing = $('#ring-health');
  private readonly staminaRing = $('#ring-stamina');
  private readonly coords = $('#coords');
  private readonly region = $('#region');
  private readonly quest = $('#quest-text');
  private readonly questCount = $('#quest-count');
  private readonly toast = $('#toast');
  private readonly mapPanel = $('#panel-map');
  private readonly settingsPanel = $('#panel-settings');
  private readonly mount = $<HTMLButtonElement>('#slot-mount');
  private readonly meditate = $<HTMLButtonElement>('#slot-meditate');
  private toastTimer = 0;
  private last = '';

  constructor(private readonly settings: Settings, private readonly input: InputManager, private readonly handlers: HudHandlers) {
    for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) el.insertAdjacentHTML('afterbegin', ICONS[el.dataset.icon as keyof typeof ICONS]);
    setLanguage(settings.language);

    this.tap('#slot-mount', Button.Mount);
    this.tap('#slot-meditate', Button.Meditate);
    for (const s of ['#slot-map', '#btn-map', '#minimap']) $(s).addEventListener('click', () => this.toggleMap());
    $('#btn-settings').addEventListener('click', () => this.toggleSettings());
    $('#btn-fullscreen').addEventListener('click', () => void toggleFullscreen());
    for (const el of document.querySelectorAll('[data-close]')) el.addEventListener('click', () => this.closePanels());
    this.settingsPanel.addEventListener('pointerdown', (e) => e.target === this.settingsPanel && this.closePanels());

    input.onAction = (action) => {
      if (action === 'map') this.toggleMap();
      else if (action === 'settings') this.toggleSettings();
      else if (action === 'close') this.closePanels();
      else $<HTMLInputElement>('#set-perf').click();
    };
    input.onTouch = () => document.body.classList.add('touch');
    if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
    this.bindSettings();
  }

  get mapOpen(): boolean {
    return !this.mapPanel.hidden;
  }

  show(): void {
    this.root.hidden = false;
  }

  setMountReady(): void {
    this.mount.disabled = false;
  }

  update(s: CharacterState, region: TextKey): void {
    // Touch the DOM only when something visible changed.
    const [hp, sp] = [Math.round(s.health), Math.round(s.stamina)];
    const at = `${Math.round(s.x)}, ${Math.round(s.z)}`;
    const key = `${at}|${hp}|${sp}|${s.stance}|${s.exhausted}|${s.swimming}|${region}|${this.settings.language}`;
    if (key === this.last) return;
    this.last = key;
    this.health.style.transform = `scaleX(${hp / MAX_HEALTH})`;
    for (const [ring, value, max] of [[this.healthRing, hp, MAX_HEALTH], [this.staminaRing, sp, MAX_STAMINA]] as const) {
      ring.style.setProperty('--value', String(value / max));
      ring.setAttribute('aria-valuenow', String(value));
    }
    this.staminaRing.classList.toggle('spent', s.exhausted);
    this.coords.textContent = at;
    this.region.textContent = t(region);
    this.mount.classList.toggle('on', s.stance === 'mounted');
    this.mount.querySelector('b')!.textContent = t(s.stance === 'mounted' ? 'dismount' : 'mount');
    this.meditate.classList.toggle('on', s.stance === 'meditating');
    this.meditate.disabled = s.stance === 'mounted' || s.swimming;
  }

  setQuest(found: number, total: number, distance: number | null): void {
    this.questCount.textContent = `${found}/${total}`;
    this.quest.textContent = distance === null ? t('exploreDone') : `${t('unknown')} · ${distance} m`;
  }

  /** Shows a place name as a title; `discovered` marks the first visit to a landmark. */
  announce(place: TextKey, discovered: boolean): void {
    this.toast.replaceChildren(...(discovered ? [Object.assign(document.createElement('small'), { textContent: t('discovered') })] : []), t(place));
    this.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('show'), 3600);
  }

  private tap(selector: string, button: number): void {
    $(selector).addEventListener('click', () => {
      this.input.setVirtual(button, true);
      // Released after at least one rendered frame so the simulation sees a clean press edge.
      setTimeout(() => this.input.setVirtual(button, false), 60);
    });
  }

  private toggleMap(): void {
    this.settingsPanel.hidden = true;
    this.mapPanel.hidden = !this.mapPanel.hidden;
    if (this.mapPanel.hidden) return;
    document.exitPointerLock?.();
    this.handlers.mapOpened();
  }

  private toggleSettings(): void {
    this.mapPanel.hidden = true;
    this.settingsPanel.hidden = !this.settingsPanel.hidden;
    if (!this.settingsPanel.hidden) document.exitPointerLock?.();
  }

  private closePanels(): void {
    this.mapPanel.hidden = this.settingsPanel.hidden = true;
  }

  private bindSettings(): void {
    const s = this.settings;
    const changed = (): void => this.handlers.settingsChanged(s);
    const group = <K extends 'quality' | 'fpsCap' | 'language' | 'time'>(name: K, parse: (v: string) => Settings[K]): void => {
      const buttons = [...document.querySelectorAll<HTMLButtonElement>(`[data-set="${name}"] button`)];
      const sync = (): void => buttons.forEach((b) => b.setAttribute('aria-pressed', String(parse(b.value) === s[name])));
      for (const b of buttons) b.addEventListener('click', () => {
        s[name] = parse(b.value);
        sync();
        if (name === 'language') setLanguage(s.language);
        changed();
      });
      sync();
    };
    group('quality', (v) => v as Settings['quality']);
    group('fpsCap', (v) => (v === '30' ? 30 : 60));
    group('time', (v) => (v === 'dusk' ? 'dusk' : 'day'));
    group('language', (v) => v as Settings['language']);

    const sensitivity = $<HTMLInputElement>('#set-sensitivity');
    sensitivity.value = String(s.sensitivity);
    sensitivity.addEventListener('input', () => {
      s.sensitivity = Number(sensitivity.value);
      changed();
    });
    const follow = $<HTMLInputElement>('#set-follow');
    follow.checked = s.autoFollow;
    follow.addEventListener('change', () => {
      s.autoFollow = follow.checked;
      changed();
    });
    const perf = $<HTMLInputElement>('#set-perf');
    perf.addEventListener('change', () => this.handlers.togglePerf(perf.checked));
    $('#btn-respawn').addEventListener('click', () => {
      this.handlers.respawn();
      this.closePanels();
    });
  }
}

export async function toggleFullscreen(force = false): Promise<void> {
  try {
    if (document.fullscreenElement) {
      if (!force) await document.exitFullscreen();
      return;
    }
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
  } catch {
    // Unsupported on iPhone Safari and in some embeds; the game is fully playable without it.
  }
}
