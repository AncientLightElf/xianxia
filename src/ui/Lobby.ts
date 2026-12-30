import { createRecord, MAX_CHARACTERS, NAME_LENGTH, type CharacterRecord, type Roster } from '../persistence/CharacterStore';
import { ROBES } from '../player/PlayerView';
import { cultivationOf } from '../shared/cultivation';
import { toggleFullscreen } from './Hud';
import { t } from './i18n';
import { ICONS } from './icons';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export interface LobbyHandlers {
  /** The roster or the selection changed and should be shown and stored. */
  changed(): void;
  previewRobe(robe: number): void;
  /** Resolves once the world is on screen. */
  start(onProgress: (fraction: number) => void): Promise<void>;
}

/** Character selection overlay: list on the left, start button on the right, hero in the middle. */
export class Lobby {
  private readonly root = $('lobby');
  private readonly list = $('roster');
  private readonly form = $<HTMLFormElement>('creator');
  private readonly nameInput = $<HTMLInputElement>('new-name');
  private readonly start = $<HTMLButtonElement>('lobby-start');
  private readonly remove = $<HTMLButtonElement>('lobby-remove');
  private robe = 0;

  constructor(private readonly roster: Roster, private readonly handlers: LobbyHandlers) {
    this.nameInput.minLength = NAME_LENGTH.min;
    this.nameInput.maxLength = NAME_LENGTH.max;
    $('robes').append(...ROBES.map(({ swatch }, i) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', ariaLabel: `${t('robe')} ${i + 1}` });
      b.style.setProperty('--swatch', swatch);
      b.addEventListener('click', () => this.pickRobe(i));
      return b;
    }));
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.create();
    });
    $('creator-cancel').addEventListener('click', () => this.closeCreator());
    this.remove.addEventListener('click', () => this.removeSelected());
    this.start.addEventListener('click', () => void this.enter());
  }

  get selected(): CharacterRecord {
    return this.roster.characters.find((c) => c.id === this.roster.selected) ?? this.roster.characters[0]!;
  }

  show(visible: boolean): void {
    this.root.hidden = !visible;
    this.closeCreator();
    this.start.disabled = false;
    this.render();
  }

  render(): void {
    const entry = (icon: keyof typeof ICONS, title: string, note: string, pressed: boolean, action: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      const text = document.createElement('span');
      text.append(Object.assign(document.createElement('strong'), { textContent: title }), Object.assign(document.createElement('small'), { textContent: note }));
      const badge = document.createElement('i');
      badge.innerHTML = ICONS[icon];
      b.append(badge, text);
      b.setAttribute('aria-pressed', String(pressed));
      b.addEventListener('click', action);
      return b;
    };
    const rows = this.roster.characters.map((c) => {
      const { level, realm, stage } = cultivationOf(c.state?.qi ?? 0);
      return entry('person', c.name, `Lv.${level} · ${t(realm)} ${stage}`, c === this.selected && this.form.hidden === true, () => {
        this.roster.selected = c.id;
        this.closeCreator();
        this.handlers.changed();
      });
    });
    if (rows.length < MAX_CHARACTERS) {
      const add = entry('plus', t('newCharacter'), '', this.form.hidden === false, () => this.openCreator());
      add.classList.add('vacant');
      rows.push(add);
    }
    this.list.replaceChildren(...rows);
    this.start.firstElementChild!.textContent = t('start');
    this.remove.disabled = this.roster.characters.length < 2;
  }

  private openCreator(): void {
    this.form.hidden = false;
    this.nameInput.value = '';
    this.pickRobe(this.roster.characters.length % ROBES.length);
    this.render();
    this.nameInput.focus({ preventScroll: true });
  }

  private closeCreator(): void {
    this.form.hidden = true;
    this.handlers.previewRobe(this.selected.robe);
    this.render();
  }

  private pickRobe(index: number): void {
    this.robe = index;
    [...$('robes').children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
    this.handlers.previewRobe(index);
  }

  private create(): void {
    const name = this.nameInput.value.replace(/\s+/g, ' ').trim();
    if (name.length < NAME_LENGTH.min || this.roster.characters.length >= MAX_CHARACTERS) return;
    const record = createRecord(name, this.robe);
    this.roster.characters.push(record);
    this.roster.selected = record.id;
    this.closeCreator();
    this.handlers.changed();
  }

  private removeSelected(): void {
    if (this.roster.characters.length < 2 || !confirm(`${this.selected.name}: ${t('removeAsk')}`)) return;
    this.roster.characters.splice(this.roster.characters.indexOf(this.selected), 1);
    this.roster.selected = this.roster.characters[0]!.id;
    this.closeCreator();
    this.handlers.changed();
  }

  private async enter(): Promise<void> {
    if (matchMedia('(pointer: coarse)').matches) void toggleFullscreen(true);
    this.start.disabled = true;
    const label = this.start.firstElementChild!;
    await this.handlers.start((f) => { label.textContent = `${t('preparing')} ${Math.round(f * 100)}%`; });
  }
}
