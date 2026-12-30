import { PerspectiveCamera, Vector3 } from 'three';
import type { InputFrame } from '../input/InputManager';
import type { CollisionWorld } from '../shared/collision';
import { WATER_LEVEL } from '../shared/config';
import { clamp, damp, wrapAngle } from '../shared/math';
import type { CharacterState } from '../shared/motor';
import type { SteedSpec } from './mounts';

const MIN_PITCH = -0.42;
const MAX_PITCH = 1.25;
const CLEARANCE = 0.28;

/** Orbiting third-person camera. Yaw 0 looks toward -Z; it never clips terrain or buildings. */
export class FollowCamera {
  readonly camera = new PerspectiveCamera(58, 1, 0.12, 1100);
  yaw: number;
  pitch = 0.16;
  private zoom = 5.4;
  private distance = 5.4;
  private readonly pivot = new Vector3(NaN, 0, 0);
  private readonly dir = new Vector3();
  private idleLook = 0;
  /** Gently swings behind the runner when the player is not steering the view (touch only). */
  autoFollow = false;

  constructor(characterYaw: number) {
    this.yaw = wrapAngle(characterYaw - Math.PI);
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    // Keep a usable horizontal view in portrait.
    this.camera.fov = this.camera.aspect < 1 ? 72 : 58;
    this.camera.updateProjectionMatrix();
  }

  update(input: InputFrame, s: CharacterState, world: CollisionWorld, dt: number, steed?: SteedSpec): void {
    this.yaw = wrapAngle(this.yaw - input.lookX);
    this.pitch = clamp(this.pitch + input.lookY, MIN_PITCH, MAX_PITCH);
    this.zoom = clamp(this.zoom * Math.exp(input.zoom), 2.2, 11);

    this.idleLook = input.lookX || input.lookY ? 0 : this.idleLook + dt;
    const speed = Math.hypot(s.vx, s.vz);
    if (this.autoFollow && this.idleLook > 1.1 && speed > 2) {
      const delta = wrapAngle(s.yaw - Math.PI - this.yaw);
      if (Math.abs(delta) < 2.3) this.yaw = wrapAngle(this.yaw + delta * Math.min(1, dt * 0.9));
    }

    const eye = steed ? steed.eye : s.stance === 'meditating' ? 0.95 : s.swimming ? 1.35 : 1.55;
    if (Number.isNaN(this.pivot.x) || this.pivot.distanceToSquared(this.dir.set(s.x, s.y + eye, s.z)) > 100) this.pivot.set(s.x, s.y + eye, s.z);
    this.pivot.x = damp(this.pivot.x, s.x, 24, dt);
    this.pivot.z = damp(this.pivot.z, s.z, 24, dt);
    this.pivot.y = damp(this.pivot.y, s.y + eye, 11, dt);

    const cp = Math.cos(this.pitch);
    this.dir.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);
    const wanted = this.zoom * (steed ? steed.room : s.stance === 'flying' ? 1.45 : 1);
    const free = world.raycast(this.pivot.x, this.pivot.y, this.pivot.z, this.dir.x, this.dir.y, this.dir.z, wanted, CLEARANCE);
    // Pull in at once so walls never cross the lens, ease back out.
    this.distance = free < this.distance ? Math.max(0.6, free) : damp(this.distance, Math.max(0.6, free), 5, dt);

    const p = this.camera.position.copy(this.pivot).addScaledVector(this.dir, this.distance);
    p.y = Math.max(p.y, world.heightAt(p.x, p.z) + CLEARANCE, WATER_LEVEL + 0.22);
    this.camera.lookAt(this.pivot);
    this.camera.updateMatrixWorld();
  }
}
