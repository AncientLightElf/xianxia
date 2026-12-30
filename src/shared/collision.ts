import { tileKey, tileOf } from './config';
import { LANGYA_FIELD, LANGYA_RUNS } from './langyaField';
import { STRUCTURES, type Structure } from './layout';
import { generateScatter, nodeKey, SCATTER_STRIDE, SPECIES, TRUNK_RADIUS, type Scatter } from './scatter';
import { generateTile, tileHeight, type TerrainTile } from './terrain';

/** Oriented box whose top may slope along its local X axis, so ramps and arches are plain boxes. */
export interface BoxCollider {
  kind: 'box';
  x: number; z: number;
  cos: number; sin: number;
  hx: number; hz: number;
  bottom: number;
  /** Top elevation at local -hx and +hx. */
  topA: number; topB: number;
  blocksCamera: boolean;
}

export interface CylinderCollider {
  kind: 'cylinder';
  x: number; z: number;
  r: number;
  bottom: number; top: number;
  blocksCamera: boolean;
}

/** Baked grid of walkable heights for a building whose stairs and railings no primitive describes. */
export interface FieldCollider {
  kind: 'field';
  x: number; y: number; z: number;
  cos: number; sin: number;
  /** Reach of the rotated grid around x, z. */
  r: number;
  bottom: number;
  heights: Float32Array;
  blocksCamera: boolean;
}

export type Collider = BoxCollider | CylinderCollider | FieldCollider;
export type PlacedStructure = Structure & { y: number };

export const PAVILION_BASE = 0.6;
export const HALL_BASE = 0.9;
export const GRAND_HALL_BASE = 2.1;
export const PAGODA_BASE = 1.2;
export const BRIDGE_SEGMENTS = 12;

export const bridgeDeck = (s: Pick<Structure, 'w' | 'n'>, x: number): number => s.n * (1 - Math.min(1, ((2 * x) / s.w) ** 2));

