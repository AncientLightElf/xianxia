import { AnimationMixer, Mesh, type AnimationAction, type MeshStandardMaterial, type Object3D } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { damp } from '../shared/math';
import { STEEDS } from './mounts';
import { Steed, type Riding } from './Steed';

type Gait = 'idle' | 'walk' | 'gallop';

export class HorseView extends Steed {
  private readonly mixer: AnimationMixer;
  private readonly actions: Record<Gait, AnimationAction>;
  private readonly weights: Record<Gait, number> = { idle: 1, walk: 0, gallop: 0 };
  protected readonly saddle: Object3D;

  constructor(gltf: GLTF) {
    super(STEEDS.horse);
    const model = gltf.scene;
    model.scale.setScalar(this.spec.scale);
    this.root.add(model);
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

  protected animate(dt: number, speed: number, riding: Riding, grounded: boolean): void {
    const gallop = Math.min(1, Math.max(0, (speed - 3.4) / 2.6));
    const walk = Math.min(1, speed / 1.2) * (1 - gallop);
    const target: Record<Gait, number> = { gallop, walk, idle: 1 - Math.min(1, gallop + walk) };
    for (const g of Object.keys(target) as Gait[]) this.actions[g].setEffectiveWeight((this.weights[g] = damp(this.weights[g], target[g], 7, dt)));
    this.actions.walk.setEffectiveTimeScale(Math.max(0.7, speed / 1.9));
    this.actions.gallop.setEffectiveTimeScale(Math.max(0.6, speed / 10.5));
    this.mixer.update(grounded || riding === 'none' ? dt : dt * 0.35);
  }

  override dispose(): void {
    this.mixer.stopAllAction();
    super.dispose();
  }
}
