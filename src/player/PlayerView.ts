import { AnimationMixer, Group, LoopOnce, Mesh, Skeleton, SkinnedMesh, type AnimationAction, type MeshStandardMaterial, type Object3D, type Texture } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { damp, wrapAngle } from '../shared/math';
import { GAITS, type CharacterState } from '../shared/motor';
import { glslColor, mood } from '../world/atmosphere';
import { NO_REFLECT_LAYER } from '../world/Water';
import { createPlayerClips, type ClipName } from './clips';
import type { HorseView } from './HorseView';

/** Presents a CharacterState. Holds no gameplay logic, so remote players can reuse it with network snapshots. */
export class PlayerView {
  readonly root = new Group();
  private readonly model: Object3D;
  private readonly mixer: AnimationMixer;
  private readonly actions: Record<ClipName, AnimationAction>;
  private readonly weights: Record<ClipName, number>;
  private airborne = 0;
  private lean = 0;
  private lastYaw = 0;

  /** With `proxy`, a lighter copy on the same skeleton stands in for shadows and reflections. */
  constructor(gltf: GLTF, environment: Texture, proxy: GLTF | null = null) {
    this.model = gltf.scene;
    this.root.add(this.model);
    this.model.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.castShadow = true;
      o.receiveShadow = true;
      // Skinned bounds follow the bind pose; the hero is always on screen anyway.
      o.frustumCulled = false;
      const m = o.material as MeshStandardMaterial;
      m.envMap = environment;
      m.envMapIntensity = 0.85;
      m.shadowSide = 2;
      if (m.normalMap) m.normalScale.setScalar(0.8);
      // A soft sky rim lifts the dark robe off dark backgrounds.
      m.onBeforeCompile = (s) => {
        s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
          float rim = pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 3.0 );
          outgoingLight += ${glslColor(mood.skyLight)} * rim * ( 0.12 + 0.5 * dot( diffuseColor.rgb, vec3( 0.33 ) ) );
          #include <opaque_fragment>`);
      };
    });
    if (proxy) this.attachProxy(proxy, environment);
    this.mixer = new AnimationMixer(this.model);
    const clips = createPlayerClips(this.model);
    this.actions = {} as Record<ClipName, AnimationAction>;
    this.weights = {} as Record<ClipName, number>;
    for (const name of Object.keys(clips) as ClipName[]) {
      const a = this.mixer.clipAction(clips[name]);
      if (name === 'jump') {
        a.setLoop(LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      this.weights[name] = name === 'idle' ? 1 : 0;
      a.play().setEffectiveWeight(this.weights[name]);
      this.actions[name] = a;
    }
  }

  private attachProxy(proxy: GLTF, environment: Texture): void {
    const detailed: SkinnedMesh[] = [];
    this.model.traverse((o) => { if (o instanceof SkinnedMesh) detailed.push(o); });
    proxy.scene.updateMatrixWorld(true);
    proxy.scene.traverse((o) => {
      if (!(o instanceof SkinnedMesh)) return;
      const bones = o.skeleton.bones.map((b) => this.model.getObjectByName(b.name));
      if (bones.some((b) => !b)) return;
      const stand = new SkinnedMesh(o.geometry, o.material as MeshStandardMaterial);
      stand.bind(new Skeleton(bones as typeof o.skeleton.bones, o.skeleton.boneInverses), o.bindMatrix);
      (stand.material as MeshStandardMaterial).envMap = environment;
      stand.castShadow = true;
      stand.frustumCulled = false;
      // An empty draw range skips the main view, where the detailed mesh is on screen.
      stand.onBeforeRender = (_renderer, _scene, camera) => stand.geometry.setDrawRange(0, camera.layers.isEnabled(NO_REFLECT_LAYER) ? 0 : Infinity);
      stand.onBeforeShadow = () => stand.geometry.setDrawRange(0, Infinity);
      detailed[0]!.parent!.add(stand);
      for (const d of detailed) {
        d.castShadow = false;
        d.layers.set(NO_REFLECT_LAYER);
      }
    });
  }

  update(s: CharacterState, dt: number, horse: HorseView | null): void {
    const speed = Math.hypot(s.vx, s.vz);
    const foot = GAITS.foot;
    this.airborne = s.grounded || s.swimming ? 0 : this.airborne + dt;

    const target: Partial<Record<ClipName, number>> = {};
    if (s.stance === 'mounted') target.ride = 1;
    else if (s.stance === 'meditating') target.meditate = 1;
    else if (s.swimming) target.swim = 1;
    else if (this.airborne > 0.09) {
      if (s.vy > 1) target.jump = 1;
      else target.fall = 1;
    } else {
      const move = Math.min(1, speed / (foot.walk * 0.8));
      const run = Math.min(1, Math.max(0, (speed - foot.walk) / (foot.run - foot.walk)));
      target.idle = 1 - move;
      target.walk = move * (1 - run);
      target.run = move * run;
    }
    if ((target.jump ?? 0) > 0 && this.weights.jump < 0.05) this.actions.jump.reset().play();

    let total = 0;
    const rate = target.jump || target.fall ? 16 : 11;
    for (const name of Object.keys(this.actions) as ClipName[]) total += this.weights[name] = damp(this.weights[name], target[name] ?? 0, rate, dt);
    for (const name of Object.keys(this.actions) as ClipName[]) this.actions[name].setEffectiveWeight(this.weights[name] / Math.max(total, 1e-4));

    // Walk and run share one phase so blends never cross their feet.
    this.actions.walk.setEffectiveTimeScale(Math.max(0.6, speed / foot.walk) * 0.92);
    this.actions.run.setEffectiveTimeScale(Math.max(0.7, speed / foot.run) ** 0.7);
    const lead = this.weights.run > this.weights.walk ? this.actions.run : this.actions.walk;
    const follow = lead === this.actions.run ? this.actions.walk : this.actions.run;
    follow.time = (lead.time / lead.getClip().duration) * follow.getClip().duration;
    this.actions.swim.setEffectiveTimeScale(0.55 + speed * 0.25);
    this.actions.ride.setEffectiveTimeScale(speed > 5 ? 1 : 0.35);
    this.mixer.update(dt);

    const turn = dt > 0 ? wrapAngle(s.yaw - this.lastYaw) / dt : 0;
    this.lastYaw = s.yaw;
    this.lean = damp(this.lean, s.grounded ? Math.max(-0.16, Math.min(0.16, -turn * speed * 0.0045)) : 0, 7, dt);

    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.set(0, s.yaw, this.lean, 'YXZ');
    if (s.stance === 'mounted' && horse) horse.seat(this.model);
    else this.model.position.set(0, s.swimming ? -0.12 : 0, 0);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.model.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const m = o.material as MeshStandardMaterial;
      m.map?.dispose();
      m.metalnessMap?.dispose();
      m.dispose();
      o.geometry.dispose();
    });
  }
}
