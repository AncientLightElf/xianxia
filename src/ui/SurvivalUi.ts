import type { IconStudio } from '../survival/IconStudio';
import type { Focus, Survival, SurvivalEvents } from '../survival/Survival';
import type { Attributes, Category, EquipSlot, Item } from '../shared/survival/items';
import { EQUIP_SLOTS, itemOf } from '../shared/survival/items';
import { affords, broken, countOf, HOTBAR, moveStack, sortSlots, transfer, weightOf, type Cost, type Slots, type Stack } from '../shared/survival/inventory';
import { MOUNTS, mountXpFor, type MountId } from '../shared/survival/beasts';
import { PIECES, pieceOf, type Piece, type PieceGroup } from '../shared/survival/pieces';
import { PROCESS_BY_ID, PROCESSES, RECIPES, type CraftGroup, type Recipe } from '../shared/survival/recipes';
import { burn } from '../shared/survival/stations';
import { enhanceCost, fits, priceOf, repairCost, slotFor, type Building } from '../shared/survival/state';
import { plusFactor } from '../shared/survival/stats';
import type { Camera, Vector3 } from 'three';
import { t, type TextKey } from './i18n';

export type Tab = 'backpack' | 'craft' | 'build' | 'mounts' | 'station';
export type Order = 'follow' | 'stay' | 'wander' | 'dismiss';
export interface SurvivalUiHandlers {
  show(open: boolean): void;
  /** Leaves the panel for the world, for example to place a building. */
  leave(): void;
  order(order: Order, kind: MountId): void;
  orderOf(kind: MountId): Order | null;
  steed(kind: MountId): void;
  feedMount(kind: MountId, item: string): void;
  face(): string;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
type Child = Node | string | null | false | undefined;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: { [key: string]: unknown } = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'on') el.addEventListener('click', value as () => void);
    else if (key === 'data') Object.assign(el.dataset, value);
    else if (key === 'class') el.className = value as string;
    else if (value !== undefined) (el as unknown as Record<string, unknown>)[key] = value;
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== false && c !== undefined));
  return el;
}

const CATEGORIES: readonly Category[] = ['material', 'mineral', 'spirit', 'food', 'tool', 'weapon', 'armor', 'accessory', 'structure'];
const CRAFTS: readonly CraftGroup[] = ['tools', 'weapons', 'armor', 'accessories', 'structures', 'supplies'];
const GROUPS: readonly PieceGroup[] = ['foundation', 'wall', 'roof', 'furniture', 'station', 'storage'];
const PERCENT: ReadonlySet<keyof Attributes> = new Set(['speed', 'gather']);
const HOLD_MS = 190;

/** Where a slot lives: one of the grids on screen, or a worn piece. */
type Grid = 'bag' | 'box' | 'out' | 'fuel' | 'worn';
interface Pick { grid: Grid; key: string }

/** Everything on screen that belongs to survival: hotbar, prompts, feed and the big panel with its tabs. */
export class SurvivalUi implements SurvivalEvents {
  private readonly panel = $('panel-bag');
  private readonly body = $('bag-body');
  private readonly tabs = [...document.querySelectorAll<HTMLButtonElement>('#bag-tabs button')];
  private readonly hotbar = $('hotbar');
  private readonly prompt = $<HTMLButtonElement>('btn-interact');
  private readonly plate = $('target');
  private readonly feed = $('feed');
  private readonly numbers = $('numbers');
  private readonly buildBar = $('build-bar');
  private readonly floats: { el: HTMLElement; at: Vector3; age: number }[] = [];
  private tab: Tab = 'backpack';
  private station: Building | null = null;
  private pick: Pick | null = null;
  private filter: Category | 'all' = 'all';
  private craftGroup: CraftGroup = 'tools';
  private pieceGroup: PieceGroup = 'foundation';
  private query = '';
  private recipe: Recipe | null = null;
  private piece: Piece | null = null;
  private stale = true;
  private sinceStation = 0;
  private drag: { pick: Pick; ghost: HTMLElement; pointer: number } | null = null;
  private pending: { pick: Pick; x: number; y: number; pointer: number; timer: number; el: HTMLElement } | null = null;
  private lastTap = { key: '', at: 0 };
  private shown = '';

