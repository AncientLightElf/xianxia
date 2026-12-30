import { Mesh, Object3D, type MeshStandardMaterial, type Texture } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { damp, lerp } from '../shared/math';
import type { SteedSpec } from './mounts';
import { Steed, type Riding } from './Steed';

const TAU = Math.PI * 2;
/** Footfall order as fractions of a stride: a four-beat walk that gathers into a gallop. */
const LEGS = [
  { name: 'hindLeft', walk: 0, gallop: 0, fore: false }, { name: 'foreLeft', walk: 0.25, gallop: 0.46, fore: true },
  { name: 'hindRight', walk: 0.5, gallop: 0.12, fore: false }, { name: 'foreRight', walk: 0.75, gallop: 0.6, fore: true },
] as const;

interface Leg { upper: Object3D; lower: Object3D; foot: Object3D; walk: number; gallop: number; fore: boolean; /** Rotation that brings the sculpted stance back under the body. */ level: number }

/** A sculpted beast on a small skeleton, moved procedurally: gait, breath, tail and wings. */
export class BeastView extends Steed {
  protected readonly saddle = new Object3D();
  private readonly bones: Record<string, Object3D> = {};
  private readonly legs: Leg[];
  private readonly tail: Object3D[];
  private readonly rest: number;
  private stride = 0;
  private time = 0;
  private wingBeat = 0;
  private move = 0;
  private rush = 0;
  private flight = 0;

  constructor(gltf: GLTF, spec: SteedSpec, environment: Texture) {
    super(spec);
    const model = gltf.scene;
    model.scale.setScalar(spec.scale);
    this.root.add(model);
    model.traverse((o) => {
      if (o.name) this.bones[o.name] = o;
      if (!(o instanceof Mesh)) return;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
      const m = o.material as MeshStandardMaterial;
      m.envMap = environment;
      m.envMapIntensity = 0.8;
      m.shadowSide = 2;
      if (m.map) m.map.anisotropy = 4;
    });
    const body = this.bones.body;
    if (!body) throw new Error(`${spec.asset} has no skeleton`);
    const [x, y, z] = spec.seat;
    this.saddle.position.set(x, y, z).sub(body.position);
    body.add(this.saddle);
    this.rest = body.position.y;
    this.legs = LEGS.filter((l) => this.bones[`${l.name}Upper`]).map((l) => {
      const [upper, lower, foot] = ['Upper', 'Lower', 'Foot'].map((part) => this.bones[l.name + part]!) as [Object3D, Object3D, Object3D];
      const [dy, dz] = [lower.position.y + foot.position.y, lower.position.z + foot.position.z];
      return { ...l, upper, lower, foot, level: Math.atan2(dz, -dy) };
    });
    this.tail = [1, 2, 3, 4, 5, 6].flatMap((i) => this.bones[`tail${i}`] ?? []);
  }

  protected animate(dt: number, speed: number, riding: Riding, grounded: boolean): void {
    const { body, chest, neck, head } = this.bones as Record<'body' | 'chest' | 'neck' | 'head', Object3D>;
    this.time += dt;
    const flying = riding === 'air';
    this.flight = damp(this.flight, flying ? 1 : 0, 5, dt);
    this.move = damp(this.move, flying ? 0 : Math.min(1, speed / 1.4), 8, dt);
    this.rush = damp(this.rush, flying ? 0 : Math.min(1, Math.max(0, (speed - 3.6) / 3.2)), 5, dt);
    const { move, rush, flight, time } = this;
    this.stride = (this.stride + (dt * speed * (grounded || flying ? 1 : 0.3)) / (this.spec.scale * lerp(0.92, 1.95, rush))) % 1;
    const breath = Math.sin(time * 1.6);
    const beat = Math.sin(this.stride * TAU);
    const surge = Math.cos(this.stride * TAU);

    for (const leg of this.legs) {
      const p = (this.stride + 1 - lerp(leg.walk, leg.gallop, rush)) % 1;
      const reach = lerp(0.34, leg.fore ? 0.62 : 0.74, rush);
      const lift = p > 0.5 ? Math.sin((p - 0.5) * TAU) : 0;
      const tuck = leg.fore ? 0.75 : 0.55;
      const swing = leg.level * 0.85 - reach * Math.cos(p * TAU) + (leg.fore ? -0.08 : 0.1) * rush;
      leg.upper.rotation.x = swing * move + tuck * flight;
      leg.lower.rotation.x = lift * lerp(0.6, 1.15, rush) * move + (leg.fore ? 0.85 : 0.35) * flight;
      leg.foot.rotation.x = (-swing * 0.45 + lift * 0.35) * move * (1 - flight) + 0.5 * flight;
    }
    body.position.y = this.rest + (0.012 * Math.cos(this.stride * TAU * 2) * (1 - rush) + 0.05 * surge * rush) * move + 0.018 * Math.sin(this.wingBeat + 2.2) * flight;
    body.rotation.x = 0.07 * beat * rush * move + (this.spec.tilt ?? 0);
    body.rotation.z = 0.025 * beat * move * (1 - rush);
    chest.rotation.x = -0.08 * Math.sin(this.stride * TAU + 0.6) * rush * move + 0.012 * breath;
    neck.rotation.x = -0.05 * beat * move + 0.02 * breath - (this.spec.tilt ?? 0) * 0.45;
    head.rotation.x = 0.06 * Math.sin(this.stride * TAU * (rush > 0.5 ? 1 : 2)) * move - 0.02 * breath - (this.spec.tilt ?? 0) * 0.3;
    head.rotation.y = 0.16 * Math.sin(time * 0.43) * Math.sin(time * 0.17) * (1 - move);
    const supple = Math.min(1, 3 / this.tail.length);
    this.tail.forEach((bone, i) => {
      bone.rotation.y = Math.sin(time * 1.3 - i * 0.7) * lerp(0.12, 0.05, rush);
      bone.rotation.x = ((0.10 * Math.sin(this.stride * TAU - i * 0.8) + 0.12) * rush + 0.10 * Math.sin(time * 1.9 - i) * flight) * supple;
    });
    this.beatWings(dt, speed, breath);
  }

  private beatWings(dt: number, speed: number, breath: number): void {
    const { wingLeft, wingRight, wingLeftTip, wingRightTip, legLeft, legRight } = this.bones;
    if (!wingLeft || !wingRight || !wingLeftTip || !wingRightTip) return;
    const { flight } = this;
    this.wingBeat += dt * lerp(5.2, 3.8, Math.min(1, speed / 24));
    const stroke = Math.sin(this.wingBeat);
    const follow = Math.sin(this.wingBeat - 0.9);
    // Folded wings open outward for flight; wings sculpted spread only beat.
    const open = this.spec.tilt === undefined ? 1 : 0;
    const lift = flight * (0.52 * stroke + 0.08 - 0.42 * open) + 0.015 * breath;
    const tip = flight * (0.4 * follow + 0.3 * open);
    wingLeft.rotation.set(0, -0.5 * open * flight, lift);
    wingRight.rotation.set(0, 0.5 * open * flight, -lift);
    wingLeftTip.rotation.set(0, -0.28 * open * flight, tip);
    wingRightTip.rotation.set(0, 0.28 * open * flight, -tip);
    for (const [name, k] of [['Mid', 0.55], ['Feather', 0.7]] as const) {
      this.bones[`wingLeft${name}`]?.rotation.set(0, 0, tip * k);
      this.bones[`wingRight${name}`]?.rotation.set(0, 0, -tip * k);
    }
    for (const leg of [legLeft, legRight]) if (leg) leg.rotation.x = 0.9 * flight;
  }
}
