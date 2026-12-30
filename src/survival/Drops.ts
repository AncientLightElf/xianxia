import { Group, Mesh, type Material, type Vector3 } from 'three';
import type { CollisionWorld } from '../shared/collision';
import { WATER_LEVEL } from '../shared/config';
import { itemOf } from '../shared/survival/items';
import { addStack, type Slots, type Stack } from '../shared/survival/inventory';
import type { Loose, SurvivalState } from '../shared/survival/state';
import { itemGeometry } from './itemModels';

const MAX_LOOSE = 90;
const LIFE = 10 * 60_000;
const VISIBLE = 48;
const GRAVITY = 14;
/** Pieces a pile is split into so a felled tree really scatters. */
const PER_PIECE = 6;
export const PICKUP_REACH = 2.4;
const PULL_REACH = 3.6;

interface Body { loose: Loose; mesh: Mesh | null; vx: number; vy: number; vz: number; spin: number; age: number; resting: boolean; pulled: boolean; size: number }

/** Loot that falls, bounces, rests on whatever is below and waits to be picked up. State lives in the save; this gives it a body. */
export class Drops {
  readonly group = new Group();
  private readonly bodies: Body[] = [];
  private readonly pool: Mesh[] = [];
  private state!: SurvivalState;

  constructor(private readonly world: CollisionWorld, private readonly material: Material) {}

  adopt(state: SurvivalState): void {
    for (const b of this.bodies) this.hide(b);
    this.bodies.length = 0;
    this.state = state;
    for (const loose of state.loose) this.bodies.push(this.body(loose, 0, 0, 0, true));
  }

  private body(loose: Loose, vx: number, vy: number, vz: number, resting: boolean): Body {
    const g = itemGeometry(loose.stack.id);
    return { loose, mesh: null, vx, vy, vz, spin: Math.random() * 6.28, age: resting ? 9 : 0, resting, pulled: false, size: Math.min(1, 0.62 / (g.boundingSphere!.radius * 2)) * (0.8 + 0.5 * Math.min(1, g.boundingSphere!.radius)) };
  }

  /** Throws an item into the world; big piles come apart. */
  spill(stack: Stack, x: number, y: number, z: number, force = 2.6, dir?: readonly [x: number, z: number]): void {
    const pieces = itemOf(stack.id).stack > 1 ? Math.min(4, Math.ceil(stack.n / PER_PIECE)) : 1;
    let left = stack.n;
    for (let i = 0; i < pieces; i++) {
      const n = Math.ceil(left / (pieces - i));
      left -= n;
      const a = Math.random() * Math.PI * 2;
      const v = force * (0.5 + 0.5 * Math.random());
      const loose: Loose = { id: this.state.nextId++, stack: { ...stack, n }, x, y, z, until: Date.now() + LIFE };
      this.state.loose.push(loose);
      this.bodies.push(this.body(loose, dir ? dir[0] * v + Math.cos(a) * 0.4 : Math.cos(a) * v, 3 + Math.random() * 1.6, dir ? dir[1] * v + Math.sin(a) * 0.4 : Math.sin(a) * v, false));
    }
    while (this.bodies.length > MAX_LOOSE) this.settle();
  }

  /** Merges the oldest pile into a matching one, or lets it go when there is none. */
  private settle(): void {
    const old = this.bodies[0]!;
    const mate = this.bodies.find((b) => b !== old && b.loose.stack.id === old.loose.stack.id && itemOf(old.loose.stack.id).stack >= b.loose.stack.n + old.loose.stack.n);
    if (mate) mate.loose.stack.n += old.loose.stack.n;
    this.remove(old);
  }

  private remove(b: Body): void {
    this.hide(b);
    this.bodies.splice(this.bodies.indexOf(b), 1);
    this.state.loose.splice(this.state.loose.indexOf(b.loose), 1);
  }

  private hide(b: Body): void {
    if (!b.mesh) return;
    b.mesh.visible = false;
    this.pool.push(b.mesh);
    b.mesh = null;
  }

