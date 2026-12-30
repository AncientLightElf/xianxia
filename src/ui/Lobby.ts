import { createRecord, MAX_CHARACTERS, NAME_LENGTH, type CharacterRecord, type Roster } from '../persistence/CharacterStore';
import { BODIES, bodyOf } from '../player/bodies';
import { nameOf } from '../player/mounts';
import { cultivationOf } from '../shared/cultivation';
import { toggleFullscreen } from './Hud';
import { t } from './i18n';
import { ICONS } from './icons';

const portrait = (body: string): HTMLImageElement =>
  Object.assign(new Image(), { src: `${import.meta.env.BASE_URL}assets/face-${bodyOf(body).id}.webp?v=${__ASSET_VERSION__}`, alt: '', draggable: false });

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export interface LobbyHandlers {
  /** The roster or the selection changed and should be shown and stored. */
  changed(): void;
  previewBody(body: string): void;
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
  private body = BODIES[0]!.id;

  constructor(private readonly roster: Roster, private readonly handlers: LobbyHandlers) {
    this.nameInput.minLength = NAME_LENGTH.min;
    this.nameInput.maxLength = NAME_LENGTH.max;
    $('bodies').append(...BODIES.map(({ id, name }) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', ariaLabel: name, value: id });
      b.append(portrait(id));
      b.addEventListener('click', () => this.pickBody(id));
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
    const entry = (picture: Node | string, title: string, note: string, pressed: boolean, action: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      const text = document.createElement('span');
      text.append(Object.assign(document.createElement('strong'), { textContent: title }), Object.assign(document.createElement('small'), { textContent: note }));
      const badge = document.createElement('i');
      if (typeof picture === 'string') badge.innerHTML = picture;
      else badge.append(picture);
      b.append(badge, text);
      b.setAttribute('aria-pressed', String(pressed));
      b.addEventListener('click', action);
      return b;
    };
    const rows = this.roster.characters.map((c) => {
      const { level, realm, stage } = cultivationOf(c.state?.qi ?? 0);
      return entry(portrait(c.body), c.name, `Lv.${level} · ${t(realm)} ${stage}`, c === this.selected && this.form.hidden === true, () => {
        this.roster.selected = c.id;
        this.closeCreator();
        this.handlers.changed();
      });
    });
    if (rows.length < MAX_CHARACTERS) {
      const add = entry(ICONS.plus, t('newCharacter'), '', this.form.hidden === false, () => this.openCreator());
      add.classList.add('vacant');
      rows.push(add);
    }
    this.list.replaceChildren(...rows);
    this.start.firstElementChild!.textContent = t('start');
    this.remove.disabled = this.roster.characters.length < 2;
  }

  private openCreator(): void {
    this.form.hidden = false;
    this.root.classList.add('creating');
    this.nameInput.value = '';
    this.pickBody(BODIES[this.roster.characters.length % BODIES.length]!.id);
    this.render();
    this.nameInput.focus({ preventScroll: true });
  }

  private closeCreator(): void {
    this.form.hidden = true;
    this.root.classList.remove('creating');
    this.handlers.previewBody(this.selected.body);
    this.render();
  }

  private pickBody(id: string): void {
    this.body = id;
    for (const b of $('bodies').children) b.setAttribute('aria-pressed', String((b as HTMLButtonElement).value === id));
    const { name, travel } = bodyOf(id);
    $('body-name').textContent = name;
    $('body-travel').textContent = `${t('destined')}: ${[...new Set([travel.ground, travel.air])].map(nameOf).join(' · ')}`;
    this.handlers.previewBody(id);
  }

  private create(): void {
    const name = this.nameInput.value.replace(/\s+/g, ' ').trim();
    if (name.length < NAME_LENGTH.min || this.roster.characters.length >= MAX_CHARACTERS) return;
    const record = createRecord(name, this.body);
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
