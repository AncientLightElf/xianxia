import { AnimationMixer, Box3, Group, Mesh, SkeletonHelper, SkinnedMesh, Vector3, type AnimationAction, type Bone, type LineBasicMaterial, type MeshStandardMaterial, type Quaternion, type Texture } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BeastView } from '../player/BeastView';
import { createPlayerClips, type ClipName } from '../player/clips';
import { HorseView } from '../player/HorseView';
import { STEEDS } from '../player/mounts';
import type { Steed } from '../player/Steed';
import { createCharacter } from '../shared/motor';
import type { Entry } from './roster';
import { createSculptClips } from './sculptClips';

export type Move = ClipName | 'bind' | 'joints';
export const PERSON_MOVES: readonly (readonly [Move, string])[] = [
  ['idle', 'Idle'], ['walk', 'Walk'], ['run', 'Run'], ['jump', 'Jump'], ['fall', 'Fall'], ['strike', 'Strike'], ['wave', 'Qi Slash'], ['meditate', 'Meditate'], ['ride', 'Ride'], ['fly', 'Sword Flight'],
  ['perch', 'Staff Flight'], ['swim', 'Swim'], ['salute', 'Salute'], ['joints', 'Joint Test'], ['bind', 'Bind Pose'],
];
export const BEAST_MOVES: readonly (readonly [Move, string])[] = [['idle', 'Idle'], ['walk', 'Walk'], ['run', 'Run'], ['fly', 'Fly'], ['strike', 'Strike'], ['joints', 'Joint Test'], ['bind', 'Bind Pose']];

/** Seconds each joint takes to bend out and back. */
const JOINT_TIME = 1.1;
/** An edge this much longer than sculpted reads as torn cloth. */
const TORN = 2.5;
/** Hip height the clips were authored for, in metres. */
const HERO_HIPS = 1.1;
const ORIGIN = new Vector3();
const FLYERS = new Set(['lion', 'roc', 'wraith']);

export interface Report { bones: number; triangles: number; loose: number; idle: string[]; worst: { move: string; torn: number } | null }

/** One model on show, played by the same clips and gaits the game uses. */
export class Exhibit {
  readonly root = new Group();
  readonly size = new Vector3();
  readonly bones: Bone[] = [];
  triangles = 0;
  move: Move = 'idle';
  private readonly skins: SkinnedMesh[] = [];
  private readonly rest = new Map<Bone, { q: Quaternion; p: Vector3 }>();
  private readonly mixer: AnimationMixer | null = null;
  private readonly actions: Partial<Record<Move, AnimationAction>> = {};
  private readonly steed: Steed | null = null;
  private readonly state = createCharacter();
  private helper: SkeletonHelper | null = null;
  private time = 0;

  constructor(readonly entry: Entry, gltf: GLTF, environment: Texture) {
    if (entry.steed === 'horse') this.steed = new HorseView(gltf);
    else if (entry.steed === 'wraith') this.steed = new BeastView(gltf, { ...STEEDS.wraith, tilt: 0 }, environment);
    else if (entry.steed) this.steed = new BeastView(gltf, STEEDS[entry.steed], environment);
    else if (gltf.scene.getObjectByName('foreLeftUpper') && !gltf.scene.getObjectByName('spine1')) this.steed = new BeastView(gltf, { ...STEEDS.wolf, scale: entry.tall ?? 1 }, environment);
    const model = this.steed?.root ?? gltf.scene;
    model.visible = true;
    this.root.add(model);
    model.traverse((o) => {
      if ((o as Bone).isBone) {
        this.bones.push(o as Bone);
        this.rest.set(o as Bone, { q: o.quaternion.clone(), p: o.position.clone() });
      }
      if (!(o instanceof Mesh)) return;
      o.frustumCulled = false;
      this.triangles += (o.geometry.index?.count ?? o.geometry.attributes.position!.count) / 3;
      const m = o.material as MeshStandardMaterial;
      m.envMap = environment;
      m.envMapIntensity = 0.85;
      if (!m.map && !m.vertexColors) m.color.set('#a59c8e');
      if (o instanceof SkinnedMesh) this.skins.push(o);
    });
    const hips = model.getObjectByName('hips');
    const clips = this.steed ? null : hips ? createPlayerClips(model, Math.min(1, hips.position.y / HERO_HIPS)) : createSculptClips(model);
    if (clips) {
      this.mixer = new AnimationMixer(model);
      this.mixer.timeScale = entry.pace ?? 1;
      this.person = 'ride' in clips;
      for (const [name, clip] of Object.entries(clips)) this.actions[name as ClipName] = this.mixer.clipAction(clip);
    }
    this.play('idle');
    this.update(0.02);
    this.root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(this.root, true);
    box.getSize(this.size);
    const centre = box.getCenter(new Vector3());
    model.position.x -= centre.x;
    model.position.z -= centre.z;
    model.position.y -= box.min.y;
    this.offset = model.position.clone();
  }