  constructor(private readonly game: () => Survival, private readonly icons: IconStudio, private readonly handlers: SurvivalUiHandlers) {
    for (const b of this.tabs) b.addEventListener('click', () => this.open(b.value as Tab));
    this.panel.addEventListener('pointerdown', (e) => {
      if (e.target === this.panel) this.handlers.show(false);
      else this.press(e);
    });
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.release(e));
    window.addEventListener('pointercancel', () => this.cancelDrag());
    // A held slot must not scroll the list under the finger.
    this.panel.addEventListener('touchmove', (e) => { if (this.drag) e.preventDefault(); }, { passive: false });
    this.panel.addEventListener('contextmenu', (e) => e.preventDefault());
    this.hotbar.append(...Array.from({ length: HOTBAR }, (_, i) => h('button', { class: 'slot', on: () => this.tapHotbar(i) }, h('kbd', {}, String(i + 1)))));
    this.prompt.addEventListener('click', () => this.onInteract());
    const mode = (id: string, action: (g: Survival) => void): void => $(id).addEventListener('click', () => action(this.game()));
    mode('build-place', (g) => g.confirm());
    mode('build-rotate', (g) => g.rotate());
    mode('build-cancel', (g) => g.setMode(null));
    for (const how of ['dismantle', 'mend', 'upgrade'] as const) mode(`build-${how}`, (g) => { if (g.mode?.type === 'edit' && g.mode.target) g.alter(g.mode.target, how); });
  }

  onInteract: () => void = () => undefined;

  // ---- events from the game -----------------------------------------------------------------------------------------------

  loot(stack: Stack): void {
    const known = [...this.feed.children].find((c) => (c as HTMLElement).dataset.id === stack.id) as HTMLElement | undefined;
    const n = stack.n + Number(known?.dataset.n ?? 0);
    known?.remove();
    const icon = h('i');
    this.icons.paint(icon, stack.id);
    this.say(h('p', { data: { id: stack.id, n: String(n), rarity: itemOf(stack.id).rarity } }, icon, h('b', {}, `+${n}`), itemOf(stack.id).name));
  }

  tell(text: TextKey, tone: 'info' | 'good' | 'bad', detail?: string): void {
    const line = t(text) + (detail ? ` · ${detail}` : '');
    for (const c of [...this.feed.children]) if (c.textContent === line) c.remove();
    this.say(h('p', { class: tone }, line));
  }

  private say(line: HTMLElement): void {
    this.feed.append(line);
    while (this.feed.children.length > 5) this.feed.firstElementChild!.remove();
    setTimeout(() => line.remove(), 3400);
  }

  changed(): void {
    this.stale = true;
  }

  open(tab: Tab | Building): void {
    if (typeof tab !== 'string') {
      this.station = tab;
      tab = pieceOf(tab.kind).station === 'workbench' ? 'craft' : 'station';
    }
    this.tab = tab;
    this.pick = null;
    this.stale = true;
    this.handlers.show(true);
  }

  number(at: Vector3, amount: number, tone: 'hit' | 'crit' | 'hurt'): void {
    const el = h('b', { class: tone }, String(amount));
    this.numbers.append(el);
    this.floats.push({ el, at: at.clone(), age: 0 });
    if (this.floats.length > 14) this.floats.shift()!.el.remove();
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  close(): void {
    this.cancelDrag();
    this.station = null;
    if (this.tab === 'station') this.tab = 'backpack';
  }

  private tapHotbar(i: number): void {
    const g = this.game();
    // A second tap on the chosen slot uses it, so thumbs need no extra button for a meal.
    const stack = g.state.bag[i];
    if (i === g.state.selected && stack && (itemOf(stack.id).food || itemOf(stack.id).places || itemOf(stack.id).use)) g.use(i);
    else g.select(i);
  }

  // ---- each frame ------------------------------------------------------------------------------------------------------------

  update(dt: number, camera: Camera, width: number, height: number): void {
    const g = this.game();
    this.icons.update();
    for (const f of [...this.floats]) {
      f.age += dt;
      const p = f.at.clone().project(camera);
      f.el.style.transform = `translate(${((p.x + 1) / 2) * width}px, ${((1 - p.y) / 2) * height - f.age * 46}px) translate(-50%, -100%)`;
      f.el.style.opacity = p.z > 1 ? '0' : String(Math.min(1, 2.2 - f.age * 2.4));
      if (f.age < 0.95) continue;
      f.el.remove();
      this.floats.splice(this.floats.indexOf(f), 1);
    }
    this.updatePrompt(g.focus);
    this.updatePlate(g);
    this.updateBuildBar(g);
    if (this.station && !g.state.buildings.includes(this.station)) this.handlers.show(false);
    // A station keeps moving while it is watched.
    if (this.isOpen && this.tab === 'station' && this.station?.fire && (this.sinceStation += dt) > 0.5) {
      this.sinceStation = 0;
      burn(this.station.fire, pieceOf(this.station.kind).station!, Date.now());
      if (!this.drag && !this.pending) this.stale = true;
    }
    if (!this.stale) return;
    this.stale = false;
    this.renderHotbar();
    if (this.isOpen && !this.drag) this.render();
  }

  private updatePrompt(f: Focus | null): void {
    const verb: TextKey = f?.kind === 'beast' ? 'feed' : f?.kind === 'building' ? (pieceOf(f.building.kind).door && f.building.open ? 'shut' : pieceOf(f.building.kind).seat === 'bed' ? 'sleepHere' : pieceOf(f.building.kind).seat ? 'rest' : 'open') : 'collect';
    const key = f ? `${verb}|${f.name}` : '';
    if (key === this.shown) return;
    this.shown = key;
    this.prompt.hidden = !f;
    if (!f) return;
    this.prompt.children[1]!.textContent = t(verb);
    this.prompt.children[2]!.textContent = f.name;
  }

  private updatePlate(g: Survival): void {
    const p = g.plate;
    this.plate.hidden = !p;
    if (!p) return;
    this.plate.querySelector('span')!.textContent = p.name;
    this.plate.querySelector('em')!.textContent = p.level === null ? '' : `Lv.${p.level}`;
    this.plate.querySelector<HTMLElement>('i')!.style.transform = `scaleX(${p.health / p.max})`;
    this.plate.querySelector('p')!.textContent = p.locked === null ? `${Math.ceil(p.health)} / ${p.max}` : `${t('needTool')}${p.locked ? `: ${p.locked}` : ''}`;
    this.plate.classList.toggle('locked', p.locked !== null);
  }

  private updateBuildBar(g: Survival): void {
    const m = g.mode;
    this.buildBar.hidden = !m;
    if (!m) return;
    const placing = m.type === 'place';
    for (const id of ['build-place', 'build-rotate']) $(id).hidden = !placing;
    const target = m.type === 'edit' ? m.target : null;
    for (const id of ['build-dismantle', 'build-mend', 'build-upgrade']) $(id).hidden = placing || !target;
    let line: string;
    if (placing) {
      const cost = Object.entries(priceOf(m.kind)).map(([id, n]) => `${itemOf(id).name} ${countOf(g.state.bag, id)}/${n}`).join(' · ');
      line = `${pieceOf(m.kind).name} — ${m.at?.refusal ? t(`refuse_${m.at.refusal}`) : cost}`;
      this.buildBar.classList.toggle('refused', Boolean(m.at?.refusal) || !affords(g.state.bag, priceOf(m.kind)));
    } else {
      line = target ? `${pieceOf(target.kind).name} — ${Math.ceil(target.health)}/${pieceOf(target.kind).health}` : t('pickEdit');
      this.buildBar.classList.remove('refused');
      if (target) {
        $('build-upgrade').hidden = !pieceOf(target.kind).upgrades?.[target.grade];
        $('build-mend').hidden = target.health >= pieceOf(target.kind).health;
      }
    }
    const p = this.buildBar.firstElementChild!;
    if (p.textContent !== line) p.textContent = line;
  }

  private renderHotbar(): void {
    const { bag, selected } = this.game().state;
    [...this.hotbar.children].forEach((el, i) => {
      this.fill(el as HTMLElement, bag[i] ?? null);
      el.classList.toggle('on', i === selected);
      el.setAttribute('aria-label', bag[i] ? itemOf(bag[i].id).name : `${i + 1}`);
    });
  }

  /** Puts a stack's portrait, count and wear on a slot. */
  private fill(el: HTMLElement, stack: Stack | null): void {
    for (const c of [...el.children]) if (c.tagName !== 'KBD') c.remove();
    delete el.dataset.rarity;
    el.classList.toggle('broken', broken(stack));
    if (!stack) return;
    const item = itemOf(stack.id);
    el.dataset.rarity = item.rarity;
    const icon = h('i');
    this.icons.paint(icon, stack.id);
    el.append(icon);
    if (stack.n > 1) el.append(h('b', {}, String(stack.n)));
    if (stack.plus) el.append(h('em', {}, `+${stack.plus}`));
    if (stack.d !== undefined && item.durability && stack.d < item.durability) {
      const share = stack.d / item.durability;
      const bar = h('u');
      bar.style.cssText = `--left:${share}; --tone:${share > 0.5 ? '#7fd08a' : share > 0.2 ? '#f0c04a' : '#e8604c'}`;
      el.append(bar);
    }
  }

  // ---- panel ------------------------------------------------------------------------------------------------------------------

  private render(): void {
    for (const b of this.tabs) b.setAttribute('aria-pressed', String(b.value === this.tab));
    const tab = $<HTMLButtonElement>('station-tab');
    tab.hidden = this.station === null || pieceOf(this.station.kind).station === 'workbench';
    if (this.station) tab.textContent = pieceOf(this.station.kind).name;
    const scrolls = [...this.body.querySelectorAll<HTMLElement>('[data-scroll]')].map((e) => [e.dataset.scroll, e.scrollTop] as const);
    const typing = document.activeElement instanceof HTMLInputElement && this.body.contains(document.activeElement) ? document.activeElement.selectionStart : null;
    this.body.className = this.tab;
    this.body.replaceChildren(...{ backpack: () => this.backpack(), craft: () => this.crafts(), build: () => this.pieces(), mounts: () => this.stable(), station: () => this.workplace() }[this.tab]());
    for (const [name, top] of scrolls) {
      const el = this.body.querySelector<HTMLElement>(`[data-scroll="${name}"]`);
      if (el) el.scrollTop = top;
    }
    if (typing !== null) {
      const field = this.body.querySelector<HTMLInputElement>('input[type=search]');
      field?.focus({ preventScroll: true });
      field?.setSelectionRange(typing, typing);
    }
  }

  private slots(grid: Grid, key: string): { slots: Slots; index: number } {
    const g = this.game();
    const fire = this.station?.fire;
    const slots = grid === 'bag' ? g.state.bag : grid === 'box' ? this.station?.slots ?? [] : grid === 'out' ? fire?.out ?? [] : grid === 'fuel' ? [fire?.fuel ?? null] : [g.state.equipment[key as EquipSlot] ?? null];
    return { slots, index: grid === 'worn' ? 0 : Number(key) };
  }

  private at(p: Pick | null): Stack | null {
    if (!p) return null;
    const { slots, index } = this.slots(p.grid, p.key);
    return slots[index] ?? null;
  }

  private slot(grid: Grid, key: string, stack: Stack | null, dim = false, ...extra: Child[]): HTMLElement {
    const el = h('button', { class: 'slot', data: { grid, key }, title: stack ? itemOf(stack.id).name : '' }, ...extra);
    this.fill(el, stack);
    if (dim) el.classList.add('dim');
    if (this.pick?.grid === grid && this.pick.key === key) el.classList.add('picked');
    return el;
  }

  private grid(name: Grid, slots: Slots, match: (s: Stack) => boolean = () => true): HTMLElement {
    return h('div', { class: 'grid', data: { scroll: name } }, ...slots.map((s, i) => this.slot(name, String(i), s, s !== null && !match(s), name === 'bag' && i < HOTBAR && h('kbd', {}, String(i + 1)))));
  }

  private searchField(): HTMLElement {
    const field = h('input', { type: 'search', placeholder: t('search'), value: this.query, autocomplete: 'off' });
    field.addEventListener('input', () => {
      this.query = field.value;
      this.stale = true;
    });
    return field;
  }

  private chips<T extends string>(all: readonly T[], prefix: string, active: T, pick: (v: T) => void): HTMLElement {
    return h('div', { class: 'chips' }, ...all.map((v) => {
      const b = h('button', { on: () => { pick(v); this.stale = true; } }, t((v === 'all' ? 'all' : prefix + v) as TextKey));
      b.setAttribute('aria-pressed', String(v === active));
      return b;
    }));
  }

  private bagTools(): HTMLElement {
    const g = this.game();
    const auto = h('button', { on: () => { g.state.autoLoot = !g.state.autoLoot; this.stale = true; } }, t('autoLoot'));
    auto.setAttribute('aria-pressed', String(g.state.autoLoot));
    return h('div', { class: 'tools' }, this.searchField(), h('button', { on: () => { sortSlots(g.state.bag, HOTBAR); g.touch(); } }, t('sort')), auto);
  }

  private bagWeight(): HTMLElement {
    const g = this.game();
    const load = g.load / g.limit;
    const fill = h('i');
    fill.style.transform = `scaleX(${Math.min(1, load)})`;
    return h('div', { class: load > 1 ? 'burden over' : 'burden' }, h('span', {}, `${t('weight')} ${g.load.toFixed(1)} / ${Math.round(g.limit)} kg`), h('span', { class: 'bar' }, fill), h('span', {}, `${g.state.bag.filter(Boolean).length}/${g.state.bag.length}`));
  }

  private readonly matches = (s: Stack): boolean => {
    const item = itemOf(s.id);
    return (this.filter === 'all' || item.category === this.filter) && item.name.toLowerCase().includes(this.query.trim().toLowerCase());
  };

  private backpack(): HTMLElement[] {
    const g = this.game();
    const worn = h('div', { class: 'worn' },
      h('img', { src: this.handlers.face(), alt: '' }),
      this.wornSlot('mainHand', g.state.bag[g.state.selected] ?? null),
      ...EQUIP_SLOTS.map((slot) => this.wornSlot(slot, g.state.equipment[slot])));
    const a = g.attributes;
    const totals = h('p', { class: 'totals' }, `${t('a_defense')} ${Math.round(a.defense)} · ${t('a_health')} ${g.abilities.health} · ${t('a_spirit')} ${Math.round(a.spirit)}`);
    return [
      h('section', { class: 'left', data: { scroll: 'left' } }, worn, totals),
      h('section', { class: 'middle' }, this.bagTools(), this.chips(['all', ...CATEGORIES], 'cat_', this.filter, (v) => { this.filter = v; }), this.grid('bag', g.state.bag, this.matches), this.bagWeight()),
      this.details(),
    ];
  }

  private wornSlot(slot: EquipSlot | 'mainHand', stack: Stack | null): HTMLElement {
    const el = slot === 'mainHand' ? this.slot('bag', String(this.game().state.selected), stack) : this.slot('worn', slot, stack);
    if (!stack) el.append(h('small', {}, t(slot === 'mainHand' ? 'mainHand' : `s_${slot}`)));
    el.title = t(slot === 'mainHand' ? 'mainHand' : `s_${slot}`);
    return el;
  }

  /** Lines describing an item, with the change against what is worn or held now. */
  private stats(item: Item, stack: Stack | null, rival: Stack | null): HTMLElement {
    const read = (i: Item | null, s: Stack | null): Map<TextKey, number> => {
      const m = new Map<TextKey, number>();
      if (!i) return m;
      const k = plusFactor(s);
      if (i.gear) for (const key of ['combat', 'wood', 'mining', 'dig'] as const) if (i.gear[key] > 0) m.set(`a_${key}`, Math.round(i.gear[key] * k * 10) / 10);
      if (i.gear) m.set('a_swing', i.gear.swing).set('a_reach', i.gear.reach);
      if (i.block) m.set('a_block', Math.round(i.block * 100));
      for (const [key, v] of Object.entries(i.stats ?? {}) as [keyof Attributes, number][]) m.set(`a_${key}`, PERCENT.has(key) ? Math.round(v * 100) : Math.round(v * (key === 'slots' ? 1 : k)));
      if (i.food) {
        m.set('a_health', i.food.health).set('a_stamina', i.food.stamina);
        if (i.food.qi) m.set('spirit', i.food.qi);
        if (i.food.warm) m.set('a_warm', i.food.warm);
      }
      if (i.ammo) m.set('a_ammo', i.ammo);
      if (i.feed) m.set('a_feed', i.feed);
      if (i.fuel) m.set('fuel', i.fuel);
      return m;
    };
    const [own, other] = [read(item, stack), rival && rival !== stack ? read(itemOf(rival.id), rival) : new Map<TextKey, number>()];
    return h('dl', {}, ...[...new Set([...own.keys(), ...other.keys()])].flatMap((key) => {
      const [v, was] = [own.get(key) ?? 0, other.get(key) ?? 0];
      const change = Math.round((v - was) * 100) / 100;
      const better = key === 'a_swing' ? change < 0 : change > 0;
      const unit = key === 'a_block' || key === 'a_speed' || key === 'a_gather' ? '%' : key === 'a_swing' || key === 'a_warm' || key === 'fuel' ? ' s' : '';
      return [h('dt', {}, t(key)), h('dd', {}, `${v}${unit}`, other.size > 0 && change !== 0 && h('ins', { class: better ? 'up' : 'down' }, ` ${change > 0 ? '+' : ''}${change}`))];
    }));
  }

  private details(): HTMLElement {
    const g = this.game();
    const [stack, pick] = [this.at(this.pick), this.pick];
    if (!stack || !pick) return h('section', { class: 'right' }, h('p', { class: 'hint' }, this.station && pieceOf(this.station.kind).station === 'forge' ? t('forgeHint') : t('pickItem')));
    const item = itemOf(stack.id);
    const slot = slotFor(g.state.equipment, stack.id);
    const rival = pick.grid === 'worn' ? null : slot ? g.state.equipment[slot] : item.gear ? g.state.bag[g.state.selected] ?? null : null;
    const icon = h('i', { class: 'big', data: { rarity: item.rarity } });
    this.icons.paint(icon, stack.id);
    const actions: HTMLElement[] = [];
    const act = (label: TextKey, action: () => void, primary = false): void => { actions.push(h('button', { class: primary ? 'plain primary' : 'plain', on: action }, t(label))); };
    const index = Number(pick.key);
    if (pick.grid === 'worn') act('unequip', () => g.unequip(pick.key as EquipSlot), true);
    if (pick.grid === 'bag') {
      if (slot) act('equip', () => g.equip(index), true);
      if (item.food || item.places || item.use) act('use', () => {
        g.use(index);
        if (item.places) this.handlers.leave();
      }, true);
      if (item.gear && index !== g.state.selected) act('equip', () => (index < HOTBAR ? g.select(index) : this.toHand(index)), true);
      if (this.station?.slots) act('store', () => this.quick(pick), true);
      if (stack.n > 1) act('split', () => this.split(index));
    }
    if (pick.grid === 'box' || pick.grid === 'out') act('takeOut', () => this.quick(pick), true);
    const mend = repairCost(stack);
    const price = (cost: Cost): string => Object.entries(cost).map(([id, n]) => `${n} ${itemOf(id).name}`).join(', ');
    if (mend && (pick.grid === 'bag' || pick.grid === 'worn')) act('repair', () => g.mendItem(this.at(pick)!));
    const forging = this.station && pieceOf(this.station.kind).station === 'forge' && item.durability && (pick.grid === 'bag' || pick.grid === 'worn');
    if (forging) act('enhance', () => g.enhanceItem(this.at(pick)!), true);
    // Crafting shortcut: everything this item goes into.
    const uses = RECIPES.filter((r) => stack.id in r.cost).slice(0, 4);
    if (pick.grid === 'bag') act('drop', () => {
      g.discard(g.state.bag, index, stack.n);
      this.pick = null;
    });
    return h('section', { class: 'right', data: { scroll: 'right' } },
      h('div', { class: 'title' }, icon, h('div', {}, h('strong', { data: { rarity: item.rarity } }, item.name + (stack.plus ? ` +${stack.plus}` : '')), h('small', {}, `${t(`cat_${item.category}`)}${item.level && item.level > 1 ? ` · Lv.${item.level}` : ''} · ${(item.weight * stack.n).toFixed(1)} kg`))),
      item.level && item.level > g.level ? h('p', { class: 'bad' }, `${t('needLevel')} · Lv.${item.level}`) : null,
      item.durability && stack.d !== undefined ? h('p', { class: broken(stack) ? 'bad' : '' }, `${t('durability')} ${Math.ceil(stack.d)} / ${item.durability}`) : null,
      this.stats(item, stack, rival),
      item.note ? h('p', { class: 'hint' }, item.note) : null,
      mend ? h('p', { class: 'hint' }, `${t('repair')}: ${price(mend)}`) : null,
      forging ? h('p', { class: 'hint' }, `${t('enhance')}: ${price(enhanceCost(stack))}`) : null,
      h('div', { class: 'choice' }, ...actions),
      uses.length > 0 ? h('div', { class: 'links' }, ...uses.map((r) => h('button', { on: () => { [this.tab, this.recipe, this.craftGroup, this.query] = ['craft', r, r.group, '']; this.stale = true; } }, `${itemOf(r.out).name} ›`))) : null);
  }

  /** Swaps a tool into the hand from deeper in the bag. */
  private toHand(index: number): void {
    const g = this.game();
    moveStack(g.state.bag, index, g.state.bag, g.state.selected);
    this.pick = { grid: 'bag', key: String(g.state.selected) };
    g.touch();
  }

  private split(index: number): void {
    const g = this.game();
    const free = g.state.bag.indexOf(null);
    const stack = g.state.bag[index];
    if (free < 0 || !stack) return this.tell('bagFull', 'bad');
    moveStack(g.state.bag, index, g.state.bag, free, Math.floor(stack.n / 2));
    g.touch();
  }

  private costList(cost: Cost, times = 1): HTMLElement {
    const { bag } = this.game().state;
    return h('ul', { class: 'cost' }, ...Object.entries(cost).map(([id, n]) => {
      const icon = h('i');
      this.icons.paint(icon, id);
      const have = countOf(bag, id);
      return h('li', { class: have >= n * times ? '' : 'short' }, icon, h('span', {}, itemOf(id).name), h('b', {}, `${have}/${n * times}`));
    }));
  }

  private crafts(): HTMLElement[] {
    const g = this.game();
    const wanted = this.query.trim().toLowerCase();
    const listed = RECIPES.filter((r) => (wanted ? itemOf(r.out).name.toLowerCase().includes(wanted) : r.group === this.craftGroup))
      .map((r) => ({ r, ready: affords(g.state.bag, r.cost) && r.bench <= g.bench }))
      .sort((a, b) => Number(b.ready) - Number(a.ready) || a.r.bench - b.r.bench || (itemOf(a.r.out).tier ?? -1) - (itemOf(b.r.out).tier ?? -1));
    if (!this.recipe || !listed.some((e) => e.r === this.recipe)) this.recipe = listed[0]?.r ?? null;
    const r = this.recipe;
    const bench = this.station && pieceOf(this.station.kind).station === 'workbench' ? this.station : null;
    const next = bench && pieceOf(bench.kind).upgrades?.[bench.grade];
    const side: Child[] = [];
    if (r) {
      const item = itemOf(r.out);
      const icon = h('i', { class: 'big', data: { rarity: item.rarity } });
      this.icons.paint(icon, r.out);
      const most = Math.min(...Object.entries(r.cost).map(([id, n]) => Math.floor(countOf(g.state.bag, id) / n)));
      const slot = slotFor(g.state.equipment, r.out);
      const make = (label: TextKey, n: number, primary = false): HTMLElement => h('button', { class: primary ? 'plain primary' : 'plain', disabled: most < Math.min(n, 1) || r.bench > g.bench, on: () => g.craft(r, n) }, t(label));
      side.push(
        h('div', { class: 'title' }, icon, h('div', {}, h('strong', { data: { rarity: item.rarity } }, item.name + (r.n > 1 ? ` x${r.n}` : '')), h('small', {}, `${t('owned')} ${countOf(g.state.bag, r.out)}${item.level && item.level > 1 ? ` · Lv.${item.level}` : ''}`))),
        r.bench > g.bench ? h('p', { class: 'bad' }, `${t('benchLevel')} Lv.${r.bench}`) : null,
        this.costList(r.cost),
        h('div', { class: 'choice' }, make('craft', 1, true), item.stack > 1 && make('makeFive', 5), item.stack > 1 && make('max', Math.max(1, most))),
        this.stats(item, null, slot ? g.state.equipment[slot] : null), item.note ? h('p', { class: 'hint' }, item.note) : null);
    }
    return [
      h('section', { class: 'middle' }, h('div', { class: 'tools' }, this.searchField(), h('span', { class: 'bench' }, `${t('benchLevel')}: ${g.bench ? `Lv.${g.bench}` : '—'}`)),
        this.chips(CRAFTS, 'grp_', this.craftGroup, (v) => { [this.craftGroup, this.recipe, this.query] = [v, null, '']; }),
        h('div', { class: 'list', data: { scroll: 'list' } }, ...listed.map(({ r: e, ready }) => this.entry(e.out, itemOf(e.out).name, e.bench > g.bench ? `${t('benchLevel')} Lv.${e.bench}` : '', ready, e === r, () => { this.recipe = e; this.stale = true; })), listed.length === 0 && h('p', { class: 'hint' }, t('emptyList')))),
      h('section', { class: 'right', data: { scroll: 'right' } }, ...side),
      ...(bench ? [this.care(bench, next ? { name: next.name, cost: next.cost } : null)] : []),
    ];
  }

  private entry(icon: string, name: string, note: string, ready: boolean, active: boolean, on: () => void): HTMLElement {
    const picture = h('i');
    this.icons.paint(picture, icon);
    const b = h('button', { class: ready ? 'entry' : 'entry poor', on }, picture, h('span', {}, name, note ? h('small', {}, note) : null));
    b.setAttribute('aria-pressed', String(active));
    return b;
  }

  /** Upgrade, repair and removal of the station that is open. */
  private care(b: Building, next: { name: string; cost: Cost } | null): HTMLElement {
    const g = this.game();
    const p = pieceOf(b.kind);
    const run = (how: 'dismantle' | 'mend' | 'upgrade'): void => {
      if (g.alter(b, how) && how === 'dismantle') this.handlers.show(false);
      this.stale = true;
    };
    return h('footer', {},
      h('span', {}, h('strong', {}, p.upgrades?.[b.grade - 1]?.name ?? p.name), next ? h('small', {}, `${t('upgradeIt')}: ${next.name} (${Object.entries(next.cost).map(([id, n]) => `${itemOf(id).name} ${countOf(g.state.bag, id)}/${n}`).join(', ')})`) : null),
      h('div', { class: 'choice' }, next && h('button', { class: 'plain primary', disabled: !affords(g.state.bag, next.cost), on: () => run('upgrade') }, t('upgradeIt')), b.health < p.health && h('button', { class: 'plain', on: () => run('mend') }, t('repair')), h('button', { class: 'plain', on: () => run('dismantle') }, t('dismantle'))));
  }

  private pieces(): HTMLElement[] {
    const g = this.game();
    const wanted = this.query.trim().toLowerCase();
    const listed = [...PIECES.values()].filter((p) => (wanted ? p.name.toLowerCase().includes(wanted) : p.group === this.pieceGroup));
    if (!this.piece || !listed.includes(this.piece)) this.piece = listed[0] ?? null;
    const p = this.piece;
    const side: Child[] = [];
    if (p) {
      const icon = h('i', { class: 'big' });
      this.icons.paint(icon, `piece:${p.id}`);
      side.push(
        h('div', { class: 'title' }, icon, h('div', {}, h('strong', {}, p.name), h('small', {}, `${t('durability')} ${p.health}${p.slots ? ` · ${p.slots} ${t('a_slots')}` : ''}`))),
        p.bench > g.bench ? h('p', { class: 'bad' }, `${t('benchLevel')} Lv.${p.bench}`) : null,
        this.costList(priceOf(p.id)), p.note ? h('p', { class: 'hint' }, p.note) : null,
        h('div', { class: 'choice' }, h('button', { class: 'plain primary', disabled: p.bench > g.bench, on: () => { g.setMode({ type: 'place', kind: p.id, turn: 0, single: false, at: null }); this.handlers.leave(); } }, t('place'))));
    }
    return [
      h('section', { class: 'middle' }, h('div', { class: 'tools' }, this.searchField(), h('button', { on: () => { g.setMode({ type: 'edit', target: null }); this.handlers.leave(); } }, t('modify')), h('span', { class: 'bench' }, `${t('benchLevel')}: ${g.bench ? `Lv.${g.bench}` : '—'}`)),
        this.chips(GROUPS, 'grp_', this.pieceGroup, (v) => { [this.pieceGroup, this.piece, this.query] = [v, null, '']; }),
        h('div', { class: 'list', data: { scroll: 'list' } }, ...listed.map((e) => this.entry(`piece:${e.id}`, e.name, e.bench > g.bench ? `${t('benchLevel')} Lv.${e.bench}` : '', affords(g.state.bag, priceOf(e.id)) && e.bench <= g.bench, e === p, () => { this.piece = e; this.stale = true; })))),
      h('section', { class: 'right', data: { scroll: 'right' } }, ...side),
    ];
  }

  private stable(): HTMLElement[] {
    const g = this.game();
    const { mounts, riding, bag } = g.state;
    if (mounts.length === 0) return [h('section', { class: 'middle' }, h('p', { class: 'hint' }, t('noMounts')))];
    const feed = [...new Set(bag.flatMap((s) => (s && itemOf(s.id).feed ? [s.id] : [])))];
    const meter = (label: TextKey, value: number, max: number): HTMLElement => {
      const fill = h('i');
      fill.style.transform = `scaleX(${Math.max(0, Math.min(1, value / max))})`;
      return h('div', { class: 'meter' }, h('span', {}, t(label)), h('span', { class: 'bar' }, fill), h('span', {}, `${Math.round(value)}/${Math.round(max)}`));
    };
    return [h('section', { class: 'middle list', data: { scroll: 'mounts' } }, ...mounts.map((m) => {
      const kind = MOUNTS[m.kind];
      const active = riding[kind.class] === m.kind || (m.kind === 'lion' && riding.ground === 'lion');
      const order = this.handlers.orderOf(m.kind);
      return h('article', { class: 'mount' },
        h('div', { class: 'title' }, h('div', {}, h('strong', { data: { rarity: kind.rarity } }, kind.name), h('small', {}, `Lv.${m.level} · ${kind.class} · ${kind.speed} m/s · +${kind.carry} kg${active ? ` · ${t('active')}` : ''}`))),
        h('p', { class: 'hint' }, kind.ability),
        meter('a_health', m.health, kind.health), meter('a_stamina', m.stamina, kind.stamina), meter('loyalty', m.loyalty, 100), meter('hunger', m.hunger, 100), meter('level', m.xp, mountXpFor(m.level)),
        h('div', { class: 'choice' },
          !active && h('button', { class: 'plain primary', on: () => { this.handlers.steed(m.kind); this.stale = true; } }, t('ride')),
          ...(active && kind.class !== 'aquatic' ? (['follow', 'stay', 'wander', 'dismiss'] as const).map((o) => {
            const b = h('button', { class: 'plain', on: () => { this.handlers.order(o, m.kind); this.stale = true; } }, t(o === 'follow' && order === null ? 'summon' : o));
            b.setAttribute('aria-pressed', String(order === o));
            return b;
          }) : []),
          ...feed.map((id) => h('button', { class: 'plain', on: () => { this.handlers.feedMount(m.kind, id); this.stale = true; } }, `${t('feed')} ${itemOf(id).name} (${countOf(bag, id)})`))));
    }))];
  }

  /** Containers on one side, the bag on the other; fires show their work instead. */
  private workplace(): HTMLElement[] {
    const g = this.game();
    const b = this.station;
    if (!b) return [];
    const p = pieceOf(b.kind);
    const bag = h('section', { class: 'middle' }, this.bagTools(), this.grid('bag', g.state.bag, this.matches), this.bagWeight());
    if (b.slots) {
      const box = b.slots;
      return [
        h('section', { class: 'middle' },
          h('div', { class: 'tools' }, h('strong', {}, `${p.name} ${box.filter(Boolean).length}/${box.length}`), h('button', { on: () => { this.storeMatching(box); } }, t('storeAll')), h('button', { on: () => { for (let i = 0; i < box.length; i++) transfer(box, i, g.state.bag); g.touch(); this.refreshShelf(b); } }, t('takeAll')), h('button', { on: () => { sortSlots(box); g.touch(); } }, t('sort'))),
          this.grid('box', box, this.matches), h('div', { class: 'burden' }, h('span', {}, `${t('weight')} ${weightOf(box).toFixed(1)} kg`))),
        bag, this.details(), this.care(b, null),
      ];
    }
    const f = b.fire;
    if (!f) return [bag, this.details(), this.care(b, null)];
    const list = PROCESSES.filter((e) => e.stations.includes(p.station!));
    const job = f.queue[0] && PROCESS_BY_ID.get(f.queue[0].key);
    const bar = (share: number, cls = ''): HTMLElement => {
      const fill = h('i');
      fill.style.transform = `scaleX(${Math.max(0, Math.min(1, share))})`;
      return h('div', { class: `bar ${cls}` }, fill);
    };
    const fuels = [...new Set(g.state.bag.flatMap((s) => (s && itemOf(s.id).fuel ? [s.id] : [])))];
    return [
      h('section', { class: 'middle' }, h('div', { class: 'list', data: { scroll: 'jobs' } }, ...list.map((e) => {
        const ready = affords(g.state.bag, e.cost) && e.level <= g.level;
        const icon = h('i');
        this.icons.paint(icon, e.out);
        const most = Math.min(...Object.entries(e.cost).map(([id, n]) => Math.floor(countOf(g.state.bag, id) / n)));
        return h('div', { class: ready ? 'entry job' : 'entry job poor' }, icon,
          h('span', {}, `${itemOf(e.out).name}${e.n > 1 ? ` x${e.n}` : ''}`, h('small', {}, `${Object.entries(e.cost).map(([id, n]) => `${itemOf(id).name} ${countOf(g.state.bag, id)}/${n}`).join(', ')} · ${e.time}s${e.level > g.level ? ` · Lv.${e.level}` : ''}`)),
          h('button', { class: 'plain', disabled: !ready, on: () => g.smelt(b, e, 1) }, t('makeOne')), h('button', { class: 'plain', disabled: !ready, on: () => g.smelt(b, e, Math.max(1, most)) }, t('max')));
      }))),
      h('section', { class: 'right fire', data: { scroll: 'right' } },
        h('div', { class: 'gauge' }, this.slot('fuel', '0', f.fuel, false), h('div', {}, h('strong', {}, f.heat > 0 ? `${t('fueled')} ${Math.ceil(f.heat)} s` : t(f.fuel ? 'fuel' : 'emptyFuel')), bar(f.lit > 0 ? f.heat / f.lit : 0, 'heat'))),
        h('div', { class: 'choice' }, ...fuels.map((id) => h('button', { class: 'plain', on: () => g.fuel(b, g.state.bag.findIndex((s) => s?.id === id)) }, `+ ${itemOf(id).name} (${countOf(g.state.bag, id)})`)), f.fuel && h('button', { class: 'plain', on: () => g.unfuel(b) }, t('takeOut'))),
        h('strong', {}, t('queue')), job ? bar(f.progress / job.time) : null,
        h('div', { class: 'choice' }, ...f.queue.map((q, i) => h('button', { class: 'plain', title: t('cancel'), on: () => g.cancelSmelt(b, i) }, `${itemOf(PROCESS_BY_ID.get(q.key)!.out).name} x${q.left} ✕`))),
        h('strong', {}, t('output')), this.grid('out', f.out), h('button', { class: 'plain primary', disabled: !f.out.some(Boolean), on: () => g.collect(b) }, t('takeAll'))),
      this.care(b, null),
    ];
  }

  private storeMatching(box: Slots): void {
    const { bag } = this.game().state;
    const known = new Set(box.flatMap((s) => (s ? [s.id] : [])));
    for (let i = HOTBAR; i < bag.length; i++) if (bag[i] && (known.size === 0 || known.has(bag[i]!.id))) transfer(bag, i, box);
    this.game().touch();
    if (this.station) this.refreshShelf(this.station);
  }

  private refreshShelf(b: Building): void {
    if (b.kind === 'weaponRack' || b.kind === 'armorStand') this.game().buildings.refresh(b);
  }

  // ---- drag and drop ------------------------------------------------------------------------------------------------------------

  private pickAt(target: EventTarget | null): { pick: Pick; el: HTMLElement } | null {
    const el = target instanceof Element ? target.closest<HTMLElement>('.slot[data-grid]') : null;
    return el ? { pick: { grid: el.dataset.grid as Grid, key: el.dataset.key! }, el } : null;
  }

  private press(e: PointerEvent): void {
    const found = this.pickAt(e.target);
    if (!found || this.pending || this.drag) return;
    const begin = (): void => { if (this.pending) this.lift(e.pointerId, this.pending.x, this.pending.y); };
    this.pending = { ...found, x: e.clientX, y: e.clientY, pointer: e.pointerId, timer: e.pointerType === 'mouse' ? 0 : window.setTimeout(begin, HOLD_MS) };
  }

  private lift(pointer: number, x: number, y: number): void {
    const p = this.pending!;
    const stack = this.at(p.pick);
    clearTimeout(p.timer);
    this.pending = null;
    if (!stack) return;
    const ghost = h('div', { class: 'slot ghost' });
    this.fill(ghost, stack);
    document.body.append(ghost);
    this.drag = { pick: p.pick, ghost, pointer };
    p.el.classList.add('lifted');
    navigator.vibrate?.(8);
    this.follow(x, y);
  }

  private follow(x: number, y: number): void {
    if (this.drag) this.drag.ghost.style.transform = `translate(${x}px, ${y}px) translate(-50%, -60%)`;
  }

  private move(e: PointerEvent): void {
    const p = this.pending;
    if (p && e.pointerId === p.pointer && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 7) {
      if (e.pointerType === 'mouse') this.lift(e.pointerId, e.clientX, e.clientY);
      else {
        // Moving before the hold is over means the list is being scrolled.
        clearTimeout(p.timer);
        this.pending = null;
      }
    }
    if (this.drag?.pointer === e.pointerId) this.follow(e.clientX, e.clientY);
  }

  private release(e: PointerEvent): void {
    if (this.pending?.pointer === e.pointerId) {
      const { pick, timer } = this.pending;
      clearTimeout(timer);
      this.pending = null;
      this.tap(pick, e.shiftKey);
      return;
    }
    if (this.drag?.pointer !== e.pointerId) return;
    const from = this.drag.pick;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    this.cancelDrag();
    const to = this.pickAt(under);
    if (to) this.shift(from, to.pick);
    else if (under === this.panel && from.grid === 'bag') {
      const g = this.game();
      g.discard(g.state.bag, Number(from.key), Infinity);
    }
    this.game().touch();
  }

  private cancelDrag(): void {
    clearTimeout(this.pending?.timer);
    this.pending = null;
    this.drag?.ghost.remove();
    this.drag = null;
    this.stale = true;
  }

  private tap(pick: Pick, quick: boolean): void {
    const key = pick.grid + pick.key;
    const now = performance.now();
    const twice = key === this.lastTap.key && now - this.lastTap.at < 340;
    this.lastTap = { key, at: twice ? 0 : now };
    if ((twice || quick) && this.at(pick)) this.quick(pick);
    else this.pick = pick;
    this.stale = true;
  }

  /** The obvious thing to do with a stack: into the open box, onto the body, or out of either. */
  private quick(pick: Pick): void {
    const g = this.game();
    const { slots, index } = this.slots(pick.grid, pick.key);
    const stack = slots[index];
    if (!stack) return;
    const item = itemOf(stack.id);
    if (pick.grid === 'worn') g.unequip(pick.key as EquipSlot);
    else if (pick.grid === 'fuel') g.unfuel(this.station!);
    else if (pick.grid === 'out') g.collect(this.station!);
    else if (pick.grid === 'box') {
      if (!transfer(slots, index, g.state.bag)) this.tell('bagFull', 'bad');
    } else if (this.tab === 'station' && this.station?.slots) {
      if (!transfer(slots, index, this.station.slots)) this.tell('out_full', 'bad');
    } else if (this.tab === 'station' && this.station?.fire && item.fuel) g.fuel(this.station, index);
    else if (item.slot) g.equip(index);
    else if (item.gear && index >= HOTBAR) this.toHand(index);
    else if (item.food) g.use(index);
    if (this.station) this.refreshShelf(this.station);
    g.touch();
  }

  private shift(from: Pick, to: Pick): void {
    const g = this.game();
    if (from.grid === to.grid && from.key === to.key) return;
    const [a, b] = [this.slots(from.grid, from.key), this.slots(to.grid, to.key)];
    const stack = a.slots[a.index];
    if (!stack) return;
    if (to.grid === 'worn') {
      if (from.grid === 'bag') g.equip(a.index, to.key as EquipSlot);
      else if (from.grid === 'worn' && fits(stack.id, to.key as EquipSlot)) {
        const e = g.state.equipment;
        [e[from.key as EquipSlot], e[to.key as EquipSlot]] = [e[to.key as EquipSlot], stack];
      }
    } else if (from.grid === 'worn') {
      if (to.grid === 'bag') g.unequip(from.key as EquipSlot, b.index);
    } else if (to.grid === 'fuel') {
      if (from.grid === 'bag') g.fuel(this.station!, a.index);
    } else if (from.grid === 'fuel') g.unfuel(this.station!);
    else if (from.grid === 'out') g.collect(this.station!);
    else if (to.grid !== 'out') moveStack(a.slots, a.index, b.slots, b.index);
    if (to.grid === 'bag' || to.grid === 'box') this.pick = to;
    if (this.station) this.refreshShelf(this.station);
  }
}
