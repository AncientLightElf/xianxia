import { cultivationOf, qiForLevel } from '../shared/cultivation';
import { Button, MAX_HEALTH, MAX_STAMINA, qiRate, TECHNIQUES, type CharacterState } from '../shared/motor';
import type { InputManager, UiAction } from '../input/InputManager';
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
  recall(): void;
  lantern(): void;
  lobby(): void;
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
  private readonly cultivationPanel = $('#panel-cultivation');
  private readonly panels = [this.mapPanel, this.settingsPanel, this.cultivationPanel];
  private readonly qiRing = $('#ring-qi');
  private readonly level = $('#level');
  private readonly fly = $('#btn-fly');
  private readonly descend = $('#btn-descend');
  private readonly wave = $<HTMLButtonElement>('#slot-wave');
  private readonly dash = $<HTMLButtonElement>('#slot-dash');
  private readonly mount = $<HTMLButtonElement>('#btn-mount');
  private readonly meditate = $<HTMLButtonElement>('#slot-meditate');
  private toastTimer = 0;
  private mountReady = false;
  private last = '';

  constructor(private readonly settings: Settings, private readonly input: InputManager, private readonly handlers: HudHandlers) {
    for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) el.insertAdjacentHTML('afterbegin', ICONS[el.dataset.icon as keyof typeof ICONS]);
    setLanguage(settings.language);

    for (const [selector, button] of [['#btn-mount', Button.Mount], ['#btn-salute', Button.Salute], ['#slot-wave', Button.Wave], ['#slot-dash', Button.Dash], ['#slot-meditate', Button.Meditate]] as const)
      $(selector).addEventListener('click', () => this.input.tap(button));
    const on = (selector: string, action: () => void): void => $(selector).addEventListener('click', action);
    on('#btn-map', () => this.toggleMap());
    on('#minimap', () => this.toggleMap());
    on('#btn-settings', () => this.toggle(this.settingsPanel));
    on('#lobby-settings', () => this.toggle(this.settingsPanel));
    on('#btn-cultivation', () => this.toggle(this.cultivationPanel));
    on('#btn-lobby', handlers.lobby);
    on('#btn-lantern', handlers.lantern);
    on('#slot-recall', handlers.recall);
    on('#btn-eye', () => this.toggleClean());
    on('#btn-fullscreen', () => void toggleFullscreen());
    on('#lobby-fullscreen', () => void toggleFullscreen());
    for (const el of document.querySelectorAll('[data-close]')) el.addEventListener('click', () => this.closePanels());
    for (const p of [this.settingsPanel, this.cultivationPanel]) p.addEventListener('pointerdown', (e) => e.target === p && this.closePanels());

    const actions: Record<UiAction, () => void> = {
      map: () => this.toggleMap(), settings: () => this.toggle(this.settingsPanel), cultivation: () => this.toggle(this.cultivationPanel), close: () => this.closePanels(),
      recall: handlers.recall, lantern: handlers.lantern, clean: () => this.toggleClean(), perf: () => $<HTMLInputElement>('#set-perf').click(),
    };
    input.onAction = (action) => actions[action]();
    input.onTouch = () => document.body.classList.add('touch');
    if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
    this.bindSettings();
  }

  get mapOpen(): boolean {
    return !this.mapPanel.hidden;
  }

  show(visible: boolean): void {
    this.closePanels();
    this.root.hidden = !visible;
  }

  setName(name: string): void {
    $('#name').textContent = name;
  }

  setMountReady(ready: boolean): void {
    if (this.mountReady === ready) return;
    this.mountReady = ready;
    this.last = '';
  }

  update(s: CharacterState, region: TextKey, temperature: number): void {
    // Touch the DOM only when something visible changed.
    const { level, realm, stage, progress } = cultivationOf(s.qi);
    const [hp, sp, qp] = [Math.round(s.health), Math.round(s.stamina), Math.round(progress * 100)];
    const cooling = [s.waveCooldown / TECHNIQUES.wave.cooldown, s.dashCooldown / TECHNIQUES.dash.cooldown].map((c) => Math.ceil(c * 24) / 24);
    const at = `${Math.round(s.x)}, ${Math.round(s.z)}`;
    const now = new Date();
    const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const reading = this.cultivationPanel.hidden ? '' : `${s.qi.toFixed(0)} ${s.y.toFixed(0)}`;
    const key = [at, hp, sp, qp, level, s.stance, s.exhausted, s.swimming, region, temperature, clock, reading, this.settings.language, ...cooling].join('|');
    if (key === this.last) return;
    this.last = key;
    this.health.style.transform = `scaleX(${hp / MAX_HEALTH})`;
    for (const [ring, value, max] of [[this.healthRing, hp, MAX_HEALTH], [this.staminaRing, sp, MAX_STAMINA], [this.qiRing, qp, 100]] as const) {
      ring.style.setProperty('--value', String(value / max));
      ring.setAttribute('aria-valuenow', String(value));
    }
    this.staminaRing.classList.toggle('spent', s.exhausted);
    this.coords.textContent = at;
    this.region.textContent = t(region);
    $('#clock').textContent = clock;
    $('#temperature').textContent = `${temperature}°C`;
    this.level.textContent = `Lv.${level}`;

    const [riding, flying] = [s.stance === 'mounted', s.stance === 'flying'];
    this.mount.classList.toggle('on', riding);
    this.mount.disabled = !this.mountReady || flying || s.swimming;
    this.fly.classList.toggle('on', flying);
    this.descend.hidden = !flying;
    this.meditate.classList.toggle('on', s.stance === 'meditating');
    this.meditate.disabled = riding || flying || s.swimming;
    this.wave.disabled = riding || s.swimming;
    this.dash.disabled = riding || flying || s.swimming;
    this.wave.style.setProperty('--cooling', String(cooling[0]));
    this.dash.style.setProperty('--cooling', String(cooling[1]));

    if (!reading) return;
    $('#realm').textContent = `${t(realm)} ${stage}/9`;
    $('#bar-qi').style.transform = `scaleX(${progress})`;
    $('#qi-count').textContent = `Lv.${level} · ${Math.floor(s.qi)} / ${Math.ceil(qiForLevel(level + 1))} Qi`;
    $('#qi-rate').textContent = `+${qiRate(s.y).toFixed(1)} / s`;
    $('#qi-altitude').textContent = `${Math.round(s.y)} m`;
  }

  setQuest(found: number, total: number, distance: number | null): void {
    this.questCount.textContent = `${found}/${total}`;
    this.quest.textContent = distance === null ? t('exploreDone') : `${t('unknown')} · ${distance} m`;
  }

  /** Shows a title across the view, with an optional smaller line above it. */
  announce(title: string, note?: TextKey): void {
    this.toast.replaceChildren(...(note ? [Object.assign(document.createElement('small'), { textContent: t(note) })] : []), title);
    this.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('show'), 3600);
  }

  private toggleMap(): void {
    if (this.root.hidden) return;
    this.toggle(this.mapPanel);
    if (this.mapOpen) this.handlers.mapOpened();
  }

  private toggle(panel: HTMLElement): void {
    for (const p of this.panels) p.hidden = p !== panel || !p.hidden;
    if (!panel.hidden) document.exitPointerLock?.();
    this.last = '';
  }

  private toggleClean(): void {
    $('#btn-eye').setAttribute('aria-pressed', String(this.root.classList.toggle('clean')));
  }

  private closePanels(): void {
    for (const p of this.panels) p.hidden = true;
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
