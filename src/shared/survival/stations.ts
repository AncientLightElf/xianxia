import { itemOf } from './items';
import { addStack, affords, emptySlots, parseSlots, parseStack, transact, type Slots, type Stack } from './inventory';
import { pieceOf } from './pieces';
import { PROCESS_BY_ID, processKey, type Process } from './recipes';

export interface Job { key: string; left: number }
/** A burning workstation. Everything is derived from `at`, so it keeps working while nobody is looking. */
export interface Fire {
  /** Epoch milliseconds up to which the fire has been simulated. */
  at: number;
  /** Seconds of flame left from the piece of fuel already burning. */
  heat: number;
  /** Burn time of that piece, for the gauge. */
  lit: number;
  fuel: Stack | null;
  /** Materials already paid for, first in line first. */
  queue: Job[];
  /** Seconds spent on the batch in front. */
  progress: number;
  out: Slots;
}

export const MAX_QUEUE = 6;
export const newFire = (now: number, lit = 0): Fire => ({ at: now, heat: lit, lit, fuel: null, queue: [], progress: 0, out: emptySlots(4) });
/** Batches worked per second of flame. */
const PACE: Record<string, number> = { cooking: 4, alchemy: 1.2 };

/** Advances the fire to `now` in as many steps as there were changes, however long that was ago. */
export function burn(f: Fire, station: string, now: number): void {
  let time = Math.max(0, (now - f.at) / 1000);
  f.at = now;
  const pace = PACE[station] ?? 1;
  // Campfires burn for company; furnaces only while they have work.
  const idle = station === 'campfire';
  while (time > 1e-6) {
    const job = f.queue[0];
    const process = job && PROCESS_BY_ID.get(job.key);
    if (job && !process) {
      f.queue.shift();
      continue;
    }
    const full = process ? addStack(f.out.map((s) => s && { ...s }), { id: process.out, n: process.n }) !== null : false;
    const working = process !== undefined && !full;
    if (!working && !idle) return;
    if (f.heat <= 1e-6) {
      const seconds = f.fuel ? itemOf(f.fuel.id).fuel ?? 0 : 0;
      if (!f.fuel || seconds <= 0) return;
      if (--f.fuel.n === 0) f.fuel = null;
      f.heat = f.lit = seconds;
    }
    const need = working ? (process.time - f.progress) / pace : Infinity;
    const step = Math.min(time, f.heat, need);
    time -= step;
    f.heat -= step;
    if (!working) continue;
    f.progress += step * pace;
    if (f.progress < process.time - 1e-6) continue;
    f.progress = 0;
    addStack(f.out, { id: process.out, n: process.n });
    if (--job!.left <= 0) f.queue.shift();
  }
}

export const burning = (f: Fire, station: string): boolean => (f.heat > 0 || f.fuel !== null) && (station === 'campfire' || f.queue.length > 0);

/** Queues up to `n` batches, paid from the bag at once. */
export function enqueue(f: Fire, bag: Slots, p: Process, n: number): number {
  let paid = 0;
  const key = processKey(p);
  const tail = f.queue[f.queue.length - 1];
  if (tail?.key !== key && f.queue.length >= MAX_QUEUE) return 0;
  while (paid < n && affords(bag, p.cost) && transact(bag, p.cost)) paid++;
  if (paid === 0) return 0;
  if (tail?.key === key) tail.left += paid;
  else f.queue.push({ key, left: paid });
  return paid;
}

/** Takes a queued job back; a batch already in the fire is lost only if it has begun. */
export function cancelJob(f: Fire, index: number, bag: Slots): boolean {
  const job = f.queue[index];
  const process = job && PROCESS_BY_ID.get(job.key);
  if (!job || !process) return false;
  const back = job.left - Number(index === 0 && f.progress > 0);
  const gain = Object.entries(process.cost).map(([id, n]) => ({ id, n: n * back }));
  if (back > 0 && !transact(bag, {}, gain)) return false;
  f.queue.splice(index, 1);
  if (index === 0) f.progress = 0;
  return true;
}

export function parseFire(value: unknown, kind: string, now: number): Fire | undefined {
  if (!pieceOf(kind).station || pieceOf(kind).station === 'workbench' || pieceOf(kind).station === 'forge') return undefined;
  const f = value as Partial<Fire> | null | undefined;
  if (!f || typeof f !== 'object') return newFire(now);
  const num = (v: unknown): number => (Number.isFinite(v) ? Math.max(0, v as number) : 0);
  return {
    // A clock set back must not freeze the fire until it catches up.
    at: Math.min(now, num(f.at) || now), heat: num(f.heat), lit: num(f.lit), fuel: parseStack(f.fuel), progress: num(f.progress), out: parseSlots(f.out, 4),
    queue: (Array.isArray(f.queue) ? f.queue : []).filter((j) => j && PROCESS_BY_ID.has(j.key) && j.left > 0).slice(0, MAX_QUEUE).map((j) => ({ key: j.key, left: Math.floor(j.left) })),
  };
}