export function structureColliders(s: PlacedStructure): Collider[] {
  const c = Math.cos(s.rot);
  const n = Math.sin(s.rot);
  const out: Collider[] = [];

  const box = (lx: number, lz: number, hx: number, hz: number, bottom: number, topA: number, topB = topA, rot = 0, blocksCamera = true): void => {
    const a = s.rot + rot;
    out.push({
      kind: 'box', x: s.x + lx * c + lz * n, z: s.z - lx * n + lz * c, cos: Math.cos(a), sin: Math.sin(a),
      hx, hz, bottom: s.y + bottom, topA: s.y + topA, topB: s.y + topB, blocksCamera,
    });
  };
  const cylinder = (lx: number, lz: number, r: number, bottom: number, top: number, blocksCamera = true): void => {
    out.push({ kind: 'cylinder', x: s.x + lx * c + lz * n, z: s.z - lx * n + lz * c, r, bottom: s.y + bottom, top: s.y + top, blocksCamera });
  };
  /** Stairs leaving the front (+Z) edge at local z = `edge`. */
  const stairs = (edge: number, height: number, halfWidth: number, run: number): void =>
    box(0, edge + run / 2, run / 2, halfWidth, -1.5, height, 0, -Math.PI / 2);

  switch (s.kind) {
    case 'pavilion': {
      const R = s.w / 2;
      const col = R * 0.82;
      if (s.n === 4) box(0, 0, R * Math.SQRT1_2, R * Math.SQRT1_2, -1.5, PAVILION_BASE);
      else cylinder(0, 0, R * Math.cos(Math.PI / s.n), -1.5, PAVILION_BASE, false);
      stairs(R * Math.cos(Math.PI / s.n) - 0.05, PAVILION_BASE, 1.1, 1.3);
      for (let k = 0; k < s.n; k++) {
        const a = ((k + 0.5) * 2 * Math.PI) / s.n;
        cylinder(Math.sin(a) * col, Math.cos(a) * col, 0.16, PAVILION_BASE, 3.4, false);
        if (k === s.n - 1) continue;
        const m = ((k + 1) * 2 * Math.PI) / s.n;
        const apothem = col * Math.cos(Math.PI / s.n);
        box(Math.sin(m) * apothem, Math.cos(m) * apothem, col * Math.sin(Math.PI / s.n), 0.06, PAVILION_BASE, PAVILION_BASE + 0.9, undefined, m, false);
      }
      break;
    }
    case 'hall':
      if (s.n === 2) {
        box(0, 0, 9.9, 6.1, -1.5, GRAND_HALL_BASE);
        stairs(6.05, GRAND_HALL_BASE, 3.5, 2.6);
        box(0, -7.35, 1.3, 3.5, -1.5, 0, GRAND_HALL_BASE, -Math.PI / 2);
        box(0, 0, 9, 4.9, GRAND_HALL_BASE, 11);
        break;
      }
      box(0, 0, s.w / 2, s.d / 2, -1.5, HALL_BASE);
      stairs(s.d / 2 - 0.05, HALL_BASE, 2.4, 2);
      box(0, -0.7, s.w / 2 - 1.6, s.d / 2 - 2.3, HALL_BASE, 5 + s.n * 3.4);
      for (const x of columnOffsets(s.w)) cylinder(x, s.d / 2 - 0.9, 0.22, HALL_BASE, 4.6, false);
      break;
    case 'pagoda':
      cylinder(0, 0, s.w / 2, -2, PAGODA_BASE);
      stairs(s.w / 2 - 0.3, PAGODA_BASE, 1.8, 2.6);
      cylinder(0, 0, s.w * 0.36, PAGODA_BASE, 34);
      break;
    case 'gate':
      for (const x of [-4.4, -1.9, 1.9, 4.4]) cylinder(x, 0, 0.42, -0.5, 6, false);
      break;
    case 'bridge': {
      const seg = s.w / BRIDGE_SEGMENTS;
      for (let i = 0; i < BRIDGE_SEGMENTS; i++) {
        const x0 = -s.w / 2 + i * seg;
        const [a, b] = [bridgeDeck(s, x0), bridgeDeck(s, x0 + seg)];
        box(x0 + seg / 2, 0, seg / 2 + 0.02, s.d / 2, Math.min(a, b) - 0.7, a, b);
        for (const side of [-1, 1]) box(x0 + seg / 2, side * (s.d / 2 - 0.14), seg / 2, 0.14, Math.min(a, b) - 0.2, a + 0.95, b + 0.95, 0, false);
      }
      break;
    }
    case 'dock':
      box(0, 0, s.w / 2, s.d / 2, -0.35, 0, 0, 0, false);
      box(-s.w / 2 + 0.08, 0, 0.06, s.d / 2, 0, 0.95, undefined, 0, false);
      break;
    case 'plaza':
      box(0, 0, s.w / 2, s.d / 2, -1, 0.2, 0.2, 0, false);
      break;
    case 'stoneLantern':
      cylinder(0, 0, 0.42, -0.3, 1.9, false);
      break;
    case 'golem':
      cylinder(0, 0, 1.2, -0.5, 4.2);
      break;
    case 'isle': {
      const r = s.w / 2;
      cylinder(0, 0, r * 0.9, -3.5, 0);
      cylinder(0, 0, r * 0.55, -r * 0.9, -3);
      cylinder(0, 0, 2.4, 0, 3.4);
      break;
    }
    case 'langya':
      out.push({ kind: 'field', x: s.x, y: s.y, z: s.z, cos: c, sin: n, r: 66, bottom: s.y - 1, heights: (langyaHeights ??= unpackField()), blocksCamera: true });
      break;
    case 'creature':
      if (s.w > 0) cylinder(0, 0, s.w / 2, -0.5, s.n * 0.9);
      break;
    case 'boat':
      box(0, 0, s.w / 2, s.d / 2 - 0.6, -0.4, 0.28, 0.28, 0, false);
      break;
  }
  return out;
}

const SOLID = 60;
let langyaHeights: Float32Array | null = null;

function unpackField(): Float32Array {
  const runs = atob(LANGYA_RUNS);
  const heights = new Float32Array(LANGYA_FIELD.nx * LANGYA_FIELD.nz);
  for (let i = 0, at = 0; i < runs.length; i += 2) {
    const [length, value] = [runs.charCodeAt(i), runs.charCodeAt(i + 1)];
    heights.fill(value === 0 ? -1 : value === 255 ? SOLID : value / 10, at, at + length);
    at += length;
  }
  return heights;
}