  nearest(x: number, y: number, z: number, reach: number): Loose | null {
    let best: Loose | null = null;
    let distance = reach;
    for (const { loose: l } of this.bodies) {
      const d = Math.hypot(l.x - x, l.z - z) + Math.max(0, Math.abs(l.y - y) - 1.2);
      if (d < distance) [best, distance] = [l, d];
    }
    return best;
  }

  /** Collects everything within reach that fits; returns what was taken. */
  collect(bag: Slots, x: number, y: number, z: number, reach: number): Stack[] {
    const taken: Stack[] = [];
    for (const b of [...this.bodies]) {
      const l = b.loose;
      if (Math.hypot(l.x - x, l.z - z) > reach || Math.abs(l.y - y) > 2.6) continue;
      const rest = addStack(bag, l.stack);
      const n = l.stack.n - (rest?.n ?? 0);
      if (n > 0) taken.push({ ...l.stack, n });
      if (rest) l.stack = rest;
      else this.remove(b);
    }
    return taken;
  }

  /** `pull` draws rested loot to the player when auto-loot is on. */
  update(dt: number, at: { x: number; y: number; z: number }, eye: Vector3, pull: boolean, now: number): void {
    for (const b of [...this.bodies]) {
      const l = b.loose;
      if (now > l.until) {
        this.remove(b);
        continue;
      }
      b.age += dt;
      const distance = Math.hypot(l.x - eye.x, l.z - eye.z);
      if (distance > VISIBLE) {
        this.hide(b);
        if (b.resting) continue;
      }
      const reach = Math.hypot(l.x - at.x, l.z - at.z);
      b.pulled = pull && b.age > 0.55 && reach < PULL_REACH && Math.abs(l.y - at.y) < 3;
      if (b.pulled) {
        const [dx, dy, dz] = [at.x - l.x, at.y + 0.9 - l.y, at.z - l.z];
        const d = Math.hypot(dx, dy, dz) || 1;
        const v = Math.min(d / dt, 5 + 9 / (0.6 + reach));
        l.x += (dx / d) * v * dt;
        l.y += (dy / d) * v * dt;
        l.z += (dz / d) * v * dt;
        b.resting = false;
        b.vx = b.vy = b.vz = 0;
      } else if (!b.resting && this.world.ready(l.x, l.z)) this.fall(b, dt);
      if (distance <= VISIBLE) this.show(b, dt);
    }
  }

  private fall(b: Body, dt: number): void {
    const l = b.loose;
    b.vy -= GRAVITY * dt;
    l.x += b.vx * dt;
    l.z += b.vz * dt;
    l.y += b.vy * dt;
    const spot = { x: l.x, z: l.z };
    this.world.resolve(spot, l.y, 0.18, 0.3, 0.35);
    if (spot.x !== l.x || spot.z !== l.z) {
      b.vx *= -0.3;
      b.vz *= -0.3;
    }
    [l.x, l.z] = [spot.x, spot.z];
    const floor = Math.max(this.world.groundAt(l.x, l.z, l.y + 0.3, 0.4), WATER_LEVEL) + 0.12;
    if (l.y > floor) return;
    l.y = floor;
    if (b.vy < -1.8) {
      b.vy *= -0.32;
      b.vx *= 0.5;
      b.vz *= 0.5;
    } else b.resting = true;
  }

  private show(b: Body, dt: number): void {
    const g = itemGeometry(b.loose.stack.id);
    if (!b.mesh) {
      b.mesh = this.pool.pop() ?? new Mesh(g, this.material);
      if (!b.mesh.parent) this.group.add(b.mesh);
      b.mesh.castShadow = true;
    }
    const m = b.mesh;
    m.geometry = g;
    m.visible = true;
    b.spin += dt * (b.resting ? 0.7 : 5);
    m.position.set(b.loose.x, b.loose.y + (b.resting ? 0.08 + 0.05 * Math.sin(b.age * 2 + b.loose.id) : 0), b.loose.z);
    m.rotation.set(b.resting ? 0.25 : b.spin * 0.7, b.spin, 0);
    m.scale.setScalar(b.size * Math.min(1, 0.4 + b.age * 3) * (1 + 0.25 * Math.min(1, b.loose.stack.n / 12)));
  }
}
