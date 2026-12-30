import { MOUNTS, newMount, type Mount, type MountId } from './beasts';
import { addStack, affords, BAG_SLOTS, broken, countOf, emptySlots, HOTBAR, MAX_PLUS, newStack, parseSlots, parseStack, transact, weightOf, type Cost, type Slots, type Stack } from './inventory';
import { EQUIP_SLOTS, itemOf, pieceId, type EquipSlot } from './items';
import { CELL, dependents, KITS, pieceOf, PIECES, REFUND, type Placed, type Placement } from './pieces';
import type { Recipe } from './recipes';
import { newFire, parseFire, type Fire } from './stations';
import { attributesOf, emptyEquipment, type Equipment } from './stats';

export const SURVIVAL_VERSION = 1;

export interface Building extends Placed { slots?: Slots; fire?: Fire }
export interface Loose { id: number; stack: Stack; x: number; y: number; z: number; /** Epoch milliseconds after which it is gone. */ until: number }

/** Everything the survival systems own for one character: plain data, saved as it is. */
export interface SurvivalState {
  version: number;
  /** Characters from before the survival age keep the flight and the steeds they already had. */
  veteran: boolean;
  bag: Slots;
  selected: number;
  equipment: Equipment;
  /** Harvested nodes and defeated guardians, with the time they return (epoch ms). */
  gone: Record<string, number>;
  buildings: Building[];
  loose: Loose[];
  mounts: Mount[];
  riding: { ground: MountId | null; flying: MountId | null; aquatic: MountId | null };
  bed: number | null;
  /** Seconds of protection from the cold left. */
  warm: number;
  autoLoot: boolean;
  /** First-time tips and goals already behind the player. */
  goals: string[];
  tally: Record<string, number>;
  nextId: number;
}

export const createSurvival = (veteran = false): SurvivalState => ({
  version: SURVIVAL_VERSION, veteran, bag: emptySlots(BAG_SLOTS), selected: 0, equipment: emptyEquipment(), gone: {}, buildings: [], loose: [], mounts: [],
  riding: { ground: null, flying: null, aquatic: null }, bed: null, warm: 0, autoLoot: true, goals: [], tally: {}, nextId: 1,
});

const num = (v: unknown, fallback = 0): number => (Number.isFinite(v) ? (v as number) : fallback);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Rebuilds a state from storage field by field; damaged parts are dropped, the rest survives. */
export function parseSurvival(value: unknown, now: number, veteran: boolean): SurvivalState {
  const s = createSurvival(veteran);
  const v = value as Partial<SurvivalState> | null | undefined;
  if (!v || typeof v !== 'object' || v.version !== SURVIVAL_VERSION) return s;
  s.veteran = v.veteran === true;
  const worn = record(v.equipment);
  for (const slot of EQUIP_SLOTS) {
    const stack = parseStack(worn[slot]);
    if (stack && fits(stack.id, slot)) s.equipment[slot] = stack;
  }
  s.bag = parseSlots(v.bag, BAG_SLOTS + attributesOf(s.equipment).slots);
  s.selected = Math.min(HOTBAR - 1, Math.max(0, Math.floor(num(v.selected))));
  for (const [key, until] of Object.entries(record(v.gone))) if (num(until) > now) s.gone[key] = until as number;
  for (const raw of list(v.buildings)) {
    const b = raw as Partial<Building>;
    const piece = typeof b?.kind === 'string' ? PIECES.get(b.kind) : undefined;
    if (!piece || ![b.id, b.x, b.y, b.z, b.rot].every(Number.isFinite)) continue;
    s.buildings.push({
      id: b.id!, kind: piece.id, x: b.x!, y: b.y!, z: b.z!, rot: b.rot!, level: num(b.level), health: Math.min(piece.health, num(b.health, piece.health)), grade: Math.max(1, Math.min(piece.upgrades?.length ?? 1, num(b.grade, 1))),
      ...(piece.door && { open: b.open === true }), ...(piece.slots && { slots: parseSlots(b.slots, piece.slots) }), ...withFire(parseFire(b.fire, piece.id, now)),
    });
  }
  for (const raw of list(v.loose)) {
    const l = raw as Partial<Loose>;
    const stack = parseStack(l?.stack);
    if (stack && [l.id, l.x, l.y, l.z].every(Number.isFinite) && num(l.until) > now) s.loose.push({ id: l.id!, stack, x: l.x!, y: l.y!, z: l.z!, until: l.until! });
  }
  for (const raw of list(v.mounts)) {
    const m = raw as Partial<Mount>;
    if (!m || !(m.kind! in MOUNTS) || s.mounts.some((o) => o.kind === m.kind)) continue;
    const base = newMount(m.kind!);
    s.mounts.push({ kind: base.kind, level: Math.max(1, num(m.level, 1)), xp: num(m.xp), loyalty: num(m.loyalty, 30), health: num(m.health, base.health), stamina: num(m.stamina, base.stamina), hunger: num(m.hunger) });
  }
  const riding = record(v.riding);
  for (const c of ['ground', 'flying', 'aquatic'] as const) s.riding[c] = s.mounts.find((m) => m.kind === riding[c] && (MOUNTS[m.kind].class === c || (c === 'ground' && m.kind === 'lion')))?.kind ?? null;
  s.bed = s.buildings.some((b) => b.id === v.bed) ? v.bed! : null;
  s.warm = Math.max(0, num(v.warm));
  s.autoLoot = v.autoLoot !== false;
  s.goals = list(v.goals).filter((g): g is string => typeof g === 'string');
  s.tally = Object.fromEntries(Object.entries(record(v.tally)).filter((e): e is [string, number] => Number.isFinite(e[1])));
  s.nextId = Math.max(1, num(v.nextId, 1), ...s.buildings.map((b) => b.id + 1), ...s.loose.map((l) => l.id + 1));
  return s;
}
const withFire = (fire: Fire | undefined): { fire?: Fire } => (fire ? { fire } : {});