/** Surface elevation of the field at a world position, or null outside the building. */
function fieldAt(c: FieldCollider, x: number, z: number): number | null {
  const [dx, dz] = [x - c.x, z - c.z];
  const u = (dx * c.cos - dz * c.sin - LANGYA_FIELD.x0) / LANGYA_FIELD.cell;
  const v = (dx * c.sin + dz * c.cos - LANGYA_FIELD.z0) / LANGYA_FIELD.cell;
  const [i, j] = [Math.floor(u), Math.floor(v)];
  if (i < 0 || j < 0 || i >= LANGYA_FIELD.nx - 1 || j >= LANGYA_FIELD.nz - 1) return null;
  const k = j * LANGYA_FIELD.nx + i;
  const h = c.heights;
  const [a, b, d, e] = [h[k]!, h[k + 1]!, h[k + LANGYA_FIELD.nx]!, h[k + LANGYA_FIELD.nx + 1]!];
  const [fu, fv] = [u - i, v - j];
  const y = (a * (1 - fu) + b * fu) * (1 - fv) + (d * (1 - fu) + e * fu) * fv;
  return y < 0 ? null : c.y + y;
}

export function columnOffsets(width: number): number[] {
  const count = Math.max(4, Math.round(width / 3.6 / 2) * 2);
  return Array.from({ length: count }, (_, i) => -width / 2 + 1 + (i * (width - 2)) / (count - 1));
}

const CELL = 8;
const cellKey = (cx: number, cz: number): number => (cz + 1024) * 2048 + cx + 1024;
const cellOf = (v: number): number => Math.floor(v / CELL);

/** One streamed square of world: ground, vegetation and the buildings standing on it. */
export interface WorldTile extends TerrainTile {
  scatter: Scatter;
  structures: PlacedStructure[];
}

const TILE_STRUCTURES = new Map<number, Structure[]>();
for (const s of STRUCTURES) {
  const key = tileKey(tileOf(s.x), tileOf(s.z));
  TILE_STRUCTURES.set(key, [...(TILE_STRUCTURES.get(key) ?? []), s]);
}
export const hasStructures = (tx: number, tz: number): boolean => TILE_STRUCTURES.has(tileKey(tx, tz));

export function generateWorldTile(tx: number, tz: number, detail: 1 | 2): WorldTile {
  const terrain = generateTile(tx, tz, detail);
  const structures = (TILE_STRUCTURES.get(tileKey(tx, tz)) ?? []).map((s) => ({ ...s, y: s.y ?? tileHeight(terrain, s.x, s.z) }));
  return { ...terrain, scatter: generateScatter(terrain), structures };
}

/**
 * Static world queries used by movement and the camera. No renderer dependency, so it runs on a server unchanged:
 * the client feeds it streamed tiles, a server passes `source` and lets tiles appear on demand.
 */
export class CollisionWorld {
  readonly tiles = new Map<number, WorldTile>();
  private readonly cells = new Map<number, Collider[]>();
  private readonly owned = new Map<number, Collider[]>();
  /** Colliders added at runtime: buildings and ore deposits. */
  private readonly objects = new Map<string, Collider[]>();
  /** Trunks and boulders by node key, so felling one opens the way. */
  private readonly roots = new Map<number, string[]>();
  private readonly rooted = new Map<string, Collider>();
  private last: WorldTile | null = null;
  /** Nodes that are currently harvested stay passable when their tile streams in again. */
  isGone: (key: string) => boolean = () => false;

  constructor(private readonly source: ((tx: number, tz: number) => WorldTile) | null = null) {}

