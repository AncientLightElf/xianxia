import { AnimationMixer, Group, Mesh, Vector3, type AnimationAction, type MeshStandardMaterial, type Object3D } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { damp } from '../shared/math';
import type { CharacterState } from '../shared/motor';

const SCALE = 0.0112;
/** Rider hips sit this far above the saddle bone; the rig's own hip height is subtracted by the caller's rest pose. */
const RIDER_DROP = 0.92;
const LEAVE_DISTANCE = 45;

type Gait = 'idle' | 'walk' | 'gallop';

export class HorseView {
  readonly root = new Group();
  private readonly mixer: AnimationMixer;
  private readonly actions: Record<Gait, AnimationAction>;
  private readonly weights: Record<Gait, number> = { idle: 1, walk: 0, gallop: 0 };
  private readonly saddle: Object3D;
  private readonly at = new Vector3();
  private pitch = 0;

  constructor(gltf: GLTF) {
    const model = gltf.scene;
    model.scale.setScalar(SCALE);
    this.root.add(model);
    this.root.visible = false;
    model.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
      (o.material as MeshStandardMaterial).envMapIntensity = 0.5;
    });
    this.saddle = model.getObjectByName('Spine1_03') ?? model;
    this.mixer = new AnimationMixer(model);
    const action = (name: Gait): AnimationAction => {
      const clip = gltf.animations.find((a) => a.name === name);
      if (!clip) throw new Error(`horse.glb is missing the "${name}" clip`);
      return this.mixer.clipAction(clip).play().setEffectiveWeight(this.weights[name]);
    };
    this.actions = { idle: action('idle'), walk: action('walk'), gallop: action('gallop') };
  }

  update(s: CharacterState, dt: number, groundAt: (x: number, z: number, y: number) => number): void {
    const mounted = s.stance === 'mounted';
    const speed = mounted ? Math.hypot(s.vx, s.vz) : 0;
    if (mounted) {
      this.root.visible = true;
      this.root.position.set(s.x, s.y, s.z);
      const [fx, fz] = [Math.sin(s.yaw) * 0.9, Math.cos(s.yaw) * 0.9];
      const slope = s.grounded ? Math.atan2(groundAt(s.x - fx, s.z - fz, s.y + 0.6) - groundAt(s.x + fx, s.z + fz, s.y + 0.6), 1.8) : -Math.max(-0.3, Math.min(0.3, s.vy * 0.04));
      this.pitch = damp(this.pitch, Math.max(-0.5, Math.min(0.5, slope)), 8, dt);
      this.root.rotation.set(this.pitch, s.yaw, 0, 'YXZ');
    } else if (this.root.visible && Math.hypot(this.root.position.x - s.x, this.root.position.z - s.z) > LEAVE_DISTANCE) this.root.visible = false;
    if (!this.root.visible) return;

    const gallop = Math.min(1, Math.max(0, (speed - 3.4) / 2.6));
    const walk = Math.min(1, speed / 1.2) * (1 - gallop);
    const target: Record<Gait, number> = { gallop, walk, idle: 1 - Math.min(1, gallop + walk) };
    for (const g of Object.keys(target) as Gait[]) this.actions[g].setEffectiveWeight((this.weights[g] = damp(this.weights[g], target[g], 7, dt)));
    this.actions.walk.setEffectiveTimeScale(Math.max(0.7, speed / 1.9));
    this.actions.gallop.setEffectiveTimeScale(Math.max(0.6, speed / 10.5));
    this.mixer.update(s.grounded || !mounted ? dt : dt * 0.35);
  }

  /** Places the rider (a child of a group sharing this horse's position) on the moving back. */
  seat(rider: Object3D): void {
    this.root.updateMatrixWorld(true);
    this.saddle.getWorldPosition(this.at);
    rider.parent!.updateMatrixWorld(true);
    rider.parent!.worldToLocal(this.at);
    rider.position.set(0, this.at.y - RIDER_DROP, this.at.z);
  }
}
