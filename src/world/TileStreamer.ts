import { generateWorldTile, hasStructures, type CollisionWorld, type WorldTile } from '../shared/collision';
import { HALF_WORLD, tileKey, tileOf, TILE_SIZE } from '../shared/config';
import { riverFlow } from './flow';

export interface TileRequest { tx: number; tz: number; detail: 1 | 2 }
export interface StreamedTile extends WorldTile { flow: Uint8Array }
export interface TileLayer {
  addTile(tile: StreamedTile): void;
  removeTile(key: number): void;
}

/** Tiles inside this distance use full-resolution terrain. */
const FINE_DISTANCE = 330;
const KEEP_MARGIN = 170;
const TILES = HALF_WORLD / TILE_SIZE;

interface Wanted extends TileRequest { key: number; distance: number }

/**
 * Keeps a disc of world tiles alive around the player. Workers synthesise them nearest-first, results are applied within a
 * per-frame budget, and everything beyond the disc is dropped, so memory stays flat however large the map is.
 */
export class TileStreamer {
  radius = 640;
  /** Everything closer than this is present; the renderer pulls the fog in to match. */
  coverage = 0;
  private readonly workers: { worker: Worker; busy: number | null }[] = [];
  private readonly arrived: StreamedTile[] = [];
  private readonly inFlight = new Set<number>();
  private queue: Wanted[] = [];
  private wanted: Wanted[] = [];
  private focus = { x: Infinity, z: Infinity, radius: 0 };
  private fallback = false;

  constructor(private readonly world: CollisionWorld, private readonly layers: readonly TileLayer[]) {
    try {
      const count = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 2));
      for (let i = 0; i < count; i++) this.spawn();
    } catch {
      this.fallback = true;
    }
  }

  private spawn(): void {
    const slot = { worker: new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' }), busy: null as number | null };
    slot.worker.onmessage = (e: MessageEvent<StreamedTile>) => {
      slot.busy = null;
      this.arrived.push(e.data);
      this.dispatch();
    };
    slot.worker.onerror = (e) => {
      console.warn('Tile worker failed, generating on the main thread', e.message);
      for (const s of this.workers) {
        s.worker.terminate();
        if (s.busy !== null) this.inFlight.delete(s.busy);
      }
      this.workers.length = 0;
      this.fallback = true;
      this.focus.x = Infinity;
    };
    this.workers.push(slot);
  }

  get pending(): number {
    return this.queue.length + this.inFlight.size + this.arrived.length;
  }

  /** Share of tiles within `distance` that are present, 0..1. */
  progress(distance: number): number {
    const near = this.wanted.filter((w) => w.distance < distance);
    return near.length ? near.filter((w) => this.world.tiles.has(w.key)).length / near.length : 0;
  }

  update(x: number, z: number, budget: number): void {
    const f = this.focus;
    if (Math.hypot(x - f.x, z - f.z) > 24 || f.radius !== this.radius) {
      this.focus = { x, z, radius: this.radius };
      this.plan(x, z);
    }
    if (this.fallback && this.arrived.length === 0) {
      const next = this.queue.shift();
      if (next) this.arrived.push({ ...generateWorldTile(next.tx, next.tz, next.detail), flow: riverFlow(next.tx, next.tz) });
    }
    for (let i = 0; i < budget && this.arrived.length > 0; i++) {
      const tile = this.arrived.shift()!;
      const key = tileKey(tile.tx, tile.tz);
      this.inFlight.delete(key);
      const w = this.wanted.find((q) => q.key === key);
      const current = this.world.tiles.get(key);
      if (!w || (current && current.detail <= tile.detail)) continue;
      this.world.addTile(tile);
      for (const l of this.layers) l.addTile(tile);
      this.measure();
    }
  }

  private plan(x: number, z: number): void {
    const wanted: Wanted[] = [];
    const span = Math.ceil(this.radius / TILE_SIZE) + 1;
    const [cx, cz] = [tileOf(x), tileOf(z)];
    for (let tz = Math.max(-TILES, cz - span); tz <= Math.min(TILES - 1, cz + span); tz++)
      for (let tx = Math.max(-TILES, cx - span); tx <= Math.min(TILES - 1, cx + span); tx++) {
        const distance = distanceTo(tx, tz, x, z);
        if (distance > this.radius) continue;
        wanted.push({ tx, tz, key: tileKey(tx, tz), distance, detail: distance < FINE_DISTANCE || hasStructures(tx, tz) ? 1 : 2 });
      }
    wanted.sort((a, b) => a.distance - b.distance);
    this.wanted = wanted;

    for (const [key, t] of this.world.tiles)
      if (distanceTo(t.tx, t.tz, x, z) > this.radius + KEEP_MARGIN) {
        this.world.removeTile(key);
        for (const l of this.layers) l.removeTile(key);
      }
    this.measure();
    this.dispatch();
  }

  private measure(): void {
    const tiles = this.world.tiles;
    this.coverage = this.wanted.find((w) => !tiles.has(w.key))?.distance ?? this.radius;
    this.queue = this.wanted.filter((w) => !this.inFlight.has(w.key) && (tiles.get(w.key)?.detail ?? 9) > w.detail);
  }

  private dispatch(): void {
    for (const slot of this.workers) {
      if (slot.busy !== null) continue;
      const next = this.queue.shift();
      if (!next) return;
      slot.busy = next.key;
      this.inFlight.add(next.key);
      slot.worker.postMessage({ tx: next.tx, tz: next.tz, detail: next.detail } satisfies TileRequest);
    }
  }
}

function distanceTo(tx: number, tz: number, x: number, z: number): number {
  const dx = Math.max(tx * TILE_SIZE - x, x - (tx + 1) * TILE_SIZE, 0);
  const dz = Math.max(tz * TILE_SIZE - z, z - (tz + 1) * TILE_SIZE, 0);
  return Math.hypot(dx, dz);
}