  addTile(tile: WorldTile): void {
    const key = tileKey(tile.tx, tile.tz);
    this.removeTile(key);
    this.tiles.set(key, tile);
    const mine: Collider[] = [];
    const rooted: string[] = [];
    for (const s of tile.structures) mine.push(...structureColliders(s));
    for (const species of SPECIES) {
      const radius = TRUNK_RADIUS[species];
      const data = tile.scatter[species];
      for (let i = 0; i < data.length; i += SCATTER_STRIDE) {
        const scale = data[i + 3]!;
        const r = species === 'rock' ? (scale > 0.9 ? scale * 0.82 : 0) : radius * scale;
        if (r <= 0) continue;
        const y = data[i + 1]!;
        const trunk: Collider = {
          kind: 'cylinder', x: data[i]!, z: data[i + 2]!, r, bottom: y - 1,
          top: y + (species === 'rock' ? scale * 0.75 : 6), blocksCamera: species === 'rock' && scale > 1.3,
        };
        const name = nodeKey(data[i]!, data[i + 2]!);
        this.rooted.set(name, trunk);
        rooted.push(name);
        if (!this.isGone(name)) this.insert(trunk);
      }
    }
    for (const c of mine) this.insert(c);
    this.owned.set(key, mine);
    this.roots.set(key, rooted);
  }

  /** Clears or restores the collider of a tree or boulder. */
  setGone(name: string, gone: boolean): void {
    const c = this.rooted.get(name);
    if (!c) return;
    this.evict(c);
    if (!gone) this.insert(c);
  }

  /** Adds or replaces something solid that is not part of the generated world. */
  addObject(id: string, colliders: Collider[]): void {
    this.removeObject(id);
    this.objects.set(id, colliders);
    for (const c of colliders) this.insert(c);
  }

  removeObject(id: string): void {
    for (const c of this.objects.get(id) ?? []) this.evict(c);
    this.objects.delete(id);
  }

  /** Whether anything solid reaches into an upright cylinder. */
  occupied(x: number, z: number, r: number, y: number, h: number): boolean {
    for (let cz = cellOf(z - r); cz <= cellOf(z + r); cz++) for (let cx = cellOf(x - r); cx <= cellOf(x + r); cx++)
      for (const c of this.cells.get(cellKey(cx, cz)) ?? []) if (c.kind !== 'field' && c.bottom < y + h && (c.kind === 'cylinder' ? c.top : Math.max(c.topA, c.topB)) > y + 0.1 && pushOut(c, { x, z }, y, r, h, 0)) return true;
    return false;
  }

  private insert(c: Collider): void {
    this.forCells(c, (k) => {
      const cell = this.cells.get(k);
      if (cell) cell.push(c);
      else this.cells.set(k, [c]);
    });
  }

  private evict(c: Collider): void {
    this.forCells(c, (k) => {
      const cell = this.cells.get(k);
      if (!cell) return;
      const at = cell.indexOf(c);
      if (at >= 0) cell.splice(at, 1);
      if (cell.length === 0) this.cells.delete(k);
    });
  }

  removeTile(key: number): void {
    if (!this.tiles.delete(key)) return;
    this.last = null;
    for (const c of this.owned.get(key) ?? []) this.evict(c);
    for (const name of this.roots.get(key) ?? []) {
      this.evict(this.rooted.get(name)!);
      this.rooted.delete(name);
    }
    this.roots.delete(key);
    this.owned.delete(key);
  }

  private forCells(c: Collider, fn: (key: number) => void): void {
    const reach = c.kind === 'box' ? Math.hypot(c.hx, c.hz) : c.r;
    for (let cz = cellOf(c.z - reach); cz <= cellOf(c.z + reach); cz++) for (let cx = cellOf(c.x - reach); cx <= cellOf(c.x + reach); cx++) fn(cellKey(cx, cz));
  }

  private tileAt(x: number, z: number): WorldTile | null {
    const [tx, tz] = [tileOf(x), tileOf(z)];
    if (this.last && this.last.tx === tx && this.last.tz === tz) return this.last;
    let tile = this.tiles.get(tileKey(tx, tz));
    if (!tile && this.source) this.addTile((tile = this.source(tx, tz)));
    return (this.last = tile ?? null);
  }

  /** Whether everything a character at this spot can touch has arrived. */
  ready(x: number, z: number): boolean {
    for (const dx of [-24, 24]) for (const dz of [-24, 24]) if (!this.tileAt(x + dx, z + dz)) return false;
    return true;
  }

  heightAt(x: number, z: number): number {
    const tile = this.tileAt(x, z);
    return tile ? tileHeight(tile, x, z) : 0;
  }

  normalAt(x: number, z: number, out: { x: number; y: number; z: number }): void {
    const e = 0.8;
    const nx = this.heightAt(x - e, z) - this.heightAt(x + e, z);
    const nz = this.heightAt(x, z - e) - this.heightAt(x, z + e);
    const l = Math.hypot(nx, 2 * e, nz);
    out.x = nx / l;
    out.y = (2 * e) / l;
    out.z = nz / l;
  }