export const heldStack = (s: SurvivalState): Stack | null => s.bag[s.selected] ?? null;
export const loadOf = (s: SurvivalState): number => weightOf(s.bag) + weightOf(Object.values(s.equipment));

export type Outcome = 'ok' | 'materials' | 'space' | 'bench' | 'level' | 'support' | 'full' | 'occupied';

/** Crafts up to `times` batches; every batch is paid and stored as one transaction. */
export function craft(s: SurvivalState, r: Recipe, bench: number, times = 1): { made: number; outcome: Outcome } {
  if (r.bench > bench) return { made: 0, outcome: 'bench' };
  let made = 0;
  while (made < times) {
    if (!affords(s.bag, r.cost)) return { made, outcome: made ? 'ok' : 'materials' };
    if (!transact(s.bag, r.cost, [newStack(r.out, r.n)])) return { made, outcome: made ? 'ok' : 'space' };
    made++;
  }
  s.tally[r.out] = (s.tally[r.out] ?? 0) + made * r.n;
  return { made, outcome: 'ok' };
}

export const fits = (id: string, slot: EquipSlot): boolean => {
  const own = itemOf(id).slot;
  return own === slot || (own === 'ring' && (slot === 'ring1' || slot === 'ring2'));
};
export function slotFor(equipment: Equipment, id: string): EquipSlot | null {
  const { slot } = itemOf(id);
  return !slot ? null : slot !== 'ring' ? slot : equipment.ring1 && !equipment.ring2 ? 'ring2' : 'ring1';
}

/** Keeps the bag as large as the worn storage rings allow; refuses when that would spill something. */
function resizeBag(s: SurvivalState, equipment: Equipment, bag: Slots): boolean {
  const size = BAG_SLOTS + attributesOf(equipment).slots;
  while (bag.length < size) bag.push(null);
  for (let i = bag.length - 1; i >= size; i--) {
    const extra = bag[i];
    bag.pop();
    if (extra && addStack(bag, extra)) return false;
  }
  s.equipment = equipment;
  s.bag = bag;
  return true;
}

export function equip(s: SurvivalState, index: number, level: number, to?: EquipSlot): Outcome {
  const stack = s.bag[index];
  const slot = stack && (to && fits(stack.id, to) ? to : slotFor(s.equipment, stack.id));
  if (!stack || !slot) return 'occupied';
  if ((itemOf(stack.id).level ?? 1) > level) return 'level';
  const bag = s.bag.map((b) => b && { ...b });
  bag[index] = s.equipment[slot];
  return resizeBag(s, { ...s.equipment, [slot]: { ...stack } }, bag) ? 'ok' : 'space';
}

export function unequip(s: SurvivalState, slot: EquipSlot, index?: number): Outcome {
  const stack = s.equipment[slot];
  if (!stack) return 'occupied';
  const bag = s.bag.map((b) => b && { ...b });
  if (index !== undefined && !bag[index]) bag[index] = { ...stack };
  else if (addStack(bag, stack)) return 'space';
  return resizeBag(s, { ...s.equipment, [slot]: null }, bag) ? 'ok' : 'space';
}

