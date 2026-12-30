import { cultivationOf, qiForLevel } from '../shared/cultivation';
import { Button, qiRate, TECHNIQUES, type Abilities, type CharacterState } from '../shared/motor';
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
  /** The backpack opened or closed. */
  bagShown(open: boolean): void;
  action(action: UiAction): void;
}

/** Passing conditions shown as small chips under the vitals. */
export interface Effect { text: TextKey; tone: 'good' | 'bad'; value?: string }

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
  private readonly bagPanel = $('#panel-bag');
  private readonly panels = [this.mapPanel, this.settingsPanel, this.cultivationPanel, this.bagPanel];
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
    for (const p of [this.settingsPanel, this.cultivationPanel]) p.addEventListener('pointerdown', (e) => { if (e.target === p) this.closePanels(); });

    on('#btn-bag', () => handlers.action('backpack'));
    const actions: Partial<Record<UiAction, () => void>> = {
      map: () => this.toggleMap(), settings: () => this.toggle(this.settingsPanel), cultivation: () => this.toggle(this.cultivationPanel), close: () => {
        if (this.panelOpen) this.closePanels();
        else handlers.action('close');
      },
      recall: handlers.recall, lantern: handlers.lantern, clean: () => this.toggleClean(), perf: () => $<HTMLInputElement>('#set-perf').click(),
    };
    input.onAction = (action) => (actions[action] ?? (() => handlers.action(action)))();
    input.onTouch = () => document.body.classList.add('touch');
    if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
    this.bindSettings();
  }

  get mapOpen(): boolean {
    return !this.mapPanel.hidden;
  }

  get panelOpen(): boolean {
    return this.panels.some((p) => !p.hidden);
  }

  showBag(open: boolean): void {
    if (open === !this.bagPanel.hidden) return;
    if (open) this.toggle(this.bagPanel);
    else this.closePanels();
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

  update(s: CharacterState, region: TextKey, temperature: number, can: Abilities, effects: readonly Effect[], toolLife: number | null, shield: boolean): void {
    // Touch the DOM only when something visible changed.
    const { level, realm, stage, progress } = cultivationOf(s.qi);
    const [hp, sp, qp] = [Math.round(s.health), Math.round(s.stamina), Math.round(s.spirit)];
    const cooling = [s.waveCooldown / TECHNIQUES.wave.cooldown, s.dashCooldown / TECHNIQUES.dash.cooldown].map((c) => Math.ceil(c * 24) / 24);
    const at = `${Math.round(s.x)}, ${Math.round(s.z)}`;
    const now = new Date();
    const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const reading = this.cultivationPanel.hidden ? '' : `${s.qi.toFixed(0)} ${s.y.toFixed(0)}`;
    const chips = effects.map((e) => `${t(e.text)}${e.value ? ` ${e.value}` : ''}`).join('|');
    const life = toolLife === null ? '' : Math.ceil(toolLife * 50) / 50;
    const key = [at, hp, sp, qp, level, progress.toFixed(2), s.stance, s.exhausted, s.swimming, region, temperature, clock, reading, this.settings.language, chips, life, shield, can.health, can.wave, can.dash, Boolean(can.flight), ...cooling].join('|');
    if (key === this.last) return;
    this.last = key;
    this.health.style.transform = `scaleX(${hp / can.health})`;
    $('#bar-xp').style.transform = `scaleX(${progress})`;
    for (const [ring, value, max] of [[this.healthRing, hp, can.health], [this.staminaRing, sp, can.stamina], [this.qiRing, qp, can.spirit]] as const) {
      ring.style.setProperty('--value', String(value / max));
      ring.dataset.value = String(value);
      ring.setAttribute('aria-valuemax', String(max));
      ring.setAttribute('aria-valuenow', String(value));
    }
    this.staminaRing.classList.toggle('spent', s.exhausted);
    this.coords.textContent = at;
    this.region.textContent = t(region);
    $('#clock').textContent = clock;
    $('#temperature').textContent = `${temperature}°C`;
    this.level.textContent = `Lv.${level}`;
    $('#effects').replaceChildren(...effects.map((e) => Object.assign(document.createElement('span'), { className: e.tone, textContent: `${t(e.text)}${e.value ? ` ${e.value}` : ''}` })));
    $('#tool-life').hidden = life === '';
    $('#tool-life').firstElementChild!.setAttribute('style', `transform:scaleX(${life || 0})`);

    const [riding, flying] = [s.stance === 'mounted', s.stance === 'flying'];
    this.mount.classList.toggle('on', riding);
    this.mount.hidden = !this.mountReady;
    this.mount.disabled = flying;
    this.fly.hidden = !can.flight;
    this.wave.hidden = !can.wave;
    this.dash.hidden = !can.dash;
    $('#btn-block').hidden = !shield || riding || flying;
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
    this.quest.textContent = distance === null ? t('exploreDone') : `${distance} m`;
  }

  setGoal(text: string, progress: readonly [number, number] | null): void {
    const count = progress ? `${progress[0]}/${progress[1]}` : '';
    if ($('#goal-text').textContent !== text) $('#goal-text').textContent = text;
    if ($('#goal-count').textContent !== count) $('#goal-count').textContent = count;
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
    this.handlers.bagShown(!this.bagPanel.hidden);
  }

  private toggleClean(): void {
    $('#btn-eye').setAttribute('aria-pressed', String(this.root.classList.toggle('clean')));
  }

  closePanels(): void {
    for (const p of this.panels) p.hidden = true;
    this.handlers.bagShown(false);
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
    const sound = $<HTMLInputElement>('#set-sound');
    sound.value = String(s.sound);
    sound.addEventListener('input', () => {
      s.sound = Number(sound.value);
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
    // Lets Ctrl+W descend instead of closing the tab where the browser allows it.
    await (navigator as Navigator & { keyboard?: { lock(keys: string[]): Promise<void> } }).keyboard?.lock(['KeyW', 'ControlLeft', 'Escape']);
  } catch {
    // Unsupported on iPhone Safari and in some embeds; the game is fully playable without it.
  }
}