  /** Highest walkable surface at or below `feet + step`. */
  groundAt(x: number, z: number, feet: number, step: number): number {
    let ground = this.heightAt(x, z);
    for (const c of this.cells.get(cellKey(cellOf(x), cellOf(z))) ?? []) {
      const top = topAt(c, x, z);
      if (top !== null && top <= feet + step && top > ground) ground = top;
    }
    return ground;
  }

  /** Pushes a vertical capsule out of every obstacle it overlaps. */
  resolve(p: { x: number; z: number }, feet: number, radius: number, height: number, step: number): void {
    for (let pass = 0; pass < 2; pass++) {
      let moved = false;
      const [x0, z0, x1, z1] = [cellOf(p.x - radius), cellOf(p.z - radius), cellOf(p.x + radius), cellOf(p.z + radius)];
      for (let cz = z0; cz <= z1; cz++)
        for (let cx = x0; cx <= x1; cx++) for (const c of this.cells.get(cellKey(cx, cz)) ?? []) if (pushOut(c, p, feet, radius, height, step)) moved = true;
      if (!moved) return;
    }
  }

  /** Distance along the ray before it meets terrain or a camera-blocking collider. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, clearance: number): number {
    let hit = max;
    const seen = new Set<Collider>();
    const [ex, ez] = [ox + dx * max, oz + dz * max];
    for (let cz = cellOf(Math.min(oz, ez) - clearance); cz <= cellOf(Math.max(oz, ez) + clearance); cz++)
      for (let cx = cellOf(Math.min(ox, ex) - clearance); cx <= cellOf(Math.max(ox, ex) + clearance); cx++)
        for (const c of this.cells.get(cellKey(cx, cz)) ?? []) {
          if (!c.blocksCamera || seen.has(c)) continue;
          seen.add(c);
          const t = c.kind === 'field' ? rayField(c, ox, oy, oz, dx, dy, dz, hit, clearance) : rayCollider(c, ox, oy, oz, dx, dy, dz, clearance);
          if (t !== null && t < hit) hit = t;
        }
    const STEP = 0.4;
    for (let t = STEP; t <= hit; t += STEP) {
      if (oy + dy * t < this.heightAt(ox + dx * t, oz + dz * t) + clearance) return Math.max(0, t - STEP);
    }
    return hit;
  }
}

function topAt(c: Collider, x: number, z: number): number | null {
  if (c.kind === 'field') return fieldAt(c, x, z);
  const dx = x - c.x;
  const dz = z - c.z;
  if (c.kind === 'cylinder') return dx * dx + dz * dz <= c.r * c.r ? c.top : null;
  const lx = dx * c.cos - dz * c.sin;
  const lz = dx * c.sin + dz * c.cos;
  if (Math.abs(lx) > c.hx || Math.abs(lz) > c.hz) return null;
  return c.topA + (c.topB - c.topA) * ((lx + c.hx) / (2 * c.hx));
}

function pushOut(c: Collider, p: { x: number; z: number }, feet: number, radius: number, height: number, step: number): boolean {
  if (c.bottom >= feet + height) return false;
  if (c.kind === 'field') return pushOutField(c, p, feet + step, radius);
  const dx = p.x - c.x;
  const dz = p.z - c.z;

  if (c.kind === 'cylinder') {
    if (c.top <= feet + step) return false;
    const reach = c.r + radius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= reach * reach) return false;
    const d = Math.sqrt(d2);
    const [nx, nz] = d > 1e-4 ? [dx / d, dz / d] : [1, 0];
    p.x = c.x + nx * reach;
    p.z = c.z + nz * reach;
    return true;
  }

  const lx = dx * c.cos - dz * c.sin;
  const lz = dx * c.sin + dz * c.cos;
  const qx = Math.max(-c.hx, Math.min(c.hx, lx));
  const qz = Math.max(-c.hz, Math.min(c.hz, lz));
  if (c.topA + (c.topB - c.topA) * ((qx + c.hx) / (2 * c.hx)) <= feet + step) return false;

  let ox = lx - qx;
  let oz = lz - qz;
  const d = Math.hypot(ox, oz);
  let nlx = lx;
  let nlz = lz;
  if (d > 1e-6) {
    if (d >= radius) return false;
    ox /= d;
    oz /= d;
    nlx = qx + ox * radius;
    nlz = qz + oz * radius;
  } else if (c.hx - Math.abs(lx) < c.hz - Math.abs(lz)) nlx = Math.sign(lx || 1) * (c.hx + radius);
  else nlz = Math.sign(lz || 1) * (c.hz + radius);
  p.x = c.x + nlx * c.cos + nlz * c.sin;
  p.z = c.z - nlx * c.sin + nlz * c.cos;
  return true;
}

/** Probes a ring around the capsule and backs away from every side that is too high to step onto. */
function pushOutField(c: FieldCollider, p: { x: number; z: number }, limit: number, radius: number): boolean {
  const blocked = (x: number, z: number): boolean => (fieldAt(c, x, z) ?? -Infinity) > limit;
  if (blocked(p.x, p.z)) {
    for (let r = 0.25; r < 4; r += 0.25) for (let a = 0; a < 16; a++) {
      const [x, z] = [p.x + Math.cos((a * Math.PI) / 8) * r, p.z + Math.sin((a * Math.PI) / 8) * r];
      if (blocked(x, z)) continue;
      p.x = x;
      p.z = z;
      return true;
    }
    return false;
  }
  const { x, z } = p;
  for (let a = 0; a < 12; a++) {
    const [nx, nz] = [Math.cos((a * Math.PI) / 6), Math.sin((a * Math.PI) / 6)];
    if (!blocked(x + nx * radius, z + nz * radius)) continue;
    let clear = radius * 0.75;
    while (clear > 0 && blocked(x + nx * clear, z + nz * clear)) clear -= radius * 0.25;
    // Every blocked probe moves the capsule along its own normal, so sliding along a wall stays smooth.
    const gap = radius - Math.max(0, clear) - ((p.x - x) * -nx + (p.z - z) * -nz);
    if (gap <= 0) continue;
    p.x -= nx * gap;
    p.z -= nz * gap;
  }
  return p.x !== x || p.z !== z;
}

function rayField(c: FieldCollider, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, pad: number): number | null {
  for (let t = 0.3; t < max; t += 0.3) {
    const y = fieldAt(c, ox + dx * t, oz + dz * t);
    if (y !== null && oy + dy * t < y + pad) return Math.max(0.01, t - 0.3);
  }
  return null;
}

function rayCollider(c: BoxCollider | CylinderCollider, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, pad: number): number | null {
  let near = 0;
  let far = Infinity;
  const slab = (o: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-7) return o >= lo && o <= hi;
    const a = (lo - o) / d;
    const b = (hi - o) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    return near <= far;
  };
  const rx = ox - c.x;
  const rz = oz - c.z;

