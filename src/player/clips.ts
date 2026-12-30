import { lerp, smoothstep } from '../shared/math';
import { TECHNIQUES } from '../shared/motor';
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

/** Swings of the arms that leave the legs to the gait underneath; each plays once and lands at the same share of its length. */
export const SWINGS = ['strike', 'slash', 'thrust', 'punch', 'jab', 'chop', 'mine', 'dig', 'wave'] as const;
export type SwingClip = (typeof SWINGS)[number];
/** Poses of the arms held for as long as something lasts. */
export const HOLDS = ['draw', 'block', 'angle'] as const;
export type HoldClip = (typeof HOLDS)[number];
export type ClipName = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'swim' | 'ride' | 'meditate' | 'fly' | 'perch' | 'salute' | 'gather' | SwingClip | HoldClip;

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

/** Straight punch; `side` 1 is the right fist. */
function punch(t: number, side: 1 | -1): Pose {
  const [back, out, settle] = [smoothstep(0, 0.18, t), smoothstep(0.2, 0.42, t), smoothstep(0.55, 1, t)];
  const turn = side * lerp(-0.35 * back, 0.42, out) * (1 - settle);
  const guard: [Angles, Angles] = [[-0.75, 0, side * 0.1], [-1.75, 0, side * -0.35]];
  const lead: [Angles, Angles] = [[lerp(-0.35 - 0.1 * back, -1.5, out) * (1 - settle * 0.5), 0, side * lerp(-0.2, 0.12, out)], [lerp(-1.9, -0.05, out) * (1 - settle) - 1.5 * settle]];
  const [left, right] = side === 1 ? [guard, lead] : [lead, guard];
  return { bones: { spine: [0.08, turn], chest: [0.06, turn], head: [0, -turn * 1.7], leftUpperArm: left[0], leftLowerArm: left[1], rightUpperArm: right[0], rightLowerArm: right[1] } };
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
  fly: {
    duration: 3.6, keys: 14,
    at: (t) => {
      const b = Math.sin(t * TAU);
      return {
        lift: -0.03 + 0.012 * b,
        bones: {
          hips: [0.05, 0.34], spine: [0.02, -0.12], chest: [-0.05 + 0.012 * b, -0.12], head: [-0.03, -0.1],
          leftUpperLeg: [-0.3, 0, 0.05], leftLowerLeg: [0.34 + 0.03 * b], leftFoot: [-0.04], rightUpperLeg: [0.12, 0, -0.07], rightLowerLeg: [0.22 + 0.03 * b], rightFoot: [-0.1],
          rightUpperArm: [-0.72 + 0.03 * b, 0, -0.1], rightLowerArm: [-1.45, 0, 0.32], leftUpperArm: [0.62, 0, 0.2], leftLowerArm: [-0.62, 0, -0.75],
        },
      };
    },
  },
  // Side-saddle on a staff that points along +Z: hips turned to the left, shoulders and gaze back to the front.
  perch: {
    duration: 4, keys: 14,
    at: (t) => {
      const b = Math.sin(t * TAU);
      const w = Math.sin(t * TAU + 1.4);
      return {
        lift: -0.27 + 0.012 * b,
        bones: {
          hips: [-0.06, 1.12, 0], spine: [0.05, -0.3], chest: [0.02 + 0.012 * b, -0.32], upperChest: [0, -0.16], neck: [0, -0.16], head: [0.02, -0.2 + 0.03 * w],
          leftUpperLeg: [-1.36, 0, 0.1], leftLowerLeg: [1.2 + 0.05 * b], leftFoot: [0.34], rightUpperLeg: [-1.46, 0, 0.02], rightLowerLeg: [1.42 + 0.05 * w], rightFoot: [0.38],
          rightUpperArm: [-0.34, 0, -0.42], rightLowerArm: [-0.34, 0, 0.1], leftUpperArm: [0.34, 0, 0.3], leftLowerArm: [-0.4],
        },
      };
    },
  },
  strike: {
    duration: TECHNIQUES.strike.duration, keys: 14,
    at: (t) => {
      const k = smoothstep(0.12, 0.5, t);
      const settle = smoothstep(0.7, 1, t);
      return {
        bones: {
          spine: [lerp(-0.1, 0.16, k), lerp(-0.3, 0.3, k) * (1 - settle)], chest: [lerp(-0.12, 0.14, k), lerp(-0.4, 0.42, k) * (1 - settle)], head: [0, lerp(0.4, -0.4, k) * (1 - settle)],
          rightUpperArm: [lerp(-2.75, -0.55, k), 0, lerp(-0.55, 0.28, k) * (1 - settle)], rightLowerArm: [lerp(-0.95, -0.12, k)],
          leftUpperArm: [lerp(-0.7, 0.5, k), 0, 0.42], leftLowerArm: [-0.7],
        },
      };
    },
  },
  // Backhand sweep that follows the overhead cut.
  slash: {
    duration: TECHNIQUES.strike.duration, keys: 14,
    at: (t) => {
      const [k, settle] = [smoothstep(0.14, 0.52, t), smoothstep(0.72, 1, t)];
      return {
        bones: {
          spine: [0.06, lerp(0.4, -0.38, k) * (1 - settle)], chest: [0.04, lerp(0.5, -0.5, k) * (1 - settle)], head: [0, lerp(-0.5, 0.5, k) * (1 - settle)],
          rightUpperArm: [lerp(-1.35, -1.2, k), 0, lerp(0.7, -1, k) * (1 - settle * 0.6)], rightLowerArm: [lerp(-1.2, -0.12, k)], leftUpperArm: [lerp(-0.6, 0.3, k), 0, 0.45], leftLowerArm: [-0.7],
        },
      };
    },
  },
  thrust: {
    duration: TECHNIQUES.strike.duration, keys: 14,
    at: (t) => {
      const [back, out, settle] = [smoothstep(0, 0.2, t), smoothstep(0.24, 0.44, t), smoothstep(0.62, 1, t)];
      const reach = out * (1 - settle);
      return {
        bones: {
          spine: [0.05 + 0.14 * reach, lerp(-0.4 * back, 0.34, out) * (1 - settle)], chest: [0.03 + 0.1 * reach, lerp(-0.42 * back, 0.36, out) * (1 - settle)], head: [0, lerp(0.6 * back, -0.5, out) * (1 - settle)],
          rightUpperArm: [lerp(0.35 * back - 0.4, -1.42, out) * (1 - settle) - 0.35 * settle, 0, -0.12], rightLowerArm: [lerp(-1.65, -0.08, out) * (1 - settle) - 0.6 * settle],
          leftUpperArm: [lerp(-1.05, -0.35, out), 0, 0.12], leftLowerArm: [lerp(-0.75, -1.1, out), 0, -0.3],
        },
      };
    },
  },
  punch: { duration: TECHNIQUES.strike.duration, keys: 12, at: (t) => punch(t, 1) },
  jab: { duration: TECHNIQUES.strike.duration, keys: 12, at: (t) => punch(t, -1) },
  // Two-handed swing from over the right shoulder into the trunk.
  chop: {
    duration: TECHNIQUES.strike.duration, keys: 16,
    at: (t) => {
      const [up, k, settle] = [smoothstep(0, 0.2, t), smoothstep(0.22, 0.44, t), smoothstep(0.6, 1, t)];
      const turn = lerp(-0.62 * up, 0.34, k) * (1 - settle);
      return {
        bones: {
          spine: [lerp(-0.06, 0.14, k) * (1 - settle), turn], chest: [lerp(-0.05, 0.12, k) * (1 - settle), turn], head: [0, -turn * 1.3],
          rightUpperArm: [lerp(-0.4 - 1.3 * up, -1.05, k) + 0.6 * settle, 0, lerp(-0.75 * up - 0.1, 0.3, k)], rightLowerArm: [lerp(-0.3 - 1.25 * up, -0.35, k)],
          leftUpperArm: [lerp(-0.3 - 0.9 * up, -1, k) + 0.6 * settle, 0, lerp(-0.45 * up, 0.12, k)], leftLowerArm: [lerp(-0.4 - 1.1 * up, -0.5, k), 0, -0.4],
        },
      };
    },
  },
  mine: {
    duration: TECHNIQUES.strike.duration, keys: 16,
    at: (t) => {
      const [up, k, settle] = [smoothstep(0, 0.22, t), smoothstep(0.24, 0.43, t), smoothstep(0.6, 1, t)];
      const bend = lerp(-0.2 * up, 0.42, k) * (1 - settle);
      return {
        bones: {
          spine: [bend], chest: [bend * 0.8, lerp(-0.12, 0.08, k)], head: [-bend * 0.9],
          rightUpperArm: [lerp(-0.4 - 2.35 * up, -0.95, k) + 0.55 * settle, 0, lerp(-0.25, 0.14, k)], rightLowerArm: [lerp(-0.3 - 0.95 * up, -0.22, k)],
          leftUpperArm: [lerp(-0.4 - 2.2 * up, -0.95, k) + 0.55 * settle, 0, lerp(0.15, -0.16, k)], leftLowerArm: [lerp(-0.3 - 0.95 * up, -0.35, k), 0, -0.25],
        },
      };
    },
  },
  dig: {
    duration: TECHNIQUES.strike.duration, keys: 16,
    at: (t) => {
      const [down, lift] = [smoothstep(0.1, 0.42, t), smoothstep(0.52, 0.85, t)];
      const bend = 0.12 + 0.42 * down * (1 - lift);
      return {
        bones: {
          spine: [bend, lerp(0, 0.4, lift) * (1 - smoothstep(0.88, 1, t))], chest: [bend * 0.8, lerp(0, 0.35, lift) * (1 - smoothstep(0.88, 1, t))], head: [-bend * 0.4],
          rightUpperArm: [lerp(-0.55, -0.95, down) - 0.25 * lift, 0, -0.05], rightLowerArm: [lerp(-1.05, -0.25, down) - 0.5 * lift],
          leftUpperArm: [lerp(-0.85, -1.15, down) - 0.2 * lift, 0, -0.1], leftLowerArm: [lerp(-0.7, -0.1, down) - 0.35 * lift, 0, -0.25],
        },
      };
    },
  },
  // Its time is the draw itself: arms rise in the first third, then the string comes back to the cheek.
  draw: {
    duration: 1, keys: 16,
    at: (t) => {
      const [rise, pull] = [smoothstep(0, 0.35, t), smoothstep(0.25, 1, t)];
      return {
        bones: {
          spine: [0, -0.42 * rise], chest: [-0.03, -0.46 * rise], head: [0, 0.8 * rise],
          leftUpperArm: [-1.5 * rise, 0, 0.72 * rise], leftLowerArm: [-0.06], rightUpperArm: [-1.45 * rise, 0, lerp(0.62, -0.75, pull) * rise], rightLowerArm: [lerp(-0.9, -2.2, pull) * rise],
        },
      };
    },
  },
  block: {
    duration: 1.6, keys: 8,
    at: (t) => {
      const b = 0.015 * Math.sin(t * TAU);
      return { bones: { spine: [0.1 + b, -0.16], chest: [0.06, -0.14], head: [-0.06, 0.26], leftUpperArm: [-1.12 + b, 0, -0.14], leftLowerArm: [-1.25, 0, -0.35], rightUpperArm: [0.28, 0, -0.3], rightLowerArm: [-0.9] } };
    },
  },
  angle: {
    duration: 3, keys: 10,
    at: (t) => {
      const b = 0.02 * Math.sin(t * TAU);
      return { bones: { spine: [0.04 + b, 0.05], chest: [0.02], head: [0.06], rightUpperArm: [-0.72 + b, 0, 0.04], rightLowerArm: [-0.72], leftUpperArm: [-0.62 + b, 0, -0.18], leftLowerArm: [-1.02, 0, -0.42] } };
    },
  },
  gather: {
    duration: TECHNIQUES.gather.duration, keys: 14,
    at: (t) => {
      const k = smoothstep(0, 0.36, t) * (1 - smoothstep(0.62, 1, t));
      return {
        lift: -0.42 * k,
        bones: {
          hips: [0.34 * k], spine: [0.34 * k], chest: [0.24 * k], neck: [-0.12 * k], head: [-0.1 * k],
          leftUpperLeg: [-1.75 * k, 0, 0.12 * k], leftLowerLeg: [1.72 * k], leftFoot: [-0.35 * k], rightUpperLeg: [-0.72 * k, 0, -0.1 * k], rightLowerLeg: [1.75 * k], rightFoot: [0.05 * k],
          rightUpperArm: [-1.05 * k, 0, -0.08], rightLowerArm: [-0.2 - 0.12 * k], leftUpperArm: [-0.5 * k, 0, 0.14], leftLowerArm: [-0.2 - 0.8 * k],
        },
      };
    },
  },
  wave: {
    duration: TECHNIQUES.wave.duration, keys: 14,
    at: (t) => {
      const k = smoothstep(0.22, 0.55, t);
      const settle = smoothstep(0.75, 1, t);
      return {
        bones: {
          spine: [0.06, lerp(0.45, -0.5, k) * (1 - settle)], chest: [0.02, lerp(0.55, -0.6, k) * (1 - settle)], head: [0, lerp(-0.7, 0.7, k) * (1 - settle)],
          rightUpperArm: [lerp(-1.25, -1.35, k), 0, lerp(0.75, -1.1, k)], rightLowerArm: [lerp(-1.3, -0.08, k)],
          leftUpperArm: [lerp(-0.9, 0.35, k), 0, 0.5], leftLowerArm: [-0.85],
        },
      };
    },
  },
  salute: {
    duration: TECHNIQUES.salute.duration, keys: 18,
    at: (t) => {
      const k = smoothstep(0, 0.18, t) * (1 - smoothstep(0.86, 1, t));
      const bow = smoothstep(0.24, 0.42, t) * (1 - smoothstep(0.62, 0.8, t));
      return {
        bones: {
          hips: [0.12 * bow], spine: [0.24 * bow], chest: [0.16 * bow], neck: [0.1 * bow], head: [0.16 * bow],
          leftUpperLeg: [-0.12 * bow, 0, 0.03], rightUpperLeg: [-0.12 * bow, 0, -0.03],
          leftUpperArm: [-0.78 * k, 0, 0.09 + 0.32 * k], leftLowerArm: [-0.2 - 1.2 * k, 0, -1.2 * k],
          rightUpperArm: [-0.78 * k, 0, -0.09 - 0.32 * k], rightLowerArm: [-0.2 - 1.2 * k, 0, 1.2 * k],
        },
      };
    },
  },
};