/** Units of its material an item needs to be as good as new. */
export function repairCost(stack: Stack): Cost | null {
  const { durability, repair, tier = 0 } = itemOf(stack.id);
  if (!durability || !repair || stack.d === undefined || stack.d >= durability) return null;
  return { [repair]: Math.max(1, Math.ceil((1 - stack.d / durability) * (tier > 0 && repair.endsWith('Ingot') ? 2 : 4))) };
}
export function repair(s: SurvivalState, stack: Stack, bench: number): Outcome {
  const cost = repairCost(stack);
  if (!cost) return 'occupied';
  if (bench < 1) return 'bench';
  if (!affords(s.bag, cost)) return 'materials';
  const { durability } = itemOf(stack.id);
  // The transaction replaces every bag stack, so the item is addressed by place, not by reference.
  const index = s.bag.indexOf(stack);
  transact(s.bag, cost);
  (index >= 0 ? s.bag[index]! : stack).d = durability;
  return 'ok';
}

export const enhanceCost = (stack: Stack): Cost => {
  const next = (stack.plus ?? 0) + 1;
  return { beastCore: next, ...(next > 2 && { spiritCrystal: next - 1 }), ...(next > 4 && { ancientJade: 2 }) };
};
export function enhance(s: SurvivalState, stack: Stack): Outcome {
  if (!itemOf(stack.id).durability || (stack.plus ?? 0) >= MAX_PLUS) return 'full';
  const index = s.bag.indexOf(stack);
  if (!transact(s.bag, enhanceCost(stack))) return 'materials';
  const target = index >= 0 ? s.bag[index]! : stack;
  target.plus = (target.plus ?? 0) + 1;
  return 'ok';
}

/** Wears an item down; returns true at the moment it breaks. */
export function wear(stack: Stack | null, amount: number): boolean {
  if (!stack || stack.d === undefined || broken(stack)) return false;
  stack.d = Math.max(0, stack.d - amount);
  return stack.d === 0;
}

const isKit = (kind: string): boolean => (KITS as readonly string[]).includes(kind);
/** What placing a piece takes from the bag: its kit when there is one, raw materials otherwise. */
export const priceOf = (kind: string): Cost => (isKit(kind) ? { [kind]: 1 } : pieceOf(kind).cost);

export function build(s: SurvivalState, kind: string, at: Placement, bench: number, now: number): Building | Outcome {
  const piece = pieceOf(kind);
  if (at.refusal) return 'support';
  if (piece.bench > bench) return 'bench';
  if (!transact(s.bag, priceOf(kind))) return 'materials';
  const b: Building = {
    id: s.nextId++, kind, x: at.x, y: at.y, z: at.z, rot: at.rot, level: at.level, health: piece.health, grade: 1,
    ...(piece.door && { open: false }), ...(piece.slots && { slots: emptySlots(piece.slots) }), ...withFire(parseFire({ ...newFire(now, kind === 'campfire' ? 240 : 0), heat: kind === 'campfire' ? 240 : 0 }, kind, now)),
  };
  s.buildings.push(b);
  s.tally[kind] = (s.tally[kind] ?? 0) + 1;
  return b;
}

/** Everything upgrades and materials put into a building. */
function valueOf(b: Building): Record<string, number> {
  const piece = pieceOf(b.kind);
  const total: Record<string, number> = { ...piece.cost };
  for (const { cost } of piece.upgrades?.slice(0, b.grade) ?? []) for (const [id, n] of Object.entries(cost)) total[id] = (total[id] ?? 0) + n;
  return total;
}

export function dismantle(s: SurvivalState, b: Building): Outcome {
  if (b.slots?.some(Boolean) || b.fire?.out.some(Boolean) || b.fire?.queue.length) return 'occupied';
  if (dependents(b, s.buildings).length) return 'support';
  const whole = isKit(b.kind) && b.grade === 1 && b.health >= pieceOf(b.kind).health;
  const gain: Stack[] = whole ? [{ id: b.kind, n: 1 }] : Object.entries(valueOf(b)).map(([id, n]) => ({ id, n: Math.floor(n * REFUND) })).filter((g) => g.n > 0);
  if (b.fire?.fuel) gain.push(b.fire.fuel);
  if (!transact(s.bag, {}, gain)) return 'space';
  s.buildings.splice(s.buildings.indexOf(b), 1);
  if (s.bed === b.id) s.bed = null;
  return 'ok';
}