  private readonly offset: Vector3;
  private readonly person: boolean = false;

  get rigged(): boolean {
    return this.skins.length > 0;
  }

  get moves(): readonly (readonly [Move, string])[] {
    if (this.person) return PERSON_MOVES;
    if (this.mixer) return BEAST_MOVES.filter(([m]) => m === 'joints' || m === 'bind' || this.actions[m]);
    if (!this.steed) return [];
    return BEAST_MOVES.filter(([m]) => m !== 'strike' && (m !== 'fly' || FLYERS.has(this.entry.steed!)));
  }

  play(move: Move): void {
    if (this.moves.length > 0 && !this.moves.some(([m]) => m === move)) move = 'idle';
    this.move = move;
    this.time = 0;
    this.mixer?.stopAllAction();
    this.reset();
    const action = this.actions[move];
    // Techniques only move the arms, so they are shown on top of the idle stance.
    if (this.person && (move === 'strike' || move === 'wave')) {
      this.actions.idle!.reset().setEffectiveWeight(0.05).play();
      action!.reset().setEffectiveWeight(1).play();
    } else action?.reset().setEffectiveWeight(1).play();
  }

  private reset(): void {
    for (const [bone, { q, p }] of this.rest) {
      bone.quaternion.copy(q);
      bone.position.copy(p);
    }
  }

  update(dt: number): void {
    this.time += dt;
    if (this.move === 'joints') this.bend();
    else if (this.move !== 'bind') {
      this.mixer?.update(dt);
      this.drive(dt * (this.steed ? this.entry.pace ?? 1 : 1));
    }
  }

  private drive(dt: number): void {
    if (!this.steed) return;
    if (this.move === 'idle') {
      this.steed.exhibit(this.offset ?? ORIGIN, 0, false);
      this.steed.display(dt);
      return;
    }
    const s = this.state;
    s.vz = this.move === 'walk' ? 2.2 : this.move === 'run' ? 11 : this.move === 'fly' ? 14 : 0;
    s.grounded = this.move !== 'fly';
    this.steed.update(s, dt, { at: () => 0, resolve: () => undefined }, this.move === 'fly' ? 'air' : 'ground');
    this.steed.root.rotation.set(0, 0, 0);
    if (this.offset) this.steed.root.position.copy(this.offset);
  }

  /** Joint being bent by the joint test. */
  get bending(): string {
    return this.move === 'joints' ? this.jointList[Math.floor(this.time / JOINT_TIME) % this.jointList.length]!.name : '';
  }

  /** Fingers and leaf bones say little; the joints that carry cloth do. */
  private get jointList(): Bone[] {
    const main = this.bones.filter((b) => !/Thumb|Index|Middle|Ring|Little|Toes|_rootJoint|end/i.test(b.name));
    return main.length > 0 ? main : this.bones;
  }

  private bend(): void {
    this.reset();
    const joints = this.jointList;
    const bone = joints[Math.floor(this.time / JOINT_TIME) % joints.length]!;
    const swing = Math.sin(((this.time % JOINT_TIME) / JOINT_TIME) * Math.PI * 2);
    const reach = /hips|spine|chest|body|neck|head/i.test(bone.name) ? 0.35 : 0.8;
    if (/Shoulder|UpperArm/.test(bone.name)) bone.rotateZ(swing * reach * (bone.name.startsWith('left') ? 1 : -1));
    else if (/LowerArm/.test(bone.name)) bone.rotateX(-Math.abs(swing) * 1.5);
    else if (/LowerLeg/.test(bone.name)) bone.rotateX(Math.abs(swing) * 1.3);
    else bone.rotateX(swing * reach);
  }