/** Bones a technique leaves alone so the character can keep moving underneath it. */
const LOWER_BODY = /hips|Leg|Foot/;

/** Authors keyframed clips for the hero, whose source model is rigged but ships without animation. `size` fits the hip travel to other builds. */
export function createPlayerClips(root: Object3D, size = 1): Record<ClipName, AnimationClip> {
  const hips = root.getObjectByName('hips');
  if (!hips) throw new Error('player.glb has no humanoid rig');
  const rest = hips.position.clone();
  const euler = new Euler();
  const q = new Quaternion();

  const make = (name: ClipName): AnimationClip => {
    const { duration, keys, at } = POSES[name];
    const times = Float32Array.from({ length: keys + 1 }, (_, i) => (i / keys) * duration);
    const poses = Array.from(times, (_, i) => at(i / keys));
    const upperOnly = (SWINGS as readonly string[]).includes(name) || (HOLDS as readonly string[]).includes(name);
    const tracks: (QuaternionKeyframeTrack | VectorKeyframeTrack)[] = BONES.filter((bone) => !upperOnly || !LOWER_BODY.test(bone)).map((bone) => {
      const values = new Float32Array(times.length * 4);
      poses.forEach((p, i) => {
        const [x = 0, y = 0, z = 0] = p.bones[bone] ?? [0];
        q.setFromEuler(euler.set(x, y, z)).toArray(values, i * 4);
      });
      return new QuaternionKeyframeTrack(`${bone}.quaternion`, times, values);
    });
    if (upperOnly) return new AnimationClip(name, duration, tracks);
    const lift = new Float32Array(times.length * 3);
    poses.forEach((p, i) => lift.set([rest.x, rest.y + (p.lift ?? 0) * size, rest.z + (p.shift ?? 0) * size], i * 3));
    tracks.push(new VectorKeyframeTrack('hips.position', times, lift));
    return new AnimationClip(name, duration, tracks);
  };
  return Object.fromEntries((Object.keys(POSES) as ClipName[]).map((n) => [n, make(n)])) as Record<ClipName, AnimationClip>;
}
