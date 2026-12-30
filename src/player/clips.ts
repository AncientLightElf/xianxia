import { AnimationClip, Euler, Quaternion, QuaternionKeyframeTrack, VectorKeyframeTrack, type Object3D } from 'three';

/** Euler XYZ per bone. The rig rests with identity rotations: -X swings limbs forward, +Z/-Z opens the left/right arm. */
type Angles = readonly [x: number, y?: number, z?: number];
interface Pose { bones: Partial<Record<BoneName, Angles>>; lift?: number; shift?: number }

const BONES = [
  'hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot',
  'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand',
] as const;
type BoneName = (typeof BONES)[number];

export type ClipName = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'swim' | 'ride' | 'meditate';

const TAU = Math.PI * 2;
const pos = (v: number): number => Math.max(0, v);

interface Stride { swing: number; bias: number; knee: number; kneeRest: number; arm: number; elbow: number; lean: number; bob: number; sway: number; open: number }

/** Shared gait model: walk and run differ only in amplitude. */
function gait(t: number, g: Stride): Pose {
  const p = t * TAU;
  const leg = (o: number): [Angles, Angles, Angles] => {
    const s = Math.sin(p + o);
    const c = Math.cos(p + o);
    const thigh = -g.swing * s - g.bias;
    const knee = g.kneeRest + g.knee * pos(c + 0.18) ** 1.25;
    return [[thigh], [knee], [-0.25 * s * g.swing - Math.min(0, thigh) * 0.12 + 0.22 * pos(-c) * g.swing]];
  };
  const [lu, ll, lf] = leg(0);
  const [ru, rl, rf] = leg(Math.PI);
  const s = Math.sin(p);
  return {
    lift: g.bob * (Math.cos(p * 2 + 0.5) - 1),
    bones: {
      hips: [g.lean * 0.45, g.sway * s, 0], spine: [g.lean * 0.4, -g.sway * 0.9 * s, 0], chest: [g.lean * 0.3, -g.sway * 0.9 * s, 0],
      neck: [-g.lean * 0.4], head: [-g.lean * 0.55, g.sway * 0.7 * s, 0],
      leftUpperLeg: lu, leftLowerLeg: ll, leftFoot: lf, rightUpperLeg: ru, rightLowerLeg: rl, rightFoot: rf,
      leftUpperArm: [g.arm * s + g.lean * 0.6, 0, g.open], leftLowerArm: [-g.elbow - 0.25 * g.arm * pos(-s)],
      rightUpperArm: [-g.arm * s + g.lean * 0.6, 0, -g.open], rightLowerArm: [-g.elbow - 0.25 * g.arm * pos(s)],
    },
  };
}