  if (c.kind === 'cylinder') {
    if (!slab(oy, dy, c.bottom - pad, c.top + pad)) return null;
    const r = c.r + pad;
    const a = dx * dx + dz * dz;
    const k = rx * rx + rz * rz - r * r;
    if (k < 0) return null;
    if (a < 1e-9) return null;
    const b = rx * dx + rz * dz;
    const disc = b * b - a * k;
    if (disc < 0) return null;
    const t = Math.max(near, (-b - Math.sqrt(disc)) / a);
    return t <= Math.min(far, (-b + Math.sqrt(disc)) / a) && t > 0 ? t : null;
  }

  const lx = rx * c.cos - rz * c.sin;
  const lz = rx * c.sin + rz * c.cos;
  const ldx = dx * c.cos - dz * c.sin;
  const ldz = dx * c.sin + dz * c.cos;
  const top = Math.max(c.topA, c.topB);
  if (Math.abs(lx) < c.hx + pad && Math.abs(lz) < c.hz + pad && oy > c.bottom - pad && oy < top + pad) return null;
  if (!slab(lx, ldx, -c.hx - pad, c.hx + pad) || !slab(oy, dy, c.bottom - pad, top + pad) || !slab(lz, ldz, -c.hz - pad, c.hz + pad)) return null;
  return near > 0 ? near : null;
}
