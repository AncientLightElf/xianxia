import { itemOf, ITEMS, type Category } from './items';

export interface Stack { id: string; n: number; /** Remaining durability. */ d?: number; /** Enhancement level. */ plus?: number }
export type Slots = (Stack | null)[];
export type Cost = Readonly<Record<string, number>>;

/** The first slots of the backpack double as the hotbar. */
export const HOTBAR = 9;
export const BAG_SLOTS = 30;

export const emptySlots = (n: number): Slots => Array.from({ length: n }, () => null);
export const newStack = (id: string, n = 1): Stack => {
  const { durability } = itemOf(id);
  return durability ? { id, n: 1, d: durability } : { id, n };
};

export const countOf = (slots: Slots, id: string): number => slots.reduce((sum, s) => sum + (s?.id === id ? s.n : 0), 0);
export const weightOf = (slots: Slots): number => slots.reduce((sum, s) => sum + (s ? itemOf(s.id).weight * s.n : 0), 0);
export const broken = (s: Stack | null | undefined): boolean => s?.d !== undefined && s.d <= 0;

/** Whether `b` may merge into `a`; worn or enhanced gear never does. */
const alike = (a: Stack, b: Stack): boolean => a.id === b.id && itemOf(a.id).stack > 1;

/** How many units of an item would still fit. */
export function roomFor(slots: Slots, id: string): number {
  const { stack } = itemOf(id);
  return slots.reduce((sum, s) => sum + (!s ? stack : s.id === id ? Math.max(0, stack - s.n) : 0), 0);
}

/** Puts as much as fits into the slots and returns what is left over, or null. */
export function addStack(slots: Slots, stack: Stack): Stack | null {
  const { stack: limit } = itemOf(stack.id);
  let { n } = stack;
  if (limit > 1) for (const s of slots) {
    if (!s || !alike(s, stack) || s.n >= limit) continue;
    const moved = Math.min(n, limit - s.n);
    s.n += moved;
    if ((n -= moved) === 0) return null;
  }
  for (let i = 0; i < slots.length && n > 0; i++) {
    if (slots[i]) continue;
    const moved = Math.min(n, limit);
    slots[i] = { ...stack, n: moved };
    n -= moved;
  }
  return n > 0 ? { ...stack, n } : null;
}

export const affords = (slots: Slots, cost: Cost): boolean => Object.entries(cost).every(([id, n]) => countOf(slots, id) >= n);

function take(slots: Slots, id: string, n: number): void {
  for (let i = slots.length - 1; i >= 0 && n > 0; i--) {
    const s = slots[i];
    if (s?.id !== id) continue;
    const used = Math.min(n, s.n);
    n -= used;
    if ((s.n -= used) === 0) slots[i] = null;
  }
}

/** All or nothing: pays `cost` and stores `gain`, or changes nothing and returns false. */
export function transact(slots: Slots, cost: Cost, gain: readonly Stack[] = []): boolean {
  if (!affords(slots, cost)) return false;
  const next = slots.map((s) => s && { ...s });
  for (const [id, n] of Object.entries(cost)) take(next, id, n);
  if (gain.some((g) => addStack(next, g))) return false;
  slots.splice(0, slots.length, ...next);
  return true;
}

/** Moves up to `n` units between two places: fills, merges or swaps. Returns whether anything changed. */
export function moveStack(from: Slots, i: number, to: Slots, j: number, n = Infinity): boolean {
  const a = from[i];
  if (!a || j < 0 || j >= to.length || (from === to && i === j)) return false;
  const b = to[j] ?? null;
  const amount = Math.min(n, a.n);
  if (!b || alike(b, a)) {
    const moved = b ? Math.min(amount, itemOf(a.id).stack - b.n) : amount;
    if (moved <= 0) return false;
    if (b) b.n += moved;
    else to[j] = { ...a, n: moved };
    if ((a.n -= moved) === 0) from[i] = null;
    return true;
  }
  if (amount < a.n) return false;
  from[i] = b;
  to[j] = a;
  return true;
}

/** Sends a whole stack to another container; whatever does not fit stays. */
export function transfer(from: Slots, i: number, to: Slots): boolean {
  const s = from[i];
  if (!s) return false;
  const rest = addStack(to, s);
  if (rest && rest.n === s.n) return false;
  from[i] = rest;
  return true;
}

const ORDER: readonly Category[] = ['weapon', 'tool', 'armor', 'accessory', 'structure', 'food', 'material', 'mineral', 'spirit'];

/** Merges and orders everything from `start` on, leaving the hotbar as the player arranged it. */
export function sortSlots(slots: Slots, start = 0): void {
  const loose = slots.slice(start).filter((s) => s !== null);
  const packed = emptySlots(slots.length - start);
  loose.sort((a, b) => {
    const [x, y] = [itemOf(a.id), itemOf(b.id)];
    return ORDER.indexOf(x.category) - ORDER.indexOf(y.category) || (y.tier ?? 0) - (x.tier ?? 0) || x.name.localeCompare(y.name) || b.n - a.n;
  });
  for (const s of loose) addStack(packed, s);
  slots.splice(start, packed.length, ...packed);
}

/** Rebuilds slots from storage, dropping anything that no longer exists. */
export function parseSlots(value: unknown, size: number): Slots {
  const out = emptySlots(size);
  if (!Array.isArray(value)) return out;
  value.slice(0, size).forEach((v, i) => { out[i] = parseStack(v); });
  return out;
}

export function parseStack(value: unknown): Stack | null {
  const s = value as Partial<Stack> | null;
  const item = s && typeof s === 'object' && typeof s.id === 'string' ? ITEMS.get(s.id) : undefined;
  if (!s || !item || !Number.isInteger(s.n) || s.n! < 1) return null;
  return {
    id: item.id, n: Math.min(s.n!, item.stack),
    ...(item.durability !== undefined && { d: Number.isFinite(s.d) ? Math.min(item.durability, Math.max(0, s.d!)) : item.durability }),
    ...(Number.isInteger(s.plus) && s.plus! > 0 && { plus: Math.min(s.plus!, MAX_PLUS) }),
  };
}

export const MAX_PLUS = 5;