export function upgrade(s: SurvivalState, b: Building, bench: number): Outcome {
  const next = pieceOf(b.kind).upgrades?.[b.grade];
  if (!next) return 'full';
  if (next.bench > bench) return 'bench';
  if (!transact(s.bag, next.cost)) return 'materials';
  b.grade++;
  s.tally.upgrade = Math.max(s.tally.upgrade ?? 1, b.grade);
  return 'ok';
}

export function mend(s: SurvivalState, b: Building): Outcome {
  const piece = pieceOf(b.kind);
  if (b.health >= piece.health) return 'full';
  const [id, n] = Object.entries(piece.cost)[0]!;
  if (!transact(s.bag, { [id]: Math.max(1, Math.ceil(n * 0.5 * (1 - b.health / piece.health))) })) return 'materials';
  b.health = piece.health;
  return 'ok';
}

export const markGone = (s: SurvivalState, key: string, minutes: number, now: number): void => { s.gone[key] = now + minutes * 60_000; };

/** Highest workbench within reach. */
export function benchNear(s: SurvivalState, x: number, z: number, reach = 7): number {
  return s.buildings.reduce((best, b) => (b.kind === 'workbench' && Math.hypot(b.x - x, b.z - z) < reach ? Math.max(best, b.grade) : best), 0);
}
export const comfortNear = (s: SurvivalState, x: number, y: number, z: number): number =>
  Math.min(12, s.buildings.reduce((sum, b) => sum + (Math.abs(b.y - y) < 2 && Math.hypot(b.x - x, b.z - z) < CELL * 2 ? pieceOf(b.kind).comfort ?? 0 : 0), 0));

/** First steps offered one after another; each is checked against what the player really has or did. */
export interface Goal { id: string; done(s: SurvivalState): boolean; progress?(s: SurvivalState): readonly [number, number] }
const own = (id: string, n: number): Pick<Goal, 'done' | 'progress'> => ({ done: (s) => countOf(s.bag, id) >= n, progress: (s) => [Math.min(n, countOf(s.bag, id)), n] });
const did = (id: string, n = 1): Pick<Goal, 'done'> => ({ done: (s) => (s.tally[id] ?? 0) >= n });
export const GOALS: readonly Goal[] = [
  { id: 'gBranches', done: (s) => countOf(s.bag, 'wood') >= 3 || countOf(s.bag, 'branch') >= 9 || (s.tally.stoneAxe ?? 0) > 0, progress: (s) => [Math.min(9, countOf(s.bag, 'branch') + 3 * countOf(s.bag, 'wood')), 9] },
  { id: 'gStones', done: (s) => countOf(s.bag, 'rock') >= 5 || (s.tally.stoneAxe ?? 0) > 0, progress: (s) => [Math.min(5, countOf(s.bag, 'rock')), 5] },
  { id: 'gAxe', ...did('stoneAxe') }, { id: 'gWood', ...own('wood', 20) }, { id: 'gPickaxe', ...did('stonePickaxe') }, { id: 'gRock', ...own('rock', 20) }, { id: 'gWorkbench', ...did('workbench', 2) },
  { id: 'gCampfire', ...did('campfire', 2) }, { id: 'gShovel', ...did('stoneShovel') }, { id: 'gFurnace', ...did('furnace') }, { id: 'gIron', done: (s) => countOf(s.bag, 'ironIngot') >= 1 || (s.tally.smelted ?? 0) >= 1 }, { id: 'gBenchTwo', ...did('upgrade', 2) },
  { id: 'gSword', ...did(pieceId(1, 'sword')) }, { id: 'gArmor', done: (s) => (['helmet', 'chest', 'legs', 'boots'] as const).every((slot) => (itemOf(s.equipment[slot]?.id ?? 'wood').tier ?? -1) >= 1) },
  { id: 'gHouse', done: (s) => s.buildings.some((b) => pieceOf(b.kind).snap === 'base') && s.buildings.filter((b) => pieceOf(b.kind).snap === 'edge').length >= 4 && s.buildings.some((b) => pieceOf(b.kind).snap === 'roof') },
  { id: 'gStorage', done: (s) => s.buildings.some((b) => (b.slots?.length ?? 0) >= 40) }, { id: 'gMount', done: (s) => s.mounts.length > 0 },
];