  showBones(on: boolean): void {
    if (!on) {
      this.helper?.removeFromParent();
      this.helper?.dispose();
      this.helper = null;
      return;
    }
    if (this.helper || this.bones.length === 0) return;
    this.helper = new SkeletonHelper(this.root);
    const m = this.helper.material as LineBasicMaterial;
    m.depthTest = false;
    m.transparent = true;
    this.helper.renderOrder = 9;
    // The helper draws in world space.
    this.helper.matrixAutoUpdate = true;
    this.root.parent?.add(this.helper);
  }

  bonesVisible(on: boolean): void {
    if (this.helper) this.helper.visible = on;
  }

  wire(on: boolean): void {
    this.root.traverse((o) => { if (o instanceof Mesh) (o.material as MeshStandardMaterial).wireframe = on; });
  }

  /** Measures the rig: loose vertices, bones nobody listens to, and cloth that tears in any move. */
  inspect(): Report {
    const report: Report = { bones: this.bones.length, triangles: Math.round(this.triangles), loose: 0, idle: [], worst: null };
    if (!this.rigged) return report;
    const used = new Set<Bone>();
    for (const skin of this.skins) {
      const { skinIndex, skinWeight } = skin.geometry.attributes;
      for (let i = 0; i < skinWeight!.count; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          const w = skinWeight!.getComponent(i, k);
          sum += w;
          if (w > 0.02) used.add(skin.skeleton.bones[skinIndex!.getComponent(i, k)]!);
        }
        if (Math.abs(sum - 1) > 0.05) report.loose++;
      }
    }
    report.idle = this.bones.filter((b) => !used.has(b) && !b.children.some((c) => used.has(c as Bone))).map((b) => b.name);

    const [move, time] = [this.move, this.time];
    this.play('bind');
    const sculpted = this.edges();
    const longest = this.size.y * 0.012;
    for (const [candidate, label] of this.moves) {
      if (candidate === 'bind' || candidate === 'joints') continue;
      this.play(candidate);
      for (let i = 0; i < 5; i++) {
        this.update(0.17);
        const now = this.edges();
        let torn = 0;
        for (let e = 0; e < now.length; e++) if (now[e]! > longest && now[e]! > sculpted[e]! * TORN) torn++;
        const share = (torn / now.length) * 100;
        if (!report.worst || share > report.worst.torn) report.worst = { move: label, torn: share };
      }
    }
    this.play(move);
    this.time = time;
    return report;
  }

  /** Lengths of evenly picked edges in the current pose. */
  private edges(): Float32Array {
    const SAMPLES = 9000;
    this.root.updateMatrixWorld(true);
    const out: number[] = [];
    const [a, b] = [new Vector3(), new Vector3()];
    for (const skin of this.skins) {
      skin.skeleton.update();
      const { index, attributes } = skin.geometry;
      const count = index?.count ?? attributes.position!.count;
      const step = Math.max(1, Math.round(this.triangles / SAMPLES)) * 3;
      for (let i = 0; i + 1 < count; i += step) {
        const [p, q] = index ? [index.getX(i), index.getX(i + 1)] : [i, i + 1];
        skin.getVertexPosition(p, a).applyMatrix4(skin.matrixWorld);
        skin.getVertexPosition(q, b).applyMatrix4(skin.matrixWorld);
        out.push(a.distanceTo(b));
      }
    }
    return Float32Array.from(out);
  }

  dispose(): void {
    this.showBones(false);
    this.mixer?.stopAllAction();
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const m = o.material as MeshStandardMaterial;
      for (const map of new Set([m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap, m.emissiveMap])) map?.dispose();
      m.dispose();
      o.geometry.dispose();
      if (o instanceof SkinnedMesh) o.skeleton.dispose();
    });
  }
}
