import { Group, Mesh, Vector3, type MeshStandardMaterial, type Object3D } from 'three';
import { clamp, damp, wrapAngle } from '../shared/math';
import type { CharacterState } from '../shared/motor';
import type { SteedSpec } from './mounts';

/** Rider hips sit this far above the point given to `seat`; the rig's own hip height is part of the rest pose. */
const RIDER_DROP = 0.92;
const LEAVE_DISTANCE = 45;
const DEPART_SECONDS = 3.2;

/** The world as something on hooves needs it. */
export interface Footing { at(x: number, z: number, y: number): number; resolve(spot: { x: number; z: number }, y: number): void }
/** What a dismounted steed does. */
export type Order = 'follow' | 'stay' | 'wander';
export type Riding = 'none' | 'ground' | 'air';

/** Anything that carries the player. Placement lives here, movement of the body in the subclasses. */
export abstract class Steed {
  readonly root = new Group();
  private readonly at = new Vector3();
  private pitch = 0;
  private last: Riding = 'none';
  private departing = 0;
  order: Order = 'follow';
  private pace = 0;
  private goal = { x: 0, z: 0, wait: 0 };

  constructor(readonly spec: SteedSpec) {
    this.root.visible = false;
  }

  /** Drives the body: `speed` in m/s, `riding` is 'none' while it waits for its rider. */
  protected abstract animate(dt: number, speed: number, riding: Riding, grounded: boolean): void;
  protected abstract readonly saddle: Object3D;

  update(s: CharacterState, dt: number, footing: Footing, riding: Riding): void {
    if (riding !== 'none') {
      this.root.visible = true;
      this.root.position.set(s.x, s.y, s.z);
      if (riding === 'ground') {
        const [fx, fz] = [Math.sin(s.yaw) * 0.9, Math.cos(s.yaw) * 0.9];
        const slope = s.grounded ? Math.atan2(footing.at(s.x - fx, s.z - fz, s.y + 0.6) - footing.at(s.x + fx, s.z + fz, s.y + 0.6), 1.8) : -Math.max(-0.3, Math.min(0.3, s.vy * 0.04));
        this.pitch = damp(this.pitch, Math.max(-0.5, Math.min(0.5, slope)), 8, dt);
        this.root.rotation.set(this.pitch, s.yaw, 0, 'YXZ');
      }
      this.departing = 0;
    } else if (this.last === 'air' && !s.grounded) this.departing = DEPART_SECONDS;
    else if (this.last === 'air') this.root.rotation.set(0, s.yaw, 0, 'YXZ');
    this.last = riding;
    if (this.departing > 0) {
      this.departing -= dt;
      this.root.position.addScaledVector(this.at.set(Math.sin(this.root.rotation.y), 0.45, Math.cos(this.root.rotation.y)), 14 * dt);
      if (this.departing <= 0) this.root.visible = false;
    } else if (riding === 'none' && this.root.visible && Math.hypot(this.root.position.x - s.x, this.root.position.z - s.z) > LEAVE_DISTANCE) this.root.visible = false;
    if (!this.root.visible) return;
    if (riding === 'none' && this.departing <= 0) this.roam(s, dt, footing);
    const active = this.departing > 0 ? 'air' : riding;
    this.animate(dt, active === 'none' ? this.pace : Math.hypot(s.vx, s.vz), active, active === 'none' || s.grounded);
  }

  /** Appears beside its rider and comes along from there. */
  summon(s: CharacterState, footing: Footing): void {
    const [x, z] = [s.x - Math.sin(s.yaw - 0.7) * 3, s.z - Math.cos(s.yaw - 0.7) * 3];
    this.root.position.set(x, footing.at(x, z, s.y + 1), z);
    this.root.rotation.set(0, s.yaw, 0, 'YXZ');
    this.root.visible = true;
    this.departing = 0;
    this.last = 'none';
  }

  /** Follows, waits or grazes while nobody rides it. */
  private roam(s: CharacterState, dt: number, footing: Footing): void {
    const p = this.root.position;
    let want = 0;
    let [tx, tz] = [s.x, s.z];
    const away = Math.hypot(s.x - p.x, s.z - p.z);
    if (this.order === 'follow' && s.grounded && away > 4.5) want = Math.min(13, (away - 3.6) * 1.7);
    else if (this.order === 'wander') {
      if ((this.goal.wait -= dt) <= 0) this.goal = { x: s.x + (Math.random() - 0.5) * 22, z: s.z + (Math.random() - 0.5) * 22, wait: 5 + Math.random() * 7 };
      [tx, tz] = [this.goal.x, this.goal.z];
      if (Math.hypot(tx - p.x, tz - p.z) > 1.5) want = 1.4;
    }
    this.pace = damp(this.pace, want, 4, dt);
    if (this.pace < 0.05) return;
    const yaw = this.root.rotation.y + clamp(wrapAngle(Math.atan2(tx - p.x, tz - p.z) - this.root.rotation.y), -3.4 * dt, 3.4 * dt);
    const spot = { x: p.x + Math.sin(yaw) * this.pace * dt, z: p.z + Math.cos(yaw) * this.pace * dt };
    footing.resolve(spot, p.y);
    const y = footing.at(spot.x, spot.z, p.y + 0.6);
    // Water and cliffs stop it; it is hidden and called again once the rider is far off.
    if (y < -0.4 || Math.abs(y - p.y) > 0.6 + this.pace * dt * 1.4) this.pace = 0;
    else p.set(spot.x, damp(p.y, y, 14, dt), spot.z);
    this.root.rotation.set(0, yaw, 0, 'YXZ');
  }

  /** Stands on show: idle on the ground, or beating its wings in place. */
  exhibit(at: Vector3, yaw: number, airborne: boolean): void {
    this.root.visible = true;
    this.root.position.copy(at);
    this.root.rotation.set(0, yaw, 0, 'YXZ');
    this.last = 'none';
    this.shown = airborne ? 'air' : 'none';
  }

  private shown: Riding = 'none';
  display(dt: number): void {
    this.animate(dt, 0, this.shown, this.shown === 'none');
  }

  /** Places the rider (a child of a group sharing this steed's position) on the moving back. */
  seat(rider: Object3D): void {
    this.root.updateMatrixWorld(true);
    this.saddle.getWorldPosition(this.at);
    rider.parent!.updateMatrixWorld(true);
    rider.parent!.worldToLocal(this.at);
    rider.position.set(0, this.at.y - RIDER_DROP, this.at.z);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const m = o.material as MeshStandardMaterial;
      for (const map of new Set([m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap, m.emissiveMap])) map?.dispose();
      m.dispose();
      o.geometry.dispose();
    });
  }
}