const POSES: Record<ClipName, { duration: number; keys: number; at: (t: number) => Pose }> = {
  idle: {
    duration: 4.2, keys: 16,
    at: (t) => {
      const b = Math.sin(t * TAU);
      const w = Math.sin(t * TAU + 1.2);
      return {
        lift: -0.006 + 0.004 * b,
        bones: {
          spine: [0.012 * b, 0.02 * w], chest: [-0.02 * b], upperChest: [-0.016 * b], neck: [0.02], head: [0.012 * w, 0.05 * w],
          leftUpperArm: [0.05 + 0.02 * w, 0, 0.09 + 0.012 * b], rightUpperArm: [0.05 - 0.02 * w, 0, -0.09 - 0.012 * b],
          leftLowerArm: [-0.2 - 0.02 * b], rightLowerArm: [-0.2 - 0.02 * b],
          leftUpperLeg: [-0.02, 0, 0.035], rightUpperLeg: [0.03, 0, -0.035], leftLowerLeg: [0.03], rightLowerLeg: [0.03],
        },
      };
    },
  },
  walk: { duration: 1.06, keys: 20, at: (t) => gait(t, { swing: 0.46, bias: 0.04, knee: 0.62, kneeRest: 0.06, arm: 0.26, elbow: 0.28, lean: 0.05, bob: 0.014, sway: 0.07, open: 0.1 }) },
  run: { duration: 0.66, keys: 20, at: (t) => gait(t, { swing: 0.82, bias: 0.22, knee: 1.2, kneeRest: 0.2, arm: 0.5, elbow: 0.75, lean: 0.3, bob: 0.035, sway: 0.13, open: 0.2 }) },
  jump: {
    duration: 0.42, keys: 10,
    at: (t) => {
      const k = Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5);
      return {
        bones: {
          hips: [0.1 * k], spine: [0.08 * (1 - k)], chest: [-0.08 * k], head: [-0.1 * k],
          leftUpperLeg: [-0.95 * k - 0.1], leftLowerLeg: [1.15 * k + 0.1], leftFoot: [0.35 * k],
          rightUpperLeg: [0.18 * k], rightLowerLeg: [0.5 * k + 0.05], rightFoot: [0.5 * k],
          leftUpperArm: [-0.5 * k, 0, 0.1 + 0.55 * k], leftLowerArm: [-0.45], rightUpperArm: [0.4 * k, 0, -0.1 - 0.6 * k], rightLowerArm: [-0.4],
        },
      };
    },
  },
  fall: {
    duration: 1.1, keys: 12,
    at: (t) => {
      const w = Math.sin(t * TAU) * 0.06;
      return {
        bones: {
          hips: [0.06], chest: [-0.06], head: [0.12],
          leftUpperLeg: [-0.55 + w], leftLowerLeg: [0.8 - w], leftFoot: [0.35], rightUpperLeg: [-0.08 - w], rightLowerLeg: [0.55 + w], rightFoot: [0.45],
          leftUpperArm: [-0.25, 0, 0.85 + w], leftLowerArm: [-0.4], rightUpperArm: [-0.05, 0, -0.9 + w], rightLowerArm: [-0.4],
        },
      };
    },
  },
  swim: {
    duration: 1.7, keys: 18,
    at: (t) => {
      const p = t * TAU;
      const reach = 0.5 + 0.5 * Math.cos(p);
      const kick = Math.sin(p * 2) * 0.28;
      return {
        lift: 0.03 * Math.sin(p),
        bones: {
          hips: [0.62], spine: [-0.1], chest: [-0.14], neck: [-0.25], head: [-0.35],
          leftUpperLeg: [0.05 - kick], leftLowerLeg: [0.35 + pos(kick)], leftFoot: [0.6], rightUpperLeg: [0.05 + kick], rightLowerLeg: [0.35 + pos(-kick)], rightFoot: [0.6],
          leftUpperArm: [-1.1 - 0.9 * reach, 0, 0.9 - 0.75 * reach], leftLowerArm: [-0.25 - 0.4 * (1 - reach)],
          rightUpperArm: [-1.1 - 0.9 * reach, 0, -0.9 + 0.75 * reach], rightLowerArm: [-0.25 - 0.4 * (1 - reach)],
        },
      };
    },
  },
  ride: {
    duration: 0.7, keys: 10,
    at: (t) => {
      const b = Math.sin(t * TAU);
      return {
        lift: 0.012 * b,
        bones: {
          hips: [0.05 + 0.03 * b], spine: [0.05 - 0.03 * b], chest: [0.02], head: [-0.06],
          leftUpperLeg: [-1.02, 0, 0.62], leftLowerLeg: [1.12, 0, -0.3], leftFoot: [-0.15],
          rightUpperLeg: [-1.02, 0, -0.62], rightLowerLeg: [1.12, 0, 0.3], rightFoot: [-0.15],
          leftUpperArm: [-0.52 - 0.03 * b, 0, 0.06], leftLowerArm: [-0.72], rightUpperArm: [-0.52 + 0.03 * b, 0, -0.06], rightLowerArm: [-0.72],
        },
      };
    },
  },
  meditate: {
    duration: 5, keys: 14,
    at: (t) => {
      const b = Math.sin(t * TAU);
      return {
        lift: -0.93,
        bones: {
          spine: [0.02 + 0.012 * b], chest: [-0.02 * b], neck: [0.06], head: [0.08],
          leftUpperLeg: [-1.42, 0.75, 0.1], leftLowerLeg: [2.25, 0, -0.35], leftFoot: [0.5], rightUpperLeg: [-1.42, -0.75, -0.1], rightLowerLeg: [2.25, 0, 0.35], rightFoot: [0.5],
          leftUpperArm: [-0.3, 0, 0.2], leftLowerArm: [-0.95, 0, -0.25], rightUpperArm: [-0.3, 0, -0.2], rightLowerArm: [-0.95, 0, 0.25],
        },
      };
    },
  },
};

/** Authors keyframed clips for the hero, whose source model is rigged but ships without animation. */
export function createPlayerClips(root: Object3D): Record<ClipName, AnimationClip> {
  const hips = root.getObjectByName('hips');
  if (!hips) throw new Error('player.glb has no humanoid rig');
  const rest = hips.position.clone();
  const euler = new Euler();
  const q = new Quaternion();

  const make = (name: ClipName): AnimationClip => {
    const { duration, keys, at } = POSES[name];
    const times = Float32Array.from({ length: keys + 1 }, (_, i) => (i / keys) * duration);
    const poses = Array.from(times, (_, i) => at(i / keys));
    const tracks: (QuaternionKeyframeTrack | VectorKeyframeTrack)[] = BONES.map((bone) => {
      const values = new Float32Array(times.length * 4);
      poses.forEach((p, i) => {
        const [x = 0, y = 0, z = 0] = p.bones[bone] ?? [0];
        q.setFromEuler(euler.set(x, y, z)).toArray(values, i * 4);
      });
      return new QuaternionKeyframeTrack(`${bone}.quaternion`, times, values);
    });
    const lift = new Float32Array(times.length * 3);
    poses.forEach((p, i) => lift.set([rest.x, rest.y + (p.lift ?? 0), rest.z + (p.shift ?? 0)], i * 3));
    tracks.push(new VectorKeyframeTrack('hips.position', times, lift));
    return new AnimationClip(name, duration, tracks);
  };
  return Object.fromEntries((Object.keys(POSES) as ClipName[]).map((n) => [n, make(n)])) as Record<ClipName, AnimationClip>;
}
