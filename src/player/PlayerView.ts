import { AnimationMixer, Group, LoopOnce, Mesh, Quaternion, Skeleton, SkinnedMesh, Vector3, type AnimationAction, type MeshStandardMaterial, type Object3D, type Texture } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { damp, wrapAngle } from '../shared/math';
import { GAITS, TECHNIQUES, type CharacterState } from '../shared/motor';
import { glslColor, mood } from '../world/atmosphere';
import { NO_REFLECT_LAYER } from '../world/Water';
import type { Body } from './bodies';
import type { GearKind } from '../shared/survival/items';
import { createPlayerClips, HOLDS, SWINGS, type ClipName, type SwingClip } from './clips';
import { createSword } from './sword';
import { createStaff } from './staff';
import type { Steed } from './Steed';

/** Fast techniques override the arms almost completely while legs keep their gait. */
const TECHNIQUE_WEIGHT = 9;
const STAFF_HEIGHT = 0.8;
const UPRIGHT = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);

const GAIT_CLIPS: readonly ClipName[] = ['idle', 'walk', 'run', 'jump', 'fall', 'swim', 'ride', 'meditate', 'fly', 'perch', 'salute', 'gather'];
/** Moves a weapon runs through while the attack is held. */
const MOVES: Record<GearKind, readonly SwingClip[]> = {
  sword: ['strike', 'slash', 'thrust'], staff: ['slash', 'strike', 'thrust'], club: ['strike', 'slash'], torch: ['slash'], spear: ['thrust'], axe: ['chop'], pickaxe: ['mine'], shovel: ['dig'], bow: ['jab'], rod: ['strike'],
};
const FISTS: readonly SwingClip[] = ['punch', 'jab'];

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
  private pitch = 0;
  private lastAct = 0;
  /** What the hands are busy with, set by whoever knows the equipment. */
  gear: GearKind | null = null;
  swing: number = TECHNIQUES.strike.duration;
  angling = false;
  /** The sword or staff ridden in flight, and the walking staff of those who carry one. */
  private readonly vessel: Object3D;
  private readonly cane: Object3D | null;
  private item: Object3D | null = null;
  private shield: Object3D | null = null;
  private current: SwingClip = 'punch';
  private readonly turn = new Quaternion();

  /** With `proxy`, a lighter copy on the same skeleton stands in for shadows and reflections. */
  constructor(gltf: GLTF, environment: Texture, private readonly body: Body, proxy: GLTF | null = null) {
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
          outgoingLight += ${glslColor(mood.skyLight)} * rim * ( 0.12 + 0.5 * min( 0.12, dot( diffuseColor.rgb, vec3( 0.33 ) ) ) );
          #include <opaque_fragment>`);
      };
    });
    if (proxy) this.attachProxy(proxy, environment);
    const create = body.staff ? createStaff : createSword;
    this.vessel = create(environment);
    if (body.staff) this.vessel.position.set(0, STAFF_HEIGHT, 0.12);
    else {
      this.vessel.scale.set(2.3, 2, 2.15);
      this.vessel.position.set(0, -0.05, -1.15);
    }
    this.root.add(this.vessel);
    this.cane = body.staff ? create(environment) : null;
    if (this.cane) {
      this.cane.position.set(-0.01, -0.09, 0.03);
      this.bone('rightHand').add(this.cane);
      this.cane.visible = false;
    }
    this.vessel.visible = false;
    this.mixer = new AnimationMixer(this.model);
    const clips = createPlayerClips(this.model);
    this.actions = {} as Record<ClipName, AnimationAction>;
    this.weights = {} as Record<ClipName, number>;
    for (const name of Object.keys(clips) as ClipName[]) {
      const a = this.mixer.clipAction(clips[name]);
      if (name === 'jump' || name === 'salute' || name === 'gather' || (SWINGS as readonly string[]).includes(name)) {
        a.setLoop(LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      this.weights[name] = name === 'idle' ? 1 : 0;
      a.play().setEffectiveWeight(this.weights[name]);
      this.actions[name] = a;
    }
  }

  bone(name: string): Object3D {
    return this.model.getObjectByName(name) ?? this.model;
  }

  get skinned(): Object3D {
    return this.model;
  }

  /** Puts something into the hands; ownership stays with the caller. */
  hold(item: Object3D | null, kind: GearKind | null, shield: Object3D | null): void {
    this.item?.removeFromParent();
    this.shield?.removeFromParent();
    [this.item, this.gear, this.shield] = [item, kind, shield];
    if (item && kind === 'bow') {
      item.position.set(0, -0.07, 0.02);
      item.rotation.set(Math.PI / 2, 0, Math.PI / 2, 'XYZ');
      this.bone('leftHand').add(item);
    } else if (item) {
      item.position.set(0, -0.075, 0.015);
      item.rotation.set(0.32, 0, Math.PI / 2);
      this.bone('rightHand').add(item);
    }
    if (!shield) return;
    shield.position.set(0.075, -0.13, 0.02);
    shield.rotation.set(0, Math.PI / 2, 0);
    this.bone('leftLowerArm').add(shield);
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

  /** `steed` is whatever carries the cultivator right now, if anything does. */
  update(s: CharacterState, dt: number, steed: Steed | null): void {
    const speed = Math.hypot(s.vx, s.vz);
    const foot = GAITS.foot;
    this.airborne = s.grounded || s.swimming ? 0 : this.airborne + dt;

    const target: Partial<Record<ClipName, number>> = {};
    const flying = s.stance === 'flying';
    if (s.stance === 'mounted' || (flying && steed)) target.ride = 1;
    else if (flying) target[this.body.staff ? 'perch' : 'fly'] = 1;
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
    const whole = s.act === 'salute' || s.act === 'gather' ? s.act : null;
    if (whole) {
      for (const name of Object.keys(target) as ClipName[]) target[name] = 0;
      target[whole] = 1;
    }
    if (s.act !== 'none' && s.actTime < this.lastAct) {
      const moves = this.gear ? MOVES[this.gear] : FISTS;
      if (whole) this.actions[whole].reset().play();
      else if (s.act === 'strike' || s.act === 'wave') {
        this.current = s.act === 'wave' ? 'wave' : moves[s.combo % moves.length]!;
        this.actions[this.current].reset().play().setEffectiveTimeScale(s.act === 'wave' ? 1 : TECHNIQUES.strike.duration / this.swing);
        this.weights[this.current] = Math.max(this.weights[this.current], 0.6);
      }
    }
    this.lastAct = s.act === 'none' ? Infinity : s.actTime;
    if ((target.jump ?? 0) > 0 && this.weights.jump < 0.05) this.actions.jump.reset().play();

    // Techniques sit on top of the gait blend instead of competing with it.
    const length = s.act === 'wave' ? TECHNIQUES.wave.duration : this.swing;
    const busy = (s.act === 'strike' || s.act === 'wave') && s.actTime < length * 0.9;
    for (const name of SWINGS) this.weights[name] = damp(this.weights[name], busy && name === this.current ? 1 : 0, 18, dt);
    for (const name of HOLDS) this.weights[name] = damp(this.weights[name], Number(name === 'draw' ? s.draw > 0 : name === 'block' ? s.blocking : this.angling && !busy), 14, dt);
    let total = 0;
    const rate = target.jump || target.fall ? 16 : 11;
    for (const name of GAIT_CLIPS) total += this.weights[name] = damp(this.weights[name], target[name] ?? 0, rate, dt);
    for (const name of GAIT_CLIPS) this.actions[name].setEffectiveWeight(this.weights[name] / Math.max(total, 1e-4));
    for (const name of [...SWINGS, ...HOLDS]) this.actions[name].setEffectiveWeight(this.weights[name] * TECHNIQUE_WEIGHT);
    if (s.draw > 0) this.actions.draw.setEffectiveTimeScale(0).time = s.draw * 0.99;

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
    const bank = flying ? 0.42 : 0.16;
    this.lean = damp(this.lean, s.grounded || flying ? Math.max(-bank, Math.min(bank, -turn * speed * (flying ? 0.014 : 0.0045))) : 0, flying ? 4 : 7, dt);
    this.pitch = damp(this.pitch, flying ? Math.min(0.16, speed * 0.006) - s.vy * 0.022 : 0, 5, dt);
    this.vessel.visible = flying && !steed;
    const free = s.stance !== 'meditating' && !s.swimming;
    if (this.item) this.item.visible = free && s.act !== 'gather';
    if (this.shield) this.shield.visible = free;
    if (this.cane) this.cane.visible = free && !this.vessel.visible && !this.item && !busy && !whole;

    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.set(this.pitch, s.yaw, this.lean, 'YXZ');
    if (steed) {
      if (flying) steed.root.rotation.copy(this.root.rotation);
      steed.seat(this.model);
    } else this.model.position.set(0, s.swimming ? -0.12 : 0, 0);
    if (this.cane?.visible) this.plantStaff(this.cane);
  }

  /** Keeps the walking staff upright whatever the arm does. */
  private plantStaff(cane: Object3D): void {
    this.root.updateMatrixWorld(true);
    cane.parent!.getWorldQuaternion(this.turn).invert();
    cane.quaternion.copy(this.turn.multiply(this.root.quaternion).multiply(UPRIGHT));
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.hold(null, null, null);
    this.model.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const m = o.material as MeshStandardMaterial;
      m.map?.dispose();
      m.normalMap?.dispose();
      m.metalnessMap?.dispose();
      m.dispose();
      o.geometry.dispose();
    });
  }
}
